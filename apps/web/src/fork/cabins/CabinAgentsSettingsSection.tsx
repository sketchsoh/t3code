/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useState } from "react";
import { AlertTriangleIcon } from "lucide-react";
import { useAtomValue } from "@effect/atom-react";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";

import { ProviderModelPicker } from "../../components/chat/ProviderModelPicker";
import { TraitsPicker } from "../../components/chat/TraitsPicker";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingResetButton,
  SettingsSection,
} from "../../components/settings/settingsLayout";
import { Badge } from "../../components/ui/badge";
import { Switch } from "../../components/ui/switch";
import { toastManager } from "../../components/ui/toast";
import { mergeEnvironmentSettings, useClientSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useEnvironmentProvidersIgnoringCheckedAt } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { GodFace } from "./GodFace";
import { GOD_IDS, GODS, modelName, providerDisplayName, type GodId } from "./cabins";
import {
  checkCabinModelAvailability,
  formatEffortValue,
  modelSelectionsEqual,
  parseCabinAgentsFromServerSettings,
  serializeCabinAgentsPatch,
  useCabinAgentsEnvironment,
  withCabinAgentChoice,
  type CabinAgentsConfig,
} from "./cabinAgents";

const EMPTY_PROVIDERS: readonly ServerProvider[] = [];

function summaryLabel(selection: ModelSelection): string {
  const effort = formatEffortValue(selection);
  const parts = [providerDisplayName(selection.instanceId), modelName(selection)];
  if (effort) parts.push(effort);
  return parts.join(" · ");
}

function CabinModelUnavailableNote({ reason }: { readonly reason: string }) {
  return (
    <div
      role="status"
      className="flex min-w-0 items-start gap-1.5 rounded-md border border-warning/35 bg-warning/10 px-2.5 py-1.5 text-xs text-warning-foreground"
    >
      <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />
      <span className="min-w-0 break-words">{reason} Nothing was switched automatically.</span>
    </div>
  );
}

