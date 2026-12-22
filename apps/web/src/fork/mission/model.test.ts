import { describe, expect, it } from "vite-plus/test";

import {
  agentRounds,
  agentSteps,
  agoLabel,
  enabledMissionHarnesses,
  groupMissionHarnesses,
  buildMissionFamilies,
  buildMissionFamily,
  changeTotal,
  cleanSummaryText,
  clockLabel,
  EMPTY_MISSION_FILTERS,
  familyTitle,
  filterMissionFamilies,
  flowFamilies,
  formatChangeDelta,
  frontKeyOf,
  groupMissionFamilies,
  isFamilyWorking,
  leadKeys,
  leadOfThread,
  matchesMissionAge,
  missionBucket,
  missionHarnessKey,
  missionStateLabel,
  missionStateMeta,
  missionStateTone,
  missionThreadBucket,
  missionThreadKey,
  MISSION_DAY_MS,
  MISSION_STATE_META,
  pluralize,
  reportedCount,
  type MissionFilters,
  type MissionThread,
} from "./model";

function makeThread(id: string, overrides: Partial<MissionThread> = {}): MissionThread {
  const environmentId = overrides.environmentId ?? "Desktop";
  const key = overrides.key ?? missionThreadKey(environmentId, id);
  return {
    key,
    environmentId,
    threadId: id,
    title: `Thread ${id}`,
    project: { id: "t3code", name: "T3 Code" },
    environmentLabel: "Desktop",
    environmentIcon: null,
    groupTitle: null,
    providerInstanceId: "claude",
    driverKind: "claudeAgent",
    model: "Opus 5.5",
    branch: `branch-${id}`,
    state: "done",
    since: 800_000,
    line: `line ${id}`,
    pinned: false,
    unread: false,
    snoozedUntil: null,
    parentKey: null,
    groupId: null,
    groupKind: null,
    changes: { files: 1, additions: 4, deletions: 2 },
    pullRequest: null,
    lastError: null,
    prompt: `Prompt ${id}. Second sentence.`,
    raceId: null,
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

function makeMap(threads: readonly MissionThread[]): ReadonlyMap<string, MissionThread> {
  return new Map(threads.map((thread) => [thread.key, thread]));
}

function futureIso(now: number, offsetMs = 60 * 60_000): string {
  return new Date(now + offsetMs).toISOString();
}

describe("missionThreadKey", () => {
  it("keys threads by both environment and thread", () => {
    expect(missionThreadKey("Desktop", "weather")).toBe("Desktop:weather");
    expect(missionThreadKey("Laptop", "weather")).not.toBe(missionThreadKey("Desktop", "weather"));
  });

  it("hides disabled and removed harnesses while keeping enabled offline accounts", () => {
    const offline = { enabled: true, removed: false, available: false };
    expect(
      enabledMissionHarnesses([
        offline,
        { ...offline, enabled: false },
        { ...offline, removed: true },
      ]),
    ).toEqual([offline]);
  });
  it("shows a harness once when several machines run it, and keeps two accounts apart", () => {
    const claude = { driverKind: "claudeAgent", label: "Claude" };
    const groups = groupMissionHarnesses([
      { id: "Desktop:claude", ...claude },
      { id: "Desktop:work", ...claude, label: "Claude (work)" },
      { id: "Laptop:claude", ...claude },
    ]);
    expect(groups.map((group) => group.ids)).toEqual([
      ["Desktop:claude", "Laptop:claude"],
      ["Desktop:work"],
    ]);
  });
  it("keys harnesses by environment and provider", () => {
    expect(missionHarnessKey("Desktop", "claude")).toBe("Desktop:claude");
    expect(missionHarnessKey("Laptop", "claude")).not.toBe(missionHarnessKey("Desktop", "claude"));
  });
});

describe("mission states", () => {
  it("copies labels, tones and icons from the mockup and assigns buckets", () => {
    expect(missionStateLabel("ask")).toBe("Your call");
    expect(missionStateLabel("permit")).toBe("Permission");
    expect(missionStateLabel("plan")).toBe("Plan ready");
    expect(missionStateLabel("race")).toBe("Pick one");
    expect(missionStateMeta("failed")).toEqual({
      tone: "bad",
      label: "Failed",
      icon: "triangle-alert",
      bucket: "you",
    });
    expect(missionStateMeta("pr").icon).toBe("git-pull-request");
    expect(missionStateTone("running")).toBe("info");
    expect(MISSION_STATE_META.stale.tone).toBe("mut");
    expect(missionBucket("ask")).toBe("you");
    expect(missionBucket("done")).toBe("res");
    expect(missionBucket("running")).toBe("run");
    expect(missionBucket("ci")).toBe("wait");
    expect(missionBucket("stale")).toBe("wait");
    expect(missionBucket("settled")).toBe("set");
  });

  it("puts an active snooze in the snooze bucket and lets an expired one through", () => {
    const now = 840_000;
    expect(missionThreadBucket(makeThread("a"), now)).toBe("res");
    expect(missionThreadBucket(makeThread("a", { snoozedUntil: futureIso(now) }), now)).toBe(
      "snooze",
    );
    expect(
      missionThreadBucket(makeThread("a", { snoozedUntil: futureIso(now, -60_000) }), now),
    ).toBe("res");
  });
});

describe("families", () => {
  it("resolves the lead through parent chains and collects all descendants", () => {
    const parent = makeThread("parent", { state: "dep", since: 820_000 });
    const child = makeThread("child", {
      parentKey: parent.key,
      state: "permit",
      since: 821_000,
    });
    const grandchild = makeThread("grandchild", {
      parentKey: child.key,
      state: "running",
      since: 822_000,
    });
    const other = makeThread("other");
    const threads = makeMap([parent, child, grandchild, other]);

    expect(leadOfThread(threads, grandchild.key)).toBe(parent.key);
    expect(leadOfThread(threads, other.key)).toBe(other.key);
    expect(leadKeys(threads)).toEqual([parent.key, other.key]);
    const family = buildMissionFamily(threads, parent.key);
    expect(family?.members).toEqual([parent.key, child.key, grandchild.key]);
    expect(family?.kind).toBe("agents");
    expect(family?.front).toBe(child.key);
    expect(frontKeyOf(threads, parent.key)).toBe(child.key);
  });

  it("picks the thread needing attention as the family front", () => {
    const parent = makeThread("parent", { state: "dep", line: "Waiting on Verify" });
    const settledChild = makeThread("settled", {
      parentKey: parent.key,
      state: "settled",
    });
    const waitingChild = makeThread("waiting", {
      parentKey: parent.key,
      state: "ask",
    });
    const runningChild = makeThread("running", {
      parentKey: parent.key,
      state: "running",
    });
    const threads = makeMap([parent, settledChild, waitingChild, runningChild]);
    const family = buildMissionFamily(threads, parent.key);
    expect(family?.front).toBe(waitingChild.key);
    expect(family?.bucket).toBe("you");
    expect(isFamilyWorking(threads, family!)).toBe(false);
  });

  it("keeps a waiting parent on the parent while an agent runs", () => {
    const parent = makeThread("parent", { state: "dep", line: "Waiting on Verify" });
    const child = makeThread("child", { parentKey: parent.key, state: "running" });
    const threads = makeMap([parent, child]);
    const family = buildMissionFamily(threads, parent.key);
    expect(family?.front).toBe(parent.key);
    expect(family?.working).toBe(true);
    expect(family?.bucket).toBe("run");
    expect(family?.statusTone).toBe("info");
    expect(family?.statusLabel).toBe("Working");
  });

  it("puts a waiting child in front even when the lead is done", () => {
    const parent = makeThread("parent", { state: "done" });
    const child = makeThread("child", { parentKey: parent.key, state: "ask" });
    const threads = makeMap([parent, child]);
    const family = buildMissionFamily(threads, parent.key);
    expect(family?.front).toBe(child.key);
    expect(family?.bucket).toBe("you");
    expect(family?.statusLabel).toBe("Your call");
    expect(family?.statusTone).toBe("warn");
  });

  it('shows "needs you" when two or more members need you', () => {
    const parent = makeThread("parent", { state: "dep" });
    const first = makeThread("first", { parentKey: parent.key, state: "ask" });
    const second = makeThread("second", { parentKey: parent.key, state: "permit" });
    const threads = makeMap([parent, first, second]);
    const family = buildMissionFamily(threads, parent.key);
    expect(family?.statusLabel).toBe("2 need you");
    expect(family?.statusTone).toBe("warn");
    expect(family?.needYouCount).toBe(2);
  });

  it("puts a snoozed family in the snooze bucket", () => {
    const now = 840_000;
    const lead = makeThread("lead", { state: "ask", snoozedUntil: futureIso(now) });
    const threads = makeMap([lead]);
    const family = buildMissionFamily(threads, lead.key, now);
    expect(family?.bucket).toBe("snooze");
    expect(family?.front).toBe(lead.key);
    const expired = buildMissionFamily(
      makeMap([makeThread("lead", { state: "ask", snoozedUntil: futureIso(now, -60_000) })]),
      lead.key,
      now,
    );
    expect(expired?.bucket).toBe("you");
  });

  it("prefers the winning run or the first run as race lead and titles from the prompt", () => {
    const prompt = "Try a night scene for Meridian. Keep the weather easy to read.";
    const first = makeThread("aurora", {
      raceId: "r1",
      state: "race",
      prompt,
      title: "Night scenes, clear sky",
    });
    const second = makeThread("snow", {
      raceId: "r1",
      state: "race",
      prompt,
      title: "Night scenes, snowfall",
      won: true,
    });
    const threads = makeMap([first, second]);
    expect(leadOfThread(threads, first.key)).toBe(second.key);
    expect(leadKeys(threads)).toEqual([second.key]);
    const family = buildMissionFamily(threads, second.key);
    expect(family?.kind).toBe("race");
    expect(family?.members).toEqual([first.key, second.key]);
    expect(familyTitle(threads, second.key)).toBe("Night scenes, snowfall");
    const single = makeMap([first]);
    expect(leadOfThread(single, first.key)).toBe(first.key);
    expect(familyTitle(single, first.key)).toBe("Try a night scene for Meridian");
    const titled = makeMap([
      makeThread("grouped", {
        raceId: "r2",
        state: "race",
        prompt,
        groupTitle: "Weather scenes",
      }),
    ]);
    expect(familyTitle(titled, missionThreadKey("Desktop", "grouped"))).toBe("Weather scenes");
    expect(
      familyTitle(
        makeMap([first, makeThread("other", { raceId: "r1", state: "race", prompt: "Other." })]),
        first.key,
      ),
    ).toBe("Night scenes, clear sky");
  });

  it("selects a running race run as the front, else the first race run", () => {
    const first = makeThread("a", { raceId: "r1", state: "race" });
    const second = makeThread("b", { raceId: "r1", state: "running" });
    const threads = makeMap([first, second]);
    const family = buildMissionFamily(threads, first.key);
    expect(family?.front).toBe(second.key);
    expect(family?.bucket).toBe("run");
    expect(family?.statusLabel).toBe("Working");
    const onlyRace = buildMissionFamily(makeMap([first]), first.key);
    expect(onlyRace?.front).toBe(first.key);
    expect(onlyRace?.kind).toBe("single");
    expect(onlyRace?.statusLabel).toBe("Pick one");
  });

  it("includes a race run's descendants in the race family", () => {
    const run = makeThread("run", { raceId: "r1", state: "race" });
    const child = makeThread("child", {
      raceId: "r1",
      parentKey: run.key,
      state: "permit",
    });
    const threads = makeMap([run, child]);
    expect(leadOfThread(threads, child.key)).toBe(run.key);
    const family = buildMissionFamily(threads, run.key);
    expect(family?.members).toEqual([run.key, child.key]);
    expect(family?.front).toBe(child.key);
    expect(family?.bucket).toBe("you");
  });
});

describe("filters", () => {
  const now = 10 * MISSION_DAY_MS;
  const active = makeThread("active", { state: "ask", since: now - 5 * 60_000 });
  const recentSettled = makeThread("recent", { state: "settled", since: now - 60_000 });
  const oldSettled = makeThread("old", { state: "settled", since: now - 10 * MISSION_DAY_MS });
  const snoozed = makeThread("snoozed", {
    state: "ask",
    since: now - 2 * 60_000,
    snoozedUntil: futureIso(now),
  });
  const pinnedFinished = makeThread("pinned", {
    environmentId: "Laptop",
    state: "done",
    pinned: true,
    since: now - 2 * MISSION_DAY_MS,
    providerInstanceId: "codex",
    environmentLabel: "Laptop",
    project: { id: "atlas", name: "Atlas" },
    model: "GPT-6.3 Astra",
    title: "Night scenes",
  });
  const threads = makeMap([active, recentSettled, oldSettled, snoozed, pinnedFinished]);
  const families = buildMissionFamilies(threads, { now });

  const filters = (patch: Partial<MissionFilters>): MissionFilters => ({
    ...EMPTY_MISSION_FILTERS,
    ...patch,
  });

  it("hides old settled and snoozed families from the default view", () => {
    const visible = flowFamilies(threads, filters({}), { now }, families);
    expect(visible.map((family) => family.lead)).toEqual([
      pinnedFinished.key,
      active.key,
      recentSettled.key,
    ]);
  });

  it("shows settled only when asked and snoozed under the snooze filter", () => {
    const settled = filterMissionFamilies(threads, families, filters({ status: "set" }), { now });
    expect(settled.map((family) => family.lead).sort()).toEqual(
      [oldSettled.key, recentSettled.key].sort(),
    );
    const snoozedFamilies = filterMissionFamilies(
      threads,
      families,
      filters({ status: "snooze" }),
      { now },
    );
    expect(snoozedFamilies.map((family) => family.lead)).toEqual([snoozed.key]);
  });

  it("filters by harness, machine, query and age", () => {
    const byHarness = filterMissionFamilies(
      threads,
      families,
      filters({ status: "all", harnessIds: [missionHarnessKey("Laptop", "codex")] }),
      { now },
    );
    expect(byHarness.map((family) => family.lead)).toEqual([pinnedFinished.key]);

    const byMachine = filterMissionFamilies(threads, families, filters({ environment: "Laptop" }), {
      now,
    });
    expect(byMachine.map((family) => family.lead)).toEqual([pinnedFinished.key]);

    const byQuery = filterMissionFamilies(threads, families, filters({ query: "astra" }), { now });
    expect(byQuery.map((family) => family.lead)).toEqual([pinnedFinished.key]);

    const byTitleQuery = filterMissionFamilies(
      threads,
      families,
      filters({ query: "night scenes" }),
      { now },
    );
    expect(byTitleQuery.map((family) => family.lead)).toEqual([pinnedFinished.key]);

    expect(matchesMissionAge("today", now - 10 * 60_000, now)).toBe(true);
    expect(matchesMissionAge("today", now - 2 * MISSION_DAY_MS, now)).toBe(false);
    expect(matchesMissionAge("week", now - 2 * MISSION_DAY_MS, now)).toBe(true);
    expect(matchesMissionAge("older", now - 8 * MISSION_DAY_MS, now)).toBe(true);
    const oldFamilies = filterMissionFamilies(
      threads,
      families,
      filters({ status: "set", age: "today" }),
      { now },
    );
    expect(oldFamilies.map((family) => family.lead)).toEqual([recentSettled.key]);
  });

  it("matches a family when any member uses the selected harness", () => {
    const parent = makeThread("parent", { state: "dep", providerInstanceId: "claude" });
    const child = makeThread("child", {
      parentKey: parent.key,
      state: "running",
      providerInstanceId: "codex",
    });
    const map = makeMap([parent, child]);
    const families = buildMissionFamilies(map);
    const matched = filterMissionFamilies(
      map,
      families,
      filters({ harnessIds: [missionHarnessKey("Desktop", "codex")] }),
      { now: 840_000, harnessLabels: new Map([[missionHarnessKey("Desktop", "codex"), "Codex"]]) },
    );
    expect(matched).toHaveLength(1);
    expect(matched[0]?.lead).toBe(parent.key);
  });
});

describe("grouping", () => {
  const now = 10 * MISSION_DAY_MS;
  const atlas = makeThread("atlas", {
    environmentId: "Laptop",
    state: "done",
    since: now - 60_000,
    project: { id: "atlas", name: "Atlas" },
    environmentLabel: "Laptop",
  });
  const server = makeThread("server", {
    state: "done",
    since: now - 3 * MISSION_DAY_MS,
    project: { id: "server", name: "Server" },
    environmentLabel: "Desktop",
    providerInstanceId: "codex",
  });
  const raceA = makeThread("race-a", {
    raceId: "r1",
    state: "race",
    since: now - 60_000,
    project: { id: "t3code", name: "T3 Code" },
  });
  const raceB = makeThread("race-b", {
    raceId: "r1",
    state: "race",
    since: now - 60_000,
    project: { id: "t3code", name: "T3 Code" },
    providerInstanceId: "codex",
  });
  const threads = makeMap([atlas, server, raceA, raceB]);
  const families = buildMissionFamilies(threads, { now });

  it("groups by project in the provided order", () => {
    const groups = groupMissionFamilies(threads, families, "project", {
      now,
      projectOrder: ["server", "atlas", "t3code"],
    });
    expect(groups.map((group) => group.label)).toEqual(["Server", "Atlas", "T3 Code"]);
    expect(groups[2]?.families).toHaveLength(1);
  });

  it("groups by status in bucket order", () => {
    const groups = groupMissionFamilies(threads, families, "status", { now });
    expect(groups.map((group) => group.id)).toEqual(["you", "res"]);
    expect(groups[0]?.families[0]?.kind).toBe("race");
  });

  it("groups by harness and puts race families under Races", () => {
    const claudeKey = missionHarnessKey("Laptop", "claude");
    const codexKey = missionHarnessKey("Desktop", "codex");
    const groups = groupMissionFamilies(threads, families, "harness", {
      now,
      harnessOrder: [claudeKey, codexKey],
      harnessLabels: new Map([
        [claudeKey, "Claude"],
        [codexKey, "Codex"],
      ]),
    });
    expect(groups.map((group) => group.label)).toEqual(["Claude", "Codex", "Races"]);
    expect(groups[2]?.id).toBe("races");
    expect(groups[2]?.families.every((family) => family.kind === "race")).toBe(true);
  });

  it("groups by machine and by age", () => {
    const machineGroups = groupMissionFamilies(threads, families, "machine", {
      now,
      environmentOrder: ["Desktop", "Laptop"],
    });
    expect(machineGroups.map((group) => group.label)).toEqual(["Desktop", "Laptop"]);
    const ageGroups = groupMissionFamilies(threads, families, "age", { now });
    expect(ageGroups.map((group) => group.id)).toEqual(["today", "week"]);
  });

  it("defaults to cabin grouping in GOD_IDS order and hides empty cabins", () => {
    expect(EMPTY_MISSION_FILTERS.groupBy).toBe("cabin");
    const ui = makeThread("ui", { groupId: "cabin-aphrodite", state: "done" });
    const unclaimed = makeThread("unclaimed", { groupId: null, state: "done" });
    const plain = makeThread("plain", { groupId: "sprint-1", state: "done" });
    const cabinRace = makeThread("cabin-race", {
      groupId: "race-cabin_anubis-r2",
      raceId: "race-cabin_anubis-r2",
      state: "race",
    });
    const map = makeMap([ui, unclaimed, plain, cabinRace]);
    const groups = groupMissionFamilies(map, buildMissionFamilies(map, { now }), "cabin", { now });
    expect(groups.map((group) => group.id)).toEqual(["aphrodite", "anubis", "hermes"]);
    expect(groups[0]?.label).toBe("Aphrodite");
    expect(groups[2]?.families.map((family) => family.lead)).toEqual([unclaimed.key, plain.key]);
  });

  it("puts pinned threads first inside each cabin group", () => {
    const first = makeThread("first", { groupId: "cabin-anubis", pinned: false });
    const pinned = makeThread("pinned", { groupId: "cabin-anubis", pinned: true });
    const map = makeMap([first, pinned]);
    const groups = groupMissionFamilies(map, buildMissionFamilies(map, { now }), "cabin", { now });
    expect(groups[0]?.families.map((family) => family.lead)).toEqual([pinned.key, first.key]);
  });
});

describe("null data stays null", () => {
  const sparse = makeThread("sparse", {
    title: "Sparse thread",
    project: null,
    environmentLabel: "Desktop",
    model: null,
    branch: null,
    line: null,
    prompt: null,
    changes: { files: null, additions: null, deletions: null },
    pullRequest: null,
    lastError: null,
    tests: null,
    workedFor: null,
    startedAt: null,
    endedAt: null,
    outcome: null,
    tokens: null,
    artifactCount: null,
    updatedAt: null,
    say: null,
    planSteps: null,
  });
  const threads = makeMap([sparse]);
  const families = buildMissionFamilies(threads);

  it("keeps missing fields null instead of turning them into zero", () => {
    expect(sparse.project).toBeNull();
    expect(sparse.model).toBeNull();
    expect(sparse.line).toBeNull();
    expect(sparse.changes).toEqual({ files: null, additions: null, deletions: null });
    expect(sparse.artifactCount).toBeNull();
    expect(sparse.tokens).toBeNull();
    expect(sparse.lastError).toBeNull();
    expect(changeTotal(sparse.changes, "files")).toBeNull();
    expect(changeTotal(sparse.changes, "additions")).toBeNull();
    expect(formatChangeDelta(null, "add")).toBeNull();
    expect(formatChangeDelta(undefined, "del")).toBeNull();
    expect(reportedCount(null)).toBe("Not reported");
    expect(reportedCount(0)).toBe("0");
    expect(cleanSummaryText("Summary\n| Step | Tool |\n| --- | --- |\n| 1 | edit |\nDone.")).toBe(
      "Summary Done.",
    );
    expect(cleanSummaryText("| A | B |\n| --- | --- |")).toBeNull();
    expect(families).toHaveLength(1);
    expect(families[0]?.bucket).toBe("res");
  });

  it("does not invent a project group name for a missing project", () => {
    const groups = groupMissionFamilies(threads, families, "project", { now: 840_000 });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.label).toBe("Not reported");
  });

  it("keeps an empty query and no filters inclusive on sparse data", () => {
    const matched = filterMissionFamilies(threads, families, EMPTY_MISSION_FILTERS, {
      now: 840_000,
    });
    expect(matched).toHaveLength(1);
    expect(matched[0]?.lead).toBe(sparse.key);
  });
});

describe("labels and formatting", () => {
  it("formats local clock, age and plurals from epoch milliseconds", () => {
    expect(clockLabel(new Date(2026, 11, 18, 13, 57).getTime())).toBe("1:57");
    expect(clockLabel(new Date(2026, 11, 18, 0, 0).getTime())).toBe("12:00");
    expect(clockLabel("not-a-date")).toBe("");
    expect(agoLabel(840_000 - 10 * 60_000, 840_000)).toBe("10m");
    expect(agoLabel(840_000 - 60 * 60_000, 840_000)).toBe("1h");
    expect(agoLabel(840_000 - 2 * MISSION_DAY_MS, 840_000)).toBe("2d");
    expect(agoLabel(840_000, 840_000)).toBe("now");
    expect(pluralize(1, "run")).toBe("1 run");
    expect(pluralize(3, "run")).toBe("3 runs");
  });

  it("returns no family for an unknown thread", () => {
    expect(leadOfThread(new Map(), "missing")).toBeNull();
    expect(buildMissionFamily(new Map(), "missing")).toBeNull();
    expect(frontKeyOf(new Map(), "missing")).toBeNull();
  });
});

describe("agentSteps", () => {
  const ids = (agents: readonly [string, number | null, number | null][]) =>
    agentSteps(agents.map(([id, startedAt, endedAt]) => ({ id, startedAt, endedAt }))).map((step) =>
      step.map((agent) => agent.id),
    );

  it("puts side-by-side agents in one step and later agents in the next", () => {
    expect(
      ids([
        ["review", 30, 40],
        ["b", 11, 25],
        ["a", 10, 20],
        ["base", 0, 9],
      ]),
    ).toEqual([["base"], ["a", "b"], ["review"]]);
  });

  it("starts a step after the first report even while another agent still runs", () => {
    expect(
      ids([
        ["long", 0, null],
        ["short", 1, 5],
        ["review", 6, 8],
        ["queued", null, null],
        ["queued-2", null, null],
      ]),
    ).toEqual([["long", "short"], ["review"], ["queued", "queued-2"]]);
  });
});

describe("agentRounds", () => {
  it("links each reviewer to the work since the last review", () => {
    const agent = (
      title: string,
      startedAt: number,
      branch: string,
      outcome: MissionThread["outcome"] = "done",
    ) => makeThread(title, { title, startedAt, endedAt: startedAt + 5, branch, outcome });
    const rounds = agentRounds(
      [
        agent("Base", 0, "mission/base", "stopped"),
        agent("Base again", 10, "mission/base"),
        agent("Gate review", 20, "main"),
        agent("Review fixes", 30, "main"),
        agent("Base: recheck", 40, "main"),
        agent("Part 3: Review", 50, "mission/review"),
        agent("Part 4: Race", 51, "mission/race"),
        agent("Combined review", 60, "main"),
        agent("Polish", 70, "mission/polish"),
      ],
      "main",
    );
    expect(
      rounds.map((round) => [
        round.steps.map((step) => step.map((item) => item.title)),
        round.reviewers.map((item) => item.title),
      ]),
    ).toEqual([
      [[["Base"]], []],
      [[["Base again"]], ["Gate review"]],
      [[["Review fixes"]], ["Base: recheck"]],
      [[["Part 3: Review", "Part 4: Race"]], ["Combined review"]],
      [[["Polish"]], []],
    ]);
    expect(rounds.map((round) => round.followsReview)).toEqual([false, false, true, false, false]);
  });
});
