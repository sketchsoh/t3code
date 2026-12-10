import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { makeThreadFixture } from "../../test-fixtures";
import {
  buildMissionBriefPrompt,
  buildTypedGroupId,
  classifyThreadGroupKind,
  enterMissionFocus,
  exitMissionFocus,
  getMissionFocusGroupId,
  isDefaultGitBranch,
  partitionMissionMembers,
  partitionSidebarFilterChips,
  selectHookPreviewMembers,
} from "./sidebarMissionState";

describe("sidebar group IDs", () => {
  it("classifies typed groups and falls back to mission for legacy IDs", () => {
    expect(classifyThreadGroupKind("race-login")).toBe("race");
    expect(classifyThreadGroupKind("bug-login")).toBe("bug");
    expect(classifyThreadGroupKind("milestone-login")).toBe("milestone");
    expect(classifyThreadGroupKind("mission-login")).toBe("mission");
    expect(classifyThreadGroupKind("legacy_id")).toBe("mission");
  });

  it("normalizes slugs and generates valid IDs for every kind", () => {
    expect(buildTypedGroupId("race", " Login / settings ")).toBe("race-Login-settings");
    for (const kind of ["mission", "race", "bug", "milestone"] as const) {
      for (const slug of [undefined, "???", "a".repeat(100)]) {
        const id = buildTypedGroupId(kind, slug);
        expect(id).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
        expect(id.startsWith(`${kind}-`)).toBe(true);
        expect(classifyThreadGroupKind(id)).toBe(kind);
      }
    }
    expect(buildTypedGroupId("milestone", "a".repeat(100))).toHaveLength(64);
    expect(buildTypedGroupId("mission")).not.toBe(buildTypedGroupId("mission"));
  });
});

it("recognizes absent and conventional default branch names", () => {
  for (const branch of [null, undefined, "", "  ", "main", " MASTER ", " Main\n"]) {
    expect(isDefaultGitBranch(branch)).toBe(true);
  }
  for (const branch of ["develop", "feature/main", "main-old"]) {
    expect(isDefaultGitBranch(branch)).toBe(false);
  }
});

describe("sidebar filter chip overflow", () => {
  const all = { id: "all", priority: 0, widthEstimate: 34 };
  const active = { id: "prs", priority: 1, widthEstimate: 44 };
  const needs = { id: "needs_you", priority: 2, widthEstimate: 60 };
  const working = { id: "working", priority: 3, widthEstimate: 55 };
  const environment = { id: "env:remote", priority: 3, widthEstimate: 65 };
  const chips = [all, needs, working, active, environment];

  it("fits every chip without reserving a button when the full row fits", () => {
    expect(partitionSidebarFilterChips(chips, 258)).toEqual({ visible: chips, overflow: [] });
  });

  it("keeps All, active, and Needs and preserves display order", () => {
    expect(partitionSidebarFilterChips(chips, 182)).toEqual({
      visible: [all, needs, active],
      overflow: [working, environment],
    });
    expect(partitionSidebarFilterChips(chips, 158, 20)).toEqual({
      visible: [all, needs, active],
      overflow: [working, environment],
    });
  });

  it("keeps only All when barely possible and folds everything below that width", () => {
    expect(partitionSidebarFilterChips(chips, 78)).toEqual({
      visible: [all],
      overflow: [needs, working, active, environment],
    });
    expect(partitionSidebarFilterChips(chips, 77)).toEqual({ visible: [], overflow: chips });
  });
});

const quiet = { ...makeThreadFixture({ title: "Quiet" }), updatedAt: "2026-01-04T00:00:00Z" };
const olderQuiet = {
  ...makeThreadFixture({ title: "Older quiet" }),
  updatedAt: "2026-01-03T00:00:00Z",
};
const blocked = {
  ...makeThreadFixture({ title: "Blocked" }),
  hasPendingUserInput: true,
  remoteWorking: true,
  updatedAt: "2026-01-01T00:00:00Z",
};
const running = {
  ...makeThreadFixture({ title: "Running" }),
  remoteWorking: true,
  updatedAt: "2026-01-02T00:00:00Z",
};
const oldestQuiet = {
  ...makeThreadFixture({ title: "Oldest quiet" }),
  updatedAt: "2026-01-01T00:00:00Z",
};
const members = [olderQuiet, running, oldestQuiet, quiet, blocked];

it("partitions focus members with attention taking precedence over working", () => {
  expect(partitionMissionMembers(members)).toEqual({
    blocked: [blocked],
    running: [running],
    completed: [olderQuiet, oldestQuiet, quiet],
  });
});

it("previews only blocked and running members for non-race groups", () => {
  for (const kind of ["mission", "bug", "milestone"] as const) {
    expect(selectHookPreviewMembers(members, kind)).toEqual({
      shown: [blocked, running],
      hiddenCount: 3,
    });
  }
  expect(selectHookPreviewMembers(members, "mission", 1)).toEqual({
    shown: [blocked],
    hiddenCount: 4,
  });
  expect(selectHookPreviewMembers([quiet], "mission")).toEqual({ shown: [], hiddenCount: 1 });
});

it("previews up to four race members with working threads first and newest within each tier", () => {
  const expected = { shown: [running, blocked, quiet, olderQuiet], hiddenCount: 1 };
  expect(selectHookPreviewMembers(members, "race")).toEqual(expected);
  expect(selectHookPreviewMembers(members, "race", 8)).toEqual(expected);
  expect(selectHookPreviewMembers(members, "race", 1)).toEqual({
    shown: [running],
    hiddenCount: 4,
  });
});

it("builds a catch-up prompt with member titles and scoped links capped at 30", () => {
  const threads = Array.from({ length: 32 }, (_, index) =>
    makeThreadFixture({
      environmentId: EnvironmentId.make(index % 2 === 0 ? "local" : "remote"),
      id: ThreadId.make(`thread-${index + 1}`),
      title: `Thread ${index + 1}`,
    }),
  );
  const prompt = buildMissionBriefPrompt("Launch", threads);
  expect(prompt).toContain("Launch");
  expect(prompt).toContain("[Thread 1](t3-thread://v2/local/thread-1)");
  expect(prompt).toContain("[Thread 30](t3-thread://v2/remote/thread-30)");
  expect(prompt.match(/t3-thread:\/\/v2\//g)).toHaveLength(30);
  expect(prompt).not.toContain("[Thread 31]");
  expect(prompt).toContain("2 more threads omitted.");
  expect(buildMissionBriefPrompt("Launch", threads.slice(0, 30))).not.toContain("omitted");
});

it("enters, switches, and exits mission focus", () => {
  expect(getMissionFocusGroupId()).toBeNull();
  using cleanup = new DisposableStack();
  cleanup.defer(exitMissionFocus);
  enterMissionFocus("mission-login");
  expect(getMissionFocusGroupId()).toBe("mission-login");
  enterMissionFocus("race-login");
  expect(getMissionFocusGroupId()).toBe("race-login");
  exitMissionFocus();
  expect(getMissionFocusGroupId()).toBeNull();
});
