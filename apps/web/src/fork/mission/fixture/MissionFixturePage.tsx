/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- fixture shell reproduces the approved mockup with local stylesheet classes */
import { Paperclip, Mic, Folder } from "lucide-react";
import { agoLabel } from "../model";
import DOMPurify from "dompurify";
import { useEffect, useState, type ReactNode } from "react";

import {
  missionFixtureHref,
  FixtureMissionProvider,
  getMissionFixtureDiff,
  getMissionFixtureReviewQueue,
  resolveMissionFixtureThreadKey,
  setMissionFixtureActiveThread,
  useMissionFixtureState,
  type MissionFixtureSearch,
  type MissionFixtureSurface,
} from "../fixture";
import { useMissionNow, useMissionActions, useMissionThread } from "../source";
import { useMissionStore } from "../stores";
import { FixtureDetailsRail } from "../artifacts/FixtureDetailsRail";
import { ArtifactsRail } from "../artifacts/ArtifactsRail";
import { GraphPendingCard } from "../graph/GraphPendingCard";
import { AgentGraph } from "../graph/AgentGraph";
import { FamilyBreadcrumb, SiblingArrows } from "../graph/FamilyBreadcrumb";
import { MissionOverview } from "../overview/MissionOverview";
import { MissionRace } from "../race/MissionRace";
import { MissionReview } from "../review/MissionReview";
import { FixtureSidebar } from "../sidebar/FixtureSidebar";
import { TimelineDrawer } from "../timeline/TimelineDrawer";
import { useDrawer } from "../timeline/useDrawer";
import { DiffBlock, GhostButton, MissionButton, MissionIcon, ProviderMark } from "../ui";
import "../sidebar/sidebar.css";

const RAIL_WIDTH = "268px";

function projectBadge(project: { readonly id: string; readonly name: string } | null): ReactNode {
  if (project === null) return null;
  if (project.id === "t3code")
    return <img width={16} height={16} src="/favicon-16x16.png" alt="" />;
  return (
    <span
      className={`mission-pj ${project.id === "server" ? "mission-pj-server" : ""}`}
      style={{ width: 16, height: 16, fontSize: 10.4 }}
    >
      <span>{project.name.slice(0, 1)}</span>
    </span>
  );
}

function useFixtureThreadKey(search: MissionFixtureSearch): string | null {
  const fixture = useMissionFixtureState();
  const storeKey = useMissionStore((state) => state.activeThreadKey);
  const resolved =
    search.thread === undefined ? null : resolveMissionFixtureThreadKey(search.thread);
  return resolved ?? storeKey ?? fixture.activeThreadKey;
}

function FixtureComposer({ threadKey }: { readonly threadKey: string | null }) {
  const actions = useMissionActions();
  const thread = useMissionThread(threadKey);
  const [text, setText] = useState("");
  return (
    <div className="mission-composer">
      <div className="mission-composer-box">
        <span className="mission-ctl" aria-hidden="true">
          <Paperclip size={18} />
        </span>
        <input
          className="mission-field"
          aria-label="Follow up"
          placeholder="Ask a follow-up"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && threadKey !== null && text.trim().length > 0) {
              event.preventDefault();
              void actions.message(threadKey, text.trim());
              setText("");
            }
          }}
        />
        <button
          type="button"
          className="mission-send"
          disabled={!text.trim()}
          aria-label="Send message"
          onClick={() => {
            if (threadKey && text.trim()) {
              void actions.message(threadKey, text.trim());
              setText("");
            }
          }}
        >
          {text.trim() ? <MissionIcon name="arrow-up" /> : <Mic size={18} />}
        </button>
      </div>
      <div className="mission-composer-meta">
        <span>
          <Folder size={15.75} />
          {thread?.branch === "main" ? "Local checkout" : "Worktree"}
        </span>
        <span>
          <ProviderMark
            driverKind={thread?.driverKind ?? ""}
            label={thread?.model ?? ""}
            size={16}
          />
          {thread?.model}
          <MissionIcon name="lock-open" />
        </span>
        <span>
          <MissionIcon name="git-branch" className="mission-icon-small" />
          {thread?.branch}
        </span>
      </div>
    </div>
  );
}

