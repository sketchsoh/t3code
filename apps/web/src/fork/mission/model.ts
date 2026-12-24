/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { GODS, GOD_IDS, godOfThread, type GodId } from "../cabins/cabins";

export type MissionState =
  | "ask"
  | "permit"
  | "plan"
  | "race"
  | "failed"
  | "done"
  | "pr"
  | "running"
  | "ci"
  | "dep"
  | "limit"
  | "offline"
  | "stale"
  | "stopped"
  | "settled";

export type MissionBucket = "you" | "res" | "run" | "wait" | "snooze" | "set";
export type MissionTone = "warn" | "bad" | "good" | "info" | "mut";
export type MissionGroupKind = "mission" | "race" | "bug" | "milestone";
export type MissionFamilyKind = "single" | "agents" | "race";
export type MissionStatusFilter = "all" | MissionBucket;
export type MissionGroupBy = "cabin" | "project" | "status" | "harness" | "machine" | "age";
export type MissionAgeFilter = "any" | "today" | "week" | "older";

export interface MissionStateMeta {
  readonly tone: MissionTone;
  readonly label: string;
  readonly icon: string;
  readonly bucket: MissionBucket;
}

export const MISSION_STATE_META: Readonly<Record<MissionState, MissionStateMeta>> = {
  ask: { tone: "warn", label: "Your call", icon: "circle-help", bucket: "you" },
  permit: { tone: "warn", label: "Permission", icon: "lock-open", bucket: "you" },
  plan: { tone: "warn", label: "Plan ready", icon: "list-todo", bucket: "you" },
  race: { tone: "warn", label: "Pick one", icon: "trophy", bucket: "you" },
  failed: { tone: "bad", label: "Failed", icon: "triangle-alert", bucket: "you" },
  done: { tone: "good", label: "Done", icon: "circle-check", bucket: "res" },
  pr: { tone: "good", label: "Ready to merge", icon: "git-pull-request", bucket: "res" },
  running: { tone: "info", label: "Working", icon: "circle-dashed", bucket: "run" },
  ci: { tone: "mut", label: "On CI", icon: "clock", bucket: "wait" },
  dep: { tone: "mut", label: "On an agent", icon: "network", bucket: "wait" },
  limit: { tone: "mut", label: "Limit", icon: "hourglass", bucket: "wait" },
  offline: { tone: "mut", label: "Offline", icon: "wifi-off", bucket: "wait" },
  stale: { tone: "mut", label: "Stale", icon: "history", bucket: "wait" },
  stopped: { tone: "mut", label: "Stopped", icon: "minus", bucket: "res" },
  settled: { tone: "mut", label: "Settled", icon: "check", bucket: "set" },
};

export const MISSION_STATES = Object.keys(MISSION_STATE_META) as readonly MissionState[];

export const MISSION_BUCKETS: readonly MissionBucket[] = [
  "you",
  "res",
  "run",
  "wait",
  "snooze",
  "set",
];

export const MISSION_BUCKET_LABELS: Readonly<Record<MissionBucket, string>> = {
  you: "Needs you",
  res: "Finished",
  run: "Working",
  wait: "Waiting",
  snooze: "Snoozed",
  set: "Settled",
};

export const MISSION_BUCKET_STATUS_LABELS: Readonly<Record<MissionBucket, string>> = {
  you: "Needs you",
  res: "Finished",
  run: "Working",
  wait: "Waiting",
  snooze: "Snoozed",
  set: "Settled",
};

export const MISSION_BUCKET_ICONS: Readonly<Record<MissionBucket, string>> = {
  you: "circle-help",
  res: "history",
  run: "circle-dashed",
  wait: "hourglass",
  snooze: "clock",
  set: "check",
};

const YOU_STATES: ReadonlySet<MissionState> = new Set(["ask", "permit", "plan", "race", "failed"]);
const WAITING_STATES: ReadonlySet<MissionState> = new Set(["ask", "permit", "plan", "failed"]);

export const NOT_REPORTED_LABEL = "Not reported";
export const MISSION_DAY_MS = 24 * 60 * 60 * 1000;

export interface MissionProject {
  readonly id: string;
  readonly name: string;
}

export interface MissionPullRequest {
  readonly number: number;
  readonly url: string | null;
  readonly title: string | null;
  /** `open`, `closed` or `merged` as reported by the host. */
  readonly state: string | null;
  readonly isDraft: boolean;
  readonly checksState: "passing" | "failing" | "pending" | null;
  readonly mergeability: "mergeable" | "conflicting" | "unknown" | null;
  readonly repository: string | null;
  readonly projectId: string | null;
  readonly host: string | null;
  readonly headSha: string | null;
}

export interface MissionChangeCounts {
  readonly files: number | null;
  readonly additions: number | null;
  readonly deletions: number | null;
}

export interface MissionFileChange {
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
}

