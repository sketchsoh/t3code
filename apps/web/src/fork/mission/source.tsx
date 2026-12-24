import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import * as Option from "effect/Option";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { environmentThreadDetails } from "../../state/threads";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import type {
  ProviderApprovalDecision,
  ProviderApprovalFullAccessOverride,
  ProviderApprovalPushHooks,
  RuntimeMode,
} from "@t3tools/contracts/providerPolicy";
import type { ApprovalTextPart } from "@t3tools/client-runtime/state/thread-requests";

import type { MissionFamily, MissionThread } from "./model";
import { useProjects } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { vcsEnvironment } from "../../state/vcs";
import type { MissionRaceSurfaceMode } from "./stores";

export interface MissionHarnessLimitWindow {
  readonly id: string;
  readonly label: string;
  readonly remainingPercent: number | null;
  /** ISO timestamp. */
  readonly resetsAt: string | null;
}

export interface MissionHarnessLimits {
  readonly remainingPercent: number | null;
  readonly secondaryRemainingPercent: number | null;
  readonly resetsAt: string | null;
  readonly windows: readonly MissionHarnessLimitWindow[];
}

export interface MissionHarnessModel {
  readonly slug: string;
  readonly name: string;
}

export interface MissionHarness {
  readonly id: string;
  readonly environmentId: string;
  readonly environmentLabel: string;
  readonly providerInstanceId: string;
  readonly driverKind: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly available: boolean;
  readonly removed: boolean;
  readonly models: readonly string[];
  readonly modelOptions?: readonly MissionHarnessModel[];
  readonly limits: MissionHarnessLimits | null;
  readonly accentColor: string | null;
  readonly acpRegistryAgentId: string | null;
  readonly acpRegistryIconUrl: string | null;
  /** Shown in the race setup history; null when no raced result is reported. */
  readonly raceWinsLabel: string | null;
}

export interface MissionPendingOption {
  readonly label: string;
  readonly description: string | null;
  readonly value: string | null;
}

export interface MissionPendingQuestion {
  readonly id: string;
  readonly header: string | null;
  readonly question: string;
  readonly options: readonly MissionPendingOption[];
  readonly multiSelect: boolean;
  readonly allowCustomAnswer: boolean;
}

export interface MissionPendingAsk {
  readonly kind: "ask";
  readonly requestId: string;
  readonly question: string;
  readonly header: string | null;
  readonly options: readonly MissionPendingOption[];
  readonly questions: readonly MissionPendingQuestion[];
  readonly responseCapability: "live" | "message" | "not_resumable";
}

export interface MissionPendingPermitApprovalOption {
  readonly decision: string;
  readonly label: string;
  readonly scope: string | null;
  readonly warning: string | null;
}

export interface MissionPendingPermit {
  readonly nativeOnly?: boolean;
  readonly kind: "permit";
  readonly requestId: string;
  readonly title: string;
  readonly summary: string;
  readonly command: string | null;
  readonly scope: string | null;
  readonly detail: string | null;
  readonly reason: string | null;
  readonly requestKind: string;
  readonly options: readonly MissionPendingPermitApprovalOption[];
  readonly responseCapability: "live" | "not_resumable";
  readonly supportsFeedback: boolean;
  readonly appName?: string | null;
  readonly pushHooks?: ProviderApprovalPushHooks | null;
  readonly fullAccessOverride?: ProviderApprovalFullAccessOverride | null;
  readonly fullAccessExplanation?: string | null;
  readonly commandParts?: readonly ApprovalTextPart[];
  readonly commandTailParts?: readonly ApprovalTextPart[];
  readonly commandHiddenLength?: number;
}

const PERMIT_KINDS: Readonly<Record<string, string>> = {
  command: "Run a command",
  "file-read": "Read a file",
  "file-change": "Change files",
  "mcp-elicitation": "Use a connected tool",
  permission: "More access",
};

/** What the request lets the agent do. Some requests carry nothing else to tell a read from a change. */
export function permitKindLabel(pending: MissionPendingPermit): string | null {
  return PERMIT_KINDS[pending.requestKind] ?? null;
}

