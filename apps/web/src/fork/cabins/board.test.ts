import { describe, expect, it } from "vite-plus/test";

import type { MissionFamily, MissionThread } from "../mission/model";
import {
  boardCardLine,
  boardHasCards,
  boardQueue,
  buildBoard,
  extractMarkdownImages,
  godMessagePreview,
  isWaitingPlaceholder,
  startWaitingJobMessage,
  stepQueue,
  plainFailure,
  useGodBoardStore,
} from "./board";

const NOW = new Date(2026, 11, 23, 18).getTime();
const HOUR = 3_600_000;

function job(
  key: string,
  bucket: MissionFamily["bucket"],
  options: { groupId?: string | null; since?: number; raceId?: string } = {},
) {
  const thread = {
    key,
    threadId: key,
    groupId: options.groupId === undefined ? "cabin-anubis" : options.groupId,
    since: options.since ?? NOW,
    raceId: options.raceId ?? null,
  } as MissionThread;
  const family = {
    lead: key,
    front: key,
    members: [key],
    bucket,
    title: key,
    since: NOW,
  } as unknown as MissionFamily;
  return { thread, family };
}

function board(god: "anubis" | "hermes", jobs: readonly ReturnType<typeof job>[]) {
  return buildBoard(
    god,
    jobs.map((entry) => entry.family),
    new Map(jobs.map((entry) => [entry.thread.key, entry.thread])),
    NOW,
  );
}

