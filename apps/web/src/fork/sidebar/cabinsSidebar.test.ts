import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ThreadGroup, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { cabinGroup, GOD_IDS } from "../cabins/cabins";
import { buildCabinClaimChanges, expandRaceMembers, isCabinGroupId } from "../cabins/claim";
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
});