export interface MissionMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  /** Epoch milliseconds. */
  readonly at: number | null;
}

export interface MissionThread {
  readonly key: string;
  readonly environmentId: string;
  readonly threadId: string;
  readonly title: string;
  readonly project: MissionProject | null;
  readonly environmentLabel: string | null;
  readonly environmentIcon: string | null;
  readonly environmentOs?: string | null;
  readonly providerInstanceId: string;
  readonly driverKind: string;
  readonly model: string | null;
  readonly branch: string | null;
  readonly state: MissionState;
  /** Epoch milliseconds. */
  readonly since: number;
  readonly line: string | null;
  readonly pinned: boolean;
  readonly unread: boolean;
  /** ISO timestamp. */
  readonly snoozedUntil: string | null;
  readonly parentKey: string | null;
  readonly groupId: string | null;
  readonly groupKind: MissionGroupKind | null;
  readonly groupTitle: string | null;
  readonly changes: MissionChangeCounts;
  readonly pullRequest: MissionPullRequest | null;
  readonly lastError: string | null;
  readonly prompt: string | null;
  readonly raceId: string | null;
  readonly won: boolean;
  readonly afterKeys: readonly string[];
  readonly tests: string | null;
  readonly workedFor: string | null;
  /** Epoch milliseconds of the latest run; null when it has not started or ended. */
  readonly startedAt: number | null;
  readonly endedAt: number | null;
  /** How the latest run ended. Settling a thread replaces `state`, so this keeps the result. */
  readonly outcome: "done" | "failed" | "stopped" | null;
  readonly tokens: string | null;
  readonly artifactCount: number | null;
  /** Epoch milliseconds. */
  readonly updatedAt: number | null;
  readonly say: string | null;
  readonly messages: readonly MissionMessage[];
  readonly planSteps: readonly string[] | null;
  readonly files: readonly MissionFileChange[];
  readonly finishLine: string | null;
}

export interface MissionFamily {
  readonly lead: string;
  readonly members: readonly string[];
  readonly kind: MissionFamilyKind;
  readonly front: string;
  readonly bucket: MissionBucket;
  readonly statusLabel: string;
  readonly statusTone: MissionTone;
  readonly title: string;
  readonly working: boolean;
  readonly pinned: boolean;
  readonly since: number;
  readonly needYouCount: number;
  readonly doneCount: number;
  readonly raceId: string | null;
  readonly groupId: string | null;
}

export interface MissionGroups {
  readonly id: string;
  readonly label: string;
  readonly icon: string | null;
  readonly families: readonly MissionFamily[];
}

export interface MissionFilters {
  readonly status: MissionStatusFilter;
  readonly harnessIds: readonly string[];
  readonly environment: string | null;
  readonly query: string;
  readonly groupBy: MissionGroupBy;
  readonly age: MissionAgeFilter;
}

export interface MissionFilterContext {
  /** Epoch milliseconds. */
  readonly now: number;
  readonly harnessLabels?: ReadonlyMap<string, string>;
}

export interface MissionGroupContext {
  readonly projectOrder?: readonly string[];
  readonly harnessOrder?: readonly string[];
  readonly harnessLabels?: ReadonlyMap<string, string>;
  readonly harnessIcons?: ReadonlyMap<string, string>;
  readonly environmentOrder?: readonly string[];
  readonly environmentIcons?: ReadonlyMap<string, string>;
  readonly racingBucketLabel?: string;
}

export const EMPTY_MISSION_FILTERS: MissionFilters = {
  status: "all",
  harnessIds: [],
  environment: null,
  query: "",
  groupBy: "cabin",
  age: "any",
};

export function missionThreadKey(environmentId: string, threadId: string): string {
  return scopedThreadKey(
    scopeThreadRef(EnvironmentId.make(environmentId), ThreadId.make(threadId)),
  );
}

export function missionHarnessKey(environmentId: string, providerInstanceId: string): string {
  return `${environmentId}:${providerInstanceId}`;
}

export function missionStateMeta(state: MissionState): MissionStateMeta {
  return MISSION_STATE_META[state];
}

export function missionStateTone(state: MissionState): MissionTone {
  return MISSION_STATE_META[state].tone;
}

export function missionStateLabel(state: MissionState): string {
  return MISSION_STATE_META[state].label;
}

export function missionStateIcon(state: MissionState): string {
  return MISSION_STATE_META[state].icon;
}

export function missionBucket(state: MissionState): MissionBucket {
  return MISSION_STATE_META[state].bucket;
}

export function missionSnoozeActive(
  thread: Pick<MissionThread, "snoozedUntil">,
  now: number,
): boolean {
  if (thread.snoozedUntil === null) return false;
  const until = Date.parse(thread.snoozedUntil);
  return Number.isFinite(until) && until > now;
}

