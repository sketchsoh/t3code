/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useSyncExternalStore } from "react";

import { previewRetryHandlers, useArtifactStatus } from "./indexProgress";
import { TilePicture } from "./TilePicture";
import {
  EMPTY_THREADS,
  artifactFileKey,
  useMissionActions,
  useMissionArtifactPreview,
  useMissionMode,
  useMissionSource,
  useMissionThread,
  type MissionArtifact,
} from "../source";
import { useMissionStore } from "../stores";
import { MissionArtifactPreview, MissionIcon, MissionProjectMark } from "../ui";
import "./artifacts.css";

/** Starts loading a little before a tile scrolls into view. Nested scrollers ignore `rootMargin`. */
const NEAR: IntersectionObserverInit & { readonly scrollMargin: string } = {
  scrollMargin: "480px",
};

const nearCallbacks = new WeakMap<Element, (near: boolean) => void>();
let sharedObserver: IntersectionObserver | null = null;

function getSharedObserver(): IntersectionObserver {
  if (sharedObserver === null) {
    sharedObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        nearCallbacks.get(entry.target)?.(entry.isIntersecting);
      }
    }, NEAR);
  }
  return sharedObserver;
}

const PREVIEW_PARALLEL = 6;

interface PreviewJob {
  readonly run: () => boolean;
  cancelled: boolean;
}

const previewQueue: PreviewJob[] = [];
let previewActive = 0;

function pumpPreviewQueue() {
  while (previewActive < PREVIEW_PARALLEL) {
    const job = previewQueue.shift();
    if (job === undefined) return;
    if (job.cancelled) continue;
    previewActive += 1;
    if (!job.run()) {
      previewActive -= 1;
    }
  }
}

function enqueuePreviewLoad(
  source: ReturnType<typeof useMissionSource>,
  artifactId: string,
  versionIndex: number,
): () => void {
  const store = source.getArtifactPreviewStore(artifactId, versionIndex);
  const job: PreviewJob = {
    cancelled: false,
    run: () => {
      if (store.get().status !== "idle") return false;
      let finished = false;
      let unsubscribe: (() => void) | undefined;
      const finish = () => {
        if (finished) return;
        finished = true;
        unsubscribe?.();
        unsubscribe = undefined;
        previewActive -= 1;
        pumpPreviewQueue();
      };
      unsubscribe = store.subscribe(() => {
        const next = store.get();
        if (next.status === "ready" || next.status === "unavailable") {
          finish();
        }
      });
      source.loadArtifactPreview(artifactId, versionIndex);
      const after = store.get();
      if (after.status === "ready" || after.status === "unavailable") {
        finished = true;
        unsubscribe?.();
        unsubscribe = undefined;
        return false;
      }
      return true;
    },
  };
  previewQueue.push(job);
  pumpPreviewQueue();
  return () => {
    job.cancelled = true;
  };
}

const KINDS: readonly { readonly value: MissionArtifact["kind"]; readonly label: string }[] = [
  { value: "image", label: "Images" },
  { value: "video", label: "Videos" },
  { value: "page", label: "Pages" },
  { value: "document", label: "Docs" },
  { value: "report", label: "Reports" },
];

function addToPrompt(reference: string): string | null {
  const editor = document.querySelector<HTMLElement>(
    '[data-testid="composer-editor"],.mission-composer [contenteditable]',
  );
  if (!editor) return "Open a composer to add this reference.";
  editor.focus();
  return document.execCommand("insertText", false, reference)
    ? null
    : "The composer could not insert this reference.";
}

async function download(url: string, name: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return "The host did not allow this download.";
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(await response.blob());
    anchor.download = name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
    return null;
  } catch {
    return "The host did not allow this download.";
  }
}

function dragReference(event: React.DragEvent, reference: string) {
  event.dataTransfer.setData("text/plain", reference);
  event.dataTransfer.effectAllowed = "copy";
}

