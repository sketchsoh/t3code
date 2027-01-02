/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { useAtomValue } from "@effect/atom-react";

import type { ModelEsque } from "../../components/chat/providerIconUtils";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { environmentPresentations, environmentSummaries } from "../../state/presentation";
import { environmentServerConfigsAtom, serverEnvironment } from "../../state/server";
import {
  GOD_IDS,
  GODS,
  isPreferredHomeServerLabel,
  type CabinAgentChoice,
  type GodId,
} from "./cabins";

/**
 * Stored inside ServerSettings.sourceControlHosts under a namespaced key so choices persist on
 * Dern's Server and sync live to both Desktop and Mac without modifying T3 server code.
 */
export const CABIN_AGENTS_SETTINGS_KEY = "dern-cabin-agents";

export type CabinAgentsConfig = Partial<Record<GodId, CabinAgentChoice>>;

export interface CabinAgentAvailability {
  readonly available: boolean;
  readonly reason: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

type ModelOptionItem = NonNullable<ModelSelection["options"]>[number];

function parseOptionSelections(raw: unknown): readonly ModelOptionItem[] {
  if (!Array.isArray(raw)) return [];
  const result: ModelOptionItem[] = [];
  for (const item of raw) {
    if (
      isRecord(item) &&
      typeof item.id === "string" &&
      item.id.length > 0 &&
      (typeof item.value === "string" || typeof item.value === "boolean")
    ) {
      result.push({ id: item.id, value: item.value } as ModelOptionItem);
    }
  }
  return result;
}

function parseModelSelection(raw: unknown): ModelSelection | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.instanceId !== "string" || raw.instanceId.length === 0) return null;
  if (typeof raw.model !== "string" || raw.model.length === 0) return null;
  const options = parseOptionSelections(raw.options);
  return {
    instanceId: raw.instanceId as ProviderInstanceId,
    model: raw.model,
    ...(options.length > 0 ? { options } : {}),
  } as ModelSelection;
}

export function parseCabinAgentsFromServerSettings(
  settings: Pick<ServerSettings, "sourceControlHosts"> | null | undefined,
): CabinAgentsConfig {
  const bucket = settings?.sourceControlHosts?.[CABIN_AGENTS_SETTINGS_KEY];
  if (!isRecord(bucket)) return {};
  const cabins = bucket.cabins;
  if (!isRecord(cabins)) return {};
  const result: Partial<Record<GodId, CabinAgentChoice>> = {};
  for (const god of GOD_IDS) {
    const rawChoice = cabins[god];
    if (!isRecord(rawChoice)) continue;
    const work = parseModelSelection(rawChoice.work);
    const subagent = parseModelSelection(rawChoice.subagent);
    if (work !== null || subagent !== null) {
      result[god] = {
        ...(work !== null ? { work } : {}),
        ...(subagent !== null ? { subagent } : {}),
      };
    }
  }
  return result;
}

export function serializeCabinAgentsPatch(config: CabinAgentsConfig): Record<string, unknown> {
  const cabins: Record<string, Record<string, unknown>> = {};
  for (const god of GOD_IDS) {
    const choice = config[god];
    if (!choice) continue;
    const entry: Record<string, unknown> = {};
    if (choice.work) {
      entry.work = {
        instanceId: choice.work.instanceId,
        model: choice.work.model,
        ...(choice.work.options && choice.work.options.length > 0
          ? { options: choice.work.options.map(({ id, value }) => ({ id, value })) }
          : {}),
      };
    }
    if (choice.subagent) {
      entry.subagent = {
        instanceId: choice.subagent.instanceId,
        model: choice.subagent.model,
        ...(choice.subagent.options && choice.subagent.options.length > 0
          ? { options: choice.subagent.options.map(({ id, value }) => ({ id, value })) }
          : {}),
      };
    }
    if (Object.keys(entry).length > 0) cabins[god] = entry;
  }
  return {
    [CABIN_AGENTS_SETTINGS_KEY]: {
      version: 1,
      cabins,
    },
  };
}

export function withCabinAgentChoice(
  config: CabinAgentsConfig,
  god: GodId,
  patch: { readonly work?: ModelSelection | null; readonly subagent?: ModelSelection | null },
): CabinAgentsConfig {
  const current = config[god] ?? {};
  const nextWork = patch.work === undefined ? current.work : patch.work;
  const nextSubagent = patch.subagent === undefined ? current.subagent : patch.subagent;
  const next: Partial<Record<GodId, CabinAgentChoice>> = { ...config };
  if (!nextWork && !nextSubagent) {
    delete next[god];
    return next;
  }
  next[god] = {
    ...(nextWork ? { work: nextWork } : {}),
    ...(nextSubagent ? { subagent: nextSubagent } : {}),
  };
  return next;
}

