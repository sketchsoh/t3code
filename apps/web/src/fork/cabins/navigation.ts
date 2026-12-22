import type { GodId } from "./cabins";

/** Opens a god's own chat, whether or not it has messages yet. */
export function useOpenGod(): (god: GodId) => void {
  return () => undefined;
}

/** Opens the new thread page for a thread that starts claimed by the god. */
export function useNewCabinThread(): (god: GodId) => void {
  return () => undefined;
}
