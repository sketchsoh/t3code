/* oxlint-disable shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { observeResize } from "../../../lib/observeResize";

const WIDTH = 1280;
const HEIGHT = 800;
const MAX_BYTES = 6 * 1024 * 1024;
const PARALLEL = 2;
/** Long enough for a page to lay itself out and finish its entrance. */
const RUN_MS = 1_600;

/*
 * Runs first inside the page. It gives scripts the storage a locked-down page is denied, and stops
 * every timer and animation after a moment, so a wall of pages costs nothing while you look at it.
 */
const STILL = `<style>html{overflow:hidden!important}</style><script>(()=>{
for(const k of ["localStorage","sessionStorage"]){try{window[k]}catch{const m=new Map();Object.defineProperty(window,k,{value:{getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>void m.set(k,String(v)),removeItem:k=>void m.delete(k),clear:()=>m.clear(),key:i=>[...m.keys()][i]??null,get length(){return m.size}}})}}
let still=false;const frame=window.requestAnimationFrame.bind(window);
window.requestAnimationFrame=f=>still?0:frame(t=>{if(!still)f(t)});
setTimeout(()=>{still=true;for(const a of document.getAnimations())a.pause();
for(const m of document.querySelectorAll("video,audio"))m.pause();
for(let i=setTimeout(()=>{},0);i>0;i--){clearTimeout(i);clearInterval(i)}},${RUN_MS});
})()</script>`;

const pages = new Map<string, Promise<string>>();
const waiting: (() => void)[] = [];
let running = 0;

function takeTurn(start: () => void): () => void {
  let state: "waiting" | "running" | "done" = "waiting";
  const run = () => {
    state = "running";
    running += 1;
    start();
  };
  const leave = () => {
    if (state === "waiting") waiting.splice(waiting.indexOf(run), 1);
    if (state === "running") {
      running -= 1;
      waiting.shift()?.();
    }
    state = "done";
  };
  if (running < PARALLEL) run();
  else waiting.push(run);
  return leave;
}

function readPage(url: string): Promise<string> {
  const known = pages.get(url);
  if (known !== undefined) return known;
  const reading = fetch(url, { signal: AbortSignal.timeout(30_000) }).then(async (response) => {
    if (!response.ok || Number(response.headers.get("content-length")) > MAX_BYTES)
      throw new Error("Not readable");
    const head = `<base href="${url.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">${STILL}`;
    const html = await response.text();
    const at =
      /<head[^>]*>/i.exec(html) ?? /<html[^>]*>/i.exec(html) ?? /<!doctype[^>]*>/i.exec(html);
    const end = at === null ? 0 : at.index + at[0].length;
    return html.slice(0, end) + head + html.slice(end);
  });
  pages.set(url, reading);
  if (pages.size > 24) pages.delete(pages.keys().next().value ?? "");
  reading.catch(() => pages.delete(url));
  return reading;
}

/** The page itself, shrunk down. It cannot reach T3 Code, take clicks or be focused. */
export function PageTile({ url, onFail }: { readonly url: string; readonly onFail: () => void }) {
  const box = useRef<HTMLSpanElement>(null);
  const leave = useRef<() => void>(() => undefined);
  const [html, setHtml] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [scale, setScale] = useState(0.2);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the page scaled to the tile, whose width only the browser knows
  useLayoutEffect(() => {
    const node = box.current;
    if (node === null) return;
    const measure = () => setScale(node.clientWidth / WIDTH);
    measure();
    return observeResize(node, measure);
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- waits for a free slot and gives it back when the tile scrolls away
  useEffect(() => {
    let gone = false;
    leave.current = takeTurn(() => {
      void readPage(url).then(
        (value) => {
          if (!gone) setHtml(value);
        },
        () => {
          leave.current();
          if (!gone) onFail();
        },
      );
    });
    return () => {
      gone = true;
      leave.current();
    };
  }, [url, onFail]);
  return (
    <span ref={box} className="mission-page-tile" data-shown={shown || undefined}>
      {html === null ? null : (
        <iframe
          srcDoc={html}
          title=""
          aria-hidden
          tabIndex={-1}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          width={WIDTH}
          height={HEIGHT}
          style={{ transform: `scale(${scale})` }}
          onLoad={() => {
            setShown(true);
            window.setTimeout(() => leave.current(), RUN_MS);
          }}
        />
      )}
    </span>
  );
}
