/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useLayoutEffect, useRef, type RefObject } from "react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  ArrowUpDownIcon,
  ChevronDownIcon,
  CircleHelpIcon,
  FolderIcon,
  LandmarkIcon,
  PlusIcon,
} from "lucide-react";
import { usePanelAnimationSettings } from "../../panelAnimations";
import {
  buildGodThreadIndex,
  GOD_IDS,
  GODS,
  resolveGodOfThread,
  type GodId,
  type GodThreadIndex,
  type GodThreadLike,
} from "../cabins/cabins";
import { isCabinGroupId } from "../cabins/claim";
import { GOD_ART, GodFace } from "../cabins/GodFace";
import { visibleSpaceRows } from "./spaceNavigation";
import { isThreadWorking, resolveThreadAttention } from "./sidebarFork";
import { isSidebarRaceFinishedUnpicked } from "./sidebarMissionState";
import "./forkSidebarHooks.css";

const tabs = { cabins: LandmarkIcon, projects: FolderIcon };
export type MeridianView = keyof typeof tabs;
const spaces = ["cabins", "projects"] as const;

export function parseMeridianView(raw: string): MeridianView {
  return raw === "projects" ? "projects" : "cabins";
}

export function useSpaceTransition(view: MeridianView, content: RefObject<HTMLDivElement | null>) {
  const previous = useRef(view);
  const panelAnimations = usePanelAnimationSettings();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animate only the newly mounted thread rows, leaving shared shelves stationary
  useLayoutEffect(() => {
    const delta = spaces.indexOf(view) - spaces.indexOf(previous.current);
    const direction = Math.abs(delta) > spaces.length / 2 ? -Math.sign(delta) : Math.sign(delta);
    previous.current = view;
    const pane = content.current;
    if (!direction || !pane || !panelAnimations.active) return;
    const rows = visibleSpaceRows(pane);
    const animations = rows.map((row) =>
      row.animate(
        [
          { translate: `${direction * 36}px 0`, opacity: 0.25 },
          { translate: "0 0", opacity: 1 },
        ],
        { duration: panelAnimations.durationMs, easing: "cubic-bezier(.2,.8,.2,1)" },
      ),
    );
    return () => {
      for (const animation of animations) animation.cancel();
    };
  }, [view, content, panelAnimations.active, panelAnimations.durationMs]);
}

const refOf = (t: EnvironmentThreadShell) => scopeThreadRef(t.environmentId, t.id);

export interface CabinSectionData {
  readonly god: GodId;
  /** Visible root threads in this cabin, in display order (pinned first, then needs-you, then recency). */
  readonly threads: readonly EnvironmentThreadShell[];
  /** Number of logical items (race/mission groups count as 1). */
  readonly count: number;
  readonly needYouCount: number;
  readonly workingCount: number;
  readonly waiting: readonly ScopedThreadRef[];
}

export interface CabinsViewData {
  readonly sections: readonly CabinSectionData[];
  readonly waiting: readonly ScopedThreadRef[];
}

