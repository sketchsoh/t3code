/* oxlint-disable t3code/no-untranslated-copy -- fork Olympus copy avoids upstream locale catalogs */
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import * as Schema from "effect/Schema";

import { randomUUID } from "../../lib/utils";
import {
  GOD_IDS,
  GODS,
  isOlympusGroup,
  OLYMPUS_BRIEF_CLOSING,
  OLYMPUS_BRIEF_OPENING,
  withBrief,
  type GodId,
} from "../cabins/cabins";

export { isOlympusGroup };

export const OLYMPUS_GROUP_PREFIX = "olympus-";
export const OLYMPUS_GROUP_NAME = "Olympus";
export const OLYMPUS_DEFAULT_SEATS: readonly GodId[] = ["aphrodite", "anubis", "hermes"];
export const OLYMPUS_MIN_SEATS = 2;
export const OLYMPUS_MAX_SEATS = 5;
export const OLYMPUS_ROUND_OPTIONS = [1, 2, 3, 4, 5] as const;
export const OLYMPUS_DEFAULT_ROUNDS = 3;

export function createOlympusGroup(id: string = randomUUID()): ThreadGroup {
  return {
    id: `${OLYMPUS_GROUP_PREFIX}${id}`.slice(0, 64),
    name: OLYMPUS_GROUP_NAME,
  };
}

export function olympusMeetingTitle(question: string): string {
  const cleaned = question.replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (!cleaned) return "Olympus meeting";
  return cleaned.length > 72 ? `${cleaned.slice(0, 69).trimEnd()}...` : cleaned;
}

const GodIdSchema = Schema.Literals(GOD_IDS);
const PositiveIntSchema = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1));

export const OlympusFileSchema = Schema.Struct({
  path: Schema.String,
  note: Schema.String,
});
export type OlympusFile = typeof OlympusFileSchema.Type;

export const OlympusSeatSchema = Schema.Struct({
  god: GodIdSchema,
  threadId: Schema.optional(Schema.String),
  start: Schema.String,
  why: Schema.String,
  risk: Schema.String,
  files: Schema.Array(OlympusFileSchema),
  asked: Schema.optional(Schema.String),
  reply: Schema.optional(Schema.String),
  end: Schema.optional(Schema.String),
  moved: Schema.optional(Schema.Boolean),
  absent: Schema.optional(Schema.Boolean),
});
export type OlympusSeat = typeof OlympusSeatSchema.Type;

export const OlympusDebateLineSchema = Schema.Struct({
  round: PositiveIntSchema,
  from: GodIdSchema,
  to: Schema.optional(Schema.String),
  text: Schema.String,
});
export type OlympusDebateLine = typeof OlympusDebateLineSchema.Type;

export const OlympusAgreeSchema = Schema.Struct({
  point: Schema.String,
  gods: Schema.Array(GodIdSchema),
});
export type OlympusAgree = typeof OlympusAgreeSchema.Type;

export const OlympusAnswerSchema = Schema.Struct({
  title: Schema.String,
  detail: Schema.String,
});
export type OlympusAnswer = typeof OlympusAnswerSchema.Type;

export const OlympusResultSchema = Schema.Struct({
  version: Schema.Literal(1),
  round: PositiveIntSchema,
  done: Schema.Boolean,
  question: Schema.String,
  seats: Schema.Array(OlympusSeatSchema),
  debate: Schema.Array(OlympusDebateLineSchema),
  agree: Schema.Array(OlympusAgreeSchema),
  answer: Schema.optional(OlympusAnswerSchema),
});
export type OlympusResult = typeof OlympusResultSchema.Type;

const decodeOlympusResult = Schema.decodeUnknownOption(OlympusResultSchema);
const isGodId = (value: string): value is GodId => GOD_IDS.some((id) => id === value);

interface ModelSelectionParts {
  readonly instanceId: string;
  readonly model: string;
  readonly options?: readonly { readonly id: string; readonly value: string }[];
}

function modelSelectionOptionsObject(selection: ModelSelection): Record<string, string> {
  const parts = selection as unknown as ModelSelectionParts;
  const record: Record<string, string> = {};
  if (Array.isArray(parts.options)) {
    for (const option of parts.options) {
      if (typeof option.id === "string" && typeof option.value === "string") {
        record[option.id] = option.value;
      }
    }
  }
  return record;
}

