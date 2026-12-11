import "./threadScrollbar.css";

const SCROLLING_ATTRIBUTE = "data-fork-scrolling";
const HIDE_AFTER_MS = 1500;

/** Marks the thread timeline while it scrolls, so its scrollbar only shows in motion. */
export function installThreadScrollbarAutoHide(): () => void {
  const timers = new WeakMap<Element, number>();
  const onScroll = (event: Event) => {
    const target = event.target;
    if (
      !(target instanceof HTMLElement) ||
      !target.classList.contains("messages-timeline-scroll")
    ) {
      return;
    }
    if (!target.hasAttribute(SCROLLING_ATTRIBUTE)) target.setAttribute(SCROLLING_ATTRIBUTE, "");
    window.clearTimeout(timers.get(target));
    timers.set(
      target,
      window.setTimeout(() => target.removeAttribute(SCROLLING_ATTRIBUTE), HIDE_AFTER_MS),
    );
  };
  // Scroll events do not bubble; a capturing listener sees every timeline, including pop-outs' own.
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => document.removeEventListener("scroll", onScroll, { capture: true });
}
