/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { mediaFileReference } from "@t3tools/client-runtime/media-reference";
import { safeDecodeURIComponent } from "@t3tools/shared/markdownLinks";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import type { OrchestrationGetTurnDiffResult } from "@t3tools/contracts/checkpointDiff";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import type { Atom, AtomRegistry } from "effect/reactivity";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { waitForAtomValue } from "../../../state/waitForAtomValue";
import type { MissionArtifact, MissionArtifactKind } from "../source";

export async function awaitAsyncResultValue<A, E>(input: {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>;
  readonly timeoutMs: number;
}): Promise<AsyncResult.AsyncResult<A, E>> {
  const isSettled = (value: AsyncResult.AsyncResult<A, E>) =>
    AsyncResult.isSuccess(value) || AsyncResult.isFailure(value);
  const initial = input.registry.get(input.atom);
  if (isSettled(initial)) return initial;
  const unmount = input.registry.mount(input.atom);
  try {
    await waitForAtomValue({
      registry: input.registry,
      atom: input.atom,
      predicate: isSettled,
      timeoutMs: input.timeoutMs,
    });
    return input.registry.get(input.atom);
  } finally {
    unmount();
  }
}

export function parseDiffSectionLines(
  patch: string,
  targets: readonly string[],
): readonly string[] | null {
  const lines = patch.split(/\r?\n/);
  const wanted = new Set(targets);
  let inFile = false;
  let found = false;
  const output: string[] = [];
  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      const parts = line.split(" ");
      const bPart = parts.at(-1) ?? "";
      const aPart = parts.at(-2) ?? "";
      const normalize = (value: string) => value.replace(/^[ab]\//, "");
      inFile =
        wanted.has(normalize(bPart)) ||
        wanted.has(normalize(aPart)) ||
        [...wanted].some((path) => normalize(bPart).endsWith(`/${path}`));
      if (inFile) found = true;
      continue;
    }
    if (!inFile) continue;
    if (
      line.startsWith("+++ ") ||
      line.startsWith("--- ") ||
      line.startsWith("index ") ||
      line.startsWith("new file") ||
      line.startsWith("deleted file") ||
      line.startsWith("similarity ") ||
      line.startsWith("rename ")
    ) {
      continue;
    }
    if (line.startsWith("@@")) {
      output.push(line);
      continue;
    }
    if (line.startsWith("+") || line.startsWith("-") || line.startsWith(" ")) {
      output.push(line);
    }
  }
  return found ? output : null;
}

export function resolveDiffFromResult(
  result: OrchestrationGetTurnDiffResult | null,
  filePath: string,
): readonly string[] | null {
  if (result === null) return null;
  const fromMain = parseDiffSectionLines(result.diff, [filePath]);
  if (fromMain !== null && fromMain.length > 0) return fromMain;
  for (const repository of result.repositories ?? []) {
    const lines = parseDiffSectionLines(repository.diff, [
      filePath,
      `${repository.relativePath}/${filePath}`,
    ]);
    if (lines !== null && lines.length > 0) return lines;
  }
  return null;
}

export type ArtifactImageTarget =
  | { readonly kind: "url"; readonly url: string }
  | { readonly kind: "host-file"; readonly path: string; readonly insideWorkspace: boolean };

function stripFileProtocol(raw: string): string {
  if (!raw.startsWith("file://")) return raw;
  try {
    return decodeURIComponent(new URL(raw).pathname);
  } catch {
    return raw.slice("file://".length);
  }
}

export function classifyArtifactImageTarget(
  rawUrl: string,
  workspaceRoot: string | null | undefined,
): ArtifactImageTarget {
  const trimmed = rawUrl.trim();
  if (/^(?:https?:|data:|blob:)/i.test(trimmed)) {
    return { kind: "url", url: trimmed };
  }
  if (trimmed.startsWith("//")) {
    return { kind: "url", url: `https:${trimmed}` };
  }
  const filePath = trimmed.startsWith("file://")
    ? stripFileProtocol(trimmed)
    : safeDecodeURIComponent(trimmed);
  const insideWorkspace =
    workspaceRoot !== null &&
    workspaceRoot !== undefined &&
    mediaFileReference(filePath, workspaceRoot).relativePath !== undefined;
  return { kind: "host-file", path: filePath, insideWorkspace };
}

