/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { exitMs, prefersReducedMotion } from "../motion";
import { GraphPendingCard } from "./GraphPendingCard";
import { agentRounds, clockLabel, MISSION_STATE_META } from "../model";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";

import type { AgentRound, MissionFamily, MissionThread } from "../model";
import { endedEarly, layoutGraph, type GraphNode } from "./graphLayout";
import { useMissionActions, useMissionFamilies, useMissionThreads } from "../source";
import { ProviderMark } from "../ui";
import { observeResize } from "~/lib/observeResize";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import "./graph.css";

/** Settling an agent files it away; the graph still says how its run ended. */
function shownState(thread: MissionThread): MissionThread["state"] {
  return thread.state === "settled" ? (thread.outcome ?? "done") : thread.state;
}

/** Opens an agent from its node, given the event so a modified click can go elsewhere. */
type OpenAgent = (thread: MissionThread, event: MouseEvent) => void;

function AgentNode({
  node,
  thread,
  onOpen,
  onHover,
}: {
  readonly node: GraphNode;
  readonly thread: MissionThread;
  readonly onOpen: OpenAgent;
  readonly onHover: (key: string | null) => void;
}) {
  const state = shownState(thread);
  const meta = MISSION_STATE_META[state];
  const started = thread.startedAt === null ? null : clockLabel(thread.startedAt);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className="mission-graph-node"
            data-kind={node.kind}
            data-state={state}
            data-beside={node.labelWidth === "beside" ? "" : undefined}
            style={{
              transform: `translate(${node.x}px, ${node.y}px)`,
              width: node.labelWidth === "beside" ? undefined : node.labelWidth,
            }}
            aria-label={`Open ${thread.title}`}
            onClick={(event) => onOpen(thread, event)}
            onAuxClick={(event) => {
              if (event.button === 1) onOpen(thread, event);
            }}
            onPointerEnter={() => onHover(node.key)}
            onPointerLeave={() => onHover(null)}
            onFocus={() => onHover(node.key)}
            onBlur={() => onHover(null)}
          >
            <span className="mission-graph-disc">
              <ProviderMark
                driverKind={thread.driverKind}
                label={thread.model ?? thread.title}
                size={17}
              />
            </span>
            <span className="mission-graph-label">
              <b>{node.label}</b>
              <i>
                {state === "done" ? null : <span className={meta.tone}>{meta.label}</span>}
                {thread.workedFor ?? (state === "done" ? "Done" : null)}
              </i>
            </span>
          </button>
        }
      />
      <TooltipPopup>
        {[thread.title, started ? `started ${started}` : null, meta.label.toLowerCase()]
          .filter((part) => part !== null)
          .join(", ")}
      </TooltipPopup>
    </Tooltip>
  );
}

