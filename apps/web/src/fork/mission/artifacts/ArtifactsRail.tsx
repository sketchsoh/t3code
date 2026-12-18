/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { artifactIndexProgress, previewRetryHandlers, threadsRead } from "./indexProgress";
import { useDisplayedRail, useMissionPanelAdapter } from "../railAdapter";
import {
  artifactFileKey,
  useMissionActions,
  useMissionArtifactIndex,
  useMissionArtifactPreview,
  useMissionArtifacts,
  useMissionMode,
  useMissionThread,
  useMissionThreads,
  type MissionArtifact,
  type MissionArtifactScope,
} from "../source";
import { useMissionStore } from "../stores";
import { MissionArtifactPreview, MissionIcon, Segmented } from "../ui";
import { missionSwap } from "../zoom";
import "./artifacts.css";

const GROUP_PAGE = 20;
const FILES_PER_THREAD = 5;

const KINDS: readonly { readonly value: MissionArtifact["kind"]; readonly label: string }[] = [
  { value: "image", label: "Images" },
  { value: "page", label: "Pages" },
  { value: "document", label: "Docs" },
  { value: "report", label: "Reports" },
  { value: "diff", label: "Code" },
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

const basename = (artifact: MissionArtifact) => artifact.name.split("/").at(-1) ?? artifact.name;

function dragReference(event: React.DragEvent, reference: string) {
  event.dataTransfer.setData("text/plain", reference);
  event.dataTransfer.effectAllowed = "copy";
}

/** Anything without a picture reads as a list. Its name says more than an empty thumbnail. */
function FileRow({
  artifact,
  folder,
  onReview,
}: {
  readonly artifact: MissionArtifact;
  readonly folder: string | null;
  readonly onReview: () => void;
}) {
  const [reason, setReason] = useState<string | null>(null);
  const icon =
    artifact.kind === "diff" ? "file-diff" : artifact.kind === "page" ? "panel-right" : "file-text";
  return (
    <div
      className="mission-artifact-file"
      draggable
      onDragStart={(event) => dragReference(event, artifact.name)}
    >
      <button type="button" data-artifact onClick={onReview} aria-label={`Review ${artifact.name}`}>
        <MissionIcon name={icon} className="mission-icon-small" />
        <b>{basename(artifact)}</b>
        {folder ? <i>{folder}</i> : null}
        {artifact.changes ? (
          <span>
            <em className="mission-add">+{artifact.changes.additions}</em>
            <em className="mission-del">-{artifact.changes.deletions}</em>
          </span>
        ) : null}
      </button>
      <button
        type="button"
        className="mission-ctl"
        aria-label={`Add ${artifact.name} to the prompt`}
        onClick={() => setReason(addToPrompt(artifact.name))}
      >
        <MissionIcon name="plus" />
      </button>
      {reason ? <p role="status">{reason}</p> : null}
    </div>
  );
}

function ArtifactCard({
  artifact,
  onReview,
}: {
  readonly artifact: MissionArtifact;
  readonly onReview: () => void;
}) {
  const live = useMissionMode() === "live";
  const [reason, setReason] = useState<string | null>(null);
  const versionIndex = Math.max(0, artifact.versions.length - 1);
  const [visible, setVisible] = useState(!live);
  const preview = useMissionArtifactPreview(artifact, versionIndex, !live || visible);
  const ready = preview.status === "ready" ? preview.preview : null;
  const url = ready?.type === "image" ? ready.url : null;
  const reference = artifact.url ?? artifact.name;
  const retryHandler = previewRetryHandlers.get(`${artifact.id}:${versionIndex}`);
  return (
    <div
      className="mission-artifact-card"
      data-state={preview.status}
      ref={(element) => {
        if (!live || !element) return;
        const observer = new IntersectionObserver(
          ([entry]) => setVisible(entry?.isIntersecting ?? false),
          { rootMargin: "120px" },
        );
        observer.observe(element);
        return () => observer.disconnect();
      }}
      draggable
      onDragStart={(event) => dragReference(event, reference)}
    >
      <button type="button" data-artifact onClick={onReview} aria-label={`Review ${artifact.name}`}>
        <span className="mission-artifact-thumb">
          {preview.status === "unavailable" ? (
            <span className="mission-artifact-mark">
              <MissionIcon name="images" />
              <small>Cannot be opened</small>
            </span>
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
        <b>{artifact.name}</b>
      </button>
      <div className="mission-artifact-tools">
        <button
          type="button"
          className="mission-ctl"
          aria-label={`Add ${artifact.name} to the prompt`}
          onClick={() => setReason(addToPrompt(reference))}
        >
          <MissionIcon name="plus" />
        </button>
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

interface ArtifactGroup {
  readonly threadKey: string;
  readonly visual: readonly MissionArtifact[];
  readonly files: readonly MissionArtifact[];
}

/** Newest thread first, as the index delivers them. Inside a thread the newest file comes first. */
function groupArtifacts(
  artifacts: readonly MissionArtifact[],
  live: boolean,
): readonly ArtifactGroup[] {
  const groups = new Map<string, { visual: MissionArtifact[]; files: MissionArtifact[] }>();
  for (const artifact of artifacts) {
    const group = groups.get(artifact.threadKey) ?? { visual: [], files: [] };
    groups.set(artifact.threadKey, group);
    const pictured = live ? artifact.kind === "image" : artifact.kind !== "diff";
    (pictured ? group.visual : group.files).push(artifact);
  }
  return [...groups].map(([threadKey, group]) => ({
    threadKey,
    visual: group.visual.toReversed(),
    files: group.files.toReversed(),
  }));
}

/** The parent folder, shown only where two files in the list share a name. */
function foldersOf(files: readonly MissionArtifact[]): ReadonlyMap<string, string> {
  const seen = new Map<string, number>();
  for (const file of files) seen.set(basename(file), (seen.get(basename(file)) ?? 0) + 1);
  return new Map(
    files
      .filter((file) => (seen.get(basename(file)) ?? 0) > 1)
      .map((file) => [file.id, file.name.split("/").at(-2) ?? ""]),
  );
}

function ArtifactThread({
  group,
  scoped,
  onReview,
}: {
  readonly group: ArtifactGroup;
  readonly scoped: boolean;
  readonly onReview: (group: ArtifactGroup, artifact: MissionArtifact) => void;
}) {
  const thread = useMissionThread(group.threadKey);
  const actions = useMissionActions();
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(scoped);
  const folders = foldersOf(group.files);
  const files = all ? group.files : group.files.slice(0, FILES_PER_THREAD);
  const hidden = group.files.length - files.length;
  const content = (
    <div className="mission-artifact-items">
      {group.visual.length > 0 ? (
        <div className="mission-artifact-tiles">
          {group.visual.map((artifact) => (
            <ArtifactCard
              key={artifact.id}
              artifact={artifact}
              onReview={() => onReview(group, artifact)}
            />
          ))}
        </div>
      ) : null}
      {files.length > 0 ? (
        <div className="mission-artifact-files">
          {files.map((artifact) => (
            <FileRow
              key={artifact.id}
              artifact={artifact}
              folder={folders.get(artifact.id) ?? null}
              onReview={() => onReview(group, artifact)}
            />
          ))}
          {hidden > 0 ? (
            <button
              type="button"
              className="mission-artifact-more"
              onClick={() => missionSwap(() => setAll(true))}
            >
              {hidden} more {hidden === 1 ? "file" : "files"}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
  if (scoped) return content;
  return (
    <section className="mission-artifact-thread" data-open={open || undefined}>
      <header>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <MissionIcon name="chevron-down" className="mission-icon-small" />
          <b>{thread?.title ?? "Thread"}</b>
          <span>{group.visual.length + group.files.length}</span>
        </button>
        <button
          type="button"
          className="mission-ctl"
          aria-label={`Open ${thread?.title ?? "thread"}`}
          onClick={() => void actions.open(group.threadKey)}
        >
          <MissionIcon name="arrow-up-right" />
        </button>
      </header>
      <div className="mission-artifact-fold" inert={!open || undefined}>
        {content}
      </div>
    </section>
  );
}

function moveFocus(event: React.KeyboardEvent<HTMLElement>) {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
  if (step === undefined) return;
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      ":is([data-artifact], header > button:first-child):not([inert] *)",
    ),
  ];
  const index = items.indexOf(document.activeElement as HTMLElement);
  if (index < 0) return;
  event.preventDefault();
  items[index + step]?.focus();
}

export function ArtifactsRail({ threadKey = null }: { readonly threadKey?: string | null }) {
  const navigate = useNavigate();
  useMissionPanelAdapter(threadKey);
  const { present, leaving } = useDisplayedRail("artifacts");
  const live = useMissionMode() === "live";
  if (!present) return null;
  return <RailContent threadKey={threadKey} leaving={leaving} live={live} navigate={navigate} />;
}

function RailContent({
  threadKey,
  leaving,
  live,
  navigate,
}: {
  threadKey: string | null;
  leaving: boolean;
  live: boolean;
  navigate: ReturnType<typeof useNavigate>;
}) {
  const thread = useMissionThread(threadKey);
  const [scope, setScope] = useState<"thread" | "project" | "all">("thread");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<MissionArtifact["kind"] | null>(null);
  const [shownGroups, setShownGroups] = useState(GROUP_PAGE);
  const scopeKey =
    scope === "thread"
      ? (threadKey ?? "")
      : scope === "project"
        ? thread?.project
          ? `${thread.environmentId}:${thread.project.id}`
          : (threadKey ?? "")
        : "all";
  const scopeValue: MissionArtifactScope = { kind: scope, key: scopeKey };
  const indexed = useMissionArtifactIndex(scopeValue);
  const threadArtifacts = useMissionArtifacts(threadKey, scope === "thread");
  const artifacts = scope === "thread" ? (threadKey === null ? [] : threadArtifacts) : indexed;
  const threads = useMissionThreadMapForFilter();
  const progress = scope === "thread" ? undefined : artifactIndexProgress.get(indexed);
  const readCount = progress?.read ?? threadsRead.get(indexed) ?? 0;

  const found = artifacts.filter((artifact) => {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) return true;
    const owner = threads.get(artifact.threadKey)?.title ?? "";
    return `${artifact.name} ${artifact.kind} ${owner}`.toLowerCase().includes(needle);
  });
  const kinds = KINDS.map((item) => ({
    ...item,
    count: found.filter((artifact) => artifact.kind === item.value).length,
  })).filter((item) => item.count > 0);
  const activeKind = kinds.some((item) => item.value === kind) ? kind : null;
  const filtered =
    activeKind === null ? found : found.filter((artifact) => artifact.kind === activeKind);
  const groups = groupArtifacts(filtered, live);
  const review = (group: ArtifactGroup, chosen: MissionArtifact) => {
    const own = artifacts.filter((artifact) => artifact.threadKey === group.threadKey);
    const listed = [...group.visual, ...group.files];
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
  return (
    <aside
      className={
        live
          ? "mission-scope mission-root mission-rail mission-rail-live"
          : "mission-scope mission-root mission-rail"
      }
      aria-label="Artifacts"
      inert={leaving || undefined}
    >
      <div
        data-leaving={leaving || undefined}
        className="mission-rail-shell mission-rail-artifacts"
      >
        <div className="mission-rh">
          <h3>Artifacts</h3>
        </div>
        <Segmented
          options={[
            { value: "thread", label: "This thread" },
            { value: "project", label: "Project" },
            { value: "all", label: "All" },
          ]}
          value={scope}
          ariaLabel="Scope"
          onChange={(value) => {
            missionSwap(() => {
              setScope(value as "thread" | "project" | "all");
              setShownGroups(GROUP_PAGE);
            });
          }}
        />
        <label className="mission-q2">
          <MissionIcon name="search" className="mission-icon-small" />
          <input
            placeholder="Search"
            aria-label="Search artifacts"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {kinds.length > 1 ? (
          <div className="mission-artifact-kinds" role="group" aria-label="Type">
            {[{ value: null, label: "All", count: null }, ...kinds].map((item) => (
              <button
                key={item.label}
                type="button"
                aria-pressed={activeKind === item.value}
                onClick={() => missionSwap(() => setKind(item.value))}
              >
                {item.label}
                {item.count === null ? null : <span> {item.count}</span>}
              </button>
            ))}
          </div>
        ) : null}
        {live && scope !== "thread" && (
          <div className="mission-index-status" role="status">
            <small>
              {progress && progress.total > 0
                ? `${readCount} of ${progress.total} threads read`
                : `${readCount} threads read`}
              {progress && progress.notLoaded > 0 ? `, ${progress.notLoaded} not loaded` : ""}
            </small>
            {progress && progress.notLoaded > 0 ? (
              <button type="button" onClick={progress.retry}>
                Retry
              </button>
            ) : progress && !progress.loading && progress.older > 0 ? (
              <button type="button" onClick={progress.readOlder}>
                Read older
              </button>
            ) : null}
          </div>
        )}
        <div className="mission-artifact-grid" onKeyDown={moveFocus}>
          {filtered.length === 0 ? (
            <p className="mission-muted">
              {query.trim().length > 0
                ? "Nothing matches."
                : scope === "thread"
                  ? "This thread has not produced files yet."
                  : progress?.loading
                    ? "Reading threads..."
                    : progress && progress.notLoaded > 0
                      ? "Some threads did not load yet."
                      : "No artifacts found in the threads read."}
            </p>
          ) : (
            groups
              .slice(0, shownGroups)
              .map((group) => (
                <ArtifactThread
                  key={`${scope}:${group.threadKey}`}
                  group={group}
                  scoped={scope === "thread"}
                  onReview={review}
                />
              ))
          )}
          {groups.length > shownGroups ? (
            <button
              type="button"
              className="mission-artifact-more"
              onClick={() => missionSwap(() => setShownGroups(shownGroups + GROUP_PAGE))}
            >
              {groups.length - shownGroups} more threads
            </button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}

function useMissionThreadMapForFilter() {
  return useMissionThreads();
}
