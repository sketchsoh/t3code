import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { isSlashCommand } from "@t3tools/shared/composerTrigger";
import { isAttachmentOnlyBootstrapPrompt } from "@t3tools/shared/composerContextReferences";

import type { DraftId } from "../../composerDraftStore";
import { providerInstanceEntriesFor } from "../../providerInstances";
import type { EnvironmentPresentation } from "../../state/environments";
import { isThreadWorking, resolveThreadAttention } from "../sidebar/sidebarFork";
import {
  cabinBrief,
  cabinBriefGodOfText,
  cabinBriefLineOfText,
  godChatBrief,
  isGodChatBriefText,
  isPreferredHomeServerLabel,
  normalizeMachineLabel,
  DERN_CODE_REPO_KEY,
  GODS,
  buildGodThreadIndex,
  godOfChat,
  godOfThread,
  hiddenAsGodChat,
  isGodChatThread,
  resolveGodOfThread,
  withBrief,
  withoutBrief,
  type CabinAgentChoice,
  type GodId,
} from "./cabins";
import { readCabinAgentsConfig } from "./cabinAgents";

export { isPreferredHomeServerLabel, normalizeMachineLabel };

export interface HomeTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}

export function resolveHomeTarget(input: {
  readonly environments: readonly Pick<EnvironmentPresentation, "environmentId" | "label">[];
  readonly connectedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly projects: readonly Pick<
    EnvironmentProject,
    "environmentId" | "id" | "repositoryIdentity"
  >[];
}): HomeTarget | null {
  const server = input.environments.find(
    (env) =>
      input.connectedEnvironmentIds.has(env.environmentId) && isPreferredHomeServerLabel(env.label),
  );
  if (!server) return null;
  const project = input.projects.find(
    (candidate) =>
      candidate.environmentId === server.environmentId &&
      candidate.repositoryIdentity?.canonicalKey === DERN_CODE_REPO_KEY,
  );
  if (!project) return null;
  return { environmentId: server.environmentId, projectId: project.id };
}

const compareNewestFirst = (
  left: Pick<EnvironmentThreadShell, "id" | "createdAt" | "updatedAt">,
  right: Pick<EnvironmentThreadShell, "id" | "createdAt" | "updatedAt">,
) => {
  const updatedDiff = Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
  if (Number.isFinite(updatedDiff) && updatedDiff !== 0) return updatedDiff;
  const createdDiff = Date.parse(right.createdAt) - Date.parse(left.createdAt);
  if (Number.isFinite(createdDiff) && createdDiff !== 0) return createdDiff;
  return right.id.localeCompare(left.id);
};

export function findGodChatThread(
  god: GodId,
  threads: readonly Pick<
    EnvironmentThreadShell,
    "id" | "environmentId" | "projectId" | "group" | "archivedAt" | "createdAt" | "updatedAt"
  >[],
  connectedEnvironmentIds: ReadonlySet<EnvironmentId>,
  home: HomeTarget | null,
): Pick<
  EnvironmentThreadShell,
  "id" | "environmentId" | "projectId" | "group" | "archivedAt" | "createdAt" | "updatedAt"
> | null {
  if (!home || !connectedEnvironmentIds.has(home.environmentId)) return null;
  const matches = threads.filter(
    (thread) => thread.archivedAt === null && isGodChatThread(thread, home) === god,
  );
  if (matches.length === 0) return null;
  return matches.toSorted(compareNewestFirst)[0] ?? null;
}

interface GodDraftSession {
  readonly draftId: DraftId;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly group?: { readonly id: string } | null | undefined;
}

/**
 * The god's unsent chat to open instead of the god route, which would unmount the open chat and
 * start a blank draft over one that has text. The draft on screen wins, even while it is being
 * sent or its server is offline.
 */