function FixtureThreadView({ threadKey }: { readonly threadKey: string | null }) {
  const thread = useMissionThread(threadKey);
  const now = useMissionNow();
  const actions = useMissionActions();
  const store = useMissionStore();
  const mode = useMissionStore((state) => state.drawer);
  if (thread === null || threadKey === null) {
    return (
      <div className="mission-fixture-view">
        <div className="mission-empty">
          <h2>Thread not found</h2>
          <p>Pick another fixture thread.</p>
        </div>
      </div>
    );
  }

  const pendingKey = ["permit", "ask", "plan"].includes(thread.state) ? thread.key : null;
  const review = () => {
    window.location.href = missionFixtureHref({ surface: "review", thread: thread.threadId });
  };
  const diff = getMissionFixtureDiff(thread.key);
  const project = thread.project;
  return (
    <div className="mission-fixture-view">
      <header className="mission-hd">
        <nav aria-label="Breadcrumb">
          {projectBadge(project)}
          <span>{project?.name ?? "T3 Code"}</span>
          <i>/</i>
          <FamilyBreadcrumb threadKey={thread.key} fixture />
          <h2>{thread.title}</h2>
          <SiblingArrows threadKey={thread.key} fixture />
        </nav>
        <div className="mission-hd-actions">
          <div className="mission-ctls">
            <button
              type="button"
              className="mission-ctl"
              aria-label="Timeline"
              aria-pressed={store.drawer === "timeline"}
              onClick={() => store.toggleDrawer("timeline")}
            >
              <MissionIcon name="history" />
            </button>
            <button
              type="button"
              className="mission-ctl"
              aria-label="Terminal"
              aria-pressed={mode === "terminal"}
              onClick={() => store.toggleDrawer("terminal")}
            >
              <MissionIcon name="panel-bottom" />
            </button>
            <button type="button" className="mission-ctl" aria-label="Right panel">
              <MissionIcon name="panel-right" />
            </button>
            <span className="mission-ctls-divider" />
            <button
              type="button"
              className="mission-ctl"
              aria-label="Artifacts"
              aria-pressed={store.rail === "artifacts"}
              onClick={() => store.toggleRail("artifacts")}
            >
              <MissionIcon name="images" />
            </button>
            <button
              type="button"
              className="mission-ctl"
              aria-label="Details"
              aria-pressed={store.rail === "details"}
              onClick={() => store.toggleRail("details")}
            >
              <MissionIcon name="square-menu" />
            </button>
          </div>
        </div>
      </header>
      <div className="mission-conv mission-conv-scroll">
        <div className="mission-lane">
          <div className="mission-user">
            <div className="mission-bubble">{thread.prompt ?? thread.title}</div>
          </div>
          <div className="mission-fold">
            <span>
              {thread.workedFor
                ? `Worked for ${thread.workedFor}`
                : `Working for ${agoLabel(thread.since, now)}`}
            </span>
            <MissionIcon name="chevron-right" className="mission-icon-small" />
          </div>
          <article className="mission-md">
            {thread.say !== null ? (
              <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(thread.say) }} />
            ) : (
              <p>{thread.line}</p>
            )}
          </article>
          {thread.threadId === "tables" ? (
            <button
              type="button"
              className="mission-result"
              onClick={review}
              aria-label="Review Tables"
            >
              {[
                ["Surface", "Before", "After"],
                ["Caption", "3.9:1", "4.7:1"],
                ["Header", "4.1:1", "5.2:1"],
                ["Gutter", "4.2:1", "4.6:1"],
              ].map((row) => (
                <span key={row[0]}>
                  {row.map((cell) => (
                    <span key={cell}>{cell}</span>
                  ))}
                </span>
              ))}
            </button>
          ) : null}
          <AgentGraph
            key={thread.key}
            threadKey={thread.key}
            initiallyOpen={thread.threadId === "draft"}
          />
          {pendingKey !== null ? <GraphPendingCard threadKey={pendingKey} /> : null}
          {diff !== null ? (
            <div className="mission-thread-diff">
              <DiffBlock
                file={diff.file}
                additions={diff.additions}
                deletions={diff.deletions}
                lines={diff.lines}
              />
            </div>
          ) : null}
          {thread.state === "dep" ? (
            <p className="mission-thread-live">
              <MissionIcon name="network" className="mission-icon-small" />
              {thread.line}
            </p>
          ) : null}
          {thread.state === "done" ? (
            <div className="mission-thread-actions">
              <MissionButton icon="check" onClick={() => void actions.settle(thread.key)}>
                Settle
              </MissionButton>
              {diff ? (
                <GhostButton
                  icon="file-diff"
                  onClick={() => document.querySelector(".mission-thread-diff")?.scrollIntoView()}
                >
                  Review diff
                </GhostButton>
              ) : null}
              {thread.threadId === "tables" ? (
                <GhostButton icon="images" onClick={review}>
                  Review artifact
                </GhostButton>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <FixtureComposer threadKey={thread.key} />
    </div>
  );
}

function FixtureTerminalDrawer({ threadKey }: { readonly threadKey: string | null }) {
  const { present, exiting } = useDrawer(threadKey, "terminal");
  const toggleDrawer = useMissionStore((state) => state.toggleDrawer);
  const thread = useMissionThread(threadKey);
  if (!present) return null;
  return (
    <aside
      className="mission-scope mission-root mission-drawer"
      aria-label="Terminal"
      data-exiting={exiting}
      inert={exiting}
    >
      <div className="mission-drawer-shell">
        <div className="mission-dh">
          <h3>Terminal</h3>
          <span>zsh in {thread?.branch}</span>
          <button
            type="button"
            className="mission-ctl"
            aria-label="Close Terminal"
            onClick={() => toggleDrawer("terminal")}
          >
            <MissionIcon name="x" />
          </button>
        </div>
        <pre className="mission-terminal-preview">
          <i className="b">~/{thread?.project?.name.toLowerCase().replace(" ", "")}</i> git:(
          <i className="g">{thread?.branch}</i>
          {")\n❯ vp test run\n"}
          <i className="g">✓</i> {`${thread?.tests || "All"} checks\n\n❯ `}
          <i className="cur"> </i>
        </pre>
      </div>
    </aside>
  );
}

function FixturePanel({ open, railOpen }: { readonly open: boolean; readonly railOpen: boolean }) {
  if (!open) return null;
  return (
    <div
      className="mission-scope mission-root mission-panel"
      style={{ ["--mission-rail-width" as string]: railOpen ? RAIL_WIDTH : "0px" }}
    >
      <div className="mission-panel-shell">
        <div className="mission-ptabs" role="tablist" aria-label="Right panel">
          <button type="button" aria-selected="true">
            Browser
          </button>
          <button type="button" aria-selected="false">
            Preview
          </button>
        </div>
        <div className="mission-browser-preview">
          <div className="mission-browser-bar">
            <MissionIcon name="search" className="mission-icon-small" />
            <span>http://localhost:5733/draft</span>
          </div>
          <div className="mission-browser-page">
            <h3>Draft layout</h3>
            <p>The draft composer lines up with the chat column.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function surfaceContent(surface: MissionFixtureSurface, threadKey: string | null): ReactNode {
  switch (surface) {
    case "overview":
      return <MissionOverview />;
    case "review":
      return <MissionReview />;
    case "race":
    case "race-setup":
      return <MissionRace />;
    case "thread":
    default:
      return <FixtureThreadView threadKey={threadKey} />;
  }
}

function MissionFixtureShell({ search }: { readonly search: MissionFixtureSearch }) {
  const threadKey = useFixtureThreadKey(search);
  const fixture = useMissionFixtureState();
  const panelOpen = search.panel === "1";
  const surface = search.surface ?? "overview";
  const railOpen = useMissionStore((state) => state.rail !== null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs fixture URL search params into mission and fixture stores for screenshot navigation
  useEffect(() => {
    const store = useMissionStore.getState();
    store.setRail(search.rail ?? null);
    store.setDrawer(search.drawer ?? null);
    if (search.thread !== undefined) {
      const key = setMissionFixtureActiveThread(search.thread);
      if (key !== null) store.setActiveThreadKey(key);
    } else if (fixture.activeThreadKey !== null) {
      store.setActiveThreadKey(fixture.activeThreadKey);
    }
    if (search.focus !== undefined) {
      store.setCursorKey(resolveMissionFixtureThreadKey(search.focus) ?? search.focus);
    }
    if (search.select !== undefined) {
      store.setSelectedKeys(
        search.select
          .split(",")
          .map((key) => resolveMissionFixtureThreadKey(key.trim()) ?? key.trim())
          .filter((key) => key.length > 0),
      );
    } else {
      store.clearSelection();
    }
    if (surface === "review") {
      const all = getMissionFixtureReviewQueue();
      const wanted =
        search.thread === undefined
          ? null
          : (resolveMissionFixtureThreadKey(search.thread) ?? search.thread);
      const own = wanted === null ? [] : all.filter((item) => item.threadKey === wanted);
      store.openReview(own.length > 0 ? own : all, 0);
    }
    if (surface === "race" || surface === "race-setup") {
      store.openRace({
        raceId: search.race ?? "r1",
        mode: surface === "race-setup" ? "setup" : "compare",
        ...(surface === "race-setup" ? { prompt: "" } : {}),
      });
    }
  }, [
    fixture.activeThreadKey,
    search.drawer,
    search.focus,
    search.race,
    search.rail,
    search.select,
    search.thread,
    surface,
  ]);

  void fixture;
  const reservedRight = (railOpen ? 268 : 0) + (panelOpen ? 460 : 0);
  return (
    <div className="mission-scope mission-root mission-fixture-app">
      <FixtureSidebar surface={surface} threadKey={threadKey} />
      <main
        className="mission-fixture-main"
        style={{
          paddingRight: reservedRight,
          ["--mission-rail-width" as string]: `${reservedRight}px`,
        }}
      >
        <div className="mission-fixture-view">{surfaceContent(surface, threadKey)}</div>
        <ArtifactsRail threadKey={threadKey} />
        <FixtureDetailsRail threadKey={threadKey} />
        <FixturePanel open={panelOpen} railOpen={railOpen} />
        <TimelineDrawer threadKey={threadKey} />
        <FixtureTerminalDrawer threadKey={threadKey} />
        <span style={{ display: "none" }}>{String(fixture.activeThreadKey ?? "")}</span>
      </main>
    </div>
  );
}

export function MissionFixturePage({ search }: { readonly search: MissionFixtureSearch }) {
  return (
    <FixtureMissionProvider>
      <MissionFixtureShell search={search} />
    </FixtureMissionProvider>
  );
}
