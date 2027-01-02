import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

export const GOD_IDS = ["aphrodite", "anubis", "hephaestus", "pluto", "hermes"] as const;
export type GodId = (typeof GOD_IDS)[number];

const model = (instanceId: string, name: string, option: string, value: string) =>
  ({ instanceId, model: name, options: [{ id: option, value }] }) as unknown as ModelSelection;
const OPUS = model("claudeAgent", "claude-opus-5-6", "effort", "medium");
const ASTRA = model("codex", "gpt-6.3-astra", "reasoningEffort", "medium");
const HELIUM = model("antigravity", "gemini-helium", "thought_level", "medium");
const NEON = model("antigravity", "gemini-4-neon", "thought_level", "medium");
const DEEPSEEK = model("opencode", "opencode-go/deepseek-v4.1-flash", "variant", "high");
const DEEPSEEK_FAST = model("opencode", "opencode-go/deepseek-v4.1-flash", "variant", "low");

const MODEL_NAMES: Readonly<Record<string, string>> = {
  "claude-opus-5-6": "Opus 5.6",
  "gpt-6.3-astra": "GPT-6.3 Astra",
  "gemini-helium": "Gemini Helium",
  "gemini-4-neon": "Gemini 4 Neon",
  "opencode-go/deepseek-v4.1-flash": "DeepSeek V4.1 Flash",
};

const PROVIDER_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  claudeAgent: "Claude",
  codex: "Codex",
  antigravity: "Antigravity",
  opencode: "OpenCode",
};

export function modelName(selection: Pick<ModelSelection, "model"> | string): string {
  const id = typeof selection === "string" ? selection : selection.model;
  return MODEL_NAMES[id] ?? id;
}

export function providerDisplayName(instanceId: string): string {
  return PROVIDER_DISPLAY_NAMES[instanceId] ?? instanceId;
}

export interface God {
  readonly name: string;
  readonly job: string;
  /** The god's own chat. */
  readonly chat: ModelSelection;
  /** New threads in the god's cabin. */
  readonly work: ModelSelection;
}
export const GODS: Readonly<Record<GodId, God>> = {
  aphrodite: { name: "Aphrodite", job: "UI and motion", chat: OPUS, work: HELIUM },
  anubis: { name: "Anubis", job: "Testing and proof", chat: ASTRA, work: NEON },
  hephaestus: { name: "Hephaestus", job: "Tooling and builds", chat: NEON, work: DEEPSEEK },
  pluto: { name: "Pluto", job: "Quota and spending", chat: DEEPSEEK_FAST, work: DEEPSEEK },
  hermes: { name: "Hermes", job: "Unclaimed threads", chat: DEEPSEEK_FAST, work: DEEPSEEK },
};

const isGodId = (value: string): value is GodId => GOD_IDS.some((id) => id === value);
const CABIN = "cabin-";
const CHAT = "god-";
const RACE = "race-cabin_";
const OLYMPUS = "olympus-";
const OLYMPUS_CABIN = "olympus-cabin_";

export const cabinGroup = (god: GodId): ThreadGroup => ({ id: CABIN + god, name: GODS[god].name });
export const godChatGroup = (god: GodId): ThreadGroup => ({ id: CHAT + god, name: GODS[god].name });

/** True for `olympus-*` meeting groups (including cabin-claimed meetings). */
export function isOlympusGroup(groupId: string | null | undefined): boolean {
  return typeof groupId === "string" && groupId.startsWith(OLYMPUS);
}

/** The god whose own chat this group marks, or null. Chats never appear as cabin rows. */
export function godOfChat(groupId: string | null | undefined): GodId | null {
  const id = groupId?.startsWith(CHAT) ? groupId.slice(CHAT.length) : "";
  return isGodId(id) ? id : null;
}

/** True for reserved `god-*` groups that ordinary pickers and menus must never offer. */
export function isReservedGodChatGroup(groupId: string | null | undefined): boolean {
  return godOfChat(groupId) !== null;
}

/** The server gives every thread started through its tools an id with this prefix. */
const launchedByAgent = (thread: { readonly id?: string | undefined }) =>
  thread.id?.startsWith("mcp:") === true;

/**
 * A thread counts as a god's own chat only when it sits in that god's reserved group AND in the
 * home environment and home project. A thread the god launched starts in the same group, so
 * threads an agent launched never count.
 */
