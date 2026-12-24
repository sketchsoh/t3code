import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "vite-plus/test";
import { cabinGroup, GOD_IDS } from "../cabins/cabins";
import {
  buildCabinClaimChanges,
  CLAIM_OVERRIDE_TTL_MS,
  expandRaceMembers,
  isCabinGroupId,
  releaseMatchedClaims,
  runCabinClaim,
  undoCabinClaim,
  type CabinGroupUpdateInput,
  type PendingClaimEntry,
} from "../cabins/claim";
import { cabinThreads, parseMeridianView } from "./MeridianSidebar";

function makeThread(
  id: string,
  opts: {
    group?: ThreadGroup | null;
    pinnedAt?: string | null;
    updatedAt?: string;
    hasPendingUserInput?: boolean;
    runtimeStatus?: string;
    archivedAt?: string | null;
  } = {},
): EnvironmentThreadShell {
  return {
    environmentId: "env-local" as EnvironmentId,
    id: id as ThreadId,
    projectId: "proj-1",
    title: `Thread ${id}`,
    group: opts.group ?? null,
    pinnedAt: opts.pinnedAt ?? null,
    pinOrderKey: null,
    activeOrderKey: null,
    settledAt: null,
    settledOverride: null,
    archivedAt: opts.archivedAt ?? null,
    snoozedAt: null,
    snoozedUntil: null,
    updatedAt: opts.updatedAt ?? "2026-01-01T00:00:00.000Z",
    hasPendingApprovals: false,
    hasPendingUserInput: opts.hasPendingUserInput ?? false,
    pendingSubagentRequest: null,
    hasActionableProposedPlan: false,
    remoteWorking: false,
    runtime: opts.runtimeStatus ? { status: opts.runtimeStatus } : null,
    latestRun: null,
  } as unknown as EnvironmentThreadShell;
}

