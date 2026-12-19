/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";

import {
  ArtifactIndexStatus,
  ArtifactKinds,
  ArtifactThread,
  GoneNote,
  GROUP_PAGE,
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

/** Outlives the page, so coming back from a file lands where you left. */
const usePageState = create<{
  query: string;
  kind: ArtifactKindFilter;
  project: string | null;
  shown: number;
  scrollTop: number;
}>(() => ({ query: "", kind: null, project: null, shown: GROUP_PAGE, scrollTop: 0 }));

export function ArtifactsPage() {
  const { query, kind, project, shown } = usePageState();
  const threads = useMissionThreads();
  const actions = useMissionActions();
  const activeThreadKey = useMissionStore((state) => state.activeThreadKey);
  const olderThreads = useOlderSettled();
  const [projectAnchor, setProjectAnchor] = useState<HTMLElement | null>(null);
  const [projectOpen, setProjectOpen] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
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
    query,
    kind,
    loading,
  );
  const visible = groups.slice(0, shown);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- puts the native scroll position back once the threads above it are drawn again
  useLayoutEffect(() => {
    const node = scroll.current;
    if (node === null || restored.current || visible.length === 0) return;
    const { scrollTop } = usePageState.getState();
    node.scrollTop = scrollTop;
    restored.current = node.scrollTop >= scrollTop - 1 || !loading;
  }, [visible.length, loading]);

  const canReadSettled =
    progress !== undefined &&
    !loading &&
    progress.notLoaded === 0 &&
    progress.older === 0 &&
    olderThreads.unloaded > 0;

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
        <ArtifactKinds
          kinds={kinds}
          value={activeKind}
          onChange={(next) => usePageState.setState({ kind: next, shown: GROUP_PAGE })}
        />
        <span className="mission-toolbar-spacer" />
        <ArtifactIndexStatus indexed={indexed} />
        {canReadSettled ? (
          <button
            type="button"
            className="mission-toolbar-menu"
            disabled={olderThreads.loading}
            onClick={olderThreads.more}
          >
            {olderThreads.loading ? "Reading older threads" : "Read older"}
          </button>
        ) : null}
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
      <div
        ref={scroll}
        className="mission-overview-scroll"
        onKeyDown={moveFocus}
        onScroll={(event) => usePageState.setState({ scrollTop: event.currentTarget.scrollTop })}
      >
        {visible.length === 0 ? (
          <div className="mission-empty">
            <h2>
              {query.trim().length > 0
                ? "Nothing matches"
                : loading
                  ? "Reading threads"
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
              projectMark
              onReview={review}
            />
          ))
        )}
        {groups.length > shown ? (
          <button
            type="button"
            className="mission-artifact-more"
            onClick={() => missionSwap(() => usePageState.setState({ shown: shown + GROUP_PAGE }))}
          >
            {groups.length - shown} more threads
          </button>
        ) : null}
        <GoneNote count={goneCount} />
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
            onSelect: () =>
              missionSwap(() => usePageState.setState({ project: null, shown: GROUP_PAGE })),
          },
          ...[...projects].map(([key, entry]) => ({
            key,
            label: entry.name,
            logo: (
              <MissionProjectMark project={entry} environmentId={entry.environmentId} size={16} />
            ),
            checked: key === project,
            onSelect: () =>
              missionSwap(() => usePageState.setState({ project: key, shown: GROUP_PAGE })),
          })),
        ]}
        onClose={() => setProjectOpen(false)}
      />
    </section>
  );
}