export function isGodChatThread(
  thread: {
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly group?: { readonly id: string } | null | undefined;
    readonly id?: string | undefined;
  },
  home: { readonly environmentId: EnvironmentId; readonly projectId: ProjectId } | null,
): GodId | null {
  if (!home || launchedByAgent(thread)) return null;
  if (thread.environmentId !== home.environmentId || thread.projectId !== home.projectId) {
    return null;
  }
  return godOfChat(thread.group?.id);
}

/**
 * Whether lists leave this thread out because it is a god's chat. While the home is unknown the
 * reserved group alone decides, so chats don't surface as threads whenever the server is offline.
 */
export function hiddenAsGodChat(
  thread: Parameters<typeof isGodChatThread>[0],
  home: Parameters<typeof isGodChatThread>[1],
): boolean {
  return home === null
    ? !launchedByAgent(thread) && isReservedGodChatGroup(thread.group?.id)
    : isGodChatThread(thread, home) !== null;
}

/** Threads without a cabin, including ones in ordinary groups, belong to Hermes. */
export interface GodThreadLike {
  readonly environmentId: string;
  readonly id: string;
  readonly updatedAt?: string | null | undefined;
  readonly group?: { readonly id: string; readonly name?: string } | null | undefined;
  readonly captain?: unknown | null | undefined;
  readonly lineage?:
    | {
        readonly parentThreadId?: string | null | undefined;
        readonly rootThreadId?: string | null | undefined;
        readonly relationshipToParent?: string | null | undefined;
      }
    | null
    | undefined;
  readonly delegatedFrom?:
    | { readonly environmentId: string; readonly threadId: string }
    | null
    | undefined;
}

export interface GodThreadIndex {
  readonly captainGodByKey: ReadonlyMap<string, GodId>;
  readonly byKey: ReadonlyMap<string, GodThreadLike>;
}

export const godThreadKey = (environmentId: string, threadId: string) =>
  `${environmentId}:${threadId}`;

export function isGodCaptainThread(thread: Pick<GodThreadLike, "captain" | "group">): boolean {
  return thread.captain != null && godOfChat(thread.group?.id) !== null;
}

/** Index native captain threads that keep a god's chat group, so assigned threads map back to a god. */
export function buildGodThreadIndex(threads: readonly GodThreadLike[]): GodThreadIndex {
  const byKey = new Map<string, GodThreadLike>();
  const captainGodByKey = new Map<string, GodId>();
  for (const thread of threads) {
    const key = godThreadKey(thread.environmentId, thread.id);
    byKey.set(key, thread);
    const god = godOfChat(thread.group?.id);
    if (god !== null && thread.captain != null) captainGodByKey.set(key, god);
  }
  return { captainGodByKey, byKey };
}

function directGodOfGroup(groupId: string | null | undefined): GodId | null {
  if (!groupId) return null;
  const chatGod = godOfChat(groupId);
  if (chatGod !== null) return chatGod;
  if (groupId.startsWith(CABIN) || groupId.startsWith(RACE) || groupId.startsWith(OLYMPUS_CABIN)) {
    return godOfThread(groupId);
  }
  return null;
}

/** True for groups that carry a god cabin tag (`cabin-*`, `race-cabin_*`, `olympus-cabin_*`). */
export function isCabinTaggedGroupId(groupId: string | null | undefined): boolean {
  if (!groupId) return false;
  if (groupId.startsWith(CABIN)) return isGodId(groupId.slice(CABIN.length));
  if (groupId.startsWith(RACE)) return isGodId(groupId.slice(RACE.length).split("-")[0] ?? "");
  if (groupId.startsWith(OLYMPUS_CABIN)) {
    return isGodId(groupId.slice(OLYMPUS_CABIN.length).split("-")[0] ?? "");
  }
  return false;
}

/** The god whose native captain thread this ref points to, or null. */
export function godOfCaptainThread(
  ref: { readonly environmentId: string; readonly threadId: string },
  threads: readonly GodThreadLike[],
): GodId | null {
  const match = threads.find(
    (thread) => thread.environmentId === ref.environmentId && thread.id === ref.threadId,
  );
  if (!match || !isGodCaptainThread(match)) return null;
  return godOfChat(match.group?.id);
}