function ArtifactCard({
  artifact,
  prompt,
  onReview,
}: {
  readonly artifact: MissionArtifact;
  /** There is a composer next to these tiles. */
  readonly prompt: boolean;
  readonly onReview: () => void;
}) {
  const live = useMissionMode() === "live";
  const source = useMissionSource();
  const [reason, setReason] = useState<string | null>(null);
  const versionIndex = Math.max(0, artifact.versions.length - 1);
  const [near, setNear] = useState(!live);
  const preview = useMissionArtifactPreview(artifact, versionIndex, false);
  const hasVersion = artifact.versions[versionIndex] !== undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- queues lazy artifact preview loads with concurrency cap while card is near viewport
  useEffect(() => {
    if (!near || !hasVersion || preview.status !== "idle") return;
    return enqueuePreviewLoad(source, artifact.id, versionIndex);
  }, [near, hasVersion, preview.status, source, artifact.id, versionIndex]);
  const ready = preview.status === "ready" ? preview.preview : null;
  const url = ready?.type === "image" || ready?.type === "link" ? ready.url : null;
  const reference = artifact.url ?? artifact.name;
  const retryHandler = previewRetryHandlers.get(`${artifact.id}:${versionIndex}`);
  const observe = (element: HTMLDivElement | null) => {
    if (!live || !element) return;
    const observer = getSharedObserver();
    nearCallbacks.set(element, setNear);
    observer.observe(element);
    return () => {
      nearCallbacks.delete(element);
      observer.unobserve(element);
    };
  };
  return (
    <div
      className="mission-artifact-card"
      data-state={preview.status}
      ref={observe}
      draggable
      onDragStart={(event) => dragReference(event, reference)}
    >
      <button type="button" data-artifact onClick={onReview} aria-label={`Open ${artifact.name}`}>
        <span className="mission-artifact-thumb">
          {preview.status === "unavailable" ? (
            <span className="mission-artifact-mark">
              <MissionIcon name="images" />
              <small>Did not load</small>
            </span>
          ) : live ? (
            url === null ? null : (
              <TilePicture
                artifact={artifact}
                url={url}
                near={near}
                // A web picture that is gone only fails once the browser asks for it.
                onGone={() => useArtifactStatus.getState().setGone(artifact.id, true)}
              />
            )
          ) : (
            <MissionArtifactPreview
              state={preview}
              width={114}
              height={76}
              designWidth={artifact.width || undefined}
              designHeight={artifact.height || undefined}
              fill
            />
          )}
        </span>
        {artifact.mine ? null : <b>{artifact.name}</b>}
      </button>
      <div className="mission-artifact-tools">
        {prompt ? (
          <button
            type="button"
            className="mission-ctl"
            aria-label={`Add ${artifact.name} to the prompt`}
            onClick={() => setReason(addToPrompt(reference))}
          >
            <MissionIcon name="plus" />
          </button>
        ) : null}
        {live && url !== null ? (
          <button
            type="button"
            className="mission-ctl"
            aria-label={`Download ${artifact.name}`}
            onClick={() => void download(url, artifact.name).then(setReason)}
          >
            <MissionIcon name="arrow-down" />
          </button>
        ) : null}
        {live && preview.status === "unavailable" && retryHandler !== undefined ? (
          <button
            type="button"
            className="mission-ctl"
            aria-label={`Load ${artifact.name} again`}
            onClick={retryHandler}
          >
            <MissionIcon name="rotate-ccw" />
          </button>
        ) : null}
      </div>
      {reason ? <p role="status">{reason}</p> : null}
    </div>
  );
}

export interface ArtifactGroup {
  readonly threadKey: string;
  /** What agents made comes first, then what you attached. Newest first in both. */
  readonly artifacts: readonly MissionArtifact[];
}

/** Newest thread first, as the index delivers them. */
function groupArtifacts(artifacts: readonly MissionArtifact[]): readonly ArtifactGroup[] {
  const groups = new Map<string, MissionArtifact[]>();
  for (const artifact of artifacts.toReversed()) {
    const group = groups.get(artifact.threadKey);
    if (group) group.push(artifact);
    else groups.set(artifact.threadKey, [artifact]);
  }
  return [...groups].toReversed().map(([threadKey, group]) => ({
    threadKey,
    artifacts: group.toSorted((left, right) => Number(left.mine ?? 0) - Number(right.mine ?? 0)),
  }));
}

const DAY = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

export function ArtifactThread({
  group,
  scoped,
  limit,
  prompt,
  onReview,
}: {
  readonly group: ArtifactGroup;
  /** The thread is already open next to this list, so it needs no heading. */
  readonly scoped: boolean;
  /** Tiles shown before "Show all". */
  readonly limit: number;
  readonly prompt: boolean;
  readonly onReview: (group: ArtifactGroup, artifact: MissionArtifact) => void;
}) {
  const thread = useMissionThread(group.threadKey);
  const actions = useMissionActions();
  const [all, setAll] = useState(scoped);
  const count = group.artifacts.length;
  const newest = group.artifacts.reduce(
    (latest, { createdAt }) => (createdAt !== null && createdAt > latest ? createdAt : latest),
    "",
  );
  const tiles = (
    <div className="mission-artifact-tiles">
      {(all ? group.artifacts : group.artifacts.slice(0, limit)).map((artifact) => (
        <ArtifactCard
          key={artifact.id}
          artifact={artifact}
          prompt={prompt}
          onReview={() => onReview(group, artifact)}
        />
      ))}
    </div>
  );
  if (scoped) return tiles;
  return (
    <section className="mission-artifact-thread">
      <header>
        <button
          type="button"
          aria-label={`Open ${thread?.title ?? "thread"}`}
          onClick={() => void actions.open(group.threadKey)}
        >
          <MissionProjectMark
            project={thread?.project ?? null}
            environmentId={thread?.environmentId ?? ""}
            size={16}
          />
          <b>{thread?.title ?? "Thread"}</b>
          <MissionIcon name="arrow-up-right" className="mission-icon-small" />
        </button>
        {newest === "" ? null : <time dateTime={newest}>{DAY.format(new Date(newest))}</time>}
        {count > limit ? (
          <button
            type="button"
            className="mission-artifact-more"
            aria-expanded={all}
            onClick={() => setAll(!all)}
          >
            {all ? "Show fewer" : `Show all ${count}`}
          </button>
        ) : null}
      </header>
      {tiles}
    </section>
  );
}

