/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  CompassIcon,
  GitBranchIcon,
  ImageIcon,
  LayersIcon,
  RefreshCwIcon,
  SearchCodeIcon,
  WrenchIcon,
} from "lucide-react";
import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
import { isMacPlatform } from "../lib/utils";
import { useEnvironments, usePrimaryEnvironmentId } from "../state/environments";
import { environmentThreadShells } from "../state/threads";
import { buildThreadRouteParams } from "../threadRoutes";
import {
  FORK_WALLPAPERS,
  resolveActiveWallpaper,
  type ForkWallpaperMode,
} from "./ForkWallpaperPool";
import { updateForkSettings, useForkSettings } from "./forkSettings";

function timeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return "Late night";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function formatRelativeAge(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function modeLabel(mode: ForkWallpaperMode): string {
  if (mode === "auto-daily") return "Daily";
  if (mode === "auto-session") return "Per session";
  return "Pinned";
}

const STARTERS = [
  {
    id: "plan",
    title: "Plan & architect",
    subtitle: "Map trade-offs before editing",
    prompt: "/plan ",
    tone: "blue",
    icon: CompassIcon,
  },
  {
    id: "audit",
    title: "Audit & fix",
    subtitle: "Inspect diffs, bugs, or slowness",
    prompt: "Audit the current repo for bugs, regressions, or performance bottlenecks in ",
    tone: "amber",
    icon: WrenchIcon,
  },
  {
    id: "research",
    title: "Deep research",
    subtitle: "Verify live docs & compare options",
    prompt: "Research and compare the best approaches for ",
    tone: "cyan",
    icon: SearchCodeIcon,
  },
  {
    id: "polish",
    title: "UI craft & polish",
    subtitle: "Refine hierarchy, motion & 120fps",
    prompt: "Review and polish the UI design, layout hierarchy, and motion for ",
    tone: "purple",
    icon: LayersIcon,
  },
] as const;

/** Minimal geometric horizon crest + live workspace pulse above the New Thread headline. */
export function ForkHeroPulsePill() {
  const navigate = useNavigate();
  const { environments } = useEnvironments();
  const primaryEnvId = usePrimaryEnvironmentId();
  const threads = useAtomValue(environmentThreadShells.threadShellsAtom);

  const primaryEnv =
    environments.find((e) => e.environmentId === primaryEnvId) ?? environments[0] ?? null;
  const linkedCount = Math.max(0, environments.length - 1);
  let workingCount = 0;
  let waitingThread: (typeof threads)[number] | null = null;
  let waitingCount = 0;

  for (const t of threads) {
    if (threadRuntimeIsActive(t.runtime)) {
      workingCount += 1;
    }
    if (
      t.hasPendingApprovals ||
      t.hasPendingUserInput ||
      t.hasActionableProposedPlan ||
      t.pendingSubagentRequest
    ) {
      waitingCount += 1;
      if (!waitingThread) waitingThread = t;
    }
  }

  return (
    <div className="mb-3.5 flex flex-col items-center gap-3">
      {/* Bespoke minimalist horizon crest (replaces the old giant dotted T3 watermark) */}
      <div
        data-fork-hero-crest="true"
        className="flex size-11 items-center justify-center rounded-2xl"
        aria-hidden
      >
        <svg viewBox="0 0 36 36" className="size-6" fill="none">
          <defs>
            <linearGradient id="fork-crest-grad" x1="4" y1="4" x2="32" y2="32" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="var(--o4, currentColor)" />
              <stop offset="55%" stopColor="var(--o, currentColor)" />
              <stop offset="100%" stopColor="var(--hi, currentColor)" />
            </linearGradient>
          </defs>
          <path
            d="M18 5L30 25.5H6L18 5Z"
            stroke="url(#fork-crest-grad)"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M18 12.5L24.5 23.5H11.5L18 12.5Z"
            fill="url(#fork-crest-grad)"
            fillOpacity="0.16"
            stroke="url(#fork-crest-grad)"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <line
            x1="7"
            y1="29.5"
            x2="29"
            y2="29.5"
            stroke="url(#fork-crest-grad)"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeOpacity="0.7"
          />
        </svg>
      </div>

      {/* Live Workspace Pulse Pill */}
      <div
        data-fork-hero-pill="true"
        className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-2xs tabular-nums"
      >
        <span className="font-medium text-foreground/85">{timeGreeting()}</span>
        {primaryEnv ? (
          <>
            <span className="opacity-35">·</span>
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span data-fork-hero-dot="online" className="size-1.5 rounded-full" />
              {primaryEnv.label}
              {linkedCount > 0 ? (
                <span className="opacity-70">+{linkedCount} online</span>
              ) : null}
            </span>
          </>
        ) : null}
        {workingCount > 0 ? (
          <>
            <span className="opacity-35">·</span>
            <span data-fork-hero-stat="working">{workingCount} working</span>
          </>
        ) : null}
        {waitingCount > 0 && waitingThread ? (
          <>
            <span className="opacity-35">·</span>
            <button
              type="button"
              onClick={() => {
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams(
                    scopeThreadRef(waitingThread.environmentId, waitingThread.id),
                  ),
                });
              }}
              data-fork-hero-stat="waiting"
              className="cursor-pointer font-medium hover:underline"
            >
              {waitingCount} waiting
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}

/** Mission Launchpad sitting cleanly below the centered New Thread composer. */
export function ForkNewThreadLaunchpad({
  draftId,
  onFocusComposer,
}: {
  readonly draftId: DraftId | null;
  readonly onFocusComposer: () => void;
}) {
  const navigate = useNavigate();
  const threads = useAtomValue(environmentThreadShells.threadShellsAtom);
  const setPrompt = useComposerDraftStore((s) => s.setPrompt);
  const forkSettings = useForkSettings();
  const wallState = resolveActiveWallpaper({
    mode: forkSettings.wallpaperMode,
    pinnedId: forkSettings.wallpaperId,
  });

  if (!forkSettings.showNewThreadLaunchpad) return null;

  const recentThreads = threads
    .filter((t) => !t.archivedAt && !t.settledAt && Boolean(t.title?.trim()))
    .toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 3);

  const modKey = isMacPlatform(navigator.platform) ? "⌘" : "Ctrl";

  const applyStarter = (promptText: string) => {
    if (!draftId) return;
    setPrompt(draftId, promptText);
    window.requestAnimationFrame(() => onFocusComposer());
  };

  return (
    <div
      data-fork-launchpad="true"
      className="pointer-events-auto mx-auto flex w-full flex-col gap-3 pt-4"
    >
      {/* Row 1: 4-Column Mission Starter Grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STARTERS.map((starter) => {
          const Icon = starter.icon;
          return (
            <button
              key={starter.id}
              type="button"
              data-fork-lp-card="true"
              onClick={() => applyStarter(starter.prompt)}
              className="group/lp flex cursor-pointer flex-col justify-between gap-2 rounded-xl p-3 text-left transition-all duration-150"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  data-fork-ws-monogram={starter.tone}
                  className="flex size-6 items-center justify-center rounded-lg"
                >
                  <Icon className="size-3.5" aria-hidden />
                </span>
                <ArrowUpRightIcon
                  aria-hidden
                  className="size-3.5 text-muted-foreground opacity-0 transition-all duration-150 group-hover/lp:translate-x-0.5 group-hover/lp:-translate-y-0.5 group-hover/lp:opacity-80"
                />
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-medium text-foreground/95">{starter.title}</span>
                <span className="line-clamp-1 text-2xs text-muted-foreground">
                  {starter.subtitle}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Row 2: Jump Back In (Recent Active Threads) */}
      {recentThreads.length > 0 ? (
        <div
          data-fork-lp-recent="true"
          className="flex flex-col divide-y divide-border/25 overflow-hidden rounded-xl"
        >
          {recentThreads.map((t) => {
            const isWorking = threadRuntimeIsActive(t.runtime);
            const needsYou =
              t.hasPendingApprovals ||
              t.hasPendingUserInput ||
              t.hasActionableProposedPlan ||
              t.pendingSubagentRequest;
            const dotState = needsYou ? "waiting" : isWorking ? "working" : "idle";
            return (
              <button
                key={`${t.environmentId}:${t.id}`}
                type="button"
                onClick={() => {
                  void navigate({
                    to: "/$environmentId/$threadId",
                    params: buildThreadRouteParams(scopeThreadRef(t.environmentId, t.id)),
                  });
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-foreground/5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    data-fork-hero-dot={dotState}
                    className="size-1.5 shrink-0 rounded-full"
                  />
                  <span className="truncate text-foreground/90">{t.title}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5 font-mono text-2xs text-muted-foreground tabular-nums">
                  {t.branch ? (
                    <span className="hidden items-center gap-1 opacity-75 sm:inline-flex">
                      <GitBranchIcon className="size-2.5" aria-hidden />
                      <span className="max-w-28 truncate">{t.branch}</span>
                    </span>
                  ) : null}
                  <span>{formatRelativeAge(t.updatedAt)}</span>
                </div>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Row 3: Shortcut Rail + Rotating Wallpaper Control */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-3xs text-muted-foreground/75">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <kbd data-fork-kbd="true" className="rounded-sm px-1 py-0.5 font-mono">
              {modKey}+K
            </kbd>
            Palette
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd data-fork-kbd="true" className="rounded-sm px-1 py-0.5 font-mono">
              {modKey}+1-7
            </kbd>
            Models
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd data-fork-kbd="true" className="rounded-sm px-1 py-0.5 font-mono">
              Shift+Tab
            </kbd>
            Mode
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd data-fork-kbd="true" className="rounded-sm px-1 py-0.5 font-mono">
              /
            </kbd>
            Commands
          </span>
        </div>

        {/* Subtle Wallpaper Pool Switcher */}
        <div
          data-fork-wall-bar="true"
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-3xs tabular-nums"
        >
          <button
            type="button"
            onClick={() => {
              const nextIndex = (wallState.index + 1) % FORK_WALLPAPERS.length;
              const next = FORK_WALLPAPERS[nextIndex] ?? FORK_WALLPAPERS[0]!;
              updateForkSettings({ wallpaperMode: "pinned", wallpaperId: next.id });
            }}
            className="inline-flex cursor-pointer items-center gap-1 text-foreground/80 transition-colors hover:text-foreground"
            aria-label="Next wallpaper"
          >
            <ImageIcon className="size-2.5 opacity-75" aria-hidden />
            <span>{wallState.wallpaper.label}</span>
            <span className="font-mono opacity-60">
              {wallState.index + 1}/{FORK_WALLPAPERS.length}
            </span>
          </button>
          <span className="opacity-30">·</span>
          <button
            type="button"
            onClick={() => {
              const nextMode: ForkWallpaperMode =
                forkSettings.wallpaperMode === "pinned"
                  ? "auto-daily"
                  : forkSettings.wallpaperMode === "auto-daily"
                    ? "auto-session"
                    : "pinned";
              updateForkSettings({ wallpaperMode: nextMode });
            }}
            className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Toggle wallpaper rotation mode"
          >
            <RefreshCwIcon className="size-2.5 opacity-75" aria-hidden />
            <span>{modeLabel(wallState.mode)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