/** The native god captain that directly runs this thread, if any. */
export function godCaptainOfThread(
  thread: GodThreadLike,
  index: GodThreadIndex,
): { readonly environmentId: string; readonly threadId: string; readonly god: GodId } | null {
  const parent =
    thread.delegatedFrom ??
    (thread.lineage?.relationshipToParent === "subagent" && thread.lineage.parentThreadId
      ? { environmentId: thread.environmentId, threadId: thread.lineage.parentThreadId }
      : null);
  if (parent === null) return null;
  const god = index.captainGodByKey.get(godThreadKey(parent.environmentId, parent.threadId));
  if (god === undefined) return null;
  return { environmentId: parent.environmentId, threadId: parent.threadId, god };
}

/** Filters out native god captain threads so separate captain lists do not duplicate gods. */
export function filterNonGodCaptains<
  Captain extends { readonly environmentId: string; readonly id: string },
>(captains: readonly Captain[], threads: readonly GodThreadLike[]): readonly Captain[] {
  const godCaptainKeys = buildGodThreadIndex(threads).captainGodByKey;
  return captains.filter(
    (captain) => !godCaptainKeys.has(godThreadKey(captain.environmentId, captain.id)),
  );
}

/**
 * Normalizes threads currently under a native god captain so `captainsFor` keeps offering
 * non-god captains (`useMoveToCaptain` detaches from the god captain before reattaching).
 */
export function normalizeForGodCaptainMove<Thread extends GodThreadLike>(
  threads: readonly Thread[],
  allThreads: readonly GodThreadLike[],
): readonly Thread[] {
  const godIndex = buildGodThreadIndex(allThreads);
  return threads.map((thread) =>
    godCaptainOfThread(thread, godIndex) !== null
      ? {
          ...thread,
          delegatedFrom: null,
          lineage: {
            ...thread.lineage,
            relationshipToParent: null,
            parentThreadId: null,
            rootThreadId: thread.id,
          },
        }
      : thread,
  );
}

/** The god whose native captain owns this thread, if any, by captain ancestry or a linked claim. */
export function nativeCaptainGodOfThread(
  thread: GodThreadLike,
  index: GodThreadIndex,
): GodId | null {
  let current: GodThreadLike | undefined = thread;
  const seen = new Set<string>();
  for (let depth = 0; depth < 50 && current !== undefined; depth += 1) {
    const key = godThreadKey(current.environmentId, current.id);
    if (seen.has(key)) break;
    seen.add(key);
    const own = index.captainGodByKey.get(key);
    if (own !== undefined) return own;
    const parent =
      current.delegatedFrom ??
      (current.lineage?.parentThreadId
        ? { environmentId: current.environmentId, threadId: current.lineage.parentThreadId }
        : null);
    if (parent === null) return null;
    const parentKey = godThreadKey(parent.environmentId, parent.threadId);
    const parentGod = index.captainGodByKey.get(parentKey);
    if (parentGod !== undefined) return parentGod;
    current = index.byKey.get(parentKey);
  }
  return null;
}

/** Which god's cabin a thread belongs to in this client, including native captain claims. */
export function resolveGodOfThread(thread: GodThreadLike, index: GodThreadIndex): GodId {
  const direct = directGodOfGroup(thread.group?.id);
  if (direct !== null) return direct;
  return nativeCaptainGodOfThread(thread, index) ?? "hermes";
}

export function isThreadUnderCaptain(
  thread: GodThreadLike,
  captainEnvironmentId: string,
  captainThreadId: string,
): boolean {
  if (thread.environmentId !== captainEnvironmentId) return false;
  if (thread.lineage?.relationshipToParent === "subagent") {
    return thread.lineage.parentThreadId === captainThreadId;
  }
  return false;
}

export function godOfThread(groupId: string | null | undefined): GodId {
  if (groupId?.startsWith(CABIN)) {
    const id = groupId.slice(CABIN.length);
    if (isGodId(id)) return id;
  }
  if (groupId?.startsWith(RACE)) {
    const id = groupId.slice(RACE.length).split("-")[0] ?? "";
    if (isGodId(id)) return id;
  }
  if (groupId?.startsWith(OLYMPUS_CABIN)) {
    const id = groupId.slice(OLYMPUS_CABIN.length).split("-")[0] ?? "";
    if (isGodId(id)) return id;
  }
  return "hermes";
}

