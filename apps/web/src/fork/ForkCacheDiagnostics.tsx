/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import {
  ActivityIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  GaugeIcon,
  SearchIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { useEnvironmentThread } from "../state/threads";
import {
  cacheCauseLabel,
  computeExactContextBreakdown,
  computePromptCacheSummary,
  formatDurationShort,
  formatShortTokens,
  formatTokPerSec,
  formatTtlRemaining,
  type ContextItemCategory,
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

function useAdaptiveNow(warmUntilMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ticks cache TTL countdown
  useEffect(() => {
    if (warmUntilMs === null) return;
    const remaining = warmUntilMs - Date.now();
    if (remaining <= 0) return;
    const intervalMs = remaining <= 65_000 ? 1000 : 15_000;
    const timer = window.setInterval(() => {
      const next = Date.now();
      setNow(next);
      if (next >= warmUntilMs) window.clearInterval(timer);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [warmUntilMs]);
  return now;
}

/** Measures real streaming burst tok/s from output token deltas, ignoring tool wait gaps. */
function useLiveGenerationSpeed(
  turnId: string | null,
  activeOutputTokens: number,
  isLiveTurn: boolean,
): number | null {
  const latestTokensRef = useRef(activeOutputTokens);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the sampling timer's ref in sync with latest streamed output tokens
  useEffect(() => {
    latestTokensRef.current = activeOutputTokens;
  }, [activeOutputTokens]);

  const [burst, setBurst] = useState<{ turnId: string | null; speed: number | null }>({
    turnId: null,
    speed: null,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- samples streaming token deltas on a timer to compute burst tok/s
  useEffect(() => {
    if (!isLiveTurn || turnId === null) return;
    const samples: Array<{ t: number; tok: number }> = [];
    const timer = window.setInterval(() => {
      const now = Date.now();
      const tok = latestTokensRef.current;
      const prev = samples.at(-1);
      if (prev && tok <= prev.tok) return;
      if (prev && now - prev.t > 2500) {
        samples.length = 0;
        samples.push({ t: now, tok });
        return;
      }
      samples.push({ t: now, tok });
      const cutoff = now - 4000;
      while (samples.length > 2 && (samples[0]?.t ?? now) < cutoff) {
        samples.shift();
      }
      const first = samples[0];
      const last = samples.at(-1);
      if (first && last && last.t - first.t >= 250 && last.tok > first.tok) {
        setBurst({
          turnId,
          speed: (last.tok - first.tok) / ((last.t - first.t) / 1000),
        });
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [turnId, isLiveTurn]);

  return isLiveTurn && burst.turnId === turnId ? burst.speed : null;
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
            {activeTurn.tokensPerSec !== null ? ` · ${formatTokPerSec(activeTurn.tokensPerSec)}` : ""}
          </span>
        ) : null}
      </div>

      <div
        className="flex h-16 items-end gap-1 pt-1"
        onMouseLeave={() => setHoveredTurnId(null)}
      >
        {turns.map((turn) => {
          const heightPct = Math.max(
            8,
            Math.round(((turn.inputTokens ?? 0) / peakIn) * 100),
          );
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
  const isLiveTurn = Boolean(summary?.activeTurnStartedAtMs);
  const now = useAdaptiveNow(summary?.warmUntilMs ?? null);
  const liveBurstSpeed = useLiveGenerationSpeed(
    summary?.allTurns.at(-1)?.turnId ?? null,
    summary?.activeTurnOutputTokens ?? 0,
    isLiveTurn,
  );

  const [hoveredSeg, setHoveredSeg] = useState<ContextSegmentKey | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectorTab>("tools");
  const [itemFilter, setItemFilter] = useState<"all" | ContextItemCategory>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedToolGroup, setSelectedToolGroup] = useState<string | null>(null);
  const [sortBySize, setSortBySize] = useState(true);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!thread || !summary || !breakdown) return null;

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

  const liveSpeed = liveBurstSpeed;
  const displaySpeed = liveSpeed ?? summary.lastSpeedTokPerSec ?? summary.avgSpeedTokPerSec;
  const peakSpeed = summary.allTurns.reduce<number | null>(
    (best, t) =>
      t.tokensPerSec !== null && (best === null || t.tokensPerSec > best) ? t.tokensPerSec : best,
    null,
  );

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

  const cacheHitPct =
    summary.cumulativeCachedRead + summary.cumulativeUncachedInput > 0
      ? (summary.cumulativeCachedRead /
          (summary.cumulativeCachedRead + summary.cumulativeUncachedInput)) *
        100
      : summary.overallHitRatio !== null
        ? summary.overallHitRatio * 100
        : null;

  const openInspector = (tab: InspectorTab, toolGroup?: string | null) => {
    setActiveTab(tab);
    if (toolGroup !== undefined) setSelectedToolGroup(toolGroup);
    setInspectorOpen(true);
  };

  const copyText = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1400);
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
    copyText("snapshot", JSON.stringify(payload, null, 2));
  };

  const segOpacity = (seg: ContextSegmentKey) =>
    hoveredSeg === null || hoveredSeg === seg ? "opacity-100" : "opacity-30";

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredToolGroups = normalizedQuery
    ? breakdown.toolGroups.filter((grp) => grp.name.toLowerCase().includes(normalizedQuery))
    : breakdown.toolGroups;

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

  const maxItemTokens = Math.max(1, ...filteredItems.map((it) => it.estTokens));

  const toolCallsForGroup = selectedToolGroup
    ? breakdown.items.filter((it) => it.toolGroup === selectedToolGroup)
    : [];

  return (
    <>
      <section data-fork-cache-panel="true" className="flex flex-col text-xs">
        {/* Section 1: Context Window Breakdown (flat, strict 16px lead / 16px trailing gridlines) */}
        <div data-fork-ctx-card="true" className="flex flex-col gap-2 py-2.5">
          <button
            type="button"
            onClick={() => openInspector("tools", null)}
            className="group flex w-full cursor-pointer flex-col gap-1 px-4 text-left"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-2xs font-semibold tracking-wider text-muted-foreground uppercase group-hover:text-foreground">
                Context Window
              </span>
              <ChevronRightIcon className="size-3 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
            </div>
            <div className="flex items-baseline justify-between gap-2 tabular-nums">
              <span className="text-sm font-semibold text-foreground">
                {usedPct !== null ? `${usedPct}% used` : formatShortTokens(breakdown.totalTokens)}
              </span>
              <span className="font-mono text-2xs text-muted-foreground">
                {formatShortTokens(breakdown.totalTokens)}
                {breakdown.maxTokens
                  ? ` / ${formatShortTokens(breakdown.maxTokens)}`
                  : " tok"}
              </span>
            </div>
          </button>

          {/* Segmented Bar locked to 16px..16px */}
          <div className="relative px-4">
            <div className="flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-foreground/12">
              <div
                data-fork-seg="instructions"
                className={`transition-opacity duration-150 ${segOpacity("instructions")}`}
                style={{ width: pct(breakdown.instructionsTokens) }}
              />
              <div
                data-fork-seg="tools"
                className={`transition-opacity duration-150 ${segOpacity("tools")}`}
                style={{ width: pct(breakdown.toolsTokens) }}
              />
              <div
                data-fork-seg="conversation"
                className={`transition-opacity duration-150 ${segOpacity("conversation")}`}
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

          {/* Unobfuscated Category Rows: box at 8px (mx-2), padding 8px (px-2) -> text sits at exact 16px */}
          <div
            className="flex flex-col gap-0.5 text-2xs tabular-nums"
            onMouseLeave={() => setHoveredSeg(null)}
          >
            <button
              type="button"
              onMouseEnter={() => setHoveredSeg("instructions")}
              onClick={() => openInspector("items", null)}
              className="mx-2 flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-foreground/6"
            >
              <span className="flex min-w-0 items-center gap-2 text-foreground/90">
                <span data-fork-swatch="instructions" className="size-1.5 shrink-0 rounded-full" />
                <span className="truncate">Instructions &amp; schemas</span>
              </span>
              <span className="shrink-0 font-mono text-foreground/85">
                {formatShortTokens(breakdown.instructionsTokens)}
              </span>
            </button>

            <button
              type="button"
              onMouseEnter={() => setHoveredSeg("tools")}
              onClick={() => openInspector("tools", null)}
              className="mx-2 flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-foreground/6"
            >
              <span className="flex min-w-0 items-center gap-2 text-foreground/90">
                <span data-fork-swatch="tools" className="size-1.5 shrink-0 rounded-full" />
                <span className="truncate">
                  Tools &amp; outputs
                  {breakdown.toolCalls > 0 ? (
                    <span className="text-muted-foreground"> ({breakdown.toolCalls})</span>
                  ) : null}
                </span>
              </span>
              <span className="shrink-0 font-mono text-foreground/85">
                {formatShortTokens(breakdown.toolsTokens)}
              </span>
            </button>

            <button
              type="button"
              onMouseEnter={() => setHoveredSeg("conversation")}
              onClick={() => {
                setItemFilter("user");
                openInspector("items", null);
              }}
              className="mx-2 flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-foreground/6"
            >
              <span className="flex min-w-0 items-center gap-2 text-foreground/90">
                <span data-fork-swatch="conversation" className="size-1.5 shrink-0 rounded-full" />
                <span className="truncate">
                  Conversation
                  {breakdown.userMessages > 0 ? (
                    <span className="text-muted-foreground"> ({breakdown.userMessages} msgs)</span>
                  ) : null}
                </span>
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
                  <span>
                    {formatShortTokens(breakdown.freeTokens)} tokens left before hard limit
                  </span>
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

        {/* Section 2: Token Usage, Prompt Cache & Live Speed (flat, full-bleed hairline divider) */}
        {summary.totalRequests > 0 ? (
          <button
            type="button"
            data-fork-usage-card="true"
            data-fork-cache-status={cacheTone}
            onClick={() => openInspector("turns", null)}
            className="group flex w-full cursor-pointer flex-col gap-1.5 border-t border-border/35 px-4 py-2.5 text-left transition-colors hover:bg-foreground/4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-2xs font-semibold tracking-wider text-muted-foreground uppercase group-hover:text-foreground">
                <ActivityIcon className="size-3" />
                Token Usage
              </span>
              <span className="font-mono text-2xs text-muted-foreground tabular-nums">
                {formatShortTokens(summary.cumulativeTotalTokens)} tok
              </span>
            </div>

            <div className="flex flex-col gap-1 text-2xs tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Cache Hit</span>
                <span className="font-mono font-medium text-foreground">
                  {cacheHitPct !== null ? `${cacheHitPct.toFixed(1)}%` : "--"}
                </span>
              </div>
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
            <div className="flex flex-col gap-1 border-t border-border/35 pt-1.5 text-2xs tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <GaugeIcon className="size-3 opacity-80" />
                  {liveSpeed !== null ? "Live speed" : "Speed"}
                </span>
                <span className="font-mono font-medium text-foreground">
                  {formatTokPerSec(displaySpeed)}
                  {liveSpeed === null &&
                  summary.avgSpeedTokPerSec !== null &&
                  summary.allTurns.length > 1 ? (
                    <span className="text-muted-foreground">
                      {" "}
                      (avg {formatTokPerSec(summary.avgSpeedTokPerSec).replace(" tok/s", "")})
                    </span>
                  ) : null}
                </span>
              </div>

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
                  <div
                    className="flex flex-1 items-center gap-1"
                    aria-label="Per-turn cache history"
                  >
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
          </button>
        ) : null}
      </section>

      {/* Full-Featured Context & Token Inspector Dialog */}
      <Dialog open={inspectorOpen} onOpenChange={setInspectorOpen}>
        <DialogPopup className="max-w-3xl">
          <DialogHeader>
            <div className="flex items-start justify-between gap-4 pr-6">
              <div>
                <DialogTitle>Context &amp; Token Inspector</DialogTitle>
                <DialogDescription>
                  {formatShortTokens(breakdown.totalTokens)}
                  {breakdown.maxTokens ? ` / ${formatShortTokens(breakdown.maxTokens)}` : ""}{" "}
                  context
                  {" · "}
                  {summary.totalRequests} turns
                  {cacheHitPct !== null ? ` · ${cacheHitPct.toFixed(1)}% cache hit` : ""}
                  {displaySpeed !== null ? ` · ${formatTokPerSec(displaySpeed)}` : ""}
                </DialogDescription>
              </div>
              <button
                type="button"
                onClick={copySnapshotJson}
                data-fork-insp-action="true"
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

          <DialogPanel>
            <div className="flex flex-col gap-3.5">
              {/* Hero KPI Strip */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div data-fork-insp-kpi="true" className="flex flex-col gap-1 rounded-lg p-2.5">
                  <span className="text-2xs text-muted-foreground">Context Window</span>
                  <div className="flex items-baseline justify-between gap-1 tabular-nums">
                    <span className="font-mono text-sm font-semibold text-foreground">
                      {usedPct !== null ? `${usedPct}%` : formatShortTokens(breakdown.totalTokens)}
                    </span>
                    <span className="font-mono text-2xs text-muted-foreground">
                      {formatShortTokens(breakdown.totalTokens)}
                      {breakdown.maxTokens ? `/${formatShortTokens(breakdown.maxTokens)}` : ""}
                    </span>
                  </div>
                  <div className="flex h-1 w-full gap-px overflow-hidden rounded-full bg-foreground/12">
                    <div
                      data-fork-seg="instructions"
                      style={{ width: pct(breakdown.instructionsTokens) }}
                    />
                    <div data-fork-seg="tools" style={{ width: pct(breakdown.toolsTokens) }} />
                    <div
                      data-fork-seg="conversation"
                      style={{ width: pct(breakdown.conversationTokens) }}
                    />
                  </div>
                </div>

                <div data-fork-insp-kpi="true" className="flex flex-col gap-1 rounded-lg p-2.5">
                  <span className="text-2xs text-muted-foreground">Cache Efficiency</span>
                  <div className="flex items-baseline justify-between gap-1 tabular-nums">
                    <span className="font-mono text-sm font-semibold text-foreground">
                      {cacheHitPct !== null ? `${cacheHitPct.toFixed(1)}%` : "--"}
                    </span>
                    <span className="font-mono text-2xs text-muted-foreground">
                      {summary.missCount} {summary.missCount === 1 ? "miss" : "misses"}
                    </span>
                  </div>
                  <span className="truncate font-mono text-3xs text-muted-foreground tabular-nums">
                    {formatShortTokens(summary.cumulativeCachedRead)} read ·{" "}
                    {formatShortTokens(summary.cumulativeUncachedInput)} new
                  </span>
                </div>

                <div data-fork-insp-kpi="true" className="flex flex-col gap-1 rounded-lg p-2.5">
                  <span className="text-2xs text-muted-foreground">Generation Speed</span>
                  <div className="flex items-baseline justify-between gap-1 tabular-nums">
                    <span className="font-mono text-sm font-semibold text-foreground">
                      {formatTokPerSec(displaySpeed)}
                    </span>
                  </div>
                  <span className="truncate font-mono text-3xs text-muted-foreground tabular-nums">
                    avg {formatTokPerSec(summary.avgSpeedTokPerSec)} · peak{" "}
                    {formatTokPerSec(peakSpeed)}
                  </span>
                </div>

                <div data-fork-insp-kpi="true" className="flex flex-col gap-1 rounded-lg p-2.5">
                  <span className="text-2xs text-muted-foreground">Total Throughput</span>
                  <div className="flex items-baseline justify-between gap-1 tabular-nums">
                    <span className="font-mono text-sm font-semibold text-foreground">
                      {formatShortTokens(summary.cumulativeTotalTokens)}
                    </span>
                    <span className="font-mono text-2xs text-muted-foreground">tok</span>
                  </div>
                  <span className="truncate font-mono text-3xs text-muted-foreground tabular-nums">
                    {formatShortTokens(summary.cumulativeOutput)} out ·{" "}
                    {formatShortTokens(summary.cumulativeReasoning)} reason
                  </span>
                </div>
              </div>

              {/* Navigation Tabs + Live Search (fixed height, never jumps across tabs) */}
              <div className="flex h-9 items-center justify-between gap-2 border-b border-border/50 pb-2">
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    data-fork-filter-tab={activeTab === "tools" ? "active" : "idle"}
                    onClick={() => setActiveTab("tools")}
                    className="cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors"
                  >
                    Tools ({breakdown.toolCalls})
                  </button>
                  <button
                    type="button"
                    data-fork-filter-tab={activeTab === "turns" ? "active" : "idle"}
                    onClick={() => setActiveTab("turns")}
                    className="cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors"
                  >
                    Turns &amp; Cache ({summary.allTurns.length})
                  </button>
                  <button
                    type="button"
                    data-fork-filter-tab={activeTab === "items" ? "active" : "idle"}
                    onClick={() => setActiveTab("items")}
                    className="cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors"
                  >
                    All Items ({breakdown.items.length})
                  </button>
                </div>

                <label
                  data-fork-insp-search="true"
                  className="flex h-7 w-48 shrink-0 items-center gap-1.5 rounded-md px-2 text-2xs text-muted-foreground"
                >
                  <SearchIcon className="size-3 shrink-0 opacity-70" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      activeTab === "turns" ? "Filter model, cause..." : "Filter tools, paths..."
                    }
                    className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/70"
                  />
                </label>
              </div>

              {/* Fixed-height tab viewport so switching tabs never shifts header or buttons */}
              <div className="flex h-108 flex-col overflow-hidden">
              {/* Tab 1: Tools Breakdown with Proportional Fill Bars */}
              {activeTab === "tools" ? (
                <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-1 text-xs">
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
                        <div
                          key={grp.name}
                          data-fork-insp-row="true"
                          className="shrink-0 overflow-hidden rounded-lg"
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedToolGroup(isExpanded ? null : grp.name)}
                            className="relative flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-foreground/5"
                          >
                            {/* Proportional background share bar */}
                            <span
                              data-fork-insp-fill={tone}
                              aria-hidden
                              className="pointer-events-none absolute inset-y-0 left-0"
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
                            <div className="flex flex-col gap-1 border-t border-border/30 px-2.5 py-2">
                              {toolCallsForGroup
                                .toReversed()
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
                                          onClick={() => copyText(call.id, text)}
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
                    onSelectTurn={(id) =>
                      setSelectedTurnId((prev) => (prev === id ? null : id))
                    }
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
                      .toReversed()
                      .map((turn) => {
                      const expanded = selectedTurnId === turn.turnId;
                      return (
                        <div
                          key={turn.turnId}
                          data-fork-insp-row="true"
                          className="shrink-0 overflow-hidden rounded-lg"
                        >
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
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-border/30 px-3 py-2 font-mono text-2xs text-muted-foreground tabular-nums sm:grid-cols-4">
                              <div>
                                <span className="block opacity-70">Input</span>
                                <span className="text-foreground">
                                  {turn.inputTokens !== null
                                    ? turn.inputTokens.toLocaleString()
                                    : "--"}
                                </span>
                              </div>
                              <div>
                                <span className="block opacity-70">Cached read</span>
                                <span className="text-foreground">
                                  {turn.cachedTokens !== null
                                    ? turn.cachedTokens.toLocaleString()
                                    : "--"}
                                </span>
                              </div>
                              <div>
                                <span className="block opacity-70">Cache write</span>
                                <span className="text-foreground">
                                  {turn.cacheCreationTokens !== null
                                    ? turn.cacheCreationTokens.toLocaleString()
                                    : "--"}
                                </span>
                              </div>
                              <div>
                                <span className="block opacity-70">Output / Reason</span>
                                <span className="text-foreground">
                                  {turn.outputTokens !== null
                                    ? turn.outputTokens.toLocaleString()
                                    : 0}
                                  {turn.reasoningTokens
                                    ? ` / ${turn.reasoningTokens.toLocaleString()}`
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
                    <button
                      type="button"
                      onClick={() => setSortBySize((s) => !s)}
                      className="cursor-pointer rounded-md px-2 py-0.5 text-2xs text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                    >
                      Sort: {sortBySize ? "Largest first" : "Newest first"}
                    </button>
                  </div>

                  <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1 text-xs">
                    {filteredItems.slice(0, 80).map((it) => {
                      const barPct = Math.max(2, Math.round((it.estTokens / maxItemTokens) * 100));
                      return (
                        <div
                          key={it.id}
                          data-fork-insp-row="true"
                          className="relative flex shrink-0 items-center justify-between gap-2 overflow-hidden rounded-md px-2.5 py-1.5"
                        >
                          <span
                            data-fork-insp-fill="blue"
                            aria-hidden
                            className="pointer-events-none absolute inset-y-0 left-0"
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
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}
