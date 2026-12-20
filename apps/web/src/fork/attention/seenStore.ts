import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import {
  withSeen,
  type AttentionItem,
  type AttentionKind,
  type SeenState,
} from "./attention.logic";

const SEEN_KEY = "dern.fork.seen.v1";
const WRITE_DEBOUNCE_MS = 150;
const Seen = Schema.Struct({
  since: Schema.Number,
  seen: Schema.Record(Schema.String, Schema.Number),
});
const decodeSeen = Schema.decodeUnknownSync(Schema.fromJsonString(Seen));
const encodeSeen = Schema.encodeSync(Schema.fromJsonString(Seen));
/** Until tracking has begun nothing is unread. */
const NOT_STARTED: SeenState = { since: Number.MAX_SAFE_INTEGER, seen: {} };

const listenersByKind: Record<AttentionKind, Set<() => void>> = {
  workflows: new Set(),
  pullRequests: new Set(),
  issues: new Set(),
};
const allListeners = new Set<() => void>();

let cachedRaw: string | null = null;
let cachedState: SeenState = NOT_STARTED;
let stateByKind: Record<AttentionKind, SeenState> = {
  workflows: NOT_STARTED,
  pullRequests: NOT_STARTED,
  issues: NOT_STARTED,
};
let hasRead = false;
let dirty = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let lifecycleBound = false;

function readRawFromStorage(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(SEEN_KEY);
  } catch (error) {
    console.error("[LOCALSTORAGE] Could not read stored value.", error);
    return null;
  }
}

function parseRaw(raw: string | null): SeenState {
  if (raw === null) return NOT_STARTED;
  try {
    return decodeSeen(raw);
  } catch (error) {
    console.error("[LOCALSTORAGE] Could not decode stored value.", error);
    return NOT_STARTED;
  }
}

function clearFlushTimer() {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

function setAllKinds(state: SeenState) {
  cachedState = state;
  stateByKind = { workflows: state, pullRequests: state, issues: state };
}

function notifyKind(kind: AttentionKind) {
  for (const listener of listenersByKind[kind]) listener();
  for (const listener of allListeners) listener();
}

function notifyAll() {
  for (const kind of ["workflows", "pullRequests", "issues"] as const) {
    for (const listener of listenersByKind[kind]) listener();
  }
  for (const listener of allListeners) listener();
}

function flushPendingWrite() {
  clearFlushTimer();
  if (!dirty) return;
  dirty = false;
  if (typeof window === "undefined") return;
  try {
    const serialized = encodeSeen(cachedState);
    window.localStorage.setItem(SEEN_KEY, serialized);
    cachedRaw = serialized;
  } catch (error) {
    console.error("[LOCALSTORAGE] Could not update stored value.", error);
  }
}

function syncFromStorage(raw: string | null) {
  clearFlushTimer();
  dirty = false;
  cachedRaw = raw;
  setAllKinds(parseRaw(raw));
  hasRead = true;
}

function handleStorageEvent(event: StorageEvent) {
  if (event.key !== SEEN_KEY && event.key !== null) return;
  syncFromStorage(readRawFromStorage());
  notifyAll();
}

function ensureLifecycleListeners() {
  if (lifecycleBound || typeof window === "undefined") return;
  lifecycleBound = true;
  window.addEventListener("storage", handleStorageEvent);
  window.addEventListener("pagehide", flushPendingWrite);
  window.addEventListener("beforeunload", flushPendingWrite);
}

function scheduleFlush() {
  ensureLifecycleListeners();
  dirty = true;
  if (flushTimer !== null) return;
  // Flush the leading write immediately so external storage resets see a changed raw value,
  // then coalesce rapid follow-up updates into one trailing write after the debounce window.
  flushPendingWrite();
  flushTimer = setTimeout(flushPendingWrite, WRITE_DEBOUNCE_MS);
}

function ensureFreshCache(): SeenState {
  const raw = readRawFromStorage();
  if (!hasRead || raw !== cachedRaw) {
    syncFromStorage(raw);
  }
  return cachedState;
}

function getSnapshot(): SeenState {
  return ensureFreshCache();
}

function getKindSnapshot(kind: AttentionKind): SeenState {
  ensureFreshCache();
  return stateByKind[kind];
}

function getServerSnapshot(): SeenState {
  return NOT_STARTED;
}

function subscribeAll(onStoreChange: () => void): () => void {
  ensureLifecycleListeners();
  allListeners.add(onStoreChange);
  return () => {
    allListeners.delete(onStoreChange);
  };
}

function subscribeKind(kind: AttentionKind, onStoreChange: () => void): () => void {
  ensureLifecycleListeners();
  listenersByKind[kind].add(onStoreChange);
  return () => {
    listenersByKind[kind].delete(onStoreChange);
  };
}

function update(kind: AttentionKind | null, change: (state: SeenState) => SeenState) {
  const current = ensureFreshCache();
  const starting = current.since === NOT_STARTED.since;
  const base = starting ? { since: Date.now(), seen: {} } : current;
  const next = change(base);
  if (!starting && next === current) return;
  if (kind === null || starting) {
    setAllKinds(next);
    scheduleFlush();
    notifyAll();
    return;
  }
  cachedState = next;
  stateByKind[kind] = next;
  scheduleFlush();
  notifyKind(kind);
}

export const startSeenTracking = () => update(null, (state) => state);

export const markSeen = (
  kind: AttentionKind,
  items: ReadonlyArray<Pick<AttentionItem, "id" | "version">>,
) => update(kind, (state) => withSeen(state, kind, items));

export const useSeenState = (): SeenState =>
  useSyncExternalStore(subscribeAll, getSnapshot, getServerSnapshot);

export const useKindSeenState = (kind: AttentionKind): SeenState =>
  useSyncExternalStore(
    (onStoreChange) => subscribeKind(kind, onStoreChange),
    () => getKindSnapshot(kind),
    getServerSnapshot,
  );
