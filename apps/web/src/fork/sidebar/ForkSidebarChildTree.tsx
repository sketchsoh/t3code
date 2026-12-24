/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ChevronDownIcon, CircleCheckIcon, CircleDashedIcon, NetworkIcon } from "lucide-react";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type SyntheticEvent,
} from "react";

import { ProviderInstanceIcon } from "../../components/chat/ProviderInstanceIcon";
import { useSidebarMobile } from "../../components/ui/sidebar";
import { cn } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useThreadShell } from "../../state/entities";
import { threadFamilies } from "../../state/threads";
import { EnvironmentMachineIcon } from "../../components/EnvironmentMachineIcon";
import { useEnvironmentIdentities, useEnvironmentMachines } from "../../state/environments";
import { sidebarProviderEntriesAtom } from "../../state/sidebarProviderEntries";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useThreadSelectionStore } from "../../threadSelectionStore";
import { forkChildRollupAtom, forkChildTreeRowsAtom } from "./forkChildThreads";
import { isThreadWorking, resolveThreadAttention } from "./sidebarFork";
import "./forkSidebarHooks.css";

const COLLAPSED_KEY = "dern.fork.sidebar.collapsed-child-trees";
const MAX_COLLAPSED = 200;
const threadRoute = "/$environmentId/$threadId";

function readStoredCollapsedParents(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(COLLAPSED_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return new Set();
  }
}

let collapsedParents: Set<string> | null = null;
const collapseListenersByKey = new Map<string, Set<() => void>>();

function getCollapsedParents(): Set<string> {
  if (collapsedParents === null) {
    collapsedParents = readStoredCollapsedParents();
  }
  return collapsedParents;
}

function notifyCollapseKey(parentKey: string) {
  const listeners = collapseListenersByKey.get(parentKey);
  if (!listeners) return;
  for (const listener of listeners) listener();
}

function persistCollapsedParents(next: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== COLLAPSED_KEY) return;
    const prev = getCollapsedParents();
    const next = readStoredCollapsedParents();
    collapsedParents = next;
    for (const key of collapseListenersByKey.keys()) {
      if (prev.has(key) !== next.has(key)) notifyCollapseKey(key);
    }
  });
}

function subscribeChildTreeCollapse(parentKey: string, listener: () => void): () => void {
  let listeners = collapseListenersByKey.get(parentKey);
  if (!listeners) {
    listeners = new Set();
    collapseListenersByKey.set(parentKey, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) collapseListenersByKey.delete(parentKey);
  };
}

function toggleChildTreeCollapse(parentKey: string) {
  const current = getCollapsedParents();
  const next = new Set(current);
  const evicted: string[] = [];
  if (next.has(parentKey)) {
    next.delete(parentKey);
  } else {
    next.add(parentKey);
    while (next.size > MAX_COLLAPSED) {
      const oldest = next.values().next().value;
      if (oldest === undefined) break;
      next.delete(oldest);
      evicted.push(oldest);
    }
  }
  collapsedParents = next;
  persistCollapsedParents(next);
  notifyCollapseKey(parentKey);
  for (const key of evicted) notifyCollapseKey(key);
}

function useChildTreeCollapse(parentKey: string) {
  const collapsed = useSyncExternalStore(
    (listener) => subscribeChildTreeCollapse(parentKey, listener),
    () => getCollapsedParents().has(parentKey),
    () => false,
  );
  return [collapsed, () => toggleChildTreeCollapse(parentKey)] as const;
}

const stopRowGesture = (event: SyntheticEvent) => event.stopPropagation();

export function useHasForkChildren(parentRef: ScopedThreadRef): boolean {
  return useAtomValue(forkChildRollupAtom(threadKey(parentRef))).count > 0;
}

