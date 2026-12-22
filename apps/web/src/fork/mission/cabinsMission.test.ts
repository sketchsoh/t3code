import { describe, expect, it } from "vite-plus/test";

import { machineLabelWithPlace, placeOfMachine } from "./places";
import { canonicalRaceId, isMistActive, maskMistText, orderRaceRuns, raceRunName } from "./mist";
import { parseCabinRuleLines } from "./overview/CabinRulesButton";
import type { MissionThread } from "./model";

function makeRun(id: string, overrides: Partial<MissionThread> = {}): MissionThread {
  return {
    key: `env:${id}`,
    environmentId: "env",
    threadId: id,
    title: `Run ${id}`,
    project: null,
    environmentLabel: "Cachy Desktop",
    environmentIcon: null,
    providerInstanceId: "claude",
    driverKind: "claudeAgent",
    model: "Opus 5.6",
    branch: null,
    state: "race",
    since: 0,
    line: null,
    pinned: false,
    unread: false,
    snoozedUntil: null,
    parentKey: null,
    groupId: "race-1",
    groupKind: "race",
    groupTitle: null,
    changes: { files: null, additions: null, deletions: null },
    pullRequest: null,
    lastError: null,
    prompt: null,
    raceId: "race-1",
    won: false,
    afterKeys: [],
    tests: null,
    workedFor: null,
    startedAt: null,
    endedAt: null,
    outcome: null,
    tokens: null,
    artifactCount: null,
    updatedAt: null,
    say: null,
    messages: [],
    planSteps: null,
    files: [],
    finishLine: null,
    ...overrides,
  };
}

describe("places", () => {
  it("normalizes curly/straight apostrophes, case, and spaces", () => {
    expect(placeOfMachine("cachy  desktop")).toBe("Camp Half-Blood");
    expect(placeOfMachine("Dern\u2019s MacBook Pro")).toBe("Argo II");
    expect(placeOfMachine("dern's   macbook pro")).toBe("Argo II");
    expect(placeOfMachine("Dern\u2019s Server")).toBe("Brooklyn House");
    expect(placeOfMachine("dern's server")).toBe("Brooklyn House");
    expect(placeOfMachine("Build Box", { os: "windows" })).toBe("Camp Jupiter");
    expect(placeOfMachine("My Windows PC")).toBe("Camp Jupiter");
    expect(placeOfMachine("Unknown Box")).toBeNull();
  });

  it("keeps the real machine name beside the place name", () => {
    expect(machineLabelWithPlace("Dern\u2019s MacBook Pro")).toBe(
      "Argo II (Dern\u2019s MacBook Pro)",
    );
    expect(machineLabelWithPlace("Unknown Box")).toBe("Unknown Box");
  });
});

describe("mist", () => {
  it("orders runs stably by raceId+threadKey hash", () => {
    const runs = [makeRun("alpha"), makeRun("beta"), makeRun("gamma")];
    const first = orderRaceRuns(runs, "race-1").map((run) => run.key);
    const second = orderRaceRuns([...runs].toReversed(), "race-1").map((run) => run.key);
    expect(first).toEqual(second);
    expect(raceRunName(0)).toBe("Run A");
  });

  it("hides model and driver names from race titles", () => {
    const runs = [makeRun("a", { driverKind: "claudeAgent", model: "claude-opus-5-6" })];
    expect(maskMistText("Weather menu (Claude claude-opus-5-6)", runs, [])).toBe("Weather menu");
  });

  it("turns Mist on until a winner is picked and respects manual toggles", () => {
    expect(isMistActive("race-1", [makeRun("a"), makeRun("b")], {})).toBe(true);
    expect(isMistActive("race-1", [makeRun("a", { won: true }), makeRun("b")], {})).toBe(false);
    expect(isMistActive("race-1", [makeRun("a"), makeRun("b")], { "race-1": false })).toBe(false);
  });

  it("keeps run order and Mist override stable when a race moves cabins", () => {
    expect(canonicalRaceId("race-cabin_aphrodite-abc-123")).toBe("race-abc-123");
    expect(canonicalRaceId("race-cabin_anubis-abc-123")).toBe("race-abc-123");
    expect(canonicalRaceId("race-abc-123")).toBe("race-abc-123");
    const runs = [makeRun("alpha"), makeRun("beta"), makeRun("gamma")];
    const before = orderRaceRuns(runs, "race-cabin_aphrodite-abc").map((run) => run.key);
    const after = orderRaceRuns(runs, "race-cabin_anubis-abc").map((run) => run.key);
    const unowned = orderRaceRuns(runs, "race-abc").map((run) => run.key);
    expect(before).toEqual(after);
    expect(after).toEqual(unowned);
    expect(isMistActive("race-cabin_anubis-abc", runs, { "race-abc": false })).toBe(false);
    expect(isMistActive("race-cabin_anubis-abc", runs, { "race-cabin_anubis-abc": false })).toBe(
      false,
    );
  });
});

describe("parseCabinRuleLines", () => {
  it("extracts rule text without headings or blank lines", () => {
    expect(
      parseCabinRuleLines("# Aphrodite\n\n- Animate every state\n1. Use live components\n"),
    ).toEqual(["Animate every state", "Use live components"]);
  });
});
