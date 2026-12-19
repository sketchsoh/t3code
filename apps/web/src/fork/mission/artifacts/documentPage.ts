import { openPdf } from "../../../components/files/pdfDocument";
import type { WordMethods } from "../../../components/files/office/word-protocol";
import { createWorkerClient } from "../../../components/files/office/worker-rpc";

async function pdfPage(bytes: ArrayBuffer, width: number): Promise<ImageBitmap> {
  const task = openPdf(bytes);
  try {
    const page = await (await task.promise).getPage(1);
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport, background: "white" }).promise;
    return await createImageBitmap(canvas);
  } finally {
    void task.destroy();
  }
}

async function wordPage(bytes: ArrayBuffer, width: number): Promise<ImageBitmap> {
  const worker = new Worker(
    new URL("../../../components/files/office/document.worker.ts", import.meta.url),
    { type: "module" },
  );
  try {
    const failed = new Promise<never>((_, reject) => {
      worker.addEventListener("error", () => reject(new Error("Not readable")));
    });
    const engine = createWorkerClient<WordMethods>(worker);
    const draw = async () => {
      const { pages } = await engine.call("open", { bytes }, { transfer: [bytes] });
      const scale = width / (pages[0]?.width ?? width);
      return engine.call("paint", { index: 0, scale, ratio: 1 });
    };
    const painted = await Promise.race([draw(), failed]);
    if (painted === undefined) throw new Error("No page");
    return painted.bitmap;
  } finally {
    worker.terminate();
  }
}

export const firstPage = (bytes: ArrayBuffer, kind: "pdf" | "word", width: number) =>
  kind === "pdf" ? pdfPage(bytes, width) : wordPage(bytes, width);
