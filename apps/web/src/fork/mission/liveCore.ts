/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import * as DateTime from "effect/DateTime";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type ModelSelection } from "@t3tools/contracts/modelSelection";
import { type ProviderApprovalDecision, type RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { type ServerProvider } from "@t3tools/contracts/server";
import type { EnvironmentThreadShell as RuntimeThreadShell } from "@t3tools/client-runtime/state/models";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { movedThreadCopyKeys } from "@t3tools/client-runtime/state/threads";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";

import type {
  MissionFamily,
  MissionState,
  MissionThread,
  MissionPullRequest,
  MissionFileChange,
  MissionMessage,
  MissionChangeCounts,
} from "./model";
import {
  buildMissionFamilies,
  missionHarnessKey,
  missionThreadKey,
  type MissionGroupKind,
} from "./model";
import type {
  MissionActionResult,
  MissionAllowInput,
  MissionEvent,
  MissionHarness,
  MissionHarnessLimits,
  MissionHarnessModel,
  MissionLaunchRaceEntry,
  MissionPending,
  MissionRestoreCheckpointInput,
  MissionUndo,
} from "./source";
import { missionActionFailure, missionActionSuccess, missionActionUnsupported } from "./source";
import { classifyThreadGroupKind } from "../sidebar/sidebarMissionState";
import type { HomeTarget } from "../cabins/cabinsHome";
import {
  buildGodThreadIndex,
  GODS,
  hiddenAsGodChat,
  nativeCaptainGodOfThread,
  resolveGodOfThread,
  withoutBrief,
} from "../cabins/cabins";
import { canonicalRaceId, orderRaceRuns } from "./mist";

export interface LivePresentationInfo {
  readonly label: string;
  readonly connectionPhase: string;
  readonly machineIcon: string | null;
  readonly environmentOs?: string | null;
}

export interface LiveSnapshotInput {
  readonly shells: readonly RuntimeThreadShell[];
  readonly providersByEnv: ReadonlyMap<string, readonly ServerProvider[]>;
  readonly presentations: ReadonlyMap<string, LivePresentationInfo>;
  readonly projectNames: ReadonlyMap<string, string>;
  readonly localVisitedByKey: ReadonlyMap<string, string>;
  readonly now: number;
  /** The picked run of each race, by race id. */
  readonly raceWinners?: ReadonlyMap<string, string>;
  /** Where the gods' own chats live. */
  readonly home?: HomeTarget | null;
}

export interface LiveSnapshot {
  readonly now: number;
  readonly families: readonly MissionFamily[];
  readonly threads: ReadonlyMap<string, MissionThread>;
  readonly harnesses: readonly MissionHarness[];
}

const EMPTY_MESSAGES: readonly MissionMessage[] = Object.freeze([]);
const EMPTY_FILES: readonly MissionFileChange[] = Object.freeze([]);
const EMPTY_AFTER_KEYS: readonly string[] = Object.freeze([]);
const EMPTY_CHANGES: MissionChangeCounts = { files: null, additions: null, deletions: null };

export const LIVE_DRIVER_LABELS: Readonly<Record<string, string>> = {
  codex: "Codex",
  claudeAgent: "Claude",
  antigravity: "Antigravity",
  opencode: "OpenCode",
  pi: "Pi",
  cursor: "Cursor",
  grok: "Grok",
  kiro: "Kiro",
  muse: "Muse Code",
  fx: "fx",
  acpRegistry: "ACP agent",
};

export const LIVE_PROVIDER_LABELS: Readonly<Record<string, string>> = {
  ...LIVE_DRIVER_LABELS,
  cursor: "Cursor",
  grok: "Grok",
};

function driverLabel(driverKind: string): string {
  return LIVE_DRIVER_LABELS[driverKind] ?? driverKind;
}

function toMs(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function selectPrimaryPullRequestLink(shell: RuntimeThreadShell) {
  const links = visibleThreadPullRequests(shell.pullRequests);
  return (
    links.find((candidate) => candidate.snapshot?.state === "open") ??
    links.find((candidate) => candidate.snapshot !== null) ??
    links[0]
  );
}

function pickPullRequest(
  shell: RuntimeThreadShell,
  link: ReturnType<typeof selectPrimaryPullRequestLink>,
): MissionPullRequest | null {
  const linked = shell.linkedPullRequest ?? shell.branchPullRequest ?? null;
  const number = link?.number ?? linked?.number ?? null;
  if (number === null) return null;
  const snapshot = link?.snapshot ?? null;
  return {
    number,
    url: link?.url ?? linked?.url ?? null,
    title: snapshot?.title ?? null,
    state: snapshot?.state ?? null,
    isDraft: snapshot?.isDraft === true,
    checksState: snapshot?.checksState ?? null,
    mergeability: snapshot?.mergeability ?? null,
    repository: link?.repository ?? linked?.repository ?? null,
    projectId: String(shell.projectId),
    host: link?.host ?? null,
    headSha: link?.watch?.headSha ?? null,
  };
}

function pickChangeCounts(
  link: ReturnType<typeof selectPrimaryPullRequestLink>,
): MissionChangeCounts {
  const snapshot = link?.snapshot ?? null;
  if (snapshot === null) return EMPTY_CHANGES;
  return {
    files: snapshot.changedFiles ?? null,
    additions: snapshot.additions ?? null,
    deletions: snapshot.deletions ?? null,
  };
}

function toIso(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return null;
  try {
    return DateTime.formatIso(value as DateTime.Utc);
  } catch {
    return null;
  }
}

function pendingRequestCreatedAt(shell: RuntimeThreadShell): string | null {
  return toIso(shell.source.pendingRuntimeRequest?.createdAt ?? null);
}

function resolveSinceMs(shell: RuntimeThreadShell, state: MissionState, now: number): number {
  const isFinished =
    state === "done" ||
    state === "pr" ||
    state === "stopped" ||
    state === "failed" ||
    state === "stale";
  const candidates = [
    state === "permit" || state === "ask" ? shell.pendingUserInputAt : null,
    state === "permit" || state === "ask" ? pendingRequestCreatedAt(shell) : null,
    state === "settled" ? shell.settledAt : null,
    isFinished ? (shell.latestRun?.completedAt ?? shell.runtime?.updatedAt ?? null) : null,
    shell.latestRun?.startedAt,
    shell.latestRun?.completedAt,
    shell.latestRun?.requestedAt,
    shell.runtime?.activityStartedAt,
    shell.createdAt,
  ];
  for (const candidate of candidates) {
    const value = toMs(candidate);
    if (value !== null) return value;
  }
  return now;
}

function ownState(
  shell: RuntimeThreadShell,
  options: { readonly now: number; readonly environmentOffline: boolean },
): MissionState {
  if (
    shell.settledOverride === "settled" ||
    (shell.settledOverride !== "active" && shell.settledAt !== null)
  ) {
    return "settled";
  }
  if (
    shell.connectionPhase === "offline" ||
    shell.connectionPhase === "reconnecting" ||
    shell.connectionPhase === "error" ||
    shell.connectionPhase === "unsupported" ||
    options.environmentOffline
  ) {
    return "offline";
  }
  if (shell.hasPendingApprovals) return "permit";
  if (shell.hasPendingUserInput) return "ask";
  if (shell.hasActionableProposedPlan) return "plan";
  const limitReset = toMs(shell.runtime?.usageLimitResetAt ?? shell.source.usageLimitResetAt);
  if (limitReset !== null && limitReset > options.now) return "limit";
  if (isShellWorking(shell)) return "running";
  if (shell.latestRun?.status === "failed" || shell.runtime?.status === "failed") return "failed";
  if (shell.latestRun?.status === "interrupted" || shell.latestRun?.status === "cancelled") {
    return "stopped";
  }
  if (shell.latestRun?.status === "rolled_back") return "stopped";
  const pullRequest = pickPullRequest(shell, selectPrimaryPullRequestLink(shell));
  if (pullRequest?.state === "open" && pullRequest.checksState === "pending") return "ci";
  if (
    pullRequest?.state === "open" &&
    !pullRequest.isDraft &&
    pullRequest.checksState === "passing" &&
    pullRequest.mergeability === "mergeable"
  ) {
    return "pr";
  }
  if (shell.latestRun?.status === "completed") {
    return "done";
  }
  return "stale";
}

function isShellWorking(shell: RuntimeThreadShell): boolean {
  if (shell.remoteWorking === true) return true;
  const status = shell.runtime?.status;
  if (
    status === "preparing" ||
    status === "queued" ||
    status === "starting" ||
    status === "running" ||
    status === "waiting"
  ) {
    return true;
  }
  const latest = shell.latestRun?.status;
  return (
    latest === "preparing" ||
    latest === "queued" ||
    latest === "starting" ||
    latest === "running" ||
    latest === "waiting"
  );
}

function resolveParentKey(
  shell: RuntimeThreadShell,
  keySet: ReadonlySet<string>,
  godIndex: ReturnType<typeof buildGodThreadIndex>,
): { readonly parentKey: string | null; readonly requiredParent: boolean } {
  const env = String(shell.environmentId);
  if (shell.lineage.sideChat === true) {
    const parentId = shell.lineage.parentThreadId;
    if (parentId === null) return { parentKey: null, requiredParent: true };
    return {
      parentKey: missionThreadKey(env, String(parentId)),
      requiredParent: true,
    };
  }
  if (shell.lineage.relationshipToParent === "subagent") {
    const parentId = shell.lineage.parentThreadId;
    if (parentId === null) return { parentKey: null, requiredParent: true };
    const parentKey = missionThreadKey(env, String(parentId));
    // A god captain is hidden from Mission Control, so its assigned threads are listed on their own.
    if (godIndex.captainGodByKey.has(`${env}:${String(parentId)}`)) {
      return { parentKey: null, requiredParent: false };
    }
    return {
      parentKey,
      requiredParent: true,
    };
  }
  if (shell.delegatedFrom !== undefined && shell.delegatedFrom !== null) {
    const parentKey = missionThreadKey(
      String(shell.delegatedFrom.environmentId),
      String(shell.delegatedFrom.threadId),
    );
    return { parentKey: keySet.has(parentKey) ? parentKey : null, requiredParent: false };
  }
  return { parentKey: null, requiredParent: false };
}

function waitingTextFor(state: MissionState): string | null {
  switch (state) {
    case "permit":
      return "Waiting for your permission";
    case "ask":
      return "Waiting for your answer";
    case "plan":
      return "Plan ready";
    case "limit":
      return "Usage limit reached";
    case "ci":
      return "Waiting for CI";
    case "offline":
      return "Offline";
    default:
      return null;
  }
}

function runOutcome(
  status: NonNullable<RuntimeThreadShell["latestRun"]>["status"] | undefined,
): MissionThread["outcome"] {
  if (status === "completed") return "done";
  if (status === "failed") return "failed";
  if (status === "interrupted" || status === "cancelled" || status === "rolled_back") {
    return "stopped";
  }
  return null;
}

function workedFor(shell: RuntimeThreadShell): string | null {
  const started = toMs(shell.latestRun?.startedAt);
  const completed = toMs(shell.latestRun?.completedAt);
  if (started === null || completed === null || completed < started) return null;
  const seconds = Math.round((completed - started) / 1000);
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
  }
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

function buildLiveThread(
  shell: RuntimeThreadShell,
  input: {
    readonly key: string;
    readonly parentKey: string | null;
    readonly state: MissionState;
    readonly won: boolean;
    readonly groupKind: MissionGroupKind | null;
    readonly groupId?: string | null;
    readonly groupTitle?: string | null;
    readonly raceId: string | null;
    readonly now: number;
    readonly nowIso: string;
    readonly presentation: LivePresentationInfo | undefined;
    readonly driverKind: string;
    readonly projectName: string | null;
    readonly localVisitedAt: string | undefined;
  },
): MissionThread {
  const environmentId = String(shell.environmentId);
  const primaryLink = selectPrimaryPullRequestLink(shell);
  const pullRequest = pickPullRequest(shell, primaryLink);
  const latestVisible = shell.source.latestVisibleMessage?.text ?? null;
  const lastError = shell.source.lastError ?? shell.runtime?.lastError ?? null;
  const waitingText = waitingTextFor(input.state);
  const line =
    input.state === "failed"
      ? (lastError ?? latestVisible ?? waitingText)
      : (latestVisible ?? waitingText ?? lastError);
  const serverLastVisitedAt = shell.lastVisitedAt;
  const lastVisitedAt =
    serverLastVisitedAt === undefined ? input.localVisitedAt : (serverLastVisitedAt ?? undefined);
  const unread = hasUnseenCompletion({
    latestRun: shell.latestRun,
    lastVisitedAt,
    source: shell.source,
  });
  const snoozeExpired =
    shell.snoozedUntil !== null && !effectiveSnoozed(shell, { now: input.nowIso });
  return {
    key: input.key,
    environmentId,
    threadId: String(shell.id),
    title: shell.title,
    project:
      input.projectName === null ? null : { id: String(shell.projectId), name: input.projectName },
    environmentLabel: input.presentation?.label ?? environmentId,
    environmentIcon: input.presentation?.machineIcon ?? null,
    environmentOs: input.presentation?.environmentOs ?? null,
    providerInstanceId: String(shell.providerInstanceId),
    driverKind: input.driverKind,
    model: shell.modelSelection.model || null,
    branch: shell.branch,
    state: input.state,
    since: resolveSinceMs(shell, input.state, input.now),
    line,
    pinned: shell.pinnedAt !== null,
    unread,
    snoozedUntil: snoozeExpired ? null : (shell.snoozedUntil ?? null),
    parentKey: input.parentKey,
    groupId: input.groupId !== undefined ? input.groupId : (shell.group?.id ?? null),
    groupKind: input.groupKind,
    groupTitle:
      input.groupTitle !== undefined ? input.groupTitle : (shell.group?.name ?? null),
    changes: pickChangeCounts(primaryLink),
    pullRequest,
    lastError,
    prompt: null,
    raceId: input.raceId,
    won: input.won,
    afterKeys: EMPTY_AFTER_KEYS,
    tests: null,
    workedFor: workedFor(shell),
    startedAt: toMs(shell.latestRun?.startedAt),
    endedAt: toMs(shell.latestRun?.completedAt),
    outcome: runOutcome(shell.latestRun?.status),
    tokens: null,
    artifactCount: null,
    updatedAt: toMs(shell.updatedAt),
    say: null,
    messages: EMPTY_MESSAGES,
    planSteps: null,
    files: EMPTY_FILES,
    finishLine: null,
  };
}

function samePullRequest(
  left: MissionPullRequest | null,
  right: MissionPullRequest | null,
): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  return (
    left.number === right.number &&
    left.url === right.url &&
    left.title === right.title &&
    left.state === right.state &&
    left.isDraft === right.isDraft &&
    left.checksState === right.checksState &&
    left.mergeability === right.mergeability &&
    left.repository === right.repository &&
    left.projectId === right.projectId &&
    left.host === right.host &&
    left.headSha === right.headSha
  );
}

function sameThread(left: MissionThread, right: MissionThread): boolean {
  return (
    left.key === right.key &&
    left.environmentId === right.environmentId &&
    left.threadId === right.threadId &&
    left.title === right.title &&
    left.project?.id === right.project?.id &&
    left.project?.name === right.project?.name &&
    left.environmentLabel === right.environmentLabel &&
    left.environmentOs === right.environmentOs &&
    left.providerInstanceId === right.providerInstanceId &&
    left.driverKind === right.driverKind &&
    left.model === right.model &&
    left.branch === right.branch &&
    left.state === right.state &&
    left.since === right.since &&
    left.line === right.line &&
    left.pinned === right.pinned &&
    left.unread === right.unread &&
    left.snoozedUntil === right.snoozedUntil &&
    left.parentKey === right.parentKey &&
    left.groupId === right.groupId &&
    left.groupKind === right.groupKind &&
    left.groupTitle === right.groupTitle &&
    left.changes.files === right.changes.files &&
    left.changes.additions === right.changes.additions &&
    left.changes.deletions === right.changes.deletions &&
    samePullRequest(left.pullRequest, right.pullRequest) &&
    left.lastError === right.lastError &&
    left.prompt === right.prompt &&
    left.raceId === right.raceId &&
    left.won === right.won &&
    left.tests === right.tests &&
    left.workedFor === right.workedFor &&
    left.startedAt === right.startedAt &&
    left.endedAt === right.endedAt &&
    left.outcome === right.outcome &&
    left.tokens === right.tokens &&
    left.artifactCount === right.artifactCount &&
    left.updatedAt === right.updatedAt &&
    left.say === right.say &&
    left.messages === right.messages &&
    left.planSteps === right.planSteps &&
    left.files === right.files &&
    left.finishLine === right.finishLine
  );
}

function sameStringArray(left: readonly string[], right: readonly string[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

function sameFamily(left: MissionFamily, right: MissionFamily): boolean {
  return (
    left.lead === right.lead &&
    sameStringArray(left.members, right.members) &&
    left.kind === right.kind &&
    left.front === right.front &&
    left.bucket === right.bucket &&
    left.statusLabel === right.statusLabel &&
    left.statusTone === right.statusTone &&
    left.title === right.title &&
    left.working === right.working &&
    left.pinned === right.pinned &&
    left.since === right.since &&
    left.needYouCount === right.needYouCount &&
    left.doneCount === right.doneCount &&
    left.raceId === right.raceId &&
    left.groupId === right.groupId
  );
}

function reconcileFamily(next: MissionFamily, previous: MissionFamily | undefined): MissionFamily {
  if (previous === undefined || !sameFamily(previous, next)) {
    if (
      previous !== undefined &&
      sameStringArray(previous.members, next.members) &&
      previous.members === next.members
    ) {
      return next;
    }
    if (previous !== undefined && sameStringArray(previous.members, next.members)) {
      return { ...next, members: previous.members };
    }
    return next;
  }
  return previous;
}

function sameLimits(
  left: MissionHarnessLimits | null,
  right: MissionHarnessLimits | null,
): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  if (
    left.remainingPercent !== right.remainingPercent ||
    left.secondaryRemainingPercent !== right.secondaryRemainingPercent ||
    left.resetsAt !== right.resetsAt ||
    left.windows.length !== right.windows.length
  ) {
    return false;
  }
  return left.windows.every((window, index) => {
    const other = right.windows[index];
    return (
      other !== undefined &&
      window.id === other.id &&
      window.label === other.label &&
      window.remainingPercent === other.remainingPercent &&
      window.resetsAt === other.resetsAt
    );
  });
}

function sameModelOptions(
  left: readonly MissionHarnessModel[] | undefined,
  right: readonly MissionHarnessModel[] | undefined,
): boolean {
  if (left === right) return true;
  if (left === undefined || right === undefined || left.length !== right.length) return false;
  return left.every((item, index) => {
    const other = right[index];
    return other !== undefined && item.slug === other.slug && item.name === other.name;
  });
}

function sameHarness(left: MissionHarness, right: MissionHarness): boolean {
  return (
    left.id === right.id &&
    left.environmentId === right.environmentId &&
    left.environmentLabel === right.environmentLabel &&
    left.providerInstanceId === right.providerInstanceId &&
    left.driverKind === right.driverKind &&
    left.label === right.label &&
    left.enabled === right.enabled &&
    left.available === right.available &&
    left.removed === right.removed &&
    sameStringArray(left.models, right.models) &&
    sameModelOptions(left.modelOptions, right.modelOptions) &&
    sameLimits(left.limits, right.limits) &&
    left.accentColor === right.accentColor &&
    left.acpRegistryAgentId === right.acpRegistryAgentId &&
    left.acpRegistryIconUrl === right.acpRegistryIconUrl &&
    left.raceWinsLabel === right.raceWinsLabel
  );
}

function limitsFromProvider(provider: ServerProvider): MissionHarnessLimits | null {
  const windows = provider.usageLimits?.windows ?? [];
  if (windows.length === 0) return null;
  const mapped = windows.map((window, index) => {
    const resetsAt = window.resetsAt ?? null;
    return {
      id: window.id || `window:${index}`,
      label: window.label,
      remainingPercent: Number.isFinite(window.usedPercent)
        ? Math.max(0, Math.min(100, 100 - window.usedPercent))
        : null,
      resetsAt,
    };
  });
  const first = mapped[0];
  const second = mapped[1];
  return {
    remainingPercent: first?.remainingPercent ?? null,
    secondaryRemainingPercent: second?.remainingPercent ?? null,
    resetsAt: first?.resetsAt ?? null,
    windows: mapped,
  };
}

function buildLiveHarnesses(
  shells: readonly RuntimeThreadShell[],
  providersByEnv: ReadonlyMap<string, readonly ServerProvider[]>,
  presentations: ReadonlyMap<string, LivePresentationInfo>,
): readonly MissionHarness[] {
  const harnesses: MissionHarness[] = [];
  const seen = new Set<string>();
  for (const [environmentId, providers] of providersByEnv) {
    const environmentLabel = presentations.get(environmentId)?.label ?? environmentId;
    for (const provider of providers) {
      const providerInstanceId = String(provider.instanceId);
      const id = missionHarnessKey(environmentId, providerInstanceId);
      if (seen.has(id)) continue;
      seen.add(id);
      harnesses.push({
        id,
        environmentId,
        environmentLabel,
        providerInstanceId,
        driverKind: provider.driver,
        label: provider.displayName ?? driverLabel(provider.driver),
        enabled: provider.enabled,
        available: provider.installed && provider.availability !== "unavailable",
        removed: false,
        models: provider.models.map((model) => model.name),
        modelOptions: provider.models.map((model) => ({ slug: model.slug, name: model.name })),
        limits: limitsFromProvider(provider),
        accentColor: provider.accentColor ?? null,
        acpRegistryAgentId: null,
        acpRegistryIconUrl: provider.iconUrl ?? null,
        raceWinsLabel: null,
      });
    }
  }
  const removed = new Set<string>();
  for (const shell of shells) {
    const environmentId = String(shell.environmentId);
    const providerInstanceId = String(shell.providerInstanceId);
    const id = missionHarnessKey(environmentId, providerInstanceId);
    if (seen.has(id) || removed.has(id)) continue;
    removed.add(id);
    const environmentLabel = presentations.get(environmentId)?.label ?? environmentId;
    harnesses.push({
      id,
      environmentId,
      environmentLabel,
      providerInstanceId,
      driverKind: providerInstanceId,
      label: driverLabel(providerInstanceId),
      enabled: false,
      available: false,
      removed: true,
      models: [],
      modelOptions: [],
      limits: null,
      accentColor: null,
      acpRegistryAgentId: null,
      acpRegistryIconUrl: null,
      raceWinsLabel: null,
    });
  }
  return harnesses;
}

export function resolveRecordedWinner(
  raceWinners: ReadonlyMap<string, string> | undefined,
  raceId: string,
): string | null {
  if (!raceWinners) return null;
  const canonical = canonicalRaceId(raceId);
  return raceWinners.get(canonical) ?? raceWinners.get(raceId) ?? null;
}

export function resolveRaceFollowUpRuns(input: {
  readonly threads: ReadonlyMap<string, MissionThread>;
  readonly raceId: string;
  readonly runKeys?: readonly string[] | undefined;
  readonly combining: boolean;
  readonly leftRunKey?: string | null | undefined;
  readonly rightRunKey?: string | null | undefined;
}):
  | { readonly ok: true; readonly selected: readonly MissionThread[] }
  | { readonly ok: false; readonly error: string } {
  const canonical = canonicalRaceId(input.raceId);
  const matching = [...input.threads.values()].filter(
    (thread) => thread.raceId !== null && canonicalRaceId(thread.raceId) === canonical,
  );
  const ordered = orderRaceRuns(matching, canonical);
  if (input.runKeys !== undefined) {
    const resolved: MissionThread[] = [];
    for (const key of input.runKeys) {
      const thread = input.threads.get(key);
      if (
        thread === undefined ||
        thread.raceId === null ||
        canonicalRaceId(thread.raceId) !== canonical
      ) {
        return { ok: false, error: "One of the selected runs is no longer in this race." };
      }
      resolved.push(thread);
    }
    if (input.combining) {
      if (resolved.length !== 2 || resolved[0]?.key === resolved[1]?.key) {
        return { ok: false, error: "Choose two different runs to combine." };
      }
    } else if (resolved.length < 2) {
      return { ok: false, error: "Each run needs a branch in the same project." };
    }
    return { ok: true, selected: resolved };
  }
  const left = ordered.find((run) => run.key === input.leftRunKey) ?? ordered[0];
  const right = ordered.find((run) => run.key === input.rightRunKey) ?? ordered[1];
  const selected = input.combining && left && right ? [left, right] : ordered;
  if (input.combining && (!left || !right || left.key === right.key)) {
    return { ok: false, error: "Choose two different runs to combine." };
  }
  if (selected.length < 2) {
    return { ok: false, error: "Each run needs a branch in the same project." };
  }
  return { ok: true, selected };
}

export function canSettleReviewThread(
  thread:
    | (Pick<MissionThread, "state"> & {
        readonly pullRequest?: Pick<MissionPullRequest, "state"> | null;
      })
    | null,
  browse: boolean,
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  if (browse || thread === null) {
    return { ok: false, reason: "Nothing to settle here." };
  }
  if (thread.pullRequest?.state === "open") {
    return { ok: false, reason: "Merge or close the PR instead of settling." };
  }
  switch (thread.state) {
    case "done":
      return { ok: true };
    case "running":
      return { ok: false, reason: "This thread is still working." };
    case "pr":
      return { ok: false, reason: "Merge or close the PR instead of settling." };
    case "race":
      return { ok: false, reason: "Pick a winning run instead of settling." };
    case "settled":
      return { ok: false, reason: "Already settled." };
    default:
      return { ok: false, reason: "This thread is not finished yet." };
  }
}

export function formatTimelinePromptTitle(detail: string): string {
  return (
    withoutBrief(detail)
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .slice(0, 240)
      .trim() || "Prompt without text"
  );
}

export function buildLiveSnapshot(input: LiveSnapshotInput, previous?: LiveSnapshot): LiveSnapshot {
  const now = input.now;
  const nowIso = new Date(now).toISOString();
  const godIndex = buildGodThreadIndex(input.shells);
  const candidateShells: RuntimeThreadShell[] = [];
  const seenKeys = new Set<string>();
  for (const shell of input.shells) {
    if (shell.archivedAt !== null || shell.deletedAt !== null) continue;
    if (shell.lineage.workflowStep === true || shell.workflowRun !== null) continue;
    if (hiddenAsGodChat(shell, input.home ?? null)) continue;
    if (
      shell.lineage.relationshipToParent === "subagent" &&
      shell.source.creationSource === "provider"
    ) {
      continue;
    }
    const key = missionThreadKey(String(shell.environmentId), String(shell.id));
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    candidateShells.push(shell);
  }
  const movedCopies = movedThreadCopyKeys(candidateShells);
  const baseShells =
    movedCopies.size === 0
      ? candidateShells
      : candidateShells.filter(
          (shell) =>
            !movedCopies.has(threadKey({ environmentId: shell.environmentId, threadId: shell.id })),
        );
  const baseKeys = new Set(
    baseShells.map((shell) => missionThreadKey(String(shell.environmentId), String(shell.id))),
  );

  const parentByKey = new Map<string, string | null>();
  const requiredParentKeys = new Set<string>();
  const shellByKey = new Map<string, RuntimeThreadShell>();
  for (const shell of baseShells) {
    const key = missionThreadKey(String(shell.environmentId), String(shell.id));
    shellByKey.set(key, shell);
    const parent = resolveParentKey(shell, baseKeys, godIndex);
    parentByKey.set(key, parent.parentKey);
    if (parent.requiredParent) requiredParentKeys.add(key);
  }
  let keptKeys = new Set(shellByKey.keys());
  let changed = true;
  while (changed) {
    changed = false;
    for (const key of Array.from(keptKeys)) {
      const parentKey = parentByKey.get(key) ?? null;
      const required = requiredParentKeys.has(key);
      if (parentKey !== null && !keptKeys.has(parentKey)) {
        if (required) {
          keptKeys.delete(key);
          changed = true;
        } else {
          parentByKey.set(key, null);
        }
      } else if (parentKey === null && required) {
        keptKeys.delete(key);
        changed = true;
      } else if (parentKey === key) {
        keptKeys.delete(key);
        changed = true;
      }
    }
  }
  const shells = baseShells.filter((shell) =>
    keptKeys.has(missionThreadKey(String(shell.environmentId), String(shell.id))),
  );

  const baseStates = new Map<string, MissionState>();
  const shellVirtualGroup = new Map<
    string,
    { readonly id: string | null; readonly title: string | null }
  >();
  const raceGroups = new Map<string, string[]>();
  const shellRace = new Map<string, string | null>();
  const shellGroupKind = new Map<string, MissionGroupKind | null>();
  for (const shell of shells) {
    const key = missionThreadKey(String(shell.environmentId), String(shell.id));
    const environmentId = String(shell.environmentId);
    const presentation = input.presentations.get(environmentId);
    const environmentOffline =
      presentation?.connectionPhase === "offline" ||
      presentation?.connectionPhase === "reconnecting" ||
      presentation?.connectionPhase === "error" ||
      presentation?.connectionPhase === "unsupported";
    const state = ownState(shell, { now, environmentOffline });
    baseStates.set(key, state);
    const captainGod = nativeCaptainGodOfThread(shell, godIndex);
    const displayGod = resolveGodOfThread(shell, godIndex);
    const explicitGroup =
      shell.group &&
      !shell.group.id.startsWith("god-") &&
      !shell.group.id.startsWith("cabin-")
        ? shell.group
        : null;
    const virtualGroupId =
      explicitGroup?.id ??
      (captainGod !== null
        ? displayGod === "hermes"
          ? null
          : `cabin-${displayGod}`
        : shell.group?.id ?? null);
    const virtualGroupTitle =
      explicitGroup?.name ??
      (captainGod !== null ? GODS[displayGod].name : (shell.group?.name ?? null));
    const groupKind: MissionGroupKind | null = virtualGroupId
      ? classifyThreadGroupKind(virtualGroupId)
      : null;
    shellGroupKind.set(key, groupKind);
    shellVirtualGroup.set(key, { id: virtualGroupId, title: virtualGroupTitle });
    const raceId = groupKind === "race" && virtualGroupId ? virtualGroupId : null;
    shellRace.set(key, raceId);
    if (raceId !== null) {
      const group = raceGroups.get(raceId);
      if (group) group.push(key);
      else raceGroups.set(raceId, [key]);
    }
  }

  const childrenByParent = new Map<string, string[]>();
  for (const [key, parentKey] of parentByKey) {
    if (parentKey === null || !keptKeys.has(key)) continue;
    const children = childrenByParent.get(parentKey);
    if (children) children.push(key);
    else childrenByParent.set(parentKey, [key]);
  }
  const finalStates = new Map(baseStates);
  const unfinishedMemo = new Map<string, boolean>();
  const visiting = new Set<string>();
  const hasUnfinishedDescendant = (key: string): boolean => {
    const cached = unfinishedMemo.get(key);
    if (cached !== undefined) return cached;
    if (visiting.has(key)) return false;
    visiting.add(key);
    let result = false;
    for (const child of childrenByParent.get(key) ?? []) {
      const childState = finalStates.get(child);
      if (
        childState !== undefined &&
        childState !== "done" &&
        childState !== "settled" &&
        childState !== "stopped"
      ) {
        result = true;
        break;
      }
      if (hasUnfinishedDescendant(child)) {
        result = true;
        break;
      }
    }
    visiting.delete(key);
    unfinishedMemo.set(key, result);
    return result;
  };
  for (const key of keptKeys) {
    const state = finalStates.get(key);
    if (
      (state === "done" ||
        state === "ci" ||
        state === "limit" ||
        state === "dep" ||
        state === "stale") &&
      hasUnfinishedDescendant(key)
    ) {
      finalStates.set(key, "dep");
    }
  }

  const wonKeys = new Set<string>();
  for (const [raceId, runKeys] of raceGroups) {
    const picked = resolveRecordedWinner(input.raceWinners, raceId);
    const winner = picked !== null && runKeys.includes(picked) ? picked : undefined;
    if (winner !== undefined) {
      wonKeys.add(winner);
      continue;
    }
    if (runKeys.filter((key) => baseStates.get(key) !== "settled").length < 2) continue;
    for (const key of runKeys) {
      if (finalStates.get(key) === "done") finalStates.set(key, "race");
    }
  }

  const providerDriverByEnvInstance = new Map<string, string>();
  for (const [environmentId, providers] of input.providersByEnv) {
    for (const provider of providers) {
      providerDriverByEnvInstance.set(
        `${environmentId}:${String(provider.instanceId)}`,
        provider.driver,
      );
    }
  }

  const nextThreads = new Map<string, MissionThread>();
  let threadsChanged = previous === undefined;
  for (const shell of shells) {
    const environmentId = String(shell.environmentId);
    const key = missionThreadKey(environmentId, String(shell.id));
    const presentation = input.presentations.get(environmentId);
    const providerInstanceId = String(shell.providerInstanceId);
    const driverKind =
      providerDriverByEnvInstance.get(`${environmentId}:${providerInstanceId}`) ??
      (providerInstanceId in LIVE_DRIVER_LABELS ? providerInstanceId : "unknown");
    const candidate = buildLiveThread(shell, {
      key,
      parentKey: parentByKey.get(key) ?? null,
      state: finalStates.get(key) ?? "stale",
      won: wonKeys.has(key),
      groupKind: shellGroupKind.get(key) ?? null,
      groupId: shellVirtualGroup.get(key)?.id ?? null,
      groupTitle: shellVirtualGroup.get(key)?.title ?? null,
      raceId: shellRace.get(key) ?? null,
      now,
      nowIso,
      presentation,
      driverKind,
      projectName: input.projectNames.get(`${environmentId}:${String(shell.projectId)}`) ?? null,
      localVisitedAt: input.localVisitedByKey.get(key),
    });
    const previousThread = previous?.threads.get(key);
    const resolved =
      previousThread !== undefined && sameThread(previousThread, candidate)
        ? previousThread
        : candidate;
    if (resolved !== previousThread) threadsChanged = true;
    nextThreads.set(key, resolved);
  }
  const threads =
    previous !== undefined && !threadsChanged && nextThreads.size === previous.threads.size
      ? previous.threads
      : nextThreads;

  const previousFamilyByLead = new Map(
    (previous?.families ?? []).map((family) => [family.lead, family] as const),
  );
  const rawFamilies = buildMissionFamilies(threads, { now });
  const nextFamilies = rawFamilies.map((family) =>
    reconcileFamily(family, previousFamilyByLead.get(family.lead)),
  );
  const families =
    previous !== undefined &&
    nextFamilies.length === previous.families.length &&
    nextFamilies.every((family, index) => family === previous.families[index])
      ? previous.families
      : nextFamilies;
  const previousHarnessById = new Map(
    (previous?.harnesses ?? []).map((harness) => [harness.id, harness] as const),
  );
  const rawHarnesses = buildLiveHarnesses(shells, input.providersByEnv, input.presentations);
  const nextHarnesses = rawHarnesses.map((harness) => {
    const old = previousHarnessById.get(harness.id);
    return old !== undefined && sameHarness(old, harness) ? old : harness;
  });
  const harnesses =
    previous !== undefined &&
    nextHarnesses.length === previous.harnesses.length &&
    nextHarnesses.every((harness, index) => harness === previous.harnesses[index])
      ? previous.harnesses
      : nextHarnesses;
  if (
    previous !== undefined &&
    now === previous.now &&
    threads === previous.threads &&
    families === previous.families &&
    harnesses === previous.harnesses
  ) {
    return previous;
  }
  return { now, families, threads, harnesses };
}

export type FamilyBatchAction =
  | "messageMany"
  | "pin"
  | "unpin"
  | "snooze"
  | "wake"
  | "markUnread"
  | "settle"
  | "reopen"
  | "stop";

export function isSettledChild(thread: MissionThread | undefined): boolean {
  return thread !== undefined && thread.parentKey !== null && thread.state === "settled";
}

export function resolveFamilyActionKeys(
  rawKeys: readonly string[],
  action: FamilyBatchAction,
  threads: ReadonlyMap<string, MissionThread>,
  families: readonly MissionFamily[],
): readonly string[] {
  const unique = [...new Set(rawKeys.filter((key) => key.length > 0))];
  const familyByMember = new Map<string, MissionFamily>();
  for (const family of families) {
    for (const member of family.members) {
      familyByMember.set(member, family);
    }
  }
  const countByFamily = new Map<MissionFamily, number>();
  for (const key of unique) {
    const family = familyByMember.get(key);
    if (family !== undefined) {
      countByFamily.set(family, (countByFamily.get(family) ?? 0) + 1);
    }
  }
  const leadsOnly =
    action === "messageMany" ||
    action === "pin" ||
    action === "unpin" ||
    action === "snooze" ||
    action === "wake" ||
    action === "markUnread";
  const emitted: string[] = [];
  const seen = new Set<string>();
  const push = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    emitted.push(key);
  };
  for (const key of unique) {
    const thread = threads.get(key);
    const family = familyByMember.get(key);
    if (leadsOnly && family !== undefined) {
      const selectedCount = countByFamily.get(family) ?? 0;
      if (family.kind === "agents" && selectedCount > 1) {
        if (threads.has(family.lead)) push(family.lead);
        continue;
      }
      if (family.kind === "race" && selectedCount > 1) {
        if (thread === undefined || thread.raceId === null || thread.raceId !== family.raceId) {
          continue;
        }
      }
    }
    if (thread === undefined) {
      push(key);
      continue;
    }
    switch (action) {
      case "messageMany":
        if (isSettledChild(thread) || (family?.kind === "race" && thread.state === "settled")) {
          continue;
        }
        break;
      case "pin":
        if (thread.pinned || thread.state === "settled" || isSettledChild(thread)) continue;
        break;
      case "unpin":
        if (!thread.pinned) continue;
        break;
      case "snooze":
        if (thread.state === "settled" || isSettledChild(thread)) continue;
        break;
      case "wake":
        if (thread.snoozedUntil === null) continue;
        break;
      case "settle":
        if (thread.state === "settled") continue;
        break;
      case "reopen":
        if (thread.state !== "settled") continue;
        break;
      case "stop":
        if (thread.state !== "running") continue;
        break;
      case "markUnread":
        break;
    }
    push(key);
  }
  return emitted;
}

export function resolveLiveModelSelection(
  current: ModelSelection,
  override: ModelSelection | undefined,
): ModelSelection | undefined {
  if (override === undefined) return undefined;
  if (
    String(override.instanceId) === String(current.instanceId) &&
    override.model === current.model
  ) {
    return undefined;
  }
  return override;
}

export function validateUserInputAnswers(
  questions: readonly { readonly id: string }[],
  answers: Readonly<Record<string, string | readonly string[]>>,
):
  | { readonly ok: true; readonly answers: Record<string, string | readonly string[]> }
  | { readonly ok: false; readonly error: string } {
  const validated: Record<string, string | readonly string[]> = {};
  for (const question of questions) {
    const raw = answers[question.id];
    if (typeof raw === "string") {
      if (raw.trim().length === 0) {
        return { ok: false, error: "Answer every question before sending." };
      }
      validated[question.id] = raw;
      continue;
    }
    if (Array.isArray(raw)) {
      if (
        raw.length === 0 ||
        raw.some((item) => typeof item !== "string" || item.trim().length === 0)
      ) {
        return { ok: false, error: "Answer every question before sending." };
      }
      validated[question.id] = raw;
      continue;
    }
    return { ok: false, error: "Answer every question before sending." };
  }
  if (Object.keys(validated).length === 0) {
    return { ok: false, error: "Choose an answer for at least one question." };
  }
  return { ok: true, answers: validated };
}

export function permissionScopeLabel(
  options: readonly { readonly decision: string; readonly scope?: string | null }[],
  decision = "accept",
): string | null {
  const chosen = options.find((option) => option.decision === decision);
  const scope = chosen?.scope ?? null;
  if (scope === "project") return "This project";
  if (scope === "session") return "This session";
  if (scope === "once") return "Once";
  return scope;
}

export interface LiveEngineLifecycle {
  readonly retain: () => void;
  readonly release: () => void;
  readonly subscribeMain: (listener: () => void) => () => void;
  readonly notifyMain: () => void;
  readonly hasMainListeners: () => boolean;
  readonly isStarted: () => boolean;
}

export function createLiveEngineLifecycle(ports: {
  readonly onStart: () => void;
  readonly onStop: () => void;
  readonly onMainActivate: () => void;
}): LiveEngineLifecycle {
  let activeUsers = 0;
  let started = false;
  const listeners = new Set<() => void>();

  const retain = () => {
    activeUsers += 1;
    if (activeUsers === 1 && !started) {
      started = true;
      ports.onStart();
    }
  };
  const release = () => {
    activeUsers = Math.max(0, activeUsers - 1);
    if (activeUsers === 0 && started) {
      started = false;
      ports.onStop();
    }
  };
  return {
    retain,
    release,
    subscribeMain: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        const wasStarted = started;
        retain();
        if (wasStarted || started) {
          ports.onMainActivate();
        }
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) release();
      };
    },
    notifyMain: () => {
      for (const listener of listeners) listener();
    },
    hasMainListeners: () => listeners.size > 0,
    isStarted: () => started,
  };
}