function GraphCanvas({
  rounds,
  onOpen,
  allIn,
  reports,
}: {
  readonly rounds: readonly AgentRound<MissionThread>[];
  readonly onOpen: OpenAgent;
  readonly allIn: boolean;
  readonly reports: string;
}) {
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the node positions depend on the panel's measured width
  useLayoutEffect(() => {
    const element = frame.current;
    if (element === null) return;
    const measure = () => setWidth(Math.floor(element.clientWidth));
    measure();
    return observeResize(element, measure);
  }, []);
  const layout = width > 0 ? layoutGraph(rounds, width) : null;
  return (
    <div ref={frame} className="mission-graph-frame">
      {layout ? (
        <div
          className="mission-graph-canvas"
          data-hovering={hovered === null ? undefined : ""}
          style={{ width: layout.width, height: layout.height }}
        >
          <svg width={layout.width} height={layout.height} aria-hidden="true">
            <defs>
              <marker
                id="mission-graph-arrow"
                viewBox="0 0 8 8"
                refX="4"
                refY="4"
                markerWidth="8"
                markerHeight="8"
                markerUnits="userSpaceOnUse"
                orient="auto"
              >
                <path d="M0 0.5L7.5 4L0 7.5z" fill="context-stroke" />
              </marker>
            </defs>
            {layout.edges.map((edge) => (
              <path
                key={`${edge.from}>${edge.to}`}
                d={edge.path}
                data-kind={edge.kind}
                data-lit={hovered === edge.from || hovered === edge.to ? "" : undefined}
                markerEnd={
                  edge.kind === "flow" || edge.kind === "ended"
                    ? undefined
                    : "url(#mission-graph-arrow)"
                }
              />
            ))}
          </svg>
          {layout.nodes.map((node) =>
            node.thread !== null ? (
              <AgentNode
                key={node.key}
                node={node}
                thread={node.thread}
                onOpen={onOpen}
                onHover={setHovered}
              />
            ) : (
              <span
                key={node.key}
                className="mission-graph-main"
                data-kind={node.kind}
                data-waiting={node.kind === "end" && !allIn ? "" : undefined}
                style={{ transform: `translate(${node.x}px, ${node.y}px)` }}
              >
                <span>
                  Main thread
                  {node.kind === "end" ? <i>{reports}</i> : null}
                </span>
              </span>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

export function useDelegation(threadKey: string | null | undefined) {
  const families = useMissionFamilies();
  const threads = useMissionThreads();
  const family = threadKey
    ? families.find((f) => f.kind === "agents" && f.members.includes(threadKey))
    : undefined;
  if (!family || !threadKey || !threads.has(threadKey)) return undefined;
  const children = family.members.filter((key) => threads.get(key)?.parentKey === threadKey);
  return children.length
    ? { ...family, lead: threadKey, members: [threadKey, ...children] }
    : undefined;
}

export function findBlocker(family: MissionFamily, threads: ReadonlyMap<string, MissionThread>) {
  const kids = family.members.filter((key) => key !== family.lead).map((key) => threads.get(key));
  return (
    kids.find((k) => k?.state === "permit" || k?.state === "ask") ??
    kids.find((k) => k?.state === "failed")
  );
}

export function AgentGraph({
  threadKey,
  onOpenAgent,
  trailing,
}: {
  readonly threadKey: string;
  readonly onOpenAgent?: OpenAgent;
  readonly trailing?: ReactNode;
}) {
  const family = useDelegation(threadKey);
  const threads = useMissionThreads();
  const actions = useMissionActions();
  const blocker = family ? findBlocker(family, threads) : undefined;
  const questionKey = blocker?.state === "ask" ? blocker.key : null;
  const [lastQuestionKey, setLastQuestionKey] = useState<string | null>(questionKey);
  if (questionKey !== null && questionKey !== lastQuestionKey) setLastQuestionKey(questionKey);
  else if (questionKey === null && lastQuestionKey !== null && prefersReducedMotion()) {
    setLastQuestionKey(null);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps GraphPendingCard mounted briefly after the question clears so its exit transition plays
  useEffect(() => {
    if (questionKey !== null || lastQuestionKey === null) return;
    const timer = window.setTimeout(() => setLastQuestionKey(null), exitMs(180));
    return () => window.clearTimeout(timer);
  }, [questionKey, lastQuestionKey]);

  const lead = family ? threads.get(family.lead) : undefined;
  if (family === undefined || lead === undefined) return null;
  const kids = family.members
    .filter((key) => key !== family.lead)
    .map((key) => threads.get(key))
    .filter((thread): thread is MissionThread => thread !== undefined);
  const finished = kids.filter((kid) => shownState(kid) === "done").length;
  const cutShort = kids.filter(endedEarly).length;
  const allIn = finished + cutShort === kids.length;
  const title = blocker
    ? `${blocker.title}: ${MISSION_STATE_META[blocker.state].label}`
    : finished === kids.length
      ? `All ${kids.length} ${kids.length === 1 ? "agent" : "agents"} finished`
      : `${finished} of ${kids.length} agents finished`;
  const caption =
    blocker !== undefined
      ? blocker.state === "permit"
        ? "Answer the request above the message box"
        : blocker.state === "ask"
          ? "Answer the question to continue"
          : "Open it to see what went wrong"
      : allIn
        ? cutShort > 0
          ? `${cutShort} ended early`
          : "The reports are in"
        : "This thread finishes when the last one reports";
  return (
    <section className="mission-scope mission-graph" aria-label="Agent graph">
      <div className="mission-gt">
        <span>
          <b>{title}</b>
          <i>{caption}</i>
        </span>
        {trailing}
      </div>
      {lastQuestionKey !== null ? <GraphPendingCard threadKey={lastQuestionKey} /> : null}
      <GraphCanvas
        rounds={agentRounds(kids, lead.branch)}
        onOpen={onOpenAgent ?? ((thread) => void actions.open(thread.key))}
        allIn={allIn}
        reports={`${finished} of ${kids.length} ${kids.length === 1 ? "report" : "reports"} in`}
      />
    </section>
  );
}
