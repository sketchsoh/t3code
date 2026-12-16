import type { HistoryDirection } from "../../navigationHistory";

export function moveSidebarSpace(root: Element, direction: HistoryDirection) {
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-sidebar-space]"));
  const index = tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true");
  if (index < 0 || tabs.length < 2) return;
  const next = index + (direction === "back" ? -1 : 1);
  tabs[(next + tabs.length) % tabs.length]?.click();
}

export function visibleSpaceRows(pane: Element) {
  const list = pane.querySelector("[data-space-list]");
  const empty = pane.querySelector("[data-space-empty]");
  const rows: Element[] = empty ? [empty] : [];
  const bottom =
    list?.closest("[data-slot=scroll-area-viewport]")?.getBoundingClientRect().bottom ??
    window.innerHeight;
  for (const row of list?.children ?? []) {
    if (
      row.matches(
        '[data-testid="sidebar-settled-header"],[data-testid="sidebar-snoozed-header"],[data-testid="sidebar-working-header"]',
      )
    )
      break;
    const rect = row.getBoundingClientRect();
    if (rect.top >= bottom) break;
    if (rect.height > 0) rows.push(row);
  }
  return rows;
}

export function trackSpaceSwipe(sidebar: Element, direction: HistoryDirection) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const distance = direction === "back" ? 36 : -36;
  const animations = reduce
    ? []
    : visibleSpaceRows(sidebar).map((row) => {
        const animation = row.animate(
          [
            { translate: "0 0", opacity: 1 },
            { translate: `${distance}px 0`, opacity: 0.55 },
          ],
          { duration: 150, fill: "both" },
        );
        animation.pause();
        return animation;
      });
  return {
    update(progress: number) {
      for (const animation of animations) animation.currentTime = progress * 150;
    },
    finish(committed: boolean) {
      for (const animation of animations) {
        if (committed || !animation.currentTime) {
          animation.cancel();
          continue;
        }
        animation.onfinish = () => animation.cancel();
        animation.reverse();
      }
    },
  };
}
