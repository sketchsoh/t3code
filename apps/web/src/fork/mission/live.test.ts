import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { EnvironmentThreadShell as RuntimeThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import {
  buildLiveSnapshot,
  canSettleReviewThread,
  createLiveEngineLifecycle,
  formatTimelinePromptTitle,
  isSettledChild,
  liveAllowWithRequest,
  livePickRaceWithPorts,
  permissionScopeLabel,
  resolveFamilyActionKeys,
  resolveLiveModelSelection,
  resolveRaceFollowUpRuns,
  resolveRecordedWinner,
  validateUserInputAnswers,
  normalizeRaceGroupName,
  resolveLiveRaceLaunchPlan,
  liveRestoreCheckpointWithPorts,
  missionEventsEqual,
  type LiveSnapshotInput,
} from "./liveCore";
import {
  isOneTimeApproval,
  missionActionFailure,
  missionActionSuccess,
  type MissionPendingPermit,
} from "./source";
import { missionThreadKey, type MissionFamily } from "./model";

const NOW = 1_800_000_000_000;
const ISO = new Date(NOW).toISOString();

type ShellPatch = Readonly<Record<string, unknown>>;

function shell(environmentId: string, id: string, patch: ShellPatch = {}): RuntimeThreadShell {
  const base = {
    environmentId,
    id,
    projectId: "project",
    title: `Thread ${id}`,
    providerInstanceId: "claude",
    modelSelection: { instanceId: "claude", model: "Opus 5.5" },
    runtimeMode: "approval-required",
    interactionMode: "default",
    branch: "main",
    worktreePath: null,
    lineage: {
      workflowStep: false,
      sideChat: false,
      relationshipToParent: null,
      parentThreadId: null,
    },
    forkedFrom: null,
    linkOrigin: null,
    delegatedFrom: null,
    handoff: null,
    workflowRun: null,
    activeProviderThreadId: null,
    latestRun: null,
    runtime: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [],
    goal: null,
    itemCount: 0,
    visibleItemCount: 0,
    createdAt: ISO,
    updatedAt: ISO,
    archivedAt: null,
    deletedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    group: null,
    pullRequests: [],
    linkedPullRequest: null,
    branchPullRequest: null,
    lastVisitedAt: null,
    source: {},
  };
  return { ...base, ...patch } as unknown as RuntimeThreadShell;
}

function provider(
  environmentId: string,
  instanceId = "claude",
  models: ReadonlyArray<{ readonly slug: string; readonly name: string }> = [
    { slug: "claude-opus-5-5", name: "Opus 5.5" },
  ],
): ServerProvider {
  return {
    instanceId,
    driver: "claudeAgent",
    displayName: "Claude",
    enabled: true,
    installed: true,
    availability: "available",
    models,
    usageLimits: null,
    accentColor: null,
    iconUrl: null,
  } as unknown as ServerProvider;
}

function input(
  shells: readonly RuntimeThreadShell[],
  options: {
    readonly providersByEnv?: ReadonlyMap<string, readonly ServerProvider[]>;
  } = {},
): LiveSnapshotInput {
  const environments = new Set(shells.map((candidate) => String(candidate.environmentId)));
  const presentations = new Map(
    Array.from(environments, (environmentId) => [
      environmentId,
      { label: environmentId, connectionPhase: "online", machineIcon: "monitor" },
    ]),
  );
  return {
    shells,
    providersByEnv:
      options.providersByEnv ??
      new Map(
        Array.from(environments, (environmentId) => [environmentId, [provider(environmentId)]]),
      ),
    presentations,
    projectNames: new Map(),
    localVisitedByKey: new Map(),
    now: NOW,
  };
}

describe("live mission adapter", () => {
  it("keeps every untouched thread, family and harness reference when one shell changes", () => {
    const alpha = shell("Desktop", "alpha", { title: "Alpha" });
    const alphaKey = missionThreadKey("Desktop", "alpha");
    const beta = shell("Desktop", "beta", { title: "Beta" });
    const betaKey = missionThreadKey("Desktop", "beta");
    const first = buildLiveSnapshot(input([alpha, beta]));

    const betaChanged = shell("Desktop", "beta", { title: "Beta renamed" });
    const second = buildLiveSnapshot(input([alpha, betaChanged]), first);

    expect(second.threads.get(betaKey)).not.toBe(first.threads.get(betaKey));
    expect(second.threads.get(alphaKey)).toBe(first.threads.get(alphaKey));
    expect(second.families.find((family) => family.lead === alphaKey)).toBe(
      first.families.find((family) => family.lead === alphaKey),
    );
    expect(second.families.find((family) => family.lead === betaKey)).not.toBe(
      first.families.find((family) => family.lead === betaKey),
    );
    expect(second.harnesses[0]).toBe(first.harnesses[0]);
  });

  it("does nothing when allow carries a stale request id", async () => {
    const pending: MissionPendingPermit = {
      kind: "permit",
      requestId: "permit-new",
      title: "Thread",
      summary: "Wants to run a command",
      command: "rm -rf build",
      scope: null,
      detail: "rm -rf build",
      reason: null,
      requestKind: "command",
      options: [
        { decision: "accept", label: "Allow once", scope: null, warning: null },
        { decision: "decline", label: "Refuse", scope: null, warning: null },
      ],
      responseCapability: "live",
      supportsFeedback: false,
    };
    let responded = 0;
    const result = await liveAllowWithRequest(
      {
        readPending: async () => pending,
        respondApproval: async () => {
          responded += 1;
          return missionActionSuccess();
        },
      },
      { key: "Desktop:thread", requestId: "permit-old" },
    );
    expect(isOneTimeApproval(pending)).toBe(true);
    expect(isOneTimeApproval({ ...pending, command: null, detail: null })).toBe(false);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/no longer waiting/);
    expect(responded).toBe(0);
  });

  it("puts a child's permission request in front even when the lead is done", () => {
    const parent = shell("Desktop", "parent");
    const child = shell("Desktop", "child", {
      lineage: {
        workflowStep: false,
        sideChat: false,
        relationshipToParent: "subagent",
        parentThreadId: "parent",
      },
      hasPendingApprovals: true,
    });
    const snapshot = buildLiveSnapshot(input([parent, child]));
    const family = snapshot.families.find(
      (candidate) => candidate.lead === missionThreadKey("Desktop", "parent"),
    );
    expect(family?.front).toBe(missionThreadKey("Desktop", "child"));
    expect(family?.bucket).toBe("you");
    expect(family?.statusLabel).toBe("Permission");
    expect(snapshot.threads.get(missionThreadKey("Desktop", "parent"))?.state).toBe("dep");
  });

  it("does not call a running race Pick one", () => {
    const group = { id: "race-r1", name: "Night scene" };
    const first = shell("Desktop", "run-a", {
      group,
      runtime: { status: "running" },
    });
    const second = shell("Desktop", "run-b", {
      group,
      runtime: { status: "running" },
    });
    const snapshot = buildLiveSnapshot(input([first, second]));
    const family = snapshot.families.find((candidate) => candidate.kind === "race");
    expect(family?.statusLabel).toBe("Working");
    expect(family?.bucket).toBe("run");
    expect(snapshot.threads.get(missionThreadKey("Desktop", "run-a"))?.state).toBe("running");
    expect(snapshot.threads.get(missionThreadKey("Desktop", "run-b"))?.state).toBe("running");

    const done = buildLiveSnapshot(
      input([
        shell("Desktop", "done-a", {
          group,
          latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
        }),
        shell("Desktop", "done-b", {
          group,
          latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
        }),
      ]),
    );
    const doneFamily = done.families.find((candidate) => candidate.kind === "race");
    expect(doneFamily?.statusLabel).toBe("Pick one");
    expect(done.threads.get(missionThreadKey("Desktop", "done-a"))?.state).toBe("race");
    expect(done.threads.get(missionThreadKey("Desktop", "done-b"))?.state).toBe("race");
  });

  it("messages the winner before settling and keeps undo when a settle fails", async () => {
    const group = { id: "race-r2", name: "Race" };
    const shells = [
      shell("Desktop", "winner", { group }),
      shell("Desktop", "second", { group }),
      shell("Desktop", "third", { group }),
    ];
    const snapshot = buildLiveSnapshot(input(shells));
    const winnerKey = missionThreadKey("Desktop", "winner");
    const secondKey = missionThreadKey("Desktop", "second");
    const thirdKey = missionThreadKey("Desktop", "third");
    const family = snapshot.families.find(
      (candidate): candidate is MissionFamily =>
        candidate.kind === "race" && candidate.members.includes(winnerKey),
    );
    expect(family).toBeDefined();
    const calls: string[] = [];
    const result = await livePickRaceWithPorts(
      {
        getFamilyForThread: () => family ?? null,
        getThread: (key) => snapshot.threads.get(key) ?? null,
        message: async (key) => {
          calls.push(`message:${key}`);
          return missionActionSuccess();
        },
        settle: async (key) => {
          calls.push(`settle:${key}`);
          return key === secondKey
            ? missionActionSuccess()
            : missionActionFailure(`Could not settle ${key}`);
        },
        unsettle: async (key) => {
          calls.push(`unsettle:${key}`);
          return missionActionSuccess();
        },
      },
      winnerKey,
    );
    expect(calls[0]).toBe(`message:${winnerKey}`);
    expect(calls.slice(1)).toEqual([`settle:${secondKey}`, `settle:${thirdKey}`]);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/could not be settled/);
    expect(result.hasUndo).toBe(true);
    expect(result.undo).not.toBeNull();
    await expect(result.runUndo()).resolves.toBe(true);
    expect(calls.at(-1)).toBe(`unsettle:${secondKey}`);
  });

  it("keeps Claude harnesses from two machines as separate entries", () => {
    const providersByEnv = new Map<string, readonly ServerProvider[]>([
      ["Desktop", [provider("Desktop")]],
      ["Laptop", [provider("Laptop")]],
    ]);
    const snapshot = buildLiveSnapshot(input([], { providersByEnv }));
    expect(snapshot.harnesses).toHaveLength(2);
    expect(snapshot.harnesses.map((harness) => harness.id)).toEqual([
      "Desktop:claude",
      "Laptop:claude",
    ]);
    expect(snapshot.harnesses.map((harness) => harness.environmentLabel)).toEqual([
      "Desktop",
      "Laptop",
    ]);
    expect(snapshot.harnesses[0]).not.toBe(snapshot.harnesses[1]);
  });

  it("reuses threads, families, harnesses and snapshot when nothing relevant changed (N8)", () => {
    const resetsAt = new Date(NOW + 60 * 60_000).toISOString();
    const claudeWithLimits = {
      ...provider("Desktop"),
      usageLimits: {
        windows: [{ id: "session", label: "Session", usedPercent: 25, resetsAt }],
      },
    } as unknown as ServerProvider;
    const alpha = shell("Desktop", "alpha", {
      title: "Alpha",
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
    });
    const baseInput = input([alpha], {
      providersByEnv: new Map([["Desktop", [claudeWithLimits]]]),
    });
    const first = buildLiveSnapshot(baseInput);
    const second = buildLiveSnapshot({ ...baseInput, now: NOW + 10_000 }, first);

    expect(second.threads).toBe(first.threads);
    expect(second.families).toBe(first.families);
    expect(second.harnesses).toBe(first.harnesses);
    expect(second.harnesses[0]).toBe(first.harnesses[0]);
  });

  it("skips already settled losers during pickRace (N3)", async () => {
    const group = { id: "race-r3", name: "Race" };
    const shells = [
      shell("Desktop", "winner", {
        group,
        latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
      }),
      shell("Desktop", "open-loser", {
        group,
        latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
      }),
      shell("Desktop", "already-settled", {
        group,
        settledAt: ISO,
        settledOverride: "settled",
        latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
      }),
    ];
    const snapshot = buildLiveSnapshot(input(shells));
    const winnerKey = missionThreadKey("Desktop", "winner");
    const openLoserKey = missionThreadKey("Desktop", "open-loser");
    const settledLoserKey = missionThreadKey("Desktop", "already-settled");
    const family = snapshot.families.find(
      (candidate): candidate is MissionFamily =>
        candidate.kind === "race" && candidate.members.includes(winnerKey),
    );
    expect(family).toBeDefined();
    const settledCalls: string[] = [];
    const unsettledCalls: string[] = [];
    const result = await livePickRaceWithPorts(
      {
        getFamilyForThread: () => family ?? null,
        getThread: (key) => snapshot.threads.get(key) ?? null,
        message: async () => missionActionSuccess(),
        settle: async (key) => {
          settledCalls.push(key);
          return missionActionSuccess();
        },
        unsettle: async (key) => {
          unsettledCalls.push(key);
          return missionActionSuccess();
        },
      },
      winnerKey,
    );
    expect(settledCalls).toEqual([openLoserKey]);
    expect(settledCalls).not.toContain(settledLoserKey);
    await result.runUndo();
    expect(unsettledCalls).toEqual([openLoserKey]);
  });

  it("skips dismissed and merged pull requests when an open one exists (N12)", () => {
    const thread = shell("Desktop", "pr-thread", {
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
      pullRequests: [
        {
          number: 10,
          repository: "org/repo",
          url: "https://github.com/org/repo/pull/10",
          host: "github.com",
          source: "stack-dismissed",
          linkedAt: ISO,
          snapshot: {
            title: "Dismissed",
            state: "open",
            isDraft: false,
            checksState: "passing",
            mergeability: "mergeable",
            changedFiles: 1,
            additions: 2,
            deletions: 0,
            updatedAt: ISO,
          },
          watch: { headSha: "sha-dismissed" },
        },
        {
          number: 11,
          repository: "org/repo",
          url: "https://github.com/org/repo/pull/11",
          host: "github.com",
          source: "manual",
          linkedAt: ISO,
          snapshot: {
            title: "Merged",
            state: "merged",
            isDraft: false,
            checksState: "passing",
            mergeability: "unknown",
            changedFiles: 3,
            additions: 10,
            deletions: 5,
            updatedAt: ISO,
          },
          watch: { headSha: "sha-merged" },
        },
        {
          number: 12,
          repository: "org/repo",
          url: "https://github.com/org/repo/pull/12",
          host: "github.com",
          source: "manual",
          linkedAt: ISO,
          snapshot: {
            title: "Open PR",
            state: "open",
            isDraft: false,
            checksState: "passing",
            mergeability: "mergeable",
            changedFiles: 4,
            additions: 20,
            deletions: 2,
            updatedAt: ISO,
          },
          watch: { headSha: "sha-open" },
        },
      ],
    });
    const snapshot = buildLiveSnapshot(input([thread]));
    const built = snapshot.threads.get(missionThreadKey("Desktop", "pr-thread"));
    expect(built?.pullRequest?.number).toBe(12);
    expect(built?.pullRequest?.headSha).toBe("sha-open");
    expect(built?.changes.files).toBe(4);
    expect(built?.state).toBe("pr");
  });

  it("drops departed handoff copies when their continuation is listed (N16)", () => {
    const departed = shell("Desktop", "old-copy", {
      title: "Moved thread",
      handoff: { state: "departed", environmentId: "Laptop", threadId: "new-copy" },
    });
    const continuation = shell("Laptop", "new-copy", {
      title: "Moved thread",
    });
    const snapshot = buildLiveSnapshot(input([departed, continuation]));
    expect(snapshot.threads.has(missionThreadKey("Desktop", "old-copy"))).toBe(false);
    expect(snapshot.threads.has(missionThreadKey("Laptop", "new-copy"))).toBe(true);
  });

  it("uses completedAt for finished thread age instead of startedAt (N24)", () => {
    const startedAt = new Date(NOW - 3 * 60 * 60_000).toISOString();
    const completedAt = new Date(NOW - 60_000).toISOString();
    const finished = shell("Desktop", "finished", {
      latestRun: { status: "completed", startedAt, completedAt },
    });
    const snapshot = buildLiveSnapshot(input([finished]));
    const built = snapshot.threads.get(missionThreadKey("Desktop", "finished"));
    expect(built?.state).toBe("done");
    expect(built?.since).toBe(Date.parse(completedAt));
  });

  it("classifies a thread that never ran as stale instead of done", () => {
    const fresh = shell("Desktop", "never-ran", { latestRun: null, runtime: null });
    const snapshot = buildLiveSnapshot(input([fresh]));
    expect(snapshot.threads.get(missionThreadKey("Desktop", "never-ran"))?.state).toBe("stale");
  });

  it("holds a completed race run in dep when its subagent is unfinished", () => {
    const group = { id: "race-r4", name: "Subagent race" };
    const runA = shell("Desktop", "run-a", {
      group,
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
    });
    const runB = shell("Desktop", "run-b", {
      group,
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
    });
    const subagent = shell("Desktop", "sub-a", {
      lineage: {
        workflowStep: false,
        sideChat: false,
        relationshipToParent: "subagent",
        parentThreadId: "run-a",
      },
      runtime: { status: "running" },
    });
    const snapshot = buildLiveSnapshot(input([runA, runB, subagent]));
    expect(snapshot.threads.get(missionThreadKey("Desktop", "run-a"))?.state).toBe("dep");
    expect(snapshot.threads.get(missionThreadKey("Desktop", "run-b"))?.state).toBe("race");
  });

  it("targets only lead on agent families and only active runs on races (N2)", () => {
    const lead = shell("Desktop", "lead", {
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
    });
    const settledChild = shell("Desktop", "settled-child", {
      lineage: {
        workflowStep: false,
        sideChat: false,
        relationshipToParent: "subagent",
        parentThreadId: "lead",
      },
      settledAt: ISO,
      settledOverride: "settled",
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
    });
    const activeChild = shell("Desktop", "active-child", {
      lineage: {
        workflowStep: false,
        sideChat: false,
        relationshipToParent: "subagent",
        parentThreadId: "lead",
      },
      runtime: { status: "running" },
    });
    const raceGroup = { id: "race-r5", name: "Race" };
    const runA = shell("Desktop", "run-a", {
      group: raceGroup,
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
    });
    const runB = shell("Desktop", "run-b", {
      group: raceGroup,
      settledAt: ISO,
      settledOverride: "settled",
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
    });
    const runASub = shell("Desktop", "run-a-sub", {
      lineage: {
        workflowStep: false,
        sideChat: false,
        relationshipToParent: "subagent",
        parentThreadId: "run-a",
      },
      runtime: { status: "running" },
    });
    const snapshot = buildLiveSnapshot(
      input([lead, settledChild, activeChild, runA, runB, runASub]),
    );
    const agentFamily = snapshot.families.find(
      (candidate) => candidate.lead === missionThreadKey("Desktop", "lead"),
    )!;
    const raceFamily = snapshot.families.find((candidate) => candidate.kind === "race")!;

    expect(
      resolveFamilyActionKeys(agentFamily.members, "pin", snapshot.threads, snapshot.families),
    ).toEqual([missionThreadKey("Desktop", "lead")]);
    expect(
      resolveFamilyActionKeys(agentFamily.members, "snooze", snapshot.threads, snapshot.families),
    ).toEqual([missionThreadKey("Desktop", "lead")]);
    expect(
      resolveFamilyActionKeys(
        agentFamily.members,
        "messageMany",
        snapshot.threads,
        snapshot.families,
      ),
    ).toEqual([missionThreadKey("Desktop", "lead")]);
    expect(isSettledChild(snapshot.threads.get(missionThreadKey("Desktop", "settled-child")))).toBe(
      true,
    );
    expect(
      resolveFamilyActionKeys(
        [missionThreadKey("Desktop", "settled-child")],
        "messageMany",
        snapshot.threads,
        snapshot.families,
      ),
    ).toEqual([]);
    expect(
      resolveFamilyActionKeys(
        raceFamily.members,
        "messageMany",
        snapshot.threads,
        snapshot.families,
      ),
    ).toEqual([missionThreadKey("Desktop", "run-a")]);
  });

  it("filters settle, pin, unpin, wake and stop to members whose state changes (N3, N15)", () => {
    const running = shell("Desktop", "running", { runtime: { status: "running" } });
    const settled = shell("Desktop", "settled", {
      settledAt: ISO,
      settledOverride: "settled",
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
    });
    const pinned = shell("Desktop", "pinned", {
      pinnedAt: ISO,
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
    });
    const snoozed = shell("Desktop", "snoozed", {
      snoozedUntil: new Date(NOW + 60 * 60_000).toISOString(),
      latestRun: { status: "completed", startedAt: ISO, completedAt: ISO },
    });
    const snapshot = buildLiveSnapshot(input([running, settled, pinned, snoozed]));
    const allKeys = [
      missionThreadKey("Desktop", "running"),
      missionThreadKey("Desktop", "settled"),
      missionThreadKey("Desktop", "pinned"),
      missionThreadKey("Desktop", "snoozed"),
    ];

    expect(resolveFamilyActionKeys(allKeys, "settle", snapshot.threads, snapshot.families)).toEqual(
      [
        missionThreadKey("Desktop", "running"),
        missionThreadKey("Desktop", "pinned"),
        missionThreadKey("Desktop", "snoozed"),
      ],
    );
    expect(resolveFamilyActionKeys(allKeys, "pin", snapshot.threads, snapshot.families)).toEqual([
      missionThreadKey("Desktop", "running"),
      missionThreadKey("Desktop", "snoozed"),
    ]);
    expect(resolveFamilyActionKeys(allKeys, "unpin", snapshot.threads, snapshot.families)).toEqual([
      missionThreadKey("Desktop", "pinned"),
    ]);
    expect(resolveFamilyActionKeys(allKeys, "wake", snapshot.threads, snapshot.families)).toEqual([
      missionThreadKey("Desktop", "snoozed"),
    ]);
    expect(resolveFamilyActionKeys(allKeys, "stop", snapshot.threads, snapshot.families)).toEqual([
      missionThreadKey("Desktop", "running"),
    ]);
  });

  it("omits modelSelection unless harness or model actually changes (N4)", () => {
    const current = {
      instanceId: "claude" as ProviderInstanceId,
      model: "claude-opus-4-6",
      options: { reasoningEffort: "high", fast: true },
    } as unknown as ModelSelection;
    expect(resolveLiveModelSelection(current, undefined)).toBeUndefined();
    expect(
      resolveLiveModelSelection(current, {
        instanceId: "claude" as ProviderInstanceId,
        model: "claude-opus-4-6",
      }),
    ).toBeUndefined();
    const changed = {
      instanceId: "codex" as ProviderInstanceId,
      model: "gpt-5.4",
    };
    expect(resolveLiveModelSelection(current, changed)).toBe(changed);
  });

  it("recomputes for the first main subscriber even after a detail store started the engine (N7)", () => {
    let starts = 0;
    let stops = 0;
    let activates = 0;
    const lifecycle = createLiveEngineLifecycle({
      onStart: () => {
        starts += 1;
      },
      onStop: () => {
        stops += 1;
      },
      onMainActivate: () => {
        activates += 1;
      },
    });
    // Detail store attaches before any list subscriber.
    lifecycle.retain();
    expect(starts).toBe(1);
    expect(activates).toBe(0);

    // First main list subscriber joins the already-started engine.
    const unsubMain = lifecycle.subscribeMain(() => {});
    expect(starts).toBe(1);
    expect(activates).toBe(1);

    // Leaving main and re-joining while detail still holds the engine activates again.
    unsubMain();
    expect(stops).toBe(0);
    const unsubMain2 = lifecycle.subscribeMain(() => {});
    expect(activates).toBe(2);

    unsubMain2();
    lifecycle.release();
    expect(stops).toBe(1);
  });

  it("requires a non-empty answer for every question id (N13)", () => {
    const questions = [{ id: "q1" }, { id: "q2" }];
    expect(validateUserInputAnswers(questions, { q1: "yes" }).ok).toBe(false);
    expect(validateUserInputAnswers(questions, { q1: "yes", q2: "   " }).ok).toBe(false);
    expect(validateUserInputAnswers(questions, { q1: "yes", q2: [] }).ok).toBe(false);
    expect(validateUserInputAnswers(questions, { q1: "yes", q2: ["opt-a"] })).toEqual({
      ok: true,
      answers: { q1: "yes", q2: ["opt-a"] },
    });
  });

  it("labels permission scope from the chosen decision rather than any offered option (N14)", () => {
    const options = [
      { decision: "accept", scope: "once" },
      { decision: "acceptForSession", scope: "project" },
      { decision: "decline", scope: null },
    ];
    expect(permissionScopeLabel(options, "accept")).toBe("Once");
    expect(permissionScopeLabel(options, "acceptForSession")).toBe("This project");
    expect(
      permissionScopeLabel(
        [{ decision: "accept" }, { decision: "acceptForSession", scope: "project" }],
        "accept",
      ),
    ).toBeNull();
  });

  it("refuses files-only restore without calling checkpoint rollback", async () => {
    let rollbackCalls = 0;
    const ports = {
      revertCheckpoint: async () => {
        rollbackCalls += 1;
        return missionActionSuccess();
      },
    };
    const filesOnly = await liveRestoreCheckpointWithPorts(ports, {
      key: "Desktop:thread",
      checkpointId: "cp-1",
      files: true,
    });
    expect(filesOnly.ok).toBe(false);
    expect(filesOnly.unsupported).toBe(true);
    expect(filesOnly.error).toMatch(/files-only restore is not available/i);

    const fullRewind = await liveRestoreCheckpointWithPorts(ports, {
      key: "Desktop:thread",
      checkpointId: "cp-1",
      files: false,
    });
    expect(fullRewind.ok).toBe(false);
    expect(fullRewind.unsupported).toBe(true);
    expect(rollbackCalls).toBe(0);
  });

  it("compares timeline event snapshots by id and content", () => {
    const base = {
      id: "ev-1",
      index: 0,
      label: "Prompt",
      at: NOW,
      icon: "message-square",
      detail: "Build it",
      restorable: false,
      tone: "normal" as const,
      runId: "run-1",
      checkpointId: null,
      messageId: "msg-1",
    };
    expect(missionEventsEqual([base], [{ ...base }])).toBe(true);
    expect(missionEventsEqual([base], [{ ...base, detail: "Build it twice" }])).toBe(false);
    expect(missionEventsEqual([base], [])).toBe(false);
  });

  it("carries model slugs alongside display names and validates live race launch plans (N9)", () => {
    const claude = provider("Desktop", "claude", [{ slug: "claude-opus-4-6", name: "Opus 4.6" }]);
    const codex = provider("Desktop", "codex", [{ slug: "gpt-5.4", name: "GPT-5.4" }]);
    const snapshot = buildLiveSnapshot(
      input([], { providersByEnv: new Map([["Desktop", [claude, codex]]]) }),
    );
    expect(snapshot.harnesses[0]?.modelOptions).toEqual([
      { slug: "claude-opus-4-6", name: "Opus 4.6" },
    ]);

    const accepted = resolveLiveRaceLaunchPlan({
      environmentId: "Desktop",
      projectCwd: "/repo",
      baseBranch: "master",
      prompt: "First line\nsecond line. Ignored sentence",
      entries: [
        { harnessId: "Desktop:claude", model: "claude-opus-4-6" },
        { harnessId: "Desktop:codex", model: "gpt-5.4" },
      ],
      providers: [claude, codex],
      defaultRuntimeMode: "approval-required",
    });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(accepted.runtimeMode).toBe("approval-required");
      expect(accepted.name).toBe("First line second line");
      expect(accepted.selections.map((selection) => selection.model)).toEqual([
        "claude-opus-4-6",
        "gpt-5.4",
      ]);
    }

    const rejectedByName = resolveLiveRaceLaunchPlan({
      environmentId: "Desktop",
      projectCwd: "/repo",
      baseBranch: "master",
      prompt: "Compare models",
      entries: [
        { harnessId: "Desktop:claude", model: "Opus 4.6" },
        { harnessId: "Desktop:codex", model: "gpt-5.4" },
      ],
      providers: [claude, codex],
      defaultRuntimeMode: "approval-required",
    });
    expect(rejectedByName.ok).toBe(false);

    const rejectedNoBranch = resolveLiveRaceLaunchPlan({
      environmentId: "Desktop",
      projectCwd: "/repo",
      baseBranch: "   ",
      prompt: "Compare models",
      entries: [
        { harnessId: "Desktop:claude", model: "claude-opus-4-6" },
        { harnessId: "Desktop:codex", model: "gpt-5.4" },
      ],
      providers: [claude, codex],
      defaultRuntimeMode: "approval-required",
    });
    expect(rejectedNoBranch.ok).toBe(false);

    expect(normalizeRaceGroupName("  \n\t  ")).toBe("Race");
    expect(normalizeRaceGroupName(`${"a".repeat(63)} rest`)).toBe("a".repeat(63));
  });

  it("refuses to pick a race run subagent as the winner (N19)", async () => {
    const group = { id: "race-r3", name: "Race" };
    const shells = [
      shell("Desktop", "run-a", { group }),
      shell("Desktop", "run-b", { group }),
      shell("Desktop", "sub-a", {
        lineage: {
          workflowStep: false,
          sideChat: false,
          relationshipToParent: "subagent",
          parentThreadId: "run-a",
        },
      }),
    ];
    const snapshot = buildLiveSnapshot(input(shells));
    const subKey = missionThreadKey("Desktop", "sub-a");
    const family = snapshot.families.find((candidate) => candidate.kind === "race");
    expect(family).toBeDefined();
    let called = 0;
    const result = await livePickRaceWithPorts(
      {
        getFamilyForThread: () => family ?? null,
        getThread: (key) => snapshot.threads.get(key) ?? null,
        message: async () => {
          called += 1;
          return missionActionSuccess();
        },
        settle: async () => {
          called += 1;
          return missionActionSuccess();
        },
        unsettle: async () => missionActionSuccess(),
      },
      subKey,
    );
    expect(result.ok).toBe(false);
    expect(called).toBe(0);
  });

  it("excludes god chat threads from live snapshot threads and families", () => {
    const snapshot = buildLiveSnapshot(
      input([
        shell("Desktop", "chat", { group: { id: "god-aphrodite", name: "Aphrodite" } }),
        shell("Desktop", "work", { group: { id: "cabin-aphrodite", name: "Aphrodite" } }),
      ]),
    );
    expect([...snapshot.threads.keys()]).toEqual([missionThreadKey("Desktop", "work")]);
    expect(snapshot.families.map((family) => family.lead)).toEqual([
      missionThreadKey("Desktop", "work"),
    ]);
  });

  it("keeps recorded race winners across cabin moves and reads legacy full-id entries", () => {
    const winnerKey = missionThreadKey("Desktop", "run-b");
    const moved = new Map<string, string>([["race-r1", winnerKey]]);
    expect(resolveRecordedWinner(moved, "race-cabin_anubis-r1")).toBe(winnerKey);
    const legacy = new Map<string, string>([["race-cabin_aphrodite-r1", winnerKey]]);
    expect(resolveRecordedWinner(legacy, "race-cabin_aphrodite-r1")).toBe(winnerKey);

    const snapshot = buildLiveSnapshot({
      ...input([
        shell("Desktop", "run-a", {
          group: { id: "race-cabin_anubis-r1", name: "Race" },
          latestRun: { status: "completed" },
        }),
        shell("Desktop", "run-b", {
          group: { id: "race-cabin_anubis-r1", name: "Race" },
          latestRun: { status: "completed" },
        }),
      ]),
      raceWinners: moved,
    });
    expect(snapshot.threads.get(winnerKey)?.won).toBe(true);
  });

  it("resolves explicit displayed run keys for Combine and Judge and rejects stale keys", () => {
    const snapshot = buildLiveSnapshot(
      input([
        shell("Desktop", "run-a", { group: { id: "race-r1", name: "Race" } }),
        shell("Desktop", "run-b", { group: { id: "race-r1", name: "Race" } }),
        shell("Desktop", "run-c", { group: { id: "race-r1", name: "Race" } }),
      ]),
    );
    const a = missionThreadKey("Desktop", "run-a");
    const b = missionThreadKey("Desktop", "run-b");
    const c = missionThreadKey("Desktop", "run-c");

    const combine = resolveRaceFollowUpRuns({
      threads: snapshot.threads,
      raceId: "race-r1",
      runKeys: [c, a],
      combining: true,
    });
    expect(combine.ok).toBe(true);
    if (combine.ok) expect(combine.selected.map((run) => run.key)).toEqual([c, a]);

    const stale = resolveRaceFollowUpRuns({
      threads: snapshot.threads,
      raceId: "race-r1",
      runKeys: [c, missionThreadKey("Desktop", "missing")],
      combining: true,
    });
    expect(stale.ok).toBe(false);

    const judge = resolveRaceFollowUpRuns({
      threads: snapshot.threads,
      raceId: "race-r1",
      runKeys: [b, c, a],
      combining: false,
    });
    expect(judge.ok).toBe(true);
    if (judge.ok) expect(judge.selected.map((run) => run.key)).toEqual([b, c, a]);
  });

  it("guards Review Looks good to done non-browse threads", () => {
    expect(canSettleReviewThread({ state: "done" }, false)).toEqual({ ok: true });
    expect(canSettleReviewThread({ state: "done" }, true).ok).toBe(false);
    expect(canSettleReviewThread({ state: "running" }, false).ok).toBe(false);
    expect(canSettleReviewThread({ state: "pr" }, false).ok).toBe(false);
    expect(canSettleReviewThread({ state: "race" }, false).ok).toBe(false);
    expect(canSettleReviewThread({ state: "done", pullRequest: { state: "open" } }, false).ok).toBe(
      false,
    );
    expect(
      canSettleReviewThread({ state: "done", pullRequest: { state: "merged" } }, false),
    ).toEqual({ ok: true });
  });

  it("keeps pick blind until all losers settle and retries without re-messaging winner", async () => {
    const snapshot = buildLiveSnapshot(
      input([
        shell("Desktop", "run-a", {
          group: { id: "race-r1", name: "Race" },
          latestRun: { status: "completed" },
        }),
        shell("Desktop", "run-b", {
          group: { id: "race-r1", name: "Race" },
          latestRun: { status: "completed" },
        }),
      ]),
    );
    const a = missionThreadKey("Desktop", "run-a");
    const b = missionThreadKey("Desktop", "run-b");
    const family = snapshot.families.find((candidate) => candidate.kind === "race")!;
    let recorded: string | null = null;
    let messages = 0;
    let failSettle = true;
    const messaged = new Map<string, string>();
    const ports = {
      getFamilyForThread: () => family,
      getThread: (key: string) => snapshot.threads.get(key) ?? null,
      recordedWinner: () => recorded,
      recordWinner: (_raceId: string, winner: string | null) => {
        recorded = winner;
      },
      hasMessagedWinner: (raceId: string, key: string) => messaged.get(raceId) === key,
      markWinnerMessaged: (raceId: string, key: string) => {
        messaged.set(raceId, key);
      },
      message: async () => {
        messages += 1;
        return missionActionSuccess();
      },
      settle: async () => (failSettle ? missionActionFailure("offline") : missionActionSuccess()),
      unsettle: async () => missionActionSuccess(),
    };
    const first = await livePickRaceWithPorts(ports, a);
    expect(first.ok).toBe(false);
    expect(recorded).toBeNull();
    expect(messages).toBe(1);
    failSettle = false;
    const retry = await livePickRaceWithPorts(ports, a);
    expect(retry.ok).toBe(true);
    expect(recorded).toBe(a);
    expect(messages).toBe(1);
    expect(b).not.toBe(a);
  });

  it("strips cabin briefs before slicing timeline prompt titles", () => {
    const prompt =
      "[Cabin: Aphrodite. Read ~/.config/dern-code/cabins/aphrodite.md and follow its rules in this thread.]\n\nFix the header alignment";
    expect(formatTimelinePromptTitle(prompt)).toBe("Fix the header alignment");
  });
});
