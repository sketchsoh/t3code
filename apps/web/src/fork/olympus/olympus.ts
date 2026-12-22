/* oxlint-disable t3code/no-untranslated-copy -- fork Olympus copy avoids upstream locale catalogs */
import type { ModelSelection, ThreadGroup } from "@t3tools/contracts";
import { formatModelSlugName } from "@t3tools/shared/model";
import * as Schema from "effect/Schema";

import { randomUUID } from "../../lib/utils";
import {
  GOD_IDS,
  GODS,
  OLYMPUS_BRIEF_CLOSING,
  OLYMPUS_BRIEF_OPENING,
  withBrief,
  type GodId,
} from "../cabins/cabins";

export const OLYMPUS_GROUP_PREFIX = "olympus-";
export const OLYMPUS_GROUP_NAME = "Olympus";
export const OLYMPUS_DEFAULT_SEATS: readonly GodId[] = ["aphrodite", "anubis", "hermes"];
export const OLYMPUS_MIN_SEATS = 2;
export const OLYMPUS_MAX_SEATS = 5;

const FRIENDLY_MODEL_NAMES: Readonly<Record<string, string>> = {
  "claude-opus-5-6": "Opus 5.6",
  "gpt-6.3-astra": "GPT-6.3 Astra",
  "gemini-4-neon": "Gemini 4 Neon",
  "gemini-helium": "Gemini Helium",
  "opencode-go/deepseek-v4.1-flash": "DeepSeek V4.1 Flash",
  "deepseek-v4.1-flash": "DeepSeek V4.1 Flash",
};

export function modelName(selection: ModelSelection): string {
  return FRIENDLY_MODEL_NAMES[selection.model] ?? formatModelSlugName(selection.model);
}

export function isOlympusGroup(groupId: string | null | undefined): boolean {
  return typeof groupId === "string" && groupId.startsWith(OLYMPUS_GROUP_PREFIX);
}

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

