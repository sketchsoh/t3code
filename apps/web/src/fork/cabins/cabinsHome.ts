import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type {
  EnvironmentId,
  ModelSelection,
  ScopedThreadRef,
  ServerProvider,
  ServerSettings,
} from "@t3tools/contracts";
import { isSlashCommand } from "@t3tools/shared/composerTrigger";
import { isAttachmentOnlyBootstrapPrompt } from "@t3tools/shared/composerContextReferences";

import { providerInstanceEntriesFor } from "../../providerInstances";
import type { EnvironmentPresentation } from "../../state/environments";
import { isThreadWorking, resolveThreadAttention } from "../sidebar/sidebarFork";
import {
  cabinBrief,
  DERN_CODE_REPO_KEY,
  GODS,
  godOfChat,
  godOfThread,
  withBrief,
  withoutBrief,
  type GodId,
} from "./cabins";

const PREFERRED_SERVER_LABEL = "dern's server";

export function normalizeMachineLabel(label: string): string {
  return label
    .replace(/[\u2018\u2019]/g, "'")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function isPreferredHomeServerLabel(label: string): boolean {
  return normalizeMachineLabel(label) === PREFERRED_SERVER_LABEL;
}

const compareNewestFirst = (left: EnvironmentThreadShell, right: EnvironmentThreadShell) => {
  const updatedDiff = Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
  if (Number.isFinite(updatedDiff) && updatedDiff !== 0) return updatedDiff;
  const createdDiff = Date.parse(right.createdAt) - Date.parse(left.createdAt);
  if (Number.isFinite(createdDiff) && createdDiff !== 0) return createdDiff;
  return right.id.localeCompare(left.id);
};

export function findGodChatThread(
  god: GodId,
  threads: readonly EnvironmentThreadShell[],
  connectedEnvironmentIds: ReadonlySet<EnvironmentId>,
): EnvironmentThreadShell | null {
  const matches = threads.filter(
    (thread) =>
      godOfChat(thread.group?.id) === god &&
      thread.archivedAt === null &&
      connectedEnvironmentIds.has(thread.environmentId),
  );
  if (matches.length === 0) return null;
  return matches.toSorted(compareNewestFirst)[0] ?? null;
}

export interface CabinThreadSummary {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly needsYou: readonly EnvironmentThreadShell[];
  readonly working: readonly EnvironmentThreadShell[];
  readonly needsYouCount: number;
}

export function getCabinThreads(
  god: GodId,
  threads: readonly EnvironmentThreadShell[],
): CabinThreadSummary {
  const own = threads
    .filter(
      (thread) =>
        thread.archivedAt === null &&
        thread.settledOverride !== "settled" &&
        godOfChat(thread.group?.id) === null &&
        godOfThread(thread.group?.id) === god,
    )
    .toSorted(compareNewestFirst);
  const needsYou = own.filter((thread) => resolveThreadAttention(thread) !== null);
  const working = own.filter(
    (thread) => resolveThreadAttention(thread) === null && isThreadWorking(thread),
  );
  return {
    threads: own,
    needsYou,
    working,
    needsYouCount: needsYou.length,
  };
}

function shortThreadTitle(title: string): string {
  const cleaned = title.replace(/\s+/g, " ").trim();
  if (cleaned.length <= 40) return cleaned;
  return `${cleaned.slice(0, 37).trimEnd()}…`;
}

export function buildGodSuggestions(god: GodId, summary: CabinThreadSummary): readonly string[] {
  const suggestions: string[] = [];
  if (god === "hermes") {
    suggestions.push("What's unclaimed?");
    const top = summary.needsYou[0] ?? summary.threads[0];
    if (top) {
      suggestions.push(`Which cabin should ${shortThreadTitle(top.title)} go to?`);
    }
    if (summary.threads[1]) {
      suggestions.push(`Catch me up on ${shortThreadTitle(summary.threads[1].title)}`);
    }
    return suggestions;
  }

  suggestions.push("What needs me?");
  const attention = summary.needsYou[0];
  const active =
    summary.working[0] ?? summary.threads.find((thread) => thread.id !== attention?.id);
  if (attention) {
    suggestions.push(`What is ${shortThreadTitle(attention.title)} waiting on?`);
  }
  if (active) {
    suggestions.push(`Status on ${shortThreadTitle(active.title)}`);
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
      readonly reason: "loading" | "no-project" | "groups-disabled" | "provider-unavailable";
      readonly environment: EnvironmentPresentation | null;
      readonly project: EnvironmentProject | null;
      readonly model: ModelSelection;
    };

export function resolveHomeMachine(input: {
  readonly god: GodId;
  readonly environments: readonly EnvironmentPresentation[];
  readonly connectedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly projects: readonly EnvironmentProject[];
  readonly providersByEnvironment: ReadonlyMap<EnvironmentId, readonly ServerProvider[]>;
  readonly serverSettingsByEnvironment: ReadonlyMap<
    EnvironmentId,
    Pick<ServerSettings, "providerInstances" | "projectSettingsOverrides" | "threadGroupsEnabled">
  >;
}): HomeMachineResolution {
  const model = GODS[input.god].chat;
  const connectedEnvironments = input.environments.filter((env) =>
    input.connectedEnvironmentIds.has(env.environmentId),
  );
  const candidates = connectedEnvironments.flatMap((environment) => {
    const project = input.projects.find(
      (candidate) =>
        candidate.environmentId === environment.environmentId &&
        candidate.repositoryIdentity?.canonicalKey === DERN_CODE_REPO_KEY,
    );
    return project ? [{ environment, project }] : [];
  });

  if (candidates.length === 0) {
    return {
      ok: false,
      reason: "no-project",
      environment: null,
      project: null,
      model,
    };
  }

  const preferred =
    candidates.find((candidate) => isPreferredHomeServerLabel(candidate.environment.label)) ??
    candidates.find(
      (candidate) => candidate.environment.environmentId === input.primaryEnvironmentId,
    ) ??
    candidates[0]!;

  const serverSettings = input.serverSettingsByEnvironment.get(preferred.environment.environmentId);
  const threadGroupsEnabled =
    serverSettings?.threadGroupsEnabled ??
    preferred.environment.serverConfig?.settings.threadGroupsEnabled;

  if (threadGroupsEnabled === undefined) {
    return {
      ok: false,
      reason: "loading",
      environment: preferred.environment,
      project: preferred.project,
      model,
    };
  }

  if (threadGroupsEnabled !== true) {
    return {
      ok: false,
      reason: "groups-disabled",
      environment: preferred.environment,
      project: preferred.project,
      model,
    };
  }

  const providers = input.providersByEnvironment.get(preferred.environment.environmentId);
  if (!providers || providers.length === 0) {
    return {
      ok: false,
      reason: "loading",
      environment: preferred.environment,
      project: preferred.project,
      model,
    };
  }

  const entries = providerInstanceEntriesFor(
    providers,
    {
      providerInstances: serverSettings?.providerInstances ?? {},
      projectSettingsOverrides: serverSettings?.projectSettingsOverrides ?? {},
    },
    preferred.project.id,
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
      environment: preferred.environment,
      project: preferred.project,
      model,
    };
  }

  return {
    ok: true,
    environment: preferred.environment,
    project: preferred.project,
    model,
  };
}

export interface GodChatCreateGuard {
  run: (
    god: GodId,
    create: () => Promise<ScopedThreadRef | null>,
  ) => Promise<ScopedThreadRef | null>;
  getCreated: (god: GodId) => ScopedThreadRef | null;
  rememberCreated: (god: GodId, ref: ScopedThreadRef) => void;
  clearCreated: (god: GodId) => void;
}

export function createGodChatGuard(): GodChatCreateGuard {
  const inFlight = new Map<GodId, Promise<ScopedThreadRef | null>>();
  const created = new Map<GodId, ScopedThreadRef>();
  return {
    run(god, create) {
      const existing = created.get(god);
      if (existing) return Promise.resolve(existing);
      const pending = inFlight.get(god);
      if (pending) return pending;
      const promise = create()
        .then((ref) => {
          if (ref) created.set(god, ref);
          return ref;
        })
        .finally(() => {
          if (inFlight.get(god) === promise) inFlight.delete(god);
        });
      inFlight.set(god, promise);
      return promise;
    },
    getCreated: (god) => created.get(god) ?? null,
    rememberCreated: (god, ref) => {
      created.set(god, ref);
    },
    clearCreated: (god) => {
      created.delete(god);
    },
  };
}

export const godChatCreateGuard = createGodChatGuard();

export function resolveCabinBriefForSend(input: {
  readonly threadGroupId: string | null | undefined;
  readonly messageText: string;
  readonly hasAttachments: boolean;
  readonly existingUserMessageTexts: readonly string[];
}): string | null {
  const groupId = input.threadGroupId;
  if (!groupId || godOfChat(groupId) !== null) return null;
  const god = godOfThread(groupId);
  if (god === "hermes") return null;

  const trimmed = input.messageText.trim();
  if (!trimmed || isAttachmentOnlyBootstrapPrompt(trimmed)) return null;
  if (
    isSlashCommand({ text: input.messageText, attachments: input.hasAttachments ? [true] : [] })
  ) {
    return null;
  }

  const brief = cabinBrief(god);
  if (input.existingUserMessageTexts.some((text) => text.startsWith(brief))) {
    return null;
  }
  return brief;
}

export function applyCabinBriefForSend(input: {
  readonly threadGroupId: string | null | undefined;
  readonly messageText: string;
  readonly hasAttachments: boolean;
  readonly existingUserMessageTexts: readonly string[];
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