/** Anything wider than one plain "accept", or without a description, needs the thread's own card. */
export function isOneTimeApproval(pending: MissionPendingPermit): boolean {
  return (
    !pending.nativeOnly &&
    pending.responseCapability === "live" &&
    !pending.commandHiddenLength &&
    [pending.command, pending.detail, pending.reason].some((text) => text?.trim()) &&
    (pending.options.length === 0 || pending.options.some((option) => option.decision === "accept"))
  );
}

export function canRefuse(pending: MissionPendingPermit): boolean {
  return (
    pending.options.length === 0 || pending.options.some((option) => option.decision === "decline")
  );
}

export interface MissionPendingPlan {
  readonly kind: "plan";
  readonly requestId: string | null;
  readonly title: string;
  readonly steps: readonly string[];
  readonly summary: string | null;
}

export type MissionPending = MissionPendingAsk | MissionPendingPermit | MissionPendingPlan;

export type MissionWeather = "clear" | "snow" | "rain";

export interface MissionTableRow {
  readonly cells: readonly string[];
}

export interface MissionArtifactSwatchRow {
  readonly label: string;
  readonly ratio: string;
  readonly beforeColor: string;
  readonly afterColor: string;
}

export interface MissionArtifactBarRow {
  readonly harnessId: string;
  readonly driverKind?: string;
  readonly label: string;
  readonly percent: number;
}

export type MissionArtifactPreview =
  | { readonly type: "scene"; readonly weather: MissionWeather }
  | {
      readonly type: "window";
      readonly weather: MissionWeather;
      readonly weatherMenuOpen: boolean;
      readonly weatherMenuLabel: string | null;
    }
  | {
      readonly type: "table";
      readonly variant: "old" | "new";
      readonly big: boolean;
      readonly headers: readonly string[];
      readonly rows: readonly MissionTableRow[];
    }
  | {
      readonly type: "swatch";
      readonly ok: boolean;
      readonly rows: readonly MissionArtifactSwatchRow[];
    }
  | {
      readonly type: "phone";
      readonly open: boolean;
      readonly title: string;
      readonly items: readonly string[];
      readonly activeItem: string | null;
    }
  | {
      readonly type: "focusLog";
      readonly lines: readonly {
        readonly text: string;
        readonly status: "good" | "bad" | "info" | "normal";
      }[];
    }
  | {
      readonly type: "cacheReport";
      readonly quote: string;
      readonly bars: readonly MissionArtifactBarRow[];
    }
  | {
      readonly type: "document";
      readonly title: string;
      readonly paragraphs: readonly string[];
    }
  | { readonly type: "html"; readonly html: string }
  | { readonly type: "image"; readonly url: string; readonly alt: string | null }
  | { readonly type: "link"; readonly url: string; readonly title: string | null }
  | {
      readonly type: "diff";
      readonly file: string;
      readonly additions: number;
      readonly deletions: number;
      readonly lines: readonly string[];
    }
  | { readonly type: "text"; readonly text: string };

export type MissionArtifactPreviewState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly preview: MissionArtifactPreview }
  | {
      readonly status: "unavailable";
      readonly reason: string;
      /** The host answered that it has no such file and no copy of it. */
      readonly gone?: true;
    };

export type MissionArtifactKind = "image" | "video" | "page" | "document" | "diff" | "report";

export interface MissionArtifactVersion {
  readonly id: string;
  readonly label: string;
  readonly preview: MissionArtifactPreviewState;
}

export interface MissionArtifact {
  readonly id: string;
  readonly threadKey: string;
  readonly name: string;
  readonly kind: MissionArtifactKind;
  /** The user attached it. Results and reviews only count what agents made. */
  readonly mine?: true;
  /** ISO timestamp. */
  readonly createdAt: string | null;
  readonly runId: string | null;
  readonly messageId: string | null;
  readonly url: string | null;
  readonly width: number;
  readonly height: number;
  /** Stays the same while new checkpoints replace `id`. Only set for code. */
  readonly fileKey?: string;
  /** Lines changed in the whole thread. Only set for code. */
  readonly changes?: { readonly additions: number; readonly deletions: number };
  readonly versions: readonly MissionArtifactVersion[];
}

