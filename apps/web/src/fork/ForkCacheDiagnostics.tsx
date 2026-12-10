/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { useEffect, useState } from "react";
import { useEnvironmentThread } from "../state/threads";
import {
  cacheCauseLabel,
  computeContextComposition,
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
  const composition = thread ? computeContextComposition(thread, usage) : null;
  const now = useAdaptiveNow(summary?.warmUntilMs ?? null);

  if (!thread || !summary || !composition) return null;

  const denom = composition.maxTokens ?? Math.max(1, composition.totalTokens);
  const pct = (n: number) => `${Math.max(0, Math.min(100, (n / denom) * 100)).toFixed(1)}%`;
  const compactTick =
    composition.maxTokens &&
    composition.autoCompactThreshold &&
    composition.autoCompactThreshold < composition.maxTokens
      ? `${((composition.autoCompactThreshold / composition.maxTokens) * 100).toFixed(1)}%`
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

  return (
    <div data-fork-cache-panel="true" className="flex flex-col gap-2.5 px-3 py-2 text-xs">
      <div data-fork-context-breakdown="true" className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-foreground">Context mix</span>
          <span className="font-mono text-2xs text-muted-foreground tabular-nums">
            {formatShortTokens(composition.totalTokens)}
            {composition.maxTokens ? ` / ${formatShortTokens(composition.maxTokens)}` : ""}
          </span>
        </div>

        <div className="relative h-2 w-full">
          <div className="flex h-full w-full gap-px overflow-hidden rounded-full bg-foreground/10">
            <div data-fork-seg="system" style={{ width: pct(composition.systemMcpTokens) }} />
            <div data-fork-seg="tools" style={{ width: pct(composition.toolsTokens) }} />
            <div data-fork-seg="chat" style={{ width: pct(composition.chatTokens) }} />
            <div data-fork-seg="output" style={{ width: pct(composition.outputTokens) }} />
          </div>
          {compactTick ? (
            <div
              className="pointer-events-none absolute -top-0.5 -bottom-0.5 w-px bg-foreground/75"
              style={{ left: compactTick }}
            />
          ) : null}
        </div>

        <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-2xs text-muted-foreground tabular-nums">
          <span className="inline-flex items-center gap-1">
            <span data-fork-swatch="system" className="size-1.5 rounded-xs" />
            Sys/MCP {formatShortTokens(composition.systemMcpTokens)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span data-fork-swatch="tools" className="size-1.5 rounded-xs" />
            Tools {formatShortTokens(composition.toolsTokens)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span data-fork-swatch="chat" className="size-1.5 rounded-xs" />
            Chat {formatShortTokens(composition.chatTokens)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span data-fork-swatch="output" className="size-1.5 rounded-xs" />
            Out {formatShortTokens(composition.outputTokens)}
          </span>
        </div>

        {composition.heaviestTools.length > 0 ? (
          <div className="mt-0.5 flex flex-col gap-0.5 rounded-md border border-border/50 bg-foreground/3 px-2 py-1 text-2xs text-muted-foreground">
            {composition.heaviestTools.map((tool) => (
              <div key={tool.id} className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-foreground/85">{tool.label}</span>
                <span className="shrink-0 font-mono tabular-nums">
                  ~{formatShortTokens(tool.tokens)}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {summary.totalRequests > 0 ? (
        <div
          data-fork-cache-status={cacheTone}
          className="flex flex-col gap-1.5 border-t border-border/40 pt-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">Prompt cache</span>
            <span data-fork-cache-ttl={cacheTone} className="font-mono text-2xs tabular-nums">
              {remainingMs === null
                ? summary.overallHitRatio !== null
                  ? `${Math.round(summary.overallHitRatio * 100)}% hit`
                  : "--"
                : isCold
                  ? `cold · ~${formatShortTokens(summary.recacheIfColdTokens ?? 0)}`
                  : `${formatTtlRemaining(remainingMs)} left${ttlLabel ? ` (${ttlLabel})` : ""}`}
            </span>
          </div>

          {ttlShare !== null ? (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10">
              <div
                data-fork-cache-bar={cacheTone}
                className="h-full rounded-full transition-[width] duration-300"
                style={{ width: `${Math.round(ttlShare * 100)}%` }}
              />
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground tabular-nums">
            <span>
              {summary.overallHitRatio !== null
                ? `${Math.round(summary.overallHitRatio * 100)}% cached`
                : "No cache reads yet"}
            </span>
            <span>
              {summary.missCount} {summary.missCount === 1 ? "miss" : "misses"}
              {summary.rebuildCount > 0 ? ` · ${summary.rebuildCount} rebuild` : ""}
            </span>
          </div>

          {summary.turns.length > 1 ? (
            <div className="flex items-end justify-between gap-2 pt-0.5">
              <div className="flex h-6 items-end gap-1" aria-label="Per-turn cache hit rate">
                {summary.turns.map((turn) => {
                  const h =
                    turn.hitRatio !== null ? Math.max(4, Math.round(turn.hitRatio * 24)) : 6;
                  return (
                    <div
                      key={turn.turnId}
                      data-fork-spark-bar={turn.kind}
                      className="w-2 rounded-t-xs"
                      style={{ height: `${h}px` }}
                    />
                  );
                })}
              </div>
              {summary.lastMiss ? (
                <span
                  data-fork-miss-note="true"
                  className="truncate font-mono text-2xs tabular-nums"
                >
                  miss: {cacheCauseLabel(summary.lastMiss.cause)} (+
                  {formatShortTokens(summary.lastMiss.recachedTokens)})
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