export async function liveAllowWithRequest(
  ports: {
    readonly readPending: (key: string) => Promise<MissionPending | null>;
    readonly respondApproval: (input: {
      readonly key: string;
      readonly requestId: string;
      readonly decision: ProviderApprovalDecision;
    }) => Promise<MissionActionResult>;
  },
  input: MissionAllowInput,
): Promise<MissionActionResult> {
  const pending = await ports.readPending(input.key);
  if (pending?.kind !== "permit" || pending.requestId !== input.requestId) {
    return missionActionFailure("That permission request is no longer waiting.");
  }
  if (pending.responseCapability !== "live") {
    return missionActionFailure("This permission request can no longer be answered.");
  }
  if (pending.nativeOnly) {
    return missionActionFailure("Open the thread to read this request before you answer it.");
  }
  const decision: ProviderApprovalDecision = input.decision ?? "accept";
  const allowed = pending.options.find((option) => option.decision === decision);
  if (pending.options.length > 0 && allowed === undefined) {
    return missionActionFailure("That decision is not offered for this permission request.");
  }
  return ports.respondApproval({
    key: input.key,
    requestId: input.requestId,
    decision,
  });
}

export function normalizeRaceGroupName(prompt: string): string {
  const collapsed = prompt.replace(/[\p{Cc}\s]+/gu, " ").trim();
  const sentence = collapsed.split(". ")[0]?.trim() ?? "";
  return sentence.slice(0, 64).trim() || "Race";
}