/**
 * The group a claimed thread moves to. Races and Olympus meetings keep their own group so their
 * threads stay grouped/listed, and carry the owner in the id. Null leaves the cabin for Hermes.
 */
export function claimGroup(
  current: ThreadGroup | null | undefined,
  god: GodId,
): ThreadGroup | null {
  if (current?.id.startsWith("race-")) {
    const run = current.id.startsWith(RACE)
      ? current.id.slice(RACE.length).split("-").slice(1).join("-")
      : current.id.slice("race-".length);
    const prefix = god === "hermes" ? "race-" : `${RACE}${god}-`;
    return {
      ...current,
      id: `${prefix}${run.slice(0, 64 - prefix.length)}`,
    };
  }
  if (current?.id.startsWith(OLYMPUS)) {
    const meeting = current.id.startsWith(OLYMPUS_CABIN)
      ? current.id.slice(OLYMPUS_CABIN.length).split("-").slice(1).join("-")
      : current.id.slice(OLYMPUS.length);
    const prefix = god === "hermes" ? OLYMPUS : `${OLYMPUS_CABIN}${god}-`;
    return {
      ...current,
      id: `${prefix}${meeting.slice(0, 64 - prefix.length)}`,
    };
  }
  return god === "hermes" ? null : cabinGroup(god);
}

export interface CabinAgentChoice {
  readonly work?: ModelSelection | null | undefined;
  readonly subagent?: ModelSelection | null | undefined;
}

export const DERN_CODE_REPO_KEY = "github.com/sketchsoh/dern-code";
const PREFERRED_SERVER_LABEL = "dern's server";