export function missionThreadBucket(
  thread: MissionThread,
  now: number = Date.now(),
): MissionBucket {
  if (missionSnoozeActive(thread, now)) return "snooze";
  return missionBucket(thread.state);
}

export function isMissionThreadOk(state: MissionState): boolean {
  return state === "done" || state === "settled";
}

export function isMissionThreadComplete(thread: MissionThread): boolean {
  return isMissionThreadOk(thread.state);
}

export function isMissionRaceMember(thread: MissionThread): boolean {
  return thread.raceId !== null;
}

export function indexMissionThreads(
  threads: readonly MissionThread[],
): ReadonlyMap<string, MissionThread> {
  return new Map(threads.map((thread) => [thread.key, thread]));
}

export function missionThreadsOf(
  threads: ReadonlyMap<string, MissionThread>,
): readonly MissionThread[] {
  return [...threads.values()];
}

export function leadOfThread(
  threads: ReadonlyMap<string, MissionThread>,
  key: string,
): string | null {
  let current = threads.get(key);
  if (current === undefined) return null;
  const visited = new Set<string>();
  while (current.parentKey !== null && !visited.has(current.key)) {
    visited.add(current.key);
    const parent = threads.get(current.parentKey);
    if (parent === undefined) break;
    current = parent;
  }
  const raceId = current.raceId;
  if (raceId === null) return current.key;
  let raceLead: MissionThread | null = null;
  for (const thread of threads.values()) {
    if (thread.raceId !== raceId) continue;
    if (raceLead === null) raceLead = thread;
    if (thread.won) return thread.key;
  }
  return raceLead?.key ?? current.key;
}

function threadMaps(threads: ReadonlyMap<string, MissionThread>): {
  readonly children: ReadonlyMap<string, readonly string[]>;
  readonly races: ReadonlyMap<string, readonly string[]>;
} {
  const children = new Map<string, string[]>();
  const races = new Map<string, string[]>();
  for (const thread of threads.values()) {
    if (thread.parentKey !== null) {
      const siblings = children.get(thread.parentKey);
      if (siblings) siblings.push(thread.key);
      else children.set(thread.parentKey, [thread.key]);
    }
    if (thread.raceId !== null) {
      const race = races.get(thread.raceId);
      if (race) race.push(thread.key);
      else races.set(thread.raceId, [thread.key]);
    }
  }
  return { children, races };
}

function raceLeadKey(
  threads: ReadonlyMap<string, MissionThread>,
  raceId: string,
  races: ReadonlyMap<string, readonly string[]>,
): string | null {
  const members = races.get(raceId);
  if (members === undefined) return null;
  for (const key of members) {
    if (threads.get(key)?.won === true) return key;
  }
  return members[0] ?? null;
}

function collectDescendants(
  startKeys: readonly string[],
  children: ReadonlyMap<string, readonly string[]>,
  threads: ReadonlyMap<string, MissionThread>,
  out: string[],
  seen: Set<string>,
): void {
  const stack = [...startKeys].reverse();
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (seen.has(current)) continue;
    seen.add(current);
    if (!threads.has(current)) continue;
    out.push(current);
    const kids = children.get(current);
    if (kids) {
      for (let index = kids.length - 1; index >= 0; index -= 1) stack.push(kids[index]!);
    }
  }
}

function membersFromMaps(
  threads: ReadonlyMap<string, MissionThread>,
  leadKey: string,
  maps: ReturnType<typeof threadMaps>,
): readonly string[] {
  const lead = threads.get(leadKey);
  if (lead === undefined) return [];
  if (lead.raceId !== null) {
    const runs = maps.races.get(lead.raceId) ?? [leadKey];
    const members: string[] = [];
    const seen = new Set<string>();
    collectDescendants(runs, maps.children, threads, members, seen);
    return members;
  }
  const members: string[] = [];
  collectDescendants([leadKey], maps.children, threads, members, new Set());
  return members;
}

export function familyMembersOf(
  threads: ReadonlyMap<string, MissionThread>,
  key: string,
): readonly string[] {
  const leadKey = leadOfThread(threads, key);
  if (leadKey === null) return [];
  const maps = threadMaps(threads);
  return membersFromMaps(threads, leadKey, maps);
}

export function frontKeyOf(
  threads: ReadonlyMap<string, MissionThread>,
  leadKey: string,
  membersArg?: readonly string[],
  now: number = Date.now(),
): string | null {
  const lead = threads.get(leadKey);
  if (lead === undefined) return null;
  if (missionSnoozeActive(lead, now) || lead.won) return lead.key;
  const members = membersArg ?? familyMembersOf(threads, leadKey);
  if (members.length < 2) return lead.key;
  if (lead.raceId !== null) {
    for (const memberKey of members) {
      const member = threads.get(memberKey);
      if (member !== undefined && WAITING_STATES.has(member.state)) return memberKey;
    }
    for (const memberKey of members) {
      if (threads.get(memberKey)?.state === "running") return memberKey;
    }
    for (const memberKey of members) {
      if (threads.get(memberKey)?.state === "race") return memberKey;
    }
    return lead.key;
  }
  for (const memberKey of members) {
    if (memberKey === lead.key) continue;
    const member = threads.get(memberKey);
    if (member !== undefined && YOU_STATES.has(member.state)) return memberKey;
  }
  return lead.key;
}