function seatInstructionLine(god: GodId): string {
  const selection = GODS[god].chat;
  const parts = selection as unknown as ModelSelectionParts;
  const options = modelSelectionOptionsObject(selection);
  return `- ${god} (${GODS[god].name}): providerInstanceId "${parts.instanceId}", model "${parts.model}", options ${JSON.stringify(options)}, rules ~/.config/dern-code/cabins/${god}.md`;
}

/** What each round is for, in order. The last of two or more is always the final positions. */
export function olympusRoundLabels(rounds: number): readonly string[] {
  if (rounds <= 1) return ["Opening positions"];
  if (rounds === 2) return ["Opening positions", "Challenges and final positions"];
  return [
    "Opening positions",
    ...Array.from({ length: rounds - 2 }, () => "Challenging each other"),
    "Final positions",
  ];
}

function roundInstructionLines(rounds: number): readonly string[] {
  const opening =
    "Round 1: each god gives its opening position (start), reason (why), biggest risk (risk), and files it read with short notes (files).";
  const keep = "continue the same child threads with `t3_thread_send`.";
  const settle = (source: string) =>
    `Ask each god whether it held or changed position (end, moved), and why. In asked, put the sharpest question another god raised against it ${source}, worded as a question, never your own instructions. In reply, put its answer to that question.`;
  if (rounds <= 1) {
    return [
      opening,
      "There is only one round. Do not ask the gods to challenge each other. Set moved to false, leave end, asked and reply out, and go straight to the answer.",
    ];
  }
  if (rounds === 2) {
    return [
      opening,
      `Round 2: ${keep} Show each god the others' Round 1 positions and ask it to challenge them. ${settle("in this round")}`,
    ];
  }
  const lines = [
    opening,
    `Round 2: ${keep} Show each god the others' Round 1 positions and ask it to challenge them.`,
  ];
  for (let round = 3; round < rounds; round += 1) {
    lines.push(
      `Round ${round}: ${keep} Show each god the challenges raised against it in Round ${round - 1}. Ask it to answer them and press the weakest point still standing.`,
    );
  }
  lines.push(
    `Round ${rounds}: ${keep} ${settle(rounds === 3 ? "in Round 2" : "in the earlier rounds")}`,
  );
  return lines;
}

export function olympusPrompt({
  question,
  seats,
  project,
  rounds = OLYMPUS_DEFAULT_ROUNDS,
}: {
  readonly question: string;
  readonly seats: readonly GodId[];
  readonly project: string;
  readonly rounds?: number | undefined;
}): string {
  const seatIds = seats.join(", ");
  const brief = [
    OLYMPUS_BRIEF_OPENING,
    `Project: ${project}.`,
    `Seated gods (${seats.length}): ${seatIds}.`,
    `Rounds: ${rounds}.`,
    "You are Hermes chairing a read-only council meeting. Do not edit files, commit, push, or start subagents inside the delegates.",
    "Start one `delegate_task` per seated god, all in one step, using these exact chat models:",
    ...seats.map(seatInstructionLine),
    'For every `delegate_task`: set role to "research", isolation to "shared", and instruct the god to stay read only (no edits, no commits, no subagents) and read its cabin rules file first.',
    ...roundInstructionLines(rounds),
    "If a god's model cannot start, skip it, mark it absent: true with a brief explanation in why, and continue with the remaining gods.",
    "After each round, and at the end with done: true and an answer object ({ title, detail }), output one fenced code block tagged `olympus` containing valid JSON matching:",
    '{"version":1,"round":1,"done":false,"question":"...","seats":[{"god":"aphrodite","threadId":"...","start":"...","why":"...","risk":"...","files":[{"path":"...","note":"..."}],"asked":"...","reply":"...","end":"...","moved":false,"absent":false}],"debate":[{"round":2,"from":"anubis","to":"aphrodite","text":"..."}],"agree":[{"point":"...","gods":["aphrodite","anubis"]}],"answer":{"title":"...","detail":"..."}}',
    "Dern reads this as cards, so write for a quick glance: start, end and answer.title are at most 8 words, like a headline. why, risk, asked and reply are one or two short sentences. answer.detail is at most two sentences and names anyone who still disagrees. File notes are at most 6 words. Leave the cabin rules files out of files.",
    "Always include every seated god in `seats` using its lowercase id. Do not invent threadIds, tokens, or durations.",
    OLYMPUS_BRIEF_CLOSING,
  ].join("\n");
  return withBrief(brief, question.trim());
}

