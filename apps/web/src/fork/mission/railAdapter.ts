import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { useEffect } from "react";

import { useOwnerWindow } from "~/lib/ownerWindow";
import {
  DEFAULT_DETAILS_RAIL_WIDTH,
  getForkSettings,
  isForkRailDockable,
  subscribeForkSettings,
  updateForkSettings,
  useForkSettings,
} from "../forkSettings";
import { usePanelAnimationSettings, usePanelPresence } from "../../panelAnimations";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../../terminalUiStateStore";
import { useMissionStore, type MissionDrawer, type MissionRail } from "./stores";
import { useMissionMode } from "./source";

/** Covers the longest panel duration Settings offers. */
const RAIL_SWITCH_MS = 450;

function readTerminalOpen(threadKey: string | null): boolean {
  if (threadKey === null) return false;
  const ref = parseScopedThreadKey(threadKey);
  if (ref === null) return false;
  return selectThreadTerminalUiState(
    useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
    ref,
  ).terminalOpen;
}

function writeTerminalOpen(threadKey: string | null, open: boolean): void {
  if (threadKey === null) return;
  const ref = parseScopedThreadKey(threadKey);
  if (ref === null) return;
  if (readTerminalOpen(threadKey) === open) return;
  useTerminalUiStateStore.getState().setTerminalOpen(ref, open);
}

function writeDetailsRail(open: boolean): void {
  if (getForkSettings().detailsRailOpen === open) return;
  updateForkSettings({ detailsRailOpen: open });
}

export function missionRailFromDetails(
  open: boolean,
  current: MissionRail | null,
): MissionRail | null {
  if (open) return "details";
  return current === "details" ? null : current;
}

export function missionDrawerFromTerminal(
  open: boolean,
  current: MissionDrawer | null,
): MissionDrawer | null {
  if (open) return "terminal";
  return current === "terminal" ? null : current;
}

export interface PanelAdapterPorts {
  readonly readThreadDrawer: (threadKey: string) => MissionDrawer | null;
  readonly writeThreadDrawer: (threadKey: string, drawer: MissionDrawer | null) => void;
  readonly readTerminalOpen: (threadKey: string) => boolean;
  readonly writeTerminalOpen: (threadKey: string, open: boolean) => void;
}

/**
 * Coordinates the per-thread Timeline drawer with that thread's stock terminal drawer.
 * Terminal open state stays in its own store and is never copied into the mission store.
 */
export function createThreadDrawerCoordinator(ports: PanelAdapterPorts) {
  return {
    onThreadDrawerChange(
      threadKey: string,
      previous: MissionDrawer | null,
      next: MissionDrawer | null,
    ): void {
      if (previous === next) return;
      if (next === "timeline") {
        ports.writeTerminalOpen(threadKey, false);
      }
    },
    onThreadTerminalChange(threadKey: string, wasOpen: boolean, isOpen: boolean): void {
      if (wasOpen === isOpen) return;
      if (isOpen && ports.readThreadDrawer(threadKey) === "timeline") {
        ports.writeThreadDrawer(threadKey, null);
      }
    },
    readActiveDrawer(threadKey: string | null): MissionDrawer | null {
      if (threadKey === null || threadKey === "") return null;
      const missionDrawer = ports.readThreadDrawer(threadKey);
      if (missionDrawer === "timeline") return "timeline";
      return ports.readTerminalOpen(threadKey) ? "terminal" : null;
    },
  };
}

/** The terminal loads lazily. Closing Timeline first would drop the chat and lift it again. */
function closeTimelineOnceTerminalShows(threadKey: string): void {
  const deadline = performance.now() + 600;
  const check = () => {
    if (!readTerminalOpen(threadKey)) return;
    const shown = [
      ...document.querySelectorAll('[data-thread-terminal-drawer][data-terminal-owner="drawer"]'),
    ].some((drawer) => drawer.getClientRects().length > 0);
    if (shown || performance.now() > deadline)
      useMissionStore.getState().setThreadDrawer(threadKey, null);
    else window.requestAnimationFrame(check);
  };
  check();
}

const defaultCoordinator = createThreadDrawerCoordinator({
  readThreadDrawer: (threadKey) => useMissionStore.getState().drawerByThread[threadKey] ?? null,
  writeThreadDrawer: (threadKey) => closeTimelineOnceTerminalShows(threadKey),
  readTerminalOpen,
  writeTerminalOpen,
});

export function useMissionThreadDrawer(threadKey: string | null): MissionDrawer | null {
  const mode = useMissionMode();
  const legacyDrawer = useMissionStore((state) => state.drawer);
  const threadDrawer = useMissionStore((state) =>
    threadKey === null || threadKey === "" ? null : (state.drawerByThread[threadKey] ?? null),
  );
  const terminalOpen = useTerminalUiStateStore((state) => {
    if (mode !== "live" || threadKey === null || threadKey === "") return false;
    const ref = parseScopedThreadKey(threadKey);
    if (ref === null) return false;
    return selectThreadTerminalUiState(state.terminalUiStateByThreadKey, ref).terminalOpen;
  });
  if (mode !== "live") return legacyDrawer;
  if (threadDrawer === "timeline") return "timeline";
  return terminalOpen ? "terminal" : null;
}

