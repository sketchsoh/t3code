import { isElementOfAnyWindow } from "../lib/ownerWindow";

type Axis = "x" | "y";

function scrollTarget(path: EventTarget[], axis: Axis) {
  for (const node of path) {
    if (!isElementOfAnyWindow(node)) continue;
    const vertical = axis === "y";
    if (vertical ? node.scrollHeight <= node.clientHeight : node.scrollWidth <= node.clientWidth)
      continue;
    const style = node.ownerDocument.defaultView?.getComputedStyle(node);
    if (!style) continue;
    const overflow = vertical ? style.overflowY : style.overflowX;
    if (
      overflow === "auto" ||
      overflow === "scroll" ||
      (overflow === "visible" && node === node.ownerDocument.scrollingElement)
    )
      return node;
  }
  return null;
}

export function startMiddleScroll(
  view: Window,
  press: MouseEvent,
  vertical: ((pixels: number) => boolean) | null,
  horizontal: ((pixels: number) => boolean) | null,
  click?: () => void,
) {
  press.preventDefault();
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let moved = false;
  let scroll = vertical;
  let speed = 0;
  let remainder = 0;
  let lastTime = 0;
  let frame: number | null = null;
  const pause = () => {
    if (frame !== null) view.cancelAnimationFrame(frame);
    frame = null;
    remainder = 0;
  };
  controller.signal.addEventListener("abort", pause, { once: true });
  const stop = () => controller.abort();
  const tick = (now: number) => {
    const distance = speed * Math.min(50, Math.max(0, now - lastTime)) + remainder;
    lastTime = now;
    const pixels = Math.trunc(distance);
    remainder = distance - pixels;
    if (pixels && !scroll?.(pixels)) return pause();
    if (controller.signal.aborted) return;
    frame = view.requestAnimationFrame(tick);
  };
  view.addEventListener(
    "mousemove",
    (event) => {
      if (!(event.buttons & 4)) return stop();
      if (
        Math.abs(event.clientX - press.clientX) > 6 ||
        Math.abs(event.clientY - press.clientY) > 6
      )
        moved = true;
      const dx = horizontal ? event.clientX - press.clientX : 0;
      const dy = vertical ? event.clientY - press.clientY : 0;
      const sideways = Math.abs(dx) > Math.abs(dy);
      const delta = sideways ? dx : dy;
      if (Math.abs(delta) <= 6) return pause();
      scroll = sideways ? horizontal : vertical;
      speed = Math.sign(delta) * Math.min(3, (Math.abs(delta) - 6) / 100);
      if (frame === null) {
        lastTime = view.performance.now();
        frame = view.requestAnimationFrame(tick);
      }
    },
    options,
  );
  view.addEventListener(
    "mouseup",
    (event) => {
      if (event.button !== 1) return;
      stop();
      if (moved) event.preventDefault();
      else click?.();
    },
    options,
  );
  view.addEventListener("blur", stop, { signal: controller.signal });
  view.addEventListener("pointercancel", stop, options);
  return controller;
}

function scrollPane(node: Element, axis: Axis) {
  const position = axis === "y" ? "scrollTop" : "scrollLeft";
  return (pixels: number) => {
    if (!node.isConnected) return false;
    // Virtual panes can consume the wheel themselves. The timeline also uses it to release follow.
    const wheel = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY: axis === "y" ? pixels : 0,
      deltaX: axis === "x" ? pixels : 0,
    });
    const before = node[position];
    if (node.dispatchEvent(wheel)) node[position] += pixels;
    return node[position] !== before;
  };
}

export function installMiddleScroll(view: Window) {
  let gesture: AbortController | undefined;
  const press = (event: MouseEvent) => {
    if (event.button !== 1 || event.defaultPrevented) return;
    const path = event.composedPath();
    if (
      path.some(
        (node) =>
          isElementOfAnyWindow(node) &&
          node.matches(
            'a[href], [role="link"], input, select, textarea, [contenteditable=""], [contenteditable="true"], [role="tab"]',
          ),
      )
    )
      return;
    const y = scrollTarget(path, "y");
    const x = scrollTarget(path, "x");
    if (!y && !x) return;
    gesture?.abort();
    gesture = startMiddleScroll(view, event, y && scrollPane(y, "y"), x && scrollPane(x, "x"));
  };
  view.addEventListener("mousedown", press);
  return () => {
    gesture?.abort();
    view.removeEventListener("mousedown", press);
  };
}