/** The parent card's child count. It opens and closes the tree under the card. */
export function ForkChildTreeToggle({ parentRef }: { parentRef: ScopedThreadRef }) {
  const parentKey = threadKey(parentRef);
  const rollup = useAtomValue(forkChildRollupAtom(parentKey));
  const [collapsed, toggle] = useChildTreeCollapse(parentKey);
  if (rollup.count === 0) return null;
  const noun = rollup.count === 1 ? "child thread" : "child threads";
  return (
    <button
      type="button"
      data-fork-child-toggle={rollup.status}
      aria-expanded={!collapsed}
      aria-label={`${collapsed ? "Show" : "Hide"} ${rollup.count} ${noun}`}
      className="inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-1 text-secondary-label text-xs tabular-nums hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      onPointerDown={stopRowGesture}
      onDoubleClick={stopRowGesture}
      onKeyDown={stopRowGesture}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        toggle();
      }}
    >
      {rollup.status === "working" ? (
        <CircleDashedIcon aria-hidden="true" className="size-3 text-info-foreground" />
      ) : rollup.status === "attention" ? (
        <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
      ) : null}
      <NetworkIcon aria-hidden="true" className="size-3" />
      <span>{rollup.count}</span>
      <ChevronDownIcon
        aria-hidden="true"
        className={cn("size-3 text-icon-muted", collapsed && "-rotate-90")}
      />
    </button>
  );
}

export function ChildProviderIcon({ child }: { child: EnvironmentThreadShell }) {
  const entries = useAtomValue(sidebarProviderEntriesAtom);
  const instanceId = child.runtime?.providerInstanceId ?? child.modelSelection.instanceId;
  const entry = entries.get(child.environmentId)?.get(instanceId);
  if (entry === undefined) return <span aria-hidden="true" className="size-3.5 shrink-0" />;
  return (
    <ProviderInstanceIcon
      driverKind={entry.driverKind}
      displayName={entry.displayName}
      accentColor={entry.accentColor}
      acpRegistryAgentId={entry.acpRegistryAgentId}
      acpRegistryIconUrl={entry.acpRegistryIconUrl}
      size="compact"
      className="shrink-0"
    />
  );
}

export function ChildStatus({ child }: { child: EnvironmentThreadShell }) {
  const attention = resolveThreadAttention(child);
  if (attention === "approval" || attention === "input") {
    return (
      <span className="shrink-0 font-medium text-warning-foreground">
        {attention === "approval" ? "Approval" : "Input"}
      </span>
    );
  }
  if (attention === "error") {
    return <span className="shrink-0 font-medium text-error-foreground">Failed</span>;
  }
  if (attention === "plan") {
    return <span className="shrink-0 font-medium text-info-foreground">Plan</span>;
  }
  if (isThreadWorking(child)) {
    return (
      <CircleDashedIcon
        role="img"
        aria-label="Working"
        className="size-3.5 shrink-0 text-info-foreground"
      />
    );
  }
  if (child.latestRun?.status === "completed") {
    return (
      <CircleCheckIcon
        role="img"
        aria-label="Done"
        className="size-3.5 shrink-0 text-success-foreground"
      />
    );
  }
  return null;
}

