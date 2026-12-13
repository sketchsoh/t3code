import "./threadScrollbar.css";

const SCROLLING_ATTRIBUTE = "data-fork-scrolling";
const HIDE_AFTER_MS = 1500;

/** Marks the thread timeline while it scrolls, so its scrollbar only shows in motion. */
export function installThreadScrollbarAutoHide(doc: Document = document): () => void {
  const timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  const lastHeights = new WeakMap<HTMLElement, number>();
  const onScroll = (event: Event) => {
    const view = doc.defaultView;
    const target = event.target;
    if (
      !view ||
      !(target instanceof view.HTMLElement) ||
      !target.classList.contains("messages-timeline-scroll")
    ) {
      return;
    }
    const height = target.clientHeight;
    const prevHeight = lastHeights.get(target);
    lastHeights.set(target, height);
    if (prevHeight !== undefined && prevHeight !== height) {
      return;
    }
    if (!target.hasAttribute(SCROLLING_ATTRIBUTE)) target.setAttribute(SCROLLING_ATTRIBUTE, "");
    const existing = timers.get(target);
    if (existing !== undefined) clearTimeout(existing);
    timers.set(
      target,
      setTimeout(() => {
        timers.delete(target);
        target.removeAttribute(SCROLLING_ATTRIBUTE);
      }, HIDE_AFTER_MS),
    );
  };
  // Scroll events do not bubble; a capturing listener sees every timeline in this document.
  doc.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => {
    doc.removeEventListener("scroll", onScroll, { capture: true });
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };
}
