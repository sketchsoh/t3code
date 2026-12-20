import { motionMs, prefersReducedMotion } from "./motion";
export const FLIP_EASE = "cubic-bezier(0.25, 1, 0.5, 1)";
export const FLIP_MOVE_MS = 190;
export const FLIP_ENTER_MS = 170;
export const FLIP_EXIT_MS = 130;

const VIEWPORT_PAD = 160;

export type FlipMode = "full" | "groupsOnly" | "none";

interface FlipRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface FlipEntry {
  readonly key: string;
  readonly kind: string;
  readonly group: string;
  readonly el: HTMLElement;
  readonly rect: FlipRect;
  readonly visible: boolean;
}

interface ActiveGhost {
  readonly el: HTMLElement;
  readonly rect: FlipRect;
  readonly anim: Animation;
}

export interface FlipController {
  readonly commit: (mode: FlipMode) => void;
  readonly syncRects: () => void;
  readonly syncScroll: () => void;
  readonly cancel: () => void;
}

function toContentRect(
  elRect: DOMRect,
  containerRect: DOMRect,
  scrollLeft: number,
  scrollTop: number,
): FlipRect {
  return {
    left: elRect.left - containerRect.left + scrollLeft,
    top: elRect.top - containerRect.top + scrollTop,
    width: elRect.width,
    height: elRect.height,
  };
}

function intersectsViewport(rect: FlipRect, scrollTop: number, clientHeight: number): boolean {
  const viewTop = scrollTop - VIEWPORT_PAD;
  const viewBottom = scrollTop + clientHeight + VIEWPORT_PAD;
  return rect.top + rect.height >= viewTop && rect.top <= viewBottom;
}

function stripIds(node: HTMLElement): void {
  if (node.id) node.removeAttribute("id");
  for (const child of node.querySelectorAll("[id]")) {
    child.removeAttribute("id");
  }
}