export function unavailableArtifactMessage(kind: MissionArtifactKind): string {
  if (kind === "image") return "This image was deleted from disk.";
  if (kind === "video") return "This video was deleted from disk.";
  if (kind === "page") return "This page was deleted from disk.";
  if (kind === "diff") return "This checkpoint has no diff the server can load.";
  return "This document was deleted from disk.";
}

export interface ArtifactMessage {
  readonly id: string;
  readonly role: OrchestrationV2ThreadProjection["messages"][number]["role"];
  readonly runId: OrchestrationV2ThreadProjection["messages"][number]["runId"];
  readonly createdAt: OrchestrationV2ThreadProjection["messages"][number]["createdAt"];
  readonly text: string;
  readonly attachments?: readonly ChatAttachment[] | undefined;
}

export type ArtifactSource = {
  readonly messages: readonly ArtifactMessage[];
  readonly checkpoints: OrchestrationV2ThreadProjection["checkpoints"];
};

/** Adds what the open chat has not loaded. The loaded copy of a message wins. */
export function mergeArtifactSources(
  whole: ArtifactSource | null,
  loaded: ArtifactSource | null,
): ArtifactSource | null {
  if (whole === null || loaded === null) return loaded ?? whole;
  const byId = <T extends { readonly id: string }>(older: readonly T[], newer: readonly T[]) => [
    ...new Map([...older, ...newer].map((entry) => [entry.id, entry])).values(),
  ];
  return {
    messages: byId(
      whole.messages,
      loaded.messages.map((message) => ({ ...message, id: String(message.id) })),
    ),
    checkpoints: byId(whole.checkpoints, loaded.checkpoints),
  };
}

