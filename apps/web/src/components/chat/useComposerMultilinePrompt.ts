import { useRef, useState } from "react";
import { observeResize } from "../../lib/observeResize";

function contentWidth(view: Window, element: HTMLElement): number {
  const style = view.getComputedStyle(element);
  return (
    element.clientWidth -
    Number.parseFloat(style.paddingLeft) -
    Number.parseFloat(style.paddingRight)
  );
}

/** Measures wrapped line count and total unwrapped text width inside the editor. */
function measurePromptLayout(
  doc: Document,
  view: Window,
  editor: HTMLElement,
): { readonly lineCount: number; readonly unwrappedWidth: number } {
  const lineHeight = Number.parseFloat(view.getComputedStyle(editor).lineHeight) || 1;
  const editorTop = editor.getBoundingClientRect().top;
  let total = 0;
  let lineCount = 0;
  for (const block of editor.children) {
    const range = doc.createRange();
    range.selectNodeContents(block);
    const lines = new Map<number, { left: number; right: number }>();
    for (const rect of range.getClientRects()) {
      if (rect.width === 0) continue;
      const line = Math.floor((rect.top + rect.height / 2 - editorTop) / lineHeight);
      const extent = lines.get(line);
      if (extent) {
        extent.left = Math.min(extent.left, rect.left);
        extent.right = Math.max(extent.right, rect.right);
      } else {
        lines.set(line, { left: rect.left, right: rect.right });
      }
    }
    lineCount += lines.size;
    for (const { left, right } of lines.values()) total += right - left;
  }
  return { lineCount, unwrappedWidth: total };
}

/** Whether the prompt wraps, and the ref callback that measures it on the composer body. */
export function useComposerMultilinePrompt(): readonly [
  boolean,
  (body: HTMLElement | null) => (() => void) | undefined,
] {
  const [isMultiline, setIsMultiline] = useState(false);
  const measuredMultiline = useRef(false);
  const observeBody = (body: HTMLElement | null) => {
    if (!body) return;
    const doc = body.ownerDocument;
    const view = doc.defaultView ?? window;
    const surface = body.closest<HTMLElement>('[data-chat-composer-surface="true"]') ?? body;
    // A layout may widen the editor once multiline, so the prompt is compared with the width it
    // had while single-line, kept as a gap to the surface (minus live right-side actions width in
    // grid layouts) so resizing or toggling action buttons never drifts or oscillates.
    let singleLineBaseGap: number | null = null;
    // Measuring reads layout, so one measurement per frame runs after all of the frame's DOM
    // writes instead of forcing a layout after each mutation.
    let frame: number | null = null;
    const measure = () => {
      if (frame !== null) return;
      frame = view.requestAnimationFrame(() => {
        frame = null;
        const editor = body.querySelector<HTMLElement>('[data-testid="composer-editor"]');
        const editorWidth = editor ? contentWidth(view, editor) : 0;
        if (!editor || editorWidth <= 0) return;
        const actions = surface.querySelector<HTMLElement>('[data-chat-composer-actions="right"]');
        const isGridSurface = view.getComputedStyle(surface).display === "grid";
        const actionsWidth = isGridSurface && actions ? actions.getBoundingClientRect().width : 0;
        if (surface.dataset.composerMultiline !== "true" && !measuredMultiline.current) {
          singleLineBaseGap = surface.clientWidth - editorWidth - actionsWidth;
        }
        const singleLineWidth =
          singleLineBaseGap === null
            ? editorWidth
            : surface.clientWidth - singleLineBaseGap - actionsWidth;
        const { lineCount, unwrappedWidth } = measurePromptLayout(doc, view, editor);
        // Trigger multiline immediately as soon as the browser wraps onto 2+ lines, even if a
        // long word wrapped early leaving trailing whitespace on line 1.
        const next = measuredMultiline.current
          ? lineCount > 1 || unwrappedWidth > singleLineWidth - 8
          : lineCount > 1 || unwrappedWidth > singleLineWidth + 1;
        if (next === measuredMultiline.current) return;
        measuredMultiline.current = next;
        setIsMultiline(next);
      });
    };
    measure();
    const editor = body.querySelector<HTMLElement>('[data-testid="composer-editor"]');
    const actions = surface.querySelector<HTMLElement>('[data-chat-composer-actions="right"]');
    const observed: HTMLElement[] = [body];
    if (editor) observed.push(editor);
    if (actions) observed.push(actions);
    const stopObserving = observeResize(observed, measure);
    const mutationObserver = new MutationObserver(measure);
    mutationObserver.observe(body, { childList: true, characterData: true, subtree: true });
    return () => {
      if (frame !== null) view.cancelAnimationFrame(frame);
      stopObserving();
      mutationObserver.disconnect();
    };
  };
  return [isMultiline, observeBody] as const;
}
