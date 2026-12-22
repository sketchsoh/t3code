/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { Link, useNavigate } from "@tanstack/react-router";
import { secondTick, toServerClock } from "@t3tools/client-runtime/clock";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  formatWorkingDurationLabel,
  resolveThreadWorkingStartedAt,
  workingDurationShownMs,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";

import { formatModelSlugName } from "@t3tools/shared/model";
import { useMessages } from "gt-react";
import { ArrowRightIcon, CheckIcon } from "lucide-react";
import { useSyncExternalStore, type MouseEvent } from "react";

import { InlineButton } from "../../components/ui/button";
import { useSidebarMobile } from "../../components/ui/sidebar";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useThreadSelectionStore } from "../../threadSelectionStore";
import { useMissionStore } from "../mission/stores";
import { isThreadWorking, summarizeGroupDiff } from "./sidebarFork";
import {
  enterMissionFocus,
  formatSidebarRaceRun,
  isSidebarRaceMistActive,
  partitionMissionMembers,
  resolveSidebarRaceOrder,
  selectHookPreviewMembers,
  type SidebarGroupKind,
} from "./sidebarMissionState";
import { ChildProviderIcon, ChildStatus } from "./ForkSidebarChildTree";
import "./forkSidebarHooks.css";

const threadRoute = "/$environmentId/$threadId";
const hookLinkClass =
  "group/hook-link aria-[current=page]:bg-sidebar-row-selected flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded-sm text-sidebar-foreground/80 outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11";

export function ForkSidebarHookDiff({ diff }: { diff: ReturnType<typeof summarizeGroupDiff> }) {
  if (diff.additions === 0 && diff.deletions === 0) return null;
  return (
    <span
      data-fork-group-rollup="true"
      className="inline-flex shrink-0 items-center gap-1 font-mono tabular-nums"
    >
      {diff.additions > 0 ? (
        <span data-fork-diff-add="true" className="text-success-foreground">
          +{diff.additions}
        </span>
      ) : null}
      {diff.deletions > 0 ? (
        <span data-fork-diff-del="true" className="text-destructive">
          -{diff.deletions}
        </span>
      ) : null}
    </span>
  );
}

export function ForkSidebarGroupPullRequest({
  diff,
}: {
  diff: ReturnType<typeof summarizeGroupDiff>;
}) {
  if (diff.prNumber === null) return null;
  return (
    <span
      data-fork-group-pr={diff.checksState ?? "unknown"}
      className="inline-flex shrink-0 items-center gap-0.5 font-mono tabular-nums"
    >
      #{diff.prNumber}
      {diff.checksState === "passing" ? (
        <CheckIcon
          role="img"
          aria-label="Checks passing"
          className="size-3 text-success-foreground"
        />
      ) : null}
    </span>
  );
}

export function ForkSidebarGroupProgress({
  members,
  kind,
  partial,
}: {
  members: readonly EnvironmentThreadShell[];
  kind: SidebarGroupKind;
  partial: boolean;
}) {
  if (kind === "race") return "Race";
  const { blocked, running, completed } = partitionMissionMembers(members);
  if (members.length <= 1 && !partial) {
    if (blocked.some((member) => member.hasActionableProposedPlan)) return "Plan";
    if (running.length === 0) return null;
  }
  const completedCount = completed.filter(
    (member) => member.latestRun?.status === "completed" || member.settledAt !== null,
  ).length;
  return (
    <>
      {running.length > 0 ? (
        <span aria-label="Running" role="img" className="size-1.5 rounded-full bg-info" />
      ) : null}
      {members.length > 1 || partial
        ? `${completedCount}/${members.length}${partial ? "+" : ""}`
        : null}
    </>
  );
}

export function ForkSidebarGroupFocus({
  groupId,
  hiddenCount,
}: {
  groupId: string;
  hiddenCount?: number;
}) {
  return (
    <InlineButton
      tone="muted"
      touchTarget="padded"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => enterMissionFocus(groupId)}
    >
      {hiddenCount === undefined ? (
        "Focus"
      ) : (
        <>
          {hiddenCount} more {hiddenCount === 1 ? "thread" : "threads"} · Focus
          <ArrowRightIcon aria-hidden="true" className="size-3" />
        </>
      )}
    </InlineButton>
  );
}

const subscribeToFixedDuration = () => () => {};