const CODE_PATTERN =
  /(^|\n)[ \t]*(```+|~~~+)[\s\S]*?(?:\n[ \t]*\2|$)|(`+)(?!`)[^\n]*?[^`\n]\3(?!`)/g;
const IMAGE_PATTERN = /!\[([^\]]*)\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+["'][^)]*)?\)/g;

/** Pictures an answer shows. Syntax quoted as code is an example, not a picture. */
export function markdownImages(
  text: string,
): readonly { readonly alt: string; readonly target: string }[] {
  if (!text.includes("![")) return [];
  return [...text.replace(CODE_PATTERN, "$1").matchAll(IMAGE_PATTERN)].map((match) => ({
    alt: match[1]?.trim() ?? "",
    target: match[2] ?? match[3] ?? "",
  }));
}

const HOST_LINK_PATTERN =
  /(?<!!)\[([^\]]+)\]\((?:<((?:file:\/\/)?\/[^>]+)>|((?:file:\/\/)?\/[^)\s]+))\)/g;

export interface HostFileLink {
  readonly label: string;
  readonly path: string;
  readonly kind: "page" | "document";
}

/** Files an answer links to on the host. Web links are sources it cites, not files it made. */
export function hostFileLinks(text: string): readonly HostFileLink[] {
  const links: HostFileLink[] = [];
  for (const match of text.matchAll(HOST_LINK_PATTERN)) {
    const target = (match[2] ?? match[3] ?? "").replace(/^file:\/\//, "").replace(/[?#].*$/, "");
    let path = target;
    try {
      path = decodeURIComponent(target);
    } catch {
      // A bare percent sign is part of the file name.
    }
    const page = /\.html?$/i.test(path);
    if (!page && !/\.(?:pdf|csv|docx?|xlsx?|pptx?)$/i.test(path)) continue;
    links.push({ label: match[1]?.trim() ?? "", path, kind: page ? "page" : "document" });
  }
  return links;
}

const textSignatureCache = new Map<string, string>();
const MAX_TEXT_CACHE = 400;

export function extractArtifactTextSignature(text: string): string {
  if (
    !text.includes("![") &&
    !text.includes("](/") &&
    !text.includes("](</") &&
    !text.includes("](file:") &&
    !text.includes("](<file:")
  )
    return "";
  const cached = textSignatureCache.get(text);
  if (cached !== undefined) {
    textSignatureCache.delete(text);
    textSignatureCache.set(text, cached);
    return cached;
  }
  const parts: string[] = [];
  for (const image of markdownImages(text)) parts.push(`i:${image.alt}:${image.target}`);
  for (const link of hostFileLinks(text)) parts.push(`l:${link.label}:${link.path}`);
  const signature = parts.join("\0");
  if (textSignatureCache.size >= MAX_TEXT_CACHE) {
    const oldest = textSignatureCache.keys().next().value;
    if (oldest !== undefined) textSignatureCache.delete(oldest);
  }
  textSignatureCache.set(text, signature);
  return signature;
}

export function artifactProjectionSignature(projection: ArtifactSource | null): string {
  if (projection === null) return "null";
  const parts: string[] = [];
  for (const message of projection.messages) {
    const attachments = message.attachments ?? [];
    const textSig = extractArtifactTextSignature(message.text);
    if (attachments.length === 0 && textSig.length === 0) continue;
    const attSig = attachments
      .map((att) => `${att.id}:${att.type}:${att.mimeType}:${att.name}`)
      .join(",");
    parts.push(
      `m:${String(message.id)}:${String(message.runId ?? "")}:${String(message.createdAt ?? "")}:${attSig}:${textSig}`,
    );
  }
  for (const checkpoint of projection.checkpoints) {
    if (checkpoint.status !== "ready" || checkpoint.files.length === 0) continue;
    const fileSig = checkpoint.files
      .map((file) => `${file.path}:${file.additions}:${file.deletions}`)
      .join(",");
    parts.push(
      `c:${String(checkpoint.id)}:${String(checkpoint.runId ?? "")}:${String(checkpoint.appRunOrdinal ?? 0)}:${String(checkpoint.capturedAt ?? "")}:${fileSig}`,
    );
  }
  return parts.join("\n");
}

function sameArtifact(left: MissionArtifact, right: MissionArtifact): boolean {
  if (left === right) return true;
  if (
    left.id !== right.id ||
    left.threadKey !== right.threadKey ||
    left.name !== right.name ||
    left.kind !== right.kind ||
    left.createdAt !== right.createdAt ||
    left.runId !== right.runId ||
    left.messageId !== right.messageId ||
    left.url !== right.url ||
    left.width !== right.width ||
    left.height !== right.height ||
    left.versions.length !== right.versions.length
  ) {
    return false;
  }
  for (let index = 0; index < left.versions.length; index += 1) {
    const leftVersion = left.versions[index];
    const rightVersion = right.versions[index];
    if (
      leftVersion === undefined ||
      rightVersion === undefined ||
      leftVersion.id !== rightVersion.id ||
      leftVersion.label !== rightVersion.label
    ) {
      return false;
    }
  }
  return true;
}

export function sameArtifacts(
  left: readonly MissionArtifact[],
  right: readonly MissionArtifact[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined || b === undefined || !sameArtifact(a, b)) return false;
  }
  return true;
}

export function reuseEqualArtifacts(
  previous: readonly MissionArtifact[],
  next: readonly MissionArtifact[],
): readonly MissionArtifact[] {
  return sameArtifacts(previous, next) ? previous : next;
}

/** The first cells of a delimited file. Quoted cells may hold the separator and line breaks. */
export function parseRows(
  text: string,
  separator: string,
  maxRows: number,
  maxColumns: number,
): readonly (readonly string[])[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((value) => value !== "")) rows.push(row.slice(0, maxColumns));
    row = [];
    cell = "";
  };
  for (let index = 0; index < text.length && rows.length < maxRows; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") endRow();
    else if (char !== "\r") cell += char;
  }
  if (rows.length < maxRows && (cell !== "" || row.length > 0)) endRow();
  const columns = Math.max(0, ...rows.map((value) => value.length));
  return rows.map((value) => [...value, ...Array<string>(columns - value.length).fill("")]);
}

export function isVideoPath(path: string): boolean {
  return /\.(?:mp4|m4v|mov|webm|ogv)(?:[?#].*)?$/i.test(path);
}
