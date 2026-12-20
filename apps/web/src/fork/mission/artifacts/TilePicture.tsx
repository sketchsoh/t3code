/* oxlint-disable shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { useEffect, useState } from "react";

import { parseRows } from "./artifactLogic";
import { PageTile } from "./PageTile";
import { useThumb, type ThumbKind } from "./thumbs";
import type { MissionArtifact } from "../source";
import { MissionIcon } from "../ui";

/** Signed links end in the file name. */
export function extensionOf(url: string): string {
  try {
    return (
      /\.([a-z0-9]+)$/i.exec(new URL(url, window.location.href).pathname)?.[1]?.toLowerCase() ?? ""
    );
  } catch {
    return "";
  }
}

function FileMark({ label }: { readonly label: string }) {
  return (
    <span className="mission-artifact-mark">
      <MissionIcon name="file-text" />
      <small>{label.toUpperCase()}</small>
    </span>
  );
}

function ThumbPicture({
  url,
  kind,
  near,
  onGone,
}: {
  readonly url: string;
  readonly kind: ThumbKind;
  readonly near: boolean;
  readonly onGone: () => void;
}) {
  const [wanted, setWanted] = useState(near);
  if (near && !wanted) setWanted(true);
  const thumb = useThumb(wanted ? url : null, kind);
  if (thumb === null) return null;
  if (thumb !== "failed")
    return (
      <img src={thumb.src} alt="" data-paper={kind === "pdf" || kind === "word" || undefined} />
    );
  return kind === "image" ? (
    <img src={url} alt="" decoding="async" onError={onGone} />
  ) : (
    <FileMark label={extensionOf(url)} />
  );
}

const ROWS = 8;
const COLUMNS = 5;
const LINES = 14;
export const TEXT = new Set([
  "txt",
  "md",
  "markdown",
  "json",
  "log",
  "yml",
  "yaml",
  "toml",
  "xml",
  "ini",
]);
const MAX_OPENINGS = 200;
const OPENING_PARALLEL = 6;
const openings = new Map<string, Promise<string>>();
const openingQueue: (() => void)[] = [];
let openingActive = 0;

function pumpOpenings() {
  while (openingActive < OPENING_PARALLEL) {
    const start = openingQueue.shift();
    if (start === undefined) return;
    openingActive += 1;
    start();
  }
}

function scheduleOpening<T>(run: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    openingQueue.push(() => {
      run()
        .then(resolve, reject)
        .finally(() => {
          openingActive -= 1;
          pumpOpenings();
        });
    });
    pumpOpenings();
  });
}

function touchOpening(url: string, reading: Promise<string>) {
  openings.delete(url);
  openings.set(url, reading);
  while (openings.size > MAX_OPENINGS) {
    const oldest = openings.keys().next().value;
    if (oldest === undefined) break;
    openings.delete(oldest);
  }
}

/** The start of a file, without fetching the rest of it. */
function readOpening(url: string) {
  const known = openings.get(url);
  if (known !== undefined) {
    touchOpening(url, known);
    return known;
  }
  const reading = scheduleOpening(async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
    if (!response.ok || reader === undefined) throw new Error("Not readable");
    let text = "";
    while (text.length < 8_000) {
      const { done, value } = await reader.read();
      if (done) break;
      text += value;
    }
    void reader.cancel();
    return text.slice(0, 8_000);
  });
  touchOpening(url, reading);
  reading.catch(() => openings.delete(url));
  return reading;
}

function OpeningPicture({ url, extension }: { readonly url: string; readonly extension: string }) {
  const [text, setText] = useState<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the start of the file from the host
  useEffect(() => {
    let gone = false;
    readOpening(url).then(
      (value) => {
        if (!gone) setText(value);
      },
      () => {
        if (!gone) setText("");
      },
    );
    return () => {
      gone = true;
    };
  }, [url]);
  if (text === null) return null;
  if (text.trim() === "") return <FileMark label={extension} />;
  if (TEXT.has(extension))
    return (
      <span className="mission-artifact-text">
        {text.trimStart().split("\n").slice(0, LINES).join("\n")}
      </span>
    );
  const rows = parseRows(text, extension === "tsv" ? "\t" : ",", ROWS, COLUMNS);
  return (
    <span
      className="mission-artifact-table"
      style={{ "--columns": rows[0]?.length ?? 1 } as React.CSSProperties}
    >
      {rows.flatMap((row, line) =>
        row.map((cell, column) => (
          // oxlint-disable-next-line react/no-array-index-key -- the rows of a read file never move
          <span key={`${line}:${column}`} data-head={line === 0 || undefined}>
            {cell}
          </span>
        )),
      )}
    </span>
  );
}

/** A small picture of any file: the image, the first page, the opening lines or the page itself. */
export function TilePicture({
  artifact,
  url,
  near,
  onGone,
}: {
  readonly artifact: MissionArtifact;
  readonly url: string;
  readonly near: boolean;
  readonly onGone: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const fail = () => setFailed(true);
  const extension = extensionOf(url);
  if (artifact.kind === "image")
    return <ThumbPicture url={url} kind="image" near={near} onGone={onGone} />;
  if (artifact.kind === "video")
    return (
      <>
        <ThumbPicture url={url} kind="video" near={near} onGone={onGone} />
        <span className="mission-artifact-play">
          <MissionIcon name="play" />
        </span>
      </>
    );
  if (failed) return <FileMark label={extension || artifact.kind} />;
  if (artifact.kind === "page") return near ? <PageTile url={url} onFail={fail} /> : null;
  if (extension === "pdf") return <ThumbPicture url={url} kind="pdf" near={near} onGone={onGone} />;
  if (extension === "docx")
    return <ThumbPicture url={url} kind="word" near={near} onGone={onGone} />;
  if (extension === "csv" || extension === "tsv" || TEXT.has(extension))
    return near ? <OpeningPicture url={url} extension={extension} /> : null;
  return <FileMark label={extension || artifact.kind} />;
}
