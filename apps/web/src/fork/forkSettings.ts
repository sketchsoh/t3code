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
  readonly showNewThreadLaunchpad: boolean;
  readonly readingVeil: ForkReadingVeil;
  readonly wallpaperMode: ForkWallpaperMode;
  readonly wallpaperId: string;
}

const SETTINGS_KEY = "dern.fork.settings.v1";

const DEFAULT_FORK_SETTINGS: ForkSettingsState = {
  dockedDetailsRail: true,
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
    return {
      dockedDetailsRail:
        typeof parsed.dockedDetailsRail === "boolean"
          ? parsed.dockedDetailsRail
          : DEFAULT_FORK_SETTINGS.dockedDetailsRail,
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