export function isFamilyWorking(
  threads: ReadonlyMap<string, MissionThread>,
  family: Pick<MissionFamily, "lead" | "front" | "members">,
): boolean {
  const lead = threads.get(family.lead);
  if (lead === undefined || lead.state !== "dep" || family.front !== family.lead) return false;
  return family.members.some((key) => threads.get(key)?.state === "running");
}

export function familyBucket(
  threads: ReadonlyMap<string, MissionThread>,
  family: Pick<MissionFamily, "lead" | "front" | "members">,
  now: number = Date.now(),
): MissionBucket {
  const lead = threads.get(family.lead);
  if (lead !== undefined && missionSnoozeActive(lead, now)) return "snooze";
  if (isFamilyWorking(threads, family)) return "run";
  const front = threads.get(family.front);
  return front === undefined ? "set" : missionThreadBucket(front, now);
}

export function familyStatus(
  threads: ReadonlyMap<string, MissionThread>,
  family: Pick<MissionFamily, "lead" | "front" | "members" | "raceId">,
): { readonly tone: MissionTone; readonly label: string } {
  const lead = threads.get(family.lead);
  if (lead === undefined) return { tone: "mut", label: "Settled" };
  if (isFamilyWorking(threads, family)) return { tone: "info", label: "Working" };
  let needYou = 0;
  for (const key of family.members) {
    const member = threads.get(key);
    if (member === undefined || member.raceId !== null) continue;
    if (YOU_STATES.has(member.state)) needYou += 1;
  }
  if (needYou > 1 && !isMissionThreadOk(lead.state)) {
    return { tone: "warn", label: `${needYou} need you` };
  }
  const front = threads.get(family.front);
  const state = front?.state ?? lead.state;
  return { tone: missionStateTone(state), label: missionStateLabel(state) };
}

function firstSentence(prompt: string): string {
  const first = prompt.split(". ")[0] ?? prompt;
  return first.replace(/\.$/, "");
}

function sharedRacePrompt(
  threads: ReadonlyMap<string, MissionThread>,
  raceId: string,
  races?: ReadonlyMap<string, readonly string[]>,
): string | null {
  let shared: string | null = null;
  const members = races?.get(raceId);
  if (members !== undefined) {
    for (const key of members) {
      const thread = threads.get(key);
      if (thread === undefined || thread.prompt === null) continue;
      if (shared === null) shared = thread.prompt;
      else if (shared !== thread.prompt) return null;
    }
    return shared;
  }
  for (const thread of threads.values()) {
    if (thread.raceId !== raceId) continue;
    if (thread.prompt === null) continue;
    if (shared === null) shared = thread.prompt;
    else if (shared !== thread.prompt) return null;
  }
  return shared;
}

export function familyTitle(
  threads: ReadonlyMap<string, MissionThread>,
  key: string,
  maps?: ReturnType<typeof threadMaps>,
): string {
  const leadKey = maps
    ? threads.has(key)
      ? key
      : (leadOfThread(threads, key) ?? key)
    : (leadOfThread(threads, key) ?? key);
  const lead = threads.get(leadKey);
  if (lead === undefined) return "";
  if (lead.raceId !== null && !lead.won) {
    const prompt = lead.groupTitle ?? sharedRacePrompt(threads, lead.raceId, maps?.races);
    if (prompt !== null) return firstSentence(prompt);
  }
  return lead.title;
}

export function buildMissionFamily(
  threads: ReadonlyMap<string, MissionThread>,
  leadKey: string,
  now: number = Date.now(),
): MissionFamily | null {
  const lead = threads.get(leadKey);
  if (lead === undefined) return null;
  const maps = threadMaps(threads);
  const members = membersFromMaps(threads, leadKey, maps);
  return familyFromMembers(threads, leadKey, members, now, maps);
}

export function leadKeys(
  threads: ReadonlyMap<string, MissionThread>,
  mapsArg?: ReturnType<typeof threadMaps>,
): readonly string[] {
  const maps = mapsArg ?? threadMaps(threads);
  const keys: string[] = [];
  const seenRaces = new Set<string>();
  for (const thread of threads.values()) {
    if (thread.raceId !== null) {
      if (seenRaces.has(thread.raceId)) continue;
      seenRaces.add(thread.raceId);
      const key = raceLeadKey(threads, thread.raceId, maps.races);
      if (key !== null) keys.push(key);
      continue;
    }
    let root = thread;
    const visited = new Set<string>();
    while (root.parentKey !== null && !visited.has(root.key)) {
      visited.add(root.key);
      const parent = threads.get(root.parentKey);
      if (parent === undefined) break;
      root = parent;
    }
    if (root.key === thread.key) keys.push(thread.key);
  }
  return keys;
}

