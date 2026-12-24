/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import {
  keptProviderTurns,
  type ContextWindowSnapshot,
} from "@t3tools/client-runtime/state/context-window";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";

export type CacheTurnKind = "hit" | "miss" | "rebuild" | "unknown";

export type CacheMissCause =
  | "ttl_expired"
  | "model_changed"
  | "session_changed"
  | "compaction"
  | "unknown";

export interface PromptCacheTurnPoint {
  readonly index: number;
  readonly turnId: string;
  readonly model: string | null;
  readonly inputTokens: number | null;
  readonly cachedTokens: number | null;
  readonly cacheCreationTokens: number | null;
  readonly outputTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly hitRatio: number | null;
  readonly kind: CacheTurnKind;
  readonly cause: CacheMissCause | null;
  readonly recachedTokens: number;
  readonly startedAtMs: number;
  readonly completedAtMs: number | null;
  readonly durationMs: number | null;
  readonly tokensPerSec: number | null;
}

export interface PromptCacheSummary {
  readonly allTurns: readonly PromptCacheTurnPoint[];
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
  readonly cumulativeTotalTokens: number;
  readonly cumulativeCachedRead: number;
  readonly cumulativeUncachedInput: number;
  readonly cumulativeCacheWrite: number;
  readonly cumulativeOutput: number;
  readonly cumulativeReasoning: number;
  readonly cumulativeReply: number;
  readonly lastSpeedTokPerSec: number | null;
  readonly avgSpeedTokPerSec: number | null;
  readonly activeTurnStartedAtMs: number | null;
  readonly activeTurnOutputTokens: number;
  readonly activeWaits: readonly ToolWait[];
}

export type ContextItemCategory =
  | "user"
  | "assistant"
  | "reasoning"
  | "tool"
  | "command"
  | "file_edit"
  | "compaction";

export interface ContextThreadItemEntry {
  readonly id: string;
  readonly index: number;
  readonly category: ContextItemCategory;
  readonly toolGroup: string | null;
  readonly typeLabel: string;
  readonly title: string;
  readonly detail: string | null;
  readonly estTokens: number;
  readonly omitted: boolean;
}

export interface ToolUsageGroup {
  readonly name: string;
  readonly count: number;
  readonly estTokens: number;
  readonly omittedCount: number;
}

