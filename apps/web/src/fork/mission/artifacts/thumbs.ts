import { useSyncExternalStore } from "react";

/** Small pictures of files. A tile must not decode a 4K screenshot to draw 200 pixels of it. */
export interface Thumb {
  readonly src: string;
  /** Size of the original picture. */
  readonly width: number;
  readonly height: number;
}

export type ThumbKind = "image" | "video" | "pdf" | "word";
/** "failed" means the original has to be shown, or a file mark. */
type ThumbState = Thumb | "failed";

const THUMB_WIDTH = 640;
const MAX_THUMBS = 300;
const MAX_FILE_BYTES = 40 * 1024 * 1024;
const PARALLEL = 3;

const thumbs = new Map<string, ThumbState>();
const listeners = new Map<string, Set<() => void>>();
const queue: { readonly key: string; readonly url: string; readonly kind: ThumbKind }[] = [];
const started = new Set<string>();
let active = 0;

const VOLATILE_PARAMS = new Set([
  "token",
  "sig",
  "signature",
  "expires",
  "exp",
  "x-amz-signature",
  "x-amz-security-token",
  "x-amz-date",
  "x-amz-expires",
  "x-amz-credential",
  "x-amz-algorithm",
  "x-goog-signature",
  "x-goog-date",
  "x-goog-expires",
  "x-goog-credential",
  "x-goog-algorithm",
  "googleaccessid",
  "awsaccesskeyid",
]);

function thumbCacheKey(url: string): string {
  try {
    const parsed = new URL(url, window.location.href);
    const kept: [string, string][] = [];
    for (const [k, v] of parsed.searchParams) {
      if (!VOLATILE_PARAMS.has(k.toLowerCase())) kept.push([k, v]);
    }
    kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const qs = new URLSearchParams(kept).toString();
    return `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ""}`;
  } catch {
    return url;
  }
}

async function toThumb(bitmap: ImageBitmap, width: number, height: number): Promise<Thumb> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("bitmaprenderer");
  if (context === null) throw new Error("No canvas");
  context.transferFromImageBitmap(bitmap);
  const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.86 });
  return { src: URL.createObjectURL(blob), width, height };
}

async function readFile(url: string): Promise<Blob> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  const contentLength = response.headers.get("content-length");
  if (!response.ok || (contentLength !== null && Number(contentLength) > MAX_FILE_BYTES)) {
    void response.body?.cancel();
    throw new Error("Not readable");
  }
  if (contentLength !== null) return response.blob();
  const reader = response.body?.getReader();
  if (reader === undefined) return response.blob();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_FILE_BYTES) {
      void reader.cancel();
      throw new Error("Not readable");
    }
    chunks.push(value);
  }
  const contentType = response.headers.get("content-type");
  return new Blob(chunks as BlobPart[], contentType === null ? undefined : { type: contentType });
}

async function imageThumb(url: string): Promise<Thumb> {
  const blob = await readFile(url);
  const full = await createImageBitmap(blob);
  const { width, height } = full;
  if (width <= THUMB_WIDTH) return toThumb(full, width, height);
  let small: ImageBitmap;
  try {
    small = await createImageBitmap(full, {
      resizeWidth: THUMB_WIDTH,
      resizeHeight: Math.max(1, Math.round((height * THUMB_WIDTH) / width)),
      resizeQuality: "medium",
    });
  } finally {
    full.close();
  }
  return toThumb(small, width, height);
}

/** A frame from just after the start, since recordings often open on a blank one. */
async function videoThumb(url: string): Promise<Thumb> {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.preload = "metadata";
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error("Too slow")), 15_000);
      const end = (act: () => void) => () => {
        window.clearTimeout(timer);
        act();
      };
      video.addEventListener("seeked", end(resolve), { once: true });
      video.addEventListener(
        "error",
        end(() => reject(new Error("Not readable"))),
        { once: true },
      );
      video.addEventListener(
        "loadedmetadata",
        () => (video.currentTime = Math.min(1, (video.duration || 2) / 2)),
        { once: true },
      );
      video.src = url;
    });
    const { videoWidth: width, videoHeight: height } = video;
    const frame = await createImageBitmap(video, {
      resizeWidth: THUMB_WIDTH,
      resizeHeight: Math.max(1, Math.round((height * THUMB_WIDTH) / width)),
      resizeQuality: "medium",
    });
    return await toThumb(frame, width, height);
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

async function makeThumb(url: string, kind: ThumbKind): Promise<Thumb> {
  if (kind === "image") return imageThumb(url);
  if (kind === "video") return videoThumb(url);
  const bytes = await (await readFile(url)).arrayBuffer();
  const { firstPage } = await import("./documentPage");
  const page = await firstPage(bytes, kind, THUMB_WIDTH);
  return toThumb(page, page.width, page.height);
}

function settle(key: string, state: ThumbState) {
  const previous = thumbs.get(key);
  if (previous !== undefined && previous !== "failed" && previous !== state) {
    URL.revokeObjectURL(previous.src);
  }
  thumbs.set(key, state);
  if (thumbs.size > MAX_THUMBS) {
    for (const [old, value] of thumbs) {
      if (listeners.has(old)) continue;
      if (value !== "failed") URL.revokeObjectURL(value.src);
      thumbs.delete(old);
      started.delete(old);
      if (thumbs.size <= MAX_THUMBS) break;
    }
  }
  for (const listener of listeners.get(key) ?? []) listener();
}

function pump() {
  while (active < PARALLEL) {
    const next = queue.pop();
    if (next === undefined) return;
    // Scrolled past before its turn came.
    if (!listeners.has(next.key)) {
      started.delete(next.key);
      continue;
    }
    active += 1;
    void makeThumb(next.url, next.kind)
      .catch((): ThumbState => "failed")
      .then((state) => {
        active -= 1;
        settle(next.key, state);
        pump();
      });
  }
}

/** Starts drawing the thumbnail while something on screen asks for it. */
export function useThumb(
  url: string | null,
  kind: ThumbKind,
  stableKey?: string,
): ThumbState | null {
  const key = url === null ? null : (stableKey ?? thumbCacheKey(url));
  return useSyncExternalStore(
    (listener) => {
      if (url === null || key === null) return () => undefined;
      const own = listeners.get(key) ?? new Set();
      listeners.set(key, own.add(listener));
      if (!started.has(key)) {
        started.add(key);
        queue.push({ key, url, kind });
        pump();
      }
      return () => {
        own.delete(listener);
        if (own.size === 0) listeners.delete(key);
      };
    },
    () => (key === null ? null : (thumbs.get(key) ?? null)),
  );
}

/** The thumbnail when a tile already drew it, to stand in while the original loads. */
export function knownThumb(url: string, stableKey?: string): Thumb | null {
  const state = thumbs.get(stableKey ?? thumbCacheKey(url));
  return state === undefined || state === "failed" ? null : state;
}
