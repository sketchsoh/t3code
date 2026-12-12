/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useLayoutEffect, useRef, type RefObject } from "react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import {
  ChevronDownIcon,
  CircleHelpIcon,
  FolderIcon,
  HistoryIcon,
  LoaderIcon,
  PinIcon,
} from "lucide-react";
import { visibleSpaceRows } from "./spaceNavigation";
import { isThreadWorking, resolveThreadAttention } from "./sidebarFork";

const tabs = { recent: HistoryIcon, pinned: PinIcon, projects: FolderIcon };
export type MeridianView = keyof typeof tabs;
const spaces = ["recent", "pinned", "projects"] as const;

export function useSpaceTransition(view: MeridianView, content: RefObject<HTMLDivElement | null>) {
  const previous = useRef(view);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animate only the newly mounted thread rows, leaving shared shelves stationary
  useLayoutEffect(() => {
    const delta = spaces.indexOf(view) - spaces.indexOf(previous.current);
    const direction = Math.abs(delta) > spaces.length / 2 ? -Math.sign(delta) : Math.sign(delta);
    previous.current = view;
    const pane = content.current;
    if (!direction || !pane || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    const rows = visibleSpaceRows(pane);
    const animations = rows.map((row) =>
      row.animate(
        [
          { translate: `${direction * 36}px 0`, opacity: 0.25 },
          { translate: "0 0", opacity: 1 },
        ],
        { duration: 190, easing: "cubic-bezier(.2,.8,.2,1)" },
      ),
    );
    return () => {
      for (const animation of animations) animation.cancel();
    };
  }, [view, content]);
}

const buckets = [
  { name: "Needs you", icon: CircleHelpIcon, tone: "text-warning-foreground" },
  { name: "Working", icon: LoaderIcon, tone: "text-info" },
  { name: "Recently finished", icon: HistoryIcon, tone: "text-sidebar-muted-foreground" },
] as const;
const refOf = (t: EnvironmentThreadShell) => scopeThreadRef(t.environmentId, t.id);

export function recentThreads(
  roots: readonly EnvironmentThreadShell[],
  threads: readonly EnvironmentThreadShell[],
  children: ReadonlyMap<string, readonly ScopedThreadRef[]>,
  latest: boolean,
  collapsed: ReadonlySet<number>,
) {
  const byId = new Map(threads.map((t) => [threadKey(refOf(t)), t]));
  const groups = new Map<
    string,
    { members: EnvironmentThreadShell[]; status: number; time: string; waiting: ScopedThreadRef[] }
  >();
  for (const root of roots) {
    const ref = refOf(root);
    const key = root.group ? "group:" + root.group.id : scopedThreadKey(ref);
    let block = groups.get(key);
    if (!block) {
      block = { members: [], status: 2, time: root.updatedAt, waiting: [] };
      groups.set(key, block);
    }
    block.members.push(root);
    const visit = (t: EnvironmentThreadShell) => {
      if (t.updatedAt > block.time) block.time = t.updatedAt;
      if (resolveThreadAttention(t)) {
        block.status = 0;
        block.waiting.push(refOf(t));
      } else if (isThreadWorking(t)) block.status = Math.min(1, block.status);
    };
    visit(root);
    for (const child of children.get(threadKey(ref)) ?? []) {
      const t = byId.get(threadKey(child));
      if (t && t.settledAt === null) visit(t);
    }
  }
  const ordered = [...groups.values()].sort(
    (a, b) => (latest ? 0 : a.status - b.status) || b.time.localeCompare(a.time),
  );
  const headings = new Map<string, { index: number; count: number }>();
  if (!latest) {
    for (const [index] of buckets.entries()) {
      const rows = ordered.filter((r) => r.status === index);
      const first = rows[0]?.members[0];
      if (first) headings.set(scopedThreadKey(refOf(first)), { index, count: rows.length });
    }
  }
  const hidden = new Set<string>();
  if (!latest)
    for (const block of ordered)
      if (collapsed.has(block.status))
        for (const t of block.members) hidden.add(scopedThreadKey(refOf(t)));
  return {
    hidden,
    threads: ordered.flatMap((r) => r.members),
    headings,
    waiting: ordered.flatMap((r) => r.waiting),
  };
}

export function RecentHeading({
  index,
  count,
  expanded,
  toggle,
}: {
  index: number;
  count: number;
  expanded: boolean;
  toggle: () => void;
}) {
  const bucket = buckets[index]!;
  return (
    <li className="mt-3 mb-1">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={toggle}
        className={
          "flex w-full rounded-md py-1 hover:bg-sidebar-row-hover items-center gap-2 px-2 text-xs font-medium " +
          bucket.tone
        }
      >
        <bucket.icon className="size-3.5" />
        {bucket.name}
        <span className="text-sidebar-muted-foreground">{count}</span>
        <ChevronDownIcon className={expanded ? "ml-auto size-3" : "ml-auto size-3 -rotate-90"} />
      </button>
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
      <div className="mt-2 grid grid-cols-3 gap-1">
        {spaces.map((key) => {
          const Icon = tabs[key];
          return (
            <button
              key={key}
              type="button"
              data-sidebar-space={key}
              aria-pressed={view === key}
              onClick={() => change(key)}
              className="flex h-8 items-center justify-center gap-1.5 rounded-md text-xs text-sidebar-muted-foreground capitalize hover:bg-sidebar-row-hover aria-pressed:bg-sidebar-row-selected aria-pressed:text-sidebar-foreground"
            >
              <Icon className="size-3.5" />
              {key}
            </button>
          );
        })}
      </div>
      {view === "recent" && (
        <div className="mt-2 flex items-center gap-1 text-xs">
          <button
            type="button"
            onClick={next ?? undefined}
            disabled={!next}
            className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-warning-foreground enabled:hover:bg-sidebar-row-hover disabled:text-sidebar-muted-foreground"
          >
            <CircleHelpIcon className="size-3.5" />
            Needs you <span className="tabular-nums">{waitingCount}</span>
          </button>
          <button
            type="button"
            onClick={toggleLatest}
            className="ml-auto flex min-w-0 items-center gap-1 rounded-md bg-sidebar-row-selected px-1.5 py-1 text-sidebar-muted-foreground hover:bg-sidebar-row-hover"
          >
            <span className="truncate">{latest ? "Latest" : "By status"}</span>
            <ChevronDownIcon className="size-3" />
          </button>
        </div>
      )}
    </>
  );
}
