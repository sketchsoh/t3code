import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";

import { environmentThreadShells } from "../../state/threads";
import { isThreadWorking, resolveThreadAttention } from "./sidebarFork";

type ChildCandidate = Pick<
  EnvironmentThreadShell,
  "environmentId" | "id" | "lineage" | "delegatedFrom" | "archivedAt" | "createdAt"
>;

const EMPTY_CHILDREN: ReadonlyArray<ScopedThreadRef> = Object.freeze([]);

/**
 * Orchestrator children by parent thread key: `delegate_task` children on the parent's
 * environment and tasks a linked environment delegated, in spawn order. Provider-native
 * subagents, side chats, and workflow steps stay out of the tree.
 */
export function indexChildThreads(
  threads: Iterable<ChildCandidate>,
  options: {
    readonly delegatedUnderParent: ReadonlySet<string>;
    readonly isProviderNative: (thread: ChildCandidate) => boolean;
  },
): Map<string, ScopedThreadRef[]> {
  const byParent = new Map<string, Array<{ ref: ScopedThreadRef; createdAt: string }>>();
  for (const thread of threads) {
    if (thread.archivedAt !== null) continue;
    const ref = { environmentId: thread.environmentId, threadId: thread.id };
    const { lineage } = thread;
    let parent: ScopedThreadRef | null = null;
    if (
      lineage.relationshipToParent === "subagent" &&
      lineage.parentThreadId !== null &&
      lineage.sideChat !== true &&
      lineage.workflowStep !== true
    ) {
      if (options.isProviderNative(thread)) continue;
      parent = { environmentId: thread.environmentId, threadId: lineage.parentThreadId };
    } else if (thread.delegatedFrom != null && options.delegatedUnderParent.has(threadKey(ref))) {
      parent = thread.delegatedFrom;
    }
    if (parent === null) continue;
    const key = threadKey(parent);
    const siblings = byParent.get(key);
    if (siblings) siblings.push({ ref, createdAt: thread.createdAt });
    else byParent.set(key, [{ ref, createdAt: thread.createdAt }]);
  }
  const result = new Map<string, ScopedThreadRef[]>();
  for (const [key, siblings] of byParent) {
    siblings.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    result.set(
      key,
      siblings.map((sibling) => sibling.ref),
    );
  }
  return result;
}

const sameRefs = (a: ReadonlyArray<ScopedThreadRef>, b: ReadonlyArray<ScopedThreadRef>) =>
  a.length === b.length &&
  a.every(
    (ref, index) =>
      ref.environmentId === b[index]!.environmentId && ref.threadId === b[index]!.threadId,
  );

// Rebuilt on every shell change, but each parent keeps its previous array while its children
// stay the same, so only trees whose membership changed re-render.
export const childIndexAtom = Atom.make((get) => {
  const next = indexChildThreads(get(environmentThreadShells.threadShellsAtom), {
    delegatedUnderParent: get(environmentThreadShells.delegatedUnderParentAtom),
    isProviderNative: (thread) =>
      get(environmentThreadShells.environmentThreadIndexAtom(thread.environmentId)).get(thread.id)
        ?.creationSource === "provider",
  });
  const previous = Option.getOrNull(
    get.self<ReadonlyMap<string, ReadonlyArray<ScopedThreadRef>>>(),
  );
  if (previous === null) return next as ReadonlyMap<string, ReadonlyArray<ScopedThreadRef>>;
  let changed = previous.size !== next.size;
  const stable = new Map<string, ReadonlyArray<ScopedThreadRef>>();
  for (const [key, refs] of next) {
    const prior = previous.get(key);
    if (prior !== undefined && sameRefs(prior, refs)) stable.set(key, prior);
    else {
      stable.set(key, refs);
      changed = true;
    }
  }
  return changed ? stable : previous;
}).pipe(Atom.withLabel("fork-sidebar-child-index"));

export const forkChildThreadRefsAtom = Atom.family((parentKey: string) =>
  Atom.make((get) => get(childIndexAtom).get(parentKey) ?? EMPTY_CHILDREN).pipe(
    Atom.withLabel(`fork-sidebar-children:${parentKey}`),
  ),
);