function CabinAgentsSettingsContent({
  environmentId,
  machineLabel,
  serverSettings,
}: {
  readonly environmentId: EnvironmentId | null;
  readonly machineLabel: string;
  readonly serverSettings: ServerSettings | null | undefined;
}) {
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save cabin agent settings",
  });
  const [savingGod, setSavingGod] = useState<GodId | null>(null);

  const config: CabinAgentsConfig = parseCabinAgentsFromServerSettings(serverSettings);
  const providers =
    (environmentId ? providersByEnvironment.get(environmentId) : undefined) ?? EMPTY_PROVIDERS;
  const instanceEntries = providerInstanceEntriesFor(
    providers,
    {
      providerInstances: serverSettings?.providerInstances ?? {},
      projectSettingsOverrides: serverSettings?.projectSettingsOverrides ?? {},
    },
    null,
  );
  const clientSettings = useClientSettings();
  const modelOptionsByInstance = serverSettings
    ? getCustomModelOptionsByInstance(
        mergeEnvironmentSettings(serverSettings, clientSettings),
        providers,
      )
    : new Map();
  const providersLoaded = environmentId !== null && providers.length > 0;

  const saveConfig = async (god: GodId, nextConfig: CabinAgentsConfig) => {
    if (!environmentId) return;
    setSavingGod(god);
    const result = await updateSettings({
      environmentId,
      input: {
        patch: {
          sourceControlHosts: serializeCabinAgentsPatch(nextConfig),
        },
      },
    });
    setSavingGod(null);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: `Could not save ${GODS[god].name}'s agent settings`,
        description: `Check that ${machineLabel} is connected and try again.`,
      });
    }
  };

  const updateCabinField = (
    god: GodId,
    patch: { readonly work?: ModelSelection | null; readonly subagent?: ModelSelection | null },
  ) => {
    const nextConfig = withCabinAgentChoice(config, god, patch);
    void saveConfig(god, nextConfig);
  };

  return (
    <SettingsSection
      id="cabin-agents"
      title="Cabin agents"
      description={`Choose the agent each cabin's job threads run on and the agent those jobs are told to use for subagents. Saved on ${machineLabel} so both Desktop and Mac use the same choices. Each god's own chat model is separate and stays unchanged. The subagent choice is an instruction in the job brief, not a hard lock: an agent could ignore it, and native provider subagents cannot cross providers without delegate_task.`}
    >
      {!environmentId ? (
        <div className="px-4 py-3 text-xs text-muted-foreground">
          Connect {machineLabel} to change cabin agents. Showing default choices until it
          reconnects.
        </div>
      ) : null}

      {GOD_IDS.map((god) => {
        const info = GODS[god];
        const choice = config[god];
        const defaultWork = info.work;
        const jobSelection = choice?.work ?? defaultWork;
        const jobIsCustom = choice?.work != null && !modelSelectionsEqual(choice.work, defaultWork);
        const subagentSelection = choice?.subagent ?? null;
        const hasCustomSubagent = subagentSelection !== null;
        const isSaving = savingGod === god;
        const canEdit = environmentId !== null && !isSaving;

        const jobEntry = instanceEntries.find(
          (entry) => entry.instanceId === jobSelection.instanceId,
        );
        const jobAvailability = providersLoaded
          ? checkCabinModelAvailability(
              jobSelection,
              instanceEntries,
              modelOptionsByInstance,
              machineLabel,
            )
          : { available: true, reason: null };

        const subagentEntry = subagentSelection
          ? instanceEntries.find((entry) => entry.instanceId === subagentSelection.instanceId)
          : undefined;
        const subagentAvailability =
          providersLoaded && subagentSelection
            ? checkCabinModelAvailability(
                subagentSelection,
                instanceEntries,
                modelOptionsByInstance,
                machineLabel,
              )
            : { available: true, reason: null };

        const pickJob = (instanceId: ProviderInstanceId, model: string) => {
          const next = pickModelSelection(jobSelection, instanceId, model);
          updateCabinField(god, {
            work: modelSelectionsEqual(next, defaultWork) ? null : next,
          });
        };

        const pickSubagent = (instanceId: ProviderInstanceId, model: string) => {
          const next = pickModelSelection(subagentSelection ?? jobSelection, instanceId, model);
          updateCabinField(god, { subagent: next });
        };

        return (
          <div
            key={god}
            data-cabin-agents-row={god}
            className="flex flex-col gap-3 px-4 py-3.5 transition-opacity duration-150"
            style={{ opacity: isSaving ? 0.72 : 1 }}
          >
            <div className="flex min-w-0 items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <GodFace god={god} size={28} />
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-medium text-foreground">
                      {info.name}
                    </span>
                    {jobIsCustom || hasCustomSubagent ? (
                      <Badge variant="outline" size="sm">
                        Custom
                      </Badge>
                    ) : null}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{info.job}</p>
                </div>
              </div>
              <span className="hidden min-w-0 truncate text-xs text-muted-foreground lg:inline">
                Jobs: {summaryLabel(jobSelection)}
                {" · "}
                Subagents: {subagentSelection ? summaryLabel(subagentSelection) : "Default routing"}
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border/70 bg-muted/20 p-2.5">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">Job threads</span>
                  {jobIsCustom ? (
                    <SettingResetButton
                      ariaLabel={`Reset ${info.name} job thread agent to default`}
                      onClick={() => updateCabinField(god, { work: null })}
                    />
                  ) : (
                    <span className="text-2xs text-muted-foreground">Default</span>
                  )}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <ProviderModelPicker
                    environmentId={environmentId}
                    activeInstanceId={jobSelection.instanceId}
                    model={jobSelection.model}
                    lockedProvider={null}
                    instanceEntries={instanceEntries}
                    modelOptionsByInstance={modelOptionsByInstance}
                    disabled={!canEdit}
                    triggerClassName={`${SETTINGS_PICKER_TRIGGER_CLASSNAME} min-w-0 max-w-full`}
                    settingLabel={`${info.name} job thread model`}
                    onInstanceModelChange={pickJob}
                  />
                  {jobEntry ? (
                    <TraitsPicker
                      provider={jobEntry.driverKind}
                      models={jobEntry.models}
                      model={jobSelection.model}
                      modelOptions={jobSelection.options ?? []}
                      allowPromptInjectedEffort={false}
                      includePlanAgent={selectsPlanAgent(jobSelection.options)}
                      disabled={!canEdit}
                      triggerClassName={`${SETTINGS_PICKER_TRIGGER_CLASSNAME} shrink-0`}
                      onModelOptionsChange={(options) => {
                        const next = createModelSelection(
                          jobSelection.instanceId,
                          jobSelection.model,
                          options,
                        );
                        updateCabinField(god, {
                          work: modelSelectionsEqual(next, defaultWork) ? null : next,
                        });
                      }}
                    />
                  ) : null}
                </div>
                <p className="truncate text-2xs text-muted-foreground">
                  {jobIsCustom
                    ? `Default: ${summaryLabel(defaultWork)}`
                    : "Passed by the god to delegate_task."}
                </p>
                {!jobAvailability.available && jobAvailability.reason ? (
                  <CabinModelUnavailableNote reason={jobAvailability.reason} />
                ) : null}
              </div>

              <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border/70 bg-muted/20 p-2.5">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">Subagents</span>
                  <div className="flex shrink-0 items-center gap-2">
                    {hasCustomSubagent ? (
                      <SettingResetButton
                        ariaLabel={`Reset ${info.name} subagent agent to default routing`}
                        onClick={() => updateCabinField(god, { subagent: null })}
                      />
                    ) : null}
                    <Switch
                      checked={hasCustomSubagent}
                      disabled={!canEdit}
                      aria-label={`Override ${info.name} subagent agent`}
                      onCheckedChange={(checked) => {
                        if (!checked) {
                          updateCabinField(god, { subagent: null });
                          return;
                        }
                        updateCabinField(god, { subagent: jobSelection });
                      }}
                    />
                  </div>
                </div>
                {hasCustomSubagent && subagentSelection ? (
                  <>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <ProviderModelPicker
                        environmentId={environmentId}
                        activeInstanceId={subagentSelection.instanceId}
                        model={subagentSelection.model}
                        lockedProvider={null}
                        instanceEntries={instanceEntries}
                        modelOptionsByInstance={modelOptionsByInstance}
                        disabled={!canEdit}
                        triggerClassName={`${SETTINGS_PICKER_TRIGGER_CLASSNAME} min-w-0 max-w-full`}
                        settingLabel={`${info.name} subagent model`}
                        onInstanceModelChange={pickSubagent}
                      />
                      {subagentEntry ? (
                        <TraitsPicker
                          provider={subagentEntry.driverKind}
                          models={subagentEntry.models}
                          model={subagentSelection.model}
                          modelOptions={subagentSelection.options ?? []}
                          allowPromptInjectedEffort={false}
                          includePlanAgent={selectsPlanAgent(subagentSelection.options)}
                          disabled={!canEdit}
                          triggerClassName={`${SETTINGS_PICKER_TRIGGER_CLASSNAME} shrink-0`}
                          onModelOptionsChange={(options) => {
                            const next = createModelSelection(
                              subagentSelection.instanceId,
                              subagentSelection.model,
                              options,
                            );
                            updateCabinField(god, { subagent: next });
                          }}
                        />
                      ) : null}
                    </div>
                    <p className="truncate text-2xs text-muted-foreground">
                      Told to job threads via the cabin brief.
                    </p>
                    {!subagentAvailability.available && subagentAvailability.reason ? (
                      <CabinModelUnavailableNote reason={subagentAvailability.reason} />
                    ) : null}
                  </>
                ) : (
                  <p className="py-1.5 text-xs text-muted-foreground">
                    Default routing (~/.config/dern-code/scripts/routing).
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </SettingsSection>
  );
}

function ConnectedCabinAgentsSettingsSection({
  environmentId,
  machineLabel,
}: {
  readonly environmentId: EnvironmentId;
  readonly machineLabel: string;
}) {
  const serverSettings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  return (
    <CabinAgentsSettingsContent
      environmentId={environmentId}
      machineLabel={machineLabel}
      serverSettings={serverSettings}
    />
  );
}

export function CabinAgentsSettingsSection() {
  const home = useCabinAgentsEnvironment();
  const machineLabel = home.label ?? "Dern's Server";
  if (!home.environmentId) {
    return (
      <CabinAgentsSettingsContent
        environmentId={null}
        machineLabel={machineLabel}
        serverSettings={null}
      />
    );
  }
  return (
    <ConnectedCabinAgentsSettingsSection
      environmentId={home.environmentId}
      machineLabel={machineLabel}
    />
  );
}
