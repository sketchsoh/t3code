/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { useDeferredValue, useState } from "react";

import { RailResizer } from "./RailResizer";
import {
  ArtifactKinds,
  ArtifactThread,
  GoneNote,
  moveFocus,
  useArtifactList,
  type ArtifactKindFilter,
} from "./ArtifactsList";
import { artifactIndexProgress, artifactRetries, useArtifactStatus } from "./indexProgress";
import { useDisplayedRail, useMissionPanelAdapter } from "../railAdapter";
import {
  useMissionArtifactIndex,
  useMissionArtifacts,
  useMissionMode,
  useMissionThread,
  type MissionArtifactScope,
} from "../source";
import { MissionIcon, Segmented } from "../ui";
import { missionSwap } from "../zoom";

const THREADS = 10;
const TILES = 4;
const LIST = ".mission-artifact-grid";

export function ArtifactsRail({ threadKey = null }: { readonly threadKey?: string | null }) {
  useMissionPanelAdapter(threadKey);
  const { present, leaving } = useDisplayedRail("artifacts");
  const live = useMissionMode() === "live";
  if (!present) return null;
  return <RailContent threadKey={threadKey} leaving={leaving} live={live} />;
}

function RailContent({
  threadKey,
  leaving,
  live,
}: {
  threadKey: string | null;
  leaving: boolean;
  live: boolean;
}) {
  const thread = useMissionThread(threadKey);
  const [scope, setScope] = useState<"thread" | "project" | "all">("thread");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [kind, setKind] = useState<ArtifactKindFilter>(null);
  const [shownGroups, setShownGroups] = useState(THREADS);
  const scopeKey =
    scope === "thread"
      ? (threadKey ?? "")
      : scope === "project"
        ? thread?.project
          ? `${thread.environmentId}:${thread.project.id}`
          : (threadKey ?? "")
        : "all";
  const scopeValue: MissionArtifactScope = { kind: scope, key: scopeKey };
  const indexed = useMissionArtifactIndex(scopeValue, scope !== "thread" && !leaving);
  const threadArtifacts = useMissionArtifacts(threadKey, scope === "thread", true);
  const { kinds, activeKind, groups, review, goneCount } = useArtifactList(
    scope === "thread" ? threadArtifacts : indexed,
    deferredQuery,
    kind,
  );
  const progress = scope === "thread" ? undefined : artifactIndexProgress.get(indexed);
  const reading = useArtifactStatus((state) =>
    scope === "thread" && threadKey !== null ? state.reading[threadKey] : undefined,
  );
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
      {live ? <RailResizer label="Resize artifacts rail" /> : null}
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
              setShownGroups(THREADS);
            }, LIST);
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
        <ArtifactKinds
          counts
          reserve={reading === "reading" || progress?.loading === true}
          kinds={kinds}
          value={activeKind}
          onChange={(next) => missionSwap(() => setKind(next), LIST)}
        />
        {reading === "failed" && threadKey !== null ? (
          <div className="mission-index-status" role="status">
            <small>Older messages did not load</small>
            <button type="button" onClick={() => artifactRetries.get(threadKey)?.()}>
              Try again
            </button>
          </div>
        ) : null}
        <div className="mission-artifact-grid" onKeyDown={moveFocus}>
          {groups.length === 0 ? (
            <p className="mission-muted">
              {query.trim().length > 0
                ? "Nothing matches."
                : progress?.loading || reading === "reading"
                  ? "Reading messages..."
                  : goneCount > 0
                    ? null
                    : scope === "thread"
                      ? "This thread has no files yet."
                      : "No files in these threads."}
            </p>
          ) : (
            groups
              .slice(0, shownGroups)
              .map((group) => (
                <ArtifactThread
                  key={`${scope}:${group.threadKey}`}
                  group={group}
                  scoped={scope === "thread"}
                  limit={TILES}
                  prompt
                  onReview={review}
                />
              ))
          )}
          {progress !== undefined && progress.notLoaded > 0 ? (
            <button type="button" className="mission-artifact-more" onClick={progress.retry}>
              {progress.notLoaded === 1
                ? "1 thread did not load. Try again"
                : `${progress.notLoaded} threads did not load. Try again`}
            </button>
          ) : null}
          {groups.length > shownGroups || (progress !== undefined && progress.older > 0) ? (
            <button
              type="button"
              className="mission-artifact-more"
              onClick={() => {
                setShownGroups(shownGroups + THREADS);
                if (groups.length <= shownGroups + THREADS) progress?.readOlder();
              }}
            >
              Show older threads
            </button>
          ) : null}
          <GoneNote count={goneCount} />
        </div>
      </div>
    </aside>
  );
}