describe("god board", () => {
  it("puts each job in the column of its state", () => {
    const result = board("anubis", [
      job("a", "you"),
      job("b", "res"),
      job("c", "run"),
      job("d", "wait"),
      job("e", "snooze"),
      job("f", "set"),
    ]);
    const keys = Object.fromEntries(
      Object.entries(result).map(([column, cards]) => [column, cards.map((card) => card.key)]),
    );
    expect(keys).toEqual({
      needs: ["a"],
      ready: ["b"],
      working: ["c"],
      waiting: ["d", "e"],
      done: ["f"],
    });
  });

  it("lists only the god's own cabin, and gives Hermes threads in no cabin", () => {
    const jobs = [job("mine", "run"), job("loose", "run", { groupId: null })];
    expect(board("anubis", jobs).working.map((card) => card.key)).toEqual(["mine"]);
    expect(board("hermes", jobs).working.map((card) => card.key)).toEqual(["loose"]);
  });

  it("leaves out empty threads that never ran, except god-queued waiting jobs", () => {
    const empty = job("empty", "wait");
    const emptyThread = { ...empty.thread, state: "stale", startedAt: null } as MissionThread;
    const queued = job("mcp:queued-1", "snooze");
    const queuedThread = {
      ...queued.thread,
      state: "stale",
      startedAt: null,
    } as MissionThread;
    expect(isWaitingPlaceholder(emptyThread)).toBe(false);
    expect(isWaitingPlaceholder(queuedThread)).toBe(true);
    expect(
      board("anubis", [
        { ...empty, thread: emptyThread },
        { ...queued, thread: queuedThread },
      ]).waiting.map((card) => card.key),
    ).toEqual(["mcp:queued-1"]);
    expect(boardCardLine(queuedThread)).toBe("Waiting for a slot");
    expect(
      startWaitingJobMessage(
        {
          key: "mcp:queued-1",
          leadKey: "mcp:queued-1",
          helperKeys: [],
          helperAlert: null,
          memberKeys: ["mcp:queued-1"],
          raceId: null,
          title: "Fix tests",
          since: NOW,
        },
        queuedThread,
      ),
    ).toContain("t3_thread_read");
  });

  it("clears starting state only for the matching Start now attempt", () => {
    const store = useGodBoardStore.getState();
    store.markStarting("mcp:job-1", 1000);
    expect(useGodBoardStore.getState().startingKeys["mcp:job-1"]).toBe(1000);
    store.markStarting("mcp:job-1", 2000);
    store.clearStarting("mcp:job-1", 1000);
    expect(useGodBoardStore.getState().startingKeys["mcp:job-1"]).toBe(2000);
    store.clearStarting("mcp:job-1", 2000);
    expect(useGodBoardStore.getState().startingKeys["mcp:job-1"]).toBeUndefined();
  });

  it("keeps only jobs marked done today in Done", () => {
    const result = board("anubis", [
      job("today", "set", { since: NOW - HOUR }),
      job("yesterday", "set", { since: NOW - 24 * HOUR }),
    ]);
    expect(result.done.map((card) => card.key)).toEqual(["today"]);
  });

  it("steps through questions first, oldest first, then results, newest first", () => {
    const queue = boardQueue(
      board("anubis", [
        job("old-result", "res", { since: NOW - 2 * HOUR }),
        job("new-question", "you", { since: NOW - HOUR }),
        job("new-result", "res", { since: NOW - HOUR }),
        job("old-question", "you", { since: NOW - 2 * HOUR }),
        job("busy", "run"),
      ]),
    );
    expect(queue).toEqual(["old-question", "new-question", "new-result", "old-result"]);
    expect(stepQueue(queue, "old-question", 1)).toBe("new-question");
    expect(stepQueue(queue, "old-question", -1)).toBeNull();
    expect(stepQueue(queue, "old-result", 1)).toBeNull();
    expect(stepQueue(queue, "busy", 1)).toBe("old-question");
  });

  it("leaves out a line that only repeats the column", () => {
    expect(boardCardLine({ state: "done", line: "Done" } as MissionThread)).toBeNull();
    expect(boardCardLine({ state: "done", line: "Fixed it" } as MissionThread)).toBe("Fixed it");
    expect(boardCardLine({ state: "running", line: "Working" } as MissionThread)).toBeNull();
    expect(boardCardLine({ state: "running", line: "Editing CSS" } as MissionThread)).toBe(
      "Editing CSS",
    );
    expect(boardCardLine({ state: "limit", line: null } as MissionThread)).toBe("Limit");
  });

  it("shows normal replies in full by default and extracts comparison images in order", () => {
    expect(godMessagePreview("Started 3 jobs in your cabin.")).toEqual({
      preview: "Started 3 jobs in your cabin.",
      hasMore: false,
      images: [],
    });
    const withList =
      "First paragraph with **bold** text.\n\nSecond paragraph.\n\n- Item one\n- Item two";
    expect(godMessagePreview(withList)).toEqual({
      preview: withList,
      hasMore: false,
      images: [],
    });
    const withCode = "Summary.\n\n```ts\nconst x = 1;\n```\n\nDone.";
    expect(godMessagePreview(withCode).hasMore).toBe(true);
    const withThreadLinks = [1, 2, 3, 4, 5, 6]
      .map(
        (n) =>
          `[Job ${n}](t3-thread://v2/env-12345678-1234-1234-1234-1234567890ab/mcp:launch:${String(n).repeat(64)})`,
      )
      .join(", ");
    expect(godMessagePreview(`Ran ${withThreadLinks}.`).hasMore).toBe(false);
    const withImages =
      "Comparing states:\n\n![Before](/tmp/before.png)\n![After](/tmp/after.png)\n\n```\n![Ignore](/tmp/code.png)\n```";
    expect(extractMarkdownImages(withImages).images).toEqual([
      { alt: "Before", src: "/tmp/before.png" },
      { alt: "After", src: "/tmp/after.png" },
    ]);
  });

  it("groups helper threads onto their parent card and rolls up helper alerts", () => {
    const parent = job("parent", "run");
    const helper = job("helper-1", "you");
    const helperThread = { ...helper.thread, state: "failed" } as MissionThread;
    const family = {
      lead: "parent",
      front: "helper-1",
      members: ["parent", "helper-1"],
      bucket: "you",
      title: "Parent job",
      since: NOW,
    } as unknown as MissionFamily;
    const result = buildBoard(
      "anubis",
      [family],
      new Map([
        [parent.thread.key, parent.thread],
        [helperThread.key, helperThread],
      ]),
      NOW,
    );
    expect(result.needs).toHaveLength(1);
    expect(result.needs[0]).toMatchObject({
      leadKey: "parent",
      helperKeys: ["helper-1"],
      helperAlert: "failed",
      title: "Parent job",
    });
  });

  it("reports whether a cabin has any cards to show", () => {
    expect(boardHasCards(board("anubis", []))).toBe(false);
    expect(boardHasCards(board("anubis", [job("a", "run")]))).toBe(true);
    expect(boardHasCards(board("anubis", [job("a", "set", { since: NOW - HOUR })]))).toBe(true);
    expect(boardHasCards(board("anubis", [job("a", "set", { since: NOW - 24 * HOUR })]))).toBe(
      false,
    );
  });

  it("says why a job failed", () => {
    const thread = { state: "failed", lastError: "Out of credits", line: "Reading" };
    expect(boardCardLine(thread as MissionThread)).toBe("Out of credits");
  });
});

describe("plainFailure", () => {
  it("names the provider whose session did not start", () => {
    expect(plainFailure("Failed to open antigravity provider session provider-session:x:y.")).toBe(
      "Antigravity couldn't start a session.",
    );
  });
  it("falls back to a plain sentence for an unknown error", () => {
    expect(plainFailure("TypeError: undefined is not a function")).toBe(
      "Something went wrong and this job stopped.",
    );
  });
});
