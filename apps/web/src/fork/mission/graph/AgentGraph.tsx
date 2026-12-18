/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { exitMs, prefersReducedMotion } from "../motion";
import { GraphPendingCard } from "./GraphPendingCard";
import { MISSION_STATE_META } from "../model";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { MissionFamily, MissionThread } from "../model";
import {
  isOneTimeApproval,
  useMissionPending,
  useMissionActions,
  useMissionFamilies,
  useMissionThreads,
} from "../source";
import { MissionButton, MissionIcon, ProviderMark } from "../ui";
import "./graph.css";

interface GraphNodePosition {
  readonly key: string;
  readonly x: number;
  readonly y: number;
}

const WAITING = new Set(["permit", "ask", "failed"]);

function graphLayout(
  family: MissionFamily,
  threads: ReadonlyMap<string, MissionThread>,
  hidden: ReadonlySet<string>,
): {
  readonly nodes: readonly GraphNodePosition[];
  readonly edges: readonly { readonly from: string; readonly to: string }[];
  readonly width: number;
  readonly height: number;
} {
  const leadKey = family.lead;
  const kidKeys = family.members.filter((key) => key !== leadKey);
  const edges: { from: string; to: string }[] = [];
  const prerequisites = new Set<string>();
  for (const kidKey of kidKeys) {
    const kid = threads.get(kidKey);
    if (kid === undefined) continue;
    for (const dep of new Set(kid.afterKeys.map((key) => (hidden.has(key) ? "+" : key)))) {
      if (dep === kidKey || !kidKeys.includes(dep)) continue;
      edges.push({ from: dep, to: kidKey });
      prerequisites.add(dep);
    }
  }
  for (const kidKey of kidKeys) {
    if (!prerequisites.has(kidKey)) edges.push({ from: kidKey, to: leadKey });
  }
  if (edges.length === 0) {
    for (const kidKey of kidKeys) edges.push({ from: kidKey, to: leadKey });
  }
  const allKeys = [...kidKeys, leadKey];
  const depth = new Map<string, number>();
  for (const key of allKeys) depth.set(key, 0);
  for (let iteration = 0; iteration < allKeys.length; iteration += 1) {
    let changed = false;
    for (const edge of edges) {
      const next = (depth.get(edge.from) ?? 0) + 1;
      if (next > (depth.get(edge.to) ?? 0) && next < allKeys.length) {
        depth.set(edge.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const maxDepth = Math.max(...allKeys.map((key) => depth.get(key) ?? 0));
  const columns = new Map<number, string[]>();
  for (const key of allKeys) {
    const level = depth.get(key) ?? 0;
    const list = columns.get(level);
    if (list) list.push(key);
    else columns.set(level, [key]);
  }
  const xFor = (level: number): number => {
    if (maxDepth === 1) return level === 0 ? 108 : 616;
    return 108 + 254 * level;
  };
  const maxRows = Math.max(...[...columns.values()].map((list) => list.length));
  const height = Math.max(160, maxRows * 70 + 20);
  const nodes: GraphNodePosition[] = [];
  for (const [level, keys] of columns) {
    keys.forEach((key, index) => {
      nodes.push({
        key,
        x: xFor(level),
        y: height / 2 + (index - (keys.length - 1) / 2) * 70,
      });
    });
  }
  return { nodes, edges, height, width: 216 + 254 * Math.max(2, maxDepth) };
}

function nodeClass(thread: MissionThread | undefined): string {
  if (thread === undefined) return "ln";
  if (WAITING.has(thread.state)) return "wa";
  if (thread.state === "running") return "on";
  return "";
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
  initiallyOpen = false,
}: {
  readonly initiallyOpen?: boolean;
  readonly threadKey?: string | null;
}) {
  const family = useDelegation(threadKey);
  const threads = useMissionThreads();
  const actions = useMissionActions();
  const [open, setOpen] = useState(initiallyOpen);
  const [mounted, setMounted] = useState(initiallyOpen);
  const [expanded, setExpanded] = useState(false);
  const blocker = family ? findBlocker(family, threads) : undefined;
  const activeBlockerKey = blocker && blocker.state !== "failed" ? blocker.key : null;
  const blockerPending = useMissionPending(activeBlockerKey, open);
  const [lastBlockerKey, setLastBlockerKey] = useState<string | null>(activeBlockerKey);
  const collapseRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const prevHeightRef = useRef<number | null>(null);
  const prevExpandedRef = useRef(expanded);
  if (open && !mounted) setMounted(true);
  else if (!open && mounted && prefersReducedMotion()) setMounted(false);
  if (activeBlockerKey !== null && activeBlockerKey !== lastBlockerKey) {
    setLastBlockerKey(activeBlockerKey);
  } else if (activeBlockerKey === null && lastBlockerKey !== null && prefersReducedMotion()) {
    setLastBlockerKey(null);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps GraphPendingCard mounted briefly after blocker clears so its exit transition plays
  useEffect(() => {
    if (activeBlockerKey !== null || lastBlockerKey === null) return;
    const timer = window.setTimeout(() => setLastBlockerKey(null), exitMs(180));
    return () => window.clearTimeout(timer);
  }, [activeBlockerKey, lastBlockerKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- unmounts the graph once the collapse height transition ends
  useEffect(() => {
    if (open || !mounted) return;
    const node = collapseRef.current;
    const done = () => setMounted(false);
    const timer = window.setTimeout(done, exitMs(165));
    const onEnd = (event: TransitionEvent) => {
      if (event.target === node && event.propertyName === "grid-template-rows") done();
    };
    node?.addEventListener("transitionend", onEnd);
    return () => {
      window.clearTimeout(timer);
      node?.removeEventListener("transitionend", onEnd);
    };
  }, [open, mounted]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- glides the graph container height when folding or unfolding finished agents
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (wrap === null || !open || !mounted) return;
    if (prevExpandedRef.current === expanded) {
      prevHeightRef.current = wrap.offsetHeight;
      return;
    }
    prevExpandedRef.current = expanded;
    if (prefersReducedMotion()) {
      wrap.style.height = "";
      prevHeightRef.current = wrap.offsetHeight;
      return;
    }
    const from = prevHeightRef.current;
    wrap.style.height = "";
    const to = wrap.offsetHeight;
    prevHeightRef.current = to;
    if (from === null || from === to) return;
    wrap.style.height = `${from}px`;
    void wrap.offsetHeight;
    wrap.style.height = `${to}px`;
    const clear = () => {
      wrap.style.height = "";
    };
    const timer = window.setTimeout(clear, exitMs(200));
    const onEnd = (event: TransitionEvent) => {
      if (event.target === wrap && event.propertyName === "height") clear();
    };
    wrap.addEventListener("transitionend", onEnd);
    return () => {
      window.clearTimeout(timer);
      wrap.removeEventListener("transitionend", onEnd);
    };
  }, [expanded, open, mounted]);
  if (threadKey === null || threadKey === undefined) return null;
  if (family === undefined || family.members.length < 2) return null;
  const lead = threads.get(family.lead);
  if (lead === undefined) return null;
  const kids = family.members
    .filter((key) => key !== family.lead)
    .map((key) => threads.get(key))
    .filter((thread): thread is MissionThread => thread !== undefined);
  const blockedKid = blocker ? kids.find((k) => k.afterKeys.includes(blocker.key)) : undefined;
  const blocked = blockedKid ?? (lead.state === "dep" ? lead : undefined);
  const finished = kids.filter((kid) => kid.state === "done" || kid.state === "settled").length;
  const title =
    blocker !== undefined && blocked !== undefined
      ? `${blocked.title} is blocked by ${blocker.title}`
      : blocker
        ? `${blocker.title}: ${MISSION_STATE_META[blocker.state].label}`
        : kids.length > 0 && finished === kids.length
          ? `All ${kids.length} ${kids.length === 1 ? "agent" : "agents"} finished`
          : `${finished} of ${kids.length} agents done`;
  const caption =
    blocker !== undefined
      ? blocker.state === "permit"
        ? blockerPending?.kind === "permit" && !isOneTimeApproval(blockerPending)
          ? "Open the thread to read the request"
          : "Give permission here, or refuse and let it work another way"
        : blocker.state === "ask"
          ? "Answer the question to continue"
          : "Open it to choose another harness"
      : finished === kids.length
        ? "The reports are in"
        : "This thread finishes when the last one reports";
  const folded = !expanded && kids.length > 4 && finished > 1;
  const hidden = new Set(
    kids.filter((k) => folded && (k.state === "done" || k.state === "settled")).map((k) => k.key),
  );
  const members = folded
    ? ["+", ...family.members.filter((key) => !hidden.has(key))]
    : family.members;
  const layout = open || mounted ? graphLayout({ ...family, members }, threads, hidden) : null;
  const positionByKey = new Map(layout?.nodes.map((node) => [node.key, node] as const));
  const foldOpen = open && expanded;
  return (
    <section className="mission-scope mission-graph" aria-label="Agent graph">
      <div className="mission-gt">
        <span>
          <b>{title}</b>
          <i>{caption}</i>
        </span>
        <MissionButton
          icon="network"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          Agent graph
        </MissionButton>
      </div>
      {layout ? (
        <div
          ref={collapseRef}
          className="mission-graph-collapse"
          data-open={open ? "" : undefined}
          aria-hidden={!open || undefined}
          inert={!open || undefined}
        >
          <div className="mission-graph-collapse-inner">
            <div
              className="mission-graph-fold-row"
              data-open={foldOpen ? "" : undefined}
              aria-hidden={!foldOpen || undefined}
              inert={!foldOpen || undefined}
            >
              <div className="mission-graph-fold-inner">
                <MissionButton onClick={() => setExpanded(false)}>
                  Fold finished agents
                </MissionButton>
              </div>
            </div>
            <div ref={wrapRef} className="mission-graph-wrap">
              <svg
                style={{ minWidth: layout.width > 724 ? layout.width : undefined }}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                role="group"
                aria-label="Agent graph"
              >
                {layout.edges.map((edge) => {
                  const from = positionByKey.get(edge.from);
                  const to = positionByKey.get(edge.to);
                  if (from === undefined || to === undefined) return null;
                  const fromThread = threads.get(edge.from);

                  const x1 = from.x + 100;
                  const y1 = from.y;
                  const x2 = to.x - 100;
                  const y2 = to.y;
                  const mid = y2;
                  const className = WAITING.has(fromThread?.state ?? "")
                    ? "bl"
                    : edge.from === "+" ||
                        fromThread?.state === "done" ||
                        fromThread?.state === "settled"
                      ? "dn"
                      : fromThread?.state === "running"
                        ? "lv"
                        : "ln";
                  return (
                    <path
                      key={`${edge.from}->${edge.to}`}
                      d={`M${x1} ${y1}C${x1 + 32} ${y1} ${x2 - 32} ${mid} ${x2} ${y2}`}
                      className={className}
                    />
                  );
                })}
                {layout.nodes.map((node) => {
                  const thread = threads.get(node.key);
                  if (node.key === "+")
                    return (
                      <g
                        key="+"
                        className="mission-graph-node"
                        style={{
                          transform: `translate(${node.x - 100}px, ${node.y - 29}px)`,
                        }}
                        tabIndex={0}
                        role="button"
                        aria-label="Show finished agents"
                        onClick={() => setExpanded(true)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setExpanded(true);
                          }
                        }}
                      >
                        <rect width="200" height="58" rx="11" />
                        <foreignObject width="200" height="58">
                          <div className="mission-nd">
                            <MissionIcon name="circle-check" />
                            <span>
                              <b>{finished} agents</b>
                              <i className="good">Done</i>
                            </span>
                          </div>
                        </foreignObject>
                      </g>
                    );
                  if (thread === undefined) return null;
                  return (
                    <g
                      key={node.key}
                      style={{
                        transform: `translate(${node.x - 100}px, ${node.y - 29}px)`,
                      }}
                      className={`mission-graph-node ${nodeClass(thread)}`.trim()}
                      data-open={node.key}
                      tabIndex={0}
                      role="button"
                      aria-label={`Open ${thread.title}`}
                      onClick={() => void actions.open(thread.key)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          void actions.open(thread.key);
                        }
                      }}
                    >
                      <rect width="200" height="58" rx="11" />
                      <foreignObject width="200" height="58">
                        <div className="mission-nd">
                          <ProviderMark
                            driverKind={thread.driverKind}
                            label={thread.model ?? thread.title}
                            size={17}
                          />
                          <span>
                            <b>{thread.title}</b>
                            <i className={MISSION_STATE_META[thread.state].tone}>
                              {thread.state === "dep"
                                ? thread.line
                                : MISSION_STATE_META[thread.state].label}
                            </i>
                          </span>
                        </div>
                      </foreignObject>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>
      ) : null}
      {lastBlockerKey !== null ? <GraphPendingCard threadKey={lastBlockerKey} /> : null}
    </section>
  );
}
