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

const SESSION_SEED = Math.floor(Math.random() * FORK_WALLPAPERS.length);

export function resolveActiveWallpaper(prefs: {
  readonly mode: ForkWallpaperMode;
  readonly pinnedId: string;
}): {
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
    const dayKey = Math.floor(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000,
    );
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
    if (window.location.protocol === "file:") {
      return new URL(`fork-wallpapers/${entry.file}`, document.baseURI).href;
    }
    const base = import.meta.env.BASE_URL.endsWith("/")
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    return new URL(`${base}fork-wallpapers/${entry.file}`, window.location.origin).href;
  } catch {
    return `./fork-wallpapers/${entry.file}`;
  }
}

export function applyWallpaperToDocument(entry: ForkWallpaperEntry): void {
  const url = `url("${forkWallpaperUrl(entry)}")`;
  document.documentElement.style.setProperty("--fork-wall", url);
  document.documentElement.dataset.forkWallpaper = entry.id;
}