function familyFromMembers(
  threads: ReadonlyMap<string, MissionThread>,
  leadKey: string,
  members: readonly string[],
  now: number,
  maps?: ReturnType<typeof threadMaps>,
): MissionFamily | null {
  const lead = threads.get(leadKey);
  if (lead === undefined) return null;
  const base = { lead: leadKey, members, raceId: lead.raceId };
  const front = frontKeyOf(threads, leadKey, members, now) ?? leadKey;
  const kind: MissionFamilyKind =
    lead.raceId !== null && members.length > 1 ? "race" : members.length > 1 ? "agents" : "single";
  const withFront = { ...base, front, kind };
  const bucket = familyBucket(threads, withFront, now);
  const status = familyStatus(threads, withFront);
  let needYouCount = 0;
  let doneCount = 0;
  for (const key of members) {
    const member = threads.get(key);
    if (member === undefined) continue;
    if (YOU_STATES.has(member.state)) needYouCount += 1;
    if (isMissionThreadOk(member.state)) doneCount += 1;
  }
  return {
    ...withFront,
    bucket,
    statusLabel: status.label,
    statusTone: status.tone,
    title: familyTitle(threads, leadKey, maps),
    working: isFamilyWorking(threads, withFront),
    pinned: lead.pinned,
    since: lead.since,
    needYouCount,
    doneCount,
    groupId: lead.groupId,
  };
}

export function buildMissionFamilies(
  threads: ReadonlyMap<string, MissionThread>,
  options: { readonly includeSettled?: boolean; readonly now?: number } = {},
): readonly MissionFamily[] {
  const maps = threadMaps(threads);
  const now = options.now ?? Date.now();
  const families: MissionFamily[] = [];
  for (const key of leadKeys(threads, maps)) {
    const members = membersFromMaps(threads, key, maps);
    const family = familyFromMembers(threads, key, members, now, maps);
    if (family === null) continue;
    if (options.includeSettled === false && family.bucket === "set") continue;
    families.push(family);
  }
  return families;
}

export function missionFamilyForThread(
  threads: ReadonlyMap<string, MissionThread>,
  key: string,
  now: number = Date.now(),
): MissionFamily | null {
  const leadKey = leadOfThread(threads, key);
  return leadKey === null ? null : buildMissionFamily(threads, leadKey, now);
}

export function missionFamilyMembers(
  threads: ReadonlyMap<string, MissionThread>,
  family: MissionFamily,
): readonly MissionThread[] {
  return family.members.flatMap((key) => {
    const thread = threads.get(key);
    return thread === undefined ? [] : [thread];
  });
}

export function missionFamilyFrontThread(
  threads: ReadonlyMap<string, MissionThread>,
  family: MissionFamily,
): MissionThread | null {
  return threads.get(family.front) ?? null;
}

export function matchesMissionAge(age: MissionAgeFilter, since: number, now: number): boolean {
  if (age === "any") return true;
  const elapsed = Math.max(0, now - since);
  if (age === "today") return elapsed <= MISSION_DAY_MS;
  if (age === "week") return elapsed > MISSION_DAY_MS && elapsed <= 7 * MISSION_DAY_MS;
  return elapsed > 7 * MISSION_DAY_MS;
}

export function missionFamilyMatches(
  threads: ReadonlyMap<string, MissionThread>,
  family: MissionFamily,
  filters: MissionFilters,
  context: MissionFilterContext,
): boolean {
  const lead = threads.get(family.lead);
  if (lead === undefined) return false;
  const bucket = family.bucket;
  if (filters.status === "all") {
    const oldSettled =
      bucket === "set" &&
      lead.parentKey === null &&
      !lead.won &&
      context.now - lead.since > 3 * 60_000 &&
      lead.raceId === null;
    if (oldSettled) return false;
    if (bucket === "snooze") return false;
  } else if (bucket !== filters.status) {
    return false;
  }
  if (filters.harnessIds.length > 0) {
    const wanted = new Set(filters.harnessIds);
    const matches = family.members.some((key) => {
      const member = threads.get(key);
      return (
        member !== undefined &&
        wanted.has(missionHarnessKey(member.environmentId, member.providerInstanceId))
      );
    });
    if (!matches) return false;
  }
  if (filters.environment !== null && lead.environmentLabel !== filters.environment) return false;
  if (!matchesMissionAge(filters.age, family.since, context.now)) return false;
  const query = filters.query.trim().toLowerCase();
  if (query.length > 0) {
    const haystack = family.members
      .map((key) => threads.get(key))
      .flatMap((member) => {
        if (member === undefined) return [];
        const harnessLabel = context.harnessLabels?.get(
          missionHarnessKey(member.environmentId, member.providerInstanceId),
        );
        return [
          member.title,
          member.line ?? "",
          member.branch ?? "",
          member.project?.name ?? "",
          harnessLabel ?? "",
          member.providerInstanceId,
          member.driverKind,
          member.model ?? "",
          member.prompt ?? "",
        ];
      })
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(query)) return false;
  }
  return true;
}

