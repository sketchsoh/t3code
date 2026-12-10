/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef, scopeThreadRef, scopedProjectKey } from "@t3tools/client-runtime/environment";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
import {
  isPickableProjectMember,
  pickableProjectGroups,
} from "@t3tools/client-runtime/state/project-grouping";
import type { ScopedProjectRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  CompassIcon,
  FolderIcon,
  GitBranchIcon,
  LayersIcon,
  SearchCodeIcon,
  WrenchIcon,
} from "lucide-react";
import { useSortedProjectGroups } from "../components/CommandPaletteLookups";
import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { moveDraftToProject } from "../lib/moveDraftToProject";
import { isMacPlatform } from "../lib/utils";
import { useEnvironments } from "../state/environments";
import { environmentThreadShells } from "../state/threads";
import { buildThreadRouteParams } from "../threadRoutes";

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

/** Compact live atmosphere pill above "What should we work on?". */
export function ForkHeroPulsePill() {
  const navigate = useNavigate();
  const { environments } = useEnvironments();
  const threads = useAtomValue(environmentThreadShells.threadShellsAtom);

  const primaryEnv = environments[0] ?? null;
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
    <div
      data-fork-hero-pill="true"
      className="mb-3 inline-flex items-center gap-2 rounded-full px-3 py-1 text-2xs tabular-nums"
    >
      <span className="font-medium text-foreground/85">{timeGreeting()}</span>
      {primaryEnv ? (
        <>
          <span className="opacity-35">·</span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span data-fork-hero-dot="online" className="size-1.5 rounded-full" />
            {primaryEnv.label}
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
  );
}

/** Mission Launchpad sitting cleanly below the centered New Thread composer. */
export function ForkNewThreadLaunchpad({
  draftId,
  activeProjectRef,
  onFocusComposer,
}: {
  readonly draftId: DraftId | null;
  readonly activeProjectRef: ScopedProjectRef | null;
  readonly onFocusComposer: () => void;
}) {
  const navigate = useNavigate();
  const { environments } = useEnvironments();
  const threads = useAtomValue(environmentThreadShells.threadShellsAtom);
  const openProjectDraft = useNewThreadHandler();
  const setPrompt = useComposerDraftStore((s) => s.setPrompt);

  const environmentLabelById = new Map(
    environments.map((env) => [env.environmentId, env.label] as const),
  );
  const projectGroups = useSortedProjectGroups(environmentLabelById);
  const pickableGroups = pickableProjectGroups(projectGroups);

  const quickProjects = pickableGroups
    .map((group) => {
      const target = group.memberProjects.find(isPickableProjectMember);
      if (!target) return null;
      const isSelected =
        activeProjectRef !== null &&
        group.memberProjectRefs.some(
          (ref) => scopedProjectKey(ref) === scopedProjectKey(activeProjectRef),
        );
      return {
        key: group.projectKey,
        title: group.title,
        target,
        isSelected,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .slice(0, 6);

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
      {/* Row 1: Quick Project Switcher Chips */}
      {quickProjects.length > 0 ? (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {quickProjects.map((proj) => (
            <button
              key={proj.key}
              type="button"
              data-fork-lp-proj={proj.isSelected ? "active" : "idle"}
              onClick={() => {
                if (!draftId) return;
                if (!moveDraftToProject(draftId, proj.target)) {
                  const ref = scopeProjectRef(proj.target.environmentId, proj.target.id);
                  const group = useComposerDraftStore.getState().getDraftSession(draftId)?.group;
                  void (group ? openProjectDraft(ref, { group }) : openProjectDraft(ref));
                }
                window.requestAnimationFrame(() => onFocusComposer());
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-2xs transition-colors"
            >
              <FolderIcon className="size-3 shrink-0 opacity-75" aria-hidden />
              <span className="max-w-36 truncate">{proj.title}</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* Row 2: 4-Column Mission Starter Grid */}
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

      {/* Row 3: Jump Back In (Recent Active Threads) */}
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

      {/* Row 4: Whisper-Quiet Shortcut Rail */}
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-0.5 text-3xs text-muted-foreground/70">
        <span className="inline-flex items-center gap-1">
          <kbd data-fork-kbd="true" className="rounded-sm px-1 py-0.5 font-mono">
            {modKey}+K
          </kbd>
          Command palette
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd data-fork-kbd="true" className="rounded-sm px-1 py-0.5 font-mono">
            {modKey}+1-7
          </kbd>
          Switch model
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
    </div>
  );
}
