import {
  keptProviderTurns,
  type ContextWindowSnapshot,
} from "@t3tools/client-runtime/state/context-window";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import * as DateTime from "effect/DateTime";

export type CacheTurnKind = "hit" | "miss" | "rebuild" | "unknown";

export type CacheMissCause =
  | "ttl_expired"
  | "model_changed"
  | "session_changed"
  | "compaction"
  | "unknown";

export interface PromptCacheTurnPoint {
  readonly turnId: string;
  readonly hitRatio: number | null;
  readonly kind: CacheTurnKind;
  readonly cause: CacheMissCause | null;
  readonly recachedTokens: number;
  readonly startedAtMs: number;
}

export interface PromptCacheSummary {
  readonly turns: readonly PromptCacheTurnPoint[];
  readonly totalRequests: number;
  readonly overallHitRatio: number | null;
  readonly missCount: number;
  readonly rebuildCount: number;
  readonly totalRecachedTokens: number;
  readonly lastMiss: PromptCacheTurnPoint | null;
  readonly ttlMs: number | null;
  readonly warmUntilMs: number | null;
  readonly recacheIfColdTokens: number | null;
}

export interface ExactContextBreakdown {
  readonly totalTokens: number;
  readonly maxTokens: number | null;
  readonly autoCompactThreshold: number | null;
  readonly cachedTokens: number;
  readonly freshInputTokens: number;
  readonly outputTokens: number;
  readonly reasoningTokens: number;
  readonly userMessages: number;
  readonly toolCalls: number;
  readonly fileEdits: number;
  readonly commands: number;
}

function toEpochMs(value: string | DateTime.Utc | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return DateTime.toEpochMillis(value);
}

export function formatShortTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(tokens >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(tokens));
}