export function filterMissionFamilies(
  threads: ReadonlyMap<string, MissionThread>,
  families: readonly MissionFamily[],
  filters: MissionFilters,
  context: MissionFilterContext,
): readonly MissionFamily[] {
  return families.filter((family) => missionFamilyMatches(threads, family, filters, context));
}

export function sortMissionFamilies(families: readonly MissionFamily[]): readonly MissionFamily[] {
  return [...families].sort((a, b) => Number(b.pinned) - Number(a.pinned));
}

export function flowFamilies(
  threads: ReadonlyMap<string, MissionThread>,
  filters: MissionFilters,
  context: MissionFilterContext,
  families: readonly MissionFamily[] = buildMissionFamilies(threads, { now: context.now }),
): readonly MissionFamily[] {
  return sortMissionFamilies(filterMissionFamilies(threads, families, filters, context));
}

function ageBucketId(since: number, now: number): { id: string; label: string } {
  const elapsed = Math.max(0, now - since);
  if (elapsed <= MISSION_DAY_MS) return { id: "today", label: "Today" };
  if (elapsed <= 7 * MISSION_DAY_MS) return { id: "week", label: "This week" };
  return { id: "older", label: "Older" };
}

export function groupMissionFamilies(
  threads: ReadonlyMap<string, MissionThread>,
  families: readonly MissionFamily[],
  groupBy: MissionGroupBy,
  context: MissionGroupContext & MissionFilterContext,
): readonly MissionGroups[] {
  const orderedFamilies = sortMissionFamilies(families);
  if (groupBy === "cabin") {
    const buckets = new Map<GodId, MissionFamily[]>();
    for (const family of orderedFamilies) {
      const god = godOfThread(family.groupId);
      const list = buckets.get(god);
      if (list) list.push(family);
      else buckets.set(god, [family]);
    }
    const groups: MissionGroups[] = [];
    for (const id of GOD_IDS) {
      const matched = buckets.get(id);
      if (matched === undefined || matched.length === 0) continue;
      groups.push({
        id,
        label: GODS[id].name,
        icon: null,
        families: matched,
      });
    }
    return groups;
  }
  if (groupBy === "status") {
    const order: readonly MissionBucket[] = ["you", "res", "run", "wait", "snooze", "set"];
    const buckets = new Map<MissionBucket, MissionFamily[]>();
    for (const family of orderedFamilies) {
      const list = buckets.get(family.bucket);
      if (list) list.push(family);
      else buckets.set(family.bucket, [family]);
    }
    const groups: MissionGroups[] = [];
    for (const bucket of order) {
      const matched = buckets.get(bucket);
      if (matched === undefined || matched.length === 0) continue;
      groups.push({
        id: bucket,
        label: MISSION_BUCKET_STATUS_LABELS[bucket],
        icon: MISSION_BUCKET_ICONS[bucket],
        families: matched,
      });
    }
    return groups;
  }
  if (groupBy === "harness") {
    const harnessOrder = context.harnessOrder ?? [];
    const buckets = new Map<string, MissionFamily[]>();
    const racing: MissionFamily[] = [];
    for (const family of orderedFamilies) {
      if (family.kind === "race") {
        racing.push(family);
        continue;
      }
      const lead = threads.get(family.lead);
      if (lead === undefined) continue;
      const id = missionHarnessKey(lead.environmentId, lead.providerInstanceId);
      const list = buckets.get(id);
      if (list) list.push(family);
      else buckets.set(id, [family]);
    }
    const groups: MissionGroups[] = [];
    for (const id of harnessOrder) {
      const matched = buckets.get(id);
      if (matched === undefined) continue;
      buckets.delete(id);
      groups.push({
        id,
        label: context.harnessLabels?.get(id) ?? id,
        icon: context.harnessIcons?.get(id) ?? null,
        families: matched,
      });
    }
    for (const [id, matched] of buckets) {
      groups.push({
        id,
        label: context.harnessLabels?.get(id) ?? id,
        icon: context.harnessIcons?.get(id) ?? null,
        families: matched,
      });
    }
    if (racing.length > 0) {
      groups.push({
        id: "races",
        label: context.racingBucketLabel ?? "Races",
        icon: "trophy",
        families: racing,
      });
    }
    return groups;
  }
  if (groupBy === "machine") {
    const order = context.environmentOrder ?? [];
    const buckets = new Map<string, MissionFamily[]>();
    for (const family of orderedFamilies) {
      const lead = threads.get(family.lead);
      const label = lead?.environmentLabel ?? NOT_REPORTED_LABEL;
      const list = buckets.get(label);
      if (list) list.push(family);
      else buckets.set(label, [family]);
    }
    const groups: MissionGroups[] = [];
    for (const label of order) {
      const matched = buckets.get(label);
      if (matched === undefined) continue;
      buckets.delete(label);
      groups.push({
        id: label,
        label,
        icon: context.environmentIcons?.get(label) ?? null,
        families: matched,
      });
    }
    for (const [label, matched] of buckets) {
      groups.push({
        id: label,
        label,
        icon: context.environmentIcons?.get(label) ?? null,
        families: matched,
      });
    }
    return groups;
  }
  if (groupBy === "age") {
    const order = ["today", "week", "older"] as const;
    const labels: Record<string, string> = {
      today: "Today",
      week: "This week",
      older: "Older",
    };
    const buckets = new Map<string, MissionFamily[]>();
    for (const family of orderedFamilies) {
      const id = ageBucketId(family.since, context.now).id;
      const list = buckets.get(id);
      if (list) list.push(family);
      else buckets.set(id, [family]);
    }
    const groups: MissionGroups[] = [];
    for (const id of order) {
      const matched = buckets.get(id);
      if (matched === undefined || matched.length === 0) continue;
      groups.push({
        id,
        label: labels[id] ?? id,
        icon: "clock",
        families: matched,
      });
    }
    return groups;
  }
  const projects = new Map<string, { id: string; name: string; families: MissionFamily[] }>();
  for (const family of orderedFamilies) {
    const lead = threads.get(family.lead);
    const project = lead?.project ?? null;
    const id = project?.id ?? "__none__";
    const name = project?.name ?? NOT_REPORTED_LABEL;
    const current = projects.get(id);
    if (current) current.families.push(family);
    else projects.set(id, { id, name, families: [family] });
  }
  const ordered: MissionGroups[] = [];
  for (const id of context.projectOrder ?? []) {
    const project = projects.get(id);
    if (project === undefined) continue;
    ordered.push({
      id,
      label: project.name,
      icon: project.name === NOT_REPORTED_LABEL ? null : "folder",
      families: project.families,
    });
    projects.delete(id);
  }
  for (const project of projects.values()) {
    ordered.push({
      id: project.id,
      label: project.name,
      icon: project.name === NOT_REPORTED_LABEL ? null : "folder",
      families: project.families,
    });
  }
  return ordered;
}

