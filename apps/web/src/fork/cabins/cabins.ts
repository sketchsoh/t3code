import type { EnvironmentId, ModelSelection, ProjectId, ThreadGroup } from "@t3tools/contracts";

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

/**
 * A thread counts as a god's own chat only when it sits in that god's reserved group AND in the
 * home environment and home project.
 */
export function isGodChatThread(
  thread: {
    readonly environmentId: EnvironmentId;
    readonly projectId: ProjectId;
    readonly group?: { readonly id: string } | null | undefined;
  },
  home: { readonly environmentId: EnvironmentId; readonly projectId: ProjectId } | null,
): GodId | null {
  if (!home) return null;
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
    ? isReservedGodChatGroup(thread.group?.id)
    : isGodChatThread(thread, home) !== null;
}

/** Threads without a cabin, including ones in ordinary groups, belong to Hermes. */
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

export const DERN_CODE_REPO_KEY = "github.com/sketchsoh/dern-code";
const rulesPath = (god: GodId) => `~/.config/dern-code/cabins/${god}.md`;

/** Goes ahead of the first message in a cabin thread, or the next one after it is claimed. */
export const cabinBrief = (god: GodId) =>
  `[Cabin: ${GODS[god].name}. Read ${rulesPath(god)} and follow its rules in this thread.]`;

/** Goes ahead of the first message in a god's own chat. */
export function godChatBrief(god: GodId): string {
  const { name, job } = GODS[god];
  const lines = [
    `[You are ${name}, keeper of Dern's "${job}" cabin in T3 Code. Read ${rulesPath(god)} first.`,
    `Your cabin is every thread in the T3 thread group "${CABIN}${god}"${god === "hermes" ? ", plus every thread in no cabin at all" : ""}. Use the T3 thread tools to list, read, message and start threads, on every linked machine.`,
    `Start new threads in that group with ${GODS[god].work.model}, and begin their prompt with: ${cabinBrief(god)}`,
    "If Dern states a lasting preference, show the exact rule wording and ask. After a yes, append it to the rules file, commit and push that file only.",
    god === "hermes"
      ? `If a request belongs to another god, start the work in their cabin and say who has it: ${GOD_IDS.filter(
          (id) => id !== "hermes",
        )
          .map(
            (id) =>
              `${GODS[id].name} (${GODS[id].job}, group "${CABIN}${id}", model ${GODS[id].work.model})`,
          )
          .join("; ")}. Ask when two fit equally.`
      : "Do the work in threads, not in this chat.",
    "Answer in one to three plain sentences. Link every thread you mention.]",
  ];
  return lines.join("\n");
}

export const withBrief = (brief: string, text: string) => `${brief}\n\n${text}`;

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

/** Returns the cabin god if `text` starts with one of our exact generated cabin briefs. */
export function cabinBriefGodOfText(text: string): GodId | null {
  for (const entry of EXACT_CABIN_BRIEF_PREFIXES) {
    if (text.startsWith(entry.prefix)) return entry.god;
  }
  return null;
}

/** Hides the brief when a message is shown. Matches only generated briefs, never a user's brackets. */
export function withoutBrief(text: string): string {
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