export interface ExactContextBreakdown {
  readonly totalTokens: number;
  readonly maxTokens: number | null;
  readonly freeTokens: number;
  readonly autoCompactThreshold: number | null;
  readonly instructionsTokens: number;
  readonly turn1BaselineTokens: number | null;
  readonly toolsTokens: number;
  readonly conversationTokens: number;
  readonly userTokens: number;
  readonly assistantTokens: number;
  readonly reasoningEstTokens: number;
  readonly cachedTokens: number;
  readonly freshInputTokens: number;
  readonly outputTokens: number;
  readonly reasoningTokens: number;
  readonly userMessages: number;
  readonly assistantMessages: number;
  readonly toolCalls: number;
  readonly fileEdits: number;
  readonly commands: number;
  readonly compactions: number;
  readonly toolGroups: readonly ToolUsageGroup[];
  readonly items: readonly ContextThreadItemEntry[];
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
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens >= 10_000_000 ? 1 : 2)}M`;
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(tokens >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(tokens));
}

export function formatDurationShort(ms: number | null): string {
  if (ms === null || ms < 0) return "--";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const mins = Math.floor(sec / 60);
  const remSec = Math.round(sec % 60);
  return `${mins}m ${remSec}s`;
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

type ToolWait = { start: number; end: number };

// Intersect waits with the turn and subtract the union, since parallel tools overlap.
export function generationTimeMs(start: number, end: number, waits: readonly ToolWait[]) {
  let cursor = start;
  let elapsed = 0;
  for (const wait of waits) {
    if (wait.start >= end) break;
    if (wait.end <= cursor) continue;
    elapsed += Math.max(0, wait.start - cursor);
    cursor = Math.max(cursor, wait.end);
  }
  return elapsed + Math.max(0, end - cursor);
}

export function turnOutputRate(tokens: number, elapsedMs: number | null) {
  return elapsedMs !== null && elapsedMs > 0 && tokens > 0 ? (tokens * 1000) / elapsedMs : null;
}

export function formatTokPerSec(speed: number | null): string {
  if (speed === null || !Number.isFinite(speed) || speed <= 0) return "--";
  if (speed >= 100) return `${Math.round(speed)} tok/s`;
  return `${speed.toFixed(1)} tok/s`;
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

const SAFE_JSON_MAX_CHARS = 200_000;
const SAFE_JSON_MAX_DEPTH = 8;

function walkJsonLength(value: unknown, depth: number, remaining: number): number {
  if (remaining <= 0 || value === null || value === undefined) return 0;
  if (typeof value === "string") return Math.min(remaining, value.length);
  if (typeof value === "number" || typeof value === "boolean") {
    return Math.min(remaining, String(value).length);
  }
  if (depth >= SAFE_JSON_MAX_DEPTH || typeof value !== "object") return 0;
  if (Array.isArray(value)) {
    let total = 2;
    for (let i = 0; i < value.length && total < remaining; i += 1) {
      if (i > 0) total += 1;
      total += walkJsonLength(value[i], depth + 1, remaining - total);
    }
    return Math.min(remaining, total);
  }
  let total = 2;
  let first = true;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (total >= remaining) break;
    if (!first) total += 1;
    first = false;
    total += key.length + 3;
    if (total >= remaining) break;
    total += walkJsonLength(entry, depth + 1, remaining - total);
  }
  return Math.min(remaining, total);
}

function safeJsonLength(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "string") return value.length;
  return walkJsonLength(value, 0, SAFE_JSON_MAX_CHARS);
}

function extractToolDetail(input: unknown): string | null {
  if (typeof input === "string") {
    const trimmed = input.trim();
    return trimmed ? trimmed.slice(0, 120).replace(/\s+/g, " ") : null;
  }
  if (!input || typeof input !== "object") return null;
  const rec = input as Record<string, unknown>;
  for (const key of [
    "Path",
    "path",
    "file_path",
    "CommandLine",
    "command",
    "query",
    "url",
    "pattern",
    "ToolName",
    "ServerName",
  ]) {
    const val = rec[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim().slice(0, 120).replace(/\s+/g, " ");
    }
  }
  return null;
}

function formatToolGroupName(rawName: string | null | undefined): string {
  if (!rawName) return "Tool";
  const cleaned = rawName.trim();
  if (!cleaned) return "Tool";
  if (cleaned.startsWith("mcp__")) {
    const parts = cleaned.slice(5).split("__");
    return parts.length >= 2 ? `${parts[0]}:${parts.slice(1).join("_")}` : parts[0] || cleaned;
  }
  return cleaned;
}

export function computePromptCacheSummary(
  thread: OrchestrationV2ThreadProjection,
  contextWindow: ContextWindowSnapshot,
): PromptCacheSummary {
  const turns = keptProviderTurns(thread);
  const points: PromptCacheTurnPoint[] = [];

  let carriedTtlMs: number | null = null;
  let lastWarmUntilMs: number | null = null;
  let prevPrefixTokens: number | null = null;
  let prevAggInputTokens: number | null = null;
  let prevModel: string | null = null;
  let prevProviderThreadId: string | null = null;

  let weightedCached = 0;
  let weightedInput = 0;
  let missCount = 0;
  let rebuildCount = 0;
  let totalRecachedTokens = 0;
  let lastMiss: PromptCacheTurnPoint | null = null;

  let cumulativeCachedRead = 0;
  let cumulativeUncachedInput = 0;
  let cumulativeCacheWrite = 0;
  let cumulativeOutput = 0;
  let cumulativeReasoning = 0;
  let speedTotalOut = 0;
  let speedTotalSec = 0;
  let lastSpeedTokPerSec: number | null = null;

  const attemptToRunId = new Map<string, string>();
  for (const attempt of thread.attempts) {
    attemptToRunId.set(attempt.id, attempt.runId);
  }

  const compactedRunIds = new Set<string>();
  const waitsByTurn = new Map<string, ToolWait[]>();
  const waitsByRun = new Map<string, ToolWait[]>();
  let activeWaits: ToolWait[] = [];

  for (const item of thread.turnItems) {
    if (item.type === "compaction" && item.runId !== null) {
      compactedRunIds.add(item.runId);
    }
    if (
      item.type !== "command_execution" &&
      item.type !== "dynamic_tool" &&
      item.type !== "file_change" &&
      item.type !== "file_search" &&
      item.type !== "web_search" &&
      item.type !== "approval_request" &&
      item.type !== "user_input_request"
    )
      continue;
    const start = toEpochMs(item.startedAt);
    const end =
      toEpochMs(item.completedAt) ??
      (item.status === "running" || item.status === "waiting"
        ? Infinity
        : toEpochMs(item.updatedAt));
    const id = item.providerTurnId ?? item.runId;
    if (start === null || end === null || start >= end || !id) continue;
    const map = item.providerTurnId ? waitsByTurn : waitsByRun;
    const waits = map.get(id) ?? [];
    waits.push({ start, end });
    map.set(id, waits);
  }

  let turnIndex = 0;
  for (const turn of turns) {
    turnIndex += 1;
    const req = turn.tokenUsage;
    const agg = turn.turnTokenUsage;
    const startedAtMs = toEpochMs(turn.startedAt) ?? toEpochMs(turn.completedAt) ?? 0;
    const completedAtMs = toEpochMs(turn.completedAt);
    const durationMs =
      completedAtMs !== null && startedAtMs > 0 && completedAtMs >= startedAtMs
        ? completedAtMs - startedAtMs
        : null;

    const ttlMs = req?.promptCacheTtlMs ?? carriedTtlMs;
    if (req?.promptCacheTtlMs) carriedTtlMs = req.promptCacheTtlMs;

    const inputTokens = req?.inputTokens ?? agg?.inputTokens ?? null;
    const cachedTokens = req?.cachedInputTokens ?? agg?.cachedInputTokens ?? null;
    const cacheCreation = agg?.cacheCreationTokens ?? null;
    const outputTokens = req?.outputTokens ?? agg?.outputTokens ?? null;
    const reasoningTokens = req?.reasoningOutputTokens ?? agg?.reasoningTokens ?? null;

    // Cumulative totals use turn-level aggregates when available (covers multi-step tool turns)
    const turnIn = agg?.inputTokens ?? req?.inputTokens ?? 0;
    const turnCached = agg?.cachedInputTokens ?? req?.cachedInputTokens ?? 0;
    const turnWrite = agg?.cacheCreationTokens ?? 0;
    const turnOut = agg?.outputTokens ?? req?.outputTokens ?? 0;
    const turnReason = agg?.reasoningTokens ?? req?.reasoningOutputTokens ?? 0;

    cumulativeCachedRead += Math.max(0, turnCached);
    cumulativeUncachedInput += Math.max(0, turnIn - turnCached);
    cumulativeCacheWrite += Math.max(0, turnWrite);
    cumulativeOutput += Math.max(0, turnOut);
    cumulativeReasoning += Math.max(0, turnReason);

    const turnRunId =
      turn.runAttemptId !== null ? attemptToRunId.get(turn.runAttemptId) : undefined;
    const waits = [
      ...(waitsByTurn.get(turn.id) ?? []),
      ...(turnRunId ? (waitsByRun.get(turnRunId) ?? []) : []),
    ].sort((a, b) => a.start - b.start);
    if (turn === turns.at(-1) && completedAtMs === null) activeWaits = waits;
    const generationMs =
      durationMs !== null && completedAtMs !== null
        ? generationTimeMs(startedAtMs, completedAtMs, waits)
        : null;
    const tokensPerSec = agg?.localCommand ? null : turnOutputRate(turnOut, generationMs);
    if (tokensPerSec !== null && generationMs !== null) {
      lastSpeedTokPerSec = tokensPerSec;
      speedTotalOut += turnOut;
      speedTotalSec += generationMs / 1000;
    }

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

    const hadCompaction = turnRunId !== undefined && compactedRunIds.has(turnRunId);

    const aggInputTokens = agg?.inputTokens ?? null;
    if (prevPrefixTokens !== null && inputTokens !== null && prevPrefixTokens >= 2000) {
      const aggGrowth =
        aggInputTokens !== null && prevAggInputTokens !== null
          ? Math.max(0, aggInputTokens - prevAggInputTokens)
          : null;
      const excessWrite =
        cacheCreation !== null && aggGrowth !== null
          ? Math.max(0, cacheCreation - aggGrowth)
          : null;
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
      index: turnIndex,
      turnId: turn.id,
      model: turn.model ?? null,
      inputTokens,
      cachedTokens,
      cacheCreationTokens: cacheCreation,
      outputTokens,
      reasoningTokens,
      hitRatio,
      kind,
      cause,
      recachedTokens,
      startedAtMs,
      completedAtMs,
      durationMs,
      tokensPerSec,
    };
    points.push(point);
    if (kind === "miss") lastMiss = point;

    if (inputTokens !== null && inputTokens > 0) prevPrefixTokens = inputTokens;
    if (aggInputTokens !== null && aggInputTokens > 0) prevAggInputTokens = aggInputTokens;
    if (turn.model) prevModel = turn.model;
    if (turn.providerThreadId) prevProviderThreadId = turn.providerThreadId;

    const explicitExpiry = toEpochMs(req?.promptCacheExpiresAt);
    const updatedMs = toEpochMs(req?.updatedAt) ?? completedAtMs ?? startedAtMs;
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

  const latestTurn = points.at(-1);
  const aggregate = turns.at(-1)?.turnTokenUsage;
  const activeTurnStartedAtMs =
    latestTurn && latestTurn.completedAtMs === null && latestTurn.startedAtMs > 0
      ? latestTurn.startedAtMs
      : null;
  const activeTurnOutputTokens =
    activeTurnStartedAtMs &&
    aggregate &&
    !aggregate.localCommand &&
    aggregate.usageStatus !== "unavailable"
      ? (aggregate.outputTokens ?? 0)
      : 0;

  const cumulativeReply =
    cumulativeOutput >= cumulativeReasoning
      ? cumulativeOutput - cumulativeReasoning
      : cumulativeOutput;
  const cumulativeTotalTokens =
    cumulativeCachedRead + cumulativeUncachedInput + cumulativeCacheWrite + cumulativeOutput;

  return {
    allTurns: points,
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
    cumulativeTotalTokens,
    cumulativeCachedRead,
    cumulativeUncachedInput,
    cumulativeCacheWrite,
    cumulativeOutput,
    cumulativeReasoning,
    cumulativeReply,
    lastSpeedTokPerSec,
    avgSpeedTokPerSec: speedTotalSec > 0 ? speedTotalOut / speedTotalSec : null,
    activeTurnStartedAtMs,
    activeTurnOutputTokens,
    activeWaits,
  };
}

export function computeExactContextBreakdown(
  thread: OrchestrationV2ThreadProjection,
  contextWindow: ContextWindowSnapshot,
): ExactContextBreakdown {
  const totalTokens = Math.max(0, contextWindow.usedTokens);
  const maxTokens =
    contextWindow.maxTokens != null && contextWindow.maxTokens > 0 ? contextWindow.maxTokens : null;
  const freeTokens = maxTokens !== null ? Math.max(0, maxTokens - totalTokens) : 0;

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

  // Build message lookup for deduped textOmitted items
  const messageTextById = new Map<string, string>();
  for (const message of thread.messages) {
    if (message.text) messageTextById.set(message.id, message.text);
  }

  // Only count items after the latest compaction so the breakdown reflects the live window
  let lastCompactionIdx = -1;
  let compactions = 0;
  for (let i = 0; i < thread.turnItems.length; i += 1) {
    if (thread.turnItems[i]?.type === "compaction") {
      lastCompactionIdx = i;
      compactions += 1;
    }
  }
  const activeItems =
    lastCompactionIdx >= 0 ? thread.turnItems.slice(lastCompactionIdx) : thread.turnItems;

  let userMessages = 0;
  let assistantMessages = 0;
  let toolCalls = 0;
  let fileEdits = 0;
  let commands = 0;

  let rawUserEst = 0;
  let rawAssistantEst = 0;
  let rawReasoningEst = 0;
  let rawToolsEst = 0;
  let firstUserTokens = 0;

  const toolGroupMap = new Map<
    string,
    { count: number; estTokens: number; omittedCount: number }
  >();
  const items: ContextThreadItemEntry[] = [];

  let itemIdx = 0;
  for (const item of activeItems) {
    itemIdx += 1;

    let category: ContextItemCategory | null = null;
    let toolGroup: string | null = null;
    let typeLabel = item.type.replaceAll("_", " ");
    let title = item.title?.trim() ?? "";
    let detail: string | null = null;
    let chars = 0;
    let omitted = false;

    switch (item.type) {
      case "user_message": {
        userMessages += 1;
        category = "user";
        typeLabel = "User";
        const body = item.text || messageTextById.get(item.messageId) || "";
        chars = body.length + item.attachments.length * 1200;
        title = title || body.trim().slice(0, 96).replace(/\s+/g, " ") || "User message";
        const est = Math.max(1, Math.round(chars / 3.8));
        if (userMessages === 1) firstUserTokens = est;
        rawUserEst += est;
        break;
      }
      case "assistant_message": {
        assistantMessages += 1;
        category = "assistant";
        typeLabel = "Assistant";
        const body = item.text || messageTextById.get(item.messageId) || "";
        chars = body.length;
        title = title || body.trim().slice(0, 96).replace(/\s+/g, " ") || "Assistant reply";
        rawAssistantEst += Math.round(chars / 3.8);
        break;
      }
      case "reasoning": {
        category = "reasoning";
        typeLabel = "Reasoning";
        chars = item.text.length;
        omitted = Boolean(item.textOmitted);
        title = title || item.text.trim().slice(0, 96).replace(/\s+/g, " ") || "Reasoning";
        rawReasoningEst += Math.round(chars / 3.8);
        break;
      }
      case "proposed_plan": {
        category = "assistant";
        typeLabel = "Plan";
        chars = item.markdown.length;
        title = title || item.markdown.trim().slice(0, 96).replace(/\s+/g, " ") || "Proposed plan";
        rawAssistantEst += Math.round(chars / 3.8);
        break;
      }
      case "command_execution": {
        commands += 1;
        toolCalls += 1;
        category = "command";
        toolGroup = "Shell";
        typeLabel = "Shell";
        chars = item.input.length + (item.output?.length ?? 0);
        omitted = Boolean(item.outputOmitted);
        title = title || item.input.trim().slice(0, 96).replace(/\s+/g, " ") || "Shell command";
        detail = item.input.trim().slice(0, 120).replace(/\s+/g, " ");
        rawToolsEst += Math.max(20, Math.round(chars / 3.8));
        break;
      }
      case "file_change": {
        fileEdits += 1;
        toolCalls += 1;
        category = "file_edit";
        toolGroup = "File edit";
        typeLabel = "Edit";
        chars =
          item.fileName.length +
          (item.diffStr?.length ?? 0) +
          (item.oldStr?.length ?? 0) +
          (item.newStr?.length ?? 0) +
          safeJsonLength(item.changes);
        title = item.fileName;
        detail =
          item.additions !== undefined || item.deletions !== undefined
            ? `+${item.additions ?? 0} -${item.deletions ?? 0}`
            : null;
        rawToolsEst += Math.max(20, Math.round(chars / 3.8));
        break;
      }
      case "file_search": {
        toolCalls += 1;
        category = "tool";
        toolGroup = "File search";
        typeLabel = "File search";
        chars = (item.pattern?.length ?? 0) + safeJsonLength(item.results);
        title = title || item.pattern || "File search";
        detail = item.results ? `${item.results.length} results` : null;
        rawToolsEst += Math.max(15, Math.round(chars / 3.8));
        break;
      }
      case "web_search": {
        toolCalls += 1;
        category = "tool";
        toolGroup = "Web search";
        typeLabel = "Web search";
        chars = (item.patterns?.join(" ").length ?? 0) + safeJsonLength(item.results);
        title = title || item.patterns?.join(", ") || "Web search";
        detail = item.results ? `${item.results.length} sites` : null;
        rawToolsEst += Math.max(20, Math.round(chars / 3.8));
        break;
      }
      case "subagent": {
        toolCalls += 1;
        category = "tool";
        toolGroup = "Subagent";
        typeLabel = "Subagent";
        chars = item.prompt.length + (item.result?.length ?? 0);
        omitted = Boolean(item.promptOmitted || item.resultOmitted);
        title = title || item.prompt.trim().slice(0, 96).replace(/\s+/g, " ") || "Subagent";
        rawToolsEst += Math.max(30, Math.round(chars / 3.8));
        break;
      }
      case "dynamic_tool": {
        toolCalls += 1;
        category = "tool";
        toolGroup = formatToolGroupName(item.toolName);
        typeLabel = toolGroup;
        chars = safeJsonLength(item.input) + safeJsonLength(item.output);
        omitted = Boolean(item.outputOmitted);
        detail = extractToolDetail(item.input);
        title = title || detail || toolGroup;
        rawToolsEst += Math.max(20, Math.round(chars / 3.8));
        break;
      }
      case "compaction": {
        category = "compaction";
        typeLabel = "Compaction";
        chars = item.summary?.length ?? 0;
        title = title || "Context compacted";
        rawAssistantEst += Math.round(chars / 3.8);
        break;
      }
      default:
        break;
    }

    if (category !== null) {
      const estTokens = Math.max(0, Math.round(chars / 3.8));
      items.push({
        id: item.id,
        index: itemIdx,
        category,
        toolGroup,
        typeLabel,
        title,
        detail,
        estTokens,
        omitted,
      });

      if (toolGroup !== null) {
        const existing = toolGroupMap.get(toolGroup);
        if (existing) {
          existing.count += 1;
          existing.estTokens += Math.max(20, estTokens);
          if (omitted) existing.omittedCount += 1;
        } else {
          toolGroupMap.set(toolGroup, {
            count: 1,
            estTokens: Math.max(20, estTokens),
            omittedCount: omitted ? 1 : 0,
          });
        }
      }
    }
  }

  // Turn #1 inputTokens minus the first user message gives the provider-measured system+schemas baseline
  const firstTurn = turns[0] ?? null;
  const firstTurnIn =
    firstTurn?.tokenUsage?.inputTokens ?? firstTurn?.turnTokenUsage?.inputTokens ?? null;
  const turn1BaselineTokens =
    firstTurnIn !== null && firstTurnIn > 0 ? Math.max(0, firstTurnIn - firstUserTokens) : null;

  const rawConversationEst = rawUserEst + rawAssistantEst + rawReasoningEst;
  const rawActiveContentEst = rawConversationEst + rawToolsEst;

  // Reconcile estimates with exact provider totalTokens so segments always sum cleanly to totalTokens
  let instructionsTokens = 0;
  let toolsTokens = 0;
  let conversationTokens = 0;
  let userTokens = rawUserEst;
  let assistantTokens = rawAssistantEst;
  let reasoningEstTokens = rawReasoningEst;

  if (totalTokens > 0) {
    if (rawActiveContentEst <= totalTokens) {
      // System prompt + rules + MCP schemas baseline (use Turn 1 wire measurement when sensible, else ~24k-32k realistic cap)
      const measuredBase =
        turn1BaselineTokens !== null && turn1BaselineTokens <= Math.max(60_000, totalTokens * 0.45)
          ? turn1BaselineTokens
          : Math.min(28_000, Math.round(totalTokens * 0.25));
      instructionsTokens = Math.min(measuredBase, Math.max(0, totalTokens - rawActiveContentEst));

      // Any remaining gap comes from wire-omitted tool outputs, screenshots, and compacted history
      const unexplained = Math.max(0, totalTokens - instructionsTokens - rawActiveContentEst);
      if (unexplained > 0) {
        // Weight unexplained tokens toward tools (which have outputOmitted on the wire) vs conversation/images
        const toolWeight = Math.max(1, toolCalls * 3 + rawToolsEst / 100);
        const convWeight = Math.max(
          1,
          (userMessages + assistantMessages) * 2 + rawConversationEst / 100,
        );
        const toolShare = toolCalls > 0 ? toolWeight / (toolWeight + convWeight) : 0.15;
        toolsTokens = rawToolsEst + Math.round(unexplained * toolShare);
        conversationTokens = Math.max(0, totalTokens - instructionsTokens - toolsTokens);
        if (rawConversationEst > 0) {
          const convScale = conversationTokens / rawConversationEst;
          userTokens = Math.round(rawUserEst * convScale);
          if (rawReasoningEst > 0) {
            assistantTokens = Math.round(rawAssistantEst * convScale);
            reasoningEstTokens = Math.max(0, conversationTokens - userTokens - assistantTokens);
          } else {
            assistantTokens = Math.max(0, conversationTokens - userTokens);
            reasoningEstTokens = 0;
          }
        } else {
          userTokens = 0;
          assistantTokens = conversationTokens;
          reasoningEstTokens = 0;
        }
      } else {
        toolsTokens = rawToolsEst;
        conversationTokens = rawConversationEst;
      }
    } else {
      // Over-estimated chars (e.g. dense code): scale proportionally while keeping baseline if valid
      const base =
        turn1BaselineTokens !== null
          ? Math.min(turn1BaselineTokens, Math.round(totalTokens * 0.6))
          : 0;
      const budget = Math.max(0, totalTokens - base);
      const scale = rawActiveContentEst > 0 ? budget / rawActiveContentEst : 0;
      instructionsTokens = base;
      toolsTokens = Math.round(rawToolsEst * scale);
      conversationTokens = Math.max(0, totalTokens - instructionsTokens - toolsTokens);
      userTokens = Math.round(rawUserEst * scale);
      assistantTokens = Math.round(rawAssistantEst * scale);
      reasoningEstTokens = Math.max(0, conversationTokens - userTokens - assistantTokens);
    }
  }

  const toolGroups: ToolUsageGroup[] = [...toolGroupMap.entries()]
    .map(([name, stats]) => ({
      name,
      count: stats.count,
      estTokens: stats.estTokens,
      omittedCount: stats.omittedCount,
    }))
    .toSorted((a, b) => b.estTokens - a.estTokens || b.count - a.count);

  return {
    totalTokens,
    maxTokens,
    freeTokens,
    autoCompactThreshold: contextWindow.autoCompactThreshold ?? null,
    instructionsTokens,
    turn1BaselineTokens,
    toolsTokens,
    conversationTokens,
    userTokens,
    assistantTokens,
    reasoningEstTokens,
    cachedTokens,
    freshInputTokens,
    outputTokens,
    reasoningTokens,
    userMessages,
    assistantMessages,
    toolCalls,
    fileEdits,
    commands,
    compactions,
    toolGroups,
    items,
  };
}
