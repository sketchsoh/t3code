import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

export type ThreadAttentionKind = "input" | "approval" | "error" | "plan";

export type EnvHueKind = "desktop" | "mac" | "remote";

export function resolveThreadAttention(thread: EnvironmentThreadShell): ThreadAttentionKind | null {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return "approval";
  }
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return "input";
  }
  if (thread.runtime?.status === "failed" || thread.latestRun?.status === "failed") {
    return "error";
  }
  if (thread.hasActionableProposedPlan) {
    return "plan";
  }
  return null;
}

export function isThreadWorking(thread: EnvironmentThreadShell): boolean {
  const status = thread.runtime?.status;
  return (
    thread.remoteWorking ||
    status === "preparing" ||
    status === "queued" ||
    status === "starting" ||
    status === "running" ||
    status === "waiting"
  );
}

export function resolveEnvHue(label: string | null | undefined): EnvHueKind {
  const lower = (label ?? "").toLowerCase();
  if (lower.includes("mac") || lower.includes("darwin") || lower.includes("book")) {
    return "mac";
  }
  if (
    lower.includes("desktop") ||
    lower.includes("cachy") ||
    lower.includes("local") ||
    lower === ""
  ) {
    return "desktop";
  }
  return "remote";
}

export interface GroupDiffRollup {
  readonly additions: number;
  readonly deletions: number;
  readonly prNumber: number | null;
  readonly checksState: string | null;
}

export function summarizeGroupDiff(members: readonly EnvironmentThreadShell[]): GroupDiffRollup {
  let additions = 0;
  let deletions = 0;
  const seenPrs = new Set<string>();
  let sharedPrNumber: number | null = null;
  let sharedChecks: string | null = null;

  for (const member of members) {
    for (const pr of member.pullRequests) {
      const key = `${pr.repository}:${pr.number}`;
      if (seenPrs.has(key)) continue;
      seenPrs.add(key);
      const snap = pr.snapshot;
      if (snap) {
        additions += snap.additions ?? 0;
        deletions += snap.deletions ?? 0;
        if (seenPrs.size === 1) {
          sharedPrNumber = pr.number;
          sharedChecks = snap.checksState ?? null;
        } else {
          sharedPrNumber = null;
          sharedChecks = null;
        }
      }
    }
  }

  return {
    additions,
    deletions,
    prNumber: sharedPrNumber,
    checksState: sharedChecks,
  };
}

export function summarizeGroupSharedBranch(
  members: readonly EnvironmentThreadShell[],
): string | null {
  if (members.length === 0) return null;
  const first = members[0]?.branch ?? null;
  if (!first) return null;
  return members.every((m) => m.branch === first) ? first : null;
}
