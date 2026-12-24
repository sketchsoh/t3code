/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useAtomValue } from "@effect/atom-react";
import { pullRequestProjectQueries } from "@t3tools/client-runtime/pull-request-list-merge";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { IssueListInput } from "@t3tools/contracts/issue";
import type { PullRequestListInput } from "@t3tools/contracts/pullRequest";
import { AsyncResult } from "effect/reactivity";
import * as Option from "effect/Option";
import { CheckCheckIcon } from "lucide-react";
import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { useWorkflowEnvironmentIds } from "~/components/workflows/useWorkflowEnvironmentIds";
import { useHiddenNavigationEntries } from "~/hooks/useHiddenNavigationEntries";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { cn } from "~/lib/utils";
import { useProjects } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { useIssueList } from "~/state/issues";
import { usePullRequestHostList } from "~/state/pullRequests";
import { serverEnvironment } from "~/state/server";
import {
  isUnread,
  issueAttentionItems,
  needsYouByEnvironment,
  pullRequestAttentionItems,
  workflowAttentionItems,
  type AttentionItem,
  type AttentionKind,
  type SeenState,
} from "./attention.logic";
import { markSeen, startSeenTracking, useKindSeenState } from "./seenStore";

interface Attention {
  readonly items: ReadonlyMap<string, AttentionItem>;
  readonly unread: ReadonlySet<string>;
  readonly needsYou: number;
  readonly needsYouByEnvironment: ReadonlyMap<EnvironmentId, number>;
}

const EMPTY_ITEMS: ReadonlyMap<string, AttentionItem> = new Map();
const EMPTY_UNREAD: ReadonlySet<string> = new Set();
const EMPTY_NEEDS_YOU_BY_ENV: ReadonlyMap<EnvironmentId, number> = new Map();
const NOTHING: Attention = {
  items: EMPTY_ITEMS,
  unread: EMPTY_UNREAD,
  needsYou: 0,
  needsYouByEnvironment: EMPTY_NEEDS_YOU_BY_ENV,
};
const WorkflowsAttentionContext = createContext<Attention>(NOTHING);
const PullRequestsAttentionContext = createContext<Attention>(NOTHING);
const IssuesAttentionContext = createContext<Attention>(NOTHING);

const ATTENTION_CONTEXTS: Readonly<Record<AttentionKind, typeof WorkflowsAttentionContext>> = {
  workflows: WorkflowsAttentionContext,
  pullRequests: PullRequestsAttentionContext,
  issues: IssuesAttentionContext,
};

/** The pages' own page sizes, so an unfiltered page and its badge share one read. */
const PULL_REQUEST_LIMIT = 99;
const ISSUE_LIMIT = 50;

function useWorkflowItems() {
  const environmentIds = useWorkflowEnvironmentIds();
  const snapshots = useAtomValue(
    serverEnvironment.workflowsLiveAcross(JSON.stringify(environmentIds)),
  );
  return snapshots.flatMap(({ environmentId, result }) => {
    const snapshot = Option.getOrUndefined(AsyncResult.value(result));
    return snapshot === undefined ? [] : workflowAttentionItems(environmentId, snapshot);
  });
}

function usePullRequestItems(hidden: boolean) {
  const { environments } = useEnvironments();
  const environmentIds = hidden
    ? []
    : environments
        .filter((environment) => environment.serverConfig !== null)
        .map((environment) => environment.environmentId)
        .toSorted((left, right) => left.localeCompare(right));
  const projects = useProjects().filter(
    (project) => !project.isScratch && environmentIds.includes(project.environmentId),
  );
  const queries = pullRequestProjectQueries(projects, environmentIds);
  const targets = (involvement: "authored" | "reviewing") =>
    queries.map(({ environmentId, projectIds }) => ({
      environmentId,
      input: {
        state: "open",
        involvement,
        limit: PULL_REQUEST_LIMIT,
        ...(projectIds ? { projectIds } : {}),
      } satisfies PullRequestListInput,
    }));
  const authored = usePullRequestHostList(targets("authored"));
  const reviewing = usePullRequestHostList(targets("reviewing"));
  useLiveRefresh(
    () => {
      if (authored.isPending || reviewing.isPending) return false;
      authored.refresh();
      reviewing.refresh();
    },
    { enabled: queries.length > 0, key: "fork-attention-pull-requests" },
  );
  return pullRequestAttentionItems({
    authored: authored.data?.entries ?? [],
    reviewing: reviewing.data?.entries ?? [],
  });
}

