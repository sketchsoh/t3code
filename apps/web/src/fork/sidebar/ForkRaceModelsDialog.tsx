/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { ModelSelection, ProviderInstanceId } from "@t3tools/contracts";
import { ProviderInstanceIcon } from "../../components/chat/ProviderInstanceIcon";
import { CheckIcon, FolderIcon, PlusIcon, ZapIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { cn } from "~/lib/utils";
import type { CreationProjectOption } from "../../components/sidebar/MissionNamePopover";
import type { SidebarProviderEntry } from "../../components/sidebar/SidebarThreadRow";

interface RaceModelOption {
  readonly key: string;
  readonly instanceId: ProviderInstanceId;
  readonly providerName: string;
  readonly provider: SidebarProviderEntry;
  readonly modelSlug: string;
  readonly modelName: string;
  readonly isDefault: boolean;
}

const MAX_RACE_MODELS = 4;
const MIN_RACE_MODELS = 2;

function buildRaceOptions(providers: ReadonlyArray<SidebarProviderEntry>): RaceModelOption[] {
  const options: RaceModelOption[] = [];
  for (const entry of providers) {
    if (!entry.enabled) continue;
    for (const model of entry.models) {
      if (model.isLegacy) continue;
      options.push({
        key: `${entry.instanceId}:${model.slug}`,
        instanceId: entry.instanceId,
        providerName: entry.displayName,
        provider: entry,
        modelSlug: model.slug,
        modelName: model.shortName ?? model.name,
        isDefault: Boolean(model.isDefault),
      });
    }
  }
  return options;
}

function pickInitialSelectionKeys(options: readonly RaceModelOption[]): string[] {
  const picked: string[] = [];
  const seenProviders = new Set<string>();
  for (const option of options) {
    if (picked.length >= 2) break;
    if (!option.isDefault || seenProviders.has(option.instanceId)) continue;
    picked.push(option.key);
    seenProviders.add(option.instanceId);
  }
  for (const option of options) {
    if (picked.length >= 2) break;
    if (picked.includes(option.key)) continue;
    picked.push(option.key);
  }
  return picked;
}

export interface ForkRaceLaunchInput {
  readonly name: string;
  readonly prompt: string;
  readonly selections: ReadonlyArray<ModelSelection>;
}

export function ForkRaceModelsDialog({
  open,
  onOpenChange,
  projectName,
  projectOptions,
  selectedProjectKey,
  onSelectProjectKey,
  providers,
  onLaunchRace,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly projectName: string;
  readonly projectOptions?: ReadonlyArray<CreationProjectOption> | undefined;
  readonly selectedProjectKey?: string | undefined;
  readonly onSelectProjectKey?: ((key: string) => void) | undefined;
  readonly providers: ReadonlyArray<SidebarProviderEntry>;
  readonly onLaunchRace: (input: ForkRaceLaunchInput) => Promise<void> | void;
}) {
  const options = buildRaceOptions(providers);
  const [raceName, setRaceName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [filter, setFilter] = useState("");
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() =>
    pickInitialSelectionKeys(options),
  );
  const [submitting, setSubmitting] = useState(false);

  const normalizedFilter = filter.trim().toLowerCase();
  const visibleOptions = normalizedFilter
    ? options.filter(
        (option) =>
          option.modelName.toLowerCase().includes(normalizedFilter) ||
          option.providerName.toLowerCase().includes(normalizedFilter) ||
          option.modelSlug.toLowerCase().includes(normalizedFilter),
      )
    : options;

  const validSelectedKeys = selectedKeys.filter((key) =>
    options.some((option) => option.key === key),
  );
  const effectiveSelected =
    validSelectedKeys.length > 0 ? validSelectedKeys : pickInitialSelectionKeys(options);
  const showProjectPicker = Boolean(
    projectOptions && projectOptions.length > 1 && onSelectProjectKey && selectedProjectKey,
  );
  const selectedProjectLabel =
    projectOptions?.find((option) => option.key === selectedProjectKey)?.label ?? projectName;

  const toggleKey = (key: string) => {
    setSelectedKeys((current) => {
      const active = current.filter((item) => options.some((option) => option.key === item));
      if (active.includes(key)) {
        return active.filter((item) => item !== key);
      }
      if (active.length >= MAX_RACE_MODELS) return active;
      return [...active, key];
    });
  };

  const canSubmit =
    !submitting &&
    prompt.trim().length > 0 &&
    effectiveSelected.length >= MIN_RACE_MODELS &&
    effectiveSelected.length <= MAX_RACE_MODELS;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    const trimmedPrompt = prompt.trim();
    const resolvedName =
      raceName.trim() || trimmedPrompt.replace(/\s+/g, " ").slice(0, 48) || "Model race";
    const selections: ModelSelection[] = [];
    for (const key of effectiveSelected) {
      const option = options.find((candidate) => candidate.key === key);
      if (!option) continue;
      selections.push({
        instanceId: option.instanceId,
        model: option.modelSlug,
      });
    }
    if (selections.length < MIN_RACE_MODELS) return;
    setSubmitting(true);
    try {
      await onLaunchRace({ name: resolvedName, prompt: trimmedPrompt, selections });
      setRaceName("");
      setPrompt("");
      setFilter("");
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <span className="flex items-center gap-2">
              <ZapIcon className="size-4 text-primary" />
              Race models
            </span>
          </DialogTitle>
          <DialogDescription>
            {showProjectPicker ? null : (
              <>
                {projectName}
                <br />
              </>
            )}
            Compare the same prompt across 2 to 4 models.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-3">
            {showProjectPicker && projectOptions && onSelectProjectKey && selectedProjectKey ? (
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">Project</span>
                <Select
                  value={selectedProjectKey}
                  onValueChange={(next) => {
                    if (next !== null) onSelectProjectKey(next);
                  }}
                >
                  <SelectTrigger size="sm" aria-label="Project">
                    <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    <SelectValue>{selectedProjectLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {projectOptions.map((option) => (
                      <SelectItem key={option.key} value={option.key}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <label
                htmlFor="fork-race-prompt"
                className="text-xs font-medium text-muted-foreground"
              >
                Prompt
              </label>
              <textarea
                id="fork-race-prompt"
                value={prompt}
                onChange={(event) => setPrompt(event.currentTarget.value)}
                placeholder="What should these models race on?"
                rows={3}
                className="w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="fork-race-name" className="text-xs font-medium text-muted-foreground">
                Race name (optional)
              </label>
              <Input
                id="fork-race-name"
                value={raceName}
                onChange={(event) => setRaceName(event.currentTarget.value)}
                placeholder="Defaults to the start of your prompt"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Models · {effectiveSelected.length} of {MAX_RACE_MODELS}
                </span>
                <Input
                  value={filter}
                  onChange={(event) => setFilter(event.currentTarget.value)}
                  placeholder="Filter models..."
                  className="max-w-44"
                />
              </div>
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border border-border/70 p-1.5">
                {visibleOptions.length === 0 ? (
                  <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                    No available models match.
                  </p>
                ) : (
                  visibleOptions.map((option) => {
                    const selected = effectiveSelected.includes(option.key);
                    const maxedOut = !selected && effectiveSelected.length >= MAX_RACE_MODELS;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        disabled={maxedOut}
                        aria-pressed={selected}
                        onClick={() => toggleKey(option.key)}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                          selected
                            ? "bg-accent text-accent-foreground"
                            : "hover:bg-accent/50 text-foreground",
                          maxedOut && "cursor-not-allowed opacity-45",
                        )}
                      >
                        <ProviderInstanceIcon
                          driverKind={option.provider.driverKind}
                          displayName={option.providerName}
                          accentColor={option.provider.accentColor}
                          acpRegistryIconUrl={option.provider.acpRegistryIconUrl}
                          size="compact"
                          showBadge={false}
                        />
                        <span className="min-w-0 flex-1 truncate font-medium">
                          {option.modelName}
                        </span>
                        <span className="shrink-0 text-2xs text-muted-foreground">
                          {option.providerName}
                        </span>
                        {selected ? (
                          <CheckIcon className="size-3.5 text-info" />
                        ) : (
                          <PlusIcon className="size-3.5 text-muted-foreground" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!canSubmit} onClick={() => void handleSubmit()}>
            Start race ({effectiveSelected.length})
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
