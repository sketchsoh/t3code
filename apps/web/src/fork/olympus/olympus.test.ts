import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import { GODS, withoutBrief } from "../cabins/cabins";
import { createOlympusStartGuard, launchOlympusMeeting } from "./launch";
import {
  extractLatestOlympusResult,
  formatOlympusDuration,
  formatOlympusTokens,
  isOlympusGroup,
  maskOlympusText,
  modelName,
  olympusPrompt,
  parseOlympusResultJson,
  parseOlympusSeatsFromPrompt,
  seatDisplayName,
  type OlympusResult,
} from "./olympus";

const VALID_RESULT: OlympusResult = {
  version: 1,
  round: 1,
  done: false,
  question: "Where should the weather menu live?",
  seats: [
    {
      god: "aphrodite",
      start: "Beside the date",
      why: "Weather already sits next to the date.",
      risk: "Date row gets tight below 900px.",
      files: [{ path: "MeridianSky.tsx", note: "draws the date row" }],
    },
    {
      god: "anubis",
      start: "In Settings only",
      why: "You change it once a week.",
      risk: "Hard to discover.",
      files: [{ path: "ForkSettingsSection.tsx", note: "has room" }],
    },
    {
      god: "hermes",
      start: "In the sidebar footer",
      why: "Visible on every page.",
      risk: "Crowds the footer.",
      files: [],
    },
  ],
  debate: [],
  agree: [{ point: "Icon only below 900px", gods: ["aphrodite", "anubis", "hermes"] }],
};

describe("olympus prompt and brief stripping", () => {
  it("round-trips the question through withoutBrief and preserves seated gods", () => {
    const question = "Should we keep the weather menu beside the date?";
    const prompt = olympusPrompt({
      question,
      seats: ["aphrodite", "anubis", "hermes"],
      project: "T3 Code",
    });

    expect(prompt).toContain("delegate_task");
    expect(prompt).toContain('model "claude-opus-5-6"');
    expect(prompt).toContain('model "gpt-6.3-astra"');
    expect(prompt).toContain('model "opencode-go/deepseek-v4.1-flash"');
    expect(prompt).toContain("~/.config/dern-code/cabins/aphrodite.md");
    expect(prompt).toContain('role to "research"');
    expect(prompt).toContain('isolation to "shared"');
    expect(withoutBrief(prompt)).toBe(question);
    expect(parseOlympusSeatsFromPrompt(prompt)).toEqual(["aphrodite", "anubis", "hermes"]);
  });

  it("recognizes olympus group ids", () => {
    expect(isOlympusGroup("olympus-1234")).toBe(true);
    expect(isOlympusGroup("cabin-aphrodite")).toBe(false);
    expect(isOlympusGroup(null)).toBe(false);
  });
});

describe("olympus result parsing", () => {
  it("decodes a valid block and rejects bad JSON, unknown gods, and fewer seats than asked", () => {
    expect(parseOlympusResultJson(JSON.stringify(VALID_RESULT), 3)).toEqual(VALID_RESULT);
    expect(parseOlympusResultJson("{not valid json", 2)).toBeNull();
    expect(
      parseOlympusResultJson(
        JSON.stringify({
          ...VALID_RESULT,
          seats: [{ ...VALID_RESULT.seats[0]!, god: "zeus" }],
        }),
        1,
      ),
    ).toBeNull();
    expect(parseOlympusResultJson(JSON.stringify(VALID_RESULT), 4)).toBeNull();
    expect(
      parseOlympusResultJson(
        JSON.stringify({
          ...VALID_RESULT,
          seats: [VALID_RESULT.seats[0]!, VALID_RESULT.seats[0]!],
        }),
        2,
      ),
    ).toBeNull();
  });

  it("keeps the latest valid block when a later message has a broken or partial block", () => {
    const cache = new Map();
    const first = {
      id: "m1",
      role: "assistant",
      text: `Round 1\n\`\`\`olympus\n${JSON.stringify(VALID_RESULT)}\n\`\`\``,
    };
    const broken = {
      id: "m2",
      role: "assistant",
      text: 'Round 2\n```olympus\n{"version":1,"round":2',
    };

    const state = extractLatestOlympusResult([first, broken], 3, cache);
    expect(state.result).toEqual(VALID_RESULT);
    expect(state.hasAnyBlock).toBe(true);
    expect(state.latestBlockInvalid).toBe(true);

    const round2: OlympusResult = {
      ...VALID_RESULT,
      round: 2,
      done: true,
      answer: { title: "Beside the date", detail: "Aphrodite and Anubis agree." },
    };
    const fixed = {
      id: "m2",
      role: "assistant",
      text: `Round 2\n\`\`\`olympus\n${JSON.stringify(round2)}\n\`\`\``,
    };
    const updated = extractLatestOlympusResult([first, fixed], 3, cache);
    expect(updated.result).toEqual(round2);
    expect(updated.latestBlockInvalid).toBe(false);
  });
});

