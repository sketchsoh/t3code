import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { formatThreadLink } from "@t3tools/shared/threadLinks";
import { useSyncExternalStore } from "react";
import { randomUUID } from "../../lib/utils";
import { isThreadWorking, resolveThreadAttention } from "./sidebarFork";

export type SidebarGroupKind = "mission" | "race" | "bug" | "milestone";

export function classifyThreadGroupKind(groupId: string): SidebarGroupKind {
  if (groupId.startsWith("race-")) return "race";
  if (groupId.startsWith("bug-")) return "bug";
  if (groupId.startsWith("milestone-")) return "milestone";
  return "mission";
}

export function buildTypedGroupId(kind: SidebarGroupKind, slug?: string): string {
  const prefix = `${kind}-`;
  const suffix = slug
    ?.trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return prefix + (suffix || randomUUID()).slice(0, 64 - prefix.length);
}

export function isDefaultGitBranch(branch: string | null | undefined): boolean {
  const normalized = branch?.trim().toLowerCase() ?? "";
  return normalized === "" || normalized === "main" || normalized === "master";
}

export function partitionSidebarFilterChips<
  T extends { id: string; priority: number; widthEstimate: number },
>(
  chips: readonly T[],
  availableWidth: number,
  overflowButtonWidth = 44,
): { visible: readonly T[]; overflow: readonly T[] } {
  const totalWidth = chips.reduce((sum, chip) => sum + chip.widthEstimate, 0);
  if (totalWidth <= availableWidth) return { visible: chips, overflow: [] };

  const ranked = chips
    .map((chip, index) => ({ chip, index }))
    .sort((a, b) => a.chip.priority - b.chip.priority);
  const visibleIndexes = new Set<number>();
  let remainingWidth = availableWidth - overflowButtonWidth;
  for (const { chip, index } of ranked) {
    if (chip.widthEstimate > remainingWidth) break;
    visibleIndexes.add(index);
    remainingWidth -= chip.widthEstimate;
  }

  const visible: T[] = [];
  const overflow: T[] = [];
  chips.forEach((chip, index) => {
    (visibleIndexes.has(index) ? visible : overflow).push(chip);
  });
  return { visible, overflow };
}

export function partitionMissionMembers(members: readonly EnvironmentThreadShell[]): {
  blocked: readonly EnvironmentThreadShell[];
  running: readonly EnvironmentThreadShell[];
  completed: readonly EnvironmentThreadShell[];
} {
  const blocked: EnvironmentThreadShell[] = [];
  const running: EnvironmentThreadShell[] = [];
  const completed: EnvironmentThreadShell[] = [];
  for (const member of members) {
    if (resolveThreadAttention(member) !== null) blocked.push(member);
    else if (isThreadWorking(member)) running.push(member);
    else completed.push(member);
  }
  return { blocked, running, completed };
}

export function selectHookPreviewMembers(
  members: readonly EnvironmentThreadShell[],
  kind: SidebarGroupKind,
  maxVisible = kind === "race" ? 4 : 2,
): { shown: readonly EnvironmentThreadShell[]; hiddenCount: number } {
  const limit = Math.max(0, maxVisible);
  if (kind === "race") {
    const shown = members
      .toSorted(
        (a, b) =>
          Number(isThreadWorking(b)) - Number(isThreadWorking(a)) ||
          Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
      )
      .slice(0, Math.min(limit, 4));
    return { shown, hiddenCount: members.length - shown.length };
  }

  const { blocked, running } = partitionMissionMembers(members);
  const shown = [...blocked, ...running].slice(0, limit);
  return { shown, hiddenCount: members.length - shown.length };
}

export function buildMissionBriefPrompt(
  groupName: string,
  members: readonly EnvironmentThreadShell[],
): string {
  const threadLines = members.slice(0, 30).map((member) => {
    const link = formatThreadLink(
      { environmentId: member.environmentId, threadId: member.id },
      member.title,
    );
    return `- ${link}`;
  });
  const remainder = members.length - threadLines.length;
  if (remainder > 0) {
    threadLines.push(`- ${remainder} more ${remainder === 1 ? "thread" : "threads"} omitted.`);
  }

  return [
    `Catch me up on what happened in ${groupName.trim().replace(/\s+/g, " ")} while I was away.`,
    "Summarize what changed, what needs my attention, and what to do next.",
    "",
    ...threadLines,
  ]
    .join("\n")
    .trimEnd();
}

let missionFocusGroupId: string | null = null;
const missionFocusListeners = new Set<() => void>();

function subscribeToMissionFocus(listener: () => void): () => void {
  missionFocusListeners.add(listener);
  return () => missionFocusListeners.delete(listener);
}

function setMissionFocusGroupId(groupId: string | null): void {
  if (missionFocusGroupId === groupId) return;
  missionFocusGroupId = groupId;
  for (const listener of missionFocusListeners) listener();
}

export function enterMissionFocus(groupId: string): void {
  setMissionFocusGroupId(groupId);
}

export function exitMissionFocus(): void {
  setMissionFocusGroupId(null);
}

export function getMissionFocusGroupId(): string | null {
  return missionFocusGroupId;
}

export function useMissionFocusGroupId(): string | null {
  return useSyncExternalStore(subscribeToMissionFocus, getMissionFocusGroupId, () => null);
}
