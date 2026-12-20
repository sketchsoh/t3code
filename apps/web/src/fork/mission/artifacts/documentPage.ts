import { openPdf } from "../../../components/files/pdfDocument";
import type { WordMethods } from "../../../components/files/office/word-protocol";
import { createWorkerClient } from "../../../components/files/office/worker-rpc";

const WORKER_IDLE_MS = 15_000;

let docQueue: Promise<void> = Promise.resolve();
let wordWorker: Worker | null = null;
let wordEngine: ReturnType<typeof createWorkerClient<WordMethods>> | null = null;
let wordIdleTimer = 0;

function enqueueDoc<T>(run: () => Promise<T>): Promise<T> {
  const next = docQueue.then(run, run);
  docQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function resetWordWorker() {
  if (wordIdleTimer !== 0) {
    window.clearTimeout(wordIdleTimer);
    wordIdleTimer = 0;
  }
  wordWorker?.terminate();
  wordWorker = null;
  wordEngine = null;
}

function scheduleWordWorkerIdle() {
  if (wordIdleTimer !== 0) window.clearTimeout(wordIdleTimer);
  wordIdleTimer = window.setTimeout(() => {
    wordIdleTimer = 0;
    resetWordWorker();
  }, WORKER_IDLE_MS);
}

function getWordEngine() {
  if (wordIdleTimer !== 0) {
    window.clearTimeout(wordIdleTimer);
    wordIdleTimer = 0;
  }
  if (wordWorker === null || wordEngine === null) {
    const worker = new Worker(
      new URL("../../../components/files/office/document.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.addEventListener("error", () => {
      if (wordWorker === worker) resetWordWorker();
    });
    worker.addEventListener("messageerror", () => {
      if (wordWorker === worker) resetWordWorker();
    });
    wordWorker = worker;
    wordEngine = createWorkerClient<WordMethods>(worker);
  }
  return wordEngine;
}

async function pdfPage(bytes: ArrayBuffer, width: number): Promise<ImageBitmap> {
  const task = openPdf(bytes);
  const canvas = document.createElement("canvas");
  try {
    const page = await (await task.promise).getPage(1);
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport, background: "white" }).promise;
    return await createImageBitmap(canvas);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    void task.destroy();
  }
}

async function wordPage(bytes: ArrayBuffer, width: number): Promise<ImageBitmap> {
  const engine = getWordEngine();
  try {
    const { pages } = await engine.call("open", { bytes }, { transfer: [bytes] });
    const scale = width / (pages[0]?.width ?? width);
    const painted = await engine.call("paint", { index: 0, scale, ratio: 1 });
    if (painted === undefined) throw new Error("No page");
    return painted.bitmap;
  } catch (error) {
    resetWordWorker();
    throw error;
  } finally {
    if (wordWorker !== null) scheduleWordWorkerIdle();
  }
}

export const firstPage = (bytes: ArrayBuffer, kind: "pdf" | "word", width: number) =>
  enqueueDoc(() => (kind === "pdf" ? pdfPage(bytes, width) : wordPage(bytes, width)));
