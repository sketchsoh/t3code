/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { useDeferredValue, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";

import { observeResize } from "../../../lib/observeResize";
import {
  ArtifactKinds,
  ArtifactThread,
  GoneNote,
  moveFocus,
  useArtifactList,
  type ArtifactKindFilter,
} from "./ArtifactsList";
import { artifactIndexProgress } from "./indexProgress";
import { useOlderSettled } from "../settled";
import {
  useMissionActions,
  useMissionArtifactIndex,
  useMissionThreads,
  type MissionArtifactScope,
} from "../source";
import { useMissionStore } from "../stores";
import { GhostButton, MissionIcon, MissionMenu, MissionProjectMark } from "../ui";
import { missionSwap } from "../zoom";
import "../overview/overview.css";

const EVERYTHING: MissionArtifactScope = { kind: "all", key: "all" };
const THREADS = 8;
const TILE_WIDTH = 280;
const TILE_GAP = 20;
const FEED = ".mission-artifacts-feed";

/** Outlives the page, so coming back from a file lands where you left. */
let savedScrollTop = 0;

const usePageState = create<{
  query: string;
  kind: ArtifactKindFilter;
  project: string | null;
  shown: number;
  columns: number;
}>(() => ({ query: "", kind: null, project: null, shown: THREADS, columns: 4 }));

function show(change: { readonly kind: ArtifactKindFilter } | { readonly project: string | null }) {
  savedScrollTop = 0;
  missionSwap(() => usePageState.setState({ ...change, shown: THREADS }), FEED);
  document.querySelector(".mission-artifacts-page > .mission-overview-scroll")?.scrollTo(0, 0);
}

export function ArtifactsPage() {
  const { query, kind, project, shown, columns } = usePageState();
  const deferredQuery = useDeferredValue(query);
  const threads = useMissionThreads();
  const actions = useMissionActions();
  const activeThreadKey = useMissionStore((state) => state.activeThreadKey);
  const olderThreads = useOlderSettled();
  const [projectAnchor, setProjectAnchor] = useState<HTMLElement | null>(null);
  const [projectOpen, setProjectOpen] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const restored = useRef(false);

  const indexed = useMissionArtifactIndex(EVERYTHING, true);
  const progress = artifactIndexProgress.get(indexed);
  const loading = progress?.loading ?? true;
  const projectKeyOf = (threadKey: string) => {
    const thread = threads.get(threadKey);
    return thread?.project ? `${thread.environmentId}:${thread.project.id}` : null;
  };
  const projects = new Map(
    indexed.flatMap((artifact) => {
      const key = projectKeyOf(artifact.threadKey);
      const thread = threads.get(artifact.threadKey);
      return key !== null && thread?.project
        ? [[key, { ...thread.project, environmentId: thread.environmentId }] as const]
        : [];
    }),
  );
  const selected = project === null ? undefined : projects.get(project);
  const { kinds, activeKind, groups, review, goneCount } = useArtifactList(
    selected === undefined
      ? indexed
      : indexed.filter((artifact) => projectKeyOf(artifact.threadKey) === project),
    deferredQuery,
    kind,
    loading,
  );
  const visible = groups.slice(0, shown);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- puts the native scroll position back once the threads above it are drawn again
  useLayoutEffect(() => {
    const node = scroll.current;
    if (node === null || restored.current || visible.length === 0) return;
    node.scrollTop = savedScrollTop;
    restored.current = node.scrollTop >= savedScrollTop - 1 || !loading;
  }, [visible.length, loading]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- saves native scroll position without triggering React re-renders
  useLayoutEffect(() => {
    const node = scroll.current;
    if (node === null) return;
    let raf = 0;
    const save = () => {
      raf = 0;
      savedScrollTop = node.scrollTop;
    };
    const onScroll = () => {
      if (raf === 0) raf = requestAnimationFrame(save);
    };
    node.addEventListener("scroll", onScroll, { passive: true });
    node.addEventListener("scrollend", save, { passive: true });
    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      savedScrollTop = node.scrollTop;
      node.removeEventListener("scroll", onScroll);
      node.removeEventListener("scrollend", save);
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one row per thread needs the number of tiles the browser fits in it
  useLayoutEffect(() => {
    const node = feed.current;
    if (node === null) return;
    const measure = () => {
      const fit = Math.floor((node.clientWidth + TILE_GAP) / (TILE_WIDTH + TILE_GAP));
      const next = Math.max(2, Math.min(8, fit));
      if (usePageState.getState().columns !== next) usePageState.setState({ columns: next });
    };
    measure();
    return observeResize(node, measure);
  }, []);

  const hidden = groups.length - visible.length;
  const unread = (progress?.older ?? 0) > 0 || olderThreads.unloaded > 0;
  const older = () => {
    usePageState.setState({ shown: shown + THREADS });
    if (hidden >= THREADS) return;
    if ((progress?.older ?? 0) > 0) progress?.readOlder();
    else if (olderThreads.unloaded > 0 && !olderThreads.loading) olderThreads.more();
  };

  return (
    <section
      className="mission-scope mission-root mission-overview mission-artifacts-page"
      aria-label="Artifacts"
    >
      <header className="mission-hd">
        <nav aria-label="Breadcrumb">
          <h2>Artifacts</h2>
        </nav>
        {activeThreadKey !== null && threads.has(activeThreadKey) ? (
          <div className="mission-hd-actions">
            <GhostButton icon="maximize-2" onClick={() => void actions.open(activeThreadKey)}>
              Back to thread
            </GhostButton>
          </div>
        ) : null}
      </header>
      <div className="mission-toolbar" role="toolbar" aria-label="Filter artifacts">
        <label className="mission-toolbar-search">
          <MissionIcon name="search" />
          <input
            placeholder="Filter artifacts"
            aria-label="Filter artifacts"
            value={query}
            onChange={(event) => usePageState.setState({ query: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              usePageState.setState({ query: "" });
              event.currentTarget.blur();
            }}
          />
        </label>
        <ArtifactKinds kinds={kinds} value={activeKind} onChange={(next) => show({ kind: next })} />
        <span className="mission-toolbar-spacer" />
        {projects.size > 1 ? (
          <button
            type="button"
            className="mission-toolbar-menu"
            aria-haspopup="menu"
            onClick={(event) => {
              setProjectAnchor(event.currentTarget);
              setProjectOpen(true);
            }}
          >
            {selected ? (
              <MissionProjectMark
                project={selected}
                environmentId={selected.environmentId}
                size={16}
              />
            ) : (
              <MissionIcon name="folder" />
            )}
            <span>{selected?.name ?? "Every project"}</span>
          </button>
        ) : null}
      </div>
      <div ref={scroll} className="mission-overview-scroll" onKeyDown={moveFocus}>
        <div
          ref={feed}
          className="mission-artifacts-feed"
          style={{ "--columns": columns } as React.CSSProperties}
        >
          {visible.length === 0 ? (
            <div className="mission-empty">
              <h2>
                {loading
                  ? "Reading threads"
                  : query.trim().length > 0
                    ? "Nothing matches"
                    : "Nothing here"}
              </h2>
              <p>
                {loading
                  ? "Files show up as each thread is read."
                  : "Pictures and files from your threads show up here."}
              </p>
            </div>
          ) : (
            visible.map((group) => (
              <ArtifactThread
                key={group.threadKey}
                group={group}
                scoped={false}
                limit={columns}
                prompt={false}
                onReview={review}
              />
            ))
          )}
          <footer>
            {progress !== undefined && progress.notLoaded > 0 ? (
              <button type="button" className="mission-artifact-more" onClick={progress.retry}>
                {progress.notLoaded === 1
                  ? "1 thread did not load. Try again"
                  : `${progress.notLoaded} threads did not load. Try again`}
              </button>
            ) : null}
            {hidden > 0 || (unread && !loading) ? (
              <button type="button" className="mission-artifact-more" onClick={older}>
                Show older threads
              </button>
            ) : loading && visible.length > 0 ? (
              <p>Reading older threads</p>
            ) : null}
            {loading ? null : <GoneNote count={goneCount} />}
          </footer>
        </div>
      </div>
      <MissionMenu
        open={projectOpen}
        anchor={projectAnchor}
        end
        items={[
          {
            key: "every",
            label: "Every project",
            icon: "folder",
            checked: selected === undefined,
            onSelect: () => show({ project: null }),
          },
          ...[...projects].map(([key, entry]) => ({
            key,
            label: entry.name,
            logo: (
              <MissionProjectMark project={entry} environmentId={entry.environmentId} size={16} />
            ),
            checked: key === project,
            onSelect: () => show({ project: key }),
          })),
        ]}
        onClose={() => setProjectOpen(false)}
      />
    </section>
  );
}