export type ForkChildRollupStatus = "attention" | "working" | "idle";

export interface ForkChildRollup {
  readonly count: number;
  readonly settled: number;
  readonly status: ForkChildRollupStatus;
}

const NO_CHILDREN: ForkChildRollup = Object.freeze({ count: 0, settled: 0, status: "idle" });

/** The parent row's chip: how many children, how many settled, and the strongest live state. */
export const forkChildRollupAtom = Atom.family((parentKey: string) =>
  Atom.make((get): ForkChildRollup => {
    const refs = get(forkChildThreadRefsAtom(parentKey));
    if (refs.length === 0) return NO_CHILDREN;
    let settled = 0;
    let status: ForkChildRollupStatus = "idle";
    for (const ref of refs) {
      const child = get(environmentThreadShells.threadShellAtom(ref));
      if (child === null) continue;
      if (child.settledAt !== null) settled += 1;
      const attention = resolveThreadAttention(child);
      if (attention !== null && attention !== "plan") {
        status = "attention";
      } else if (status === "idle" && isThreadWorking(child)) {
        status = "working";
      }
    }
    const previous = Option.getOrNull(get.self<ForkChildRollup>());
    if (
      previous !== null &&
      previous.count === refs.length &&
      previous.settled === settled &&
      previous.status === status
    ) {
      return previous;
    }
    return { count: refs.length, settled, status };
  }).pipe(Atom.withLabel(`fork-sidebar-child-rollup:${parentKey}`)),
);

/** Open children past this fold into one line, except those waiting on you. */
export const FORK_CHILD_TREE_OPEN_LIMIT = 5;

export interface ForkChildTreeRows {
  /** Open children shown: the first few in spawn order, plus any that need attention. */
  readonly shown: ReadonlyArray<ScopedThreadRef>;
  /** Open children behind the "+N more" line. */
  readonly folded: ReadonlyArray<ScopedThreadRef>;
  readonly settled: ReadonlyArray<ScopedThreadRef>;
}

const NO_ROWS: ForkChildTreeRows = Object.freeze({
  shown: EMPTY_CHILDREN,
  folded: EMPTY_CHILDREN,
  settled: EMPTY_CHILDREN,
});

export function splitChildTreeRows<T>(
  children: ReadonlyArray<{
    readonly ref: T;
    readonly settled: boolean;
    readonly attention: boolean;
  }>,
  limit: number,
): { shown: T[]; folded: T[]; settled: T[] } {
  const shown: T[] = [];
  const folded: T[] = [];
  const settled: T[] = [];
  let open = 0;
  for (const child of children) {
    if (child.settled) settled.push(child.ref);
    else if (open++ < limit || child.attention) shown.push(child.ref);
    else folded.push(child.ref);
  }
  return { shown, folded, settled };
}

export const forkChildTreeRowsAtom = Atom.family((parentKey: string) =>
  Atom.make((get): ForkChildTreeRows => {
    const refs = get(forkChildThreadRefsAtom(parentKey));
    if (refs.length === 0) return NO_ROWS;
    const children = refs.flatMap((ref) => {
      const child = get(environmentThreadShells.threadShellAtom(ref));
      if (child === null) return [];
      const attention = resolveThreadAttention(child);
      return [
        {
          ref,
          settled: child.settledAt !== null,
          attention: attention !== null && attention !== "plan",
        },
      ];
    });
    const next = splitChildTreeRows(children, FORK_CHILD_TREE_OPEN_LIMIT);
    const previous = Option.getOrNull(get.self<ForkChildTreeRows>());
    if (
      previous !== null &&
      sameRefs(previous.shown, next.shown) &&
      sameRefs(previous.folded, next.folded) &&
      sameRefs(previous.settled, next.settled)
    ) {
      return previous;
    }
    return next;
  }).pipe(Atom.withLabel(`fork-sidebar-child-rows:${parentKey}`)),
);
