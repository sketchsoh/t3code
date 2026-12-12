/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { ChevronDownIcon, CircleCheckIcon, CircleDashedIcon, NetworkIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";
import { useState, type MouseEvent, type ReactNode, type SyntheticEvent } from "react";

import { ProviderInstanceIcon } from "../../components/chat/ProviderInstanceIcon";
import { useSidebarMobile } from "../../components/ui/sidebar";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import { deriveProviderEntriesByEnvironment } from "../../providerInstances";
import { useThreadShell } from "../../state/entities";
import { EnvironmentMachineIcon } from "../../components/EnvironmentMachineIcon";
import { useEnvironmentIdentities, useEnvironmentMachines } from "../../state/environments";
import { environmentPresentations } from "../../state/presentation";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useThreadSelectionStore } from "../../threadSelectionStore";
import { forkChildRollupAtom, forkChildTreeRowsAtom } from "./forkChildThreads";
import { isThreadWorking, resolveThreadAttention } from "./sidebarFork";
import "./forkSidebarHooks.css";

const COLLAPSED_KEY = "dern.fork.sidebar.collapsed-child-trees";
const CollapsedParents = Schema.Array(Schema.String);
const NO_COLLAPSED: ReadonlyArray<string> = [];
const MAX_COLLAPSED = 200;
const threadRoute = "/$environmentId/$threadId";

function useChildTreeCollapse(parentKey: string) {
  const [stored, setStored] = useLocalStorage(COLLAPSED_KEY, NO_COLLAPSED, CollapsedParents);
  const collapsed = stored.includes(parentKey);
  const toggle = () =>
    setStored((keys) =>
      keys.includes(parentKey)
        ? keys.filter((key) => key !== parentKey)
        : [...keys, parentKey].slice(-MAX_COLLAPSED),
    );
  return [collapsed, toggle] as const;
}

const stopRowGesture = (event: SyntheticEvent) => event.stopPropagation();

/** The parent card's child count. It opens and closes the tree under the card. */
export function ForkChildTreeToggle({
  parentRef,
  fallback = null,
}: {
  parentRef: ScopedThreadRef;
  /** Shown instead when the thread has no orchestrator children. */
  fallback?: ReactNode;
}) {
  const parentKey = threadKey(parentRef);
  const rollup = useAtomValue(forkChildRollupAtom(parentKey));
  const [collapsed, toggle] = useChildTreeCollapse(parentKey);
  if (rollup.count === 0) return fallback;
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

// Instance ids repeat across environments, so a child on another machine reads that machine's.
const providerEntriesAtom = Atom.make((get) => {
  const providersByEnvironment = get(environmentPresentations.providersByEnvironmentAtom);
  return deriveProviderEntriesByEnvironment(
    [...get(environmentPresentations.serverConfigsAtom)].map(
      ([environmentId, config]) =>
        [environmentId, providersByEnvironment.get(environmentId) ?? [], config.settings] as const,
    ),
  );
}).pipe(Atom.withLabel("fork-sidebar-child-provider-entries"));

export function ChildProviderIcon({ child }: { child: EnvironmentThreadShell }) {
  const entries = useAtomValue(providerEntriesAtom);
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
  showSettled,
  onNavigate,
}: {
  childRef: ScopedThreadRef;
  hostLabel: string | null;
  showSettled: boolean;
  onNavigate: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const child = useThreadShell(childRef);
  const machines = useEnvironmentMachines();
  if (child === null || (child.settledAt !== null && !showSettled)) return null;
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
  const [collapsed] = useChildTreeCollapse(parentKey);
  const [showSettled, setShowSettled] = useState(false);
  const [showFolded, setShowFolded] = useState(false);
  const identities = useEnvironmentIdentities();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const settledCount = rows.settled.length;
  if (rows.shown.length + rows.folded.length + settledCount === 0 || collapsed) return null;
  const openRefs = showFolded ? [...rows.shown, ...rows.folded] : rows.shown;

  const labelOf = (environmentId: string) =>
    identities.find((identity) => identity.environmentId === environmentId)?.label ?? null;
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
      hostLabel={labelOf(ref.environmentId)}
      showSettled={showSettled}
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
      {rows.settled.map(renderRow)}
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