export function resolveLiveRaceLaunchPlan(input: {
  readonly environmentId: string;
  readonly projectCwd: string;
  readonly baseBranch: string;
  readonly prompt: string;
  readonly entries: readonly MissionLaunchRaceEntry[];
  readonly providers: readonly ServerProvider[];
  readonly requestedRuntimeMode?: RuntimeMode;
  readonly defaultRuntimeMode: RuntimeMode;
  readonly standalone?: boolean;
}):
  | {
      readonly ok: true;
      readonly name: string;
      readonly runtimeMode: RuntimeMode;
      readonly selections: readonly ModelSelection[];
    }
  | { readonly ok: false; readonly result: MissionActionResult } {
  if (!input.projectCwd.trim() || !input.baseBranch.trim()) {
    return {
      ok: false,
      result: missionActionFailure("Choose a project folder and a starting branch."),
    };
  }
  if (!input.standalone && input.entries.length < 2) {
    return { ok: false, result: missionActionFailure("A race needs at least two runs.") };
  }
  const selections: ModelSelection[] = [];
  for (const entry of input.entries) {
    const provider = input.providers.find(
      (candidate) =>
        missionHarnessKey(input.environmentId, String(candidate.instanceId)) === entry.harnessId ||
        String(candidate.instanceId) === entry.harnessId,
    );
    if (provider === undefined || !provider.enabled) {
      return {
        ok: false,
        result: missionActionUnsupported(
          "One of the selected harnesses is not available on this machine.",
        ),
      };
    }
    if (!provider.models.some((model) => model.slug === entry.model)) {
      return {
        ok: false,
        result: missionActionUnsupported(
          "One of the selected models is not offered by its harness.",
        ),
      };
    }
    selections.push({
      instanceId: ProviderInstanceId.make(provider.instanceId),
      model: entry.model,
    });
  }
  return {
    ok: true,
    name: normalizeRaceGroupName(input.prompt),
    runtimeMode: input.requestedRuntimeMode ?? input.defaultRuntimeMode,
    selections,
  };
}

