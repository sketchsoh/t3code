/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import {
  ChevronRightIcon,
  Clock3Icon,
  GitBranchIcon,
  HistoryIcon,
  KeyboardIcon,
  LayersIcon,
  ListTreeIcon,
  SearchIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { openCommandPalette } from "../commandPaletteBus";
import { Button } from "../components/ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../components/ui/menu";
import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
import { useNowMinute } from "../hooks/useNowMinute";
import { shortcutLabelForCommand } from "../keybindings";
import { primaryServerKeybindingsAtom } from "../state/server";
import { environmentThreadShells } from "../state/threads";
import { buildThreadRouteParams } from "../threadRoutes";
import { useForkSettings } from "./forkSettings";

const STARTERS = [
  { title: "Plan", prompt: "/plan ", icon: ListTreeIcon },
  {
    title: "Review changes",
    prompt: "Review the current changes for bugs, regressions, and missing tests.",
    icon: GitBranchIcon,
  },
  { title: "Research", prompt: "Research and compare the best approaches for ", icon: SearchIcon },
  {
    title: "Design",
    prompt: "Review and polish the UI design, layout hierarchy, and motion for ",
    icon: LayersIcon,
  },
] as const;

const ticks = Array.from({ length: 61 }, (_, index) => {
  const major = index % 5 === 0;
  return (
    <path
      key={index}
      d={`M${10 + index * 5} ${major ? 4 : 10}V15`}
      opacity={1 - Math.abs(index - 30) / 36}
    />
  );
});

function MeridianClock() {
  const date = new Date(`${useNowMinute()}:00Z`);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return (
    <time
      dateTime={date.toISOString()}
      className="mt-8 flex select-none flex-col items-center gap-1 [@media(max-height:48rem)]:mt-3 [@media(max-height:36rem)]:hidden"
    >
      <span className="font-mono text-foreground/80 text-sm tracking-wide [@media(max-height:42rem)]:hidden">
        {date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
      </span>
      <span className="font-light text-8xl [@media(max-height:52rem)]:text-7xl [@media(max-height:42rem)]:text-5xl text-foreground leading-none tracking-tighter tabular-nums">
        {hours}
        <span className="mx-1 text-foreground/65">:</span>
        {minutes}
      </span>
      <svg
        aria-hidden="true"
        className="mt-1 h-6 w-80 max-w-full text-foreground/65 [@media(max-height:42rem)]:hidden"
        viewBox="0 0 320 24"
      >
        <g stroke="currentColor">{ticks}</g>
        <path d="M157 19h6l-3 4Z" fill="currentColor" />
      </svg>
    </time>
  );
}

export function MeridianHeader({ children }: { children: ReactNode }) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const shortcut = shortcutLabelForCommand(keybindings, "commandPalette.toggle");
  return (
    <>
      <div className="flex w-full items-center justify-between gap-2 text-sm">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">{children}</div>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Command palette"
          title={shortcut ? `Command palette · ${shortcut}` : "Command palette"}
          onClick={() => openCommandPalette()}
        >
          <KeyboardIcon />
        </Button>
      </div>
      <MeridianClock />
    </>
  );
}

function ResumeThreads() {
  const navigate = useNavigate();
  const threads = useAtomValue(environmentThreadShells.threadShellsAtom);
  const [latest, ...others] = threads
    .filter((t) => !t.archivedAt && !t.settledAt && t.latestUserMessageAt && t.title.trim())
    .toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 3);
  if (!latest) return null;
  const resume = (thread: typeof latest) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  return (
    <div className="mt-8 flex max-w-full items-center justify-center gap-1 text-sm [@media(max-height:46rem)]:mt-3">
      <button
        type="button"
        onClick={() => resume(latest)}
        className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
      >
        <Clock3Icon className="size-3.5 shrink-0" aria-hidden />
        Resume
        <span className="max-w-80 truncate text-foreground/90">{latest.title}</span>
        <ChevronRightIcon className="size-3.5 shrink-0" aria-hidden />
      </button>
      {others.length > 0 && (
        <Menu>
          <MenuTrigger
            render={<Button variant="ghost-muted" size="icon-sm" aria-label="Recent threads" />}
          >
            <HistoryIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            {others.map((thread) => (
              <MenuItem key={`${thread.environmentId}:${thread.id}`} onClick={() => resume(thread)}>
                <span className="max-w-64 truncate">{thread.title}</span>
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
      )}
    </div>
  );
}

export function ForkNewThreadLaunchpad({
  draftId,
  onFocusComposer,
}: {
  readonly draftId: DraftId | null;
  readonly onFocusComposer: () => void;
}) {
  const { showNewThreadLaunchpad } = useForkSettings();
  const hasPrompt = useComposerDraftStore((store) =>
    Boolean(draftId && store.getComposerDraft(draftId)?.prompt),
  );
  if (!showNewThreadLaunchpad || !draftId || hasPrompt) return null;
  return (
    <div
      data-fork-launchpad="true"
      className="flex flex-col items-center [@media(max-height:34rem)]:hidden"
    >
      <div className="flex flex-wrap justify-center gap-x-2">
        {STARTERS.map(({ title, icon: Icon, prompt }) => (
          <Button
            key={title}
            variant="ghost"
            onClick={() => {
              useComposerDraftStore.getState().setPrompt(draftId, prompt);
              onFocusComposer();
            }}
          >
            <Icon className="text-muted-foreground" />
            {title}
          </Button>
        ))}
      </div>
      <ResumeThreads />
    </div>
  );
}