export function findGodChatDraft(
  god: GodId,
  drafts: { readonly open: GodDraftSession | null; readonly stored: GodDraftSession | null },
  home: HomeTarget | null,
): DraftId | null {
  const { open, stored } = drafts;
  if (open && godOfChat(open.group?.id) === god && hiddenAsGodChat(open, home)) return open.draftId;
  return stored && isGodChatThread(stored, home) === god ? stored.draftId : null;
}

/**
 * Whether the sidebar leaves an unsent draft out because clicking its god reopens it. Once the god
 * has a chat, a click opens that chat instead, so the draft stays listed and its text reachable.
 */
export function hiddenAsGodDraft(
  draft: Parameters<typeof hiddenAsGodChat>[0],
  threads: readonly Pick<
    EnvironmentThreadShell,
    "id" | "environmentId" | "projectId" | "group" | "archivedAt"
  >[],
  home: HomeTarget | null,
): boolean {
  if (!hiddenAsGodChat(draft, home)) return false;
  const god = godOfChat(draft.group?.id);
  return !threads.some(
    (thread) => thread.archivedAt === null && isGodChatThread(thread, home) === god,
  );
}

export interface CabinThreadItem {
  readonly id: EnvironmentThreadShell["id"];
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly group: EnvironmentThreadShell["group"];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly needsYou: boolean;
  readonly working: boolean;
}

export interface CabinThreadSummary {
  readonly threads: readonly CabinThreadItem[];
  readonly needsYou: readonly CabinThreadItem[];
  readonly working: readonly CabinThreadItem[];
  readonly needsYouCount: number;
}

export function getCabinThreads(
  god: GodId,
  threads: readonly Pick<
    EnvironmentThreadShell,
    | "id"
    | "environmentId"
    | "projectId"
    | "title"
    | "group"
    | "captain"
    | "lineage"
    | "delegatedFrom"
    | "archivedAt"
    | "settledOverride"
    | "createdAt"
    | "updatedAt"
    | "hasPendingApprovals"
    | "hasPendingUserInput"
    | "pendingSubagentRequest"
    | "hasActionableProposedPlan"
    | "remoteWorking"
    | "runtime"
    | "latestRun"
  >[],
  home: HomeTarget | null = null,
): CabinThreadSummary {
  const godIndex = buildGodThreadIndex(threads);
  const own: CabinThreadItem[] = threads
    .filter(
      (thread) =>
        thread.archivedAt === null &&
        thread.settledOverride !== "settled" &&
        !hiddenAsGodChat(thread, home) &&
        resolveGodOfThread(thread, godIndex) === god,
    )
    .toSorted(compareNewestFirst)
    .map((thread) => {
      const needsYou = resolveThreadAttention(thread as EnvironmentThreadShell) !== null;
      return {
        id: thread.id,
        environmentId: thread.environmentId,
        projectId: thread.projectId,
        title: thread.title,
        group: thread.group,
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt,
        needsYou,
        working: !needsYou && isThreadWorking(thread as EnvironmentThreadShell),
      };
    });
  const needsYou = own.filter((thread) => thread.needsYou);
  const working = own.filter((thread) => thread.working);
  return {
    threads: own,
    needsYou,
    working,
    needsYouCount: needsYou.length,
  };
}

function shortThreadTitle(thread: Pick<CabinThreadItem, "title" | "group">): string {
  if (thread.group?.id.startsWith("race-")) {
    const groupName = thread.group.name.replace(/\s+/g, " ").trim();
    const label = groupName.length > 0 ? groupName : "that race";
    return label.length <= 40 ? label : `${label.slice(0, 37).trimEnd()}…`;
  }
  const cleaned = thread.title.replace(/\s+/g, " ").trim();
  if (cleaned.length <= 40) return cleaned;
  return `${cleaned.slice(0, 37).trimEnd()}…`;
}

export function formatCabinNeedsYou(count: number): string {
  return count === 1 ? "1 needs you" : `${count} need you`;
}