let railSwitchTimer: number | undefined;

/** Marks one docked rail replacing the other, so they crossfade in place and the chat stays still. */
function markRailSwitch(next: MissionRail | null, previous: MissionRail | null): void {
  const root = document.documentElement;
  window.clearTimeout(railSwitchTimer);
  if (next === null || previous === null || !isForkRailDockable(document)) {
    root.removeAttribute("data-mission-rail-switch");
    return;
  }
  root.setAttribute("data-mission-rail-switch", next);
  railSwitchTimer = window.setTimeout(
    () => root.removeAttribute("data-mission-rail-switch"),
    RAIL_SWITCH_MS,
  );
}

let detailsSyncUsers = 0;
let stopDetailsSync: (() => void) | null = null;

function retainDetailsRailSync(): () => void {
  detailsSyncUsers += 1;
  if (detailsSyncUsers === 1) {
    const store = useMissionStore;
    let syncing = false;
    const unsubscribeMission = store.subscribe((state, previous) => {
      if (state.rail === previous.rail) return;
      markRailSwitch(state.rail, previous.rail);
      if (syncing) return;
      syncing = true;
      writeDetailsRail(state.rail === "details");
      syncing = false;
    });
    const unsubscribeDetails = subscribeForkSettings(() => {
      if (syncing) return;
      syncing = true;
      const next = missionRailFromDetails(getForkSettings().detailsRailOpen, store.getState().rail);
      if (next !== store.getState().rail) store.setState({ rail: next });
      syncing = false;
    });
    if (getForkSettings().detailsRailOpen && store.getState().rail !== "details") {
      syncing = true;
      store.setState({ rail: "details" });
      syncing = false;
    }
    stopDetailsSync = () => {
      unsubscribeMission();
      unsubscribeDetails();
      stopDetailsSync = null;
    };
  }
  return () => {
    detailsSyncUsers = Math.max(0, detailsSyncUsers - 1);
    if (detailsSyncUsers === 0) {
      stopDetailsSync?.();
    }
  };
}

function mirrorMissionRailAttribute(
  doc: Document,
  rail: MissionRail | null,
  width: number,
): () => void {
  const root = doc.documentElement;
  root.setAttribute("data-mission-rail", rail ?? "");
  root.style.setProperty("--mission-rail-width", `${width}px`);
  return () => {
    root.removeAttribute("data-mission-rail");
  };
}

/**
 * One adapter between the mission rail/drawer and the stock details rail and terminal store.
 * Global rail sync runs once in the main window only; drawer coordination is strictly per thread.
 */
export function useMissionPanelAdapter(threadKey: string | null): void {
  const mode = useMissionMode();
  const live = mode === "live";
  const rail = useMissionStore((state) => state.rail);
  const detailsRailWidth = useForkSettings().detailsRailWidth;
  const railWidth = live ? detailsRailWidth : DEFAULT_DETAILS_RAIL_WIDTH;
  const ownerWindow = useOwnerWindow();
  const isMainWindow = typeof window !== "undefined" && ownerWindow === window;
  useDetailsRailSync(live && isMainWindow);
  useTerminalSync(threadKey, live);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the mission rail onto the owning window root attribute used to reserve its width
  useEffect(
    () => mirrorMissionRailAttribute(ownerWindow.document, rail, railWidth),
    [ownerWindow, rail, railWidth],
  );
}

function useDetailsRailSync(enabled: boolean): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- single main-window bidirectional adapter between mission rail and stock details rail
  useEffect(() => {
    if (!enabled) return;
    return retainDetailsRailSync();
  }, [enabled]);
}

function useTerminalSync(threadKey: string | null, enabled: boolean): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- coordinates the active thread's mission timeline drawer with its own terminal store without copying or touching other threads
  useEffect(() => {
    if (!enabled || threadKey === null || threadKey === "") return;
    const ref = parseScopedThreadKey(threadKey);
    if (ref === null) return;
    let syncing = false;
    const unsubscribeMission = useMissionStore.subscribe((state, previous) => {
      if (syncing) return;
      const next = state.drawerByThread[threadKey] ?? null;
      const prev = previous.drawerByThread[threadKey] ?? null;
      if (next === prev) return;
      syncing = true;
      defaultCoordinator.onThreadDrawerChange(threadKey, prev, next);
      syncing = false;
    });
    const unsubscribeTerminal = useTerminalUiStateStore.subscribe((state, previous) => {
      if (syncing) return;
      const open = selectThreadTerminalUiState(state.terminalUiStateByThreadKey, ref).terminalOpen;
      const wasOpen = selectThreadTerminalUiState(
        previous.terminalUiStateByThreadKey,
        ref,
      ).terminalOpen;
      if (open === wasOpen) return;
      syncing = true;
      defaultCoordinator.onThreadTerminalChange(threadKey, wasOpen, open);
      syncing = false;
    });
    return () => {
      unsubscribeMission();
      unsubscribeTerminal();
    };
  }, [threadKey, enabled]);
}

export function useDisplayedRail(kind: MissionRail) {
  const open = useMissionStore((state) => state.rail === kind);
  const { active, durationMs } = usePanelAnimationSettings();
  const { present } = usePanelPresence(open, kind, active, kind, durationMs);
  return { present, leaving: present && !open };
}