export function olympusFollowUpPrompt(followUp: string, seats: readonly GodId[]): string {
  return [
    `Follow-up from Dern for the seated gods (${seats.join(", ")}):`,
    "",
    followUp.trim(),
    "",
    "Continue the same child threads with `t3_thread_send` for one more round, keeping everything read only. Then post an updated fenced `olympus` JSON block with the incremented round number, updated seats/debate/agree/answer, and done: true.",
  ].join("\n");
}

export const OLYMPUS_RETRY_RESULT_PROMPT =
  "Please post the latest meeting result as one valid fenced `olympus` JSON block matching the schema so the Olympus page can render it. Include every seated god and set done: true if the meeting is finished.";

/** Meetings started before rounds could be chosen carry no count and always ran three. */
export function parseOlympusRoundsFromPrompt(text: string): number {
  const match = text.startsWith(OLYMPUS_BRIEF_OPENING) ? text.match(/^Rounds: (\d)\.$/m) : null;
  const rounds = Number(match?.[1]);
  return OLYMPUS_ROUND_OPTIONS.find((option) => option === rounds) ?? OLYMPUS_DEFAULT_ROUNDS;
}

export function parseOlympusSeatsFromPrompt(text: string): readonly GodId[] | null {
  if (!text.startsWith(OLYMPUS_BRIEF_OPENING)) return null;
  const match = text.match(/^Seated gods \(\d+\):\s*([a-z,\s]+)\./m);
  if (!match?.[1]) return null;
  const ids = match[1]
    .split(",")
    .map((part) => part.trim())
    .filter(isGodId);
  return ids.length > 0 ? ids : null;
}

const OLYMPUS_FENCE_RE = /```olympus[ \t]*\r?\n([\s\S]*?)```/g;

export function hasOlympusFence(text: string): boolean {
  return text.includes("```olympus");
}

export type ExpectedOlympusSeats = readonly GodId[] | number;

function expectedKeyOf(expected: ExpectedOlympusSeats): string {
  return typeof expected === "number" ? `min:${expected}` : `exact:${expected.join(",")}`;
}

export function parseOlympusResultJson(
  rawJson: string,
  expected: ExpectedOlympusSeats = OLYMPUS_MIN_SEATS,
): OlympusResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    return null;
  }
  const decoded = decodeOlympusResult(parsed);
  if (decoded._tag === "None") return null;
  const value = decoded.value;

  if (value.done && (!value.answer || !value.answer.title.trim() || !value.answer.detail.trim())) {
    return null;
  }

  const seen = new Set<GodId>();
  for (const seat of value.seats) {
    if (seen.has(seat.god)) return null;
    seen.add(seat.god);
  }

  if (typeof expected === "number") {
    if (value.seats.length < expected) return null;
  } else {
    const expectedSet = new Set<GodId>(expected);
    if (seen.size !== expectedSet.size) return null;
    for (const god of expectedSet) {
      if (!seen.has(god)) return null;
    }
  }

  const debate = value.debate.filter((line) => {
    if (!seen.has(line.from)) return false;
    if (line.to !== undefined) {
      const normalizedTo = line.to.trim().toLowerCase();
      if (isGodId(normalizedTo) && !seen.has(normalizedTo)) return false;
    }
    return true;
  });

  const agree = value.agree
    .map((entry) => ({
      point: entry.point,
      gods: entry.gods.filter((god) => seen.has(god)),
    }))
    .filter((entry) => entry.gods.length > 0);

  return { ...value, debate, agree };
}

export function extractOlympusBlocksFromText(text: string): readonly string[] {
  if (!hasOlympusFence(text)) return [];
  const blocks: string[] = [];
  for (const match of text.matchAll(OLYMPUS_FENCE_RE)) {
    if (match[1] !== undefined) blocks.push(match[1]);
  }
  return blocks;
}

export function parseLatestOlympusBlockFromText(
  text: string,
  expected: ExpectedOlympusSeats = OLYMPUS_MIN_SEATS,
): { readonly valid: OlympusResult | null; readonly sawBlock: boolean } {
  const blocks = extractOlympusBlocksFromText(text);
  const sawBlock = hasOlympusFence(text);
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const valid = parseOlympusResultJson(blocks[i]!, expected);
    if (valid !== null) return { valid, sawBlock: true };
  }
  return { valid: null, sawBlock };
}

