/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { ChevronRightIcon } from "lucide-react";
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
  formatTtlRemaining,
  type ContextItemCategory,
} from "./promptCache";

type InspectorTab = "turns" | "items" | "summary";

function useAdaptiveNow(warmUntilMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ticks a countdown timer for the live prompt-cache TTL readout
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
  const now = useAdaptiveNow(summary?.warmUntilMs ?? null);

  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectorTab>("turns");
  const [itemFilter, setItemFilter] = useState<"all" | ContextItemCategory>("all");
  const [sortBySize, setSortBySize] = useState(true);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);

  if (!thread || !summary || !breakdown) return null;

  const denom = breakdown.maxTokens ?? Math.max(1, breakdown.totalTokens);
  const pct = (n: number) => `${Math.max(0, Math.min(100, (n / denom) * 100)).toFixed(2)}%`;
  const totalPct =
    breakdown.maxTokens !== null
      ? Math.round(Math.min(100, (breakdown.totalTokens / breakdown.maxTokens) * 100))
      : null;
  const compactTick =
    breakdown.maxTokens &&
    breakdown.autoCompactThreshold &&
    breakdown.autoCompactThreshold < breakdown.maxTokens
      ? `${((breakdown.autoCompactThreshold / breakdown.maxTokens) * 100).toFixed(1)}%`
      : null;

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

  const outTotal = breakdown.outputTokens + breakdown.reasoningTokens;

  const openInspector = (tab: InspectorTab) => {
    setActiveTab(tab);
    setInspectorOpen(true);
  };

  const filteredItems = (
    itemFilter === "all"
      ? breakdown.items
      : breakdown.items.filter((it) => it.category === itemFilter)
  ).toSorted((a, b) => (sortBySize ? b.estTokens - a.estTokens : b.index - a.index));

  return (
    <>
      <section data-fork-cache-panel="true" className="flex flex-col gap-1.5 px-2 py-1.5 text-xs">
        {/* Clickable Unified Context Row */}
        <button
          type="button"
          onClick={() => openInspector("items")}
          className="group flex w-full cursor-pointer flex-col gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-foreground/5"
        >
          <div className="grid w-full grid-cols-[auto_minmax(3rem,1fr)_auto_auto] items-center gap-x-2.5">
            <span className="text-muted-foreground group-hover:text-foreground">Context</span>
            <div className="relative h-1 w-full">
              <div className="flex h-full w-full gap-px overflow-hidden rounded-full bg-foreground/12">
                <div data-fork-seg="cached" style={{ width: pct(breakdown.cachedTokens) }} />
                <div data-fork-seg="fresh" style={{ width: pct(breakdown.freshInputTokens) }} />
                <div data-fork-seg="output" style={{ width: pct(outTotal) }} />
              </div>
              {compactTick ? (
                <div
                  className="pointer-events-none absolute -top-0.5 -bottom-0.5 w-px bg-foreground/70"
                  style={{ left: compactTick }}
                />
              ) : null}
            </div>
            <span className="text-muted-foreground tabular-nums">
              {formatShortTokens(breakdown.totalTokens)}
              {breakdown.maxTokens ? ` / ${formatShortTokens(breakdown.maxTokens)}` : ""}
              {totalPct !== null ? ` (${totalPct}%)` : ""}
            </span>
            <ChevronRightIcon className="size-3 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
          </div>

          <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-2xs text-muted-foreground tabular-nums">
            <div className="flex flex-wrap items-center gap-x-2.5">
              <span className="inline-flex items-center gap-1">
                <span data-fork-swatch="cached" className="size-1.5 rounded-full" />
                Cached {formatShortTokens(breakdown.cachedTokens)}
              </span>
              <span className="inline-flex items-center gap-1">
                <span data-fork-swatch="fresh" className="size-1.5 rounded-full" />
                New {formatShortTokens(breakdown.freshInputTokens)}
              </span>
              {outTotal > 0 ? (
                <span className="inline-flex items-center gap-1">
                  <span data-fork-swatch="output" className="size-1.5 rounded-full" />
                  Out {formatShortTokens(outTotal)}
                </span>
              ) : null}
            </div>
            <span className="opacity-75">
              {breakdown.userMessages} {breakdown.userMessages === 1 ? "msg" : "msgs"} ·{" "}
              {breakdown.toolCalls} tools
            </span>
          </div>
        </button>

        {/* Clickable Prompt Cache Row */}
        {summary.totalRequests > 0 ? (
          <button
            type="button"
            data-fork-cache-status={cacheTone}
            onClick={() => openInspector("turns")}
            className="group flex w-full cursor-pointer flex-col gap-1 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-foreground/5"
          >
            <div className="grid w-full grid-cols-[auto_minmax(3rem,1fr)_auto_auto] items-center gap-x-2.5">
              <span className="text-muted-foreground group-hover:text-foreground">Cache</span>
              {ttlShare !== null ? (
                <div className="h-1 w-full overflow-hidden rounded-full bg-foreground/12">
                  <div
                    data-fork-cache-bar={cacheTone}
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{ width: `${Math.round(ttlShare * 100)}%` }}
                  />
                </div>
              ) : (
                <div className="flex items-center gap-1" aria-label="Per-turn cache history">
                  {summary.turns.map((turn) => (
                    <span
                      key={turn.turnId}
                      data-fork-spark-bar={turn.kind}
                      className="h-1.5 flex-1 rounded-full"
                    />
                  ))}
                </div>
              )}
              <span data-fork-cache-ttl={cacheTone} className="tabular-nums">
                {remainingMs === null
                  ? summary.missCount > 0
                    ? `${summary.missCount} ${summary.missCount === 1 ? "miss" : "misses"}`
                    : summary.overallHitRatio !== null
                      ? `${Math.round(summary.overallHitRatio * 100)}% hit`
                      : "--"
                  : isCold
                    ? `cold · ~${formatShortTokens(summary.recacheIfColdTokens ?? 0)}`
                    : `${formatTtlRemaining(remainingMs)}${ttlLabel ? `/${ttlLabel}` : ""}`}
              </span>
              <ChevronRightIcon className="size-3 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
            </div>

            {summary.lastMiss || remainingMs !== null ? (
              <div className="flex w-full items-center justify-between gap-2 text-2xs text-muted-foreground tabular-nums">
                <span>
                  {summary.overallHitRatio !== null
                    ? `${Math.round(summary.overallHitRatio * 100)}% hit`
                    : "No cache reads"}
                  {" · "}
                  {summary.missCount} {summary.missCount === 1 ? "miss" : "misses"}
                  {summary.rebuildCount > 0 ? ` · ${summary.rebuildCount} rebuild` : ""}
                </span>
                {summary.lastMiss ? (
                  <span data-fork-miss-note="true" className="truncate font-mono">
                    {cacheCauseLabel(summary.lastMiss.cause)} (+
                    {formatShortTokens(summary.lastMiss.recachedTokens)})
                  </span>
                ) : null}
              </div>
            ) : null}
          </button>
        ) : null}
      </section>

      {/* Deep-Dive Context & Cache Inspector Dialog */}
      <Dialog open={inspectorOpen} onOpenChange={setInspectorOpen}>
        <DialogPopup className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Context &amp; Cache Inspector</DialogTitle>
            <DialogDescription>
              {formatShortTokens(breakdown.totalTokens)}
              {breakdown.maxTokens ? ` / ${formatShortTokens(breakdown.maxTokens)}` : ""} tokens
              {" · "}
              {summary.totalRequests} turns
              {summary.overallHitRatio !== null
                ? ` · ${Math.round(summary.overallHitRatio * 100)}% cache hit`
                : ""}
              {summary.missCount > 0 ? ` · ${summary.missCount} misses` : ""}
            </DialogDescription>
          </DialogHeader>

          <DialogPanel>
            <div className="flex flex-col gap-3">
            {/* Inspector Tabs */}
            <div className="flex items-center gap-1 border-b border-border/50 pb-2">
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
                Thread Items ({breakdown.items.length})
              </button>
              <button
                type="button"
                data-fork-filter-tab={activeTab === "summary" ? "active" : "idle"}
                onClick={() => setActiveTab("summary")}
                className="cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors"
              >
                Summary
              </button>
            </div>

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
                              compaction rebuild
                            </span>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-3 font-mono text-2xs text-muted-foreground tabular-nums">
                          <span>
                            {turn.hitRatio !== null ? `${Math.round(turn.hitRatio * 100)}%` : "--"}
                          </span>
                          <span>
                            {turn.inputTokens !== null ? formatShortTokens(turn.inputTokens) : "--"}
                          </span>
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
                        {it.estTokens > 0 ? `~${formatShortTokens(it.estTokens)}` : "meta"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {activeTab === "summary" ? (
              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-lg border border-border/40 bg-foreground/3 p-2.5">
                  <div className="text-2xs text-muted-foreground">Context used</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatShortTokens(breakdown.totalTokens)}
                    {breakdown.maxTokens ? ` / ${formatShortTokens(breakdown.maxTokens)}` : ""}
                  </div>
                </div>
                <div className="rounded-lg border border-border/40 bg-foreground/3 p-2.5">
                  <div className="text-2xs text-muted-foreground">Cached vs New</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatShortTokens(breakdown.cachedTokens)} /{" "}
                    {formatShortTokens(breakdown.freshInputTokens)}
                  </div>
                </div>
                <div className="rounded-lg border border-border/40 bg-foreground/3 p-2.5">
                  <div className="text-2xs text-muted-foreground">Cache hit rate</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {summary.overallHitRatio !== null
                      ? `${Math.round(summary.overallHitRatio * 100)}%`
                      : "--"}
                  </div>
                </div>
                <div className="rounded-lg border border-border/40 bg-foreground/3 p-2.5">
                  <div className="text-2xs text-muted-foreground">Misses / Rebuilds</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {summary.missCount} / {summary.rebuildCount}
                  </div>
                </div>
                <div className="rounded-lg border border-border/40 bg-foreground/3 p-2.5">
                  <div className="text-2xs text-muted-foreground">Re-cached on misses</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {formatShortTokens(summary.totalRecachedTokens)}
                  </div>
                </div>
                <div className="rounded-lg border border-border/40 bg-foreground/3 p-2.5">
                  <div className="text-2xs text-muted-foreground">Thread activity</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {breakdown.userMessages} msgs · {breakdown.toolCalls} tools
                  </div>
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