function RaceElapsed({ member }: { member: EnvironmentThreadShell }) {
  const m = useMessages();
  const startedAt = isThreadWorking(member) ? resolveThreadWorkingStartedAt(member) : null;
  const runningSince = startedAt ? Date.parse(startedAt) : null;
  const readDuration = () =>
    runningSince === null
      ? 0
      : workingDurationShownMs(
          toServerClock(member.environmentId, secondTick.getSnapshot()) - runningSince,
        );
  const runningDuration = useSyncExternalStore(
    runningSince === null ? subscribeToFixedDuration : secondTick.subscribe,
    readDuration,
    readDuration,
  );
  const run = member.latestRun;
  const elapsed =
    runningSince !== null
      ? runningDuration
      : run?.startedAt && run.completedAt
        ? Date.parse(run.completedAt) - Date.parse(run.startedAt)
        : null;
  if (elapsed === null || !Number.isFinite(elapsed) || elapsed < 0) return null;
  return <span className="tabular-nums">{formatWorkingDurationLabel(elapsed, m)}</span>;
}

export function ForkSidebarHookGroup({
  groupId,
  kind,
  members,
  onKeepMember,
}: {
  groupId: string;
  kind: SidebarGroupKind;
  members: readonly EnvironmentThreadShell[];
  onKeepMember?: ((member: EnvironmentThreadShell) => void) | undefined;
}) {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const blindByRace = useMissionStore((state) => state.race.blindByRace);
  const mist = kind === "race" && isSidebarRaceMistActive(groupId, members, blindByRace);
  const orderedMembers = mist ? resolveSidebarRaceOrder(members, groupId) : members;
  const { shown, hiddenCount } = mist
    ? {
        shown: orderedMembers.slice(0, 4),
        hiddenCount: Math.max(0, orderedMembers.length - 4),
      }
    : selectHookPreviewMembers(members, kind);

  function prepareThreadNavigation() {
    const selection = useThreadSelectionStore.getState();
    if (selection.selectedThreadKeys.size > 0) selection.clearSelection();
    if (isMobile) setOpenMobile(false);
  }

  function onOpenThread(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    prepareThreadNavigation();
  }

  return (
    <ul className="m-0 list-none py-0 pr-1 text-xs">
      {shown.map((member, index) => {
        const ref = scopeThreadRef(member.environmentId, member.id);
        const params = buildThreadRouteParams(ref);
        const blindRun = mist ? formatSidebarRaceRun(index) : null;
        return (
          <li
            key={`${member.environmentId}:${member.id}`}
            data-fork-sidebar-hook=""
            className="flex items-center gap-2"
          >
            <Link
              to={threadRoute}
              params={params}
              activeProps={{ "aria-current": "page" }}
              className={hookLinkClass}
              onClick={onOpenThread}
            >
              {blindRun ? (
                <span
                  aria-hidden="true"
                  data-blind-run-mark={blindRun.letter}
                  className="grid size-4 shrink-0 place-items-center rounded bg-sidebar-row-selected text-2xs font-semibold text-sidebar-foreground"
                >
                  {blindRun.letter}
                </span>
              ) : (
                <ChildProviderIcon child={member} />
              )}
              <span className="min-w-0 flex-1 truncate">
                {blindRun ? blindRun.name : formatModelSlugName(member.modelSelection.model)}
                <span className="sr-only">: {blindRun ? blindRun.name : member.title}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground">
                <ChildStatus child={member} />
                <RaceElapsed member={member} />
                <ForkSidebarHookDiff diff={summarizeGroupDiff([member])} />
              </span>
            </Link>
            {members.length > 1 && (
              <InlineButton
                tone="muted"
                touchTarget="padded"
                aria-label={blindRun ? `Keep ${blindRun.name}` : `Keep ${member.title}`}
                onClick={() => {
                  onKeepMember?.(member);
                  prepareThreadNavigation();
                  void navigate({ to: threadRoute, params });
                }}
              >
                Keep
              </InlineButton>
            )}
          </li>
        );
      })}
      {hiddenCount > 0 ? (
        <li data-fork-sidebar-hook="" className="flex min-h-7 items-center pointer-coarse:min-h-11">
          <ForkSidebarGroupFocus groupId={groupId} hiddenCount={hiddenCount} />
        </li>
      ) : null}
    </ul>
  );
}
