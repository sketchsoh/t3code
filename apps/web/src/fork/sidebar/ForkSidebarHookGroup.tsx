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
import type { ScopedThreadRef } from "@t3tools/contracts";
import { formatModelSlugName } from "@t3tools/shared/model";
import { useMessages } from "gt-react";
import { ArrowRightIcon, CheckIcon } from "lucide-react";
import { useSyncExternalStore, type MouseEvent } from "react";

import { InlineButton } from "../../components/ui/button";
import { useSidebarMobile } from "../../components/ui/sidebar";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useThreadSelectionStore } from "../../threadSelectionStore";
import { isThreadWorking, resolveThreadAttention, summarizeGroupDiff } from "./sidebarFork";
import {
  enterMissionFocus,
  partitionMissionMembers,
  selectHookPreviewMembers,
  type SidebarGroupKind,
} from "./sidebarMissionState";
import "./forkSidebarHooks.css";

const threadRoute = "/$environmentId/$threadId";
const hookLinkClass =
  "group/hook-link flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded-sm text-sidebar-foreground/80 outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11";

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
  onSettleLosingThreads,
}: {
  groupId: string;
  kind: SidebarGroupKind;
  members: readonly EnvironmentThreadShell[];
  onSettleLosingThreads?: (threads: readonly ScopedThreadRef[]) => void;
}) {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const { shown, hiddenCount } = selectHookPreviewMembers(members, kind);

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
      {shown.map((member) => {
        const ref = scopeThreadRef(member.environmentId, member.id);
        const params = buildThreadRouteParams(ref);
        return (
          <li
            key={`${member.environmentId}:${member.id}`}
            data-fork-sidebar-hook=""
            className="flex items-center gap-2"
          >
            {kind === "race" ? (
              <>
                <Link
                  to={threadRoute}
                  params={params}
                  className={hookLinkClass}
                  onClick={onOpenThread}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {formatModelSlugName(member.modelSelection.model)}
                    <span className="sr-only">: {member.title}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground">
                    <RaceElapsed member={member} />
                    <ForkSidebarHookDiff diff={summarizeGroupDiff([member])} />
                  </span>
                </Link>
                <InlineButton
                  tone="muted"
                  touchTarget="padded"
                  aria-label={`Keep ${member.title}`}
                  onClick={() => {
                    if (onSettleLosingThreads) {
                      const losingThreads = members
                        .filter((sibling) => sibling !== member && sibling.settledAt === null)
                        .map((sibling) => scopeThreadRef(sibling.environmentId, sibling.id));
                      if (losingThreads.length) onSettleLosingThreads(losingThreads);
                    } else {
                      prepareThreadNavigation();
                      void navigate({ to: threadRoute, params });
                    }
                  }}
                >
                  Keep
                </InlineButton>
              </>
            ) : (
              <Link
                to={threadRoute}
                params={params}
                className={hookLinkClass}
                onClick={onOpenThread}
              >
                <span className="min-w-0 flex-1 truncate">{member.title}</span>
                {resolveThreadAttention(member) !== null ? (
                  <>
                    <span className="shrink-0 text-2xs text-warning-foreground">Needs you</span>
                    <span className="shrink-0 font-medium group-hover/hook-link:underline">
                      Review
                    </span>
                  </>
                ) : (
                  <span className="flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground">
                    <span aria-hidden="true" className="flex items-center gap-0.5 text-info">
                      <span className="size-1 rounded-full bg-current" />
                      <span className="size-1 rounded-full bg-current" />
                    </span>
                    Running
                  </span>
                )}
              </Link>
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
