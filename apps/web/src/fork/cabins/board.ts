/* oxlint-disable t3code/no-untranslated-copy -- fork cabins feature copy */
import { create } from "zustand";

import { MISSION_STATE_META, type MissionFamily, type MissionThread } from "../mission/model";
import { type GodId, godOfThread } from "./cabins";

export const BOARD_COLUMNS = ["waiting", "working", "needs", "ready", "done"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];
export const MAX_RUNNING_JOBS = 4;
export const START_NOW_TIMEOUT_MS = 45_000;

export interface BoardCard {
  /** The thread the card opens, answers and replies to. */
  readonly key: string;
  readonly leadKey: string;
  readonly helperKeys: readonly string[];
  readonly helperAlert: "failed" | "needs" | null;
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

/** A queued job a god created as an idle thread, waiting for a running slot to open. */
export function isWaitingPlaceholder(thread: MissionThread): boolean {
  return (
    thread.state === "stale" && thread.startedAt === null && thread.threadId.startsWith("mcp:")
  );
}

/** Request sent to the god's chat when Dern presses Start now on a waiting card. */
export function startWaitingJobMessage(card: BoardCard, thread: MissionThread): string {
  return `Start waiting job "${card.title}" (${thread.threadId}) now, even if 4 or more jobs are already running. Do not wait for a slot: I pressed Start now, which overrides the limit for this one job only. Skip it if it has already started. Read Dern's exact words for it from this chat with t3_thread_read before launching, then archive the placeholder. Other waiting jobs still wait until fewer than 4 are running.`;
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
    // An empty thread nobody sent anything to is not a job, unless a god queued it.
    if (front.state === "stale" && front.startedAt === null && !isWaitingPlaceholder(front)) {
      continue;
    }
    const column = COLUMN_BY_BUCKET[family.bucket];
    // When the thread entered this state: asked, started, finished or was marked done.
    if (column === "done" && front.since < today) continue;
    const helperKeys = family.members.filter((key) => key !== family.lead);
    let helperAlert: BoardCard["helperAlert"] = null;
    for (const helperKey of helperKeys) {
      const helper = threads.get(helperKey);
      if (!helper) continue;
      if (helper.state === "failed") {
        helperAlert = "failed";
        break;
      }
      if (
        helper.state === "ask" ||
        helper.state === "permit" ||
        helper.state === "plan" ||
        helper.state === "race"
      ) {
        helperAlert = "needs";
      }
    }
    board[column].push({
      key: family.front,
      leadKey: family.lead,
      helperKeys,
      helperAlert,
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

export interface GodMessageImage {
  readonly alt: string;
  readonly src: string;
}

/**
 * Separates markdown images outside fenced code blocks from prose while preserving their order
 * and alt text captions, so comparison images can render side by side at the same scale.
 */
export function extractMarkdownImages(text: string): {
  readonly textWithoutImages: string;
  readonly images: readonly GodMessageImage[];
} {
  const images: GodMessageImage[] = [];
  const lines = text.split("\n");
  const kept: string[] = [];
  let inFence = false;
  const imagePattern = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
  for (const line of lines) {
    if (line.trimStart().startsWith("```")) {
      inFence = !inFence;
      kept.push(line);
      continue;
    }
    if (inFence) {
      kept.push(line);
      continue;
    }
    const stripped = line.replace(imagePattern, (_match, alt: string, src: string) => {
      images.push({ alt: alt.trim(), src: src.trim() });
      return "";
    });
    if (stripped.trim() !== "" || line.trim() === "") {
      kept.push(stripped);
    }
  }
  const textWithoutImages = kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { textWithoutImages, images };
}

/** Visible character count without markdown link URLs (e.g. long t3-thread:// links). */
function visibleTextLength(markdown: string): number {
  return markdown
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .trim().length;
}

/**
 * Splits a god's markdown reply into a clean collapsed preview (never slicing a line or block in
 * half) and whether there is more to expand. Normal replies show in full by default; only very
 * long replies or ones with code blocks start collapsed.
 */
export function godMessagePreview(text: string): {
  readonly preview: string;
  readonly hasMore: boolean;
  readonly images: readonly GodMessageImage[];
} {
  const { textWithoutImages, images } = extractMarkdownImages(text.trim());
  const source = textWithoutImages;
  const blocks = source === "" ? [] : source.split(/\n{2,}/);
  const firstBlock = blocks[0] ?? source;
  const hasCodeFence = source.includes("```");
  const lineCount = source === "" ? 0 : source.split("\n").length;

  if (!hasCodeFence && visibleTextLength(source) <= 700 && lineCount <= 12) {
    return { preview: source, hasMore: false, images };
  }

  // If the first block is a list, keep up to its first two complete items.
  const firstLines = firstBlock.split("\n");
  if (firstLines.every((line) => /^\s*(?:[-*+]|\d+\.)\s+/.test(line))) {
    const shown = firstLines.slice(0, 2).join("\n");
    return { preview: shown, hasMore: true, images };
  }

  // If the first block is a fenced code block, close it cleanly after at most 3 content lines.
  if (firstBlock.startsWith("```")) {
    const closingIdx = firstLines.findIndex((line, i) => i > 0 && line.trim() === "```");
    if (closingIdx !== -1 && closingIdx <= 4) {
      return { preview: firstBlock, hasMore: blocks.length > 1, images };
    }
    const snippet = [...firstLines.slice(0, 4), "```"].join("\n");
    return { preview: snippet, hasMore: true, images };
  }

  // Show up to the first 2 short blocks when the opening paragraph is short.
  if (blocks.length > 1 && firstBlock.length <= 240 && !blocks[1]!.startsWith("```")) {
    const two = `${firstBlock}\n\n${blocks[1]}`;
    if (two.length <= 420 && two.split("\n").length <= 8) {
      return { preview: two, hasMore: true, images };
    }
  }

  if (firstBlock.length > 320) {
    const sentences = firstBlock.match(/[^.!?]+[.!?]+(?:\s+|$)/g);
    if (sentences && sentences.length > 1) {
      let acc = "";
      for (const sentence of sentences) {
        if (acc.length > 0 && acc.length + sentence.length > 320) break;
        acc += sentence;
      }
      if (acc.trim().length > 0 && acc.trim().length < firstBlock.length) {
        return { preview: acc.trim(), hasMore: true, images };
      }
    }
  }

  return { preview: firstBlock, hasMore: blocks.length > 1 || hasCodeFence, images };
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

function shortFailureReason(error: string): string {
  return (
    error
      .replace(/\s*provider-session:[^\s]+/gi, "")
      .replace(/\s*session:[^\s]+/gi, "")
      .trim()
      .replace(/[:.,;\s]+$/, "") || MISSION_STATE_META.failed.label
  );
}

const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  antigravity: "Antigravity",
  claude: "Claude",
  claudeagent: "Claude",
  codex: "Codex",
  cursor: "Cursor",
  grok: "Grok",
  opencode: "OpenCode",
};

/** One plain sentence for a failed job. The raw error stays behind Details. */
export function plainFailure(error: string): string {
  const session = /failed to (?:open|start) (\S+) provider session/i.exec(error);
  if (session) {
    const name = PROVIDER_NAMES[session[1]!.toLowerCase()] ?? "The provider";
    return `${name} couldn't start a session.`;
  }
  if (/rate.?limit|usage limit|quota|\b429\b/i.test(error)) {
    return "The model's usage limit was reached.";
  }
  if (/unauthori[sz]ed|not logged in|authentication|\b401\b/i.test(error)) {
    return "The provider needs you to sign in again.";
  }
  return "Something went wrong and this job stopped.";
}

export function boardCardLine(thread: MissionThread | null): string | null {
  if (!thread) return null;
  if (isWaitingPlaceholder(thread)) return "Waiting for a slot";
  if (thread.state === "failed") {
    return thread.lastError
      ? shortFailureReason(thread.lastError)
      : MISSION_STATE_META.failed.label;
  }
  const label = MISSION_STATE_META[thread.state].label;
  const line = thread.line?.trim() || label;
  // The Ready and Working columns already say what state the card is in.
  return (thread.state === "done" || thread.state === "running") && line === label ? null : line;
}

const DONE_OPEN_KEY = "dern.god-board.done-open";

function readDoneOpen(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(DONE_OPEN_KEY) === "true";
  } catch {
    return false;
  }
}

export type GodReplyMode = "job" | "god";

interface GodBoardState {
  readonly openKey: Partial<Record<GodId, string | null>>;
  /** Whether the god's page shows the conversation instead of the board. */
  readonly conversation: Partial<Record<GodId, boolean>>;
  /** Who the composer sends to while a job card is open (defaults to "job"). */
  readonly replyMode: Partial<Record<GodId, GodReplyMode>>;
  /** Whether Done lane cards are expanded (persisted across reloads). */
  readonly doneOpen: boolean;
  /** Number of cards currently flying toward the hidden top-bar Done button. */
  readonly pendingDoneLanding: Partial<Record<GodId, number>>;
  /** Waiting placeholders that Dern asked the god to start, mapped to when Start now was pressed. */
  readonly startingKeys: Readonly<Record<string, number>>;
  readonly open: (god: GodId, key: string | null) => void;
  readonly setConversation: (god: GodId, shown: boolean) => void;
  readonly setReplyMode: (god: GodId, mode: GodReplyMode) => void;
  readonly setDoneOpen: (open: boolean) => void;
  readonly adjustPendingDoneLanding: (god: GodId, delta: number) => void;
  readonly markStarting: (key: string, startedAt: number) => void;
  readonly clearStarting: (key: string, expectedStartedAt?: number) => void;
}

export const useGodBoardStore = create<GodBoardState>((set) => ({
  openKey: {},
  conversation: {},
  replyMode: {},
  doneOpen: readDoneOpen(),
  pendingDoneLanding: {},
  startingKeys: {},
  open: (god, key) =>
    set((state) => ({
      openKey: { ...state.openKey, [god]: key },
      replyMode: { ...state.replyMode, [god]: "job" },
    })),
  setConversation: (god, shown) =>
    set((state) => ({ conversation: { ...state.conversation, [god]: shown } })),
  setReplyMode: (god, mode) => set((state) => ({ replyMode: { ...state.replyMode, [god]: mode } })),
  setDoneOpen: (open) => {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(DONE_OPEN_KEY, open ? "true" : "false");
      }
    } catch {
      // Ignore storage errors in restricted environments.
    }
    set({ doneOpen: open });
  },
  adjustPendingDoneLanding: (god, delta) =>
    set((state) => ({
      pendingDoneLanding: {
        ...state.pendingDoneLanding,
        [god]: Math.max(0, (state.pendingDoneLanding[god] ?? 0) + delta),
      },
    })),
  markStarting: (key, startedAt) =>
    set((state) => ({ startingKeys: { ...state.startingKeys, [key]: startedAt } })),
  clearStarting: (key, expectedStartedAt) =>
    set((state) => {
      if (expectedStartedAt !== undefined && state.startingKeys[key] !== expectedStartedAt) {
        return state;
      }
      if (!(key in state.startingKeys)) return state;
      const next = { ...state.startingKeys };
      delete next[key];
      return { startingKeys: next };
    }),
}));
