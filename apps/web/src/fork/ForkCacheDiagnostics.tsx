/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { ActivityIcon, ChevronRightIcon, GaugeIcon } from "lucide-react";
import { useEffect, useState } from "react";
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
} from "./promptCache";

type InspectorTab = "tools" | "turns" | "items";
type ContextSegmentKey = "instructions" | "tools" | "conversation" | "free";

function useAdaptiveNow(warmUntilMs: number | null, isLiveTurn: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ticks live speed while generating or cache TTL countdown
  useEffect(() => {
    if (isLiveTurn) {
      const timer = window.setInterval(() => setNow(Date.now()), 500);
      return () => window.clearInterval(timer);
    }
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
  }, [warmUntilMs, isLiveTurn]);
  return now;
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
  const now = useAdaptiveNow(summary?.warmUntilMs ?? null, isLiveTurn);

  const [hoveredSeg, setHoveredSeg] = useState<ContextSegmentKey | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectorTab>("tools");
  const [itemFilter, setItemFilter] = useState<"all" | ContextItemCategory>("all");
  const [selectedToolGroup, setSelectedToolGroup] = useState<string | null>(null);
  const [sortBySize, setSortBySize] = useState(true);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);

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

  // Live speed during streaming turn, or most recent completed turn speed
  const liveSpeed =
    summary.activeTurnStartedAtMs !== null && summary.activeTurnOutputTokens > 0
      ? summary.activeTurnOutputTokens /
        Math.max(0.5, (now - summary.activeTurnStartedAtMs) / 1000)
      : null;
  const displaySpeed = liveSpeed ?? summary.lastSpeedTokPerSec ?? summary.avgSpeedTokPerSec;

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

  const segOpacity = (seg: ContextSegmentKey) =>
    hoveredSeg === null || hoveredSeg === seg ? "opacity-100" : "opacity-30";

  const filteredItems = (
    itemFilter === "all"
      ? breakdown.items
      : breakdown.items.filter((it) => it.category === itemFilter)
  ).toSorted((a, b) => (sortBySize ? b.estTokens - a.estTokens : b.index - a.index));

  const toolCallsForGroup = selectedToolGroup
    ? breakdown.items.filter((it) => it.toolGroup === selectedToolGroup)
    : [];

  return (
    <>
      <section data-fork-cache-panel="true" className="flex flex-col gap-2 px-2 py-1.5 text-xs">
        {/* Card 1: Context Window Breakdown */}
        <div data-fork-ctx-card="true" className="flex flex-col gap-2 p-2.5">
          <button
            type="button"
            onClick={() => openInspector("tools", null)}
            className="group flex w-full cursor-pointer flex-col gap-1 text-left"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-2xs font-medium text-muted-foreground group-hover:text-foreground">
                Context Window
              </span>
              <ChevronRightIcon className="size-3 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
            </div>
            <div className="flex items-baseline justify-between gap-2 tabular-nums">
              <span className="text-sm font-semibold text-foreground">
                {usedPct !== null ? `${usedPct}% used` : formatShortTokens(breakdown.totalTokens)}
              </span>
              <span className="text-2xs text-muted-foreground">
                {formatShortTokens(breakdown.totalTokens)}
                {breakdown.maxTokens ? ` of ${formatShortTokens(breakdown.maxTokens)} tokens` : " tokens"}
              </span>
            </div>
          </button>

          {/* Segmented Bar */}
          <div className="relative h-1.5 w-full">
            <div className="flex h-full w-full gap-px overflow-hidden rounded-full bg-foreground/12">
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

          {/* Unobfuscated Category Rows with Hover Inspection */}
          <div
            className="flex flex-col gap-0.5 text-2xs tabular-nums"
            onMouseLeave={() => setHoveredSeg(null)}
          >
            <button
              type="button"
              onMouseEnter={() => setHoveredSeg("instructions")}
              onClick={() => openInspector("items", null)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-foreground/6"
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
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-foreground/6"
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
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-foreground/6"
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
                className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-0.5 text-muted-foreground transition-colors hover:bg-foreground/4"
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
              className="flex flex-col gap-1 px-2 py-1.5 text-2xs text-muted-foreground"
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

        {/* Card 2: Token Usage, Prompt Cache & Live Speed */}
        {summary.totalRequests > 0 ? (
          <button
            type="button"
            data-fork-usage-card="true"
            data-fork-cache-status={cacheTone}
            onClick={() => openInspector("turns", null)}
            className="group flex w-full cursor-pointer flex-col gap-1.5 p-2.5 text-left transition-colors hover:bg-foreground/4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                <ActivityIcon className="size-3 text-muted-foreground" />
                Token Usage
              </span>
              <span
                data-fork-ctx-badge="true"
                className="rounded-md px-1.5 py-0.5 font-mono text-2xs tabular-nums"
              >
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
          </button>
        ) : null}
      </section>

      {/* Deep-Dive Context & Cache Inspector Dialog */}
      <Dialog open={inspectorOpen} onOpenChange={setInspectorOpen}>
        <DialogPopup className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Context &amp; Token Inspector</DialogTitle>
            <DialogDescription>
              {formatShortTokens(breakdown.totalTokens)}
              {breakdown.maxTokens ? ` / ${formatShortTokens(breakdown.maxTokens)}` : ""} context
              {" · "}
              {summary.totalRequests} turns
              {cacheHitPct !== null ? ` · ${cacheHitPct.toFixed(1)}% cache hit` : ""}
              {displaySpeed !== null ? ` · ${formatTokPerSec(displaySpeed)}` : ""}
            </DialogDescription>
          </DialogHeader>

          <DialogPanel>
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-1 border-b border-border/50 pb-2">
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

              {activeTab === "tools" ? (
                <div className="flex max-h-96 flex-col gap-1.5 overflow-y-auto pr-1 text-xs">
                  {breakdown.toolGroups.length === 0 ? (
                    <div className="py-6 text-center text-muted-foreground">
                      No tool calls in this context window yet.
                    </div>
                  ) : (
                    breakdown.toolGroups.map((grp) => {
                      const isExpanded = selectedToolGroup === grp.name;
                      const sharePct =
                        breakdown.toolsTokens > 0
                          ? Math.min(100, Math.round((grp.estTokens / breakdown.toolsTokens) * 100))
                          : 0;
                      return (
                        <div
                          key={grp.name}
                          className="rounded-lg border border-border/40 bg-foreground/3"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedToolGroup(isExpanded ? null : grp.name)
                            }
                            className="flex w-full cursor-pointer items-center justify-between gap-3 px-2.5 py-2 text-left transition-colors hover:bg-foreground/5"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <ChevronRightIcon
                                className={`size-3 shrink-0 text-muted-foreground transition-transform ${
                                  isExpanded ? "rotate-90" : ""
                                }`}
                              />
                              <span className="truncate font-mono font-medium text-foreground">
                                {grp.name}
                              </span>
                              <span className="shrink-0 rounded-sm bg-foreground/8 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
                                ×{grp.count}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2 font-mono text-2xs text-muted-foreground tabular-nums">
                              <span>~{formatShortTokens(grp.estTokens)}</span>
                              <span className="w-8 text-right opacity-70">{sharePct}%</span>
                            </div>
                          </button>

                          {isExpanded ? (
                            <div className="flex flex-col gap-1 border-t border-border/30 px-2.5 py-2">
                              {toolCallsForGroup.toReversed().slice(0, 40).map((call) => (
                                <div
                                  key={call.id}
                                  className="flex items-center justify-between gap-2 rounded-sm bg-foreground/3 px-2 py-1 text-2xs"
                                >
                                  <span className="truncate font-mono text-foreground/85">
                                    {call.detail || call.title}
                                  </span>
                                  <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                                    {call.omitted
                                      ? "trimmed"
                                      : `~${formatShortTokens(call.estTokens)}`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>
              ) : null}

              {activeTab === "turns" ? (
                <div className="flex max-h-96 flex-col gap-1 overflow-y-auto pr-1 text-xs">
                  {summary.allTurns.toReversed().map((turn) => {
                    const expanded = selectedTurnId === turn.turnId;
                    return (
                      <div
                        key={turn.turnId}
                        className="rounded-lg border border-border/40 bg-foreground/3"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedTurnId(expanded ? null : turn.turnId)}
                          className="flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors hover:bg-foreground/5"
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
                              {turn.hitRatio !== null ? `${Math.round(turn.hitRatio * 100)}%` : "--"}
                            </span>
                            <span>{formatTokPerSec(turn.tokensPerSec)}</span>
                            <span>{formatDurationShort(turn.durationMs)}</span>
                          </div>
                        </button>

                        {expanded ? (
                          <div className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border/30 px-3 py-2 font-mono text-2xs text-muted-foreground tabular-nums sm:grid-cols-4">
                            <div>
                              <span className="block opacity-70">Input</span>
                              <span className="text-foreground">
                                {turn.inputTokens !== null ? turn.inputTokens.toLocaleString() : "--"}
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
                                {turn.outputTokens !== null ? turn.outputTokens.toLocaleString() : 0}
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
              ) : null}

              {activeTab === "items" ? (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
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

                  <div className="flex max-h-88 flex-col gap-1 overflow-y-auto pr-1 text-xs">
                    {filteredItems.slice(0, 80).map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-border/30 bg-foreground/3 px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 rounded-sm bg-foreground/8 px-1.5 py-0.5 font-mono text-3xs text-muted-foreground">
                            {it.typeLabel}
                          </span>
                          <span className="truncate text-foreground/90">{it.title}</span>
                        </div>
                        <span className="shrink-0 font-mono text-2xs text-muted-foreground tabular-nums">
                          {it.omitted
                            ? "trimmed"
                            : it.estTokens > 0
                              ? `~${formatShortTokens(it.estTokens)}`
                              : "meta"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}