function useIssueItems(hidden: boolean) {
  const { environments } = useEnvironments();
  const environmentIds = hidden
    ? []
    : environments
        .filter((environment) => environment.serverConfig?.environment.capabilities.issues === true)
        .map((environment) => environment.environmentId);
  const targets = (involvement: "assigned" | "authored" | "mentioned") =>
    environmentIds.map((environmentId) => ({
      environmentId,
      input: { state: "open", involvement, limit: ISSUE_LIMIT } satisfies IssueListInput,
    }));
  const assigned = useIssueList(targets("assigned"));
  const authored = useIssueList(targets("authored"));
  const mentioned = useIssueList(targets("mentioned"));
  useLiveRefresh(
    () => {
      if (assigned.isPending || authored.isPending || mentioned.isPending) return false;
      assigned.reload();
      authored.reload();
      mentioned.reload();
    },
    { enabled: environmentIds.length > 0, key: "fork-attention-issues" },
  );
  const entriesOf = (list: typeof assigned) => list.answers.flatMap(([, answer]) => answer.entries);
  return issueAttentionItems({
    assigned: entriesOf(assigned),
    involved: [...entriesOf(authored), ...entriesOf(mentioned)],
  });
}

type AttentionItems = Readonly<Record<AttentionKind, ReadonlyArray<AttentionItem>>>;

function buildAttention(
  kind: AttentionKind,
  rawItems: ReadonlyArray<AttentionItem>,
  seen: SeenState,
): Attention {
  if (rawItems.length === 0) return NOTHING;
  const items = new Map<string, AttentionItem>();
  const unread = new Set<string>();
  let needsYou = 0;
  for (const item of rawItems) {
    items.set(item.id, item);
    if (isUnread(seen, kind, item)) unread.add(item.id);
    if (item.needsYou) needsYou += 1;
  }
  const byEnv =
    kind === "workflows" && needsYou > 0
      ? needsYouByEnvironment(items.values())
      : EMPTY_NEEDS_YOU_BY_ENV;
  return { items, unread, needsYou, needsYouByEnvironment: byEnv };
}

function KindAttentionProvider({
  kind,
  items,
  children,
}: {
  readonly kind: AttentionKind;
  readonly items: ReadonlyArray<AttentionItem>;
  readonly children: ReactNode;
}) {
  const seen = useKindSeenState(kind);
  const value = buildAttention(kind, items, seen);
  const Context = ATTENTION_CONTEXTS[kind];
  return <Context value={value}>{children}</Context>;
}

function useDeferredReady(enabled: boolean): boolean {
  const [ready, setReady] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- defers startup PR/issue attention queries until after first paint
  useEffect(() => {
    if (!enabled || ready) return;
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(() => setReady(true));
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(() => setReady(true), 150);
    return () => clearTimeout(timer);
  }, [enabled, ready]);
  return enabled && ready;
}

function WorkflowsAttentionProvider({ children }: { readonly children: ReactNode }) {
  const items = useWorkflowItems();
  return (
    <KindAttentionProvider kind="workflows" items={items}>
      {children}
    </KindAttentionProvider>
  );
}

function PullRequestsAttentionProvider({
  hidden,
  children,
}: {
  readonly hidden: boolean;
  readonly children: ReactNode;
}) {
  const active = useDeferredReady(!hidden);
  const items = usePullRequestItems(!active);
  return (
    <KindAttentionProvider kind="pullRequests" items={items}>
      {children}
    </KindAttentionProvider>
  );
}

function IssuesAttentionProvider({
  hidden,
  children,
}: {
  readonly hidden: boolean;
  readonly children: ReactNode;
}) {
  const active = useDeferredReady(!hidden);
  const items = useIssueItems(!active);
  return (
    <KindAttentionProvider kind="issues" items={items}>
      {children}
    </KindAttentionProvider>
  );
}

export function AttentionItemsProvider({
  items,
  children,
}: {
  readonly items: AttentionItems;
  readonly children: ReactNode;
}) {
  return (
    <KindAttentionProvider kind="workflows" items={items.workflows}>
      <KindAttentionProvider kind="pullRequests" items={items.pullRequests}>
        <KindAttentionProvider kind="issues" items={items.issues}>
          {children}
        </KindAttentionProvider>
      </KindAttentionProvider>
    </KindAttentionProvider>
  );
}

export function ForkAttentionProvider({ children }: { readonly children: ReactNode }) {
  const [hiddenEntries] = useHiddenNavigationEntries();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the read/unread record in localStorage
  useEffect(startSeenTracking, []);
  return (
    <WorkflowsAttentionProvider>
      <PullRequestsAttentionProvider hidden={hiddenEntries.includes("pullRequests")}>
        <IssuesAttentionProvider hidden={hiddenEntries.includes("issues")}>
          {children}
        </IssuesAttentionProvider>
      </PullRequestsAttentionProvider>
    </WorkflowsAttentionProvider>
  );
}

function useAttention(kind: AttentionKind): Attention {
  switch (kind) {
    case "workflows":
      return use(WorkflowsAttentionContext);
    case "pullRequests":
      return use(PullRequestsAttentionContext);
    case "issues":
      return use(IssuesAttentionContext);
  }
}

