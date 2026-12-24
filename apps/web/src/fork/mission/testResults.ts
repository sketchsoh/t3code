import { useEffect } from "react";
import * as Option from "effect/Option";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { useTurnItemDetail } from "../../state/queries";
import { useMissionHistory, useMissionMode, useMissionThread } from "./source";
import { type Command, counts, resultState, runsTests } from "./usage/parser";

const commandCountsCache = new WeakMap<Command, ReturnType<typeof counts>>();

function cachedCounts(command: Command | undefined): ReturnType<typeof counts> {
  if (!command) return null;
  if (commandCountsCache.has(command)) return commandCountsCache.get(command) ?? null;
  const parsed = counts(command.output ?? "");
  commandCountsCache.set(command, parsed);
  return parsed;
}

export interface MissionTestResult {
  readonly state: "passed" | "failed" | "none" | "unknown";
  readonly passed: number | null;
  readonly total: number | null;
  readonly command: string | null;
  readonly itemId: string | null;
}

export const UNKNOWN_TEST_RESULT: MissionTestResult = {
  state: "unknown",
  passed: null,
  total: null,
  command: null,
  itemId: null,
};

const NONE_TEST_RESULT: MissionTestResult = {
  ...UNKNOWN_TEST_RESULT,
  state: "none",
};

function fromReported(text: string | null): MissionTestResult {
  const counts = text?.match(/^(\d+) of (\d+)$/);
  if (!counts) return UNKNOWN_TEST_RESULT;
  const passed = Number(counts[1]);
  const total = Number(counts[2]);
  return {
    ...UNKNOWN_TEST_RESULT,
    state: passed === total ? "passed" : "failed",
    passed,
    total,
  };
}

export function useMissionTestResult(key: string | null, enabled: boolean): MissionTestResult {
  const mode = useMissionMode();
  const thread = useMissionThread(enabled && mode === "fixture" ? key : null);
  const state = useMissionHistory(enabled ? key : null);
  const data = state ? Option.getOrNull(state.data) : null;
  const item = data?.turnItems.findLast(
    (i): i is Command => i.type === "command_execution" && runsTests(i.input),
  );
  const ref = item && key ? parseScopedThreadKey(key) : null;
  const revision = item ? turnItemDetailRevision(item) : "";
  const id = JSON.stringify([key, item?.id, revision]);
  const cached = item?.outputOmitted ? readCache(id) : null;
  const detail = useTurnItemDetail(
    ref && item?.outputOmitted && !cached ? { ...ref, itemId: item.id, revision } : null,
  );
  const full = detail.data?.item;
  const command = full?.type === "command_execution" && full.id === item?.id ? full : item;
  const parsed = cached ?? cachedCounts(command);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persist only summary counts for withheld command output
  useEffect(() => {
    if (item?.outputOmitted && parsed && !cached) saveCache(id, parsed);
  }, [item, id, parsed, cached]);
  const hasMoreHistory = state?.history.hasMoreHistory;
  const hasGaps = Boolean(state?.history.gaps?.length);
  const hasDeferredWork = Boolean(data?.turnItems.some((i) => i.deferredWork));
  if (!enabled) return UNKNOWN_TEST_RESULT;
  if (mode === "fixture") return fromReported(thread?.tests ?? null);
  if (!command)
    return data && !hasMoreHistory && !hasGaps && !hasDeferredWork
      ? NONE_TEST_RESULT
      : UNKNOWN_TEST_RESULT;
  return {
    ...UNKNOWN_TEST_RESULT,
    ...parsed,
    state: resultState(command),
    itemId: command.id,
    command: command.input,
  };
}

const storageKey = "mission.test-counts.v1";
type Counts = NonNullable<ReturnType<typeof counts>>;
let memory: Map<string, Counts> | undefined;
function readCache(key: string) {
  if (!memory) {
    memory = new Map();
    try {
      const entries: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(entries))
        for (const entry of entries.slice(-256)) {
          if (
            Array.isArray(entry) &&
            typeof entry[0] === "string" &&
            Number.isSafeInteger(entry[1]?.passed) &&
            entry[1].passed >= 0 &&
            Number.isSafeInteger(entry[1]?.total) &&
            entry[1].total >= 0
          )
            memory.set(entry[0], { passed: entry[1].passed, total: entry[1].total });
        }
    } catch {
      return null;
    }
  }
  return memory.get(key) ?? null;
}
function saveCache(key: string, value: Counts) {
  if (!memory) return;
  memory.set(key, value);
  if (memory.size > 256) memory.delete(memory.keys().next().value ?? "");
  try {
    localStorage.setItem(storageKey, JSON.stringify([...memory]));
  } catch {
    return;
  }
}
