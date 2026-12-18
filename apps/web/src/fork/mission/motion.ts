import { getClientSettings, subscribeClientSettings } from "~/hooks/useSettings";

/** A page fade is written as 170 ms. It takes exactly the panel duration set in Settings. */
const PAGE_FADE_MS = 170;
/** A transition starts a frame or two after its state change. Unmounting on time would cut its end off. */
const EXIT_GRACE_MS = 30;

function motionScale(): number {
  return getClientSettings().panelAnimationDurationMs / PAGE_FADE_MS;
}

/** True when the panel duration is 0 as well, which turns every animation off. */
export function prefersReducedMotion(): boolean {
  return (
    motionScale() === 0 ||
    (typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  );
}

/** Scales a written duration by the panel duration from Settings. */
export function motionMs(ms: number): number {
  return ms * motionScale();
}

/** How long to keep something mounted whose exit transition is written as `ms`. */
export function exitMs(ms: number): number {
  return prefersReducedMotion() ? 0 : motionMs(ms) + EXIT_GRACE_MS;
}

/** Stylesheets multiply their durations by this, so one setting drives them and the scripts. */
export function syncMotionScale(): () => void {
  const apply = () =>
    document.documentElement.style.setProperty("--mission-motion", String(motionScale()));
  apply();
  return subscribeClientSettings(apply);
}
