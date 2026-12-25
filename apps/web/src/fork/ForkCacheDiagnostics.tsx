/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import {
  ActivityIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  GaugeIcon,
  LayersIcon,
  ChevronsUpDownIcon,
  SearchIcon,
} from "lucide-react";
import { ContextWindowTooltip, useContextWindowLabel } from "../components/chat/ThreadDetailsUsage";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../components/ui/tooltip";
import { secondTick, toServerClock } from "@t3tools/client-runtime/clock";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { useFormattingLocale } from "../i18n/I18nProvider";
import { useEnvironmentThread } from "../state/threads";
import {
  cacheCauseLabel,
  computeExactContextBreakdown,
  computePromptCacheSummary,
  formatDurationShort,
  formatShortTokens,
  formatTokPerSec,
  turnOutputRate,
  generationTimeMs,
  formatTtlRemaining,
  type ContextItemCategory,
  type ContextThreadItemEntry,
  type ExactContextBreakdown,
  type PromptCacheSummary,
  type PromptCacheTurnPoint,
} from "./promptCache";

type InspectorTab = "tools" | "turns" | "items";
type ContextSegmentKey = "instructions" | "tools" | "conversation" | "free";

function toolToneFor(name: string): "blue" | "green" | "cyan" | "purple" | "amber" {
  const lower = name.toLowerCase();
  if (lower === "shell" || lower.includes("command")) return "blue";
  if (lower.includes("edit") || lower.includes("write") || lower.includes("file_change"))
    return "green";
  if (lower.includes("read") || lower.includes("search") || lower.includes("grep")) return "cyan";
  if (lower.includes("web") || lower.includes("fetch")) return "amber";
  return "purple";
}

