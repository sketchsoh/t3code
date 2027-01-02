/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { syncMotionScale } from "./motion";
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { assetEnvironment } from "~/state/assets";
import { readPreparedConnection } from "~/state/session";
import { resolveAssetUrl } from "~/assets/assetUrls";
import {
  artifactIndexProgress,
  artifactRetries,
  previewRetryHandlers,
  threadsRead,
} from "./artifacts/indexProgress";
import { readWholeThread, type WholeThread } from "./artifacts/wholeThread";
import { useArtifactStatus } from "./artifacts/indexProgress";
import { resolveMediaSource } from "@t3tools/client-runtime/media-source";
import {
  hostFileLinks,
  isVideoPath,
  markdownImages,
  mergeArtifactSources,
  type ArtifactSource,
  artifactProjectionSignature,
  awaitAsyncResultValue,
  classifyArtifactImageTarget,
  resolveDiffFromResult,
  reuseEqualArtifacts,
  sameArtifacts,
  unavailableArtifactMessage,
} from "./artifacts/artifactLogic";
import { useNavigate } from "@tanstack/react-router";
import { useLayoutEffect, useState, type ReactNode } from "react";
import * as Option from "effect/Option";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  parseScopedProjectKey,
  parseScopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { type ChatAttachment } from "@t3tools/contracts/chatAttachment";
import {
  AuthOrchestrationOperateScope,
  AuthSourceControlWriteScope,
} from "@t3tools/contracts/auth";
import {
  PlanId,
  ProjectId,
  RuntimeRequestId,
  type EnvironmentId,
  type ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type AssetResource } from "@t3tools/contracts/assets";
import { type ModelSelection } from "@t3tools/contracts/modelSelection";
import { type OrchestrationGetTurnDiffResult } from "@t3tools/contracts/checkpointDiff";
import { type ProviderApprovalPushHooks } from "@t3tools/contracts/providerPolicy";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { type ServerProvider } from "@t3tools/contracts/server";
import {
  approvalTextParts,
  fullAccessOverrideExplanation,
} from "@t3tools/client-runtime/state/thread-requests";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { planThreadUndo, type ThreadUndoPlan } from "@t3tools/client-runtime/state/thread-undo";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";

import { briefForCabinMessage } from "../cabins/cabinsHome";
import { readHomeTarget } from "../cabins/navigation";
import { buildThreadRouteParams } from "../../threadRoutes";
import { environmentCatalog } from "../../connection/catalog";
import { environmentPresentations } from "../../state/presentation";
import { environmentProjects } from "../../state/projects";
import { serverEnvironment } from "../../state/server";
import {
  environmentThreadDetails,
  environmentThreadShells,
  threadEnvironment,
} from "../../state/threads";
import { readThreadShell, waitForThreadShell } from "../../state/entities";
import { readEnvironmentScope } from "../../state/session";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { useAtomCommand } from "../../state/use-atom-command";
import { waitForAtomValue } from "../../state/waitForAtomValue";
import { useMarkThreadVisited, useThreadActions } from "../../hooks/useThreadActions";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { pullRequestEnvironment } from "../../state/pullRequests";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useUiStateStore } from "../../uiStateStore";
import { newMessageId, newThreadId } from "../../lib/utils";
import { PLAN_IMPLEMENTATION_PROMPT_PREFIX } from "../../proposedPlan";
import { launchForkRace } from "../sidebar/launchForkRace";
import { useMissionStore } from "./stores";
import { requestConfirmDialog } from "../../confirmDialog";
import { MissionToastHost } from "./ui";
import {
  buildLiveSnapshot,
  createLiveEngineLifecycle,
  isSettledChild,
  liveAllowWithRequest,
  livePickRaceWithPorts,
  permissionScopeLabel,
  resolveFamilyActionKeys,
  resolveLiveModelSelection,
  validateUserInputAnswers,
  FILES_ONLY_RESTORE_REASON,
  liveRestoreCheckpointWithPorts,
  missionEventsEqual,
  resolveLiveRaceLaunchPlan,
  resolveRaceFollowUpRuns,
  resolveRecordedWinner,
  type LivePresentationInfo,
  type LiveSnapshot,
  type LiveSnapshotInput,
} from "./liveCore";
import { missionHarnessKey, type MissionFamily, type MissionThread } from "./model";
import { canonicalRaceId } from "./mist";
import { cabinBrief, cabinGroup, godOfThread, withBrief } from "../cabins/cabins";
import { resolveCabinSubagentModel } from "../cabins/cabinAgents";
import {
  missionActionFailure,
  missionActionSuccess,
  missionActionUnsupported,
  MissionSourceProvider,
  type MissionActionResult,
  type MissionActions,
  type MissionAllowInput,
  type MissionAnswerInput,
  type MissionApprovePlanInput,
  type MissionArtifact,
  type MissionArtifactKind,
  type MissionArtifactPreviewState,
  type MissionArtifactScope,
  type MissionBranchFromInput,
  type MissionCombineRaceInput,
  type MissionDenyInput,
  type MissionDetailStore,
  type MissionEvent,
  type MissionHarness,
  type MissionJudgeRaceInput,
  type MissionKeys,
  type MissionLaunchRaceInput,
  type MissionPending,
  type MissionPendingAsk,
  type MissionPendingPermit,
  type MissionPendingPlan,
  type MissionRestoreCheckpointInput,
  type MissionSourceValue,
  type MissionToast,
  type MissionUndo,
} from "./source";
import { EMPTY_EVENTS, EMPTY_FAMILIES } from "./source";
import type { EnvironmentThreadState } from "@t3tools/client-runtime/state/threads";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";

const EMPTY_ARTIFACTS: readonly MissionArtifact[] = [];
const EMPTY_THREADS_MAP: ReadonlyMap<string, MissionThread> = new Map();
const EMPTY_HARNESSES: readonly MissionHarness[] = [];
const IDLE_PREVIEW: MissionArtifactPreviewState = { status: "idle" };

function toIso(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return null;
  try {
    return DateTime.formatIso(value as DateTime.Utc);
  } catch {
    return null;
  }
}

function toMs(value: unknown): number | null {
  const iso = toIso(value);
  if (iso === null) return null;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

function refOf(key: string): ScopedThreadRef | null {
  return parseScopedThreadKey(key);
}

function machineIconName(machine: ReturnType<typeof resolveEnvironmentMachineKind>): string {
  switch (machine) {
    case "laptop":
      return "laptop";
    case "server":
    case "cloud":
    case "linux":
      return "server";
    default:
      return "monitor";
  }
}

function readEnvironmentPresentations(): {
  readonly presentations: ReadonlyMap<string, LivePresentationInfo>;
  readonly environmentIcons: ReadonlyMap<string, string>;
  readonly providersByEnv: ReadonlyMap<string, readonly ServerProvider[]>;
} {
  const raw = appAtomRegistry.get(environmentPresentations.presentationsAtom);
  const presentations = new Map<string, LivePresentationInfo>();
  const environmentIcons = new Map<string, string>();
  for (const [environmentId, presentation] of raw) {
    const id = String(environmentId);
    const label = presentation.entry.target.label;
    const machine = resolveEnvironmentMachineKind(presentation.serverConfig);
    presentations.set(id, {
      label,
      connectionPhase: presentation.connection.phase,
      machineIcon: machineIconName(machine),
      environmentOs: presentation.serverConfig?.environment.platform.os ?? null,
    });
    environmentIcons.set(label, machineIconName(machine));
  }
  const providersByEnv = new Map<string, readonly ServerProvider[]>();
  const rawProviders = appAtomRegistry.get(environmentPresentations.providersByEnvironmentAtom);
  for (const [environmentId, providers] of rawProviders) {
    providersByEnv.set(String(environmentId), providers);
  }
  return {
    presentations,
    environmentIcons,
    providersByEnv,
  };
}

function readProjectNames(): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  const projects = appAtomRegistry.get(environmentProjects.projectsAtom);
  for (const project of projects) {
    names.set(`${String(project.environmentId)}:${String(project.id)}`, project.title);
  }
  const catalog = appAtomRegistry.get(environmentCatalog.catalogValueAtom);
  for (const environmentId of enabledEnvironmentIds(catalog)) {
    const snapshot = appAtomRegistry.get(threadEnvironment.snapshotAtom(environmentId));
    if (snapshot === null) continue;
    for (const project of snapshot.projects) {
      names.set(`${String(environmentId)}:${String(project.id)}`, project.title);
    }
  }
  return names;
}

let lastLocalVisitedSource: Readonly<Record<string, string>> | null = null;
let lastLocalVisitedMap: ReadonlyMap<string, string> = new Map();

function readLocalVisited(): ReadonlyMap<string, string> {
  const source = useUiStateStore.getState().threadLastVisitedAtById;
  if (source === lastLocalVisitedSource) return lastLocalVisitedMap;
  lastLocalVisitedSource = source;
  lastLocalVisitedMap = new Map(Object.entries(source));
  return lastLocalVisitedMap;
}

function samePushHooks(
  left: ProviderApprovalPushHooks | null | undefined,
  right: ProviderApprovalPushHooks | null | undefined,
): boolean {
  if ((left ?? null) === (right ?? null)) return true;
  if (!left || !right) return false;
  return (
    left.branch === right.branch &&
    left.files.length === right.files.length &&
    left.files.every((file, index) => file === right.files[index]) &&
    left.commands.length === right.commands.length &&
    left.commands.every(
      (command, index) =>
        command.name === right.commands[index]?.name &&
        command.command === right.commands[index]?.command,
    )
  );
}

function samePending(left: MissionPending | null, right: MissionPending | null): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  if (left.kind !== right.kind) return false;
  if (left.kind === "permit" && right.kind === "permit") {
    return (
      left.requestId === right.requestId &&
      left.nativeOnly === right.nativeOnly &&
      left.command === right.command &&
      left.detail === right.detail &&
      left.reason === right.reason &&
      left.scope === right.scope &&
      left.appName === right.appName &&
      left.fullAccessOverride === right.fullAccessOverride &&
      samePushHooks(left.pushHooks, right.pushHooks) &&
      left.commandHiddenLength === right.commandHiddenLength &&
      left.responseCapability === right.responseCapability &&
      left.options.length === right.options.length &&
      left.options.every((option, index) => {
        const other = right.options[index];
        return (
          other !== undefined &&
          option.decision === other.decision &&
          option.label === other.label &&
          option.scope === other.scope &&
          option.warning === other.warning
        );
      })
    );
  }
  if (left.kind === "ask" && right.kind === "ask") {
    return (
      left.requestId === right.requestId &&
      left.question === right.question &&
      left.responseCapability === right.responseCapability &&
      left.questions.length === right.questions.length &&
      left.questions.every((question, index) => {
        const other = right.questions[index];
        return (
          other !== undefined &&
          question.id === other.id &&
          question.question === other.question &&
          question.options.length === other.options.length &&
          question.options.every(
            (option, optionIndex) => option.label === other.options[optionIndex]?.label,
          )
        );
      })
    );
  }
  if (left.kind === "plan" && right.kind === "plan") {
    return (
      left.requestId === right.requestId &&
      left.summary === right.summary &&
      left.steps.length === right.steps.length &&
      left.steps.every((step, index) => step === right.steps[index])
    );
  }
  return false;
}

function deriveLivePendingFromRequests(
  key: string,
  pendingRequests: PendingThreadRequests | null,
  projection: OrchestrationV2ThreadProjection | null,
): MissionPending | null {
  const ref = refOf(key);
  const title = (ref === null ? null : readThreadShell(ref)?.title) ?? "";
  const approval = pendingRequests?.approvals[0];
  if (approval !== undefined) {
    const options = approval.options ?? [];
    const scanned = approval.detail === undefined ? null : approvalTextParts(approval.detail);
    const permit: MissionPendingPermit = {
      kind: "permit",
      nativeOnly: Boolean(approval.pushHooks || approval.fullAccessOverride),
      requestId: String(approval.requestId),
      title,
      summary: approval.detail ?? approval.reason ?? `${title} needs approval`,
      command: approval.detail ?? null,
      scope: permissionScopeLabel(options, "accept"),
      detail: approval.detail ?? null,
      reason: approval.reason ?? null,
      requestKind: String(approval.requestKind),
      options: options.map((option) => ({
        decision: option.decision,
        label: option.label,
        scope: option.scope ?? null,
        warning: option.warning ?? null,
      })),
      responseCapability: approval.responseCapability,
      supportsFeedback: approval.supportsFeedback === true,
      appName: approval.appName ?? null,
      pushHooks: approval.pushHooks ?? null,
      fullAccessOverride: approval.fullAccessOverride ?? null,
      fullAccessExplanation: approval.fullAccessOverride
        ? fullAccessOverrideExplanation(approval.fullAccessOverride)
        : null,
      ...(scanned === null
        ? {}
        : {
            commandParts: scanned.parts,
            commandTailParts: scanned.tail,
            commandHiddenLength: scanned.hiddenLength,
          }),
    };
    return permit;
  }
  const userInput = pendingRequests?.userInputs[0];
  if (userInput !== undefined) {
    const questions = userInput.questions.map((question) => ({
      id: question.id,
      header: question.header ?? null,
      question: question.question,
      options: question.options.map((option) => ({
        label: option.label,
        description: option.description ?? null,
        value: option.value ?? null,
      })),
      multiSelect: question.multiSelect,
      allowCustomAnswer: question.allowCustomAnswer !== false,
    }));
    const first = questions[0];
    const ask: MissionPendingAsk = {
      kind: "ask",
      requestId: String(userInput.requestId),
      question: first?.question ?? "",
      header: first?.header ?? null,
      options: first?.options ?? [],
      questions,
      responseCapability: userInput.responseCapability,
    };
    return ask;
  }
  const shell = ref === null ? null : readThreadShell(ref);
  if (shell?.hasActionableProposedPlan !== true || projection === null) return null;
  const plan = projection.plans.findLast(
    (candidate) =>
      candidate.kind === "proposed_plan" &&
      candidate.status !== "completed" &&
      candidate.status !== "superseded",
  );
  if (plan === undefined || plan.kind !== "proposed_plan") return null;
  const markdown = plan.markdown;
  const steps = markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => line.replace(/^[-*+]\s+/, "").replace(/^\d+[.)]\s+/, ""))
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  const planPending: MissionPendingPlan = {
    kind: "plan",
    requestId: String(plan.id),
    title: "Proposed plan",
    steps,
    summary: markdown.length > 0 ? markdown : null,
  };
  return planPending;
}

