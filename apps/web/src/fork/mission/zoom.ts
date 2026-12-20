import type { RouterHistory } from "@tanstack/react-router";

import { motionMs, prefersReducedMotion } from "./motion";

/*
 * No browser view transitions here. They photograph the whole window and ignore clicks until
 * they end, so a quick second click was lost. These only move and fade what just appeared.
 */
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const PAGE_MS = 400;
const SWAP_MS = 280;

/** Both ends are spelled out, since the graphics thread skips an animation with an open end. */
const AT_REST = { opacity: 1, transform: "none" };

/** Applies `update`, then eases in the parts of the screen it replaced on the next frame. */
export function missionSwap(update: () => void, region: string) {
  update();
  if (prefersReducedMotion()) return;
  requestAnimationFrame(() => {
    for (const element of document.querySelectorAll(region)) {
      element.animate([{ opacity: 0, transform: "translateY(6px)" }, AT_REST], {
        duration: motionMs(SWAP_MS),
        easing: EASE,
      });
    }
  });
}

interface RouteChange {
  readonly fromLocation?: { readonly pathname: string } | undefined;
  readonly toLocation: { readonly pathname: string };
  readonly pathChanged: boolean;
}

const OVERVIEW = "/mission";
const isMission = (path: string) => path === OVERVIEW || path.startsWith(`${OVERVIEW}/`);
/** Where the card of the open thread sits, so a thread grows out of it and shrinks back into it. */
let cardOrigin: string | null = null;

function originOf(card: Element | null): string | null {
  if (card === null) return null;
  const rect = card.getBoundingClientRect();
  return `${rect.left + rect.width / 2} ${rect.top + rect.height / 2}`;
}

function originWithin(element: Element, origin: string | null): string {
  if (origin === null) return "50% 30%";
  const [x = 0, y = 0] = origin.split(" ").map(Number);
  const rect = element.getBoundingClientRect();
  return `${x - rect.left}px ${y - rect.top}px`;
}

/**
 * Mounting a chat blocks for about 200 ms. The page starts to fade first, and the graphics thread
 * keeps that going. It returns by itself if the navigation never lands.
 */
const LEAVE_HOLD_MS = 1200;

function leave(page: Element) {
  page.animate(
    [
      { ...AT_REST, easing: "cubic-bezier(0.4, 0, 0.6, 1)" },
      {
        opacity: 0,
        transform: "scale(1.02)",
        offset: Math.min(0.9, motionMs(PAGE_MS) / LEAVE_HOLD_MS),
      },
      { opacity: 0, transform: "scale(1.02)" },
    ],
    { duration: LEAVE_HOLD_MS },
  );
}

/** Resolves once the browser has drawn, or soon after in a hidden window, which never draws. */
function painted(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 60);
    requestAnimationFrame(() => window.setTimeout(resolve, 0));
  });
}

let releaseExit: (() => void) | null = null;

/** Only Mission Control's own pages hold a navigation, and only for the one frame the fade needs. */
export function missionGuardExit(history: RouterHistory, pathname: string) {
  if (!isMission(pathname)) {
    releaseExit?.();
    releaseExit = null;
    return;
  }
  releaseExit ??= history.block({
    enableBeforeUnload: false,
    blockerFn: async ({ currentLocation, nextLocation }) => {
      if (isMission(currentLocation.pathname) && !isMission(nextLocation.pathname)) {
        const page = document.querySelector("section.mission-root");
        if (page !== null && !prefersReducedMotion()) {
          leave(page);
          await painted();
        }
      }
      return false;
    },
  });
}

export function missionBeforeNavigate({ fromLocation }: RouteChange) {
  cardOrigin =
    fromLocation?.pathname === OVERVIEW
      ? originOf(document.querySelector(".mission-slot[data-zoom]"))
      : null;
}

/** Eases in every page that Mission Control opens, closes or leads back to. */
export function missionRendered({ fromLocation, toLocation, pathChanged }: RouteChange) {
  if (!pathChanged || fromLocation === undefined || prefersReducedMotion()) return;
  const from = fromLocation.pathname;
  const to = toLocation.pathname;
  if (!isMission(from) && !isMission(to)) return;
  const page = document.querySelector(
    isMission(to) ? "section.mission-root" : "[data-chat-canvas]",
  );
  if (page === null) return;
  // Moving the whole chat would drag its fixed side panel along and let it snap back at the end.
  const body = isMission(to) ? page : page.querySelector('[data-workspace-area="conversation"]');
  const timing = { duration: motionMs(PAGE_MS), easing: EASE };
  page.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  if (!(body instanceof HTMLElement)) return;
  if (!((from === OVERVIEW && !isMission(to)) || (to === OVERVIEW && !isMission(from)))) {
    body.animate([{ transform: "translateY(8px)" }, { transform: "none" }], timing);
    return;
  }
  const opening = to !== OVERVIEW;
  const origin = opening ? cardOrigin : originOf(body.querySelector(".mission-slot[data-zoom]"));
  body.style.transformOrigin = originWithin(body, origin);
  const scaling = body.animate(
    [{ transform: `scale(${opening ? 0.95 : 1.04})` }, { transform: "none" }],
    timing,
  );
  const release = () => body.style.removeProperty("transform-origin");
  scaling.finished.then(release, release);
}
