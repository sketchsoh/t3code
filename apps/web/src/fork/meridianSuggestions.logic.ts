import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";

export type MeridianSuggestionThread = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "projectId"
  | "id"
  | "title"
  | "latestUserMessageAt"
  | "updatedAt"
  | "archivedAt"
  | "deletedAt"
  | "settledAt"
  | "settledOverride"
  | "pullRequests"
  | "snoozedUntil"
  | "delegatedFrom"
  | "lineage"
  | "runtime"
>;

function threadActivityMs(thread: MeridianSuggestionThread): number {
  const parsed = Date.parse(thread.latestUserMessageAt ?? thread.updatedAt);
  return Number.isFinite(parsed) ? parsed : 0;
}

function threadInScope(
  thread: MeridianSuggestionThread,
  activeProjectRef: ScopedProjectRef | null,
): boolean {
  if (thread.archivedAt !== null || thread.deletedAt !== null) return false;
  if (
    activeProjectRef === null ||
    thread.delegatedFrom ||
    thread.lineage.relationshipToParent === "subagent"
  )
    return false;
  return (
    thread.environmentId === activeProjectRef.environmentId &&
    thread.projectId === activeProjectRef.projectId
  );
}

export function scopedMeridianThreads(
  threads: readonly MeridianSuggestionThread[],
  activeProjectRef: ScopedProjectRef | null,
): MeridianSuggestionThread[] {
  return threads
    .filter((thread) => threadInScope(thread, activeProjectRef))
    .toSorted((left, right) => threadActivityMs(right) - threadActivityMs(left));
}

export function buildMeridianSuggestions(
  threads: readonly MeridianSuggestionThread[],
  nowMs: number,
  hasChanges = false,
) {
  const active = threads.filter(
    (thread) => !thread.snoozedUntil || Date.parse(thread.snoozedUntil) <= nowMs,
  );
  const unfinished = active.find(
    (thread) =>
      !threadRuntimeIsActive(thread.runtime) &&
      thread.title.trim() &&
      thread.latestUserMessageAt &&
      thread.settledAt === null &&
      thread.settledOverride !== "settled",
  );
  let failure: ThreadPullRequestLink | undefined;
  let edits: ThreadPullRequestLink | undefined;
  let latestEdit = nowMs - 7 * 24 * 60 * 60 * 1000;
  for (const thread of active) {
    for (const pr of thread.pullRequests) {
      if (pr.snapshot?.state !== "open") continue;
      if (
        pr.snapshot.checksState === "failing" ||
        (pr.snapshot.checksState == null && pr.watch?.failedChecks.length)
      ) {
        failure ??= pr;
      }
      if (hasChanges || !pr.snapshot.changedFiles) continue;
      const updatedAt = Date.parse(pr.snapshot.updatedAt ?? pr.linkedAt);
      if (updatedAt > latestEdit) {
        latestEdit = updatedAt;
        edits = pr;
      }
    }
    if (failure && hasChanges) break;
  }
  return { unfinished, failure, edits };
}