describe("hidden names", () => {
  it("replaces god names and model names in visible text and labels", () => {
    expect(seatDisplayName("aphrodite", 0, true)).toBe("Seat A");
    expect(seatDisplayName("anubis", 1, true)).toBe("Seat B");
    expect(seatDisplayName("hermes", 2, true)).toBe("Seat C");
    expect(seatDisplayName("aphrodite", 0, false)).toBe(GODS.aphrodite.name);

    const text =
      "Aphrodite (Opus 5.6 / claude-opus-5-6) and Anubis (GPT-6.3 Astra) disagreed with Hermes (DeepSeek).";
    const masked = maskOlympusText(text, VALID_RESULT.seats, true);
    expect(masked).not.toMatch(/aphrodite|anubis|hermes|opus|astra|deepseek/i);
    expect(masked).toContain("Seat A");
    expect(masked).toContain("Seat B");
    expect(masked).toContain("Seat C");
  });

  it("formats real durations and tokens without inventing missing values", () => {
    expect(formatOlympusDuration(null)).toBe("");
    expect(formatOlympusDuration(192_000)).toBe("3m 12s");
    expect(formatOlympusTokens(null)).toBe("");
    expect(formatOlympusTokens(41_200)).toBe("41k");
    expect(formatOlympusTokens(950)).toBe("950");
  });

  it("maps god model selections to friendly display names", () => {
    expect(modelName(GODS.aphrodite.chat)).toBe("Opus 5.6");
    expect(modelName(GODS.anubis.chat)).toBe("GPT-6.3 Astra");
    expect(modelName(GODS.hephaestus.chat)).toBe("Gemini 4 Neon");
    expect(modelName(GODS.pluto.chat)).toBe("DeepSeek V4.1 Flash");
    expect(modelName(GODS.hermes.chat)).toBe("DeepSeek V4.1 Flash");
    expect(modelName(GODS.aphrodite.work)).toBe("Gemini Helium");
  });
});

describe("launchOlympusMeeting double-start guard", () => {
  it("starts only one meeting when invoked twice concurrently", async () => {
    let resolveTurn!: (value: { readonly _tag: string }) => void;
    const startTurn = vi.fn(
      () =>
        new Promise<{ readonly _tag: string }>((resolve) => {
          resolveTurn = resolve;
        }),
    );
    const guard = createOlympusStartGuard();

    const first = launchOlympusMeeting({
      environmentId: "env-1" as EnvironmentId,
      projectId: "proj-1" as ProjectId,
      projectName: "T3 Code",
      question: "Where should the weather menu live?",
      seats: ["aphrodite", "anubis", "hermes"],
      startTurn,
      guard,
    });
    const second = launchOlympusMeeting({
      environmentId: "env-1" as EnvironmentId,
      projectId: "proj-1" as ProjectId,
      projectName: "T3 Code",
      question: "Where should the weather menu live?",
      seats: ["aphrodite", "anubis", "hermes"],
      startTurn,
      guard,
    });

    expect(startTurn).toHaveBeenCalledTimes(1);
    const secondResult = await second;
    expect(secondResult).toEqual({ ok: false, reason: "duplicate" });

    resolveTurn({ _tag: "Success" });
    const firstResult = await first;
    expect(firstResult.ok).toBe(true);
  });
});
