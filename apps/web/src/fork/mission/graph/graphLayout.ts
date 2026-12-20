import type { AgentRound, MissionThread } from "../model";

const NODE = 38;
const HALF = NODE / 2;
const LABEL_HEIGHT = 50;
const ROW_HEIGHT = NODE + 6 + LABEL_HEIGHT;
const ROW_GAP = 12;
const LAYER_GAP = 40;
/** Average glyph width of the 12px label, enough to tell one line from two. */
const GLYPH = 6.6;
const MIN_PITCH = 92;
const MAX_PITCH = 176;
const PILL = 28;
const ARROW = 5;
const WAIST = 26;

export interface GraphNode {
  readonly key: string;
  readonly kind: "main" | "end" | "work" | "review";
  readonly thread: MissionThread | null;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  /** A node alone in its layer has room for its label beside it. */
  readonly labelWidth: number | "beside";
}

export interface GraphEdge {
  readonly from: string;
  readonly to: string;
  readonly path: string;
  readonly kind: "flow" | "review" | "fix" | "return" | "ended";
}

export interface GraphLayout {
  readonly nodes: readonly GraphNode[];
  readonly edges: readonly GraphEdge[];
  readonly width: number;
  readonly height: number;
}

/** Where links leave a node: the node itself, and the depth a link must clear before it may bend. */
interface Sink {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly clearY: number;
}

export function endedEarly(thread: Pick<MissionThread, "state" | "outcome">): boolean {
  return (
    thread.state === "stopped" ||
    (thread.state === "settled" && (thread.outcome === "stopped" || thread.outcome === "failed"))
  );
}

const bare = (word: string | undefined) => word?.replace(/:$/, "");

/**
 * Agents of one job often share a project prefix. Dropping the words most of them start with
 * leaves room for the ones that tell them apart; the full title stays in the tooltip.
 */
export function shortTitles(titles: readonly string[]): readonly string[] {
  const words = titles.map((title) => title.split(" "));
  const prefix: string[] = [];
  let sharing = words;
  while (titles.length > 2) {
    const depth = prefix.length;
    const counts = new Map<string, number>();
    for (const list of sharing) {
      const word = list.length > depth + 1 ? bare(list[depth]) : undefined;
      if (word !== undefined) counts.set(word, (counts.get(word) ?? 0) + 1);
    }
    const common = [...counts].find(([, count]) => count * 2 > titles.length)?.[0];
    if (common === undefined) break;
    prefix.push(common);
    sharing = sharing.filter((list) => bare(list[depth]) === common);
  }
  if (prefix.length === 0) return titles;
  return words.map((list, index) => {
    if (list.length <= prefix.length || prefix.some((word, at) => bare(list[at]) !== word)) {
      return titles[index] ?? "";
    }
    const rest = list.slice(prefix.length).join(" ");
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  });
}

function rowsFor(count: number, width: number): { rows: 1 | 2; cols: number; span: number } {
  if (count * MIN_PITCH <= width) return { rows: 1, cols: count, span: count };
  const cols = Math.ceil(count / 2);
  return { rows: 2, cols, span: count % 2 === 0 ? cols + 0.5 : cols };
}

/** Agents that ended early stay in the picture as dead ends beside the work that replaced them. */
function mergeRounds(rounds: readonly AgentRound<MissionThread>[]): readonly {
  work: readonly MissionThread[];
  reviewers: readonly MissionThread[];
  fix: boolean;
}[] {
  const merged: {
    work: readonly MissionThread[];
    reviewers: readonly MissionThread[];
    fix: boolean;
  }[] = [];
  let dropped: readonly MissionThread[] = [];
  for (const round of rounds) {
    if (round.reviewers.length > 0) {
      merged.push({
        work: [...dropped, ...round.steps.flat()],
        reviewers: round.reviewers,
        fix: round.followsReview,
      });
      dropped = [];
      continue;
    }
    for (const [index, step] of round.steps.entries()) {
      if (step.every(endedEarly)) dropped = [...dropped, ...step];
      else {
        merged.push({
          work: [...dropped, ...step],
          reviewers: [],
          fix: round.followsReview && index === 0,
        });
        dropped = [];
      }
    }
  }
  if (dropped.length > 0) merged.push({ work: dropped, reviewers: [], fix: false });
  return merged;
}