export function cabinThreads(
  roots: readonly EnvironmentThreadShell[],
  threads: readonly EnvironmentThreadShell[],
  children: ReadonlyMap<string, readonly ScopedThreadRef[]>,
  latest: boolean,
  godIndex: GodThreadIndex = buildGodThreadIndex(
    [...roots, ...threads] as unknown as readonly GodThreadLike[],
  ),
): CabinsViewData {
  const byId = new Map(threads.map((t) => [threadKey(refOf(t)), t]));
  const bucketsByGod = new Map<
    GodId,
    Map<
      string,
      {
        members: EnvironmentThreadShell[];
        pinned: boolean;
        needsYou: boolean;
        working: boolean;
        time: string;
        pinOrderKey: string | null;
        waiting: ScopedThreadRef[];
      }
    >
  >();
  for (const god of GOD_IDS) bucketsByGod.set(god, new Map());

  for (const root of roots) {
    const ref = refOf(root);
    const god = resolveGodOfThread(
      root as unknown as GodThreadLike,
      godIndex,
    );
    const godMap = bucketsByGod.get(god)!;
    // Plain cabin-<god> threads sort individually so pinned and needs-you rows rise within the cabin.
    // Race and ordinary mission groups stay together under their own group header.
    const isGrouped = root.group != null && !isCabinGroupId(root.group.id);
    const blockKey = isGrouped ? `group:${root.group!.id}` : scopedThreadKey(ref);
    let block = godMap.get(blockKey);
    if (!block) {
      block = {
        members: [],
        pinned: false,
        needsYou: false,
        working: false,
        time: root.updatedAt,
        pinOrderKey: root.pinOrderKey ?? null,
        waiting: [],
      };
      godMap.set(blockKey, block);
    }
    block.members.push(root);
    if (root.pinnedAt != null) {
      block.pinned = true;
      const rootKey = root.pinOrderKey ?? null;
      if (rootKey !== null && (block.pinOrderKey === null || rootKey < block.pinOrderKey)) {
        block.pinOrderKey = rootKey;
      }
    }
    const visit = (t: EnvironmentThreadShell) => {
      if (t.updatedAt > block.time) block.time = t.updatedAt;
      if (resolveThreadAttention(t)) {
        block.needsYou = true;
        block.waiting.push(refOf(t));
      } else if (isThreadWorking(t)) {
        block.working = true;
      }
    };
    visit(root);
    for (const child of children.get(threadKey(ref)) ?? []) {
      const t = byId.get(threadKey(child));
      if (t && t.settledAt === null) visit(t);
    }
  }

  const sections: CabinSectionData[] = [];
  const allWaiting: ScopedThreadRef[] = [];

  for (const god of GOD_IDS) {
    const godMap = bucketsByGod.get(god)!;
    for (const [blockKey, block] of godMap) {
      if (
        !block.needsYou &&
        !block.working &&
        blockKey.startsWith("group:race-") &&
        isSidebarRaceFinishedUnpicked(blockKey.slice("group:".length), block.members)
      ) {
        block.needsYou = true;
        const first = block.members[0];
        if (first) block.waiting.push(refOf(first));
      }
    }
    const ordered = [...godMap.values()].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (!latest && a.needsYou !== b.needsYou) return a.needsYou ? -1 : 1;
      return b.time > a.time ? 1 : b.time < a.time ? -1 : 0;
    });
    let needYouCount = 0;
    let workingCount = 0;
    const sectionWaiting: ScopedThreadRef[] = [];
    for (const block of ordered) {
      if (block.needsYou) needYouCount += 1;
      else if (block.working) workingCount += 1;
      for (const ref of block.waiting) sectionWaiting.push(ref);
    }
    allWaiting.push(...sectionWaiting);
    sections.push({
      god,
      threads: ordered.flatMap((block) => block.members),
      count: ordered.length,
      needYouCount,
      workingCount,
      waiting: sectionWaiting,
    });
  }

  return { sections, waiting: allWaiting };
}

function cabinStatusLabel(
  section: Pick<CabinSectionData, "count" | "needYouCount" | "workingCount">,
) {
  if (section.needYouCount > 0) {
    return `${section.needYouCount} ${section.needYouCount === 1 ? "needs" : "need"} you`;
  }
  if (section.workingCount > 0) return `${section.workingCount} working`;
  if (section.count > 0) return `${section.count}`;
  return "Empty";
}