function useAdaptiveNow(environmentId: EnvironmentId, warmUntilMs: number | null): number {
  const [now, setNow] = useState(() => toServerClock(environmentId, Date.now()));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ticks cache TTL countdown with 15s-to-1s transition
  useEffect(() => {
    if (warmUntilMs === null) return;
    let timer: number | undefined;
    const schedule = () => {
      const current = toServerClock(environmentId, Date.now());
      setNow(current);
      const remaining = warmUntilMs - current;
      if (remaining <= 0) return;
      const delay = remaining <= 65_000 ? 1000 : Math.min(15_000, remaining - 65_000);
      timer = window.setTimeout(schedule, Math.max(250, delay));
    };
    schedule();
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [environmentId, warmUntilMs]);
  return now;
}

function CacheTtlStatus({
  environmentId,
  summary,
}: {
  readonly environmentId: EnvironmentId;
  readonly summary: PromptCacheSummary;
}) {
  const now = useAdaptiveNow(environmentId, summary.warmUntilMs);
  const remainingMs = summary.warmUntilMs !== null ? summary.warmUntilMs - now : null;
  const ttlShare =
    remainingMs !== null && summary.ttlMs && summary.ttlMs > 0
      ? Math.max(0, Math.min(1, remainingMs / summary.ttlMs))
      : null;
  const isCold = remainingMs !== null && remainingMs <= 0;
  const cacheTone = isCold
    ? "cold"
    : remainingMs !== null && (remainingMs <= 60_000 || (ttlShare !== null && ttlShare < 0.15))
      ? "urgent"
      : ttlShare !== null && ttlShare < 0.5
        ? "warn"
        : "warm";
  const ttlLabel =
    summary.ttlMs === null
      ? null
      : summary.ttlMs >= 3_600_000
        ? "1h"
        : `${Math.round(summary.ttlMs / 60_000)}m`;

  return (
    <div
      data-fork-cache-status={cacheTone}
      className="flex flex-col gap-1 border-t border-border/35 pt-1.5 text-2xs tabular-nums"
    >
      {remainingMs !== null && (
        <div className="flex items-center gap-1 text-muted-foreground">
          <GaugeIcon className="size-3" />
          Prompt cache
          <span className="ml-auto">
            {isCold ? "Cold" : cacheTone === "warm" ? "Warm" : "Cooling"}
          </span>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        {ttlShare !== null ? (
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-foreground/12">
            <div
              data-fork-cache-bar={cacheTone}
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${Math.round(ttlShare * 100)}%` }}
            />
          </div>
        ) : (
          <div className="flex flex-1 items-center gap-1" aria-label="Per-turn cache history">
            {summary.turns.map((turn) => (
              <span
                key={turn.turnId}
                data-fork-spark-bar={turn.kind}
                className="h-1.5 flex-1 rounded-full"
              />
            ))}
          </div>
        )}
        <span data-fork-cache-ttl={cacheTone} className="shrink-0 font-mono">
          {remainingMs === null
            ? summary.missCount > 0
              ? `${summary.missCount} ${summary.missCount === 1 ? "miss" : "misses"}`
              : "0 misses"
            : isCold
              ? `cold · ~${formatShortTokens(summary.recacheIfColdTokens ?? 0)}`
              : `${formatTtlRemaining(remainingMs)}${ttlLabel ? `/${ttlLabel}` : ""}`}
        </span>
      </div>

      {summary.lastMiss ? (
        <span data-fork-miss-note="true" className="truncate font-mono">
          Last miss: {cacheCauseLabel(summary.lastMiss.cause)} (+
          {formatShortTokens(summary.lastMiss.recachedTokens)})
        </span>
      ) : null}
    </div>
  );
}

function CurrentTurnRate({
  environmentId,
  startedAt,
  waits,
  tokens,
}: {
  environmentId: EnvironmentId;
  startedAt: number;
  waits: Parameters<typeof generationTimeMs>[2];
  tokens: number;
}) {
  const now = useSyncExternalStore(secondTick.subscribe, secondTick.getSnapshot);
  const elapsed = generationTimeMs(startedAt, toServerClock(environmentId, now), waits);
  return (
    <>
      {formatTokPerSec(elapsed >= 1000 ? turnOutputRate(tokens, elapsed) : null).replace(
        " tok/s",
        "",
      )}
    </>
  );
}

function TurnGrowthChart({
  turns,
  maxTokens,
  selectedTurnId,
  onSelectTurn,
}: {
  readonly turns: readonly PromptCacheTurnPoint[];
  readonly maxTokens: number | null;
  readonly selectedTurnId: string | null;
  readonly onSelectTurn: (turnId: string) => void;
}) {
  const [hoveredTurnId, setHoveredTurnId] = useState<string | null>(null);
  if (turns.length === 0) return null;

  const peakIn = Math.max(
    1,
    ...turns.map((t) => t.inputTokens ?? 0),
    maxTokens ? Math.round(maxTokens * 0.2) : 0,
  );
  const activeTurn =
    turns.find((t) => t.turnId === (hoveredTurnId ?? selectedTurnId)) ?? turns.at(-1) ?? null;

  return (
    <div data-fork-insp-chart="true" className="flex flex-col gap-2 rounded-lg p-3">
      <div className="flex items-center justify-between gap-2 text-2xs tabular-nums">
        <span className="font-medium text-foreground/90">
          Context growth &amp; cache timeline ({turns.length} turns)
        </span>
        {activeTurn ? (
          <span className="font-mono text-muted-foreground">
            #{activeTurn.index} ·{" "}
            {activeTurn.inputTokens !== null ? formatShortTokens(activeTurn.inputTokens) : "--"} in
            {" · "}
            {activeTurn.hitRatio !== null
              ? `${Math.round(activeTurn.hitRatio * 100)}% hit`
              : "no cache"}
            {activeTurn.tokensPerSec !== null
              ? ` · ${formatTokPerSec(activeTurn.tokensPerSec)}`
              : ""}
          </span>
        ) : null}
      </div>

      <div className="flex h-16 items-end gap-1 pt-1" onMouseLeave={() => setHoveredTurnId(null)}>
        {turns.map((turn) => {
          const heightPct = Math.max(8, Math.round(((turn.inputTokens ?? 0) / peakIn) * 100));
          const isSelected = turn.turnId === selectedTurnId;
          const isHovered = turn.turnId === hoveredTurnId;
          return (
            <button
              key={turn.turnId}
              type="button"
              onMouseEnter={() => setHoveredTurnId(turn.turnId)}
              onClick={() => onSelectTurn(turn.turnId)}
              data-fork-chart-bar={turn.kind}
              data-fork-chart-active={isSelected || isHovered ? "true" : "false"}
              className="flex h-full flex-1 cursor-pointer items-end rounded-xs transition-opacity"
              aria-label={`Turn ${turn.index}`}
            >
              <span
                data-fork-spark-bar={turn.kind}
                className="w-full rounded-t-xs transition-all duration-150"
                style={{ height: `${heightPct}%` }}
              />
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between text-3xs text-muted-foreground tabular-nums">
        <span>Turn 1</span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span data-fork-spark-bar="hit" className="size-1.5 rounded-full" />
            Hit
          </span>
          <span className="inline-flex items-center gap-1">
            <span data-fork-spark-bar="miss" className="size-1.5 rounded-full" />
            Miss
          </span>
          <span className="inline-flex items-center gap-1">
            <span data-fork-spark-bar="rebuild" className="size-1.5 rounded-full" />
            Compaction
          </span>
        </div>
        <span>Turn {turns.length}</span>
      </div>
    </div>
  );
}

export function ContextWindowHeading({
  usage,
  totalTokens,
  maxTokens,
  onClick,
}: {
  readonly usage: ContextWindowSnapshot;
  readonly totalTokens: number;
  readonly maxTokens: number | null;
  readonly onClick: () => void;
}) {
  const label = useContextWindowLabel({ usage });
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            onClick={onClick}
            className="flex items-center gap-1 px-4 text-2xs text-muted-foreground hover:text-foreground"
          />
        }
      >
        <span className="mr-auto font-semibold tracking-wider uppercase">Context window</span>
        <span className="tabular-nums">
          {formatShortTokens(totalTokens)}
          {maxTokens ? ` / ${formatShortTokens(maxTokens)}` : " tok"}
        </span>
        <ChevronRightIcon className="size-3" />
      </TooltipTrigger>
      <TooltipPopup side="left" sideOffset={12} describesTrigger={false}>
        <ContextWindowTooltip usage={usage} />
      </TooltipPopup>
    </Tooltip>
  );
}

function ContextBreakdownCard({
  breakdown,
  usage,
  onOpenInspector,
}: {
  readonly breakdown: ExactContextBreakdown;
  readonly usage: ContextWindowSnapshot;
  readonly onOpenInspector: (
    tab: InspectorTab,
    initialFilter?: "all" | ContextItemCategory,
  ) => void;
}) {
  const [hoveredSeg, setHoveredSeg] = useState<ContextSegmentKey | null>(null);
  const usedPct =
    breakdown.maxTokens !== null
      ? Math.round(Math.min(100, (breakdown.totalTokens / breakdown.maxTokens) * 100))
      : null;

  return (
    <div data-fork-ctx-card="true" className="flex flex-col gap-2 py-2.5">
      <ContextWindowHeading
        usage={usage}
        totalTokens={breakdown.totalTokens}
        maxTokens={breakdown.maxTokens}
        onClick={() => onOpenInspector("tools")}
      />
      <div className="flex items-center pl-4">
        <button
          type="button"
          aria-label="Inspect context window"
          onClick={() => onOpenInspector("tools")}
          className="relative grid size-16 shrink-0 place-items-center rounded-full text-sm font-semibold tabular-nums hover:bg-foreground/5"
        >
          <svg
            aria-hidden="true"
            className="absolute inset-0 size-full -rotate-90"
            viewBox="0 0 64 64"
            fill="none"
            stroke="currentColor"
            strokeWidth="5"
          >
            <circle cx="32" cy="32" r="28" className="text-foreground/12" />
            {usedPct !== null && (
              <circle
                cx="32"
                cy="32"
                r="28"
                pathLength="100"
                strokeDasharray={`${usedPct} 100`}
                strokeLinecap="round"
                className={usedPct >= 90 ? "text-warning-foreground" : "text-info"}
              />
            )}
          </svg>
          {usedPct === null ? "?" : `${usedPct}%`}
        </button>
        {/* Unobfuscated Category Rows: box at 8px (mx-2), padding 8px (px-2) -> text sits at exact 16px */}
        <div
          className="flex min-w-0 flex-1 flex-col gap-0.5 text-2xs tabular-nums"
          onMouseLeave={() => setHoveredSeg(null)}
        >
          <button
            type="button"
            onMouseEnter={() => setHoveredSeg("instructions")}
            onClick={() => onOpenInspector("items")}
            className="mx-2 flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-foreground/6"
          >
            <span className="flex min-w-0 items-center gap-2 text-foreground/90">
              <span data-fork-swatch="instructions" className="size-1.5 shrink-0 rounded-full" />
              <span className="truncate">Instructions</span>
            </span>
            <span className="shrink-0 font-mono text-foreground/85">
              {formatShortTokens(breakdown.instructionsTokens)}
            </span>
          </button>

          <button
            type="button"
            onMouseEnter={() => setHoveredSeg("tools")}
            onClick={() => onOpenInspector("tools")}
            className="mx-2 flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-foreground/6"
          >
            <span className="flex min-w-0 items-center gap-2 text-foreground/90">
              <span data-fork-swatch="tools" className="size-1.5 shrink-0 rounded-full" />
              <span className="truncate">Tools &amp; outputs</span>
            </span>
            <span className="shrink-0 font-mono text-foreground/85">
              {formatShortTokens(breakdown.toolsTokens)}
            </span>
          </button>

          <button
            type="button"
            onMouseEnter={() => setHoveredSeg("conversation")}
            onClick={() => onOpenInspector("items", "user")}
            className="mx-2 flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-foreground/6"
          >
            <span className="flex min-w-0 items-center gap-2 text-foreground/90">
              <span data-fork-swatch="conversation" className="size-1.5 shrink-0 rounded-full" />
              <span className="truncate">Conversation</span>
            </span>
            <span className="shrink-0 font-mono text-foreground/85">
              {formatShortTokens(breakdown.conversationTokens)}
            </span>
          </button>

          {breakdown.maxTokens !== null ? (
            <div
              onMouseEnter={() => setHoveredSeg("free")}
              className="mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-1 text-muted-foreground transition-colors hover:bg-foreground/4"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span data-fork-swatch="free" className="size-1.5 shrink-0 rounded-full" />
                <span className="truncate">Free</span>
              </span>
              <span className="shrink-0 font-mono">{formatShortTokens(breakdown.freeTokens)}</span>
            </div>
          ) : null}
        </div>
      </div>
      {/* Live Hover Detail Strip (Unobfuscated Breakdown) */}
      {hoveredSeg !== null ? (
        <div
          data-fork-hover-card="true"
          className="mx-4 flex flex-col gap-1 px-2.5 py-2 text-2xs text-muted-foreground"
        >
          {hoveredSeg === "instructions" ? (
            <>
              <span className="font-medium text-foreground/90">
                System prompt, rules, skills &amp; MCP schemas
              </span>
              <span className="tabular-nums">
                {breakdown.turn1BaselineTokens !== null
                  ? `Turn 1 measured baseline: ~${formatShortTokens(breakdown.turn1BaselineTokens)} tokens`
                  : "Derived from provider input minus active messages and tools"}
              </span>
            </>
          ) : null}

          {hoveredSeg === "tools" ? (
            breakdown.toolGroups.length > 0 ? (
              <>
                <span className="font-medium text-foreground/90">
                  Top tools in context ({breakdown.toolGroups.length} unique)
                </span>
                <div className="flex flex-col gap-0.5 tabular-nums">
                  {breakdown.toolGroups.slice(0, 5).map((grp) => (
                    <div key={grp.name} className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-foreground/85">
                        {grp.name} <span className="text-muted-foreground">×{grp.count}</span>
                      </span>
                      <span className="shrink-0 font-mono">
                        ~{formatShortTokens(grp.estTokens)}
                      </span>
                    </div>
                  ))}
                  {breakdown.toolGroups.length > 5 ? (
                    <span className="opacity-75">
                      +{breakdown.toolGroups.length - 5} more (click to inspect)
                    </span>
                  ) : null}
                </div>
              </>
            ) : (
              <span>No tool calls in the current window yet.</span>
            )
          ) : null}

          {hoveredSeg === "conversation" ? (
            <div className="flex flex-col gap-0.5 tabular-nums">
              <span className="font-medium text-foreground/90">Active messages</span>
              <div className="flex items-center justify-between">
                <span>User ({breakdown.userMessages})</span>
                <span className="font-mono text-foreground/85">
                  ~{formatShortTokens(breakdown.userTokens)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Assistant ({breakdown.assistantMessages})</span>
                <span className="font-mono text-foreground/85">
                  ~{formatShortTokens(breakdown.assistantTokens)}
                </span>
              </div>
              {breakdown.reasoningEstTokens > 0 ? (
                <div className="flex items-center justify-between">
                  <span>Reasoning</span>
                  <span className="font-mono text-foreground/85">
                    ~{formatShortTokens(breakdown.reasoningEstTokens)}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}

          {hoveredSeg === "free" ? (
            <div className="flex flex-col gap-0.5 tabular-nums">
              <span className="font-medium text-foreground/90">Remaining capacity</span>
              <span>{formatShortTokens(breakdown.freeTokens)} tokens left before hard limit</span>
              {breakdown.autoCompactThreshold !== null ? (
                <span>
                  {formatShortTokens(
                    Math.max(0, breakdown.autoCompactThreshold - breakdown.totalTokens),
                  )}{" "}
                  before auto-compact ({formatShortTokens(breakdown.autoCompactThreshold)})
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ContextInspectorDialog({
  providerInstanceId,
  threadTitle,
  usage,
  summary,
  breakdown,
  cacheHitPct,
  peakSpeed,
  initialTab,
  initialItemFilter,
  onClose,
}: {
  readonly providerInstanceId: string;
  readonly threadTitle: string;
  readonly usage: ContextWindowSnapshot;
  readonly summary: PromptCacheSummary;
  readonly breakdown: ExactContextBreakdown;
  readonly cacheHitPct: number | null;
  readonly peakSpeed: number | null;
  readonly initialTab: InspectorTab;
  readonly initialItemFilter: "all" | ContextItemCategory;
  readonly onClose: () => void;
}) {
  const locale = useFormattingLocale();
  const [activeTab, setActiveTab] = useState<InspectorTab>(initialTab);
  const [itemFilter, setItemFilter] = useState<"all" | ContextItemCategory>(initialItemFilter);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedToolGroup, setSelectedToolGroup] = useState<string | null>(null);
  const [sortBySize, setSortBySize] = useState(true);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears clipboard badge timer on unmount
  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const denom = breakdown.maxTokens ?? Math.max(1, breakdown.totalTokens);
  const pct = (n: number) => `${Math.max(0, Math.min(100, (n / denom) * 100)).toFixed(2)}%`;
  const usedPct =
    breakdown.maxTokens !== null
      ? Math.round(Math.min(100, (breakdown.totalTokens / breakdown.maxTokens) * 100))
      : null;
  const compactTick =
    breakdown.maxTokens &&
    breakdown.autoCompactThreshold &&
    breakdown.autoCompactThreshold < breakdown.maxTokens
      ? `${((breakdown.autoCompactThreshold / breakdown.maxTokens) * 100).toFixed(1)}%`
      : null;

  const changeTab = (tab: InspectorTab) => {
    setActiveTab(tab);
    setSearchQuery("");
    setSelectedTurnId(null);
    setSelectedToolGroup(null);
    setItemFilter("all");
  };

  const copyText = async (id: string, text: string) => {
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1400);
    } catch {
      // Clipboard write denied or unavailable
    }
  };

  const copySnapshotJson = () => {
    const payload = {
      context: {
        usedTokens: breakdown.totalTokens,
        maxTokens: breakdown.maxTokens,
        instructionsTokens: breakdown.instructionsTokens,
        toolsTokens: breakdown.toolsTokens,
        conversationTokens: breakdown.conversationTokens,
        freeTokens: breakdown.freeTokens,
      },
      tokenUsage: {
        cumulativeTotalTokens: summary.cumulativeTotalTokens,
        cacheHitPct: cacheHitPct !== null ? Number(cacheHitPct.toFixed(2)) : null,
        cachedRead: summary.cumulativeCachedRead,
        uncachedInput: summary.cumulativeUncachedInput,
        cacheWrite: summary.cumulativeCacheWrite,
        output: summary.cumulativeOutput,
        reasoning: summary.cumulativeReasoning,
        missCount: summary.missCount,
        avgSpeedTokPerSec: summary.avgSpeedTokPerSec,
        peakSpeedTokPerSec: peakSpeed,
      },
      tools: breakdown.toolGroups,
    };
    void copyText("snapshot", JSON.stringify(payload, null, 2));
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const itemsByToolGroup = new Map<string, ContextThreadItemEntry[]>();
  const latestByTool = new Map<string, number>();
  for (const item of breakdown.items) {
    if (!item.toolGroup) continue;
    const list = itemsByToolGroup.get(item.toolGroup);
    if (list) list.push(item);
    else itemsByToolGroup.set(item.toolGroup, [item]);
    latestByTool.set(item.toolGroup, Math.max(item.index, latestByTool.get(item.toolGroup) ?? 0));
  }

  const matchesTool = (item: ContextThreadItemEntry) =>
    item.title.toLowerCase().includes(normalizedQuery) ||
    (item.detail?.toLowerCase().includes(normalizedQuery) ?? false);

  const filteredToolGroups = breakdown.toolGroups
    .filter((grp) => {
      if (!normalizedQuery || grp.name.toLowerCase().includes(normalizedQuery)) return true;
      const groupItems = itemsByToolGroup.get(grp.name);
      return groupItems ? groupItems.some(matchesTool) : false;
    })
    .toSorted((a, b) =>
      sortBySize
        ? b.estTokens - a.estTokens
        : (latestByTool.get(b.name) ?? 0) - (latestByTool.get(a.name) ?? 0),
    );

  const filteredItems = (
    itemFilter === "all"
      ? breakdown.items
      : breakdown.items.filter((it) => it.category === itemFilter)
  )
    .filter((it) =>
      normalizedQuery
        ? it.title.toLowerCase().includes(normalizedQuery) ||
          it.typeLabel.toLowerCase().includes(normalizedQuery) ||
          (it.detail?.toLowerCase().includes(normalizedQuery) ?? false)
        : true,
    )
    .toSorted((a, b) => (sortBySize ? b.estTokens - a.estTokens : b.index - a.index));

  let maxItemTokens = 1;
  for (const it of filteredItems) {
    if (it.estTokens > maxItemTokens) maxItemTokens = it.estTokens;
  }

  const toolCallsForGroup = selectedToolGroup
    ? (itemsByToolGroup.get(selectedToolGroup) ?? []).filter(
        (it) =>
          !normalizedQuery ||
          selectedToolGroup.toLowerCase().includes(normalizedQuery) ||
          matchesTool(it),
      )
    : [];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="flex h-[min(50rem,calc(100dvh-2*var(--workspace-topbar-height)))] max-w-2xl flex-col">
        <DialogHeader>
          <div className="flex items-start justify-between gap-4 pr-6">
            <DialogTitle>
              <span className="flex items-center gap-2">
                <LayersIcon className="size-4 text-info" />
                Context window
              </span>
            </DialogTitle>
            <button
              type="button"
              onClick={copySnapshotJson}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-2xs font-medium transition-colors"
            >
              {copiedId === "snapshot" ? (
                <>
                  <CheckIcon className="size-3" />
                  Copied JSON
                </>
              ) : (
                <>
                  <CopyIcon className="size-3" />
                  Copy JSON
                </>
              )}
            </button>
          </div>
        </DialogHeader>

        <div data-slot="dialog-panel" className="flex min-h-0 flex-1 flex-col gap-3.5 px-6 pb-6">
          <div className="flex shrink-0 flex-col gap-2.5 tabular-nums">
            <DialogDescription>
              <span className="flex items-center gap-2 text-xs">
                <span className="min-w-0 flex-1 truncate">
                  {providerInstanceId} · {threadTitle}
                </span>
                <time dateTime={usage.updatedAt} className="shrink-0">
                  {new Date(usage.updatedAt).toLocaleTimeString(locale, {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </span>
            </DialogDescription>
            <div className="flex items-baseline gap-2">
              <strong className="text-2xl font-semibold">
                {breakdown.totalTokens.toLocaleString(locale)}
              </strong>
              <span className="text-xs text-muted-foreground">
                {breakdown.maxTokens
                  ? `of ${breakdown.maxTokens.toLocaleString(locale)} tokens`
                  : "tokens"}
              </span>
              {usedPct !== null && (
                <span className="ml-auto text-sm font-medium">{usedPct}% used</span>
              )}
            </div>
            <div className="relative">
              <div className="flex h-2 w-full gap-px overflow-hidden rounded-full bg-foreground/12">
                <div
                  data-fork-seg="instructions"
                  className="bg-muted-foreground"
                  style={{ width: pct(breakdown.instructionsTokens) }}
                />
                <div
                  data-fork-seg="tools"
                  className="bg-info"
                  style={{ width: pct(breakdown.toolsTokens) }}
                />
                <div
                  data-fork-seg="conversation"
                  className="bg-success"
                  style={{ width: pct(breakdown.conversationTokens) }}
                />
              </div>
              {compactTick ? (
                <div
                  className="pointer-events-none absolute -top-0.5 -bottom-0.5 w-px bg-foreground/70"
                  style={{ left: compactTick }}
                />
              ) : null}
            </div>

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {breakdown.maxTokens
                  ? `${breakdown.freeTokens.toLocaleString(locale)} free`
                  : "Capacity unavailable"}
              </span>
              <span>
                {compactTick && breakdown.autoCompactThreshold
                  ? `Auto-compact at ${breakdown.autoCompactThreshold.toLocaleString(locale)}`
                  : null}
              </span>
            </div>
            {compactTick && breakdown.autoCompactThreshold ? (
              <div className="flex items-center gap-2 rounded-lg bg-info/10 px-3 py-2.5 text-xs text-info-foreground [@media(max-height:560px)]:hidden">
                <GaugeIcon className="size-4" />
                <span>
                  <strong>
                    {Math.max(
                      0,
                      breakdown.autoCompactThreshold - breakdown.totalTokens,
                    ).toLocaleString(locale)}{" "}
                    tokens
                  </strong>{" "}
                  before auto-compaction
                </span>
              </div>
            ) : null}
            <div className="flex flex-col gap-2.5 py-1 text-xs [@media(max-height:680px)]:hidden">
              <div className="flex justify-between text-muted-foreground">
                <span className="text-2xs font-semibold tracking-wider uppercase">
                  Estimated breakdown
                </span>
                Share of used context
              </div>
              {(
                [
                  ["Instructions & schemas", breakdown.instructionsTokens, "bg-muted-foreground"],
                  ["Tools & outputs", breakdown.toolsTokens, "bg-info"],
                  ["Conversation", breakdown.conversationTokens, "bg-success"],
                ] as const
              ).map(([label, size, color]) => {
                const percent = (100 * size) / Math.max(1, breakdown.totalTokens);
                return (
                  <div
                    key={label}
                    className="grid grid-cols-[minmax(0,10rem)_1fr_4rem_3rem] items-center gap-3"
                  >
                    <span className="flex items-center gap-2">
                      <span className={`size-2 rounded-full ${color}`} />
                      {label}
                    </span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
                      <span
                        className={`block h-full rounded-full ${color}`}
                        style={{ width: `${percent}%` }}
                      />
                    </span>
                    <span className="text-right font-mono">{size.toLocaleString(locale)}</span>
                    <span className="text-right text-muted-foreground">{percent.toFixed(1)}%</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-2 pt-1">
            <div className="flex gap-1 overflow-x-auto">
              {(["tools", "turns", "items"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={activeTab === tab}
                  data-fork-filter-tab={activeTab === tab ? "active" : "idle"}
                  onClick={() => changeTab(tab)}
                  className="shrink-0 rounded-md px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground aria-pressed:bg-foreground/10 aria-pressed:text-foreground"
                >
                  {tab === "tools"
                    ? `Tools · ${breakdown.toolCalls}`
                    : tab === "turns"
                      ? `Turns & cache · ${summary.allTurns.length}`
                      : "All items"}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md bg-foreground/5 px-3 text-muted-foreground">
                <SearchIcon className="size-3.5 shrink-0" />
                <input
                  aria-label="Search context"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    activeTab === "turns"
                      ? "Search turns"
                      : activeTab === "tools"
                        ? "Search tools or files"
                        : "Search context items"
                  }
                  className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => setSortBySize((v) => !v)}
                className="flex w-28 shrink-0 items-center justify-center gap-1 rounded-md py-1.5 text-xs text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
              >
                <ChevronsUpDownIcon className="size-3.5" />
                {sortBySize ? "Largest first" : "Newest first"}
              </button>
            </div>
          </div>
          {/* Fixed-height tab viewport so switching tabs never shifts header or buttons */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Tab 1: Tools Breakdown with Proportional Fill Bars */}
            {activeTab === "tools" ? (
              <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-1 text-xs">
                {filteredToolGroups.length === 0 ? (
                  <div className="py-6 text-center text-muted-foreground">
                    No matching tool calls in this context window.
                  </div>
                ) : (
                  filteredToolGroups.map((grp) => {
                    const isExpanded = selectedToolGroup === grp.name;
                    const sharePct =
                      breakdown.toolsTokens > 0
                        ? Math.min(100, Math.round((grp.estTokens / breakdown.toolsTokens) * 100))
                        : 0;
                    const tone = toolToneFor(grp.name);
                    return (
                      <div key={grp.name} className="shrink-0 overflow-hidden rounded-lg">
                        <button
                          type="button"
                          onClick={() => setSelectedToolGroup(isExpanded ? null : grp.name)}
                          className="relative flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-foreground/5"
                        >
                          {/* Proportional background share bar */}
                          <span
                            data-fork-insp-fill={tone}
                            aria-hidden
                            className="pointer-events-none absolute bottom-0 left-0 h-0.5"
                            style={{ width: `${Math.max(2, sharePct)}%` }}
                          />
                          <div className="relative flex min-w-0 items-center gap-2">
                            <ChevronRightIcon
                              className={`size-3 shrink-0 text-muted-foreground transition-transform ${
                                isExpanded ? "rotate-90" : ""
                              }`}
                            />
                            <span
                              data-fork-ws-monogram={tone}
                              className="size-2 shrink-0 rounded-full"
                            />
                            <span className="truncate font-mono font-medium text-foreground">
                              {grp.name}
                            </span>
                            <span className="shrink-0 rounded-sm bg-foreground/8 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
                              ×{grp.count}
                            </span>
                          </div>
                          <div className="relative flex shrink-0 items-center gap-2.5 font-mono text-2xs text-muted-foreground tabular-nums">
                            <span className="text-foreground/85">
                              ~{formatShortTokens(grp.estTokens)}
                            </span>
                            <span className="w-8 text-right opacity-75">{sharePct}%</span>
                          </div>
                        </button>

                        {isExpanded ? (
                          <div className="flex flex-col gap-1 px-2.5 py-2">
                            {toolCallsForGroup
                              .toSorted((a, b) =>
                                sortBySize ? b.estTokens - a.estTokens : b.index - a.index,
                              )
                              .slice(0, 40)
                              .map((call) => {
                                const text = call.detail || call.title;
                                return (
                                  <div
                                    key={call.id}
                                    className="group/call flex items-center justify-between gap-2 rounded-sm bg-foreground/3 px-2 py-1 text-2xs"
                                  >
                                    <span className="min-w-0 truncate font-mono text-foreground/85">
                                      {text}
                                    </span>
                                    <div className="flex shrink-0 items-center gap-2">
                                      <span className="font-mono text-muted-foreground tabular-nums">
                                        {call.omitted
                                          ? "trimmed"
                                          : `~${formatShortTokens(call.estTokens)}`}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => void copyText(call.id, text)}
                                        className="cursor-pointer rounded-sm p-0.5 text-muted-foreground opacity-60 transition-opacity hover:text-foreground group-hover/call:opacity-100"
                                        aria-label="Copy call detail"
                                      >
                                        {copiedId === call.id ? (
                                          <CheckIcon className="size-3" />
                                        ) : (
                                          <CopyIcon className="size-3" />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            ) : null}

            {/* Tab 2: Turns & Cache with Visual Growth Timeline */}
            {activeTab === "turns" ? (
              <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
                <TurnGrowthChart
                  turns={summary.allTurns}
                  maxTokens={breakdown.maxTokens}
                  selectedTurnId={selectedTurnId}
                  onSelectTurn={(id) => setSelectedTurnId((prev) => (prev === id ? null : id))}
                />

                <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1 text-xs">
                  {summary.allTurns
                    .filter((turn) =>
                      normalizedQuery
                        ? (turn.model?.toLowerCase().includes(normalizedQuery) ?? false) ||
                          cacheCauseLabel(turn.cause).toLowerCase().includes(normalizedQuery) ||
                          `#${turn.index}`.includes(normalizedQuery)
                        : true,
                    )
                    .toSorted((a, b) =>
                      sortBySize ? (b.inputTokens ?? 0) - (a.inputTokens ?? 0) : b.index - a.index,
                    )
                    .map((turn) => {
                      const expanded = selectedTurnId === turn.turnId;
                      return (
                        <div key={turn.turnId} className="shrink-0 overflow-hidden rounded-lg">
                          <button
                            type="button"
                            onClick={() => setSelectedTurnId(expanded ? null : turn.turnId)}
                            className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-foreground/5"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                data-fork-spark-bar={turn.kind}
                                className="size-2 shrink-0 rounded-full"
                              />
                              <span className="font-mono text-2xs text-muted-foreground tabular-nums">
                                #{turn.index}
                              </span>
                              <span className="truncate font-medium text-foreground">
                                {turn.model ?? "Model"}
                              </span>
                              {turn.kind === "miss" ? (
                                <span data-fork-miss-note="true" className="font-mono text-2xs">
                                  miss: {cacheCauseLabel(turn.cause)} (+
                                  {formatShortTokens(turn.recachedTokens)})
                                </span>
                              ) : turn.kind === "rebuild" ? (
                                <span className="font-mono text-2xs text-muted-foreground">
                                  compaction
                                </span>
                              ) : null}
                            </div>
                            <div className="flex shrink-0 items-center gap-3 font-mono text-2xs text-muted-foreground tabular-nums">
                              <span>
                                {turn.hitRatio !== null
                                  ? `${Math.round(turn.hitRatio * 100)}%`
                                  : "--"}
                              </span>
                              <span>{formatTokPerSec(turn.tokensPerSec)}</span>
                              <span>{formatDurationShort(turn.durationMs)}</span>
                            </div>
                          </button>

                          {expanded ? (
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 px-3 py-2 font-mono text-2xs text-muted-foreground tabular-nums sm:grid-cols-4">
                              <div>
                                <span className="block opacity-70">Input</span>
                                <span className="text-foreground">
                                  {turn.inputTokens !== null
                                    ? turn.inputTokens.toLocaleString(locale)
                                    : "--"}
                                </span>
                              </div>
                              <div>
                                <span className="block opacity-70">Cached read</span>
                                <span className="text-foreground">
                                  {turn.cachedTokens !== null
                                    ? turn.cachedTokens.toLocaleString(locale)
                                    : "--"}
                                </span>
                              </div>
                              <div>
                                <span className="block opacity-70">Cache write</span>
                                <span className="text-foreground">
                                  {turn.cacheCreationTokens !== null
                                    ? turn.cacheCreationTokens.toLocaleString(locale)
                                    : "--"}
                                </span>
                              </div>
                              <div>
                                <span className="block opacity-70">Output / Reason</span>
                                <span className="text-foreground">
                                  {turn.outputTokens !== null
                                    ? turn.outputTokens.toLocaleString(locale)
                                    : 0}
                                  {turn.reasoningTokens
                                    ? ` / ${turn.reasoningTokens.toLocaleString(locale)}`
                                    : ""}
                                </span>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                </div>
              </div>
            ) : null}

            {/* Tab 3: All Items with Proportional Size Bars */}
            {activeTab === "items" ? (
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        ["all", `All (${breakdown.items.length})`],
                        ["user", `User (${breakdown.userMessages})`],
                        ["assistant", `Assistant (${breakdown.assistantMessages})`],
                        ["command", `Shell (${breakdown.commands})`],
                        ["file_edit", `Edits (${breakdown.fileEdits})`],
                        [
                          "tool",
                          `Tools (${Math.max(0, breakdown.toolCalls - breakdown.commands - breakdown.fileEdits)})`,
                        ],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        data-fork-filter-tab={itemFilter === key ? "active" : "idle"}
                        onClick={() => setItemFilter(key)}
                        className="cursor-pointer rounded-md px-2 py-0.5 text-2xs transition-colors"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1 text-xs">
                  {filteredItems.slice(0, 80).map((it) => {
                    const barPct = Math.max(2, Math.round((it.estTokens / maxItemTokens) * 100));
                    return (
                      <div
                        key={it.id}
                        className="relative flex shrink-0 items-center justify-between gap-2 overflow-hidden rounded-md px-2.5 py-1.5"
                      >
                        <span
                          data-fork-insp-fill="blue"
                          aria-hidden
                          className="pointer-events-none absolute bottom-0 left-0 h-0.5"
                          style={{ width: `${barPct}%` }}
                        />
                        <div className="relative flex min-w-0 items-center gap-2">
                          <span className="shrink-0 rounded-sm bg-foreground/8 px-1.5 py-0.5 font-mono text-3xs text-muted-foreground">
                            {it.typeLabel}
                          </span>
                          <span className="truncate text-foreground/90">{it.title}</span>
                        </div>
                        <span className="relative shrink-0 font-mono text-2xs text-muted-foreground tabular-nums">
                          {it.omitted
                            ? "trimmed"
                            : it.estTokens > 0
                              ? `~${formatShortTokens(it.estTokens)}`
                              : "meta"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

export function ForkCacheDiagnostics({
  environmentId,
  threadId,
  usage,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly usage: ContextWindowSnapshot;
}) {
  const threadState = useEnvironmentThread(environmentId, threadId);
  const thread = Option.getOrNull(threadState.data);
  const summary = thread ? computePromptCacheSummary(thread, usage) : null;
  const breakdown = thread ? computeExactContextBreakdown(thread, usage) : null;

  const [inspectorState, setInspectorState] = useState<{
    tab: InspectorTab;
    itemFilter: "all" | ContextItemCategory;
  } | null>(null);

  if (!thread || !summary || !breakdown) return null;

  const currentStart = summary.activeTurnOutputTokens > 0 ? summary.activeTurnStartedAtMs : null;
  const peakSpeed = summary.allTurns.reduce<number | null>(
    (best, t) =>
      t.tokensPerSec !== null && (best === null || t.tokensPerSec > best) ? t.tokensPerSec : best,
    null,
  );

  const cacheHitPct =
    summary.cumulativeCachedRead + summary.cumulativeUncachedInput > 0
      ? (summary.cumulativeCachedRead /
          (summary.cumulativeCachedRead + summary.cumulativeUncachedInput)) *
        100
      : summary.overallHitRatio !== null
        ? summary.overallHitRatio * 100
        : null;

  const openInspector = (tab: InspectorTab, itemFilter: "all" | ContextItemCategory = "all") => {
    setInspectorState({ tab, itemFilter });
  };

  return (
    <>
      <section data-fork-cache-panel="true" className="flex flex-col text-xs">
        {/* Section 1: Context Window Breakdown (flat, strict 16px lead / 16px trailing gridlines) */}
        <ContextBreakdownCard breakdown={breakdown} usage={usage} onOpenInspector={openInspector} />

        {/* Section 2: Token Usage, Prompt Cache & Live Speed (flat, full-bleed hairline divider) */}
        {summary.totalRequests > 0 ? (
          <div
            data-fork-usage-card="true"
            className="flex w-full flex-col gap-1.5 border-t border-border/35 px-4 py-2.5 text-left"
          >
            <button
              type="button"
              onClick={() => openInspector("turns")}
              className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded-xs text-left transition-colors hover:text-foreground"
            >
              <span className="inline-flex items-center gap-1.5 text-2xs font-semibold tracking-wider text-muted-foreground uppercase group-hover:text-foreground">
                <ActivityIcon className="size-3" />
                Token Usage
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-2xs text-muted-foreground tabular-nums">
                {summary.missCount} cache {summary.missCount === 1 ? "miss" : "misses"}
                <ChevronRightIcon className="size-3" />
              </span>
            </button>
            <div className="grid grid-cols-3 gap-2 py-1 text-2xs text-muted-foreground tabular-nums">
              <Tooltip>
                <TooltipTrigger render={<div tabIndex={0} />}>
                  {currentStart !== null ? "Turn" : "Last"} · ~tok/s
                  <strong className="block text-base font-medium text-success-foreground">
                    {currentStart !== null ? (
                      <CurrentTurnRate
                        environmentId={environmentId}
                        startedAt={currentStart}
                        waits={summary.activeWaits}
                        tokens={summary.activeTurnOutputTokens}
                      />
                    ) : (
                      formatTokPerSec(summary.lastSpeedTokPerSec).replace(" tok/s", "")
                    )}
                  </strong>
                </TooltipTrigger>
                <TooltipPopup side="left">
                  <div>
                    {currentStart !== null ? "Current turn" : "Last measured turn"} · Estimated
                    generation speed. Recorded tool and approval waits are excluded. Provider
                    latency may still count.
                  </div>
                  <div>
                    Average {formatTokPerSec(summary.avgSpeedTokPerSec)} · Peak{" "}
                    {formatTokPerSec(peakSpeed)}
                  </div>
                </TooltipPopup>
              </Tooltip>
              <div>
                Tokens
                <strong className="block text-base font-medium text-foreground">
                  {formatShortTokens(summary.cumulativeTotalTokens)}
                </strong>
              </div>
              <div>
                Cache hit
                <strong className="block text-base font-medium text-foreground">
                  {cacheHitPct !== null ? `${cacheHitPct.toFixed(1)}%` : "--"}
                </strong>
              </div>
            </div>
            <div className="flex flex-col gap-1 text-2xs tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Uncached Input</span>
                <span className="font-mono text-foreground/90">
                  {formatShortTokens(summary.cumulativeUncachedInput)} tok
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Cached Read</span>
                <span className="font-mono text-foreground/90">
                  {formatShortTokens(summary.cumulativeCachedRead)} tok
                </span>
              </div>
              {summary.cumulativeCacheWrite > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Cache Write</span>
                  <span className="font-mono text-foreground/90">
                    {formatShortTokens(summary.cumulativeCacheWrite)} tok
                  </span>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Output</span>
                <span className="font-mono text-foreground/90">
                  {formatShortTokens(summary.cumulativeOutput)} tok
                </span>
              </div>
              {summary.cumulativeReasoning > 0 ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Reasoning / Reply</span>
                  <span className="font-mono text-foreground/90">
                    {formatShortTokens(summary.cumulativeReasoning)} /{" "}
                    {formatShortTokens(summary.cumulativeReply)} tok
                  </span>
                </div>
              ) : null}
            </div>

            {/* Footer: Live Speed + Cache Health / TTL */}
            <CacheTtlStatus environmentId={environmentId} summary={summary} />
          </div>
        ) : null}
      </section>

      {/* Full-Featured Context & Token Inspector Dialog */}
      {inspectorState !== null ? (
        <ContextInspectorDialog
          providerInstanceId={thread.thread.providerInstanceId}
          threadTitle={thread.thread.title}
          usage={usage}
          summary={summary}
          breakdown={breakdown}
          cacheHitPct={cacheHitPct}
          peakSpeed={peakSpeed}
          initialTab={inspectorState.tab}
          initialItemFilter={inspectorState.itemFilter}
          onClose={() => setInspectorState(null)}
        />
      ) : null}
    </>
  );
}