/** Local clock time for an epoch millisecond value or ISO timestamp, e.g. `3:20`. */
export function clockLabel(moment: number | string): string {
  const date = typeof moment === "number" ? new Date(moment) : new Date(moment);
  if (Number.isNaN(date.getTime())) return "";
  const hour = date.getHours();
  return `${hour % 12 || 12}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/**
 * Groups agents into the order they ran. An agent opens a new step when it started after an agent
 * of the current step had already ended, so agents that ran side by side share a step. Agents that
 * have not started come last.
 */
export function agentSteps<T extends Pick<MissionThread, "startedAt" | "endedAt">>(
  agents: readonly T[],
): readonly (readonly T[])[] {
  const at = (agent: T) => agent.startedAt ?? Number.POSITIVE_INFINITY;
  const steps: T[][] = [];
  let firstEnd = Number.NEGATIVE_INFINITY;
  for (const agent of [...agents].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)))) {
    const end = agent.endedAt ?? Number.POSITIVE_INFINITY;
    const current = steps.at(-1);
    const waiting = agent.startedAt === null && current?.[0]?.startedAt !== null;
    if (current === undefined || waiting || (agent.startedAt ?? 0) >= firstEnd) {
      steps.push([agent]);
      firstEnd = end;
    } else {
      current.push(agent);
      firstEnd = Math.min(firstEnd, end);
    }
  }
  return steps;
}

const FIX_TITLE = /\bfix(es|ing)?\b/i;

type GraphAgent = Pick<
  MissionThread,
  "startedAt" | "endedAt" | "title" | "branch" | "state" | "outcome"
>;

/** Work that ran, in step order, and the agents that reviewed it. */
export interface AgentRound<T> {
  readonly steps: readonly (readonly T[])[];
  readonly reviewers: readonly T[];
  /** The work fixes what the previous round's reviewers found. */
  readonly followsReview: boolean;
}

/**
 * T3 does not record who an agent reviewed. A reviewer reads the main thread's checkout, while an
 * agent that was given its own branch is changing code, even when its title mentions a review.
 */
function isReviewAgent(agent: GraphAgent, leadBranch: string | null): boolean {
  return (
    agent.branch === leadBranch &&
    /\b(re-?)?(review|check|audit|verif)/i.test(agent.title) &&
    !FIX_TITLE.test(agent.title)
  );
}

/** Pairs each reviewer with the work that ran since the previous review. */
export function agentRounds<T extends GraphAgent>(
  agents: readonly T[],
  leadBranch: string | null,
): readonly AgentRound<T>[] {
  const rounds: AgentRound<T>[] = [];
  const add = (steps: AgentRound<T>["steps"], reviewers: readonly T[]) =>
    rounds.push({
      steps,
      reviewers,
      followsReview:
        (rounds.at(-1)?.reviewers.length ?? 0) > 0 &&
        (steps[0] ?? []).every((agent) => FIX_TITLE.test(agent.title)),
    });
  let open: (readonly T[])[] = [];
  const endedEarly = (agent: T) =>
    agent.outcome === "failed" || agent.outcome === "stopped" || agent.state === "stopped";
  for (const step of agentSteps(agents)) {
    const reviewers = step.filter((agent) => isReviewAgent(agent, leadBranch));
    const work = step.filter((agent) => !reviewers.includes(agent));
    if (reviewers.length > 0) {
      const last = rounds.at(-1);
      if (open.length > 0) {
        const from = open.findIndex((earlier) => !earlier.every(endedEarly));
        if (from === -1) add([...open, reviewers], []);
        else {
          if (from > 0) add(open.slice(0, from), []);
          add(open.slice(from), reviewers);
        }
        open = [];
      } else if (last !== undefined && last.reviewers.length > 0) {
        rounds[rounds.length - 1] = { ...last, reviewers: [...last.reviewers, ...reviewers] };
      } else {
        add([reviewers], []);
      }
    }
    if (work.length > 0) open.push(work);
  }
  if (open.length > 0) add(open, []);
  return rounds;
}

/** Local calendar date and clock time, e.g. `Dec 18, 3:20`. */
export function dateTimeLabel(moment: number | string): string {
  const date = typeof moment === "number" ? new Date(moment) : new Date(moment);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${clockLabel(date.getTime())}`;
}