export function moveFocus(event: React.KeyboardEvent<HTMLElement>) {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
  if (step === undefined) return;
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      "[data-artifact], .mission-artifact-thread > header > button",
    ),
  ];
  const index = items.indexOf(document.activeElement as HTMLElement);
  if (index < 0) return;
  event.preventDefault();
  items[index + step]?.focus();
}

export type ArtifactKindFilter = MissionArtifact["kind"] | null;

/** Filtering, counts and opening, shared by the rail and the page. */
export function useArtifactList(
  artifacts: readonly MissionArtifact[],
  query: string,
  kind: ArtifactKindFilter,
  /** Keeps the chosen type while threads that may hold it are still being read. */
  loading = false,
) {
  const navigate = useNavigate();
  const source = useMissionSource();
  const gone = useArtifactStatus((state) => state.gone);
  const needle = query.trim().toLowerCase();
  const threads = useSyncExternalStore(
    (listener) => (needle.length === 0 ? () => undefined : source.subscribe(listener)),
    () => (needle.length === 0 ? EMPTY_THREADS : source.getThreads()),
    () => EMPTY_THREADS,
  );
  const matching = artifacts.filter((artifact) => {
    // Changed files belong to the diff panel and Review. Here they would bury everything else.
    if (artifact.kind === "diff") return false;
    if (needle.length === 0) return true;
    const owner = threads.get(artifact.threadKey)?.title ?? "";
    return `${artifact.name} ${artifact.kind} ${owner}`.toLowerCase().includes(needle);
  });
  const found = matching.filter((artifact) => !gone.has(artifact.id));
  const counts = new Map<MissionArtifact["kind"], number>();
  for (const artifact of found) {
    counts.set(artifact.kind, (counts.get(artifact.kind) ?? 0) + 1);
  }
  const kinds = KINDS.flatMap((item) => {
    const count = counts.get(item.value) ?? 0;
    return count > 0 ? [{ ...item, count }] : [];
  });
  const activeKind = loading || kinds.some((item) => item.value === kind) ? kind : null;
  const filtered =
    activeKind === null ? found : found.filter((artifact) => artifact.kind === activeKind);
  const groups = groupArtifacts(filtered);
  const review = (group: ArtifactGroup, chosen: MissionArtifact) => {
    const own = artifacts.filter((artifact) => artifact.threadKey === group.threadKey);
    const listed = group.artifacts;
    useMissionStore.getState().openReview(
      listed.map((artifact) => ({
        threadKey: group.threadKey,
        artifactIndex: own.indexOf(artifact),
        fileKey: artifactFileKey(artifact),
      })),
      listed.indexOf(chosen),
      true,
    );
    void navigate({ to: "/mission/review" });
  };
  return { kinds, activeKind, groups, review, goneCount: matching.length - found.length };
}

export function ArtifactKinds({
  kinds,
  value,
  counts = false,
  reserve = false,
  onChange,
}: {
  readonly kinds: ReturnType<typeof useArtifactList>["kinds"];
  readonly value: ArtifactKindFilter;
  readonly counts?: boolean;
  /** Holds the row's place while files are still being found, so the tiles do not jump down. */
  readonly reserve?: boolean;
  readonly onChange: (kind: ArtifactKindFilter) => void;
}) {
  if (kinds.length < 2)
    return reserve ? <div className="mission-artifact-kinds" aria-hidden data-empty /> : null;
  return (
    <div className="mission-artifact-kinds" role="group" aria-label="Type">
      {[{ value: null, label: "All", count: null }, ...kinds].map((item) => (
        <button
          key={item.label}
          type="button"
          aria-pressed={value === item.value}
          onClick={() => onChange(item.value)}
        >
          {item.label}
          {!counts || item.count === null ? null : <span> {item.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function GoneNote({ count }: { readonly count: number }) {
  return count === 0 ? null : (
    <p className="mission-artifact-gone">
      {count === 1 ? "1 file was deleted from disk." : `${count} files were deleted from disk.`}
    </p>
  );
}