export async function livePickRaceWithPorts(
  ports: {
    readonly getFamilyForThread: (key: string) => MissionFamily | null;
    readonly getThread: (key: string) => MissionThread | null;
    readonly message: (key: string, text: string) => Promise<MissionActionResult>;
    readonly settle: (key: string) => Promise<MissionActionResult>;
    readonly unsettle: (key: string) => Promise<MissionActionResult>;
    readonly captureUndo?: (key: string) => (() => Promise<void>) | null;
    readonly recordedWinner?: (raceId: string) => string | null;
    readonly recordWinner?: (raceId: string, winner: string | null) => void;
    readonly hasMessagedWinner?: (raceId: string, key: string) => boolean;
    readonly markWinnerMessaged?: (raceId: string, key: string) => void;
  },
  key: string,
): Promise<MissionActionResult> {
  const family = ports.getFamilyForThread(key);
  const thread = ports.getThread(key);
  if (thread === null) return missionActionFailure("Thread not found.");
  if (
    family === null ||
    family.kind !== "race" ||
    !family.members.includes(key) ||
    thread.raceId === null ||
    thread.raceId !== family.raceId
  ) {
    return missionActionFailure("This thread is not in a race.");
  }
  const raceId = thread.raceId;
  const earlier = ports.recordedWinner?.(raceId) ?? null;
  const alreadyMessaged = earlier === key || ports.hasMessagedWinner?.(raceId, key) === true;
  if (!alreadyMessaged) {
    const messageResult = await ports.message(
      key,
      "This one wins. Keep the work on this branch. Do not merge, delete branches, or modify other checkouts.",
    );
    if (!messageResult.ok) return messageResult;
    ports.markWinnerMessaged?.(raceId, key);
  }
  const losers = family.members.filter((member) => {
    if (member === key) return false;
    const candidate = ports.getThread(member);
    return (
      candidate?.raceId !== null &&
      candidate?.raceId !== undefined &&
      candidate.raceId === thread.raceId &&
      candidate.state !== "settled"
    );
  });
  const settled: string[] = [];
  const undoByKey = new Map<string, () => Promise<void>>();
  const failed: string[] = [];
  for (const loser of losers) {
    const captured = ports.captureUndo?.(loser) ?? null;
    const outcome = await ports.settle(loser);
    if (outcome.ok) {
      settled.push(loser);
      if (captured !== null) undoByKey.set(loser, captured);
    } else {
      failed.push(outcome.error ?? loser);
    }
  }
  if (failed.length === 0) {
    ports.recordWinner?.(raceId, key);
  }
  const undo: MissionUndo | null =
    settled.length > 0 ||
    (failed.length === 0 && ports.recordWinner !== undefined && earlier !== key)
      ? {
          label: "Undo",
          run: async () => {
            if (failed.length === 0) ports.recordWinner?.(raceId, earlier);
            for (const settledKey of settled) {
              const undoFn = undoByKey.get(settledKey);
              if (undoFn !== undefined) await undoFn();
              else await ports.unsettle(settledKey);
            }
          },
        }
      : null;
  if (failed.length > 0) {
    return {
      ok: false,
      unsupported: false,
      error: `The winner was messaged, but ${failed.length} run${failed.length === 1 ? "" : "s"} could not be settled.`,
      message: null,
      undo,
      hasUndo: undo !== null,
      runUndo: async () => {
        if (undo === null) return false;
        await undo.run();
        return true;
      },
    };
  }
  return missionActionSuccess("The other runs are kept.", undo);
}

export const FILES_ONLY_RESTORE_REASON =
  "Files-only restore is not available on this server. Use Rewind conversation to undo later messages and files together.";

export function missionEventsEqual(
  left: readonly MissionEvent[],
  right: readonly MissionEvent[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined || b === undefined) return false;
    if (
      a.id !== b.id ||
      a.index !== b.index ||
      a.label !== b.label ||
      a.at !== b.at ||
      a.icon !== b.icon ||
      a.detail !== b.detail ||
      a.restorable !== b.restorable ||
      a.tone !== b.tone ||
      a.runId !== b.runId ||
      a.checkpointId !== b.checkpointId ||
      a.messageId !== b.messageId
    ) {
      return false;
    }
  }
  return true;
}

export async function liveRestoreCheckpointWithPorts(
  _ports: {
    readonly revertCheckpoint: (
      input: MissionRestoreCheckpointInput,
    ) => Promise<MissionActionResult>;
  },
  input: MissionRestoreCheckpointInput,
): Promise<MissionActionResult> {
  if (input.files) {
    return missionActionUnsupported(FILES_ONLY_RESTORE_REASON);
  }
  return missionActionUnsupported(
    "This action would rewind the conversation. Use Rewind conversation to confirm.",
  );
}