export interface OlympusAssistantMessageLike {
  readonly id: string;
  readonly role: string;
  readonly text: string;
  readonly runId?: string | null;
}

export interface ExtractedOlympusState {
  readonly result: OlympusResult | null;
  readonly resultRunId: string | null;
  readonly hasAnyBlock: boolean;
  readonly latestBlockInvalid: boolean;
  readonly latestFinishedRunHasValidBlock: boolean;
}

interface ParsedBlockCacheEntry {
  readonly raw: string;
  readonly valid: OlympusResult | null;
}

interface MessageBlockCacheEntry {
  readonly expectedKey: string;
  readonly rawText: string;
  readonly sawBlock: boolean;
  readonly latestValid: OlympusResult | null;
  readonly closedEnd: number;
  readonly blocks: ParsedBlockCacheEntry[];
}

export interface OlympusParserCache {
  meetingKey: string | null;
  readonly byMessageId: Map<string, MessageBlockCacheEntry>;
  readonly reset: (meetingKey: string | null) => void;
}

export function createOlympusParserCache(): OlympusParserCache {
  const byMessageId = new Map<string, MessageBlockCacheEntry>();
  const cache: OlympusParserCache = {
    meetingKey: null,
    byMessageId,
    reset(nextKey) {
      if (cache.meetingKey === nextKey) return;
      cache.meetingKey = nextKey;
      byMessageId.clear();
    },
  };
  return cache;
}

const OLYMPUS_SINGLE_FENCE_RE = /```olympus[ \t]*\r?\n([\s\S]*?)```/g;

function endsInvalid(
  blocks: readonly ParsedBlockCacheEntry[],
  text: string,
  closedEnd: number,
): boolean {
  return blocks.at(-1)?.valid === null || text.includes("```olympus", closedEnd);
}

function parseMessageClosedBlocks(
  messageId: string,
  text: string,
  expected: ExpectedOlympusSeats,
  expectedKey: string,
  cache?: OlympusParserCache,
): {
  readonly valid: OlympusResult | null;
  readonly sawBlock: boolean;
  readonly lastInvalid: boolean;
} {
  const existing = cache?.byMessageId.get(messageId);
  if (existing !== undefined && existing.expectedKey === expectedKey && existing.rawText === text) {
    return {
      valid: existing.latestValid,
      sawBlock: existing.sawBlock,
      lastInvalid: endsInvalid(existing.blocks, text, existing.closedEnd),
    };
  }

  const canIncremental =
    existing !== undefined &&
    existing.expectedKey === expectedKey &&
    text.length >= existing.closedEnd &&
    text.startsWith(existing.rawText.slice(0, existing.closedEnd));

  const cachedBlocks: ParsedBlockCacheEntry[] = canIncremental ? existing.blocks : [];
  let scanFrom = canIncremental ? existing.closedEnd : 0;
  let latestValid: OlympusResult | null = canIncremental ? existing.latestValid : null;
  let sawBlock = canIncremental ? existing.sawBlock : false;

  if (!sawBlock && text.includes("```olympus", scanFrom)) {
    sawBlock = true;
  }

  OLYMPUS_SINGLE_FENCE_RE.lastIndex = scanFrom;
  let match: RegExpExecArray | null;
  while ((match = OLYMPUS_SINGLE_FENCE_RE.exec(text)) !== null) {
    sawBlock = true;
    const raw = match[1] ?? "";
    const valid = parseOlympusResultJson(raw, expected);
    cachedBlocks.push({ raw, valid });
    if (valid !== null) latestValid = valid;
    scanFrom = OLYMPUS_SINGLE_FENCE_RE.lastIndex;
  }

  cache?.byMessageId.set(messageId, {
    expectedKey,
    rawText: text,
    sawBlock,
    latestValid,
    closedEnd: scanFrom,
    blocks: cachedBlocks,
  });

  return { valid: latestValid, sawBlock, lastInvalid: endsInvalid(cachedBlocks, text, scanFrom) };
}

