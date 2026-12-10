/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { CheckIcon } from "lucide-react";
import { SettingsRow, SettingsSection } from "../components/settings/settingsLayout";
import { Switch } from "../components/ui/switch";
import {
  FORK_WALLPAPERS,
  forkWallpaperUrl,
  resolveActiveWallpaper,
  type ForkWallpaperMode,
} from "./ForkWallpaperPool";
import {
  updateForkSettings,
  useForkSettings,
  type ForkReadingVeil,
} from "./forkSettings";

const ROTATION_OPTIONS: ReadonlyArray<readonly [ForkWallpaperMode, string]> = [
  ["auto-daily", "Daily"],
  ["auto-session", "Per session"],
  ["pinned", "Pinned"],
];

const VEIL_OPTIONS: ReadonlyArray<readonly [ForkReadingVeil, string]> = [
  ["balanced", "Balanced"],
  ["deep", "Deep"],
  ["off", "Off"],
];

export function ForkSettingsSection() {
  const settings = useForkSettings();
  const activeWall = resolveActiveWallpaper({
    mode: settings.wallpaperMode,
    pinnedId: settings.wallpaperId,
  });

  return (
    <SettingsSection
      title="Custom Frontend"
      description="Personal One Dark Glass fork controls for wallpapers, right rail, and New Thread launchpad."
    >
      {/* Visual Wallpaper Pool Picker */}
      <div className="flex flex-col gap-2.5 px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col">
            <span className="text-sm font-medium text-foreground">Background pool</span>
            <span className="text-xs text-muted-foreground">
              Active: {activeWall.wallpaper.label} ({activeWall.index + 1}/{FORK_WALLPAPERS.length})
            </span>
          </div>
          <div className="flex items-center gap-1">
            {ROTATION_OPTIONS.map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                data-fork-filter-tab={settings.wallpaperMode === mode ? "active" : "idle"}
                onClick={() => updateForkSettings({ wallpaperMode: mode })}
                className="cursor-pointer rounded-md px-2 py-1 text-2xs transition-colors"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {FORK_WALLPAPERS.map((wall) => {
            const isActive = activeWall.wallpaper.id === wall.id;
            return (
              <button
                key={wall.id}
                type="button"
                data-fork-wall-thumb={isActive ? "active" : "idle"}
                onClick={() =>
                  updateForkSettings({
                    wallpaperMode: "pinned",
                    wallpaperId: wall.id,
                  })
                }
                className="group relative flex aspect-video cursor-pointer flex-col justify-end overflow-hidden rounded-lg p-2 text-left transition-all"
              >
                <img
                  src={forkWallpaperUrl(wall)}
                  alt={wall.label}
                  loading="lazy"
                  className="pointer-events-none absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"
                />
                <div className="relative flex items-center justify-between gap-1">
                  <span className="truncate text-2xs font-medium text-white">{wall.label}</span>
                  {isActive ? (
                    <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-white/20 text-white">
                      <CheckIcon className="size-2.5" />
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <SettingsRow
        title="Active-thread reading veil"
        description="Darkens the center reading lane inside active threads so code and prose stay razor-sharp."
        control={
          <div className="flex items-center gap-1">
            {VEIL_OPTIONS.map(([veil, label]) => (
              <button
                key={veil}
                type="button"
                data-fork-filter-tab={settings.readingVeil === veil ? "active" : "idle"}
                onClick={() => updateForkSettings({ readingVeil: veil })}
                className="cursor-pointer rounded-md px-2.5 py-1 text-2xs transition-colors"
              >
                {label}
              </button>
            ))}
          </div>
        }
      />

      <SettingsRow
        title="Docked Thread Details right rail"
        description="Keep Thread Details always open as a full-height frosted-glass right rail instead of a floating card."
        control={
          <Switch
            checked={settings.dockedDetailsRail}
            onCheckedChange={(checked) =>
              updateForkSettings({ dockedDetailsRail: Boolean(checked) })
            }
            aria-label="Docked Thread Details right rail"
          />
        }
      />

      <SettingsRow
        title="New Thread launchpad"
        description="Show mission starter cards, recent threads, and the wallpaper switcher below the New Thread composer."
        control={
          <Switch
            checked={settings.showNewThreadLaunchpad}
            onCheckedChange={(checked) =>
              updateForkSettings({ showNewThreadLaunchpad: Boolean(checked) })
            }
            aria-label="New Thread launchpad"
          />
        }
      />
    </SettingsSection>
  );
}
