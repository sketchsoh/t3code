/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import * as Option from "effect/Option";
import * as DateTime from "effect/DateTime";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { UsageSummaryInput } from "@t3tools/contracts/usage";
import { useMissionHistoryReader, useMissionThreads } from "../source";
import { runsTests, resultState } from "./parser";

function summarize(data: OrchestrationV2ThreadProjection, partial: boolean) {
  const failed = new Set<string>();
  const repeats = new Map<string, number>();
  const orderedItems = [...data.turnItems].sort((a, b) => a.ordinal - b.ordinal);
  for (const i of orderedItems) {
    if (i.type !== "command_execution" || !i.runId || !runsTests(i.input)) continue;
    const name = i.input.trim();
    if (failed.has(name)) repeats.set(i.runId, (repeats.get(i.runId) ?? 0) + 1);
    const state = resultState(i);
    if (state === "failed") failed.add(name);
    else if (state === "passed") failed.delete(name);
  }
  return data.runs.flatMap((run) => {
    if (!run.completedAt) return [];
    const end = DateTime.toEpochMillis(run.completedAt);
    const duration = run.startedAt ? end - DateTime.toEpochMillis(run.startedAt) : null;
    return [
      {
        provider: String(run.providerInstanceId),
        end,
        duration,
        repeats: partial ? null : (repeats.get(run.id) ?? 0),
      },
    ];
  });
}
interface Sample {
  readonly updatedAt: number | null;
  readonly runs: ReturnType<typeof summarize>;
}

/** Each thread costs about 0.1 MB to read, so older ones wait for a click. */
const FIRST_READ = 100;
const CONCURRENT_READS = 4;
const CACHE_KEY = "t3code:mission-agent-usage:v2";
const CACHE_LIMIT = 2000;

type Read = NonNullable<ReturnType<typeof useMissionHistoryReader>>;
type Wanted = readonly [key: string, updatedAt: number | null];

function loadCache(): ReadonlyMap<string, Sample> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "[]");
    return new Map(Array.isArray(stored) ? stored : []);
  } catch {
    return new Map();
  }
}

const BATCH_FLUSH_MS = 150;
const BATCH_FLUSH_COUNT = 8;

/** Reads outlive a render, so one finished thread never restarts the others. */
function createReader() {
  let state = {
    samples: loadCache(),
    failed: new Map<string, number | null>() as ReadonlyMap<string, number | null>,
    retryEpoch: 0,
  };
  const listeners = new Set<() => void>();
  const active = new Map<string, () => void>();
  let queue: readonly Wanted[] = [];
  let pendingSamples: Map<string, Sample> | null = null;
  let pendingFailed: Map<string, number | null> | null = null;
  let pendingCount = 0;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let saveHandle: number | null = null;
  let saveUsesIdle = false;

  const set = (next: typeof state) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const flush = () => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (pendingCount === 0) return;
    const samples = pendingSamples ?? state.samples;
    const failed = pendingFailed ?? state.failed;
    pendingSamples = null;
    pendingFailed = null;
    pendingCount = 0;
    set({ ...state, samples, failed });
  };
  const save = () => {
    if (saveHandle !== null) return;
    const write = () => {
      saveHandle = null;
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify([...state.samples].slice(-CACHE_LIMIT)));
      } catch {
        // A full store only costs a second read next time.
      }
    };
    if (typeof window.requestIdleCallback === "function") {
      saveUsesIdle = true;
      saveHandle = window.requestIdleCallback(write);
    } else {
      saveUsesIdle = false;
      saveHandle = window.setTimeout(write, 0);
    }
  };
  const start = (read: Read, [key, updatedAt]: Wanted) => {
    let finished = false;
    let stop = () => {};
    const finish = (runs: Sample["runs"] | null) => {
      if (finished) return;
      finished = true;
      queueMicrotask(() => {
        if (!active.has(key)) return;
        stop();
        active.delete(key);
        if (runs === null) {
          pendingFailed ??= new Map(state.failed);
          pendingFailed.set(key, updatedAt);
        } else {
          pendingSamples ??= new Map(state.samples);
          pendingSamples.delete(key);
          pendingSamples.set(key, { updatedAt, runs });
          pendingFailed ??= new Map(state.failed);
          pendingFailed.delete(key);
        }
        pendingCount += 1;
        fill(read);
        if (active.size === 0 || pendingCount >= BATCH_FLUSH_COUNT) {
          flush();
        } else if (flushTimer === null) {
          flushTimer = setTimeout(flush, BATCH_FLUSH_MS);
        }
        if (active.size === 0) save();
      });
    };
    const timer = setTimeout(() => finish(null), 10_000);
    const unsubscribe = read(key, (thread) => {
      if (Option.isSome(thread.data))
        finish(
          summarize(
            thread.data.value,
            thread.history.hasMoreHistory ||
              !!thread.history.gaps?.length ||
              thread.data.value.turnItems.some((item) => item.deferredWork),
          ),
        );
      else if (Option.isSome(thread.error)) finish(null);
    });
    stop = () => {
      clearTimeout(timer);
      unsubscribe();
    };
    active.set(key, stop);
  };
  const fill = (read: Read) => {
    while (active.size < CONCURRENT_READS) {
      const [next, ...rest] = queue;
      if (next === undefined) return;
      queue = rest;
      if (!active.has(next[0])) start(read, next);
    }
  };
  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    want: (read: Read, wanted: readonly Wanted[]) => {
      queue = wanted;
      fill(read);
    },
    retryFailed: () => {
      flush();
      set({ ...state, failed: new Map(), retryEpoch: state.retryEpoch + 1 });
    },
    stop: () => {
      queue = [];
      for (const stop of active.values()) stop();
      const hadActive = active.size > 0;
      active.clear();
      flush();
      if (hadActive) save();
      if (saveHandle !== null && !hadActive) {
        if (saveUsesIdle && typeof window.cancelIdleCallback === "function") {
          window.cancelIdleCallback(saveHandle);
        } else {
          window.clearTimeout(saveHandle);
        }
        saveHandle = null;
      }
    },
  };
}
let sharedReader: ReturnType<typeof createReader> | null = null;
const usageReader = () => (sharedReader ??= createReader());

