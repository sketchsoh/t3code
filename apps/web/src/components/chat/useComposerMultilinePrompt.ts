import { useRef, useState } from "react";
import { observeResize } from "../../lib/observeResize";

function contentWidth(element: HTMLElement): number {
  const style = getComputedStyle(element);
  return (
    element.clientWidth -
    Number.parseFloat(style.paddingLeft) -
    Number.parseFloat(style.paddingRight)
  );
}

/** The prompt's width laid out on one line: each wrapped line's width, summed. */
function unwrappedPromptWidth(editor: HTMLElement): number {
  const lineHeight = Number.parseFloat(getComputedStyle(editor).lineHeight) || 1;
  const editorTop = editor.getBoundingClientRect().top;
  let total = 0;
  for (const block of editor.children) {
    const range = document.createRange();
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
    for (const { left, right } of lines.values()) total += right - left;
  }
  return total;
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
    const surface = body.closest<HTMLElement>('[data-chat-composer-surface="true"]') ?? body;
    // A layout may widen the editor once multiline, so the prompt is compared with the width it
    // had while single-line, kept as a gap to the surface so resizing still moves it.
    let singleLineGap: number | null = null;
    // Measuring reads layout, so one measurement per frame runs after all of the frame's DOM
    // writes instead of forcing a layout after each mutation.
    let frame: number | null = null;
    const measure = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        const editor = body.querySelector<HTMLElement>('[data-testid="composer-editor"]');
        const editorWidth = editor ? contentWidth(editor) : 0;
        if (!editor || editorWidth <= 0) return;
        if (!measuredMultiline.current || singleLineGap === null) {
          singleLineGap = surface.clientWidth - editorWidth;
        }
        const singleLineWidth = surface.clientWidth - singleLineGap;
        const next = unwrappedPromptWidth(editor) > singleLineWidth + 1;
        if (next === measuredMultiline.current) return;
        measuredMultiline.current = next;
        setIsMultiline(next);
      });
    };
    measure();
    const editor = body.querySelector<HTMLElement>('[data-testid="composer-editor"]');
    const stopObserving = observeResize(editor ? [body, editor] : body, measure);
    const mutationObserver = new MutationObserver(measure);
    mutationObserver.observe(body, { childList: true, characterData: true, subtree: true });
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      stopObserving();
      mutationObserver.disconnect();
    };
  };
  return [isMultiline, observeBody] as const;
}