export interface MissionArtifactScope {
  readonly kind: "thread" | "project" | "all";
  readonly key: string;
}

export type MissionEventTone = "normal" | "bad";

export interface MissionEvent {
  readonly id: string;
  readonly index: number;
  readonly label: string;
  /** Epoch milliseconds. */
  readonly at: number | null;
  readonly icon: string;
  readonly detail: string;
  readonly restorable: boolean;
  readonly tone: MissionEventTone;
  readonly runId: string | null;
  readonly checkpointId: string | null;
  readonly messageId: string | null;
}

export interface MissionUndo {
  readonly label?: string;
  readonly run: () => void | Promise<void>;
}

export interface MissionActionResult {
  readonly ok: boolean;
  readonly unsupported: boolean;
  readonly error: string | null;
  readonly message: string | null;
  readonly undo: MissionUndo | null;
  readonly hasUndo: boolean;
  readonly runUndo: () => Promise<boolean>;
  /** The threads a partly finished group action did not reach. */
  readonly failedKeys?: readonly string[];
}

async function executeUndo(undo: MissionUndo | null): Promise<boolean> {
  if (undo === null) return false;
  try {
    await undo.run();
    return true;
  } catch {
    return false;
  }
}

export function missionActionSuccess(
  message: string | null = null,
  undo: MissionUndo | null = null,
): MissionActionResult {
  return {
    ok: true,
    unsupported: false,
    error: null,
    message,
    undo,
    hasUndo: undo !== null,
    runUndo: () => executeUndo(undo),
  };
}

export function missionActionFailure(error: string): MissionActionResult {
  return {
    ok: false,
    unsupported: false,
    error,
    message: null,
    undo: null,
    hasUndo: false,
    runUndo: () => Promise.resolve(false),
  };
}

export function missionActionUnsupported(error: string): MissionActionResult {
  return {
    ok: false,
    unsupported: true,
    error,
    message: null,
    undo: null,
    hasUndo: false,
    runUndo: () => Promise.resolve(false),
  };
}

export function missionActionPartial(error: string, undo: MissionUndo | null): MissionActionResult {
  return {
    ok: false,
    unsupported: false,
    error,
    message: null,
    undo,
    hasUndo: undo !== null,
    runUndo: () => executeUndo(undo),
  };
}

export interface MissionToast {
  readonly id: number;
  readonly message: string;
  readonly undoLabel: string | null;
  readonly undo: MissionUndo | null;
}

export type MissionKeys = string | readonly string[];

export interface MissionAnswerInput {
  readonly key: string;
  readonly requestId: string;
  readonly answers: Record<string, string | readonly string[]>;
}

export interface MissionAllowInput {
  readonly key: string;
  readonly requestId: string;
  readonly decision?: ProviderApprovalDecision;
}

export interface MissionDenyInput {
  readonly key: string;
  readonly requestId: string;
}

export interface MissionApprovePlanInput {
  readonly key: string;
  readonly planId: string;
}

export interface MissionLaunchRaceEntry {
  readonly harnessId: string;
  readonly model: string;
}

export interface MissionLaunchRaceInput {
  readonly projectKey: string;
  readonly prompt: string;
  readonly baseBranch: string;
  readonly runtimeMode?: RuntimeMode;
  readonly entries: readonly MissionLaunchRaceEntry[];
}

export interface MissionJudgeRaceInput {
  readonly raceId: string;
  readonly harnessId: string;
  readonly model: string;
  /** Exact displayed run keys in display order. */
  readonly runKeys?: readonly string[];
}

export interface MissionCombineRaceInput extends MissionJudgeRaceInput {
  readonly instructions: string;
}

export interface MissionRestoreCheckpointInput {
  readonly key: string;
  readonly checkpointId: string;
  readonly files: boolean;
}

export interface MissionBranchFromInput {
  readonly key: string;
  readonly runId: string;
}

