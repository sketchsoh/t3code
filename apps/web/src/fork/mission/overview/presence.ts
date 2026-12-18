import { useEffect, useState } from "react";

import { exitMs as exitDuration, prefersReducedMotion } from "../motion";
import type { MissionHarness } from "../source";

export function usePresence(present: boolean, exitMs: number) {
  const [shown, setShown] = useState(present);
  const leaving = shown && !present && !prefersReducedMotion();
  if (!leaving && shown !== present) setShown(present);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the exiting element mounted until its CSS exit finishes
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setShown(false), exitDuration(exitMs));
    return () => window.clearTimeout(timer);
  }, [leaving, exitMs]);
  return { mounted: shown || present, leaving };
}

export function usePresenceValue<T>(value: T | null, exitMs: number) {
  const [shown, setShown] = useState<T | null>(value);
  const leaving = shown !== null && value === null && !prefersReducedMotion();
  if (!leaving && shown !== value) setShown(value);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the exiting value mounted until its CSS exit finishes
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setShown(null), exitDuration(exitMs));
    return () => window.clearTimeout(timer);
  }, [leaving, exitMs]);
  return { value: value ?? shown, leaving };
}

interface SwapEntry<T> {
  readonly key: string;
  readonly node: T;
}

export function useSwapExit<T>(key: string, node: T, exitMs: number) {
  const [tracked, setTracked] = useState<{
    readonly current: SwapEntry<T>;
    readonly exiting: SwapEntry<T> | null;
  }>({
    current: { key, node },
    exiting: null,
  });

  if (tracked.current.key !== key) {
    const nextExiting =
      prefersReducedMotion() || tracked.current.node === null ? null : tracked.current;
    setTracked({
      current: { key, node },
      exiting: nextExiting,
    });
  }

  const exitingKey = tracked.exiting?.key ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- remove the outgoing view once its CSS exit transition ends
  useEffect(() => {
    if (exitingKey === null) return;
    const timer = window.setTimeout(() => {
      setTracked((state) =>
        state.exiting?.key === exitingKey ? { ...state, exiting: null } : state,
      );
    }, exitDuration(exitMs));
    return () => window.clearTimeout(timer);
  }, [exitingKey, exitMs]);

  return tracked.exiting;
}

export function useKeptHarnesses(items: readonly MissionHarness[], exitMs: number) {
  const [prev, setPrev] = useState<readonly MissionHarness[]>(items);
  const [leaving, setLeaving] = useState<readonly MissionHarness[]>([]);
  const [order, setOrder] = useState<readonly string[]>(() => items.map((item) => item.id));

  const ids = new Set(items.map((item) => item.id));
  const removed = prev.filter((item) => !ids.has(item.id));
  const prevIds = new Set(prev.map((item) => item.id));
  const changed = items.length !== prev.length || items.some((item) => !prevIds.has(item.id));

  if (changed) {
    const reduced = prefersReducedMotion();
    const stillLeaving = reduced
      ? []
      : [
          ...leaving.filter((item) => !ids.has(item.id)),
          ...removed.filter((item) => !leaving.some((old) => old.id === item.id)),
        ];
    const keptIds = new Set([...ids, ...stillLeaving.map((item) => item.id)]);
    const nextOrder = order.filter((id) => keptIds.has(id));
    for (const item of items) {
      if (!nextOrder.includes(item.id)) nextOrder.push(item.id);
    }
    setPrev(items);
    setLeaving(stillLeaving);
    setOrder(nextOrder);
  }

  const leavingKey = leaving.map((item) => item.id).join("|");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep removed harness rows mounted while collapsing
  useEffect(() => {
    if (leavingKey.length === 0) return;
    const timer = window.setTimeout(() => {
      setLeaving([]);
      setOrder((cur) => cur.filter((id) => !leavingKey.split("|").includes(id)));
    }, exitDuration(exitMs));
    return () => window.clearTimeout(timer);
  }, [leavingKey, exitMs]);

  const rows: { readonly harness: MissionHarness; readonly leaving: boolean }[] = [];
  const leavingMap = new Map(leaving.map((item) => [item.id, item]));
  const currentMap = new Map(items.map((item) => [item.id, item]));
  const emitted = new Set<string>();
  for (const id of order) {
    const live = currentMap.get(id);
    if (live) {
      rows.push({ harness: live, leaving: false });
      emitted.add(id);
    } else {
      const dead = leavingMap.get(id);
      if (dead) {
        rows.push({ harness: dead, leaving: true });
        emitted.add(id);
      }
    }
  }
  for (const item of items) {
    if (!emitted.has(item.id)) {
      rows.push({ harness: item, leaving: false });
    }
  }
  return rows;
}
