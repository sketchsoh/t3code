/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useEffect } from "react";
import {
  countSidebarFilters,
  resolveEnvHue,
  resolveThreadAttention,
  type SidebarForkFilter,
} from "./sidebarFork";

export interface SidebarFilterEnvOption {
  readonly id: string;
  readonly label: string;
}

function shortEnvLabel(label: string): string {
  const cleaned = label
    .replace(/^dern['’]s\s+/i, "")
    .replace(/\b(desktop|book\s*pro|macbook\s*pro|macbook)\b/gi, (m) =>
      /mac/i.test(m) ? "Mac" : "",
    )
    .replace(/\bserver\b/gi, "Srv")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || label;
}

export function ForkSidebarFilterBar({
  threads,
  activeFilter,
  onChangeFilter,
  environments,
  activeThreadKey,
  onJumpToThread,
}: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly activeFilter: SidebarForkFilter;
  readonly onChangeFilter: (next: SidebarForkFilter) => void;
  readonly environments: readonly SidebarFilterEnvOption[];
  readonly activeThreadKey: string | null;
  readonly onJumpToThread: (thread: EnvironmentThreadShell) => void;
}) {
  const counts = countSidebarFilters(threads);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers global Cmd/Ctrl+Shift+U jump-to-blocked and Shift+F clear-filter hotkeys
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditable =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT");

      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "u") {
        const blocked = threads.filter(
          (t) =>
            t.archivedAt === null &&
            t.settledAt === null &&
            resolveThreadAttention(t) !== null,
        );
        if (blocked.length === 0) return;
        event.preventDefault();
        const curIdx = blocked.findIndex(
          (t) => `${t.environmentId}:${t.id}` === activeThreadKey,
        );
        const next = blocked[(curIdx + 1) % blocked.length];
        if (next) onJumpToThread(next);
        return;
      }

      if (
        !isEditable &&
        event.shiftKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key === "F"
      ) {
        if (activeFilter !== "all") {
          event.preventDefault();
          onChangeFilter("all");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [threads, activeThreadKey, activeFilter, onChangeFilter, onJumpToThread]);

  return (
    <div
      data-fork-sidebar-filters="true"
      className="flex flex-nowrap items-center gap-1 overflow-x-auto px-3.5 pt-1.5 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      role="tablist"
      aria-label="Filter threads"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeFilter === "all"}
        data-fork-filter-tab={activeFilter === "all" ? "active" : "idle"}
        onClick={() => onChangeFilter("all")}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs whitespace-nowrap transition-colors"
      >
        All
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeFilter === "needs_you"}
        data-fork-filter-tab={activeFilter === "needs_you" ? "active" : "idle"}
        onClick={() => onChangeFilter(activeFilter === "needs_you" ? "all" : "needs_you")}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs whitespace-nowrap transition-colors"
      >
        Needs
        {counts.needsYou > 0 ? (
          <span className="font-mono text-3xs opacity-80 tabular-nums">{counts.needsYou}</span>
        ) : null}
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={activeFilter === "working"}
        data-fork-filter-tab={activeFilter === "working" ? "active" : "idle"}
        onClick={() => onChangeFilter(activeFilter === "working" ? "all" : "working")}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs whitespace-nowrap transition-colors"
      >
        Working
        {counts.working > 0 ? (
          <span className="font-mono text-3xs opacity-80 tabular-nums">{counts.working}</span>
        ) : null}
      </button>

      {counts.prs > 0 ? (
        <button
          type="button"
          role="tab"
          aria-selected={activeFilter === "prs"}
          data-fork-filter-tab={activeFilter === "prs" ? "active" : "idle"}
          onClick={() => onChangeFilter(activeFilter === "prs" ? "all" : "prs")}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs whitespace-nowrap transition-colors"
        >
          PRs
          <span className="font-mono text-3xs opacity-80 tabular-nums">{counts.prs}</span>
        </button>
      ) : null}

      {environments.length > 1
        ? environments.map((env) => {
            const key: SidebarForkFilter = `env:${env.id}`;
            const selected = activeFilter === key;
            const hue = resolveEnvHue(env.label);
            return (
              <button
                key={env.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-fork-filter-tab={selected ? "active" : "idle"}
                onClick={() => onChangeFilter(selected ? "all" : key)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs whitespace-nowrap transition-colors"
              >
                <span data-env-hue-dot={hue} className="size-1.5 rounded-full" />
                <span>{shortEnvLabel(env.label)}</span>
              </button>
            );
          })
        : null}
    </div>
  );
}
