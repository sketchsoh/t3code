import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { randomUUID } from "../lib/utils";
import {
  FileTextIcon,
  GitBranchIcon,
  LayersIcon,
  ListTreeIcon,
  PinIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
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
import { Textarea } from "~/components/ui/textarea";
import { Toggle } from "~/components/ui/toggle";
import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
const Preset = Schema.Struct({ id: Schema.String, title: Schema.String, prompt: Schema.String });
type MeridianPromptPreset = typeof Preset.Type;
const Library = Schema.Struct({
  custom: Schema.Array(Preset),
  pinned: Schema.Array(Schema.String),
});
const initial: typeof Library.Type = {
  custom: [],
  pinned: ["plan", "review", "research", "design"],
};

const PRESET_ICONS: Readonly<Record<string, LucideIcon>> = {
  plan: ListTreeIcon,
  review: GitBranchIcon,
  research: SearchIcon,
  design: LayersIcon,
};

const PRESET_ICON_TONES: Readonly<Record<string, string>> = {
  plan: "text-info",
  review: "text-success",
  research: "text-warning",
  design: "text-primary",
};

function mergePresetPrompt(preset: MeridianPromptPreset, draft: string): string {
  if (!draft) return preset.prompt;
  return `${preset.prompt}${/\s$/.test(preset.prompt) ? "" : "\n"}${draft}`;
}

function PresetLibraryRow({
  preset,
  pinned,
  removable,
  onPin,
  onRemove,
  onInsert,
}: {
  readonly preset: MeridianPromptPreset;
  readonly pinned: boolean;
  readonly removable: boolean;
  onPin: () => void;
  onRemove: () => void;
  readonly onInsert: (preset: MeridianPromptPreset) => void;
}) {
  const Icon = PRESET_ICONS[preset.id] ?? FileTextIcon;
  const iconTone = PRESET_ICON_TONES[preset.id] ?? "text-primary";
  const gt = useGT();
  const pinLabel = pinned
    ? gt`Unpin ${{ title: preset.title }}`
    : gt`Pin ${{ title: preset.title }}`;
  const removeLabel = gt`Remove ${{ title: preset.title }}`;
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => onInsert(preset)}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-start hover:bg-accent/50"
      >
        <Icon className={`size-3.5 shrink-0 ${iconTone}`} aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium text-xs">{preset.title}</span>
          <span className="truncate text-2xs text-muted-foreground">{preset.prompt}</span>
        </span>
      </button>
      <Toggle
        size="xs"
        variant="ghost"
        aria-label={pinLabel}
        title={pinLabel}
        pressed={pinned}
        onPressedChange={onPin}
      >
        <PinIcon />
      </Toggle>
      {removable ? (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
        >
          <XIcon />
        </Button>
      ) : null}
    </div>
  );
}

