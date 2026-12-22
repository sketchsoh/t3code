import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { formatThreadLink } from "@t3tools/shared/threadLinks";
import { useSyncExternalStore } from "react";
import { randomUUID } from "../../lib/utils";
import {
  canonicalRaceId,
  isMistActive,
  orderRaceRuns,
  raceRunLetter,
  raceRunName,
} from "../mission/mist";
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

const RACE_WINNERS_STORAGE_KEY = "t3code:mission-race-winners:v1";

export function readRecordedRaceWinner(raceId: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(RACE_WINNERS_STORAGE_KEY);
    if (!raw) return null;
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) return null;
    const map = new Map<string, string>(
      entries.filter(
        (entry): entry is [string, string] =>
          Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string",
      ),
    );
    return map.get(canonicalRaceId(raceId)) ?? map.get(raceId) ?? null;
  } catch {
    return null;
  }
}

export function resolveSidebarRaceOrder<
  T extends Pick<EnvironmentThreadShell, "environmentId" | "id">,
>(members: readonly T[], raceId: string): readonly T[] {
  const keyed = members.map((member) => ({
    member,
    key: `${member.environmentId}:${member.id}`,
    raceId,
  }));
  return orderRaceRuns(keyed, raceId).map((item) => item.member);
}

export function isSidebarRaceMistActive(
  raceId: string,
  members: readonly Pick<EnvironmentThreadShell, "environmentId" | "id">[],
  blindByRace: Readonly<Record<string, boolean>>,
): boolean {
  const winnerKey = readRecordedRaceWinner(raceId);
  const runs = members.map((member) => ({
    won: winnerKey !== null && `${member.environmentId}:${member.id}` === winnerKey,
  }));
  return isMistActive(raceId, runs, blindByRace);
}

export function formatSidebarRaceRun(index: number): {
  readonly letter: string;
  readonly name: string;
} {
  return { letter: raceRunLetter(index), name: raceRunName(index) };
}

export function isSidebarRaceFinishedUnpicked(
  raceId: string,
  members: readonly EnvironmentThreadShell[],
): boolean {
  if (readRecordedRaceWinner(raceId) !== null) return false;
  if (members.length < 2) return false;
  if (members.some((member) => isThreadWorking(member))) return false;
  return members.some((member) => member.latestRun?.status === "completed");
}
