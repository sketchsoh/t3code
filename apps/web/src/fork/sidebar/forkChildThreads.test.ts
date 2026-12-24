import { threadKey } from "@t3tools/client-runtime/state/entities";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import { indexChildThreads, splitChildTreeRows } from "./forkChildThreads";

const local = EnvironmentId.make("local");
const remote = EnvironmentId.make("mini-2");

const thread = (
  id: string,
  overrides: {
    environmentId?: EnvironmentId;
    parent?: string;
    relationship?: "subagent" | "fork" | null;
    sideChat?: boolean;
    delegatedFrom?: { environmentId: EnvironmentId; threadId: ThreadId; title: string };
    archivedAt?: string | null;
    createdAt?: string;
  } = {},
) => ({
  environmentId: overrides.environmentId ?? local,
  id: ThreadId.make(id),
  lineage: {
    parentThreadId: overrides.parent ? ThreadId.make(overrides.parent) : null,
    relationshipToParent: overrides.relationship ?? (overrides.parent ? "subagent" : null),
    rootThreadId: ThreadId.make(overrides.parent ?? id),
    ...(overrides.sideChat ? { sideChat: true } : {}),
  },
  delegatedFrom: overrides.delegatedFrom ?? null,
  archivedAt: overrides.archivedAt ?? null,
  createdAt: overrides.createdAt ?? "2026-12-11T10:00:00.000Z",
});

describe("indexChildThreads", () => {
  it("nests delegate and remote children under their parent in spawn order", () => {
    const parentKey = threadKey({ environmentId: local, threadId: ThreadId.make("orch") });
    const remoteChild = thread("remote-task", {
      environmentId: remote,
      delegatedFrom: {
        environmentId: local,
        threadId: ThreadId.make("orch"),
        title: "Orchestrator",
      },
      createdAt: "2026-12-11T10:00:01.000Z",
    });
    const index = indexChildThreads(
      [
        thread("orch"),
        thread("late", { parent: "orch", createdAt: "2026-12-11T10:00:05.000Z" }),
        remoteChild,
        thread("native", { parent: "orch" }),
        thread("side", { parent: "orch", sideChat: true }),
        thread("archived", { parent: "orch", archivedAt: "2026-12-11T11:00:00.000Z" }),
        thread("fork", { parent: "orch", relationship: "fork" }),
      ],
      {
        delegatedUnderParent: new Set([
          threadKey({ environmentId: remote, threadId: remoteChild.id }),
        ]),
        isProviderNative: (candidate) => candidate.id === "native",
      },
    );
    expect(index.get(parentKey)?.map((ref) => ref.threadId)).toEqual(["remote-task", "late"]);
    expect(index.size).toBe(1);
  });

  it("leaves a remote task listed on its own when its parent is not listed", () => {
    const index = indexChildThreads(
      [
        thread("remote-task", {
          environmentId: remote,
          delegatedFrom: { environmentId: local, threadId: ThreadId.make("gone"), title: "Gone" },
        }),
      ],
      { delegatedUnderParent: new Set(), isProviderNative: () => false },
    );
    expect(index.size).toBe(0);
  });
});

describe("splitChildTreeRows", () => {
  const row = (ref: string, state: "open" | "attention" | "settled" = "open") => ({
    ref,
    settled: state === "settled",
    attention: state === "attention",
  });

  it("folds open children past the limit but keeps ones waiting on you visible", () => {
    const rows = splitChildTreeRows(
      [row("a"), row("done", "settled"), row("b"), row("c"), row("d", "attention"), row("e")],
      2,
    );
    expect(rows).toEqual({ shown: ["a", "b", "d"], folded: ["c", "e"], settled: ["done"] });
  });
});