export function buildGodSuggestions(god: GodId, summary: CabinThreadSummary): readonly string[] {
  const suggestions: string[] = [];
  if (god === "hermes") {
    suggestions.push("What's unclaimed?");
    const top = summary.needsYou[0] ?? summary.threads[0];
    if (top) {
      suggestions.push(`Which cabin should “${shortThreadTitle(top)}” go to?`);
    }
    if (summary.threads[1]) {
      suggestions.push(`Catch me up on “${shortThreadTitle(summary.threads[1])}”`);
    }
    return suggestions;
  }

  suggestions.push("What needs me?");
  const attention = summary.needsYou[0];
  const active =
    summary.working[0] ?? summary.threads.find((thread) => thread.id !== attention?.id);
  if (attention) {
    suggestions.push(`What is “${shortThreadTitle(attention)}” waiting on?`);
  }
  if (active) {
    suggestions.push(`Status on “${shortThreadTitle(active)}”`);
  }
  return suggestions;
}

export type HomeMachineResolution =
  | {
      readonly ok: true;
      readonly environment: EnvironmentPresentation;
      readonly project: EnvironmentProject;
      readonly model: ModelSelection;
    }
  | {
      readonly ok: false;
      readonly reason:
        | "loading"
        | "server-offline"
        | "no-project"
        | "groups-disabled"
        | "provider-unavailable";
      readonly environment: EnvironmentPresentation | null;
      readonly project: EnvironmentProject | null;
      readonly model: ModelSelection;
    };

export function resolveHomeMachine(input: {
  readonly god: GodId;
  readonly environments: readonly EnvironmentPresentation[];
  readonly connectedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly projects: readonly EnvironmentProject[];
  readonly providersByEnvironment: ReadonlyMap<EnvironmentId, readonly ServerProvider[]>;
  readonly serverSettingsByEnvironment: ReadonlyMap<
    EnvironmentId,
    Pick<
      ServerSettings,
      "providerInstances" | "projectSettingsOverrides" | "threadGroupsEnabled" | "captainsEnabled"
    >
  >;
}): HomeMachineResolution {
  const model = GODS[input.god].chat;
  const server = input.environments.find(
    (env) =>
      input.connectedEnvironmentIds.has(env.environmentId) && isPreferredHomeServerLabel(env.label),
  );
  if (!server) {
    return {
      ok: false,
      reason: "server-offline",
      environment: null,
      project: null,
      model,
    };
  }

  const project = input.projects.find(
    (candidate) =>
      candidate.environmentId === server.environmentId &&
      candidate.repositoryIdentity?.canonicalKey === DERN_CODE_REPO_KEY,
  );
  if (!project) {
    return {
      ok: false,
      reason: "no-project",
      environment: server,
      project: null,
      model,
    };
  }

  const serverSettings = input.serverSettingsByEnvironment.get(server.environmentId);
  const threadGroupsEnabled =
    serverSettings?.threadGroupsEnabled ?? server.serverConfig?.settings.threadGroupsEnabled;

  if (threadGroupsEnabled === undefined) {
    return {
      ok: false,
      reason: "loading",
      environment: server,
      project,
      model,
    };
  }

  if (threadGroupsEnabled !== true) {
    return {
      ok: false,
      reason: "groups-disabled",
      environment: server,
      project,
      model,
    };
  }

  const providers = input.providersByEnvironment.get(server.environmentId);
  if (!providers || providers.length === 0) {
    return {
      ok: false,
      reason: "loading",
      environment: server,
      project,
      model,
    };
  }

  const entries = providerInstanceEntriesFor(
    providers,
    {
      providerInstances: serverSettings?.providerInstances ?? {},
      projectSettingsOverrides: serverSettings?.projectSettingsOverrides ?? {},
    },
    project.id,
  );
  const providerEntry = entries.find((entry) => entry.instanceId === model.instanceId);
  if (
    !providerEntry ||
    !providerEntry.enabled ||
    !providerEntry.isAvailable ||
    providerEntry.status !== "ready"
  ) {
    return {
      ok: false,
      reason: "provider-unavailable",
      environment: server,
      project,
      model,
    };
  }

  return {
    ok: true,
    environment: server,
    project,
    model,
  };
}