export const WORK_KINDS = ["All work", "Interface", "Fixes", "Research"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
export function isWorkKind(value: unknown): value is WorkKind {
  return WORK_KINDS.some((kind) => kind === value);
}

export interface AgentStats {
  readonly runs: number;
  readonly medianMs: number | null;
  /** Null when no thread's full command history was available. */
  readonly reruns: number | null;
  readonly wins: number;
  readonly races: number;
}

export interface HistoryRow {
  readonly provider: string;
  readonly end: number;
  readonly duration: number | null;
  readonly repeats: number | null;
  readonly thread: {
    readonly key: string;
    readonly environmentId: string;
    readonly raceId: string | null;
    readonly won: boolean;
  };
}

export function computeAgentStats(
  list: readonly HistoryRow[],
  judged: ReadonlySet<string>,
): AgentStats | null {
  if (list.length === 0) return null;
  const times = list
    .flatMap((r) => (r.duration !== null && r.duration >= 0 ? [r.duration] : []))
    .sort((a, b) => a - b);
  const low = times[Math.floor((times.length - 1) / 2)];
  const high = times[Math.floor(times.length / 2)];
  const complete = list.filter((r) => r.repeats !== null);
  const raced = list.flatMap(({ thread }) =>
    thread.raceId && judged.has(thread.raceId) ? [{ id: thread.raceId, won: thread.won }] : [],
  );
  return {
    runs: list.length,
    medianMs: low === undefined || high === undefined ? null : (low + high) / 2,
    reruns: complete.length ? complete.reduce((sum, r) => sum + (r.repeats ?? 0), 0) : null,
    wins: new Set(raced.flatMap((r) => (r.won ? [r.id] : []))).size,
    races: new Set(raced.map((r) => r.id)).size,
  };
}

function work(title: string) {
  if (/\b(fix(es)?|bug|regression|broken|repair)\b/i.test(title)) return "Fixes";
  if (/\b(ui|ux|interface|design|layout|style|css|button|sidebar)\b/i.test(title))
    return "Interface";
  if (/\b(research|investigate|explore|compare|audit|review)\b/i.test(title)) return "Research";
  return null;
}
export function useHistory(
  environments: readonly { environmentId: string }[],
  range: UsageSummaryInput,
  kind: WorkKind,
) {
  const read = useMissionHistoryReader();
  const threads = useMissionThreads();
  const reader = usageReader();
  const { samples, failed, retryEpoch } = useSyncExternalStore(reader.subscribe, reader.get);
  const [readOlder, setReadOlder] = useState(false);
  const since = Date.parse(range.sinceTime ?? range.sinceDay + "T00:00:00");
  const until = Date.parse(range.untilTime ?? range.untilDay + "T23:59:59.999");
  const matching = Array.from(threads.values())
    .filter(
      (t) =>
        read &&
        environments.some((e) => e.environmentId === t.environmentId) &&
        (t.updatedAt === null || t.updatedAt >= since) &&
        (kind === "All work" || work(t.title) === kind),
    )
    .toSorted((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  const selected = matching.filter(
    (t, index) => readOlder || index < FIRST_READ || samples.has(t.key),
  );
  const selectionKey = selected
    .map((t) => `${t.key}\0${t.updatedAt ?? ""}\0${t.state === "running" ? 1 : 0}`)
    .join("\n");
  const syncWanted = useEffectEvent(
    (currentRead: Read, _selectionKey: string, _retryEpoch: number) => {
      const wanted: Wanted[] = selected.flatMap((t) => {
        const sample = samples.get(t.key);
        if (sample && (sample.updatedAt === t.updatedAt || t.state === "running")) return [];
        if (failed.has(t.key) && failed.get(t.key) === t.updatedAt) return [];
        return [[t.key, t.updatedAt]];
      });
      reader.want(currentRead, wanted);
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the current range's unread threads to the shared reader
  useEffect(() => {
    if (read) syncWanted(read, selectionKey, retryEpoch);
  }, [read, selectionKey, retryEpoch]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases thread subscriptions when the tab closes
  useEffect(() => reader.stop, [reader]);
  const rows = selected.flatMap((t) =>
    (samples.get(t.key)?.runs ?? [])
      .filter((r) => r.end >= since && r.end <= until)
      .map((r) => ({ ...r, thread: t })),
  );
  const judged = new Set(
    rows.flatMap((r) => (r.thread.won && r.thread.raceId ? [r.thread.raceId] : [])),
  );
  return {
    read: selected.filter((t) => samples.has(t.key) || failed.has(t.key)).length,
    failed: selected.filter((t) => failed.has(t.key)).length,
    retryFailed: reader.retryFailed,
    total: selected.length,
    older: matching.length - selected.length,
    /** Threads whose early commands the server did not send, so repeated tests are unknown. */
    partial: new Set(rows.flatMap((r) => (r.repeats === null ? [r.thread.key] : []))).size,
    readOlder: () => setReadOlder(true),
    rows,
    judged,
    stats(matches: (row: (typeof rows)[number]) => boolean): AgentStats | null {
      return computeAgentStats(rows.filter(matches), judged);
    },
  };
}
