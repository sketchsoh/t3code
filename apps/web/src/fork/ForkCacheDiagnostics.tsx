/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { useEffect, useState } from "react";
import { useEnvironmentThread } from "../state/threads";
import {
  cacheCauseLabel,
  computeExactContextBreakdown,
  computePromptCacheSummary,
  formatShortTokens,
  formatTtlRemaining,
} from "./promptCache";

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

  return (
    <section
      data-fork-cache-panel="true"
      className="flex flex-col gap-2 px-3 py-2 text-xs"
    >
      {/* Unified Context Row (matches native UsageRow geometry) */}
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] items-center gap-x-3">
        <span className="text-muted-foreground">Context</span>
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
      </div>

      {/* Exact wire token split + thread activity counts */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-2xs text-muted-foreground tabular-nums">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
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

      {/* Prompt Cache Row (matches native UsageRow geometry) */}
      {summary.totalRequests > 0 ? (
        <div
          data-fork-cache-status={cacheTone}
          className="flex flex-col gap-1.5 pt-0.5"
        >
          <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] items-center gap-x-3">
            <span className="text-muted-foreground">Cache</span>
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
          </div>

          {summary.lastMiss || remainingMs !== null ? (
            <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground tabular-nums">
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
        </div>
      ) : null}
    </section>
  );
}
