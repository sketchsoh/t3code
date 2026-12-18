import { useOwnerWindow } from "../lib/ownerWindow";
import { useSyncExternalStore } from "react";
import {
  applyWallpaperToDocument,
  FORK_WALLPAPERS,
  resolveActiveWallpaper,
  type ForkWallpaperMode,
} from "./ForkWallpaperPool";

export interface ForkSettingsState {
  readonly dockedDetailsRail: boolean;
  readonly detailsRailWidth: number;
  readonly detailsRailOpen: boolean;
  readonly showNewThreadLaunchpad: boolean;
  readonly richTables: boolean;
  /** Chat canvas tint over the wallpaper, 0 (wallpaper fully visible) to 100 (solid). */
  readonly veilStrength: number;
  readonly wallpaperMode: ForkWallpaperMode;
  readonly wallpaperId: string;
}

const SETTINGS_KEY = "dern.fork.settings.v1";

export const DEFAULT_VEIL_STRENGTH = 80;
const LEGACY_VEIL_STRENGTH: Readonly<Record<string, number>> = { off: 40, balanced: 80, deep: 95 };

export const DEFAULT_DETAILS_RAIL_WIDTH = 268;
export const MIN_DETAILS_RAIL_WIDTH = 220;
export const MAX_DETAILS_RAIL_WIDTH = 460;

const DEFAULT_FORK_SETTINGS: ForkSettingsState = {
  dockedDetailsRail: true,
  detailsRailWidth: DEFAULT_DETAILS_RAIL_WIDTH,
  detailsRailOpen: true,
  showNewThreadLaunchpad: true,
  richTables: true,
  veilStrength: DEFAULT_VEIL_STRENGTH,
  wallpaperMode: "auto-daily",
  wallpaperId: FORK_WALLPAPERS[0]!.id,
};

function clampVeilStrength(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function clampDetailsRailWidth(value: number): number {
  return Math.max(MIN_DETAILS_RAIL_WIDTH, Math.min(MAX_DETAILS_RAIL_WIDTH, Math.round(value)));
}

let currentState: ForkSettingsState = readInitialSettings();
let lastAppliedWallpaperKey: string | null = null;
const listeners = new Set<() => void>();

function readInitialSettings(): ForkSettingsState {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_FORK_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ForkSettingsState>;
    const legacy = (parsed as { readingVeil?: unknown }).readingVeil;
    const veilStrength =
      typeof parsed.veilStrength === "number" && Number.isFinite(parsed.veilStrength)
        ? clampVeilStrength(parsed.veilStrength)
        : typeof legacy === "string" && legacy in LEGACY_VEIL_STRENGTH
          ? LEGACY_VEIL_STRENGTH[legacy]!
          : DEFAULT_VEIL_STRENGTH;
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
        ? clampDetailsRailWidth(parsed.detailsRailWidth)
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
      richTables:
        typeof parsed.richTables === "boolean"
          ? parsed.richTables
          : DEFAULT_FORK_SETTINGS.richTables,
      veilStrength,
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
  root.style.setProperty("--fork-veil-a", String(state.veilStrength / 100));
  const wallpaperKey = `${state.wallpaperMode}:${state.wallpaperId}`;
  if (wallpaperKey !== lastAppliedWallpaperKey) {
    lastAppliedWallpaperKey = wallpaperKey;
    const resolved = resolveActiveWallpaper({
      mode: state.wallpaperMode,
      pinnedId: state.wallpaperId,
    });
    applyWallpaperToDocument(resolved.wallpaper);
  }
}

export function updateForkSettings(patch: Partial<ForkSettingsState>): void {
  currentState = {
    ...currentState,
    ...patch,
    ...(patch.veilStrength !== undefined
      ? {
          veilStrength: Number.isFinite(patch.veilStrength)
            ? clampVeilStrength(patch.veilStrength)
            : currentState.veilStrength,
        }
      : {}),
    ...(patch.detailsRailWidth !== undefined
      ? {
          detailsRailWidth: Number.isFinite(patch.detailsRailWidth)
            ? clampDetailsRailWidth(patch.detailsRailWidth)
            : currentState.detailsRailWidth,
        }
      : {}),
  };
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

export function subscribeForkSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function subscribe(listener: () => void): () => void {
  return subscribeForkSettings(listener);
}

export function useForkSettings(): ForkSettingsState {
  return useSyncExternalStore(subscribe, getForkSettings, getForkSettings);
}

export function useRichTablesEnabled(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => currentState.richTables,
    () => DEFAULT_FORK_SETTINGS.richTables,
  );
}

const dockableDocuments = new WeakSet<Document>();
const railDockableListeners = new Set<() => void>();

/** Whether the current thread can show the docked details rail; the header toggle then drives the rail instead of the stock card. */
export function setForkRailDockable(owner: Document, next: boolean): void {
  if (dockableDocuments.has(owner) === next) return;
  if (next) dockableDocuments.add(owner);
  else dockableDocuments.delete(owner);
  for (const listener of railDockableListeners) listener();
}

export function isForkRailDockable(owner: Document): boolean {
  return dockableDocuments.has(owner);
}

export function useForkRailDockable(): boolean {
  const owner = useOwnerWindow().document;
  return useSyncExternalStore(
    (listener) => {
      railDockableListeners.add(listener);
      return () => railDockableListeners.delete(listener);
    },
    () => dockableDocuments.has(owner),
    () => false,
  );
}
