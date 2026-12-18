/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { InlineButton } from "../../components/ui/button";
import { ArrowRightIcon, CheckIcon } from "lucide-react";
import { summarizeGroupDiff } from "./sidebarFork";
import {
  enterMissionFocus,
  partitionMissionMembers,
  type SidebarGroupKind,
} from "./sidebarMissionState";
import { MissionRaceMembers } from "../mission/sidebar/MissionFamilyRows";
import "./forkSidebarHooks.css";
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
  if (kind === "race") return `${members.length} runs`;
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

export function ForkSidebarHookGroup({
  groupId,
  members,
}: {
  groupId: string;
  kind: SidebarGroupKind;
  members: readonly EnvironmentThreadShell[];
  onKeepMember?: ((member: EnvironmentThreadShell) => void) | undefined;
}) {
  return <MissionRaceMembers groupId={groupId} environmentId={members[0]?.environmentId} />;
}
