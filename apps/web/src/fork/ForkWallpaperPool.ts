/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
export interface ForkWallpaperEntry {
  readonly id: string;
  readonly label: string;
  readonly file: string;
}

export const FORK_WALLPAPERS: readonly ForkWallpaperEntry[] = [
  { id: "aurora-obsidian", label: "Aurora Obsidian", file: "aurora-obsidian.webp" },
  { id: "alpine-dusk", label: "Alpine Dusk", file: "alpine-dusk.webp" },
  { id: "orbital-horizon", label: "Orbital Horizon", file: "orbital-horizon.webp" },
  { id: "rain-studio", label: "Rain Studio", file: "rain-studio.webp" },
] as const;

export type ForkWallpaperMode = "auto-daily" | "auto-session" | "pinned";

interface StoredWallpaperPrefs {
  readonly mode: ForkWallpaperMode;
  readonly pinnedId: string;
}

const STORAGE_KEY = "dern.fork.wallpaper.v1";
const SESSION_SEED = Math.floor(Math.random() * FORK_WALLPAPERS.length);

function readPrefs(): StoredWallpaperPrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { mode: "auto-daily", pinnedId: FORK_WALLPAPERS[0]!.id };
    const parsed = JSON.parse(raw) as Partial<StoredWallpaperPrefs>;
    const mode: ForkWallpaperMode =
      parsed.mode === "auto-daily" || parsed.mode === "auto-session" || parsed.mode === "pinned"
        ? parsed.mode
        : "auto-daily";
    const pinnedId = FORK_WALLPAPERS.some((w) => w.id === parsed.pinnedId)
      ? (parsed.pinnedId as string)
      : FORK_WALLPAPERS[0]!.id;
    return { mode, pinnedId };
  } catch {
    return { mode: "auto-daily", pinnedId: FORK_WALLPAPERS[0]!.id };
  }
}

function writePrefs(prefs: StoredWallpaperPrefs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function resolveActiveWallpaper(prefs = readPrefs()): {
  readonly wallpaper: ForkWallpaperEntry;
  readonly index: number;
  readonly mode: ForkWallpaperMode;
} {
  let index = 0;
  if (prefs.mode === "pinned") {
    const found = FORK_WALLPAPERS.findIndex((w) => w.id === prefs.pinnedId);
    index = found >= 0 ? found : 0;
  } else if (prefs.mode === "auto-session") {
    index = SESSION_SEED % FORK_WALLPAPERS.length;
  } else {
    // Rotate cleanly every day based on local calendar date
    const now = new Date();
    const dayKey = now.getFullYear() * 366 + now.getMonth() * 31 + now.getDate();
    index = dayKey % FORK_WALLPAPERS.length;
  }
  return {
    wallpaper: FORK_WALLPAPERS[index] ?? FORK_WALLPAPERS[0]!,
    index,
    mode: prefs.mode,
  };
}

export function forkWallpaperUrl(entry: ForkWallpaperEntry): string {
  try {
    return new URL(`fork-wallpapers/${entry.file}`, document.baseURI).href;
  } catch {
    return `./fork-wallpapers/${entry.file}`;
  }
}

export function applyWallpaperToDocument(entry: ForkWallpaperEntry): void {
  const url = `url("${forkWallpaperUrl(entry)}")`;
  document.documentElement.style.setProperty("--fork-wall", url);
  document.documentElement.dataset.forkWallpaper = entry.id;
}

export function initForkWallpaper(): {
  readonly wallpaper: ForkWallpaperEntry;
  readonly index: number;
  readonly mode: ForkWallpaperMode;
} {
  const resolved = resolveActiveWallpaper();
  applyWallpaperToDocument(resolved.wallpaper);
  return resolved;
}

export function cycleForkWallpaper(): {
  readonly wallpaper: ForkWallpaperEntry;
  readonly index: number;
  readonly mode: ForkWallpaperMode;
} {
  const current = resolveActiveWallpaper();
  const nextIndex = (current.index + 1) % FORK_WALLPAPERS.length;
  const next = FORK_WALLPAPERS[nextIndex] ?? FORK_WALLPAPERS[0]!;
  writePrefs({ mode: "pinned", pinnedId: next.id });
  applyWallpaperToDocument(next);
  return { wallpaper: next, index: nextIndex, mode: "pinned" };
}

export function toggleForkWallpaperAutoRotate(): {
  readonly wallpaper: ForkWallpaperEntry;
  readonly index: number;
  readonly mode: ForkWallpaperMode;
} {
  const current = readPrefs();
  const nextMode: ForkWallpaperMode =
    current.mode === "pinned"
      ? "auto-daily"
      : current.mode === "auto-daily"
        ? "auto-session"
        : "pinned";
  const resolved = resolveActiveWallpaper({ mode: nextMode, pinnedId: current.pinnedId });
  writePrefs({ mode: nextMode, pinnedId: resolved.wallpaper.id });
  applyWallpaperToDocument(resolved.wallpaper);
  return resolved;
}
