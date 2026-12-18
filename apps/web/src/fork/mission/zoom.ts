import { prefersReducedMotion } from "./motion";
import { flushSync } from "react-dom";
import "./zoom.css";

/** The card and the conversation share one transition name, so the browser morphs one into the other. */
export function missionZoom() {
  return prefersReducedMotion() ? false : { types: ["mission-zoom"] };
}

/** Pass as `viewTransition` when moving between Mission Control pages. */
export function missionPage() {
  return prefersReducedMotion() ? false : { types: ["mission-swap"] };
}

/** Crossfades whatever `update` changes on screen. Not for typing, dragging or background updates. */
export function missionSwap(update: () => void) {
  if (prefersReducedMotion() || typeof document.startViewTransition !== "function") {
    update();
    return;
  }
  const transition = document.startViewTransition({
    update: () => flushSync(update),
    types: ["mission-swap"],
  });
  // A second swap skips the first, which rejects `ready`.
  transition.ready.catch(() => undefined);
}

interface RouteChange {
  readonly fromLocation?: { readonly pathname: string };
  readonly toLocation: { readonly pathname: string };
  readonly pathChanged: boolean;
}

/** Router default, so every way into, out of and between Mission Control pages fades. */
export const missionRouteTransition = {
  types: ({ fromLocation, toLocation, pathChanged }: RouteChange): string[] | false =>
    pathChanged &&
    fromLocation !== undefined &&
    [fromLocation, toLocation].some(({ pathname }) => /^\/mission(\/|$)/.test(pathname)) &&
    !prefersReducedMotion()
      ? ["mission-swap"]
      : false,
};