export function olympusPrompt({
  question,
  seats,
  project,
}: {
  readonly question: string;
  readonly seats: readonly GodId[];
  readonly project: string;
}): string {
  const seatIds = seats.join(", ");
  const brief = [
    OLYMPUS_BRIEF_OPENING,
    `Project: ${project}.`,
    `Seated gods (${seats.length}): ${seatIds}.`,
    "You are Hermes chairing a read-only council meeting. Do not edit files, commit, push, or start subagents inside the delegates.",
    "Start one `delegate_task` per seated god, all in one step, using these exact chat models:",
    ...seats.map(seatInstructionLine),
    'For every `delegate_task`: set role to "research", isolation to "shared", and instruct the god to stay read only (no edits, no commits, no subagents) and read its cabin rules file first.',
    "Round 1: each god gives its opening position (start), reason (why), biggest risk (risk), and files it read with short notes (files).",
    "Round 2: continue the same child threads with `t3_thread_send`. Show each god the others' Round 1 positions and ask it to challenge them.",
    "Round 3: continue the same child threads with `t3_thread_send`. Ask each god whether it held or changed position (end, moved), and record the question it was asked and its reply (asked, reply).",
    "If a god's model cannot start, skip it, mark it absent: true with a brief explanation in why, and continue with the remaining gods.",
    "After each round, and at the end with done: true and an answer object ({ title, detail }), output one fenced code block tagged `olympus` containing valid JSON matching:",
    '{"version":1,"round":1,"done":false,"question":"...","seats":[{"god":"aphrodite","threadId":"...","start":"...","why":"...","risk":"...","files":[{"path":"...","note":"..."}],"asked":"...","reply":"...","end":"...","moved":false,"absent":false}],"debate":[{"round":2,"from":"anubis","to":"aphrodite","text":"..."}],"agree":[{"point":"...","gods":["aphrodite","anubis"]}],"answer":{"title":"...","detail":"..."}}',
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

export function parseOlympusSeatsFromPrompt(text: string): readonly GodId[] | null {
  if (!text.startsWith(OLYMPUS_BRIEF_OPENING)) return null;
  const match = text.match(/^Seated gods \(\d+\):\s*([a-z,\s]+)\./m);
  if (!match?.[1]) return null;
  const ids = match[1]
    .split(",")
    .map((part) => part.trim())
    .filter((part): part is GodId => GOD_IDS.some((id) => id === part));
  return ids.length > 0 ? ids : null;
}

const OLYMPUS_FENCE_RE = /```olympus[ \t]*\r?\n([\s\S]*?)```/g;

export function hasOlympusFence(text: string): boolean {
  return text.includes("```olympus");
}

export function parseOlympusResultJson(
  rawJson: string,
  expectedMinSeats = OLYMPUS_MIN_SEATS,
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
  if (value.seats.length < expectedMinSeats) return null;
  const seen = new Set<GodId>();
  for (const seat of value.seats) {
    if (seen.has(seat.god)) return null;
    seen.add(seat.god);
  }
  return value;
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
  expectedMinSeats = OLYMPUS_MIN_SEATS,
): { readonly valid: OlympusResult | null; readonly sawBlock: boolean } {
  const blocks = extractOlympusBlocksFromText(text);
  const sawBlock = hasOlympusFence(text);
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const valid = parseOlympusResultJson(blocks[i]!, expectedMinSeats);
    if (valid !== null) return { valid, sawBlock: true };
  }
  return { valid: null, sawBlock };
}

export interface OlympusAssistantMessageLike {
  readonly id: string;
  readonly role: string;
  readonly text: string;
}

export interface ExtractedOlympusState {
  readonly result: OlympusResult | null;
  readonly hasAnyBlock: boolean;
  readonly latestBlockInvalid: boolean;
}

export function extractLatestOlympusResult(
  messages: readonly OlympusAssistantMessageLike[],
  expectedMinSeats = OLYMPUS_MIN_SEATS,
  cache?: Map<
    string,
    {
      readonly text: string;
      readonly minSeats: number;
      readonly valid: OlympusResult | null;
      readonly sawBlock: boolean;
    }
  >,
): ExtractedOlympusState {
  let latestValid: OlympusResult | null = null;
  let hasAnyBlock = false;
  let latestBlockInvalid = false;

  for (const message of messages) {
    if (message.role !== "assistant") continue;
    if (!hasOlympusFence(message.text)) continue;
    hasAnyBlock = true;

    let parsed: { readonly valid: OlympusResult | null; readonly sawBlock: boolean };
    const cached = cache?.get(message.id);
    if (cached && cached.text === message.text && cached.minSeats === expectedMinSeats) {
      parsed = cached;
    } else {
      parsed = parseLatestOlympusBlockFromText(message.text, expectedMinSeats);
      cache?.set(message.id, {
        text: message.text,
        minSeats: expectedMinSeats,
        valid: parsed.valid,
        sawBlock: parsed.sawBlock,
      });
    }

    if (parsed.valid !== null) {
      latestValid = parsed.valid;
      latestBlockInvalid = false;
    } else if (parsed.sawBlock) {
      latestBlockInvalid = true;
    }
  }

  return { result: latestValid, hasAnyBlock, latestBlockInvalid };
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
  /\bopus\s*5\.6\b/gi,
  /\bclaude\s+opus\b/gi,
  /gpt-6\.3-astra/gi,
  /\bgpt-6\.3\b/gi,
  /\bastra\b/gi,
  /gemini-helium/gi,
  /\bgemini\s+helium\b/gi,
  /gemini-4-neon/gi,
  /\bgemini\s+4\s+neon\b/gi,
  /opencode-go\/deepseek-v4\.1-flash/gi,
  /deepseek-v4\.1-flash/gi,
  /\bdeepseek\b/gi,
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
    const nameRe = new RegExp(`\\b${GODS[god].name}\\b`, "gi");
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
