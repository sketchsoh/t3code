import { useResizeDrag } from "../../../hooks/useResizeDrag";
import {
  DEFAULT_DETAILS_RAIL_WIDTH,
  MAX_DETAILS_RAIL_WIDTH,
  MIN_DETAILS_RAIL_WIDTH,
  updateForkSettings,
  useForkSettings,
} from "../../forkSettings";

const WIDTH_PROPERTY = "--mission-rail-width";

/** The Thread details handle, for a rail that takes its place. Both share one saved width. */
export function RailResizer({ label }: { readonly label: string }) {
  const width = useForkSettings().detailsRailWidth;
  const {
    ref,
    cancel: _cancel,
    refresh: _refresh,
    ...handlers
  } = useResizeDrag<HTMLDivElement>((event) => {
    const root = event.currentTarget.ownerDocument.documentElement;
    const show = (next: number) => root.style.setProperty(WIDTH_PROPERTY, `${next}px`);
    root.setAttribute("data-fork-rail-resizing", "true");
    return {
      width,
      edge: "left",
      bounds: { min: MIN_DETAILS_RAIL_WIDTH, max: MAX_DETAILS_RAIL_WIDTH },
      resize(next) {
        const rounded = Math.round(next);
        show(rounded);
        return rounded;
      },
      finish(next, moved) {
        if (moved && next !== width) updateForkSettings({ detailsRailWidth: next });
        else show(width);
      },
      cleanup(committed) {
        root.removeAttribute("data-fork-rail-resizing");
        if (!committed) show(width);
      },
    };
  });
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      data-fork-rail-resizer="true"
      ref={ref}
      {...handlers}
      onDoubleClick={() => updateForkSettings({ detailsRailWidth: DEFAULT_DETAILS_RAIL_WIDTH })}
    />
  );
}