describe("cabins sidebar logic", () => {
  it("falls back legacy recent and pinned views to cabins", () => {
    expect(parseMeridianView("recent")).toBe("cabins");
    expect(parseMeridianView("pinned")).toBe("cabins");
    expect(parseMeridianView("cabins")).toBe("cabins");
    expect(parseMeridianView("projects")).toBe("projects");
  });

  it("orders all five gods and sorts pinned, then needs-you, then recency", () => {
    const olderPinned = makeThread("pinned-old", {
      group: cabinGroup("aphrodite"),
      pinnedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T01:00:00.000Z",
    });
    const newerIdle = makeThread("idle-new", {
      group: cabinGroup("aphrodite"),
      updatedAt: "2026-01-02T05:00:00.000Z",
    });
    const olderNeedsYou = makeThread("ask-old", {
      group: cabinGroup("aphrodite"),
      hasPendingUserInput: true,
      updatedAt: "2026-01-01T02:00:00.000Z",
    });
    const workingHermes = makeThread("work-hermes", {
      runtimeStatus: "running",
      updatedAt: "2026-01-02T01:00:00.000Z",
    });

    const data = cabinThreads(
      [newerIdle, olderNeedsYou, olderPinned, workingHermes],
      [newerIdle, olderNeedsYou, olderPinned, workingHermes],
      new Map(),
      false,
    );

    expect(data.sections.map((section) => section.god)).toEqual([...GOD_IDS]);
    const aphrodite = data.sections[0]!;
    expect(aphrodite.threads.map((t) => t.id)).toEqual(["pinned-old", "ask-old", "idle-new"]);
    expect(aphrodite.needYouCount).toBe(1);
    expect(aphrodite.count).toBe(3);

    const anubis = data.sections[1]!;
    expect(anubis.count).toBe(0);
    expect(anubis.threads).toEqual([]);

    const hermes = data.sections[4]!;
    expect(hermes.workingCount).toBe(1);
    expect(hermes.count).toBe(1);
  });

  it("keeps race runs together when expanding and claiming", () => {
    const race = { id: "race-123", name: "Night race" };
    const run1 = makeThread("r1", { group: race });
    const run2 = makeThread("r2", { group: race });
    const archivedRun = makeThread("r3", { group: race, archivedAt: "2026-01-02T00:00:00.000Z" });
    const other = makeThread("other", { group: cabinGroup("pluto") });

    const expanded = expandRaceMembers([run1], [run1, run2, archivedRun, other]);
    expect(expanded.map((t) => t.id)).toEqual(["r1", "r2"]);

    const changes = buildCabinClaimChanges(expanded, "aphrodite");
    expect(changes).toHaveLength(2);
    expect(changes[0]?.group?.id).toBe("race-cabin_aphrodite-123");
    expect(changes[1]?.group?.id).toBe("race-cabin_aphrodite-123");
    expect(isCabinGroupId("cabin-aphrodite")).toBe(true);
    expect(isCabinGroupId("race-cabin_aphrodite-123")).toBe(false);
  });

  it("commits all runs when every claim update succeeds", async () => {
    const race = { id: "race-99", name: "Speed race" };
    const run1 = makeThread("r1", { group: race });
    const run2 = makeThread("r2", { group: race });
    const changes = buildCabinClaimChanges([run1, run2], "aphrodite");
    const calls: CabinGroupUpdateInput[] = [];
    const started: string[] = [];
    const rolledBack: string[] = [];

    const outcome = await runCabinClaim(
      changes,
      async (input) => {
        calls.push(input);
        return { _tag: "Success" };
      },
      {
        inFlight: new Set(),
        onOptimisticStart: (list) => started.push(...list.map((c) => c.thread.id)),
        onRollback: (list) => rolledBack.push(...list.map((c) => c.thread.id)),
      },
    );

    expect(outcome.status).toBe("succeeded");
    expect(started).toEqual(["r1", "r2"]);
    expect(rolledBack).toEqual([]);
    expect(calls).toHaveLength(2);
    expect(calls.every((call) => call.group?.id === "race-cabin_aphrodite-99")).toBe(true);
    expect(calls.every((call) => call.expectedGroup?.id === "race-99")).toBe(true);
  });

  it("rolls back succeeded race runs with swapped expectedGroup when one fails", async () => {
    const race = { id: "race-split", name: "Split race" };
    const run1 = makeThread("r1", { group: race });
    const run2 = makeThread("r2", { group: race });
    const run3 = makeThread("r3", { group: race });
    const changes = buildCabinClaimChanges([run1, run2, run3], "anubis");
    const calls: CabinGroupUpdateInput[] = [];
    const rolledBack: string[] = [];

    const outcome = await runCabinClaim(
      changes,
      async (input) => {
        calls.push(input);
        if (input.threadId === "r3" && input.group?.id === "race-cabin_anubis-split") {
          return { _tag: "Failure", error: new Error("offline") };
        }
        return { _tag: "Success" };
      },
      {
        inFlight: new Set(),
        onRollback: (list) => rolledBack.push(...list.map((c) => c.thread.id)),
      },
    );

    expect(outcome.status).toBe("rolled-back");
    if (outcome.status !== "rolled-back") return;
    expect(outcome.failedCount).toBe(1);
    expect(outcome.rollbackFailedCount).toBe(0);
    expect(outcome.title).toBe("Could not move to cabin");
    expect(outcome.description).toContain("Nothing was changed");
    expect(rolledBack).toEqual(["r1", "r2", "r3"]);

    const rollbacks = calls.slice(3);
    expect(rollbacks).toHaveLength(2);
    expect(rollbacks.map((call) => call.threadId)).toEqual(["r1", "r2"]);
    expect(rollbacks.every((call) => call.group?.id === "race-split")).toBe(true);
    expect(rollbacks.every((call) => call.expectedGroup?.id === "race-cabin_anubis-split")).toBe(
      true,
    );
  });

  it("reports rollback failure in the toast message", async () => {
    const race = { id: "race-rb", name: "Rollback fail" };
    const run1 = makeThread("r1", { group: race });
    const run2 = makeThread("r2", { group: race });
    const changes = buildCabinClaimChanges([run1, run2], "pluto");

    const outcome = await runCabinClaim(
      changes,
      async (input) => {
        if (input.threadId === "r2") return { _tag: "Failure", error: new Error("boom") };
        if (input.group?.id === "race-rb") return { _tag: "Failure", error: new Error("rb boom") };
        return { _tag: "Success" };
      },
      { inFlight: new Set() },
    );

    expect(outcome.status).toBe("rolled-back");
    if (outcome.status !== "rolled-back") return;
    expect(outcome.rollbackFailedCount).toBe(1);
    expect(outcome.title).toBe("Could not finish moving to cabin");
    expect(outcome.description).toContain("could not be put back");
  });

  it("ignores overlapping claims for the same race or thread while in flight", async () => {
    const race = { id: "race-lock", name: "Locked race" };
    const run1 = makeThread("r1", { group: race });
    const run2 = makeThread("r2", { group: race });
    const firstChanges = buildCabinClaimChanges([run1, run2], "aphrodite");
    const secondChanges = buildCabinClaimChanges([run1, run2], "hephaestus");
    const inFlight = new Set<string>();
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const firstPromise = runCabinClaim(
      firstChanges,
      async () => {
        await gate;
        return { _tag: "Success" };
      },
      { inFlight },
    );

    const overlapping = await runCabinClaim(secondChanges, async () => ({ _tag: "Success" }), {
      inFlight,
    });
    expect(overlapping.status).toBe("in-flight");

    releaseFirst();
    expect((await firstPromise).status).toBe("succeeded");
    expect(inFlight.size).toBe(0);

    const afterDone = await runCabinClaim(secondChanges, async () => ({ _tag: "Success" }), {
      inFlight,
    });
    expect(afterDone.status).toBe("succeeded");
  });

  it("rolls back undo claims atomically with undo copy", async () => {
    const race = { id: "race-undo", name: "Undo race" };
    const run1 = makeThread("r1", { group: race });
    const run2 = makeThread("r2", { group: race });
    const changes = buildCabinClaimChanges([run1, run2], "anubis");

    const outcome = await undoCabinClaim(
      changes,
      async (input) => {
        if (input.threadId === "r2" && input.group?.id === "race-undo") {
          return { _tag: "Failure", error: new Error("undo failed") };
        }
        return { _tag: "Success" };
      },
      { inFlight: new Set() },
    );

    expect(outcome.status).toBe("rolled-back");
    if (outcome.status !== "rolled-back") return;
    expect(outcome.title).toBe("Could not undo cabin move");
    expect(outcome.rollbackFailedCount).toBe(0);
  });

  it("turns rejected update and rollback promises into failures and releases locks", async () => {
    const race = { id: "race-reject", name: "Rejected race" };
    const run1 = makeThread("r1", { group: race });
    const run2 = makeThread("r2", { group: race });
    const changes = buildCabinClaimChanges([run1, run2], "aphrodite");
    const inFlight = new Set<string>();

    const outcome = await runCabinClaim(
      changes,
      async (input) => {
        if (input.threadId === "r2") throw new Error("network reject");
        if (input.group?.id === "race-reject") throw new Error("rollback reject");
        return { _tag: "Success" };
      },
      { inFlight },
    );

    expect(outcome.status).toBe("rolled-back");
    if (outcome.status !== "rolled-back") return;
    expect(outcome.failedCount).toBe(1);
    expect(outcome.rollbackFailedCount).toBe(1);
    expect(inFlight.size).toBe(0);
  });

  it("releases locks when onOptimisticStart throws", async () => {
    const run1 = makeThread("throw-1", { group: cabinGroup("hermes") });
    const changes = buildCabinClaimChanges([run1], "anubis");
    const inFlight = new Set<string>();

    await expect(
      runCabinClaim(changes, async () => ({ _tag: "Success" }), {
        inFlight,
        onOptimisticStart: () => {
          throw new Error("boom");
        },
      }),
    ).rejects.toThrow("boom");
    expect(inFlight.size).toBe(0);
  });

  it("counts a finished unpicked race as needing you once", () => {
    const race = { id: "race-cabin_aphrodite-fin", name: "Finished race" };
    const r1 = {
      ...makeThread("f1", { group: race }),
      latestRun: { status: "completed" },
    } as unknown as EnvironmentThreadShell;
    const r2 = {
      ...makeThread("f2", { group: race }),
      latestRun: { status: "completed" },
    } as unknown as EnvironmentThreadShell;

    const data = cabinThreads([r1, r2], [r1, r2], new Map(), false);
    const aphrodite = data.sections.find((section) => section.god === "aphrodite")!;
    expect(aphrodite.needYouCount).toBe(1);
    expect(aphrodite.waiting).toHaveLength(1);
    expect(data.waiting).toHaveLength(1);
  });

  it("releases settled claim overrides when synced past or after TTL even if group reverted", () => {
    const t0 = "2026-01-01T00:00:00.000Z";
    const t1 = "2026-01-01T00:00:02.000Z";
    const thread = makeThread("c1", { group: cabinGroup("hermes"), updatedAt: t0 });
    const entry: PendingClaimEntry = {
      fromGroupId: "cabin-hermes",
      to: cabinGroup("aphrodite"),
      settledAtMs: 1000,
      settledUpdatedAt: t0,
    };
    const pending = new Map<string, PendingClaimEntry>([["env-local:c1", entry]]);

    expect(releaseMatchedClaims(pending, [thread], 1500)).toBe(pending);

    const movedBackNewer = makeThread("c1", { group: cabinGroup("hermes"), updatedAt: t1 });
    expect(releaseMatchedClaims(pending, [movedBackNewer], 1500).size).toBe(0);

    expect(releaseMatchedClaims(pending, [thread], 1000 + CLAIM_OVERRIDE_TTL_MS).size).toBe(0);
  });
});