export interface MissionActions {
  answer: (input: MissionAnswerInput) => Promise<MissionActionResult>;
  allow: (input: MissionAllowInput) => Promise<MissionActionResult>;
  deny: (input: MissionDenyInput) => Promise<MissionActionResult>;
  approvePlan: (input: MissionApprovePlanInput) => Promise<MissionActionResult>;
  message: (
    key: string,
    text: string,
    attachments?: readonly ChatAttachment[],
  ) => Promise<MissionActionResult>;
  messageMany: (keys: MissionKeys, text: string) => Promise<MissionActionResult>;
  retry: (key: string, harnessId?: string) => Promise<MissionActionResult>;
  settle: (keys: MissionKeys) => Promise<MissionActionResult>;
  reopen: (keys: MissionKeys) => Promise<MissionActionResult>;
  snooze: (keys: MissionKeys, untilIso: string) => Promise<MissionActionResult>;
  wake: (keys: MissionKeys) => Promise<MissionActionResult>;
  pin: (keys: MissionKeys) => Promise<MissionActionResult>;
  unpin: (keys: MissionKeys) => Promise<MissionActionResult>;
  markRead: (key: string) => Promise<MissionActionResult>;
  markUnread: (keys: MissionKeys) => Promise<MissionActionResult>;
  stop: (keys: MissionKeys) => Promise<MissionActionResult>;
  open: (key: string) => Promise<MissionActionResult>;
  openRace: (raceId: string | null) => Promise<MissionActionResult>;
  pickRace: (key: string) => Promise<MissionActionResult>;
  launchRace: (input: MissionLaunchRaceInput) => Promise<MissionActionResult>;
  judgeRace: (input: MissionJudgeRaceInput) => Promise<MissionActionResult>;
  combineRace: (input: MissionCombineRaceInput) => Promise<MissionActionResult>;
  mergePullRequest: (
    key: string,
    expected?: {
      readonly repository?: string | null;
      readonly number?: number;
      readonly headSha?: string | null;
    },
  ) => Promise<MissionActionResult>;
  timelineDiff: (key: string, eventId: string) => Promise<MissionActionResult>;
  restoreCheckpoint: (input: MissionRestoreCheckpointInput) => Promise<MissionActionResult>;
  branchFrom: (input: MissionBranchFromInput) => Promise<MissionActionResult>;
  addHarness: (driverKind: string) => Promise<MissionActionResult>;
  setHarnessEnabled: (harnessId: string, enabled: boolean) => Promise<MissionActionResult>;
  removeHarness: (harnessId: string) => Promise<MissionActionResult>;
}

export interface MissionDetailStore<T> {
  readonly subscribe: (listener: () => void) => () => void;
  readonly get: () => T;
}

export interface MissionSourceValue {
  readonly fixtureDiff?: (
    key: string,
  ) => { file: string; additions: number; deletions: number; lines: readonly string[] } | null;
  readonly mode: "live" | "fixture";
  readonly actions: MissionActions;
  readonly subscribe: (listener: () => void) => () => void;
  readonly subscribeNow?: (listener: () => void) => () => void;
  readonly subscribeToast: (listener: () => void) => () => void;
  readonly getNow: () => number;
  readonly getFamilies: () => readonly MissionFamily[];
  readonly getThreads: () => ReadonlyMap<string, MissionThread>;
  readonly getThread: (key: string) => MissionThread | null;
  readonly getHarnesses: () => readonly MissionHarness[];
  readonly getToast: () => MissionToast | null;
  readonly dismissToast: () => void;
  readonly getPendingStore: (
    key: string,
    enabled: boolean,
  ) => MissionDetailStore<MissionPending | null>;
  readonly getArtifactStore: (
    key: string,
    enabled: boolean,
    whole?: boolean,
  ) => MissionDetailStore<readonly MissionArtifact[]>;
  readonly getEventStore: (
    key: string,
    enabled: boolean,
  ) => MissionDetailStore<readonly MissionEvent[]>;
  readonly getArtifactPreviewStore: (
    artifactId: string,
    versionIndex: number,
  ) => MissionDetailStore<MissionArtifactPreviewState>;
  readonly loadArtifactPreview: (artifactId: string, versionIndex: number) => void;
  readonly getArtifactIndexStore: (
    scope: MissionArtifactScope,
  ) => MissionDetailStore<readonly MissionArtifact[]>;
}