export function extractLatestOlympusResult(
  messages: readonly OlympusAssistantMessageLike[],
  expected: ExpectedOlympusSeats = OLYMPUS_MIN_SEATS,
  cache?: OlympusParserCache,
  latestFinishedRunId?: string | null,
): ExtractedOlympusState {
  const expectedKey = expectedKeyOf(expected);
  let latestValid: OlympusResult | null = null;
  let resultRunId: string | null = null;
  let hasAnyBlock = false;
  let latestBlockInvalid = false;
  let latestFinishedRunHasValidBlock = false;

  for (const message of messages) {
    if (message.role !== "assistant") continue;

    const parsed = parseMessageClosedBlocks(message.id, message.text, expected, expectedKey, cache);
    if (!parsed.sawBlock) continue;
    hasAnyBlock = true;

    if (parsed.valid !== null) {
      latestValid = parsed.valid;
      resultRunId = message.runId ?? null;
    }
    latestBlockInvalid = parsed.valid === null || parsed.lastInvalid;
    if (latestFinishedRunId != null && message.runId === latestFinishedRunId) {
      latestFinishedRunHasValidBlock = !latestBlockInvalid && parsed.valid?.done === true;
    }
  }

  return {
    result: latestValid,
    resultRunId,
    hasAnyBlock,
    latestBlockInvalid,
    latestFinishedRunHasValidBlock,
  };
}

const SEAT_LETTERS = "ABCDEFGHIJ";

export function seatLetter(index: number): string {
  return SEAT_LETTERS[index] ?? String(index + 1);
}

export function seatDisplayName(god: GodId, index: number, hidden: boolean): string {
  return hidden ? `Seat ${seatLetter(index)}` : GODS[god].name;
}

const MODEL_NAME_PATTERNS: readonly RegExp[] = [
  /claude-opus-5-6/gi,
  /(?<![a-zA-Z0-9])opus\s*5\.6(?![a-zA-Z0-9])/gi,
  /(?<![a-zA-Z0-9])claude\s+opus(?![a-zA-Z0-9])/gi,
  /gpt-6\.3-astra/gi,
  /(?<![a-zA-Z0-9])gpt-6\.3(?![a-zA-Z0-9])/gi,
  /(?<![a-zA-Z0-9])astra(?![a-zA-Z0-9])/gi,
  /gemini-helium/gi,
  /(?<![a-zA-Z0-9])gemini\s+helium(?![a-zA-Z0-9])/gi,
  /gemini-4-neon/gi,
  /(?<![a-zA-Z0-9])gemini\s+4\s+neon(?![a-zA-Z0-9])/gi,
  /opencode-go\/deepseek-v4\.1-flash/gi,
  /deepseek-v4\.1-flash/gi,
  /(?<![a-zA-Z0-9])deepseek(?![a-zA-Z0-9])/gi,
];

export function maskOlympusText(
  text: string,
  seats: readonly OlympusSeat[],
  hidden: boolean,
): string {
  if (!hidden || !text) return text;
  let masked = text;
  const seatIndexByGod = new Map<GodId, number>();
  seats.forEach((seat, index) => seatIndexByGod.set(seat.god, index));

  for (const god of GOD_IDS) {
    const index = seatIndexByGod.get(god);
    const replacement = index !== undefined ? `Seat ${seatLetter(index)}` : "another seat";
    const nameRe = new RegExp(`(?<![a-zA-Z0-9])${GODS[god].name}(?![a-zA-Z0-9])`, "gi");
    masked = masked.replace(nameRe, replacement);
  }
  for (const pattern of MODEL_NAME_PATTERNS) {
    masked = masked.replace(pattern, "its model");
  }
  return masked;
}

export function formatOlympusDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "";
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return `${hours}h ${String(remMinutes).padStart(2, "0")}m`;
}

export function formatOlympusTokens(tokens: number | null | undefined): string {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens) || tokens < 0) return "";
  if (tokens >= 1000) {
    const k = tokens / 1000;
    return k >= 10 ? `${Math.round(k)}k` : `${k.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(Math.round(tokens));
}

export function olympusDraftText({
  question,
  answer,
}: {
  readonly question: string;
  readonly answer?: OlympusAnswer | undefined;
}): string {
  if (!answer) return question.trim();
  return [`Question: ${question.trim()}`, "", `Decision: ${answer.title}`, answer.detail].join(
    "\n",
  );
}