export function CabinHeading({
  section,
  folded,
  current,
  dragCollapsed,
  onOpenGod,
  onNewThread,
  onToggleFold,
}: {
  section: CabinSectionData;
  folded: boolean;
  current: boolean;
  dragCollapsed: boolean;
  onOpenGod: (god: GodId) => void;
  onNewThread: (god: GodId) => void;
  onToggleFold: (god: GodId) => void;
}) {
  const { god } = section;
  const name = GODS[god].name;
  const status = cabinStatusLabel(section);
  const color = GOD_ART[god].light;
  const isEmpty = section.count === 0;
  const expanded = !folded && !dragCollapsed;

  return (
    <li
      data-cabin-drop={god}
      data-cabin-heading=""
      style={{ "--cabin-color": color } as React.CSSProperties}
      className="mt-1.5 list-none first:mt-0.5"
    >
      <div
        data-cabin-heading-inner=""
        data-current={current ? "true" : undefined}
        className="group/cabin-heading flex min-h-8.5 items-center rounded-md pr-0.5 text-sm text-sidebar-foreground pointer-coarse:min-h-11"
      >
        <button
          type="button"
          data-sidebar-row={`cabin:${god}`}
          aria-current={current ? "page" : undefined}
          onClick={() => onOpenGod(god)}
          className="flex min-h-8.5 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 text-left font-medium outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11"
        >
          <GodFace god={god} size={22} />
          <span className="truncate">{name}</span>
        </button>
        <div data-cabin-end="">
          <span
            data-cabin-status=""
            aria-hidden={isEmpty || undefined}
            className={
              section.needYouCount > 0
                ? "pointer-events-none text-xs font-normal whitespace-nowrap text-warning-foreground tabular-nums"
                : "pointer-events-none text-xs font-normal whitespace-nowrap text-sidebar-muted-foreground tabular-nums"
            }
          >
            {status}
          </span>
          <button
            type="button"
            data-cabin-new=""
            aria-label={`New thread in ${name}'s cabin`}
            onClick={(event) => {
              event.stopPropagation();
              onNewThread(god);
            }}
            className="grid size-6.5 cursor-pointer place-items-center rounded-md text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:size-9"
          >
            <PlusIcon aria-hidden="true" className="size-3.5" />
          </button>
        </div>
        <button
          type="button"
          data-cabin-fold=""
          aria-expanded={expanded}
          aria-label={folded ? `Expand ${name}` : `Collapse ${name}`}
          onClick={(event) => {
            event.stopPropagation();
            onToggleFold(god);
          }}
          className="grid size-6.5 shrink-0 cursor-pointer place-items-center rounded-md text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:size-9"
        >
          <ChevronDownIcon
            aria-hidden="true"
            className={
              expanded
                ? "size-3 transition-transform duration-150"
                : "size-3 -rotate-90 transition-transform duration-150"
            }
          />
        </button>
      </div>
    </li>
  );
}

export function MeridianTabs({
  view,
  change,
  latest,
  toggleLatest,
  waitingCount,
  next,
}: {
  view: MeridianView;
  change: (view: MeridianView) => void;
  latest: boolean;
  toggleLatest: () => void;
  waitingCount: number;
  next: (() => void) | null;
}) {
  return (
    <>
      <div role="tablist" aria-label="Sidebar views" className="mt-2 grid grid-cols-2 gap-1">
        {spaces.map((key) => {
          const Icon = tabs[key];
          return (
            <button
              key={key}
              type="button"
              role="tab"
              data-sidebar-space={key}
              aria-selected={view === key}
              onClick={() => change(key)}
              className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md text-xs text-sidebar-muted-foreground capitalize outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-selected:bg-sidebar-row-selected aria-selected:text-sidebar-foreground"
            >
              <Icon className="size-3.5" />
              {key}
            </button>
          );
        })}
      </div>
      {view === "cabins" && (
        <div className="mt-2 flex items-center gap-1 text-xs">
          <button
            type="button"
            onClick={next ?? undefined}
            disabled={!next}
            className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-warning-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring enabled:hover:bg-sidebar-row-hover disabled:cursor-default disabled:text-sidebar-muted-foreground"
          >
            <CircleHelpIcon className="size-3.5" />
            Needs you <span className="tabular-nums">{waitingCount}</span>
          </button>
          <button
            type="button"
            aria-label={
              latest ? "Sort by latest, switch to by status" : "Sort by status, switch to latest"
            }
            onClick={toggleLatest}
            className="ml-auto flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-sidebar-muted-foreground outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="truncate">{latest ? "Latest" : "By status"}</span>
            <ArrowUpDownIcon aria-hidden="true" className="size-3 shrink-0" />
          </button>
        </div>
      )}
    </>
  );
}