function ChildRow({
  childRef,
  hostLabel,
  onNavigate,
}: {
  childRef: ScopedThreadRef;
  hostLabel: string | null;
  onNavigate: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const child = useThreadShell(childRef);
  const machines = useEnvironmentMachines();
  if (child === null) return null;
  const attention = resolveThreadAttention(child);
  const settled = child.settledAt !== null;
  return (
    <li data-fork-sidebar-hook="" data-fork-child-row={attention ?? undefined}>
      <Link
        to={threadRoute}
        params={buildThreadRouteParams(childRef)}
        onClick={onNavigate}
        activeProps={{ "aria-current": "page" }}
        className={cn(
          "group/child flex h-7 min-w-0 items-center gap-2 rounded-lg ps-1.5 pe-2 text-xs outline-none pointer-coarse:h-11",
          "hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          "aria-[current=page]:bg-sidebar-row-selected aria-[current=page]:text-sidebar-foreground",
          attention === "approval" || attention === "input"
            ? "bg-warning/8 text-sidebar-foreground"
            : settled
              ? "text-sidebar-muted-foreground/75 hover:text-sidebar-foreground"
              : "text-sidebar-foreground/85 hover:text-sidebar-foreground",
        )}
      >
        <ChildProviderIcon child={child} />
        <span className="min-w-0 flex-1 truncate">{child.title}</span>
        <EnvironmentMachineIcon
          kind={machines.get(childRef.environmentId) ?? "server"}
          aria-label={hostLabel ?? undefined}
          className="size-3.5 shrink-0 text-secondary-label"
        />
        <ChildStatus child={child} />
      </Link>
    </li>
  );
}

/** Orchestrator children under their parent card, with settled ones folded into one line. */
export function ForkSidebarChildTree({ parentRef }: { parentRef: ScopedThreadRef }) {
  const parentKey = threadKey(parentRef);
  const rows = useAtomValue(forkChildTreeRowsAtom(parentKey));
  const thread = useThreadShell(parentRef);
  const hasKnownChildren =
    rows.shown.length + rows.folded.length + rows.settled.length > 0 ||
    (thread?.runningSubagentCount ?? 0) > 0 ||
    thread?.pendingSubagentRequest != null ||
    (thread?.pendingBackgroundTasks.some((task) => task.kind === "subagent") ?? false);
  // The server leaves long-settled children out of the list, so without this the count would drop
  // to the few still listed once the parent is closed. Skip mounting when the shell has no known
  // children or subagents so childless rows never trigger getThreadFamily RPCs.
  const { environmentId, threadId } = parentRef;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the parent's family in the thread family registry while its card has known children
  useEffect(() => {
    if (!hasKnownChildren) return;
    return threadFamilies.mount(appAtomRegistry, environmentId, threadId);
  }, [environmentId, threadId, hasKnownChildren]);
  const [collapsed] = useChildTreeCollapse(parentKey);
  const [showSettled, setShowSettled] = useState(false);
  const [showFolded, setShowFolded] = useState(false);
  const identities = useEnvironmentIdentities();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const settledCount = rows.settled.length;
  if (rows.shown.length + rows.folded.length + settledCount === 0 || collapsed) return null;
  const openRefs = showFolded ? [...rows.shown, ...rows.folded] : rows.shown;

  const labelByEnvironmentId = new Map(
    identities.map((identity) => [identity.environmentId, identity.label]),
  );
  const onNavigate = (event: MouseEvent<HTMLAnchorElement>) => {
    event.stopPropagation();
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    const selection = useThreadSelectionStore.getState();
    if (selection.selectedThreadKeys.size > 0) selection.clearSelection();
    if (isMobile) setOpenMobile(false);
  };

  const renderRow = (ref: ScopedThreadRef) => (
    <ChildRow
      key={threadKey(ref)}
      childRef={ref}
      hostLabel={labelByEnvironmentId.get(ref.environmentId) ?? null}
      onNavigate={onNavigate}
    />
  );

  return (
    <ul
      data-fork-child-tree=""
      className="m-0 list-none py-0.5 pe-0.5"
      onPointerDown={stopRowGesture}
      onContextMenu={stopRowGesture}
    >
      {openRefs.map(renderRow)}
      {rows.folded.length > 0 ? (
        <li data-fork-sidebar-hook="">
          <button
            type="button"
            aria-expanded={showFolded}
            onClick={() => setShowFolded((shown) => !shown)}
            className="flex h-6 cursor-pointer items-center rounded-lg px-1.5 text-2xs text-secondary-label hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-11"
          >
            {showFolded ? "Show fewer" : `+${rows.folded.length} more`}
          </button>
        </li>
      ) : null}
      {showSettled ? rows.settled.map(renderRow) : null}
      {settledCount > 0 ? (
        <li data-fork-sidebar-hook="">
          <button
            type="button"
            aria-expanded={showSettled}
            onClick={() => setShowSettled((shown) => !shown)}
            className="flex h-6 cursor-pointer items-center rounded-lg px-1.5 text-2xs text-secondary-label hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-11"
          >
            {showSettled ? "Hide settled" : `+${settledCount} settled`}
          </button>
        </li>
      ) : null}
    </ul>
  );
}