const EMPTY_FAMILIES: readonly MissionFamily[] = [];
const EMPTY_ARTIFACTS: readonly MissionArtifact[] = [];
const EMPTY_EVENTS: readonly MissionEvent[] = [];
const EMPTY_THREADS: ReadonlyMap<string, MissionThread> = new Map();
const NOOP_SUBSCRIBE = () => () => {};

const EMPTY_PENDING_STORE: MissionDetailStore<MissionPending | null> = {
  subscribe: NOOP_SUBSCRIBE,
  get: () => null,
};
const EMPTY_ARTIFACT_STORE: MissionDetailStore<readonly MissionArtifact[]> = {
  subscribe: NOOP_SUBSCRIBE,
  get: () => EMPTY_ARTIFACTS,
};
const EMPTY_EVENT_STORE: MissionDetailStore<readonly MissionEvent[]> = {
  subscribe: NOOP_SUBSCRIBE,
  get: () => EMPTY_EVENTS,
};
const EMPTY_ARTIFACT_INDEX_STORE: MissionDetailStore<readonly MissionArtifact[]> = {
  subscribe: NOOP_SUBSCRIBE,
  get: () => EMPTY_ARTIFACTS,
};

const EMPTY_HARNESSES: readonly MissionHarness[] = [];
const EMPTY_PREVIEW: MissionArtifactPreviewState = { status: "idle" };
const EMPTY_PREVIEW_STORE: MissionDetailStore<MissionArtifactPreviewState> = {
  subscribe: NOOP_SUBSCRIBE,
  get: () => EMPTY_PREVIEW,
};

// Upstream components such as the sidebar host mission parts and can render without the provider.
const EMPTY_MISSION_SOURCE: MissionSourceValue = {
  mode: "live",
  actions: new Proxy({} as MissionActions, {
    get: () => async () => missionActionUnsupported("Mission Control is not ready."),
  }),
  subscribe: NOOP_SUBSCRIBE,
  subscribeToast: NOOP_SUBSCRIBE,
  getNow: () => 0,
  getFamilies: () => EMPTY_FAMILIES,
  getThreads: () => EMPTY_THREADS,
  getThread: () => null,
  getHarnesses: () => EMPTY_HARNESSES,
  getToast: () => null,
  dismissToast: () => {},
  getPendingStore: () => EMPTY_PENDING_STORE,
  getArtifactStore: () => EMPTY_ARTIFACT_STORE,
  getEventStore: () => EMPTY_EVENT_STORE,
  getArtifactPreviewStore: () => EMPTY_PREVIEW_STORE,
  loadArtifactPreview: () => {},
  getArtifactIndexStore: () => EMPTY_ARTIFACT_INDEX_STORE,
};

export const MissionSource = createContext<MissionSourceValue>(EMPTY_MISSION_SOURCE);

export function MissionSourceProvider({
  value,
  children,
}: {
  readonly value: MissionSourceValue;
  readonly children: ReactNode;
}) {
  return <MissionSource value={value}>{children}</MissionSource>;
}

export function useMissionSource(): MissionSourceValue {
  return useContext(MissionSource);
}

export function useMissionMode(): "live" | "fixture" {
  return useMissionSource().mode;
}

export function useMissionNow(): number {
  const source = useMissionSource();
  return useSyncExternalStore(
    source.subscribeNow ?? source.subscribe,
    source.getNow,
    source.getNow,
  );
}

export function useMissionFamilies(): readonly MissionFamily[] {
  const source = useMissionSource();
  return useSyncExternalStore(source.subscribe, source.getFamilies, source.getFamilies);
}

export function useMissionThreads(): ReadonlyMap<string, MissionThread> {
  const source = useMissionSource();
  return useSyncExternalStore(source.subscribe, source.getThreads, source.getThreads);
}