/** Lays the agents out top to bottom: work fans out, gathers into its reviewer, and returns. */
export function layoutGraph(
  rounds: readonly AgentRound<MissionThread>[],
  available: number,
): GraphLayout {
  const groups = mergeRounds(rounds);
  const agents = groups.flatMap((group) => [...group.work, ...group.reviewers]);
  const titles = shortTitles(agents.map((agent) => agent.title));
  const labels = new Map(agents.map((agent, index) => [agent.key, titles[index] ?? agent.title]));
  const labelOf = (agent: MissionThread) => labels.get(agent.key) ?? agent.title;
  const width = Math.max(
    available,
    ...groups
      .flatMap((group) => [group.work.length, group.reviewers.length])
      .map((count) => rowsFor(count, available).span * MIN_PITCH),
  );
  const center = width / 2;
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  let top = 0;

  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const bend = (y2 - y1) * 0.55;
    return `C${x1} ${y1 + bend} ${x2} ${y2 - bend} ${x2} ${y2}`;
  };

  const connect = (
    sinks: readonly Sink[],
    to: { key: string; x: number; y: number; enterY: number },
    kind: GraphEdge["kind"],
  ) => {
    for (const sink of sinks) {
      edges.push({
        from: sink.key,
        to: to.key,
        kind,
        // A trailing zero-length segment would turn the arrowhead sideways, so it is left out.
        path: [
          `M${sink.x} ${sink.y}V${sink.clearY}`,
          curve(sink.x, sink.clearY, to.x, to.enterY),
          to.y === to.enterY ? "" : `V${to.y}`,
        ].join(""),
      });
    }
  };

  const main = (key: string, kind: "main" | "end", sinks: readonly Sink[]): readonly Sink[] => {
    const y = top + PILL / 2;
    nodes.push({ key, kind, thread: null, label: "", x: center, y, labelWidth: "beside" });
    connect(sinks, { key, x: center, y: top - ARROW, enterY: top - ARROW }, "return");
    top += PILL + LAYER_GAP;
    const bottom = y + PILL / 2;
    return [{ key, x: center, y: bottom, clearY: bottom }];
  };

  const layer = (
    threads: readonly MissionThread[],
    kind: "work" | "review",
    sinks: readonly Sink[],
    edgeKind: GraphEdge["kind"],
  ): readonly Sink[] => {
    const arrow = kind === "review" || edgeKind === "fix" ? ARROW : 0;
    if (threads.length === 1) {
      const [thread] = threads;
      if (thread === undefined) return sinks;
      const y = top + HALF;
      nodes.push({
        key: thread.key,
        kind,
        thread,
        label: labelOf(thread),
        x: center,
        y,
        labelWidth: "beside",
      });
      connect(
        sinks,
        { key: thread.key, x: center, y: top - arrow, enterY: top - arrow },
        endedEarly(thread) ? "ended" : edgeKind,
      );
      top += NODE + LAYER_GAP;
      return [{ key: thread.key, x: center, y: y + HALF, clearY: y + HALF }];
    }
    // Many to many would draw a mesh, so those links pass through one shared point.
    const waist = sinks.length > 1 ? top - LAYER_GAP / 2 + WAIST / 2 : null;
    const waistKey = waist === null ? null : `waist:${edgeKind}:${top}`;
    if (waist !== null && waistKey !== null) {
      const inboundKind: GraphEdge["kind"] = threads.every(endedEarly) ? "ended" : edgeKind;
      for (const sink of sinks) {
        edges.push({
          from: sink.key,
          to: waistKey,
          kind: inboundKind,
          path: `M${sink.x} ${sink.y}V${sink.clearY}${curve(sink.x, sink.clearY, center, waist)}`,
        });
      }
      top += WAIST;
    }
    const { rows, cols, span } = rowsFor(threads.length, available);
    const pitch = Math.min(MAX_PITCH, width / span);
    const stagger = rows === 2 && threads.length % 2 === 0 ? pitch / 4 : 0;
    const bottom = top + rows * ROW_HEIGHT + (rows - 1) * ROW_GAP;
    const next: Sink[] = [];
    threads.forEach((thread, index) => {
      const row = index < cols ? 0 : 1;
      const inRow = row === 0 ? cols : threads.length - cols;
      const column = row === 0 ? index : index - cols;
      const x = center + (column - (inRow - 1) / 2) * pitch + (row === 0 ? -stagger : stagger);
      const rowTop = top + row * (ROW_HEIGHT + ROW_GAP);
      nodes.push({
        key: thread.key,
        kind,
        thread,
        label: labelOf(thread),
        x,
        y: rowTop + HALF,
        labelWidth: pitch - 14,
      });
      const outKind = endedEarly(thread) ? "ended" : edgeKind;
      const enterY = top - arrow;
      const y = rowTop - arrow;
      if (waist !== null && waistKey !== null) {
        edges.push({
          from: waistKey,
          to: thread.key,
          kind: outKind,
          path: [
            `M${center} ${waist}`,
            curve(center, waist, x, enterY),
            y === enterY ? "" : `V${y}`,
          ].join(""),
        });
      } else {
        connect(sinks, { key: thread.key, x, y, enterY }, outKind);
      }
      if (!endedEarly(thread)) {
        const oneLine = labelOf(thread).length * GLYPH < pitch - 14;
        next.push({
          key: thread.key,
          x,
          y: rowTop + ROW_HEIGHT - (oneLine ? 14 : -2),
          clearY: bottom,
        });
      }
    });
    top = bottom + LAYER_GAP;
    return next;
  };

  let sinks = main("main:0", "main", []);
  for (const [index, group] of groups.entries()) {
    if (index > 0 && !group.fix) sinks = main(`main:${index}`, "main", sinks);
    sinks = layer(group.work, "work", sinks, group.fix ? "fix" : "flow");
    if (group.reviewers.length > 0) sinks = layer(group.reviewers, "review", sinks, "review");
  }
  main("end", "end", sinks);
  return { nodes, edges, width, height: top - LAYER_GAP };
}