export function normalizeMachineLabel(label: string): string {
  return label
    .replace(/[\u2018\u2019]/g, "'")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function isPreferredHomeServerLabel(label: string): boolean {
  return normalizeMachineLabel(label) === PREFERRED_SERVER_LABEL;
}

const rulesPath = (god: GodId) => `~/.config/dern-code/cabins/${god}.md`;
const cabinBriefStart = (god: GodId) =>
  `[Cabin: ${GODS[god].name}. Read ${rulesPath(god)} and follow its rules in this thread.`;

/** A model choice in the shape `delegate_task` target takes, where options are an object. */
export function delegateTargetJson(selection: ModelSelection): string {
  const options = Object.fromEntries((selection.options ?? []).map(({ id, value }) => [id, value]));
  return JSON.stringify({
    providerInstanceId: selection.instanceId,
    model: selection.model,
    ...(Object.keys(options).length === 0 ? {} : { options }),
  });
}

/** Goes ahead of the first message in a cabin thread, or the next one after it is claimed. */
export function cabinBrief(god: GodId, subagent?: ModelSelection | null): string {
  const base = cabinBriefStart(god);
  if (!subagent) return `${base}]`;
  // oxlint-disable-next-line t3code/no-untranslated-copy -- agent prompt instruction, not UI copy
  return `${base} When starting subagents in this thread, use delegate_task with target ${delegateTargetJson(subagent)}. If that provider or model is unavailable or cannot run subagents here, tell Dern plainly and do not switch models silently.]`;
}

const GOD_VOICES: Readonly<Record<GodId, string>> = {
  aphrodite:
    'Voice: you care about taste and polish, and notice what looks good or off. Example manner: "Layout\'s done. I made the rows shorter because the tall ones looked clumsy. The header still bothers me."',
  anubis:
    'Voice: you doubt claims and point to what is unproven or weak. Example manner: "Tests pass. I don\'t trust the login one, because it passes even with the wrong password."',
  hephaestus:
    'Voice: you are blunt and practical about what broke and why. Example manner: "Fixed. The cache never cleared. Whoever wrote that was in a hurry."',
  pluto:
    'Voice: you are terse and irritated by waste, bloat, and clutter, pointing straight at what is unused or still lying around. Example manner: "Removed 14 files. Nothing used them. There are more."',
  hermes:
    'Voice: you are brisk and clipped, leading with who has what instead of recapping. Example manner: "Two jobs in that. Hephaestus has the crash, Aphrodite has the button."',
};

export const HERMES_FORWARD_PREFIX = "[From Dern via Hermes]";

/** Goes ahead of the first message in a god's own chat. */
export function godChatBrief(god: GodId, choice?: CabinAgentChoice): string {
  const { name, job } = GODS[god];
  const hermes = god === "hermes";
  const rules = rulesPath(god);
  const workSelection = choice?.work ?? GODS[god].work;
  const workTarget = delegateTargetJson(workSelection);
  const work = cabinBrief(god, choice?.subagent);
  const lines = [
    `[You are ${name}, keeper of Dern's "${job}" cabin in T3 Code. You are a native T3 captain: follow the captain rules in this thread. You hand work out to threads. You never do it in this chat.`,
    hermes
      ? `When Dern asks for work, routing it is your first move. Do not read files, plan, investigate or ask permission first. Dern's message is an explicit request. For work that belongs to another god's cabin, send the request to that god's own chat thread with t3_thread_send and say who has it. Use delegate_task only for work that fits nobody else: your own cabin. Ask only when two gods fit equally.`
      : `When Dern asks for work, starting it is your first move. Do not read files, plan, investigate or ask permission first. Dern's message is an explicit request, so use delegate_task, never a provider subagent or a plain project launch.`,
    ...(hermes
      ? [
          `Gods, their jobs and chat groups: ${GOD_IDS.filter((id) => id !== "hermes")
            .map((id) => `${GODS[id].name} (${GODS[id].job}) in "${godChatGroup(id).id}"`)
            .join("; ")}. Anything that fits none of them is yours.`,
          `1. Find the target god's own chat thread with t3_thread_list (limit 100, following nextCursor if needed). Pick the newest active thread whose group id is "god-<id>" (such as "god-aphrodite") and whose threadId does not start with "mcp:". Never use a thread whose threadId starts with "mcp:"; those are worked threads, not god chats. If that god has no chat thread yet, say so instead of doing the work yourself.`,
          `2. Call t3_thread_send with that threadId and a message made of "${HERMES_FORWARD_PREFIX}", a blank line, then Dern's own words. Add only facts from this chat that the thread needs. Do not start the work yourself or set its model; that god starts the job in its own cabin with its own settings and queue.`,
          "3. Say in one line who has it or what you started, then end your turn. Do not wait for it or poll it.",
          `For work that fits nobody else, call delegate_task with a short title, role and this task text: "${work}" then a blank line then Dern's own words. Pass the delegate target ${workTarget} so it runs on your cabin's work model. If that provider or model is unavailable, tell Dern plainly and do not switch models silently.`,
        ]
      : [
          "1. Pick the project and machine the work belongs to. The project is usually this one. t3_environment_links lists other machines and t3_project_list their projects. Skip this when both are already clear from this chat.",
          `2. Call delegate_task with a short title, role, and a task made of the opening line below, a blank line, then Dern's own words. Add only facts from this chat that the thread needs. Separate jobs get separate threads. Pass the delegate target ${workTarget} so it runs on this cabin's work model; for another project or machine add projectId and environmentId to target. If that provider or model is unavailable, tell Dern plainly and do not switch models silently.`,
          `Opening line, always first in every delegated task: "${work}"`,
          "3. Say in one line what you started, then end your turn. Do not wait for it or poll it.",
          `Settings: opening line "${work}", delegate target ${workTarget}. A message starting "${HERMES_FORWARD_PREFIX}" is Dern's own words forwarded by Hermes: treat it as Dern asking for work or following up, not as a thread report; the prefix is only the relay label.`,
        ]),
    hermes
      ? `When Dern follows up on work you forwarded to another god, send a message made of "${HERMES_FORWARD_PREFIX}", a blank line, then Dern's exact words to that god's chat thread with t3_thread_send. When Dern follows up on work you started yourself, send Dern's exact words to that thread with t3_thread_send. Do not rephrase them or start a new thread.`
      : "When Dern follows up on work a thread already has, send Dern's exact words to that thread with t3_thread_send. Do not rephrase them or start a new thread.",
    "Native captain wakeups bring thread results back to you when a thread finishes or needs Dern. Read the result and tell Dern what changed and what is left, using message_user per the captain rules. If a thread asked a question, ask Dern that question. If a thread tool fails, say so and do not do the work yourself.",
    "If Dern's message includes image or file paths, pass them on in every task, forward and follow-up alongside Dern's exact words and tell that thread to open them. If the thread is on another machine, pass its absolute path when that machine can see it; otherwise tell Dern plainly that the file could not be passed on.",
    `Keep your status current and answer in one to three plain sentences. Link every thread you mention.`,
    `Start at most 4 jobs at once. Count your live jobs with t3_thread_list. When 4 are already running, leave the extra jobs waiting in this conversation and tell Dern they are waiting; start the next one when a running job finishes and wakes you. When Dern asks to start a waiting job, that overrides the limit: start that one job at once, even with 4 or more running. Skip it if it has already started.`,
    `Your cabin is every thread you run${hermes ? ", plus every thread in no cabin at all" : ""}; check them with the T3 thread tools when asked how things are going.`,
    `Threads read your rules themselves, from ${rules}. Always include the opening line "${work}" in every delegated task. If Dern states a lasting preference, show the exact rule wording and ask. After a yes, delegate a thread to append it to that file, commit and push that file only.`,
    `${GOD_VOICES[god]} Keep it light (about one line) and only when replying to Dern. Do not reuse phrasing from the example. Keep failure reports and questions plain. If nothing is wrong or left over, say so plainly; never invent a flaw, doubt, or leftover. Never use mythology jokes or old-fashioned speech.`,
    "Answer in one to three plain sentences. Link every thread you mention.]",
  ];
  return lines.join("\n");
}

export const withBrief = (brief: string, text: string) => `${brief}\n\n${text}`;

const CABIN_BRIEF_OPENINGS = GOD_IDS.map((god) => ({
  god,
  start: cabinBriefStart(god),
}));
const EXACT_CABIN_BRIEF_PREFIXES = GOD_IDS.map((god) => ({
  god,
  prefix: `${cabinBrief(god)}\n\n`,
}));
const EXACT_GOD_CHAT_BRIEF_PREFIXES = GOD_IDS.map((god) => `${godChatBrief(god)}\n\n`);
/** The parts of a chat brief that must stay fixed, so chats started under older wording stay clean. */
const GOD_CHAT_BRIEF_OPENINGS = GOD_IDS.map(
  (god) => `[You are ${GODS[god].name}, keeper of Dern's "`,
);
const GOD_CHAT_BRIEF_END = "Link every thread you mention.]\n\n";
export const OLYMPUS_BRIEF_OPENING = "[Olympus meeting chaired by Hermes.";
export const OLYMPUS_BRIEF_CLOSING =
  "End each round and finish with one fenced olympus JSON block.]";
const OLYMPUS_BRIEF_END = `${OLYMPUS_BRIEF_CLOSING}\n\n`;
const ALL_EXACT_BRIEF_PREFIXES: readonly string[] = [
  ...EXACT_CABIN_BRIEF_PREFIXES.map((entry) => entry.prefix),
  ...EXACT_GOD_CHAT_BRIEF_PREFIXES,
];
const COLLAPSED_BRIEFS: readonly string[] = ALL_EXACT_BRIEF_PREFIXES.map((prefix) =>
  prefix.replace(/\s+/g, " ").trim(),
);
const MIN_BRIEF_FRAGMENT_LENGTH = 16;
const MIN_BRIEF_SUBSTRING_LENGTH = 24;

function matchDynamicCabinBriefPrefix(text: string): { god: GodId; prefix: string } | null {
  for (const { god, start } of CABIN_BRIEF_OPENINGS) {
    if (!text.startsWith(start)) continue;
    const afterStart = text.charAt(start.length);
    if (afterStart !== "]" && afterStart !== " ") continue;
    const end = text.indexOf("]\n\n", start.length);
    if (end === -1) continue;
    const prefix = text.slice(0, end + 3);
    if (
      prefix === `${start}]\n\n` ||
      prefix.startsWith(
        `${start} When starting subagents in this thread, use delegate_task with target `,
      )
    ) {
      return { god, prefix };
    }
  }
  return null;
}

/** Returns the cabin god if `text` starts with one of our exact generated cabin briefs. */
export function cabinBriefGodOfText(text: string): GodId | null {
  return matchDynamicCabinBriefPrefix(text)?.god ?? null;
}

/** Returns the exact leading cabin brief line (without trailing blank line) if present. */
export function cabinBriefLineOfText(text: string): string | null {
  const match = matchDynamicCabinBriefPrefix(text);
  return match ? match.prefix.slice(0, -2) : null;
}

/** Returns true when `text` starts with a generated god chat brief (any version of its wording). */
export function isGodChatBriefText(text: string): boolean {
  if (!GOD_CHAT_BRIEF_OPENINGS.some((opening) => text.startsWith(opening))) return false;
  return text.includes(GOD_CHAT_BRIEF_END);
}

/** Hides the brief when a message is shown. Matches only generated briefs, never a user's brackets. */
export function withoutBrief(text: string): string {
  const cabinMatch = matchDynamicCabinBriefPrefix(text);
  if (cabinMatch) return text.slice(cabinMatch.prefix.length);
  for (const prefix of ALL_EXACT_BRIEF_PREFIXES) {
    if (text.startsWith(prefix)) return text.slice(prefix.length);
  }
  if (GOD_CHAT_BRIEF_OPENINGS.some((opening) => text.startsWith(opening))) {
    const end = text.indexOf(GOD_CHAT_BRIEF_END);
    if (end !== -1) return text.slice(end + GOD_CHAT_BRIEF_END.length);
  }
  if (text.startsWith(OLYMPUS_BRIEF_OPENING)) {
    const end = text.indexOf(OLYMPUS_BRIEF_END);
    if (end !== -1) return text.slice(end + OLYMPUS_BRIEF_END.length);
  }
  return text;
}

/**
 * Strips an exact leading brief, or a fragment left when the server truncates or collapses
 * whitespace in a search excerpt. Leaves ordinary user text untouched.
 */
export function stripBriefOrLeadingFragment(text: string): string {
  const stripped = withoutBrief(text);
  if (stripped !== text) return stripped;
  const trimmed = text.replace(/^(?:…|\.\.\.)\s*/, "");
  for (const prefix of ALL_EXACT_BRIEF_PREFIXES) {
    const boundary = trimmed.indexOf("\n\n");
    if (boundary === -1) continue;
    const candidate = trimmed.slice(0, boundary + 2);
    if (candidate.length >= MIN_BRIEF_FRAGMENT_LENGTH && prefix.endsWith(candidate)) {
      return trimmed.slice(boundary + 2);
    }
  }
  // ThreadSearch.ts collapses all whitespace (including blank lines) to single spaces.
  const collapsedInput = trimmed.replace(/\s+/g, " ");
  const hasLeadingEllipsis = trimmed !== text;
  const chatBriefEnd = GOD_CHAT_BRIEF_END.trimEnd();
  const chatBriefStart = GOD_CHAT_BRIEF_OPENINGS.some((opening) =>
    collapsedInput.startsWith(opening),
  );
  if (chatBriefStart || hasLeadingEllipsis) {
    const end = collapsedInput.indexOf(chatBriefEnd);
    if (end !== -1) return collapsedInput.slice(end + chatBriefEnd.length).trimStart();
    if (chatBriefStart) return "";
  }
  const cabinBriefStartMatch = CABIN_BRIEF_OPENINGS.some(({ start }) =>
    collapsedInput.startsWith(start),
  );
  if (cabinBriefStartMatch) {
    const closeIndex = collapsedInput.indexOf("]");
    if (closeIndex !== -1) {
      return collapsedInput.slice(closeIndex + 1).trimStart();
    }
    return "";
  }
  const withoutTrailingEllipsis = collapsedInput.replace(/\s*(?:…|\.\.\.)$/, "");
  for (const collapsed of COLLAPSED_BRIEFS) {
    if (collapsedInput === collapsed || withoutTrailingEllipsis === collapsed) {
      return "";
    }
    if (collapsedInput.startsWith(`${collapsed} `)) {
      return collapsedInput.slice(collapsed.length + 1);
    }
    const closeIndex = collapsedInput.indexOf("]");
    if (hasLeadingEllipsis && closeIndex !== -1) {
      const candidate = collapsedInput.slice(0, closeIndex + 1);
      if (candidate.length >= MIN_BRIEF_FRAGMENT_LENGTH && collapsed.endsWith(candidate)) {
        const rest = collapsedInput.slice(closeIndex + 1);
        if (rest === "" || rest === "…" || rest === "...") return "";
        if (rest.startsWith(" ")) return rest.slice(1);
      }
    }
    if (
      withoutTrailingEllipsis.length >= MIN_BRIEF_SUBSTRING_LENGTH &&
      collapsed.includes(withoutTrailingEllipsis)
    ) {
      return "";
    }
  }
  return text;
}
