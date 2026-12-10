/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useLayoutEffect, useRef, useState } from "react";

import { Menu, MenuItem, MenuItemDetail, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { observeResize } from "~/lib/observeResize";

import {
  countSidebarFilters,
  resolveEnvHue,
  type EnvHueKind,
  type SidebarForkFilter,
} from "./sidebarFork";
import { partitionSidebarFilterChips } from "./sidebarMissionState";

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

interface FilterChip {
  readonly id: SidebarForkFilter;
  readonly label: string;
  readonly priority: number;
  readonly count?: number;
  readonly hue?: EnvHueKind;
}

const CHIP_CLASS =
  "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent/70 hover:text-accent-foreground focus-visible:ring-1 focus-visible:ring-inset data-[fork-filter-tab=active]:bg-accent data-[fork-filter-tab=active]:text-accent-foreground";

function ChipLabel({ chip, inline }: { chip: FilterChip; inline?: boolean }) {
  return (
    <>
      {chip.hue && (
        <span
          aria-hidden="true"
          data-env-hue-dot={chip.hue}
          className="size-1.5 shrink-0 rounded-full data-[env-hue-dot=desktop]:bg-muted-foreground data-[env-hue-dot=mac]:bg-guest data-[env-hue-dot=remote]:bg-info"
        />
      )}
      <span
        className={
          inline && chip.hue
            ? "max-w-[max(2.5rem,calc(100cqi-8.5rem))] truncate"
            : "min-w-0 break-words"
        }
      >
        {chip.label}
      </span>
      {chip.count !== undefined &&
        (inline ? (
          <span
            className={
              chip.id === "needs_you"
                ? "font-mono text-3xs text-warning tabular-nums"
                : chip.id === "working"
                  ? "font-mono text-3xs text-info tabular-nums"
                  : "font-mono text-3xs opacity-80 tabular-nums"
            }
          >
            {chip.count}
          </span>
        ) : (
          <MenuItemDetail>{chip.count}</MenuItemDetail>
        ))}
    </>
  );
}

export function ForkSidebarFilterBar({
  threads,
  activeFilter,
  onChangeFilter,
  environments,
}: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly activeFilter: SidebarForkFilter;
  readonly onChangeFilter: (next: SidebarForkFilter) => void;
  readonly environments: readonly SidebarFilterEnvOption[];
}) {
  const { needsYou, working, prs } = countSidebarFilters(threads);
  const options: FilterChip[] = [{ id: "all", label: "All", priority: 0 }];
  if (needsYou > 0 || activeFilter === "needs_you") {
    options.push({ id: "needs_you", label: "Needs", count: needsYou, priority: 2 });
  }
  if (working > 0 || activeFilter === "working") {
    options.push({ id: "working", label: "Live", count: working, priority: 3 });
  }
  if (prs > 0 || activeFilter === "prs") {
    options.push({ id: "prs", label: "PRs", count: prs, priority: 4 });
  }
  environments.forEach((env, index) => {
    const id: SidebarForkFilter = `env:${env.id}`;
    if (environments.length > 1 || activeFilter === id) {
      options.push({
        id,
        label: shortEnvLabel(env.label),
        hue: resolveEnvHue(env.label),
        priority: 5 + index,
      });
    }
  });
  const chips = options.map((chip) =>
    chip.id !== "all" && chip.id === activeFilter ? { ...chip, priority: 1 } : chip,
  );

  const statusChips = chips.filter((chip) => !chip.id.startsWith("env:") || chip.id === activeFilter);
  const envOverflowChips = chips.filter((chip) => chip.id.startsWith("env:") && chip.id !== activeFilter);

  const rowRef = useRef<HTMLDivElement>(null);
  const sizingRowRef = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState({
    availableWidth: 0,
    gap: 0,
    widths: [] as readonly number[],
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronizes chip placement with browser layout
  useLayoutEffect(() => {
    const row = rowRef.current;
    const sizingRow = sizingRowRef.current;
    if (!row || !sizingRow) return;

    const measure = () => {
      const availableWidth = row.getBoundingClientRect().width;
      const gap = Number.parseFloat(getComputedStyle(sizingRow).columnGap) || 0;
      const widths = statusChips.map(
        (_, index) => sizingRow.children[index]?.getBoundingClientRect().width ?? 0,
      );
      widths.push(sizingRow.lastElementChild?.getBoundingClientRect().width ?? 0);
      setSizes((previous) =>
        previous.availableWidth === availableWidth &&
        previous.gap === gap &&
        previous.widths.length === widths.length &&
        widths.every((width, index) => width === previous.widths[index])
          ? previous
          : { availableWidth, gap, widths },
      );
    };

    measure();
    return observeResize([row, sizingRow], measure);
  }, [statusChips]);

  const overflowBtnWidth = (sizes.widths[statusChips.length] ?? 0) + sizes.gap;
  const effectiveAvailable =
    envOverflowChips.length > 0
      ? Math.max(0, sizes.availableWidth + sizes.gap - overflowBtnWidth)
      : sizes.availableWidth + sizes.gap;

  const partitioned = partitionSidebarFilterChips(
    statusChips.map((chip, index) => ({
      ...chip,
      widthEstimate: (sizes.widths[index] ?? 0) + sizes.gap,
    })),
    effectiveAvailable,
    envOverflowChips.length > 0 ? 0 : overflowBtnWidth,
  );
  const visible = partitioned.visible;
  const overflow = [...partitioned.overflow, ...envOverflowChips];

  return (
    <div data-fork-sidebar-filters="true" className="min-w-0 px-3.5 pt-1.5 pb-0.5">
      <div
        ref={rowRef}
        className="@container relative flex min-w-0 items-center gap-1 overflow-hidden"
      >
        <div role="tablist" aria-label="Filter threads" className="flex min-w-0 items-center gap-1">
          {visible.map((chip) => {
            const selected = activeFilter === chip.id;
            const button = (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-fork-filter-tab={selected ? "active" : "idle"}
                onClick={() => onChangeFilter(selected ? "all" : chip.id)}
                className={CHIP_CLASS}
              >
                <ChipLabel chip={chip} inline />
              </button>
            );
            return chip.hue ? (
              <Tooltip key={chip.id}>
                <TooltipTrigger render={button} />
                <TooltipPopup>{chip.label}</TooltipPopup>
              </Tooltip>
            ) : (
              button
            );
          })}
        </div>
        {overflow.length > 0 && (
          <Menu>
            <MenuTrigger
              aria-label={`More filters (+${overflow.length})`}
              render={
                <button
                  type="button"
                  data-fork-filter-tab="idle"
                  className={`${CHIP_CLASS} ms-auto tabular-nums`}
                />
              }
            >
              +{overflow.length}
            </MenuTrigger>
            <MenuPopup align="end">
              {overflow.map((chip) => (
                <MenuItem key={chip.id} onClick={() => onChangeFilter(chip.id)}>
                  <ChipLabel chip={chip} />
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none invisible absolute inset-0 overflow-hidden"
        >
          <div ref={sizingRowRef} className="flex w-max items-center gap-1">
            {statusChips.map((chip) => (
              <span
                key={chip.id}
                data-fork-filter-tab={activeFilter === chip.id ? "active" : "idle"}
                className={CHIP_CLASS}
              >
                <ChipLabel chip={chip} inline />
              </span>
            ))}
            <span data-fork-filter-tab="idle" className={`${CHIP_CLASS} tabular-nums`}>
              +{chips.length}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