export function createFlipController(container: HTMLElement, overlay: HTMLElement): FlipController {
  let prev = new Map<string, FlipEntry>();
  const activeAnims = new Map<string, Animation>();
  const movingEls = new Map<string, HTMLElement>();
  const ghosts = new Map<string, ActiveGhost>();
  let ghostScrollLeft = 0;
  let ghostScrollTop = 0;
  let overlayParentRectLeft = 0;
  let overlayParentRectTop = 0;
  let syncRectsTimer: number | null = null;

  const inner = document.createElement("div");
  inner.className = "mission-flip-ghosts-inner";
  overlay.appendChild(inner);

  function alignOverlay(containerRect: DOMRect, parentRect: DOMRect | null): void {
    const left = parentRect ? containerRect.left - parentRect.left : 0;
    const top = parentRect ? containerRect.top - parentRect.top : 0;
    overlayParentRectLeft = left;
    overlayParentRectTop = top;
    overlay.style.left = `${left}px`;
    overlay.style.top = `${top}px`;
    overlay.style.width = `${containerRect.width}px`;
    overlay.style.height = `${containerRect.height}px`;
  }

  function clearMoving(key: string): void {
    const el = movingEls.get(key);
    if (el) {
      el.removeAttribute("data-flip-moving");
      movingEls.delete(key);
    }
  }

  function removeGhost(key: string): void {
    const ghost = ghosts.get(key);
    if (!ghost) return;
    ghosts.delete(key);
    ghost.anim.onfinish = null;
    ghost.anim.oncancel = null;
    ghost.anim.cancel();
    ghost.el.remove();
  }

  function cancelAll(): void {
    for (const [key, anim] of activeAnims) {
      anim.onfinish = null;
      anim.oncancel = null;
      anim.cancel();
      clearMoving(key);
    }
    activeAnims.clear();
    for (const key of ghosts.keys()) {
      removeGhost(key);
    }
    inner.style.transform = "";
  }

  function syncScroll(): void {
    if (ghosts.size === 0) return;
    const dx = ghostScrollLeft - container.scrollLeft;
    const dy = ghostScrollTop - container.scrollTop;
    inner.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  }

  function measure(
    elements: readonly HTMLElement[],
    containerRect: DOMRect,
    scrollLeft: number,
    scrollTop: number,
    clientHeight: number,
    skipOffscreen: boolean,
  ): Map<string, FlipEntry> {
    const map = new Map<string, FlipEntry>();
    for (const el of elements) {
      const key = el.dataset.flipKey;
      if (!key) continue;
      if (skipOffscreen) {
        const prior = prev.get(key);
        if (prior && !prior.visible) {
          map.set(key, prior);
          continue;
        }
      }
      const rect = toContentRect(el.getBoundingClientRect(), containerRect, scrollLeft, scrollTop);
      map.set(key, {
        key,
        kind: el.dataset.flipKind ?? "card",
        group: el.dataset.flipGroup ?? "",
        el,
        rect,
        visible: intersectsViewport(rect, scrollTop, clientHeight),
      });
    }
    return map;
  }

  function commit(mode: FlipMode, skipOffscreen = false): void {
    const shouldAnimate = mode !== "none" && !prefersReducedMotion();

    // Batch all DOM reads before any DOM writes to avoid layout thrashing.
    const containerRect = container.getBoundingClientRect();
    const scrollLeft = container.scrollLeft;
    const scrollTop = container.scrollTop;
    const clientHeight = container.clientHeight;
    const elements = Array.from(container.querySelectorAll<HTMLElement>("[data-flip-key]"));
    const overlayParent = shouldAnimate ? overlay.offsetParent : null;
    const overlayParentRect = overlayParent ? overlayParent.getBoundingClientRect() : null;

    const midFlight = new Map<string, { rect: FlipRect; opacity: number }>();
    if (shouldAnimate) {
      for (const el of elements) {
        const key = el.dataset.flipKey;
        if (!key) continue;
        if (activeAnims.has(key)) {
          const rect = toContentRect(
            el.getBoundingClientRect(),
            containerRect,
            scrollLeft,
            scrollTop,
          );
          const opacity = Number.parseFloat(getComputedStyle(el).opacity);
          midFlight.set(key, { rect, opacity: Number.isFinite(opacity) ? opacity : 1 });
        }
      }
      for (const [key, ghost] of ghosts) {
        const gRect = ghost.el.getBoundingClientRect();
        const opacity = Number.parseFloat(getComputedStyle(ghost.el).opacity);
        midFlight.set(key, {
          rect: toContentRect(gRect, containerRect, scrollLeft, scrollTop),
          opacity: Number.isFinite(opacity) ? opacity : 1,
        });
      }
    }

    const next = measure(
      elements,
      containerRect,
      scrollLeft,
      scrollTop,
      clientHeight,
      skipOffscreen,
    );
    const oldPrev = prev;
    prev = next;

    // Writes begin here.
    for (const [key, anim] of activeAnims) {
      anim.onfinish = null;
      anim.oncancel = null;
      anim.cancel();
      clearMoving(key);
    }
    activeAnims.clear();

    if (!shouldAnimate) {
      for (const key of ghosts.keys()) removeGhost(key);
      inner.style.transform = "";
      return;
    }

    if (ghosts.size === 0) {
      alignOverlay(containerRect, overlayParentRect);
      ghostScrollLeft = scrollLeft;
      ghostScrollTop = scrollTop;
      inner.style.transform = "";
    } else {
      const left = overlayParentRect ? containerRect.left - overlayParentRect.left : 0;
      const top = overlayParentRect ? containerRect.top - overlayParentRect.top : 0;
      if (
        Math.abs(left - overlayParentRectLeft) > 0.5 ||
        Math.abs(top - overlayParentRectTop) > 0.5
      ) {
        alignOverlay(containerRect, overlayParentRect);
      }
      syncScroll();
    }

    for (const [key, entry] of next) {
      const prior = oldPrev.get(key);
      const flight = midFlight.get(key);
      const hadGhost = ghosts.has(key);
      if (hadGhost) removeGhost(key);

      if (prior || hadGhost) {
        const groupChanged = prior !== undefined && prior.group !== entry.group;
        if (mode === "groupsOnly" && !groupChanged && !flight) continue;
        if (!entry.visible && !prior?.visible && !flight) continue;
        const fromRect = flight?.rect ?? prior?.rect;
        const fromOpacity = flight?.opacity ?? 1;
        if (!fromRect) continue;
        const dx = fromRect.left - entry.rect.left;
        const dy = fromRect.top - entry.rect.top;
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && fromOpacity >= 0.99) continue;

        if (entry.kind === "card") {
          entry.el.setAttribute("data-flip-moving", "true");
          movingEls.set(key, entry.el);
        }
        const anim = entry.el.animate(
          [
            {
              transform: `translate3d(${dx}px, ${dy}px, 0)`,
              opacity: fromOpacity,
            },
            {
              transform: "translate3d(0, 0, 0)",
              opacity: 1,
            },
          ],
          {
            duration: motionMs(FLIP_MOVE_MS),
            easing: FLIP_EASE,
          },
        );
        activeAnims.set(key, anim);
        anim.onfinish = () => {
          if (activeAnims.get(key) === anim) activeAnims.delete(key);
          clearMoving(key);
        };
        anim.oncancel = () => {
          if (activeAnims.get(key) === anim) activeAnims.delete(key);
          clearMoving(key);
        };
      } else if (mode === "full" && entry.visible) {
        const fromTransform =
          entry.kind === "group" ? "translate3d(0, 4px, 0)" : "translate3d(0, 6px, 0) scale(0.985)";
        const anim = entry.el.animate(
          [
            { opacity: 0, transform: fromTransform },
            { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
          ],
          {
            duration: motionMs(FLIP_ENTER_MS),
            easing: FLIP_EASE,
          },
        );
        activeAnims.set(key, anim);
        anim.onfinish = () => {
          if (activeAnims.get(key) === anim) activeAnims.delete(key);
        };
        anim.oncancel = () => {
          if (activeAnims.get(key) === anim) activeAnims.delete(key);
        };
      }
    }

    if (mode === "full") {
      const pendingGhosts: { key: string; clone: HTMLElement; prior: FlipEntry }[] = [];
      for (const [key, prior] of oldPrev) {
        if (next.has(key) || ghosts.has(key) || !prior.visible) continue;
        if (prior.kind === "card" && prior.el.childElementCount === 0) continue;

        const clone = prior.el.cloneNode(true) as HTMLElement;
        stripIds(clone);
        clone.classList.add("mission-flip-ghost");
        clone.removeAttribute("tabindex");
        clone.removeAttribute("data-flip-key");
        clone.removeAttribute("data-zoom");
        clone.setAttribute("aria-hidden", "true");
        clone.setAttribute("data-leaving", "true");
        clone.inert = true;
        clone.style.left = `${prior.rect.left - ghostScrollLeft}px`;
        clone.style.top = `${prior.rect.top - ghostScrollTop}px`;
        clone.style.width = `${prior.rect.width}px`;
        clone.style.height = `${prior.rect.height}px`;
        pendingGhosts.push({ key, clone, prior });
      }

      if (pendingGhosts.length > 0) {
        const fragment = document.createDocumentFragment();
        for (const { clone } of pendingGhosts) {
          fragment.appendChild(clone);
        }
        inner.appendChild(fragment);

        for (const { key, clone, prior } of pendingGhosts) {
          const toTransform =
            prior.kind === "group" ? "translate3d(0, -4px, 0)" : "translate3d(0, 0, 0) scale(0.98)";
          const anim = clone.animate(
            [
              { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
              { opacity: 0, transform: toTransform },
            ],
            {
              duration: motionMs(FLIP_EXIT_MS),
              easing: FLIP_EASE,
              fill: "forwards",
            },
          );
          const ghost: ActiveGhost = { el: clone, rect: prior.rect, anim };
          ghosts.set(key, ghost);
          anim.onfinish = () => {
            if (ghosts.get(key) === ghost) removeGhost(key);
          };
          anim.oncancel = () => {
            if (ghosts.get(key) === ghost) {
              ghosts.delete(key);
              clone.remove();
            }
          };
        }
      }
    }
  }

  function syncRects(): void {
    if (syncRectsTimer !== null) {
      window.clearTimeout(syncRectsTimer);
    }
    syncRectsTimer = window.setTimeout(() => {
      syncRectsTimer = null;
      commit("none", true);
    }, 100);
  }

  function cancel(): void {
    if (syncRectsTimer !== null) {
      window.clearTimeout(syncRectsTimer);
      syncRectsTimer = null;
    }
    cancelAll();
    inner.remove();
  }

  return { commit, syncRects, syncScroll, cancel };
}
