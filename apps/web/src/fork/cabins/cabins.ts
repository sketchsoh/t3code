import type { ModelSelection, ThreadGroup } from "@t3tools/contracts";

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

export const cabinGroup = (god: GodId): ThreadGroup => ({ id: CABIN + god, name: GODS[god].name });
export const godChatGroup = (god: GodId): ThreadGroup => ({ id: CHAT + god, name: GODS[god].name });

/** The god whose own chat this group marks, or null. Chats never appear as cabin rows. */
export function godOfChat(groupId: string | null | undefined): GodId | null {
  const id = groupId?.startsWith(CHAT) ? groupId.slice(CHAT.length) : "";
  return isGodId(id) ? id : null;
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
  return "hermes";
}

/**
 * The group a claimed thread moves to. A race keeps its own group so its runs stay together, and
 * carries the owner in the id. Null leaves the cabin, which hands a plain thread back to Hermes.
 */
export function claimGroup(
  current: ThreadGroup | null | undefined,
  god: GodId,
): ThreadGroup | null {
  if (current?.id.startsWith("race-")) {
    const run = current.id.startsWith(RACE)
      ? current.id.slice(RACE.length).split("-").slice(1).join("-")
      : current.id.slice("race-".length);
    return {
      ...current,
      id: (god === "hermes" ? `race-${run}` : `${RACE}${god}-${run}`).slice(0, 64),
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

/** The blank line after a brief marks its end, so a brief itself never contains one. */
const BRIEF = /^\[(?:Cabin: |You are )[\s\S]*?\]\n\n/;
export const withBrief = (brief: string, text: string) => `${brief}\n\n${text}`;
/** Hides the brief when a message is shown. */
export const withoutBrief = (text: string) => text.replace(BRIEF, "");
