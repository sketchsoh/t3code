/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */

import { useMissionMode } from "../source";
import { useMissionThreadDrawer } from "../railAdapter";
import { useMissionStore } from "../stores";
import { MissionIcon } from "../ui";
import "./timeline.css";

export function TimelineDrawerButton({ threadKey }: { readonly threadKey?: string | null }) {
  const live = useMissionMode() === "live";
  const drawer = useMissionThreadDrawer(threadKey ?? null);
  const toggleDrawer = useMissionStore((state) => state.toggleDrawer);
  const toggleThreadDrawer = useMissionStore((state) => state.toggleThreadDrawer);
  return (
    <button
      type="button"
      className="mission-scope mission-ctl"
      aria-label="Timeline"
      aria-pressed={drawer === "timeline"}
      data-thread-key={threadKey ?? undefined}
      onClick={() =>
        live && threadKey !== undefined && threadKey !== null && threadKey !== ""
          ? toggleThreadDrawer(threadKey, "timeline")
          : toggleDrawer("timeline")
      }
    >
      <MissionIcon name="history" />
    </button>
  );
}
