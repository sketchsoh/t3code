import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { IssueListEntry } from "@t3tools/contracts/issue";
import type { PullRequestListEntry } from "@t3tools/contracts/pullRequest";
import type { WorkflowRun, WorkflowRunsSnapshot } from "@t3tools/contracts/workflow";

export type AttentionKind = "workflows" | "pullRequests" | "issues";

/** `version` is when the item last changed, in epoch milliseconds. */
export interface AttentionItem {
  readonly id: string;
  readonly version: number;
  readonly needsYou: boolean;
}

export interface SeenState {
  /** When tracking began. Anything older counts as read, so a first run shows no backlog. */
  readonly since: number;
  readonly seen: Readonly<Record<string, number>>;
}

const MAX_SEEN = 1_000;

const seenKey = (kind: AttentionKind, id: string) => `${kind}:${id}`;

export const linkAttentionId = (url: string) => url.replace(/[?#].*$/, "").toLowerCase();

export const workflowAttentionId = (environmentId: EnvironmentId, rootRunId: string) =>
  `${environmentId}:${rootRunId}`;

/** A paused run with `resumesAt` is still retrying by itself. */
export const runWaitsForPerson = (run: Pick<WorkflowRun, "status" | "resumesAt">) =>
  run.status === "paused" && run.resumesAt === null;

/** How many workflows need you on each server. */
export function needsYouByEnvironment(
  items: Iterable<AttentionItem>,
): ReadonlyMap<EnvironmentId, number> {
  const counts = new Map<EnvironmentId, number>();
  for (const { id, needsYou } of items) {
    if (!needsYou) continue;
    const environmentId = id.slice(0, id.indexOf(":")) as EnvironmentId;
    counts.set(environmentId, (counts.get(environmentId) ?? 0) + 1);
  }
  return counts;
}

/**
 * One item per piece of work: what its invoked runs ask or fail at counts for the run that
 * started it. A run still working is not an item, or every step it takes would be news.
 */
export function workflowAttentionItems(
  environmentId: EnvironmentId,
  snapshot: Pick<WorkflowRunsSnapshot, "runs" | "questions">,
): ReadonlyArray<AttentionItem> {
  const runs = new Map(snapshot.runs.map((run) => [run.runId, run]));
  const rootOf = (runId: string) => {
    let root = runId;
    for (
      let parent = runs.get(root)?.parentRunId;
      parent != null && runs.has(parent);
      parent = runs.get(root)?.parentRunId
    ) {
      root = parent;
    }
    return root;
  };
  const items = new Map<string, AttentionItem>();
  const add = (runId: string, changedAt: string, needsYou: boolean) => {
    const id = workflowAttentionId(environmentId, rootOf(runId));
    const held = items.get(id);
    items.set(id, {
      id,
      version: Math.max(held?.version ?? 0, Date.parse(changedAt)),
      needsYou: needsYou || held?.needsYou === true,
    });
  };
  for (const question of snapshot.questions) add(question.runId, question.askedAt, true);
  for (const run of snapshot.runs) {
    if (runWaitsForPerson(run)) add(run.runId, run.updatedAt, true);
    else if (run.parentRunId === null && (run.status === "completed" || run.status === "stopped"))
      add(run.runId, run.endedAt ?? run.updatedAt, false);
  }
  return [...items.values()];
}

const pullRequestBlockedOnAuthor = (entry: PullRequestListEntry) =>
  entry.reviewDecision === "changes-requested" ||
  entry.checksState === "failing" ||
  entry.mergeability === "conflicting";

export function pullRequestAttentionItems(input: {
  readonly authored: ReadonlyArray<PullRequestListEntry>;
  readonly reviewing: ReadonlyArray<PullRequestListEntry>;
}): ReadonlyArray<AttentionItem> {
  return mergeItems([
    ...input.authored.map((entry) =>
      linkItem(entry, !entry.isDraft && pullRequestBlockedOnAuthor(entry)),
    ),
    ...input.reviewing.map((entry) =>
      linkItem(entry, !entry.isDraft && entry.viewerReviewRequested),
    ),
  ]);
}

export function issueAttentionItems(input: {
  readonly assigned: ReadonlyArray<IssueListEntry>;
  readonly involved: ReadonlyArray<IssueListEntry>;
}): ReadonlyArray<AttentionItem> {
  return mergeItems([
    ...input.assigned.map((entry) => linkItem(entry, entry.state.category === "open")),
    ...input.involved.map((entry) => linkItem(entry, false)),
  ]);
}

const linkItem = (
  entry: { readonly url: string; readonly updatedAt: string },
  needsYou: boolean,
): AttentionItem => ({
  id: linkAttentionId(entry.url),
  version: Date.parse(entry.updatedAt),
  needsYou,
});

/** Several servers can read one repository, so the same link can arrive more than once. */
function mergeItems(entries: ReadonlyArray<AttentionItem>): ReadonlyArray<AttentionItem> {
  const items = new Map<string, AttentionItem>();
  for (const entry of entries) {
    const held = items.get(entry.id);
    items.set(entry.id, {
      id: entry.id,
      version: Math.max(held?.version ?? 0, entry.version),
      needsYou: entry.needsYou || held?.needsYou === true,
    });
  }
  return [...items.values()];
}

export const isUnread = (state: SeenState, kind: AttentionKind, item: AttentionItem) =>
  item.version > (state.seen[seenKey(kind, item.id)] ?? state.since);

/** Never moves an item back, so a late answer from a slow server cannot make it unread again. */
export function withSeen(
  state: SeenState,
  kind: AttentionKind,
  items: ReadonlyArray<Pick<AttentionItem, "id" | "version">>,
): SeenState {
  const fresh = items.filter(
    ({ id, version }) => version > (state.seen[seenKey(kind, id)] ?? state.since),
  );
  if (fresh.length === 0) return state;
  const entries = Object.entries({
    ...state.seen,
    ...Object.fromEntries(fresh.map(({ id, version }) => [seenKey(kind, id), version])),
  });
  return {
    since: state.since,
    seen: Object.fromEntries(
      entries.length <= MAX_SEEN
        ? entries
        : entries.toSorted(([, left], [, right]) => right - left).slice(0, MAX_SEEN),
    ),
  };
}