export function useMissionThread(key: string | null): MissionThread | null {
  const source = useMissionSource();
  const resolvedKey = key ?? "";
  return useSyncExternalStore(
    source.subscribe,
    () => (resolvedKey === "" ? null : source.getThread(resolvedKey)),
    () => null,
  );
}

export function useMissionHarnesses(): readonly MissionHarness[] {
  const source = useMissionSource();
  return useSyncExternalStore(source.subscribe, source.getHarnesses, source.getHarnesses);
}

export function useMissionPending(key: string | null, enabled: boolean): MissionPending | null {
  const source = useMissionSource();
  const active = key !== null && key !== "" && enabled;
  const store = active ? source.getPendingStore(key, true) : EMPTY_PENDING_STORE;
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** `whole` also reads messages the chat has not loaded, and includes files the user attached. */
export function useMissionArtifacts(
  key: string | null,
  enabled: boolean,
  whole = false,
): readonly MissionArtifact[] {
  const source = useMissionSource();
  const active = key !== null && key !== "" && enabled;
  const store = active ? source.getArtifactStore(key, true, whole) : EMPTY_ARTIFACT_STORE;
  const artifacts = useSyncExternalStore(store.subscribe, store.get, store.get);
  return whole || !artifacts.some((artifact) => artifact.mine)
    ? artifacts
    : artifacts.filter((artifact) => !artifact.mine);
}

export function useMissionEvents(key: string | null, enabled: boolean): readonly MissionEvent[] {
  const source = useMissionSource();
  const active = key !== null && key !== "" && enabled;
  const store = active ? source.getEventStore(key, true) : EMPTY_EVENT_STORE;
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** The name the model picker shows, or the raw id when the harness no longer lists the model. */
export function useMissionModelName(
  thread: Pick<
    MissionThread,
    "environmentId" | "providerInstanceId" | "driverKind" | "model"
  > | null,
): string {
  const harnesses = useMissionHarnesses();
  if (thread === null) return "";
  const harness = harnesses.find(
    (item) =>
      item.environmentId === thread.environmentId &&
      item.providerInstanceId === thread.providerInstanceId,
  );
  return (
    harness?.modelOptions?.find((option) => option.slug === thread.model)?.name ??
    thread.model ??
    thread.driverKind
  );
}

export const artifactFileKey = (artifact: MissionArtifact) => artifact.fileKey ?? artifact.id;

export function useMissionArtifactPreview(
  artifact: MissionArtifact,
  versionIndex: number,
  enabled = true,
): MissionArtifactPreviewState {
  const source = useMissionSource();
  const version = artifact.versions[versionIndex];
  const store = source.getArtifactPreviewStore(artifact.id, versionIndex);
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the lazy artifact preview request when its viewer mounts
  useEffect(() => {
    if (!enabled || version === undefined || state.status !== "idle") return;
    source.loadArtifactPreview(artifact.id, versionIndex);
  }, [enabled, source, state.status, artifact.id, versionIndex, version]);
  return version === undefined
    ? { status: "unavailable", reason: "This version is no longer in the artifact." }
    : state;
}

export function useMissionArtifactIndex(
  scope: MissionArtifactScope,
  enabled: boolean,
): readonly MissionArtifact[] {
  const source = useMissionSource();
  const store = enabled ? source.getArtifactIndexStore(scope) : EMPTY_ARTIFACT_INDEX_STORE;
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

export function useMissionActions(): MissionActions {
  return useMissionSource().actions;
}

export function useMissionToast(): MissionToast | null {
  const source = useMissionSource();
  return useSyncExternalStore(source.subscribeToast, source.getToast, source.getToast);
}

export function useMissionDismissToast(): () => void {
  return useMissionSource().dismissToast;
}

export { EMPTY_ARTIFACTS, EMPTY_EVENTS, EMPTY_FAMILIES, EMPTY_THREADS };
export type { MissionRaceSurfaceMode };

export function useMissionHistory(key: string | null) {
  const live = useMissionMode() === "live";
  const active = live && key ? parseScopedThreadKey(key) : null;
  const atom = active ? environmentThreadDetails.stateAtom(active) : null;
  const subscribe = (notify: () => void) =>
    atom ? appAtomRegistry.subscribe(atom, notify) : NOOP_SUBSCRIBE();
  const getSnapshot = () => (atom ? appAtomRegistry.get(atom) : null);
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}

function plainText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      if (/^\|.*\|$/.test(trimmed)) return false;
      if (/^\|?[\s:-]+\|[\s|:-]*$/.test(trimmed)) return false;
      return true;
    })
    .join(" ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

const replies = new WeakMap<object, string | null>();
const STREAM_THROTTLE_MS = 200;

function useLatestAssistantMessage(key: string | null): { readonly text: string } | null {
  const live = useMissionMode() === "live";
  const active = live && key ? parseScopedThreadKey(key) : null;
  const atom = active ? environmentThreadDetails.stateAtom(active) : null;
  const subscribe = (notify: () => void) => {
    if (!atom) return NOOP_SUBSCRIBE();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastNotify = 0;
    const unsub = appAtomRegistry.subscribe(atom, () => {
      const data = Option.getOrNull(appAtomRegistry.get(atom).data);
      const latestRunStatus = data?.runs.at(-1)?.status;
      const streaming =
        latestRunStatus === "running" ||
        latestRunStatus === "starting" ||
        latestRunStatus === "preparing";
      if (!streaming) {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        lastNotify = Date.now();
        notify();
        return;
      }
      const elapsed = Date.now() - lastNotify;
      if (elapsed >= STREAM_THROTTLE_MS) {
        lastNotify = Date.now();
        notify();
      } else if (timer === null) {
        timer = setTimeout(() => {
          timer = null;
          lastNotify = Date.now();
          notify();
        }, STREAM_THROTTLE_MS - elapsed);
      }
    });
    return () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      unsub();
    };
  };
  const getSnapshot = () => {
    const data = atom ? Option.getOrNull(appAtomRegistry.get(atom).data) : null;
    return (
      data?.messages.findLast((entry) => entry.role === "assistant" && entry.text.trim() !== "") ??
      null
    );
  };
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}

/** Servers leave the latest message out of thread lists, so a visible card reads it from detail. */
export function useMissionLatestReply(key: string | null): string | null {
  const message = useLatestAssistantMessage(key);
  if (!message) return null;
  if (!replies.has(message)) replies.set(message, plainText(message.text) || null);
  return replies.get(message) ?? null;
}

/** Full markdown of the latest assistant message, without flattening or truncating it. */
export function useMissionLatestReplyMarkdown(key: string | null): string | null {
  return useLatestAssistantMessage(key)?.text ?? null;
}

export function useMissionHistoryReader() {
  return useMissionMode() === "live" ? readHistory : null;
}

function readHistory(
  key: string,
  notify: (state: import("@t3tools/client-runtime/state/threads").EnvironmentThreadState) => void,
) {
  const ref = parseScopedThreadKey(key);
  if (!ref) return NOOP_SUBSCRIBE();
  const atom = environmentThreadDetails.stateAtom(ref);
  return appAtomRegistry.subscribe(atom, notify, { immediate: true });
}

export function useMissionRaceProjects(projectKey: string | null, enabled: boolean) {
  const live = useMissionMode() === "live";
  const allProjects = useProjects();
  // Every run needs its own worktree, which the Scratch folder cannot give.
  const projects = allProjects
    .filter((project) => project.isScratch !== true)
    .map((project) => ({
      key: `${project.environmentId}:${project.id}`,
      name: project.title,
      environmentId: project.environmentId,
      cwd: project.workspaceRoot,
    }));
  const active = projects.find((project) => project.key === projectKey) ?? projects[0];
  const refs = useEnvironmentQuery(
    live && enabled && active?.cwd
      ? vcsEnvironment.listRefs({
          environmentId: active.environmentId,
          input: { cwd: active.cwd, includeMatchingRemoteRefs: true, limit: 100 },
        })
      : null,
  );
  return {
    projects,
    active,
    refs: refs.data?.refs ?? [],
    error: refs.error,
    isPending: refs.isPending,
    isSuccess: refs.isSuccess,
  };
}