export const PENDING_GOD_CHAT_TTL_MS = 30_000;

export interface GodChatCreateGuard {
  run: (
    god: GodId,
    create: () => Promise<ScopedThreadRef | null>,
  ) => Promise<ScopedThreadRef | null>;
  getPending: (
    god: GodId,
    threads: readonly Pick<EnvironmentThreadShell, "environmentId" | "projectId" | "id">[],
    connectedEnvironmentIds: ReadonlySet<EnvironmentId>,
    home?: HomeTarget | null,
    nowMs?: number,
  ) => ScopedThreadRef | null;
  reconcilePending: (
    threads: readonly Pick<EnvironmentThreadShell, "environmentId" | "projectId" | "id">[],
    connectedEnvironmentIds: ReadonlySet<EnvironmentId>,
    home?: HomeTarget | null,
    nowMs?: number,
  ) => void;
  rememberCreated: (god: GodId, ref: ScopedThreadRef, nowMs?: number) => void;
  clearCreated: (god: GodId) => void;
}

export function createGodChatGuard(now: () => number = Date.now): GodChatCreateGuard {
  const inFlight = new Map<GodId, Promise<ScopedThreadRef | null>>();
  const pendingCreated = new Map<GodId, { readonly ref: ScopedThreadRef; readonly at: number }>();

  const dropIfResolved = (
    god: GodId,
    threads: readonly Pick<EnvironmentThreadShell, "environmentId" | "projectId" | "id">[],
    connectedEnvironmentIds: ReadonlySet<EnvironmentId>,
    home: HomeTarget | null | undefined,
    nowMs: number,
  ): ScopedThreadRef | null => {
    const entry = pendingCreated.get(god);
    if (!entry) return null;
    if (nowMs - entry.at >= PENDING_GOD_CHAT_TTL_MS) {
      pendingCreated.delete(god);
      return null;
    }
    if (!connectedEnvironmentIds.has(entry.ref.environmentId)) {
      pendingCreated.delete(god);
      return null;
    }
    if (home !== undefined && (home === null || entry.ref.environmentId !== home.environmentId)) {
      pendingCreated.delete(god);
      return null;
    }
    if (
      threads.some(
        (thread) =>
          thread.environmentId === entry.ref.environmentId &&
          thread.id === entry.ref.threadId &&
          (home === undefined || home === null || thread.projectId === home.projectId),
      )
    ) {
      pendingCreated.delete(god);
      return null;
    }
    return entry.ref;
  };

  return {
    run(god, create) {
      const existing = pendingCreated.get(god);
      if (existing && now() - existing.at < PENDING_GOD_CHAT_TTL_MS) {
        return Promise.resolve(existing.ref);
      }
      if (existing) pendingCreated.delete(god);
      const pending = inFlight.get(god);
      if (pending) return pending;
      const promise = create()
        .then((ref) => {
          if (ref) pendingCreated.set(god, { ref, at: now() });
          return ref;
        })
        .finally(() => {
          if (inFlight.get(god) === promise) inFlight.delete(god);
        });
      inFlight.set(god, promise);
      return promise;
    },
    getPending(god, threads, connectedEnvironmentIds, home, nowMs = now()) {
      return dropIfResolved(god, threads, connectedEnvironmentIds, home, nowMs);
    },
    reconcilePending(threads, connectedEnvironmentIds, home, nowMs = now()) {
      for (const god of pendingCreated.keys()) {
        dropIfResolved(god, threads, connectedEnvironmentIds, home, nowMs);
      }
    },
    rememberCreated: (god, ref, nowMs = now()) => {
      pendingCreated.set(god, { ref, at: nowMs });
    },
    clearCreated: (god) => {
      pendingCreated.delete(god);
    },
  };
}

