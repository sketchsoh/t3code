import { usePanelAnimationSettings, usePanelPresence } from "../../../panelAnimations";
import { useMissionThreadDrawer } from "../railAdapter";
import type { MissionDrawer } from "../stores";

/** Both drawers may be mounted while one replaces the other, so the chat above never gets a gap. */
export function useDrawer(threadKey: string | null, drawer: MissionDrawer) {
  const open = useMissionThreadDrawer(threadKey) === drawer;
  const { active, durationMs } = usePanelAnimationSettings();
  const { present } = usePanelPresence(open, drawer, active, threadKey, durationMs);
  return { present, exiting: (present && !open) || undefined };
}