interface ArtifactMeta {
  readonly attachmentId?: string;
  readonly mimeType?: string;
  readonly kind: "image" | "link" | "diff";
  readonly artifactKind: MissionArtifactKind;
  readonly environmentId: string;
  readonly threadId: string;
  readonly url: string | null;
  readonly alt: string | null;
  readonly title: string | null;
  readonly checkpointOrdinal: number | null;
  readonly filePath: string | null;
  /** The picture's address as the answer wrote it. */
  readonly source?: string;
  readonly additions: number;
  readonly deletions: number;
}

/** How long the files already found stay ready after the Artifacts page closes. */
const INDEX_KEPT_MS = 5 * 60_000;
const ARTIFACT_META_MAX = 1000;
const WHOLE_THREADS_MAX = 80;
const PREVIEW_STATES_MAX = 500;
const STREAM_THROTTLE_MS = 200;
const isVideoType = (mimeType: string) => /^video\//i.test(mimeType);

function setLru<K, V>(map: Map<K, V>, key: K, value: V, max: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

const artifactMeta = new Map<string, ArtifactMeta>();
const setArtifactMeta = (id: string, meta: ArtifactMeta) =>
  setLru(artifactMeta, id, meta, ARTIFACT_META_MAX);

function basenameOf(url: string): string {
  const cleaned = url.split(/[?#]/)[0] ?? url;
  const parts = cleaned.split("/");
  return parts.at(-1) || url;
}

function deriveArtifactsForProjection(
  key: string,
  projection: ArtifactSource | null,
): readonly MissionArtifact[] {
  if (projection === null) return EMPTY_ARTIFACTS;
  const ref = refOf(key);
  if (ref === null) return EMPTY_ARTIFACTS;
  const environmentId = String(ref.environmentId);
  const threadId = String(ref.threadId);
  const artifacts: MissionArtifact[] = [];
  const seenUrls = new Set<string>();
  for (const message of projection.messages) {
    const mine = message.role === "user";
    if (message.role !== "assistant" && !mine) continue;
    const messageId = String(message.id);
    const runId = message.runId === null ? null : String(message.runId);
    const createdAt = toIso(message.createdAt);
    for (const attachment of message.attachments ?? []) {
      const id = `${key}:attachment:${messageId}:${attachment.id}`;
      const kind: MissionArtifactKind =
        attachment.type === "image"
          ? "image"
          : isVideoType(attachment.mimeType)
            ? "video"
            : attachment.mimeType.toLowerCase().startsWith("text/html")
              ? "page"
              : "document";
      setArtifactMeta(id, {
        kind: kind === "image" ? "image" : "link",
        artifactKind: kind,
        attachmentId: attachment.id,
        mimeType: attachment.mimeType,
        environmentId,
        threadId,
        url: null,
        alt: attachment.name,
        title: null,
        checkpointOrdinal: null,
        filePath: null,
        additions: 0,
        deletions: 0,
      });
      artifacts.push({
        id,
        threadKey: key,
        name:
          mine && /^(?:image|pasted-image)\.\w+$/i.test(attachment.name)
            ? `Yours, ${DateTime.toDate(message.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
            : attachment.name,
        kind,
        ...(mine ? { mine } : {}),
        createdAt,
        runId,
        messageId,
        url: null,
        width: 640,
        height: 360,
        versions: [{ id: "v1", label: "Attachment", preview: { status: "idle" } }],
      });
    }
    if (mine) continue;
    const text = message.text;
    for (const { alt, target } of markdownImages(text)) {
      const name = alt || basenameOf(target);
      const id = `${key}:image:${target}`;
      const imageTarget = classifyArtifactImageTarget(target, null);
      const media = isVideoPath(target) ? "video" : "image";
      setArtifactMeta(id, {
        kind: media === "image" ? "image" : "link",
        artifactKind: media,
        environmentId,
        threadId,
        url: imageTarget.kind === "url" ? imageTarget.url : null,
        alt: name,
        title: null,
        checkpointOrdinal: null,
        filePath: imageTarget.kind === "host-file" ? imageTarget.path : null,
        source: target,
        additions: 0,
        deletions: 0,
      });
      artifacts.push({
        id,
        threadKey: key,
        name,
        kind: media,
        createdAt,
        runId,
        messageId,
        url: imageTarget.kind === "url" ? imageTarget.url : null,
        width: 640,
        height: 360,
        versions: [{ id: "v1", label: "Image", preview: { status: "idle" } }],
      });
    }
    for (const { label, path, kind } of hostFileLinks(text)) {
      if (seenUrls.has(path)) continue;
      seenUrls.add(path);
      const name = label || basenameOf(path);
      const id = `${key}:${kind}:${messageId}:${path}`;
      setArtifactMeta(id, {
        kind: "link",
        artifactKind: kind,
        environmentId,
        threadId,
        url: null,
        alt: null,
        title: label || null,
        checkpointOrdinal: null,
        filePath: path,
        additions: 0,
        deletions: 0,
      });
      artifacts.push({
        id,
        threadKey: key,
        name,
        kind,
        createdAt,
        runId,
        messageId,
        url: null,
        width: 640,
        height: 360,
        versions: [{ id: "v1", label: name, preview: { status: "idle" } }],
      });
    }
  }
  const messageByRun = new Map(projection.messages.map((message) => [message.runId, message.id]));
  for (const checkpoint of projection.checkpoints) {
    if (checkpoint.status !== "ready" || checkpoint.files.length === 0) continue;
    const createdAt = toIso(checkpoint.capturedAt);
    const runId = checkpoint.runId === null ? null : String(checkpoint.runId);
    const ordinal = checkpoint.appRunOrdinal ?? 0;
    for (const file of checkpoint.files) {
      const id = `${key}:diff:${String(checkpoint.id)}:${file.path}`;
      setArtifactMeta(id, {
        kind: "diff",
        artifactKind: "diff",
        environmentId,
        threadId,
        url: null,
        alt: null,
        title: null,
        checkpointOrdinal: ordinal,
        filePath: file.path,
        additions: file.additions,
        deletions: file.deletions,
      });
      artifacts.push({
        id,
        threadKey: key,
        name: file.path,
        kind: "diff",
        createdAt,
        runId,
        messageId: checkpoint.runId ? (messageByRun.get(checkpoint.runId) ?? null) : null,
        url: null,
        width: 640,
        height: 360,
        fileKey: `${key}:diff:${file.path}`,
        changes: { additions: file.additions, deletions: file.deletions },
        versions: [{ id: "diff", label: "Checkpoint diff", preview: { status: "idle" } }],
      });
    }
  }
  const grouped = new Map<string, MissionArtifact>();
  for (const artifact of artifacts) {
    const group = artifact.kind === "diff" ? artifact.name : artifact.id;
    const previous = artifact.kind === "diff" ? grouped.get(group) : undefined;
    // A picture shown twice is one file. It sits where it was shown last.
    grouped.delete(group);
    const versions = [
      ...(previous?.versions ?? []),
      ...artifact.versions.map((version) => ({ ...version, id: artifact.id })),
    ];
    const changes = artifact.changes && {
      additions: artifact.changes.additions + (previous?.changes?.additions ?? 0),
      deletions: artifact.changes.deletions + (previous?.changes?.deletions ?? 0),
    };
    grouped.set(group, { ...artifact, versions, ...(changes ? { changes } : {}) });
  }
  for (const artifact of grouped.values()) {
    artifact.versions.forEach((version, index) => {
      const meta = artifactMeta.get(version.id);
      if (meta) setArtifactMeta(artifact.id + ":version:" + index, meta);
    });
  }
  return [...grouped.values()];
}

function deriveEventsForProjection(
  projection: OrchestrationV2ThreadProjection | null,
): readonly MissionEvent[] {
  if (projection === null) return EMPTY_EVENTS;
  const raw: Array<Omit<MissionEvent, "index">> = [];
  const runs = new Map(projection.runs.map((run) => [run.id, run]));
  for (const message of projection.messages) {
    if (message.role !== "user") continue;
    raw.push({
      id: message.id,
      label: "Prompt",
      at: toMs(message.createdAt),
      icon: "message-square",
      detail: message.text,
      restorable: false,
      tone: "normal",
      runId: message.runId,
      checkpointId: null,
      messageId: message.id,
    });
  }
  for (const { item } of projection.visibleTurnItems) {
    const failed = item.status === "failed";
    const base = {
      id: item.id,
      at: toMs(item.completedAt ?? item.startedAt ?? item.updatedAt),
      runId: item.runId,
      messageId: item.runId ? (runs.get(item.runId)?.userMessageId ?? null) : null,
      checkpointId: null,
      restorable: false,
      tone: failed ? ("bad" as const) : ("normal" as const),
    };
    switch (item.type) {
      case "file_change":
        raw.push({
          ...base,
          label: failed ? "Edit failed" : "Edit",
          icon: "pencil",
          detail: item.fileName,
        });
        break;
      case "command_execution": {
        const bad =
          failed ||
          item.outputIndicatesFailure ||
          (item.exitCode !== undefined && item.exitCode !== 0);
        const check =
          /^(?:(?:vp|npm|pnpm|bun|yarn|cargo|go) +(?:run +)?(?:test|check|lint|typecheck)|pytest|vitest)\b/.test(
            item.input.trim(),
          );
        const commit = /^git +commit\b/.test(item.input.trim());
        if (!bad && (!(commit || check) || item.status !== "completed")) break;
        raw.push({
          ...base,
          label: bad
            ? check
              ? "Check failed"
              : "Command failed"
            : commit
              ? "Committed"
              : "Checks passed",
          icon: bad ? "triangle-alert" : commit ? "git-branch" : "circle-check",
          tone: bad ? "bad" : "normal",
          detail: item.input,
        });
        break;
      }
      case "error":
        raw.push({
          ...base,
          label: "Error",
          tone: "bad",
          icon: "triangle-alert",
          detail: item.failure.message,
        });
        break;
      case "compaction":
        raw.push({
          ...base,
          label: item.status === "completed" ? "Compacted" : "Compaction",
          icon: "layers",
          detail: item.summary ?? item.title ?? item.status,
        });
        break;
    }
  }
  for (const checkpoint of projection.checkpoints) {
    raw.push({
      id: checkpoint.id,
      label: "Checkpoint",
      at: toMs(checkpoint.capturedAt),
      icon: "history",
      detail: checkpoint.conversationOnly ? "Conversation only" : checkpoint.status,
      restorable: false,
      tone: checkpoint.status === "error" ? "bad" : "normal",
      runId: checkpoint.runId,
      checkpointId: checkpoint.id,
      messageId: checkpoint.runId ? (runs.get(checkpoint.runId)?.userMessageId ?? null) : null,
    });
  }
  return raw
    .map((event, insertion) => ({ event, insertion }))
    .sort((left, right) => {
      const leftAt = left.event.at;
      const rightAt = right.event.at;
      if (leftAt === null && rightAt === null) return left.insertion - right.insertion;
      if (leftAt === null) return 1;
      if (rightAt === null) return -1;
      return leftAt - rightAt || left.insertion - right.insertion;
    })
    .map(({ event }, index) => ({ ...event, index }));
}

function singleKeyList(keys: MissionKeys): readonly string[] {
  const list = typeof keys === "string" ? [keys] : keys;
  return [...new Set(list.filter((key) => key.length > 0))];
}

function fromAsyncResult(
  result: AsyncResult.AsyncResult<unknown, unknown>,
  successMessage: string | null = null,
  undo: MissionUndo | null = null,
): MissionActionResult {
  if (AsyncResult.isSuccess(result)) return missionActionSuccess(successMessage, undo);
  if (!AsyncResult.isFailure(result)) {
    return missionActionFailure("The action could not be completed.");
  }
  const error = squashAtomCommandFailure(result);
  return missionActionFailure(thrownErrorMessage(error) ?? "The action could not be completed.");
}

function fromCommandResult(
  result: AsyncResult.AsyncResult<unknown, unknown>,
  successMessage: string | null = null,
  undo: MissionUndo | null = null,
): MissionActionResult {
  return fromAsyncResult(result, successMessage, undo);
}

async function awaitTurnDiffResult(
  atom: Parameters<typeof appAtomRegistry.get>[0],
  timeoutMs: number,
): Promise<AsyncResult.AsyncResult<OrchestrationGetTurnDiffResult, unknown> | null> {
  const isSettled = (value: unknown) =>
    AsyncResult.isSuccess(value as AsyncResult.AsyncResult<unknown, unknown>) ||
    AsyncResult.isFailure(value as AsyncResult.AsyncResult<unknown, unknown>);
  const read = () =>
    appAtomRegistry.get(atom) as AsyncResult.AsyncResult<OrchestrationGetTurnDiffResult, unknown>;
  const initial = read();
  if (isSettled(initial)) return initial;
  const unmount = appAtomRegistry.mount(atom);
  try {
    const arrived = await waitForAtomValue({
      registry: appAtomRegistry,
      atom,
      predicate: isSettled,
      timeoutMs,
    });
    return arrived ? read() : null;
  } finally {
    unmount();
  }
}

/** Signed file links expire after an hour. */
const PREVIEW_LINK_LIFETIME_MS = 50 * 60_000;
const ARTIFACT_THREAD_PAGE = 24;

interface LiveEngine {
  readonly refresh: () => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly subscribeNow: (listener: () => void) => () => void;
  readonly getSnapshot: () => LiveSnapshot;
  readonly getNow: () => number;
  readonly getFamilies: () => readonly MissionFamily[];
  readonly getThreads: () => ReadonlyMap<string, MissionThread>;
  readonly getThread: (key: string) => MissionThread | null;
  readonly getHarnesses: () => readonly MissionHarness[];
  readonly getFamilyForThread: (key: string) => MissionFamily | null;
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

const EMPTY_SNAPSHOT: LiveSnapshot = {
  now: Date.now(),
  families: EMPTY_FAMILIES,
  threads: EMPTY_THREADS_MAP,
  harnesses: EMPTY_HARNESSES,
};

const EMPTY_PENDING_STORE: MissionDetailStore<MissionPending | null> = {
  subscribe: () => () => {},
  get: () => null,
};
const EMPTY_ARTIFACT_STORE: MissionDetailStore<readonly MissionArtifact[]> = {
  subscribe: () => () => {},
  get: () => EMPTY_ARTIFACTS,
};
const EMPTY_EVENT_STORE: MissionDetailStore<readonly MissionEvent[]> = {
  subscribe: () => () => {},
  get: () => EMPTY_EVENTS,
};

function createLiveEngine(): LiveEngine {
  let snapshot: LiveSnapshot = EMPTY_SNAPSHOT;
  let clockNow = Date.now();
  let frame: number | null = null;
  let nowTimer: ReturnType<typeof setInterval> | null = null;
  const mainUnsubs: Array<() => void> = [];
  const nowListeners = new Set<() => void>();

  const hasTimerBoundaryPassed = (prevNow: number, nextNow: number): boolean => {
    const shells = appAtomRegistry.get(environmentThreadShells.quietThreadShellsAtom);
    for (const shell of shells) {
      if (shell.snoozedUntil !== null) {
        const until = Date.parse(shell.snoozedUntil);
        if (Number.isFinite(until) && until > prevNow && until <= nextNow) return true;
      }
      const limitAt = shell.runtime?.usageLimitResetAt ?? shell.source.usageLimitResetAt;
      if (limitAt !== null && limitAt !== undefined) {
        const reset = Date.parse(limitAt);
        if (Number.isFinite(reset) && reset > prevNow && reset <= nextNow) return true;
      }
    }
    return false;
  };

  const subscribeNow = (listener: () => void) => {
    nowListeners.add(listener);
    return () => {
      nowListeners.delete(listener);
    };
  };

  const pendingStores = new Map<string, MissionDetailStore<MissionPending | null>>();
  const artifactStores = new Map<string, MissionDetailStore<readonly MissionArtifact[]>>();
  const eventStores = new Map<string, MissionDetailStore<readonly MissionEvent[]>>();
  const previewStores = new Map<
    string,
    { readonly store: MissionDetailStore<MissionArtifactPreviewState>; notify: () => void }
  >();
  const previewStates = new Map<string, MissionArtifactPreviewState>();
  const previewSetAt = new Map<string, number>();
  const previewExpired = (id: string) =>
    Date.now() - (previewSetAt.get(id) ?? 0) >= PREVIEW_LINK_LIFETIME_MS;
  const indexStores = new Map<string, MissionDetailStore<readonly MissionArtifact[]>>();

  const recompute = () => {
    if (!lifecycle.hasMainListeners()) return;
    const shells = appAtomRegistry.get(environmentThreadShells.quietThreadShellsAtom);
    const { presentations, providersByEnv } = readEnvironmentPresentations();
    const input: LiveSnapshotInput = {
      shells,
      providersByEnv,
      presentations,
      projectNames: readProjectNames(),
      localVisitedByKey: readLocalVisited(),
      now: clockNow,
      raceWinners: readRaceWinners(),
      home: readHomeTarget(),
    };
    const previous = snapshot;
    snapshot = buildLiveSnapshot(input, previous);
    if (snapshot !== previous) lifecycle.notifyMain();
  };

  const schedule = () => {
    if (!lifecycle.isStarted() || frame !== null) return;
    const raf: (callback: FrameRequestCallback) => number =
      typeof requestAnimationFrame === "function"
        ? (callback) => requestAnimationFrame(callback)
        : (callback) => window.setTimeout(() => callback(Date.now()), 16);
    frame = raf(() => {
      frame = null;
      recompute();
    });
  };

  const lifecycle = createLiveEngineLifecycle({
    onStart: () => {
      clockNow = Date.now();
      mainUnsubs.push(
        appAtomRegistry.subscribe(environmentThreadShells.quietThreadShellsAtom, schedule),
        appAtomRegistry.subscribe(environmentPresentations.presentationsAtom, schedule),
        appAtomRegistry.subscribe(environmentPresentations.providersByEnvironmentAtom, schedule),
        appAtomRegistry.subscribe(environmentProjects.projectsAtom, schedule),
        useUiStateStore.subscribe((state, previous) => {
          if (state.threadLastVisitedAtById !== previous.threadLastVisitedAtById) schedule();
        }),
      );
      nowTimer = setInterval(() => {
        if (!lifecycle.hasMainListeners() && nowListeners.size === 0) return;
        const prevNow = clockNow;
        clockNow = Date.now();
        for (const listener of nowListeners) listener();
        if (lifecycle.hasMainListeners() && hasTimerBoundaryPassed(prevNow, clockNow)) {
          recompute();
        }
      }, 30_000);
    },
    onStop: () => {
      for (const unsubscribe of mainUnsubs) unsubscribe();
      mainUnsubs.length = 0;
      if (frame !== null) {
        if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
        frame = null;
      }
      if (nowTimer !== null) {
        clearInterval(nowTimer);
        nowTimer = null;
      }
      pendingStores.clear();
      artifactStores.clear();
      eventStores.clear();
      previewStores.clear();
      indexStores.clear();
      previewStates.clear();
      previewSetAt.clear();
      artifactMeta.clear();
      wholeThreads.clear();
      snapshot = EMPTY_SNAPSHOT;
    },
    onMainActivate: () => {
      clockNow = Date.now();
      recompute();
    },
  });
  const retain = lifecycle.retain;
  const release = lifecycle.release;

  const makeAtomStore = <T,>(options: {
    readonly atomFor: () => Parameters<typeof appAtomRegistry.get>[0];
    readonly derive: (value: unknown) => T;
    readonly same: (left: T, right: T) => boolean;
    readonly initial: T;
    readonly throttleMs?: number;
    readonly isStreaming?: (value: unknown) => boolean;
  }): {
    readonly store: MissionDetailStore<T>;
    readonly refresh: () => void;
    readonly dispose: () => void;
  } => {
    let value = options.initial;
    let attached = false;
    let unsub: (() => void) | null = null;
    let throttleTimer: ReturnType<typeof setTimeout> | null = null;
    let lastDeriveAt = 0;
    let lastAtomValue: unknown = Symbol("unset");
    const storeListeners = new Set<() => void>();
    const notify = () => {
      for (const listener of storeListeners) listener();
    };
    const clearThrottle = () => {
      if (throttleTimer !== null) {
        clearTimeout(throttleTimer);
        throttleTimer = null;
      }
    };
    const readAndMaybeNotify = (notifyChange: boolean) => {
      const atomValue = appAtomRegistry.get(options.atomFor());
      if (Object.is(atomValue, lastAtomValue)) return;
      lastAtomValue = atomValue;
      lastDeriveAt = Date.now();
      const next = options.derive(atomValue);
      if (!options.same(value, next)) {
        value = next;
        if (notifyChange) notify();
      }
    };
    const scheduleRead = () => {
      const throttleMs = options.throttleMs ?? 0;
      if (throttleMs <= 0) {
        readAndMaybeNotify(true);
        return;
      }
      const atomValue = appAtomRegistry.get(options.atomFor());
      const streaming = options.isStreaming?.(atomValue) ?? false;
      if (!streaming) {
        clearThrottle();
        readAndMaybeNotify(true);
        return;
      }
      const elapsed = Date.now() - lastDeriveAt;
      if (elapsed >= throttleMs) {
        clearThrottle();
        readAndMaybeNotify(true);
      } else if (throttleTimer === null) {
        throttleTimer = setTimeout(() => {
          throttleTimer = null;
          if (!attached) return;
          readAndMaybeNotify(true);
        }, throttleMs - elapsed);
      }
    };
    const subscribe: MissionDetailStore<T>["subscribe"] = (listener) => {
      storeListeners.add(listener);
      if (!attached) {
        attached = true;
        retain();
        unsub = appAtomRegistry.subscribe(options.atomFor(), scheduleRead);
        readAndMaybeNotify(false);
      }
      return () => {
        storeListeners.delete(listener);
        if (storeListeners.size === 0 && attached) {
          attached = false;
          clearThrottle();
          unsub?.();
          unsub = null;
          lastAtomValue = Symbol("unset");
          release();
        }
      };
    };
    return {
      store: { subscribe, get: () => value },
      refresh: () => {
        if (!attached) return;
        clearThrottle();
        lastAtomValue = Symbol("stale");
        readAndMaybeNotify(true);
      },
      dispose: () => {
        clearThrottle();
        if (attached) {
          attached = false;
          unsub?.();
          unsub = null;
          release();
        }
        storeListeners.clear();
      },
    };
  };

  const isStateStreaming = (raw: unknown): boolean => {
    const state = raw as EnvironmentThreadState;
    const projection = Option.getOrNull(state.data);
    const status = projection?.runs.at(-1)?.status;
    return status === "running" || status === "starting" || status === "preparing";
  };

  const getPendingStore = (key: string, enabled: boolean) => {
    if (!enabled) return EMPTY_PENDING_STORE;
    const cached = pendingStores.get(key);
    if (cached !== undefined) return cached;
    const ref = refOf(key);
    if (ref === null) return EMPTY_PENDING_STORE;
    let lastPendingRequests: unknown = Symbol("unset");
    let lastPlanKey = "";
    let lastPlanMarkdown: string | null = null;
    let value: MissionPending | null = null;
    let attached = false;
    let unsubRequests: (() => void) | null = null;
    let unsubState: (() => void) | null = null;
    const storeListeners = new Set<() => void>();
    const notify = () => {
      for (const listener of storeListeners) listener();
    };
    const recompute = (notifyChange: boolean) => {
      const pendingRequests = appAtomRegistry.get(
        environmentThreadDetails.pendingRequestsAtom(ref),
      );
      const actionable = readThreadShell(ref)?.hasActionableProposedPlan === true;
      const projection = actionable
        ? Option.getOrNull(appAtomRegistry.get(environmentThreadDetails.stateAtom(ref)).data)
        : null;
      const plan =
        actionable && projection !== null
          ? projection.plans.findLast(
              (candidate) =>
                candidate.kind === "proposed_plan" &&
                candidate.status !== "completed" &&
                candidate.status !== "superseded",
            )
          : undefined;
      const planMarkdown =
        plan !== undefined && plan.kind === "proposed_plan" ? plan.markdown : null;
      const planKey =
        plan !== undefined && plan.kind === "proposed_plan"
          ? `${String(plan.id)}:${plan.status}:${plan.markdown.length}`
          : "";
      if (
        Object.is(pendingRequests, lastPendingRequests) &&
        planKey === lastPlanKey &&
        planMarkdown === lastPlanMarkdown &&
        notifyChange
      ) {
        return;
      }
      lastPendingRequests = pendingRequests;
      lastPlanKey = planKey;
      lastPlanMarkdown = planMarkdown;
      const next = deriveLivePendingFromRequests(key, pendingRequests, projection);
      if (!samePending(value, next)) {
        value = next;
        if (notifyChange) notify();
      }
    };
    const store: MissionDetailStore<MissionPending | null> = {
      subscribe: (listener) => {
        storeListeners.add(listener);
        if (!attached) {
          attached = true;
          pendingStores.set(key, store);
          retain();
          unsubRequests = appAtomRegistry.subscribe(
            environmentThreadDetails.pendingRequestsAtom(ref),
            () => recompute(true),
          );
          unsubState = appAtomRegistry.subscribe(environmentThreadDetails.stateAtom(ref), () => {
            if (readThreadShell(ref)?.hasActionableProposedPlan === true || lastPlanKey !== "") {
              recompute(true);
            }
          });
          recompute(false);
        }
        return () => {
          storeListeners.delete(listener);
          if (storeListeners.size === 0 && attached) {
            attached = false;
            unsubRequests?.();
            unsubRequests = null;
            unsubState?.();
            unsubState = null;
            lastPendingRequests = Symbol("unset");
            lastPlanKey = "";
            lastPlanMarkdown = null;
            if (pendingStores.get(key) === store) pendingStores.delete(key);
            release();
          }
        };
      },
      get: () => value,
    };
    pendingStores.set(key, store);
    return store;
  };

  const wholeThreads = new Map<
    string,
    { readonly at: number; readonly thread: Promise<WholeThread | null> }
  >();
  const wholeThread = (key: string, ref: ScopedThreadRef, since = 0, signal?: AbortSignal) => {
    const known = wholeThreads.get(key);
    if (known !== undefined && known.at >= since) {
      wholeThreads.delete(key);
      wholeThreads.set(key, known);
      return known.thread;
    }
    const read = { at: Date.now(), thread: readWholeThread(ref, signal) };
    setLru(wholeThreads, key, read, WHOLE_THREADS_MAX);
    void read.thread.then((result) => {
      if (result === null && wholeThreads.get(key) === read) wholeThreads.delete(key);
    });
    return read.thread;
  };

  const getArtifactStore = (key: string, enabled: boolean, whole = false) => {
    if (!enabled) return EMPTY_ARTIFACT_STORE;
    const cacheKey = whole ? `whole:${key}` : key;
    const cached = artifactStores.get(cacheKey);
    if (cached !== undefined) return cached;
    const ref = refOf(key);
    if (ref === null) return EMPTY_ARTIFACT_STORE;
    let lastSignature: string | null = null;
    let lastArtifacts: readonly MissionArtifact[] = EMPTY_ARTIFACTS;
    let subscribers = 0;
    let older: WholeThread | null = null;
    let reading = false;
    let failedAt = 0;
    const readOlder = () => {
      if (reading || subscribers === 0) return;
      reading = true;
      useArtifactStatus.getState().setReading(key, "reading");
      void wholeThread(key, ref, Date.now()).then((result) => {
        reading = false;
        failedAt = result === null ? Date.now() : 0;
        useArtifactStatus.getState().setReading(key, result === null ? "failed" : null);
        if (result === null) return;
        older = result;
        lastSignature = null;
        handle.refresh();
      });
    };
    const handle = makeAtomStore<readonly MissionArtifact[]>({
      atomFor: () => environmentThreadDetails.stateAtom(ref),
      throttleMs: STREAM_THROTTLE_MS,
      isStreaming: isStateStreaming,
      derive: (raw) => {
        const state = raw as EnvironmentThreadState;
        const projection = Option.getOrNull(state.data);
        // The chat can load a window that starts after the last full read.
        const first = projection?.messages[0];
        if (
          older !== null &&
          first !== undefined &&
          !older.messageIds.has(String(first.id)) &&
          Date.now() - failedAt > 10_000
        )
          queueMicrotask(readOlder);
        const signature = artifactProjectionSignature(projection);
        if (signature === lastSignature) return lastArtifacts;
        lastSignature = signature;
        const next = deriveArtifactsForProjection(key, mergeArtifactSources(older, projection));
        lastArtifacts = reuseEqualArtifacts(lastArtifacts, next);
        return lastArtifacts;
      },
      same: sameArtifacts,
      initial: EMPTY_ARTIFACTS,
    });
    const wrapped: MissionDetailStore<readonly MissionArtifact[]> = {
      subscribe: (listener) => {
        subscribers += 1;
        artifactStores.set(cacheKey, wrapped);
        const unsubscribe = handle.store.subscribe(listener);
        if (whole && older === null) readOlder();
        return () => {
          unsubscribe();
          subscribers = Math.max(0, subscribers - 1);
          // Stopping the engine drops the file details, so the next reader derives them again.
          if (subscribers === 0) {
            lastSignature = null;
            if (artifactRetries.get(key) === readOlder) artifactRetries.delete(key);
          }
          if (subscribers === 0 && artifactStores.get(cacheKey) === wrapped) {
            artifactStores.delete(cacheKey);
          }
        };
      },
      get: () => handle.store.get(),
    };
    artifactRetries.set(key, readOlder);
    artifactStores.set(cacheKey, wrapped);
    return wrapped;
  };

  function createEventDerivator(): (
    projection: OrchestrationV2ThreadProjection | null,
  ) => readonly MissionEvent[] {
    let lastRuns: OrchestrationV2ThreadProjection["runs"] | null = null;
    let lastCheckpoints: OrchestrationV2ThreadProjection["checkpoints"] | null = null;
    let lastUserMessages: unknown[] = [];
    let lastRelevantItems: unknown[] = [];
    let lastEvents: readonly MissionEvent[] = EMPTY_EVENTS;
    return (projection) => {
      if (projection === null) {
        lastRuns = null;
        lastCheckpoints = null;
        lastUserMessages = [];
        lastRelevantItems = [];
        lastEvents = EMPTY_EVENTS;
        return EMPTY_EVENTS;
      }
      const sameInputs = projection.runs === lastRuns && projection.checkpoints === lastCheckpoints;
      let changed = !sameInputs;
      let userCount = 0;
      for (const message of projection.messages) {
        if (message.role !== "user") continue;
        if (!changed && lastUserMessages[userCount] !== message) changed = true;
        userCount += 1;
      }
      if (userCount !== lastUserMessages.length) changed = true;
      let itemCount = 0;
      for (const { item } of projection.visibleTurnItems) {
        if (
          item.type !== "file_change" &&
          item.type !== "command_execution" &&
          item.type !== "error" &&
          item.type !== "compaction"
        ) {
          continue;
        }
        if (!changed && lastRelevantItems[itemCount] !== item) changed = true;
        itemCount += 1;
      }
      if (itemCount !== lastRelevantItems.length) changed = true;
      if (!changed) return lastEvents;

      const nextUserMessages: unknown[] = [];
      for (const message of projection.messages) {
        if (message.role === "user") nextUserMessages.push(message);
      }
      const nextRelevantItems: unknown[] = [];
      for (const { item } of projection.visibleTurnItems) {
        if (
          item.type === "file_change" ||
          item.type === "command_execution" ||
          item.type === "error" ||
          item.type === "compaction"
        ) {
          nextRelevantItems.push(item);
        }
      }
      lastRuns = projection.runs;
      lastCheckpoints = projection.checkpoints;
      lastUserMessages = nextUserMessages;
      lastRelevantItems = nextRelevantItems;
      const nextEvents = deriveEventsForProjection(projection);
      if (missionEventsEqual(lastEvents, nextEvents)) return lastEvents;
      lastEvents = nextEvents;
      return nextEvents;
    };
  }

  const getEventStore = (key: string, enabled: boolean) => {
    if (!enabled) return EMPTY_EVENT_STORE;
    const cached = eventStores.get(key);
    if (cached !== undefined) return cached;
    const ref = refOf(key);
    if (ref === null) return EMPTY_EVENT_STORE;
    const derive = createEventDerivator();
    let subscribers = 0;
    const handle = makeAtomStore<readonly MissionEvent[]>({
      atomFor: () => environmentThreadDetails.stateAtom(ref),
      throttleMs: STREAM_THROTTLE_MS,
      isStreaming: isStateStreaming,
      derive: (raw) => {
        const state = raw as EnvironmentThreadState;
        const projection = Option.getOrNull(state.data);
        return derive(projection);
      },
      same: missionEventsEqual,
      initial: EMPTY_EVENTS,
    });
    const wrapped: MissionDetailStore<readonly MissionEvent[]> = {
      subscribe: (listener) => {
        subscribers += 1;
        const unsubscribe = handle.store.subscribe(listener);
        eventStores.set(key, wrapped);
        return () => {
          unsubscribe();
          subscribers = Math.max(0, subscribers - 1);
          if (subscribers === 0 && eventStores.get(key) === wrapped) {
            eventStores.delete(key);
          }
        };
      },
      get: () => handle.store.get(),
    };
    eventStores.set(key, wrapped);
    return wrapped;
  };

  const previewKey = (artifactId: string, versionIndex: number) => `${artifactId}:${versionIndex}`;

  const getArtifactPreviewStore = (artifactId: string, versionIndex: number) => {
    const id = previewKey(artifactId, versionIndex);
    const cached = previewStores.get(id);
    if (cached !== undefined) return cached.store;
    const storeListeners = new Set<() => void>();
    let retained = false;
    const notify = () => {
      for (const listener of storeListeners) listener();
    };
    const store: MissionDetailStore<MissionArtifactPreviewState> = {
      subscribe: (listener) => {
        storeListeners.add(listener);
        previewStores.set(id, entry);
        previewRetryHandlers.set(id, retry);
        if (!retained) {
          retained = true;
          retain();
        }
        return () => {
          storeListeners.delete(listener);
          if (storeListeners.size === 0 && retained) {
            retained = false;
            release();
            // A redraw can register a newer store before this one is released.
            if (previewStores.get(id) !== entry) return;
            previewStores.delete(id);
            if (previewStates.get(id)?.status === "unavailable") {
              previewStates.delete(id);
            }
            previewRetryHandlers.delete(id);
          }
        };
      },
      // Signed links run out. Reading as idle makes the open viewer ask for a new one.
      get: () => (previewExpired(id) ? IDLE_PREVIEW : (previewStates.get(id) ?? IDLE_PREVIEW)),
    };
    const retry = () => {
      previewStates.delete(id);
      loadArtifactPreview(artifactId, versionIndex);
    };
    const entry = { store, notify };
    previewRetryHandlers.set(id, retry);
    previewStores.set(id, entry);
    return store;
  };

  const setPreviewState = (
    artifactId: string,
    versionIndex: number,
    state: MissionArtifactPreviewState,
  ) => {
    const id = previewKey(artifactId, versionIndex);
    setLru(previewStates, id, state, PREVIEW_STATES_MAX);
    setLru(previewSetAt, id, Date.now(), PREVIEW_STATES_MAX);
    if (state.status === "unavailable" && state.gone)
      useArtifactStatus.getState().setGone(artifactId, true);
    previewStores.get(id)?.notify();
  };

  const readThreadWorkspaceRoot = (ref: ScopedThreadRef): string | null => {
    const shell = readThreadShell(ref);
    if (shell?.worktreePath) return shell.worktreePath;
    if (!shell) return null;
    const project = appAtomRegistry
      .get(environmentProjects.projectsAtom)
      .find(
        (candidate) =>
          candidate.environmentId === shell.environmentId && candidate.id === shell.projectId,
      );
    return project?.workspaceRoot ?? null;
  };

  type HostAnswer = { readonly url: string } | "gone" | "unreachable";
  const mintUrl = async (ref: ScopedThreadRef, resource: AssetResource): Promise<HostAnswer> => {
    const connection = readPreparedConnection(ref.environmentId);
    if (!connection) return "unreachable";
    const result = await executeAtomQuery(
      appAtomRegistry,
      assetEnvironment.createUrl({ environmentId: ref.environmentId, input: { resource } }),
      { label: "Artifact file", reportFailure: false, refresh: true },
    );
    if (result._tag === "Success") {
      const url = resolveAssetUrl(connection.httpBaseUrl, result.value.relativeUrl);
      return url ? { url } : "unreachable";
    }
    const error = squashAtomCommandFailure(result);
    const tag =
      typeof error === "object" && error !== null && "_tag" in error ? String(error._tag) : "";
    return /^Asset(?!SigningKey)/.test(tag) ? "gone" : "unreachable";
  };

  const RETRY_DELAYS_MS = [1_500, 4_000, 10_000];
  const loadHostFile = (
    artifactId: string,
    versionIndex: number,
    meta: ArtifactMeta,
    ref: ScopedThreadRef,
    resources: readonly AssetResource[],
    show: (url: string) => void,
    attempt = 0,
  ) => {
    const id = previewKey(artifactId, versionIndex);
    if (attempt === 0) setPreviewState(artifactId, versionIndex, { status: "loading" });
    const run = async (): Promise<HostAnswer> => {
      for (const resource of resources) {
        const answer = await mintUrl(ref, resource);
        if (answer !== "gone") return answer;
      }
      return "gone";
    };
    void run()
      .catch((): HostAnswer => "unreachable")
      .then((answer) => {
        if (typeof answer === "object") return show(answer.url);
        const delay = answer === "unreachable" ? RETRY_DELAYS_MS[attempt] : undefined;
        if (delay !== undefined && previewStores.has(id)) {
          window.setTimeout(
            () => loadHostFile(artifactId, versionIndex, meta, ref, resources, show, attempt + 1),
            delay,
          );
          return;
        }
        setPreviewState(artifactId, versionIndex, {
          status: "unavailable",
          reason:
            answer === "gone"
              ? unavailableArtifactMessage(meta.artifactKind)
              : "The host did not answer. Try again in a moment.",
          ...(answer === "gone" ? { gone: true as const } : {}),
        });
      });
  };

  const loadArtifactPreview = (artifactId: string, versionIndex: number) => {
    const id = previewKey(artifactId, versionIndex);
    if (previewStates.has(id) && !previewExpired(id)) return;
    const meta = artifactMeta.get(artifactId + ":version:" + versionIndex);
    if (meta === undefined) {
      setPreviewState(artifactId, versionIndex, {
        status: "unavailable",
        reason: "This artifact is no longer in the loaded messages.",
      });
      return;
    }
    const ref: ScopedThreadRef = {
      environmentId: meta.environmentId as EnvironmentId,
      threadId: meta.threadId as ThreadId,
    };
    const showUrl = (url: string) =>
      setPreviewState(artifactId, versionIndex, {
        status: "ready",
        preview:
          meta.kind === "image"
            ? { type: "image", url, alt: meta.alt }
            : { type: "link", url, title: meta.title ?? meta.alt },
      });
    if (meta.attachmentId) {
      const resource: AssetResource = {
        _tag: "attachment",
        attachmentId: meta.attachmentId,
        // Without these the host only offers a page, PDF or video as a download.
        ...(meta.kind === "image"
          ? {}
          : { disposition: "inline", ...(meta.mimeType ? { mimeType: meta.mimeType } : {}) }),
      };
      loadHostFile(artifactId, versionIndex, meta, ref, [resource], showUrl);
      return;
    }
    if (meta.source !== undefined) {
      const media = resolveMediaSource(meta.source, {
        threadId: ref.threadId,
        workspaceRoot: readThreadWorkspaceRoot(ref),
        imageEmbed: true,
      });
      if (media?.access === "direct") return showUrl(media.uri);
      if (media?.access !== "environment") {
        setPreviewState(artifactId, versionIndex, {
          status: "unavailable",
          reason: unavailableArtifactMessage(meta.artifactKind),
          gone: true,
        });
        return;
      }
      loadHostFile(artifactId, versionIndex, meta, ref, [media.resource], showUrl);
      return;
    }
    if (meta.kind === "link" && meta.filePath !== null) {
      const target = classifyArtifactImageTarget(meta.filePath, readThreadWorkspaceRoot(ref));
      if (target.kind !== "host-file") return showUrl(target.url);
      const file = { threadId: ref.threadId, path: target.path };
      // The host only signs a link to an office file or a table as a download.
      const resource: AssetResource = /\.(?:html?|pdf)$/i.test(target.path)
        ? { _tag: target.insideWorkspace ? "workspace-file" : "media-file", ...file }
        : { _tag: "media-file", ...file, disposition: "attachment" };
      loadHostFile(artifactId, versionIndex, meta, ref, [resource], showUrl);
      return;
    }
    if (meta.kind === "link") {
      if (meta.url !== null) {
        setPreviewState(artifactId, versionIndex, {
          status: "ready",
          preview: { type: "link", url: meta.url, title: meta.title },
        });
      } else {
        setPreviewState(artifactId, versionIndex, {
          status: "unavailable",
          reason: unavailableArtifactMessage(meta.artifactKind),
        });
      }
      return;
    }
    const ordinal = meta.checkpointOrdinal;
    const filePath = meta.filePath;
    if (ordinal === null || ordinal <= 0 || filePath === null) {
      setPreviewState(artifactId, versionIndex, {
        status: "unavailable",
        reason: unavailableArtifactMessage("diff"),
      });
      return;
    }
    setPreviewState(artifactId, versionIndex, { status: "loading" });
    const atom =
      ordinal - 1 === 0
        ? orchestrationEnvironment.fullThreadDiff({
            environmentId: ref.environmentId,
            input: { threadId: ref.threadId, toTurnCount: ordinal, ignoreWhitespace: false },
          })
        : orchestrationEnvironment.turnDiff({
            environmentId: ref.environmentId,
            input: {
              threadId: ref.threadId,
              fromTurnCount: ordinal - 1,
              toTurnCount: ordinal,
              ignoreWhitespace: false,
            },
          });
    void awaitAsyncResultValue({ registry: appAtomRegistry, atom, timeoutMs: 8_000 })
      .then((result) => {
        if (AsyncResult.isFailure(result)) {
          setPreviewState(artifactId, versionIndex, {
            status: "unavailable",
            reason: "The checkpoint diff could not be loaded.",
          });
          return;
        }
        if (!AsyncResult.isSuccess(result)) {
          setPreviewState(artifactId, versionIndex, {
            status: "unavailable",
            reason: "The checkpoint diff timed out.",
          });
          return;
        }
        const lines = resolveDiffFromResult(result.value, filePath);
        if (lines === null || lines.length === 0) {
          setPreviewState(artifactId, versionIndex, {
            status: "unavailable",
            reason: "The server did not return hunks for this file.",
          });
          return;
        }
        setPreviewState(artifactId, versionIndex, {
          status: "ready",
          preview: {
            type: "diff",
            file: filePath,
            additions: meta.additions,
            deletions: meta.deletions,
            lines,
          },
        });
      })
      .catch(() => {
        setPreviewState(artifactId, versionIndex, {
          status: "unavailable",
          reason: "The checkpoint diff could not be loaded.",
        });
      });
  };

  const getArtifactIndexStore = (scope: MissionArtifactScope) => {
    if (scope.kind === "thread") return EMPTY_ARTIFACT_STORE;
    const cacheKey = `${scope.kind}:${scope.key}`;
    const cached = indexStores.get(cacheKey);
    if (cached !== undefined) return cached;
    let value: readonly MissionArtifact[] = EMPTY_ARTIFACTS;
    let attached = false;
    let unsubMain: (() => void) | null = null;
    const storeListeners = new Set<() => void>();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let queue: string[] = [];
    let limit = ARTIFACT_THREAD_PAGE;
    let older = 0;
    let rebuildScheduled = false;
    const queuedOrSeen = new Set<string>();
    const failedKeys = new Set<string>();
    let activeLoads = 0;
    let stopped = false;
    let abortController: AbortController | null = null;
    let lastThreadsRef: ReadonlyMap<string, MissionThread> | null = null;
    let lastLimit = limit;
    const collected = new Map<string, readonly MissionArtifact[]>();
    const collectedAt = new Map<string, number>();
    let forget: ReturnType<typeof setTimeout> | null = null;
    const notify = () => {
      for (const listener of storeListeners) listener();
    };
    const retryFailed = () => {
      if (stopped || failedKeys.size === 0) return;
      for (const key of failedKeys) {
        queue.push(key);
      }
      failedKeys.clear();
      rebuildValue();
      pump();
    };
    const rebuildValue = () => {
      // Threads finish loading out of order. The list stays newest first.
      value = [...queuedOrSeen].flatMap((key) => collected.get(key) ?? []);
      threadsRead.set(value, collected.size);
      artifactIndexProgress.set(value, {
        read: collected.size,
        total: queuedOrSeen.size,
        notLoaded: failedKeys.size,
        loading: activeLoads > 0 || queue.length > 0,
        retry: retryFailed,
        older,
        readOlder: () => {
          limit += ARTIFACT_THREAD_PAGE;
          enqueueNewThreads();
        },
      });
      notify();
    };
    const scheduleRebuild = () => {
      if (rebuildScheduled) return;
      rebuildScheduled = true;
      const timer = setTimeout(() => {
        rebuildScheduled = false;
        timers.delete(timer);
        rebuildValue();
      }, 400);
      timers.add(timer);
    };
    const addThreadArtifacts = (key: string, projection: ArtifactSource | null) => {
      failedKeys.delete(key);
      const artifacts = deriveArtifactsForProjection(key, projection);
      collected.set(key, artifacts);
      scheduleRebuild();
    };
    let scheduled = false;
    const scheduleNext = () => {
      if (scheduled || stopped || storeListeners.size === 0) return;
      scheduled = true;
      const timer = setTimeout(() => {
        scheduled = false;
        timers.delete(timer);
        pump();
      }, 0);
      timers.add(timer);
    };
    const finishLoad = () => {
      activeLoads = Math.max(0, activeLoads - 1);
      if (activeLoads === 0 && queue.length === 0) rebuildValue();
      scheduleNext();
    };
    const loadThread = (key: string) => {
      activeLoads += 1;
      const ref = refOf(key);
      if (ref === null) {
        finishLoad();
        return;
      }
      const updatedAt = engine.getThread(key)?.updatedAt ?? 0;
      const detail = appAtomRegistry.get(environmentThreadDetails.stateAtom(ref));
      const projection = Option.getOrNull(detail.data);
      if (projection !== null && !detail.history.hasMoreHistory) {
        collectedAt.set(key, updatedAt);
        addThreadArtifacts(key, projection);
        finishLoad();
        return;
      }
      void wholeThread(key, ref, updatedAt, abortController?.signal).then((thread) => {
        if (stopped || !queuedOrSeen.has(key)) return;
        if (thread === null) {
          failedKeys.add(key);
          scheduleRebuild();
        } else {
          collectedAt.set(key, updatedAt);
          addThreadArtifacts(key, thread);
        }
        finishLoad();
      });
    };
    const pump = () => {
      if (stopped || storeListeners.size === 0) return;
      for (let batch = 0; batch < 4 && activeLoads < 4 && queue.length > 0; batch++) {
        const key = queue.shift();
        if (key === undefined) break;
        loadThread(key);
      }
    };
    const scopeThreadKeys = (): string[] => {
      const threads = [...engine.getSnapshot().threads.values()].toSorted(
        (left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0),
      );
      if (scope.kind === "project") {
        const parsed = parseScopedProjectKey(scope.key);
        return threads
          .filter((thread) => {
            if (parsed !== null) {
              return (
                thread.environmentId === String(parsed.environmentId) &&
                thread.project?.id === String(parsed.projectId)
              );
            }
            return thread.project?.id === scope.key;
          })
          .map((thread) => thread.key);
      }
      return threads.map((thread) => thread.key);
    };
    const enqueueNewThreads = () => {
      const threadsRef = engine.getThreads();
      if (threadsRef === lastThreadsRef && limit === lastLimit) return;
      lastThreadsRef = threadsRef;
      lastLimit = limit;
      let added = false;
      const keys = scopeThreadKeys();
      const before = older;
      for (const key of keys.slice(0, limit)) {
        if (queuedOrSeen.has(key)) continue;
        queuedOrSeen.add(key);
        added = true;
        if (collectedAt.get(key) !== (engine.getThread(key)?.updatedAt ?? 0)) queue.push(key);
      }
      older = keys.filter((key) => !queuedOrSeen.has(key)).length;
      if (added || older !== before) rebuildValue();
      if (added) pump();
    };
    const store: MissionDetailStore<readonly MissionArtifact[]> = {
      subscribe: (listener) => {
        storeListeners.add(listener);
        if (!attached) {
          attached = true;
          if (forget !== null) clearTimeout(forget);
          forget = null;
          indexStores.set(cacheKey, store);
          stopped = false;
          abortController = new AbortController();
          lastThreadsRef = null;
          unsubMain = engine.subscribe(enqueueNewThreads);
          enqueueNewThreads();
        }
        return () => {
          storeListeners.delete(listener);
          if (storeListeners.size === 0 && attached) {
            attached = false;
            stopped = true;
            abortController?.abort();
            abortController = null;
            unsubMain?.();
            unsubMain = null;
            for (const timer of timers) clearTimeout(timer);
            timers.clear();
            scheduled = false;
            rebuildScheduled = false;
            activeLoads = 0;
            queue = [];
            queuedOrSeen.clear();
            failedKeys.clear();
            lastThreadsRef = null;
            // Opening a file leaves the page. Coming back has to find the same threads read.
            forget = setTimeout(() => {
              collected.clear();
              collectedAt.clear();
              value = EMPTY_ARTIFACTS;
              limit = ARTIFACT_THREAD_PAGE;
              if (indexStores.get(cacheKey) === store) indexStores.delete(cacheKey);
            }, INDEX_KEPT_MS);
          }
        };
      },
      get: () => value,
    };
    indexStores.set(cacheKey, store);
    return store;
  };

  const engine: LiveEngine = {
    refresh: recompute,
    subscribe: lifecycle.subscribeMain,
    subscribeNow,
    getSnapshot: () => snapshot,
    getNow: () => clockNow,
    getFamilies: () => snapshot.families,
    getThreads: () => snapshot.threads,
    getThread: (key: string) => snapshot.threads.get(key) ?? null,
    getHarnesses: () => snapshot.harnesses,
    getFamilyForThread: (key: string) =>
      snapshot.families.find((family) => family.members.includes(key)) ?? null,
    getPendingStore,
    getArtifactStore,
    getEventStore,
    getArtifactPreviewStore,
    loadArtifactPreview,
    getArtifactIndexStore,
  };
  return engine;
}

let liveEngineCache: LiveEngine | null = null;

export function getLiveMissionEngine(): LiveEngine {
  liveEngineCache ??= createLiveEngine();
  return liveEngineCache;
}

let liveToast: MissionToast | null = null;
let toastSequence = 0;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
const toastListeners = new Set<() => void>();

function notifyToast() {
  for (const listener of toastListeners) listener();
}

function dismissLiveToast(): void {
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (liveToast === null) return;
  liveToast = null;
  notifyToast();
}

function showLiveToast(message: string, undo: MissionUndo | null = null): void {
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastSequence += 1;
  liveToast = {
    id: toastSequence,
    message,
    undoLabel: undo === null ? null : "Undo",
    undo,
  };
  notifyToast();
  toastTimer = setTimeout(() => {
    toastTimer = null;
    liveToast = null;
    notifyToast();
  }, 6_000);
}

function subscribeToast(listener: () => void): () => void {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

const announcedResults = new WeakSet<MissionActionResult>();

const RACE_WINNERS_KEY = "t3code:mission-race-winners:v1";
let raceWinners: ReadonlyMap<string, string> | null = null;
const messagedRaceWinners = new Map<string, string>();

function readRaceWinners(): ReadonlyMap<string, string> {
  if (raceWinners !== null) return raceWinners;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RACE_WINNERS_KEY) ?? "[]");
    raceWinners = new Map(Array.isArray(stored) ? stored : []);
  } catch {
    raceWinners = new Map();
  }
  return raceWinners;
}

function saveRaceWinner(raceId: string, winner: string | null) {
  const next = new Map(readRaceWinners());
  const canonical = canonicalRaceId(raceId);
  if (canonical !== raceId) next.delete(raceId);
  if (winner === null) next.delete(canonical);
  else next.set(canonical, winner);
  raceWinners = next;
  try {
    localStorage.setItem(RACE_WINNERS_KEY, JSON.stringify([...next]));
  } catch {
    // The pick still shows until the page reloads.
  }
}

function announce(result: MissionActionResult): MissionActionResult {
  if (announcedResults.has(result)) return result;
  announcedResults.add(result);
  if (result.ok) {
    if (result.message !== null && result.message.length > 0) {
      showLiveToast(result.message, result.hasUndo ? result.undo : null);
    }
  } else {
    showLiveToast(result.error ?? "The action failed.", result.hasUndo ? result.undo : null);
  }
  return result;
}

function makeLiveSource(engine: LiveEngine): Omit<MissionSourceValue, "actions"> {
  return {
    mode: "live",
    subscribe: engine.subscribe,
    subscribeNow: engine.subscribeNow,
    subscribeToast,
    getNow: engine.getNow,
    getFamilies: engine.getFamilies,
    getThreads: engine.getThreads,
    getThread: engine.getThread,
    getHarnesses: engine.getHarnesses,
    getToast: () => liveToast,
    dismissToast: dismissLiveToast,
    getPendingStore: engine.getPendingStore,
    getArtifactStore: engine.getArtifactStore,
    getEventStore: engine.getEventStore,
    getArtifactPreviewStore: engine.getArtifactPreviewStore,
    loadArtifactPreview: engine.loadArtifactPreview,
    getArtifactIndexStore: engine.getArtifactIndexStore,
  };
}

function useLiveMissionActions(): MissionActions {
  const navigate = useNavigate();
  const threadActions = useThreadActions();
  const visit = useMarkThreadVisited();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, {
    reportFailure: false,
  });
  const respondToApproval = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const respondToUserInput = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const setInteractionMode = useOrchestrationCommand(threadEnvironment.setInteractionMode, {
    reportFailure: false,
  });
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  const forkFromRun = useOrchestrationCommand(threadEnvironment.forkFromRun, {
    reportFailure: false,
  });
  const mergePullRequestCommand = useAtomCommand(pullRequestEnvironment.runAction, {
    reportFailure: false,
  });

  const withDetail = async <T,>(ref: ScopedThreadRef, run: () => Promise<T>): Promise<T> => {
    const atom = environmentThreadDetails.stateAtom(ref);
    if (Option.isSome(appAtomRegistry.get(atom).data)) return run();
    const unmount = appAtomRegistry.mount(atom);
    return waitForAtomValue({
      registry: appAtomRegistry,
      atom,
      predicate: (value) => Option.isSome(value.data),
      timeoutMs: 1_500,
    })
      .then(() => run())
      .finally(unmount);
  };

  const pendingRequestsOf = (ref: ScopedThreadRef): PendingThreadRequests | null =>
    appAtomRegistry.get(environmentThreadDetails.pendingRequestsAtom(ref));

  const projectionOf = (ref: ScopedThreadRef): OrchestrationV2ThreadProjection | null =>
    Option.getOrNull(appAtomRegistry.get(environmentThreadDetails.stateAtom(ref)).data);

  /** Loads the thread first when its cabin's brief might be due, so it isn't sent twice. */
  const withCabinBrief = async (
    ref: ScopedThreadRef,
    shell: { readonly group?: { readonly id: string } | null | undefined },
    text: string,
    skipHistoryLoad = false,
  ): Promise<string> => {
    if (briefForCabinMessage(shell, null, text) === text) return text;
    const texts = () =>
      projectionOf(ref)?.messages.flatMap((message) =>
        message.role === "user" ? [message.text] : [],
      ) ?? null;
    if (skipHistoryLoad) {
      return briefForCabinMessage(shell, texts(), text);
    }
    const history = await withDetail(ref, async () => texts()).catch(texts);
    return briefForCabinMessage(shell, history, text);
  };

  const startTurnMessage = async (
    key: string,
    text: string,
    options: {
      readonly modelSelection?: ModelSelection;
      readonly interactionMode?: "default" | "plan";
      readonly sourceProposedPlan?: { readonly threadId: ThreadId; readonly planId: PlanId };
      readonly skipHistoryLoad?: boolean;
      readonly attachments?: readonly ChatAttachment[];
    } = {},
  ): Promise<MissionActionResult> => {
    const ref = refOf(key);
    if (ref === null) return missionActionFailure("Thread not found");
    const shell = readThreadShell(ref);
    if (shell === null) return missionActionFailure("Thread not found");
    if (!readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope)) {
      return missionActionFailure("This connection cannot change threads.");
    }
    const modelSelection = resolveLiveModelSelection(shell.modelSelection, options.modelSelection);
    const messageId = newMessageId();
    const wireText = options.sourceProposedPlan
      ? text
      : await withCabinBrief(ref, shell, text, options.skipHistoryLoad === true);
    const result = await startTurn({
      environmentId: ref.environmentId,
      input: {
        threadId: ref.threadId,
        message: {
          messageId,
          role: "user",
          text: wireText,
          attachments: [...(options.attachments ?? [])],
        },
        ...(modelSelection ? { modelSelection } : {}),
        runtimeMode: shell.runtimeMode,
        interactionMode: options.interactionMode ?? shell.interactionMode,
        ...(options.sourceProposedPlan === undefined
          ? {}
          : {
              sourceProposedPlan: {
                threadId: options.sourceProposedPlan.threadId,
                planId: options.sourceProposedPlan.planId,
              },
            }),
        createdAt: new Date().toISOString(),
      },
    });
    return fromAsyncResult(result);
  };

  const pickProviderModel = (
    key: string,
    harnessId: string | undefined,
  ):
    | { readonly ok: true; readonly selection?: ModelSelection }
    | { readonly ok: false; readonly result: MissionActionResult } => {
    const engine = getLiveMissionEngine();
    const thread = engine.getThread(key);
    if (thread === null) return { ok: false, result: missionActionFailure("Thread not found") };
    if (harnessId === undefined) return { ok: true };
    const providers = appAtomRegistry
      .get(environmentPresentations.providersByEnvironmentAtom)
      .get(thread.environmentId as EnvironmentId);
    const provider = (providers ?? []).find((candidate) => {
      const instanceId = String(candidate.instanceId);
      return (
        missionHarnessKey(thread.environmentId, instanceId) === harnessId ||
        instanceId === harnessId
      );
    });
    if (
      provider !== undefined &&
      missionHarnessKey(thread.environmentId, String(provider.instanceId)) ===
        missionHarnessKey(thread.environmentId, thread.providerInstanceId)
    ) {
      return { ok: true };
    }
    if (provider === undefined || !provider.enabled) {
      return {
        ok: false,
        result: missionActionUnsupported("That harness is not available on this thread's machine."),
      };
    }
    const model =
      provider.models.find((candidate) => candidate.isDefault && !candidate.isCustom)?.slug ??
      provider.models.find((candidate) => !candidate.isCustom)?.slug ??
      provider.models[0]?.slug;
    if (model === undefined) {
      return {
        ok: false,
        result: missionActionUnsupported("That harness has no model this connection can run."),
      };
    }
    const ref = refOf(key);
    const shell = ref === null ? null : readThreadShell(ref);
    const candidate: ModelSelection = {
      instanceId: ProviderInstanceId.make(provider.instanceId),
      model,
    };
    const selection =
      shell === null ? candidate : resolveLiveModelSelection(shell.modelSelection, candidate);
    return selection === undefined ? { ok: true } : { ok: true, selection };
  };

  const settleOne = async (key: string): Promise<MissionActionResult> => {
    const ref = refOf(key);
    if (ref === null) return missionActionFailure("Thread not found");
    return fromAsyncResult(await threadActions.settleThread(ref, { silent: true }));
  };
  const unsettleOne = async (key: string): Promise<MissionActionResult> => {
    const ref = refOf(key);
    if (ref === null) return missionActionFailure("Thread not found");
    return fromAsyncResult(await threadActions.unsettleThread(ref));
  };
  const snoozeOne = async (key: string, untilIso: string): Promise<MissionActionResult> => {
    const ref = refOf(key);
    if (ref === null) return missionActionFailure("Thread not found");
    return fromAsyncResult(await threadActions.snoozeThread(ref, untilIso, { silent: true }));
  };
  const wakeOne = async (key: string): Promise<MissionActionResult> => {
    const ref = refOf(key);
    if (ref === null) return missionActionFailure("Thread not found");
    return fromAsyncResult(await threadActions.unsnoozeThread(ref));
  };
  const pinOne = async (key: string): Promise<MissionActionResult> => {
    const ref = refOf(key);
    if (ref === null) return missionActionFailure("Thread not found");
    return fromAsyncResult(await threadActions.pinThread(ref, { silent: true }));
  };
  const unpinOne = async (key: string): Promise<MissionActionResult> => {
    const ref = refOf(key);
    if (ref === null) return missionActionFailure("Thread not found");
    return fromAsyncResult(await threadActions.unpinThread(ref, { silent: true }));
  };
  const stopOne = async (key: string): Promise<MissionActionResult> => {
    const ref = refOf(key);
    if (ref === null) return missionActionFailure("Thread not found");
    const result = await interruptTurn({
      environmentId: ref.environmentId,
      input: { threadId: ref.threadId },
    });
    return fromAsyncResult(result);
  };

  const batch = async (
    keys: MissionKeys,
    runOne: (key: string) => Promise<MissionActionResult>,
  ): Promise<{
    readonly succeeded: string[];
    readonly failures: string[];
    readonly failedKeys: string[];
  }> => {
    const succeeded: string[] = [];
    const failures: string[] = [];
    const failedKeys: string[] = [];
    for (const key of singleKeyList(keys)) {
      const result = await runOne(key);
      if (result.ok) succeeded.push(key);
      else {
        failures.push(result.error ?? key);
        failedKeys.push(key);
      }
    }
    return { succeeded, failures, failedKeys };
  };

  /** The undo plan reports failure as a value. The toast only shows one that throws. */
  const undoOrThrow = async (...input: Parameters<typeof threadActions.runUndoPlan>) => {
    const result = await threadActions.runUndoPlan(...input);
    if (result._tag !== "Success") throw new Error("Undo failed.");
  };
  const batchMessage = async (
    action: string,
    keys: MissionKeys,
    runOne: (key: string) => Promise<MissionActionResult>,
    undoRun: (succeeded: readonly string[]) => Promise<void>,
  ): Promise<MissionActionResult> => {
    const list = singleKeyList(keys);
    if (list.length === 0) return missionActionFailure("No threads were selected.");
    const { succeeded, failures } = await batch(list, runOne);
    const undo: MissionUndo | null =
      succeeded.length > 0 ? { label: "Undo", run: () => undoRun(succeeded) } : null;
    if (failures.length > 0) {
      return {
        ok: false,
        unsupported: false,
        error:
          succeeded.length > 0
            ? `${action} ${succeeded.length} of ${list.length} threads. ${failures[0]}`
            : (failures[0] ?? `${action} failed.`),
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
    return missionActionSuccess(
      `${action} ${succeeded.length} ${succeeded.length === 1 ? "thread" : "threads"}`,
      undo,
    );
  };

  const launchRace = async (
    input: MissionLaunchRaceInput,
    standalone = false,
    raceGroupId?: string | null,
  ) => {
    const projectRef = parseScopedProjectKey(input.projectKey);
    if (projectRef === null) return missionActionFailure("Choose a project for the race.");
    const project = appAtomRegistry
      .get(environmentProjects.projectsAtom)
      .find(
        (candidate) =>
          String(candidate.environmentId) === String(projectRef.environmentId) &&
          String(candidate.id) === String(projectRef.projectId),
      );
    if (project === undefined) return missionActionFailure("That project is not connected.");
    const providers =
      appAtomRegistry
        .get(environmentPresentations.providersByEnvironmentAtom)
        .get(projectRef.environmentId) ?? [];
    const serverSettings =
      appAtomRegistry.get(serverEnvironment.settingsValueAtom(projectRef.environmentId)) ??
      DEFAULT_SERVER_SETTINGS;
    const defaultRuntimeMode = resolveProjectSettings(serverSettings, project.id, project).settings
      .defaultRuntimeMode;
    const plan = resolveLiveRaceLaunchPlan({
      environmentId: String(projectRef.environmentId),
      projectCwd: project.workspaceRoot,
      baseBranch: input.baseBranch,
      prompt: input.prompt,
      entries: input.entries,
      providers,
      ...(input.runtimeMode !== undefined ? { requestedRuntimeMode: input.runtimeMode } : {}),
      defaultRuntimeMode,
      standalone,
    });
    if (!plan.ok) return plan.result;
    if (standalone) {
      const owner = godOfThread(raceGroupId);
      const modelSelection = plan.selections[0];
      if (!modelSelection) return missionActionFailure("Could not start the thread.");
      const threadId = newThreadId();
      const createdAt = new Date().toISOString();
      const group = owner === "hermes" ? undefined : cabinGroup(owner);
      const text =
        owner === "hermes"
          ? input.prompt
          : withBrief(cabinBrief(owner, resolveCabinSubagentModel(owner)), input.prompt);
      const result = await startTurn({
        environmentId: projectRef.environmentId,
        input: {
          threadId,
          message: {
            messageId: newMessageId(),
            role: "user",
            text,
            attachments: [],
          },
          runtimeMode: plan.runtimeMode,
          interactionMode: "default",
          bootstrap: {
            createThread: {
              projectId: projectRef.projectId,
              title: `${plan.name} (${modelSelection.model})`,
              modelSelection,
              runtimeMode: plan.runtimeMode,
              interactionMode: "default",
              branch: null,
              worktreePath: null,
              createdAt,
              ...(group ? { group } : {}),
            },
            prepareWorktree: {
              projectCwd: project.workspaceRoot,
              baseBranch: input.baseBranch,
              requireWorktree: true,
            },
            runSetupScript: true,
          },
          createdAt,
        },
      });
      if ((result as { readonly _tag: string })._tag !== "Success") {
        return missionActionFailure("Could not start the race follow-up.");
      }
      const ref = scopeThreadRef(projectRef.environmentId, threadId);
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(ref),
      });
      return missionActionSuccess();
    }
    const startTurnForRace = async (
      target: Parameters<typeof startTurn>[0],
    ): Promise<{ readonly _tag: string }> => {
      const result = await startTurn(target);
      return result as { readonly _tag: string };
    };
    const launched = await launchForkRace({
      projectRef,
      input: {
        name: plan.name,
        prompt: input.prompt,
        selections: plan.selections,
        standalone,
      },
      runtimeMode: plan.runtimeMode,
      projectCwd: project.workspaceRoot,
      baseBranch: input.baseBranch,
      startTurn: startTurnForRace,
    });
    if (launched.firstCreatedThreadId === null) {
      return missionActionFailure("Could not start the race.");
    }
    void navigate({ to: "/mission" });
    const failures = launched.failedModels.length;
    return announce(
      missionActionSuccess(
        failures === 0
          ? `Started ${plan.selections.length} runs`
          : `Started ${plan.selections.length - failures} runs; ${failures} failed`,
      ),
    );
  };

  const followUp = (input: MissionJudgeRaceInput | MissionCombineRaceInput) => {
    if (!input.raceId) {
      return Promise.resolve(missionActionFailure("No active race selected."));
    }
    const state = useMissionStore.getState().race;
    const combining = "instructions" in input;
    const resolved = resolveRaceFollowUpRuns({
      threads: getLiveMissionEngine().getThreads(),
      raceId: input.raceId,
      runKeys: input.runKeys,
      combining,
      leftRunKey: state.leftRunKey,
      rightRunKey: state.rightRunKey,
    });
    if (!resolved.ok) {
      return Promise.resolve(missionActionFailure(resolved.error));
    }
    const selected = resolved.selected;
    const left = selected[0];
    if (
      !left?.project ||
      !left.branch ||
      selected.length < 2 ||
      selected.some(
        (run) =>
          !run.branch ||
          run.environmentId !== left.environmentId ||
          run.project?.id !== left.project?.id,
      )
    ) {
      return Promise.resolve(missionActionFailure("Each run needs a branch in the same project."));
    }
    const task = combining
      ? input.instructions
      : "Judge these runs by their changes and checks. Explain your choice by run number. Do not change any files.";
    const branches = selected.map((run, index) => `Run ${index + 1}: ${run.branch}`);
    return launchRace(
      {
        projectKey: `${left.environmentId}:${left.project.id}`,
        prompt: [
          task,
          ...branches,
          "Keep all original branches. Do not merge or delete them.",
        ].join("\n"),
        entries: [{ harnessId: input.harnessId, model: input.model }],
        baseBranch: left.branch,
      },
      true,
      left.groupId,
    );
  };

  const actions: MissionActions = {
    answer: (input: MissionAnswerInput) => {
      const ref = refOf(input.key);
      if (ref === null) return Promise.resolve(missionActionFailure("Thread not found"));
      return withDetail(ref, async () => {
        const pending = pendingRequestsOf(ref);
        const userInput = pending?.userInputs.find(
          (candidate) => String(candidate.requestId) === input.requestId,
        );
        if (userInput === undefined) {
          return missionActionFailure("That question is no longer waiting.");
        }
        if (userInput.responseCapability === "not_resumable") {
          return missionActionFailure("This question can no longer be answered.");
        }
        const validated = validateUserInputAnswers(userInput.questions, input.answers);
        if (!validated.ok) {
          return missionActionFailure(validated.error);
        }
        const result = await respondToUserInput({
          environmentId: ref.environmentId,
          input: {
            threadId: ref.threadId,
            requestId: RuntimeRequestId.make(input.requestId),
            answers: validated.answers,
          },
        });
        return fromAsyncResult(result);
      });
    },
    allow: (input: MissionAllowInput) => {
      const ref = refOf(input.key);
      if (ref === null) return Promise.resolve(missionActionFailure("Thread not found"));
      return withDetail(ref, async () => {
        return liveAllowWithRequest(
          {
            readPending: async () => {
              const pending = pendingRequestsOf(ref);
              const projection = projectionOf(ref);
              return deriveLivePendingFromRequests(input.key, pending, projection);
            },
            respondApproval: async (approvalInput) => {
              const result = await respondToApproval({
                environmentId: ref.environmentId,
                input: {
                  threadId: ref.threadId,
                  requestId: RuntimeRequestId.make(approvalInput.requestId),
                  decision: approvalInput.decision,
                },
              });
              return fromAsyncResult(result);
            },
          },
          input,
        );
      });
    },
    deny: (input: MissionDenyInput) => {
      const ref = refOf(input.key);
      if (ref === null) return Promise.resolve(missionActionFailure("Thread not found"));
      return withDetail(ref, async () => {
        const pending = pendingRequestsOf(ref);
        const approval = pending?.approvals.find(
          (candidate) => String(candidate.requestId) === input.requestId,
        );
        if (approval === undefined) {
          return missionActionFailure("That permission request is no longer waiting.");
        }
        if (approval.responseCapability !== "live") {
          return missionActionFailure("This permission request can no longer be answered.");
        }
        if (
          approval.options !== undefined &&
          approval.options.length > 0 &&
          !approval.options.some((option) => option.decision === "decline")
        ) {
          return missionActionFailure("Refusing is not offered for this permission request.");
        }
        const result = await respondToApproval({
          environmentId: ref.environmentId,
          input: {
            threadId: ref.threadId,
            requestId: RuntimeRequestId.make(input.requestId),
            decision: "decline",
          },
        });
        return fromAsyncResult(result, "Refused. It can continue without the permission.");
      });
    },
    approvePlan: (input: MissionApprovePlanInput) => {
      const ref = refOf(input.key);
      if (ref === null) return Promise.resolve(missionActionFailure("Thread not found"));
      return withDetail(ref, async () => {
        const projection = projectionOf(ref);
        const plan = projection?.plans.findLast(
          (candidate) =>
            candidate.kind === "proposed_plan" &&
            String(candidate.id) === input.planId &&
            candidate.status !== "completed" &&
            candidate.status !== "superseded",
        );
        if (plan === undefined || plan.kind !== "proposed_plan") {
          return missionActionFailure("That plan is no longer waiting.");
        }
        const modeResult = await setInteractionMode({
          environmentId: ref.environmentId,
          input: { threadId: ref.threadId, interactionMode: "default" },
        });
        const modeFailure = fromAsyncResult(modeResult);
        if (!modeFailure.ok) return modeFailure;
        return startTurnMessage(input.key, `${PLAN_IMPLEMENTATION_PROMPT_PREFIX}${plan.markdown}`, {
          interactionMode: "default",
          sourceProposedPlan: { threadId: ref.threadId, planId: PlanId.make(String(plan.id)) },
        });
      });
    },
    message: (key, text, attachments) => {
      const thread = getLiveMissionEngine().getThread(key);
      if (isSettledChild(thread ?? undefined)) {
        return Promise.resolve(
          missionActionFailure("Settled subagents are not reopened by messages."),
        );
      }
      return startTurnMessage(key, text, attachments ? { attachments } : {});
    },
    messageMany: async (keys, text) => {
      const engine = getLiveMissionEngine();
      const list = resolveFamilyActionKeys(
        singleKeyList(keys),
        "messageMany",
        engine.getThreads(),
        engine.getFamilies(),
      );
      if (list.length === 0) return missionActionFailure("No active threads to message.");
      const { succeeded, failures, failedKeys } = await batch(list, (key) =>
        startTurnMessage(key, text, { skipHistoryLoad: true }),
      );
      if (failures.length > 0) {
        const reason = failures[0] ?? "The message could not be sent.";
        return {
          ...missionActionFailure(
            succeeded.length > 0
              ? `Sent to ${succeeded.length} of ${list.length} threads. ${reason}`
              : reason,
          ),
          failedKeys,
        };
      }
      return missionActionSuccess(
        `Sent to ${succeeded.length} ${succeeded.length === 1 ? "thread" : "threads"}`,
      );
    },
    retry: async (key, harnessId) => {
      const chosen = pickProviderModel(key, harnessId);
      if (!chosen.ok) return chosen.result;
      return startTurnMessage(
        key,
        getLiveMissionEngine().getThread(key)?.state === "failed"
          ? "Try the failing part again."
          : "Continue.",
        chosen.selection ? { modelSelection: chosen.selection } : undefined,
      );
    },
    settle: (keys) => {
      const engine = getLiveMissionEngine();
      const targets = resolveFamilyActionKeys(
        singleKeyList(keys),
        "settle",
        engine.getThreads(),
        engine.getFamilies(),
      );
      if (targets.length === 0) return Promise.resolve(missionActionSuccess());
      const plans = new Map<string, ThreadUndoPlan>();
      for (const key of targets) {
        const ref = refOf(key);
        const shell = ref === null ? null : readThreadShell(ref);
        plans.set(key, planThreadUndo("settle", shell));
      }
      return batchMessage("Settled", targets, settleOne, async (succeeded) => {
        for (const key of succeeded) {
          const ref = refOf(key);
          const plan = plans.get(key);
          if (ref !== null && plan !== undefined) {
            await undoOrThrow(ref, plan);
          } else {
            await unsettleOne(key);
          }
        }
      });
    },
    reopen: async (keys) => {
      const engine = getLiveMissionEngine();
      const targets = resolveFamilyActionKeys(
        singleKeyList(keys),
        "reopen",
        engine.getThreads(),
        engine.getFamilies(),
      );
      if (targets.length === 0) return missionActionSuccess();
      const result = await batch(targets, unsettleOne);
      if (result.failures.length > 0) {
        return missionActionFailure(result.failures[0] ?? "Could not reopen the thread.");
      }
      return missionActionSuccess();
    },
    snooze: async (keys, untilIso) => {
      const until = Date.parse(untilIso);
      if (!Number.isFinite(until)) return missionActionFailure("Choose a valid wake time.");
      const engine = getLiveMissionEngine();
      const targets = resolveFamilyActionKeys(
        singleKeyList(keys),
        "snooze",
        engine.getThreads(),
        engine.getFamilies(),
      );
      if (targets.length === 0) return missionActionFailure("No active threads to snooze.");
      const plans = new Map<string, ThreadUndoPlan>();
      for (const key of targets) {
        const ref = refOf(key);
        const shell = ref === null ? null : readThreadShell(ref);
        plans.set(key, planThreadUndo("snooze", shell));
      }
      return batchMessage(
        "Snoozed",
        targets,
        (key) => snoozeOne(key, new Date(until).toISOString()),
        async (succeeded) => {
          for (const key of succeeded) {
            const ref = refOf(key);
            const plan = plans.get(key);
            if (ref !== null && plan !== undefined) {
              await undoOrThrow(ref, plan);
            } else {
              await wakeOne(key);
            }
          }
        },
      );
    },
    wake: async (keys) => {
      const engine = getLiveMissionEngine();
      const targets = resolveFamilyActionKeys(
        singleKeyList(keys),
        "wake",
        engine.getThreads(),
        engine.getFamilies(),
      );
      if (targets.length === 0) return missionActionSuccess();
      const result = await batch(targets, wakeOne);
      if (result.failures.length > 0) {
        return missionActionFailure(result.failures[0] ?? "Could not wake the thread.");
      }
      return missionActionSuccess();
    },
    pin: (keys) => {
      const engine = getLiveMissionEngine();
      const targets = resolveFamilyActionKeys(
        singleKeyList(keys),
        "pin",
        engine.getThreads(),
        engine.getFamilies(),
      );
      if (targets.length === 0) return Promise.resolve(missionActionSuccess());
      const nowIso = new Date().toISOString();
      const snoozeByKey = new Map<string, string>();
      for (const key of targets) {
        const ref = refOf(key);
        const shell = ref === null ? null : readThreadShell(ref);
        if (
          shell !== null &&
          shell.snoozedUntil !== null &&
          effectiveSnoozed(shell, { now: nowIso })
        ) {
          snoozeByKey.set(key, shell.snoozedUntil);
        }
      }
      return batchMessage("Pinned", targets, pinOne, async (succeeded) => {
        for (const key of succeeded) {
          await unpinOne(key);
          const ref = refOf(key);
          const snoozedUntil = snoozeByKey.get(key);
          if (ref !== null && snoozedUntil !== undefined) {
            await undoOrThrow(ref, [{ action: "snooze", snoozedUntil }]);
          }
        }
      });
    },
    unpin: (keys) => {
      const engine = getLiveMissionEngine();
      const targets = resolveFamilyActionKeys(
        singleKeyList(keys),
        "unpin",
        engine.getThreads(),
        engine.getFamilies(),
      );
      if (targets.length === 0) return Promise.resolve(missionActionSuccess());
      const plans = new Map<string, ThreadUndoPlan>();
      for (const key of targets) {
        const ref = refOf(key);
        const shell = ref === null ? null : readThreadShell(ref);
        plans.set(key, planThreadUndo("unpin", shell));
      }
      return batchMessage("Unpinned", targets, unpinOne, async (succeeded) => {
        for (const key of succeeded) {
          const ref = refOf(key);
          const plan = plans.get(key);
          if (ref !== null && plan !== undefined) {
            await undoOrThrow(ref, plan);
          } else {
            await pinOne(key);
          }
        }
      });
    },
    markRead: async (key) => {
      const ref = refOf(key);
      if (ref === null) return missionActionFailure("Thread not found");
      visit(ref, new Date().toISOString());
      return missionActionSuccess();
    },
    markUnread: async (keys) => {
      const engine = getLiveMissionEngine();
      const list = resolveFamilyActionKeys(
        singleKeyList(keys),
        "markUnread",
        engine.getThreads(),
        engine.getFamilies(),
      );
      for (const key of list) {
        const ref = refOf(key);
        if (ref === null) return missionActionFailure("Thread not found");
        threadActions.markThreadUnread(ref);
      }
      return missionActionSuccess();
    },
    stop: async (keys) => {
      const engine = getLiveMissionEngine();
      const targets = resolveFamilyActionKeys(
        singleKeyList(keys),
        "stop",
        engine.getThreads(),
        engine.getFamilies(),
      );
      if (targets.length === 0) return missionActionFailure("No running threads to stop.");
      const result = await batch(targets, stopOne);
      if (result.failures.length > 0) {
        return missionActionFailure(result.failures[0] ?? "Could not stop the thread.");
      }
      return missionActionSuccess(
        `Stopped ${result.succeeded.length} ${result.succeeded.length === 1 ? "thread" : "threads"}`,
      );
    },
    open: async (key) => {
      const ref = refOf(key);
      if (ref === null) return missionActionFailure("Thread not found");
      useMissionStore.getState().setActiveThreadKey(key);
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(ref),
      });
      return missionActionSuccess();
    },
    openRace: async (raceId) => {
      useMissionStore.getState().openRace({ raceId, mode: "compare" });
      void navigate({ to: "/mission/race" });
      return missionActionSuccess();
    },
    pickRace: async (key) => {
      const engine = getLiveMissionEngine();
      const working = (engine.getFamilyForThread(key)?.members ?? []).filter(
        (member) => member !== key && engine.getThread(member)?.state === "running",
      ).length;
      if (working > 0) {
        const confirmed = await requestConfirmDialog(
          `${working === 1 ? "Another run is" : `${working} other runs are`} still working. Pick this one and settle the rest?`,
        );
        if (confirmed !== true) return missionActionFailure("No run was picked.");
      }
      const result = await livePickRaceWithPorts(
        {
          recordedWinner: (raceId) => resolveRecordedWinner(readRaceWinners(), raceId),
          recordWinner: (raceId, winner) => {
            saveRaceWinner(raceId, winner);
            engine.refresh();
          },
          hasMessagedWinner: (raceId, candidateKey) =>
            messagedRaceWinners.get(canonicalRaceId(raceId)) === candidateKey,
          markWinnerMessaged: (raceId, candidateKey) => {
            messagedRaceWinners.set(canonicalRaceId(raceId), candidateKey);
          },
          getFamilyForThread: (candidateKey) => engine.getFamilyForThread(candidateKey),
          getThread: (candidateKey) => engine.getThread(candidateKey),
          message: (candidateKey, text) => startTurnMessage(candidateKey, text),
          settle: settleOne,
          unsettle: unsettleOne,
          captureUndo: (candidateKey) => {
            const ref = refOf(candidateKey);
            if (ref === null) return null;
            const plan = planThreadUndo("settle", readThreadShell(ref));
            return async () => {
              await undoOrThrow(ref, plan);
            };
          },
        },
        key,
      );
      return announce(result);
    },
    launchRace: (input) => launchRace(input),
    judgeRace: followUp,
    combineRace: followUp,
    mergePullRequest: async (key, expected) => {
      const ref = refOf(key);
      if (ref === null) return missionActionFailure("Thread not found");
      if (!readEnvironmentScope(ref.environmentId, AuthSourceControlWriteScope)) {
        return missionActionFailure("This connection cannot merge pull requests.");
      }
      const thread = getLiveMissionEngine().getThread(key);
      const pr = thread?.pullRequest ?? null;
      if (
        pr === null ||
        pr.repository === null ||
        pr.projectId === null ||
        pr.state !== "open" ||
        pr.isDraft
      ) {
        return missionActionUnsupported(
          "This thread has no open pull request the server can merge.",
        );
      }
      if (
        expected !== undefined &&
        ((expected.number !== undefined && expected.number !== pr.number) ||
          (expected.repository !== undefined && expected.repository !== pr.repository) ||
          (expected.headSha !== undefined && expected.headSha !== pr.headSha))
      ) {
        return missionActionFailure("That pull request changed. Refresh and try again.");
      }
      if (pr.headSha === null) {
        return missionActionUnsupported(
          "Merge this one from the thread's details panel. Its latest commit is not known here.",
        );
      }
      const confirmed = await requestConfirmDialog(
        `Merge PR ${pr.number} in ${pr.repository}? This merges "${thread?.title ?? "this thread"}" with the repository's default method.`,
      );
      if (confirmed !== true) return missionActionFailure("Nothing was merged.");
      const result = await mergePullRequestCommand({
        environmentId: ref.environmentId,
        input: {
          projectId: ProjectId.make(pr.projectId),
          ...(pr.host !== null ? { host: pr.host } : {}),
          repository: pr.repository,
          number: pr.number,
          expectedHeadSha: pr.headSha,
          action: "merge",
          replyWithSummary: true,
        },
      });
      return fromAsyncResult(result, `Merged PR ${pr.number}`);
    },
    timelineDiff: async (key, eventId) => {
      const ref = refOf(key);
      if (!ref) return missionActionFailure("Thread not found");
      const projection = projectionOf(ref);
      if (!projection) return missionActionFailure("Thread history is unavailable.");
      const at = deriveEventsForProjection(projection).find((point) => point.id === eventId)?.at;
      if (at == null) return missionActionFailure("This point is no longer available.");
      const points = projection.checkpoints.filter(
        (point) => point.status === "ready" && !point.conversationOnly,
      );
      const fromTurnCount =
        points.findLast((point) => (toMs(point.capturedAt) ?? Infinity) <= at)?.appRunOrdinal ?? 0;
      const toTurnCount = points.findLast((point) => point.appRunOrdinal !== null)?.appRunOrdinal;
      if (!toTurnCount || toTurnCount <= fromTurnCount)
        return missionActionFailure("No later file checkpoint available.");
      const input = { threadId: ref.threadId, toTurnCount, ignoreWhitespace: false };
      const atom =
        fromTurnCount === 0
          ? orchestrationEnvironment.fullThreadDiff({ environmentId: ref.environmentId, input })
          : orchestrationEnvironment.turnDiff({
              environmentId: ref.environmentId,
              input: { ...input, fromTurnCount },
            });
      const result = await awaitTurnDiffResult(atom, 8_000);
      if (result === null) return missionActionFailure("The server did not return a diff.");
      if (AsyncResult.isFailure(result)) {
        const error = squashAtomCommandFailure(result);
        return missionActionFailure(thrownErrorMessage(error) ?? "Could not load the diff.");
      }
      if (!AsyncResult.isSuccess(result)) {
        return missionActionFailure("The server did not return a diff.");
      }
      const repoDiff = result.value.repositories
        ?.map((repo) => repo.diff)
        .filter(Boolean)
        .join("\n");
      return missionActionSuccess(
        result.value.diff || repoDiff || "No changes between checkpoints.",
      );
    },
    restoreCheckpoint: (input: MissionRestoreCheckpointInput) =>
      liveRestoreCheckpointWithPorts(
        {
          revertCheckpoint: () =>
            Promise.resolve(missionActionUnsupported(FILES_ONLY_RESTORE_REASON)),
        },
        input,
      ),
    branchFrom: async (input: MissionBranchFromInput) => {
      const ref = refOf(input.key);
      if (ref === null) return missionActionFailure("Thread not found");
      const thread = getLiveMissionEngine().getThread(input.key);
      if (thread === null) return missionActionFailure("Thread not found");
      const targetThreadId = newThreadId();
      const result = await forkFromRun({
        environmentId: ref.environmentId,
        input: {
          sourceThreadId: ref.threadId,
          targetThreadId,
          runId: input.runId as never,
          title: `${thread.title} fork`,
        },
      });
      const failure = fromCommandResult(result as never);
      if (!failure.ok) return failure;
      const targetRef = scopeThreadRef(ref.environmentId, targetThreadId);
      const ready = await waitForThreadShell(targetRef, 5_000);
      if (!ready) {
        return missionActionFailure(
          "The fork was created, but its thread data did not reach this client.",
        );
      }
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(targetRef),
      });
      return missionActionSuccess();
    },
    addHarness: async () =>
      missionActionUnsupported("Harnesses are managed in Settings on this connection."),
    setHarnessEnabled: async () =>
      missionActionUnsupported("Harnesses are managed in Settings on this connection."),
    removeHarness: async () =>
      missionActionUnsupported("Harnesses are managed in Settings on this connection."),
  };
  return actions;
}

interface LiveActionsHolder {
  actions: MissionActions | null;
}

const liveActionsHolder: LiveActionsHolder = { actions: null };

function stableLiveActions(): MissionActions {
  // A repeat of an action that is still running gets the first call's result.
  const inFlight = new Map<string, Promise<MissionActionResult>>();
  const call =
    <K extends keyof MissionActions>(method: K) =>
    (...args: Parameters<MissionActions[K]>): ReturnType<MissionActions[K]> => {
      const actions = liveActionsHolder.actions;
      if (actions === null) {
        return Promise.resolve(
          announce(missionActionFailure("Mission actions are not ready yet.")),
        ) as ReturnType<MissionActions[K]>;
      }
      const invoke = actions[method] as unknown as (
        ...innerArgs: Parameters<MissionActions[K]>
      ) => Promise<MissionActionResult>;
      const id = JSON.stringify([method, args]);
      const repeated = inFlight.get(id);
      if (repeated !== undefined) return repeated as ReturnType<MissionActions[K]>;
      const running = invoke(...args)
        .then(announce)
        .finally(() => inFlight.delete(id));
      inFlight.set(id, running);
      return running as ReturnType<MissionActions[K]>;
    };
  return {
    answer: call("answer"),
    allow: call("allow"),
    deny: call("deny"),
    approvePlan: call("approvePlan"),
    message: call("message"),
    messageMany: call("messageMany"),
    retry: call("retry"),
    settle: call("settle"),
    reopen: call("reopen"),
    snooze: call("snooze"),
    wake: call("wake"),
    pin: call("pin"),
    unpin: call("unpin"),
    markRead: call("markRead"),
    markUnread: call("markUnread"),
    stop: call("stop"),
    open: call("open"),
    openRace: call("openRace"),
    pickRace: call("pickRace"),
    launchRace: call("launchRace"),
    judgeRace: call("judgeRace"),
    combineRace: call("combineRace"),
    mergePullRequest: call("mergePullRequest"),
    timelineDiff: call("timelineDiff"),
    restoreCheckpoint: call("restoreCheckpoint"),
    branchFrom: call("branchFrom"),
    addHarness: call("addHarness"),
    setHarnessEnabled: call("setHarnessEnabled"),
    removeHarness: call("removeHarness"),
  };
}

export function LiveMissionProvider({ children }: { readonly children: ReactNode }) {
  const engine = useState(() => getLiveMissionEngine())[0];
  const source = useState(() => makeLiveSource(engine))[0];
  const stableActions = useState(stableLiveActions)[0];
  const actions = useLiveMissionActions();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the panel duration from Settings to the stylesheets
  useLayoutEffect(() => syncMotionScale(), []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the stable action facade pointed at the latest live closures
  useLayoutEffect(() => {
    liveActionsHolder.actions = actions;
    return () => {
      liveActionsHolder.actions = null;
    };
  });
  const value = useState<MissionSourceValue>(() => ({
    ...source,
    actions: stableActions,
  }))[0];
  return (
    <MissionSourceProvider value={value}>
      {children}
      <MissionToastHost />
    </MissionSourceProvider>
  );
}