function isHomeServerMatch(
  environmentId: EnvironmentId,
  targetLabel: string,
  serverConfigs: ReadonlyMap<
    EnvironmentId,
    {
      readonly settings: { readonly environmentName?: string };
      readonly environment: { readonly label: string };
    }
  >,
): boolean {
  if (isPreferredHomeServerLabel(targetLabel)) return true;
  const config = serverConfigs.get(environmentId);
  if (!config) return false;
  if (
    config.settings.environmentName &&
    isPreferredHomeServerLabel(config.settings.environmentName)
  ) {
    return true;
  }
  return isPreferredHomeServerLabel(config.environment.label);
}

export function readCabinAgentsEnvironmentId(): EnvironmentId | null {
  const connected = new Set(appAtomRegistry.get(environmentSummaries.connectedEnvironmentIdsAtom));
  const presentations = appAtomRegistry.get(environmentPresentations.presentationsAtom);
  const serverConfigs = appAtomRegistry.get(environmentServerConfigsAtom);
  for (const [environmentId, presentation] of presentations.entries()) {
    if (
      connected.has(environmentId) &&
      isHomeServerMatch(environmentId, presentation.entry.target.label, serverConfigs)
    ) {
      return environmentId;
    }
  }
  return null;
}

export function useCabinAgentsEnvironment(): {
  readonly environmentId: EnvironmentId | null;
  readonly label: string | null;
} {
  const connected = useAtomValue(environmentSummaries.connectedEnvironmentIdsAtom);
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const connectedSet = new Set(connected);
  for (const [environmentId, presentation] of presentations.entries()) {
    if (
      connectedSet.has(environmentId) &&
      isHomeServerMatch(environmentId, presentation.entry.target.label, serverConfigs)
    ) {
      const config = serverConfigs.get(environmentId);
      const label =
        (config?.settings.environmentName?.trim().length ?? 0) > 0
          ? config!.settings.environmentName!
          : presentation.entry.target.label;
      return { environmentId, label };
    }
  }
  return { environmentId: null, label: null };
}

export function readCabinAgentsConfig(): CabinAgentsConfig {
  const environmentId = readCabinAgentsEnvironmentId();
  if (!environmentId) return {};
  const settings = appAtomRegistry.get(serverEnvironment.settingsValueAtom(environmentId));
  return parseCabinAgentsFromServerSettings(settings);
}

export function resolveCabinJobModel(god: GodId, config?: CabinAgentsConfig): ModelSelection {
  const resolved = config ?? readCabinAgentsConfig();
  return resolved[god]?.work ?? GODS[god].work;
}

export function resolveCabinSubagentModel(
  god: GodId,
  config?: CabinAgentsConfig,
): ModelSelection | null {
  const resolved = config ?? readCabinAgentsConfig();
  return resolved[god]?.subagent ?? null;
}

export function modelSelectionsEqual(
  left: ModelSelection | null | undefined,
  right: ModelSelection | null | undefined,
): boolean {
  if (!left && !right) return true;
  if (!left || !right) return false;
  if (left.instanceId !== right.instanceId || left.model !== right.model) return false;
  const leftOptions = left.options ?? [];
  const rightOptions = right.options ?? [];
  if (leftOptions.length !== rightOptions.length) return false;
  return leftOptions.every((option) =>
    rightOptions.some((other) => other.id === option.id && other.value === option.value),
  );
}

export function checkCabinModelAvailability(
  selection: ModelSelection,
  entries: readonly ProviderInstanceEntry[],
  modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, readonly ModelEsque[]>,
  machineLabel = "Dern's Server",
): CabinAgentAvailability {
  const entry = entries.find((candidate) => candidate.instanceId === selection.instanceId);
  if (!entry) {
    return {
      available: false,
      reason: `Provider "${selection.instanceId}" is not available on ${machineLabel}.`,
    };
  }
  if (!entry.enabled) {
    return {
      available: false,
      reason: `${entry.displayName} is turned off on ${machineLabel}.`,
    };
  }
  if (!entry.isAvailable || entry.status !== "ready") {
    const statusDetail =
      entry.snapshot.auth?.status === "unauthenticated"
        ? "signed out"
        : entry.status === "error"
          ? "unavailable"
          : entry.status === "disabled"
            ? "turned off"
            : "not ready";
    return {
      available: false,
      reason: `${entry.displayName} is ${statusDetail} on ${machineLabel}.`,
    };
  }
  const models = modelOptionsByInstance.get(selection.instanceId) ?? [];
  const match = models.find((candidate) => candidate.slug === selection.model);
  if (!match) {
    return {
      available: false,
      reason: `Model "${selection.model}" is not offered by ${entry.displayName} on ${machineLabel}.`,
    };
  }
  if (match.isUnavailable) {
    return {
      available: false,
      reason: `Model "${selection.model}" is unavailable on ${machineLabel}.`,
    };
  }
  return { available: true, reason: null };
}

export function formatEffortValue(selection: ModelSelection): string | null {
  const options = selection.options ?? [];
  const first = options.find(
    (option) =>
      option.id === "effort" ||
      option.id === "reasoningEffort" ||
      option.id === "thought_level" ||
      option.id === "variant",
  );
  if (!first || typeof first.value !== "string" || first.value.length === 0) return null;
  return first.value;
}