/** The entry's name with what waits behind it, for its tooltip and for screen readers. */
export function useAttentionLabel(kind: AttentionKind, label: string): string {
  const { needsYou, unread } = useAttention(kind);
  const counts = [
    ...(needsYou > 0 ? [`${needsYou} ${needsYou === 1 ? "needs" : "need"} you`] : []),
    ...(unread.size > 0 ? [`${unread.size} unread`] : []),
  ];
  return counts.length === 0 ? label : `${label} (${counts.join(", ")})`;
}

/**
 * The Workflows page shows one server at a time, so its entry opens the queue of one that has
 * something waiting: the usual server if it does, else the first that does.
 */
export function useWorkflowsDestination(): {
  readonly env?: EnvironmentId;
  readonly view?: "queue";
} {
  const counts = useAttention("workflows").needsYouByEnvironment;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const env =
    primaryEnvironmentId !== null && counts.has(primaryEnvironmentId)
      ? primaryEnvironmentId
      : counts.keys().next().value;
  return env === undefined ? {} : { env, view: "queue" };
}

export function ForkServerNeedsYou({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const count = useAttention("workflows").needsYouByEnvironment.get(environmentId);
  return count === undefined ? null : (
    <span className="ms-2 text-xs text-warning-foreground tabular-nums">
      {count} {count === 1 ? "needs" : "need"} you
    </span>
  );
}

export function ForkAttentionBadge({ kind }: { readonly kind: AttentionKind }) {
  const { needsYou, unread } = useAttention(kind);
  return (
    <>
      {needsYou > 0 ? (
        <span
          aria-hidden
          data-attention="needs-you"
          className="pointer-events-none absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-warning px-0.5 text-2xs leading-none font-semibold text-black tabular-nums ring-2 ring-sidebar"
        >
          {needsYou > 9 ? "9+" : needsYou}
        </span>
      ) : null}
      {unread.size > 0 ? (
        <span
          aria-hidden
          data-attention="unread"
          className="pointer-events-none absolute right-1 bottom-1 size-2 rounded-full bg-info ring-2 ring-sidebar"
        />
      ) : null}
    </>
  );
}

export function ForkUnreadDot({
  kind,
  ids,
  className,
}: {
  readonly kind: AttentionKind;
  readonly ids: ReadonlyArray<string>;
  readonly className?: string;
}) {
  const { unread } = useAttention(kind);
  if (!ids.some((id) => unread.has(id))) return null;
  return (
    <span
      role="img"
      aria-label="Unread"
      className={cn("size-2 shrink-0 rounded-full bg-info", className)}
    />
  );
}

export function ForkMarkAllRead({
  kind,
  size = "default",
}: {
  readonly kind: AttentionKind;
  readonly size?: "default" | "sm";
}) {
  const { items, unread } = useAttention(kind);
  if (unread.size === 0) return null;
  return (
    <Button
      size={size}
      variant="outline"
      onClick={() => markSeen(kind, [...items.values()])}
      aria-label={`Mark all ${unread.size} read`}
    >
      <CheckCheckIcon />
      <span className="hidden sm:inline">Mark all read</span>
    </Button>
  );
}

/**
 * Put inside an item's detail: the item is seen once this is on screen in the focused window.
 * A detail kept mounted behind another panel, or open in a window in the background, is not.
 */
export function ForkSeenMarker({
  kind,
  id,
  version,
}: {
  readonly kind: AttentionKind;
  readonly id: string;
  readonly version: number;
}) {
  const marker = useRef<HTMLSpanElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- watches whether the detail is on screen and its window focused, and records that in localStorage
  useEffect(() => {
    const element = marker.current;
    if (element === null) return;
    const document = element.ownerDocument;
    const view = document.defaultView ?? window;
    let onScreen = false;
    const look = () => {
      if (
        onScreen &&
        document.visibilityState === "visible" &&
        document.hasFocus() &&
        element.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      ) {
        markSeen(kind, [{ id, version }]);
      }
    };
    // Reports once on observing, so a new version of an item already open is looked at too.
    const observer = new view.IntersectionObserver((entries) => {
      onScreen = entries.at(-1)?.isIntersecting === true;
      look();
    });
    observer.observe(element);
    view.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      observer.disconnect();
      view.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [kind, id, version]);
  return <span ref={marker} aria-hidden className="block h-px w-full shrink-0 -mb-px" />;
}

/** Workflow details carry no version of their own; the live list the badge reads has it. */
export function ForkWorkflowSeenMarker({ id }: { readonly id: string }) {
  const item = useAttention("workflows").items.get(id);
  return item === undefined ? null : (
    <ForkSeenMarker kind="workflows" id={id} version={item.version} />
  );
}