export const godChatCreateGuard = createGodChatGuard();

/** The brief this message must carry, for a cabin thread or a god's own chat, or null. */
export function needsCabinBrief(
  thread: { readonly group?: { readonly id: string } | null | undefined },
  userMessageTexts: readonly string[] | null,
  outgoingText: string,
  hasAttachments = false,
  cabinAgents?: Partial<Record<GodId, CabinAgentChoice>>,
): string | null {
  const groupId = thread.group?.id;
  if (!groupId) return null;
  const chatGod = godOfChat(groupId);
  const god = chatGod ?? godOfThread(groupId);
  if (chatGod === null && god === "hermes") return null;

  const trimmed = outgoingText.trim();
  if (!trimmed || isAttachmentOnlyBootstrapPrompt(trimmed)) return null;
  if (isSlashCommand({ text: outgoingText, attachments: hasAttachments ? [true] : [] })) {
    return null;
  }

  const choice = (cabinAgents ?? readCabinAgentsConfig())[god];
  const sent = userMessageTexts ?? [];
  if (chatGod !== null) {
    // A thread the god launched keeps this group until it is moved, but already has its cabin brief.
    if (sent.some((text) => cabinBriefGodOfText(text) !== null)) return null;
    // Compare against the most recent god chat brief so A -> B -> A updates existing chats too.
    const brief = godChatBrief(god, choice);
    const prefix = withBrief(brief, "");
    for (const text of sent.toReversed()) {
      if (isGodChatBriefText(text)) {
        return text.startsWith(prefix) ? null : brief;
      }
    }
    return brief;
  }
  const desired = cabinBrief(god, choice?.subagent);
  for (const text of sent.toReversed()) {
    const briefGod = cabinBriefGodOfText(text);
    if (briefGod !== null) {
      if (briefGod !== god) return desired;
      return cabinBriefLineOfText(text) === desired ? null : desired;
    }
  }
  return desired;
}

/**
 * Prefixes `outgoingText` with the current cabin's brief when the most recent brief in
 * `userMessageTexts` is missing, belongs to a different cabin, or reflects older agent settings.
 * Pass `null` when history is not loaded yet so the brief is still sent.
 */
export function briefForCabinMessage(
  thread: { readonly group?: { readonly id: string } | null | undefined },
  userMessageTexts: readonly string[] | null,
  outgoingText: string,
  cabinAgents?: Partial<Record<GodId, CabinAgentChoice>>,
): string {
  const brief = needsCabinBrief(thread, userMessageTexts, outgoingText, false, cabinAgents);
  return brief === null ? outgoingText : withBrief(brief, outgoingText);
}

export function resolveCabinBriefForSend(input: {
  readonly threadGroupId: string | null | undefined;
  readonly messageText: string;
  readonly hasAttachments: boolean;
  readonly existingUserMessageTexts: readonly string[] | null;
  readonly cabinAgents?: Partial<Record<GodId, CabinAgentChoice>>;
}): string | null {
  return needsCabinBrief(
    { group: input.threadGroupId ? { id: input.threadGroupId } : null },
    input.existingUserMessageTexts,
    input.messageText,
    input.hasAttachments,
    input.cabinAgents,
  );
}

export function applyCabinBriefForSend(input: {
  readonly threadGroupId: string | null | undefined;
  readonly messageText: string;
  readonly hasAttachments: boolean;
  readonly existingUserMessageTexts: readonly string[] | null;
  readonly cabinAgents?: Partial<Record<GodId, CabinAgentChoice>>;
}): string {
  const brief = resolveCabinBriefForSend(input);
  return brief === null ? input.messageText : withBrief(brief, input.messageText);
}

/** Returns the exact leading brief block (including trailing blank line) so edits can preserve it. */
export function extractBriefPrefix(text: string): string | null {
  const stripped = withoutBrief(text);
  if (stripped === text) return null;
  return text.slice(0, text.length - stripped.length);
}
