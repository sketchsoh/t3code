import { useSyncExternalStore } from "react";
import {
  applyWallpaperToDocument,
  FORK_WALLPAPERS,
  resolveActiveWallpaper,
  type ForkWallpaperMode,
} from "./ForkWallpaperPool";

export type ForkReadingVeil = "balanced" | "deep" | "off";

export interface ForkSettingsState {
  readonly dockedDetailsRail: boolean;
  readonly detailsRailWidth: number;
  readonly detailsRailOpen: boolean;
  readonly showNewThreadLaunchpad: boolean;
  readonly readingVeil: ForkReadingVeil;
  readonly wallpaperMode: ForkWallpaperMode;
  readonly wallpaperId: string;
}

const SETTINGS_KEY = "dern.fork.settings.v1";

export const DEFAULT_DETAILS_RAIL_WIDTH = 268;
export const MIN_DETAILS_RAIL_WIDTH = 220;
export const MAX_DETAILS_RAIL_WIDTH = 460;

const DEFAULT_FORK_SETTINGS: ForkSettingsState = {
  dockedDetailsRail: true,
  detailsRailWidth: DEFAULT_DETAILS_RAIL_WIDTH,
  detailsRailOpen: true,
  showNewThreadLaunchpad: true,
  readingVeil: "balanced",
  wallpaperMode: "auto-daily",
  wallpaperId: FORK_WALLPAPERS[0]!.id,
};

let currentState: ForkSettingsState = readInitialSettings();
const listeners = new Set<() => void>();

function readInitialSettings(): ForkSettingsState {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_FORK_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ForkSettingsState>;
    const readingVeil: ForkReadingVeil =
      parsed.readingVeil === "balanced" ||
      parsed.readingVeil === "deep" ||
      parsed.readingVeil === "off"
        ? parsed.readingVeil
        : DEFAULT_FORK_SETTINGS.readingVeil;
    const wallpaperMode: ForkWallpaperMode =
      parsed.wallpaperMode === "auto-daily" ||
      parsed.wallpaperMode === "auto-session" ||
      parsed.wallpaperMode === "pinned"
        ? parsed.wallpaperMode
        : DEFAULT_FORK_SETTINGS.wallpaperMode;
    const wallpaperId = FORK_WALLPAPERS.some((w) => w.id === parsed.wallpaperId)
      ? (parsed.wallpaperId as string)
      : DEFAULT_FORK_SETTINGS.wallpaperId;
    const detailsRailWidth =
      typeof parsed.detailsRailWidth === "number" && Number.isFinite(parsed.detailsRailWidth)
        ? Math.max(
            MIN_DETAILS_RAIL_WIDTH,
            Math.min(MAX_DETAILS_RAIL_WIDTH, Math.round(parsed.detailsRailWidth)),
          )
        : DEFAULT_DETAILS_RAIL_WIDTH;
    return {
      dockedDetailsRail:
        typeof parsed.dockedDetailsRail === "boolean"
          ? parsed.dockedDetailsRail
          : DEFAULT_FORK_SETTINGS.dockedDetailsRail,
      detailsRailWidth,
      detailsRailOpen:
        typeof parsed.detailsRailOpen === "boolean"
          ? parsed.detailsRailOpen
          : DEFAULT_FORK_SETTINGS.detailsRailOpen,
      showNewThreadLaunchpad:
        typeof parsed.showNewThreadLaunchpad === "boolean"
          ? parsed.showNewThreadLaunchpad
          : DEFAULT_FORK_SETTINGS.showNewThreadLaunchpad,
      readingVeil,
      wallpaperMode,
      wallpaperId,
    };
  } catch {
    return DEFAULT_FORK_SETTINGS;
  }
}

export function applyForkSettingsToDocument(state: ForkSettingsState = currentState): void {
  const root = document.documentElement;
  root.dataset.forkDockedRail = state.dockedDetailsRail ? "true" : "false";
  root.dataset.forkVeil = state.readingVeil;
  const resolved = resolveActiveWallpaper({
    mode: state.wallpaperMode,
    pinnedId: state.wallpaperId,
  });
  applyWallpaperToDocument(resolved.wallpaper);
}

export function updateForkSettings(patch: Partial<ForkSettingsState>): void {
  currentState = { ...currentState, ...patch };
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(currentState));
  } catch {
    // Ignore storage errors
  }
  applyForkSettingsToDocument(currentState);
  for (const listener of listeners) listener();
}

export function getForkSettings(): ForkSettingsState {
  return currentState;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useForkSettings(): ForkSettingsState {
  return useSyncExternalStore(subscribe, getForkSettings, getForkSettings);
}

let railDockable = false;
const railDockableListeners = new Set<() => void>();

/** Whether the current thread can show the docked details rail; the header toggle then drives the rail instead of the stock card. */
export function setForkRailDockable(next: boolean): void {
  if (railDockable === next) return;
  railDockable = next;
  for (const listener of railDockableListeners) listener();
}

export function useForkRailDockable(): boolean {
  return useSyncExternalStore(
    (listener) => {
      railDockableListeners.add(listener);
      return () => railDockableListeners.delete(listener);
    },
    () => railDockable,
    () => false,
  );
}