export function formatTtlRemaining(remainingMs: number): string {
  if (remainingMs <= 0) return "cold";
  const totalSec = Math.ceil(remainingMs / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  if (totalSec < 600) {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  }
  return `${Math.round(totalSec / 60)}m`;
}

export function cacheCauseLabel(cause: CacheMissCause | null): string {
  switch (cause) {
    case "ttl_expired":
      return "TTL expired";
    case "model_changed":
      return "model changed";
    case "session_changed":
      return "new session";
    case "compaction":
      return "compaction";
    default:
      return "prefix changed";
  }
}

export function computePromptCacheSummary(
  thread: ThreadStructure,
  contextWindow: ContextWindowSnapshot,
): PromptCacheSummary {
  const turns = keptProviderTurns(thread);
  const points: PromptCacheTurnPoint[] = [];

  let carriedTtlMs: number | null = null;
  let lastWarmUntilMs: number | null = null;
  let prevPrefixTokens: number | null = null;
  let prevModel: string | null = null;
  let prevProviderThreadId: string | null = null;

  let weightedCached = 0;
  let weightedInput = 0;
  let missCount = 0;
  let rebuildCount = 0;
  let totalRecachedTokens = 0;
  let lastMiss: PromptCacheTurnPoint | null = null;

  const attemptToRunId = new Map<string, string>();
  for (const attempt of thread.attempts) {
    attemptToRunId.set(attempt.id, attempt.runId);
  }

  const compactedRunIds = new Set<string>();
  for (const item of thread.turnItems) {
    if (item.type === "compaction" && item.runId !== null) {
      compactedRunIds.add(item.runId);
    }
  }

  for (const turn of turns) {
    const req = turn.tokenUsage;
    const agg = turn.turnTokenUsage;
    const startedAtMs = toEpochMs(turn.startedAt) ?? toEpochMs(turn.completedAt) ?? 0;

    const ttlMs = req?.promptCacheTtlMs ?? carriedTtlMs;
    if (req?.promptCacheTtlMs) carriedTtlMs = req.promptCacheTtlMs;

    const inputTokens = req?.inputTokens ?? agg?.inputTokens ?? null;
    const cachedTokens = req?.cachedInputTokens ?? agg?.cachedInputTokens ?? null;
    const cacheCreation = agg?.cacheCreationTokens ?? null;

    const hitRatio =
      inputTokens !== null && inputTokens > 0 && cachedTokens !== null
        ? Math.max(0, Math.min(1, cachedTokens / inputTokens))
        : null;

    if (inputTokens !== null && inputTokens > 0 && cachedTokens !== null) {
      weightedInput += inputTokens;
      weightedCached += cachedTokens;
    }

    let kind: CacheTurnKind = hitRatio === null ? "unknown" : "hit";
    let cause: CacheMissCause | null = null;
    let recachedTokens = 0;

    const turnRunId =
      turn.runAttemptId !== null ? attemptToRunId.get(turn.runAttemptId) : undefined;
    const hadCompaction = turnRunId !== undefined && compactedRunIds.has(turnRunId);

    if (prevPrefixTokens !== null && inputTokens !== null && prevPrefixTokens >= 2000) {
      const growth = Math.max(0, inputTokens - prevPrefixTokens);
      const excessWrite =
        cacheCreation !== null ? Math.max(0, cacheCreation - growth) : null;
      const missThreshold = Math.max(2000, prevPrefixTokens * 0.05);

      const flaggedByWrite = excessWrite !== null && excessWrite >= missThreshold;
      const flaggedByDrop =
        excessWrite === null && hitRatio !== null && hitRatio < 0.5 && prevPrefixTokens >= 4000;

      if (flaggedByWrite || flaggedByDrop) {
        recachedTokens = excessWrite ?? Math.round(prevPrefixTokens * (1 - (hitRatio ?? 0)));
        if (hadCompaction) {
          kind = "rebuild";
          cause = "compaction";
          rebuildCount += 1;
        } else {
          kind = "miss";
          missCount += 1;
          totalRecachedTokens += recachedTokens;
          if (prevModel !== null && turn.model !== null && turn.model !== prevModel) {
            cause = "model_changed";
          } else if (
            prevProviderThreadId !== null &&
            turn.providerThreadId !== null &&
            turn.providerThreadId !== prevProviderThreadId
          ) {
            cause = "session_changed";
          } else if (lastWarmUntilMs !== null && startedAtMs > lastWarmUntilMs) {
            cause = "ttl_expired";
          } else {
            cause = "unknown";
          }
        }
      }
    }

    const point: PromptCacheTurnPoint = {
      turnId: turn.id,
      hitRatio,
      kind,
      cause,
      recachedTokens,
      startedAtMs,
    };
    points.push(point);
    if (kind === "miss") lastMiss = point;

    if (inputTokens !== null && inputTokens > 0) prevPrefixTokens = inputTokens;
    if (turn.model) prevModel = turn.model;
    if (turn.providerThreadId) prevProviderThreadId = turn.providerThreadId;

    const explicitExpiry = toEpochMs(req?.promptCacheExpiresAt);
    const updatedMs = toEpochMs(req?.updatedAt) ?? toEpochMs(turn.completedAt) ?? startedAtMs;
    if (explicitExpiry !== null) {
      lastWarmUntilMs = explicitExpiry;
    } else if (ttlMs !== null && updatedMs > 0) {
      lastWarmUntilMs = updatedMs + ttlMs;
    }
  }

  if (lastWarmUntilMs === null && carriedTtlMs !== null) {
    const snapMs = toEpochMs(contextWindow.updatedAt);
    if (snapMs !== null) lastWarmUntilMs = snapMs + carriedTtlMs;
  }

  return {
    turns: points.slice(-12),
    totalRequests: points.length,
    overallHitRatio: weightedInput > 0 ? weightedCached / weightedInput : null,
    missCount,
    rebuildCount,
    totalRecachedTokens,
    lastMiss,
    ttlMs: carriedTtlMs,
    warmUntilMs: lastWarmUntilMs,
    recacheIfColdTokens: contextWindow.inputTokens ?? contextWindow.usedTokens ?? null,
  };
}

export function computeExactContextBreakdown(
  thread: ThreadStructure,
  contextWindow: ContextWindowSnapshot,
): ExactContextBreakdown {
  const totalTokens = Math.max(0, contextWindow.usedTokens);
  const maxTokens =
    contextWindow.maxTokens != null && contextWindow.maxTokens > 0
      ? contextWindow.maxTokens
      : null;

  // Read exact wire token counts from the newest turn snapshot (falling back to contextWindow).
  const turns = keptProviderTurns(thread);
  const latest = turns.at(-1) ?? null;
  const latestReq = latest?.tokenUsage ?? null;
  const latestAgg = latest?.turnTokenUsage ?? null;

  const rawInput = latestReq?.inputTokens ?? contextWindow.inputTokens ?? totalTokens;
  const directCached = latestReq?.cachedInputTokens ?? contextWindow.cachedInputTokens ?? null;
  let cachedTokens = 0;
  if (directCached !== null && directCached > 0) {
    cachedTokens = Math.min(totalTokens, directCached);
  } else if (
    latestAgg &&
    latestAgg.inputTokens != null &&
    latestAgg.inputTokens > 0 &&
    latestAgg.cachedInputTokens != null &&
    latestAgg.cachedInputTokens > 0
  ) {
    const ratio = Math.max(0, Math.min(1, latestAgg.cachedInputTokens / latestAgg.inputTokens));
    cachedTokens = Math.min(totalTokens, Math.round(rawInput * ratio));
  }
  const outputTokens = Math.max(0, latestReq?.outputTokens ?? contextWindow.outputTokens ?? 0);
  const reasoningTokens = Math.max(
    0,
    latestReq?.reasoningOutputTokens ?? contextWindow.reasoningOutputTokens ?? 0,
  );
  const freshInputTokens = Math.max(0, rawInput - cachedTokens);

  let userMessages = 0;
  let toolCalls = 0;
  let fileEdits = 0;
  let commands = 0;

  for (const item of thread.turnItems) {
    if (item.type === "user_message") userMessages += 1;
    else if (item.type === "file_change") fileEdits += 1;
    else if (item.type === "command_execution") commands += 1;
    else if (
      item.type === "dynamic_tool" ||
      item.type === "file_search" ||
      item.type === "web_search" ||
      item.type.includes("tool")
    ) {
      toolCalls += 1;
    }
  }

  return {
    totalTokens,
    maxTokens,
    autoCompactThreshold: contextWindow.autoCompactThreshold ?? null,
    cachedTokens,
    freshInputTokens,
    outputTokens,
    reasoningTokens,
    userMessages,
    toolCalls: toolCalls + fileEdits + commands,
    fileEdits,
    commands,
  };
}