export function MeridianPresets({
  draftId,
  onFocusComposer,
}: {
  readonly draftId: DraftId;
  readonly onFocusComposer: () => void;
}) {
  const gt = useGT();
  const [presetState, save] = useLocalStorage("dern.fork.meridian.presets.v1", initial, Library);
  const [insertion, setInsertion] = useState<{
    readonly before: string;
    readonly after: string;
  } | null>(null);
  const canUndo = useComposerDraftStore(
    (store) =>
      insertion !== null && (store.getComposerDraft(draftId)?.prompt ?? "") === insertion.after,
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [presetTitle, setPresetTitle] = useState("");
  const [presetPrompt, setPresetPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);

  const presets = [
    { id: "plan", title: gt`Plan`, prompt: "/plan " },
    {
      id: "review",
      title: gt`Review changes`,
      prompt: "Review the current changes for bugs, regressions, and missing tests.",
    },
    {
      id: "research",
      title: gt`Research`,
      prompt: "Research and compare the best approaches for ",
    },
    {
      id: "design",
      title: gt`Design`,
      prompt: "Review and polish the UI design, layout hierarchy, and motion for ",
    },
    ...presetState.custom,
  ];
  const pinnedPresets = presetState.pinned.flatMap((id) => {
    const preset = presets.find((candidate) => candidate.id === id);
    return preset ? [preset] : [];
  });
  const writePrompt = (next: string) => {
    useComposerDraftStore.getState().setPrompt(draftId, next);
    onFocusComposer();
  };

  const insertPreset = (preset: MeridianPromptPreset) => {
    const draft = useComposerDraftStore.getState().getComposerDraft(draftId)?.prompt ?? "";
    const before = insertion && draft === insertion.after ? insertion.before : draft;
    const after = mergePresetPrompt(preset, before);
    setInsertion({ before, after });
    setDialogOpen(false);
    writePrompt(after);
  };

  const undoInsertion = () => {
    if (!insertion) return;
    const restore = insertion.before;
    setInsertion(null);
    writePrompt(restore);
  };

  const openLibrary = () => {
    setCreating(false);
    setError(null);
    setDialogOpen(true);
  };

  const startCreating = () => {
    const draft = useComposerDraftStore.getState().getComposerDraft(draftId)?.prompt ?? "";
    setPresetTitle("");
    setPresetPrompt(draft);
    setError(null);
    setCreating(true);
  };

  const savePreset = () => {
    const title = presetTitle.trim();
    if (!title || !presetPrompt.trim()) {
      setError(gt`Enter a name and a prompt.`);
      return;
    }
    if (presets.some((p) => p.title.toLowerCase() === title.toLowerCase())) {
      setError(gt`Choose a different shortcut name.`);
      return;
    }
    const id = randomUUID();
    save({
      custom: [...presetState.custom, { id, title, prompt: presetPrompt }],
      pinned: [...presetState.pinned, id],
    });
    setDialogOpen(false);
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {pinnedPresets.map((preset) => {
          const Icon = PRESET_ICONS[preset.id] ?? FileTextIcon;
          const iconTone = PRESET_ICON_TONES[preset.id] ?? "text-primary";
          return (
            <Button
              key={preset.id}
              variant="ghost"
              size="sm"
              title={preset.prompt}
              onClick={() => insertPreset(preset)}
              className="max-w-44"
            >
              <Icon className={`${iconTone} max-[30rem]:hidden`} />
              <span className="min-w-0 truncate">{preset.title}</span>
            </Button>
          );
        })}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={gt`Prompt presets`}
          title={gt`All prompts and pinned shortcuts`}
          onClick={openLibrary}
        >
          <SlidersHorizontalIcon />
        </Button>
        {canUndo ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={gt`Undo prompt insertion`}
            title={gt`Undo prompt insertion`}
            onClick={undoInsertion}
          >
            <RotateCcwIcon />
          </Button>
        ) : null}
      </div>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogPopup className="max-w-md">
          {creating ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  <span className="flex items-center gap-2">
                    <FileTextIcon className="size-4 text-primary" />
                    {gt`Create preset`}
                  </span>
                </DialogTitle>
                <DialogDescription>
                  {gt`Save a shortcut prompt and pin it below the composer.`}
                </DialogDescription>
              </DialogHeader>
              <DialogPanel>
                <div className="space-y-1.5">
                  <label
                    htmlFor="fork-preset-title"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    {gt`Shortcut name`}
                  </label>
                  <Input
                    id="fork-preset-title"
                    value={presetTitle}
                    maxLength={30}
                    placeholder={gt`Explain code`}
                    onChange={(event) => {
                      setPresetTitle(event.currentTarget.value);
                      setError(null);
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="fork-preset-prompt"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    {gt`Prompt`}
                  </label>
                  <Textarea
                    id="fork-preset-prompt"
                    value={presetPrompt}
                    rows={3}
                    placeholder={gt`Explain this code step by step…`}
                    onChange={(event) => {
                      setPresetPrompt(event.currentTarget.value);
                      setError(null);
                    }}
                  />
                </div>
                {error ? (
                  <p role="alert" className="text-destructive text-xs">
                    {error}
                  </p>
                ) : null}
              </DialogPanel>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                  {gt`Back`}
                </Button>
                <Button type="button" onClick={savePreset}>
                  {gt`Save and pin`}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>
                  <span className="flex items-center gap-2">
                    <SlidersHorizontalIcon className="size-4 text-primary" />
                    {gt`Prompt presets`}
                  </span>
                </DialogTitle>
                <DialogDescription>
                  {gt`Choose a prompt to insert it. Pin your favorites below the composer.`}
                </DialogDescription>
              </DialogHeader>
              <DialogPanel>
                <div className="flex flex-col gap-0.5">
                  {presets.map((preset) => (
                    <PresetLibraryRow
                      key={preset.id}
                      preset={preset}
                      pinned={presetState.pinned.includes(preset.id)}
                      removable={presetState.custom.some((custom) => custom.id === preset.id)}
                      onInsert={insertPreset}
                      onPin={() =>
                        save({
                          ...presetState,
                          pinned: presetState.pinned.includes(preset.id)
                            ? presetState.pinned.filter((id) => id !== preset.id)
                            : [...presetState.pinned, preset.id],
                        })
                      }
                      onRemove={() =>
                        save({
                          custom: presetState.custom.filter((p) => p.id !== preset.id),
                          pinned: presetState.pinned.filter((id) => id !== preset.id),
                        })
                      }
                    />
                  ))}
                </div>
              </DialogPanel>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={startCreating}>
                  <PlusIcon />
                  {gt`Create preset`}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogPopup>
      </Dialog>
    </>
  );
}