/** Local elapsed-since label: now, 12m, 3h, 2d. */
export function agoLabel(since: number, now: number): string {
  const elapsed = Math.max(0, now - since);
  if (elapsed < 60_000) return "now";
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** Compact duration label for reset windows: `4d 21h`, `3h 20m` or `5m`. */
export function resetDurationLabel(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor((minutes % (24 * 60)) / 60);
  const rest = minutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${rest}m`;
  return `${rest}m`;
}

/** Local reset time label for a reset timestamp: `3:20` or `Dec 18, 3:20`. */
export function resetAtLabel(at: number | string | null, now: number): string {
  if (at === null) return "";
  const date = typeof at === "number" ? new Date(at) : new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  const sameDay = date.toDateString() === new Date(now).toDateString();
  return sameDay
    ? clockLabel(date.getTime())
    : `${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${clockLabel(date.getTime())}`;
}

export function elapsedClockLabel(at: number, startAt: number): string {
  const seconds = Math.max(0, Math.round((at - startAt) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function pluralize(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

/** Strips Markdown table rows and separator rules so card summaries stay readable. */
export function cleanSummaryText(text: string | null | undefined): string | null {
  if (text === null || text === undefined) return null;
  const kept = text
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      if (trimmed.length === 0) return false;
      if (/^\|.*\|$/.test(trimmed)) return false;
      if (/^\|?[\s:-]+\|[\s|:-]*$/.test(trimmed)) return false;
      return true;
    })
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return kept.length > 0 ? kept : null;
}

export function reportedCount(value: number | null | undefined): string {
  return value === null || value === undefined ? NOT_REPORTED_LABEL : String(value);
}

export function changeTotal(
  changes: MissionChangeCounts,
  field: "files" | "additions" | "deletions",
): number | null {
  const value = changes[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function formatChangeDelta(
  value: number | null | undefined,
  kind: "add" | "del",
): string | null {
  if (value === null || value === undefined) return null;
  return `${kind === "add" ? "+" : "-"}${value}`;
}

export function enabledMissionHarnesses<
  T extends { readonly enabled: boolean; readonly removed: boolean },
>(instances: readonly T[]): T[] {
  return instances.filter((instance) => instance.enabled && !instance.removed);
}

/** One entry per harness: the same account set up on several machines shows once. */
export function groupMissionHarnesses<
  T extends { readonly id: string; readonly driverKind: string; readonly label: string },
>(instances: readonly T[]): readonly { readonly first: T; readonly ids: readonly string[] }[] {
  const groups = new Map<string, { first: T; ids: string[] }>();
  for (const instance of instances) {
    const key = `${instance.driverKind}:${instance.label}`;
    const group = groups.get(key);
    if (group) group.ids.push(instance.id);
    else groups.set(key, { first: instance, ids: [instance.id] });
  }
  return [...groups.values()];
}
