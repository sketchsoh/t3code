import { create } from "zustand";

import { MISSION_STATE_META, type MissionFamily, type MissionThread } from "../mission/model";
import { type GodId, godOfThread } from "./cabins";

export const BOARD_COLUMNS = ["waiting", "working", "needs", "ready", "done"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

export interface BoardCard {
  /** The thread the card opens, answers and replies to. */
  readonly key: string;
  readonly memberKeys: readonly string[];
  readonly raceId: string | null;
  readonly title: string;
  readonly since: number;
}

export type Board = Readonly<Record<BoardColumn, readonly BoardCard[]>>;

const COLUMN_BY_BUCKET = {
  you: "needs",
  res: "ready",
  run: "working",
  wait: "waiting",
  snooze: "waiting",
  set: "done",
} as const satisfies Record<MissionFamily["bucket"], BoardColumn>;

function startOfDay(now: number): number {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

/** One god's cabin as columns. A race or a thread with subagents is one card. */
export function buildBoard(
  god: GodId,
  families: readonly MissionFamily[],
  threads: ReadonlyMap<string, MissionThread>,
  now: number,
): Board {
  const board: Record<BoardColumn, BoardCard[]> = {
    waiting: [],
    working: [],
    needs: [],
    ready: [],
    done: [],
  };
  const today = startOfDay(now);
  for (const family of families) {
    const lead = threads.get(family.lead);
    const front = threads.get(family.front) ?? lead;
    if (!lead || !front || godOfThread(lead.groupId) !== god) continue;
    // An empty thread nobody sent anything to is not a job.
    if (front.state === "stale" && front.startedAt === null) continue;
    const column = COLUMN_BY_BUCKET[family.bucket];
    // When the thread entered this state: asked, started, finished or was marked done.
    if (column === "done" && front.since < today) continue;
    board[column].push({
      key: family.front,
      memberKeys: family.members,
      raceId: front.raceId,
      title: family.title,
      since: front.since,
    });
  }
  for (const column of BOARD_COLUMNS) {
    // The longest-running question comes first; everything else shows the newest first.
    board[column].sort((a, b) =>
      column === "needs" || column === "waiting" ? a.since - b.since : b.since - a.since,
    );
  }
  return board;
}

/**
 * Splits a god's markdown reply into a clean collapsed preview (never slicing a line or block in
 * half) and whether there is more to expand. Keeps complete markdown links and emphasis intact.
 */
export function godMessagePreview(text: string): {
  readonly preview: string;
  readonly hasMore: boolean;
} {
  const trimmed = text.trim();
  const blocks = trimmed.split(/\n{2,}/);
  const firstBlock = blocks[0] ?? trimmed;
  const hasMultipleBlocks = blocks.length > 1;
  const hasCodeFence = trimmed.includes("```");

  if (
    !hasMultipleBlocks &&
    !hasCodeFence &&
    trimmed.length <= 240 &&
    trimmed.split("\n").length <= 2
  ) {
    return { preview: trimmed, hasMore: false };
  }

  // If the first block is a list, keep up to its first two complete items.
  const firstLines = firstBlock.split("\n");
  if (firstLines.every((line) => /^\s*(?:[-*+]|\d+\.)\s+/.test(line))) {
    const shown = firstLines.slice(0, 2).join("\n");
    return { preview: shown, hasMore: hasMultipleBlocks || firstLines.length > 2 };
  }

  // If the first block is a fenced code block, close it cleanly after at most 3 content lines.
  if (firstBlock.startsWith("```")) {
    const closingIdx = firstLines.findIndex((line, i) => i > 0 && line.trim() === "```");
    if (closingIdx !== -1 && closingIdx <= 4) {
      return { preview: firstBlock, hasMore: hasMultipleBlocks };
    }
    const snippet = [...firstLines.slice(0, 4), "```"].join("\n");
    return { preview: snippet, hasMore: true };
  }

  // If the first block itself is very long, keep up to its first 2 complete sentences when possible.
  if (firstBlock.length > 240) {
    const sentences = firstBlock.match(/[^.!?]+[.!?]+(?:\s+|$)/g);
    if (sentences && sentences.length > 1) {
      let acc = "";
      for (const sentence of sentences) {
        if (acc.length > 0 && acc.length + sentence.length > 240) break;
        acc += sentence;
      }
      if (acc.trim().length > 0 && acc.trim().length < firstBlock.length) {
        return { preview: acc.trim(), hasMore: true };
      }
    }
  }

  return { preview: firstBlock, hasMore: hasMultipleBlocks || hasCodeFence };
}

/** Whether the god's cabin has any card to show on the board (including done today). */
export function boardHasCards(board: Board): boolean {
  return BOARD_COLUMNS.some((column) => board[column].length > 0);
}

/** What waits on Dern, in the order the open card steps through it. */
export function boardQueue(board: Board): readonly string[] {
  return [...board.needs, ...board.ready].map((card) => card.key);
}

/** The card `step` places away in the queue, or null at either end. */
export function stepQueue(queue: readonly string[], key: string, step: 1 | -1): string | null {
  const index = queue.indexOf(key);
  if (index === -1) return step === 1 ? (queue[0] ?? null) : null;
  return queue[index + step] ?? null;
}

export function boardCardLine(thread: MissionThread | null): string | null {
  if (!thread) return null;
  if (thread.state === "failed") return thread.lastError ?? MISSION_STATE_META.failed.label;
  const label = MISSION_STATE_META[thread.state].label;
  const line = thread.line?.trim() || label;
  // The Ready and Working columns already say what state the card is in.
  return (thread.state === "done" || thread.state === "running") && line === label ? null : line;
}

interface GodBoardState {
  readonly openKey: Partial<Record<GodId, string | null>>;
  /** Whether the god's page shows the conversation instead of the board. */
  readonly conversation: Partial<Record<GodId, boolean>>;
  readonly open: (god: GodId, key: string | null) => void;
  readonly setConversation: (god: GodId, shown: boolean) => void;
}

export const useGodBoardStore = create<GodBoardState>((set) => ({
  openKey: {},
  conversation: {},
  open: (god, key) => set((state) => ({ openKey: { ...state.openKey, [god]: key } })),
  setConversation: (god, shown) =>
    set((state) => ({ conversation: { ...state.conversation, [god]: shown } })),
}));
