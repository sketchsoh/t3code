import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type WorkflowRun } from "@t3tools/contracts/workflow";
import { describe, expect, it } from "vite-plus/test";

import {
  isUnread,
  issueAttentionItems,
  linkAttentionId,
  needsYouByEnvironment,
  pullRequestAttentionItems,
  withSeen,
  workflowAttentionItems,
} from "./attention.logic";

const laptop = EnvironmentId.make("laptop");
const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 0, minute)).toISOString();
const ms = (minute: number) => Date.parse(at(minute));
const run = (runId: string, over: Partial<WorkflowRun> = {}) =>
  ({
    runId,
    status: "running",
    resumesAt: null,
    parentRunId: null,
    updatedAt: at(5),
    endedAt: null,
    ...over,
  }) as WorkflowRun;
const items = (runs: ReadonlyArray<WorkflowRun>, questions: ReadonlyArray<object> = []) =>
  workflowAttentionItems(laptop, { runs, questions: questions as never });

describe("workflowAttentionItems", () => {
  it("leaves out runs still working, retrying, skipped or cancelled", () => {
    expect(
      items([
        run("working"),
        run("retrying", { status: "paused", resumesAt: at(9) }),
        run("skipped", { status: "skipped", endedAt: at(6) }),
        run("cancelled", { status: "cancelled", endedAt: at(6) }),
      ]),
    ).toEqual([]);
  });

  it("asks for you at a question or a pause, and only reports an ending", () => {
    expect(
      items(
        [
          run("asks", { status: "waiting" }),
          run("crashed", { status: "paused" }),
          run("done", { status: "completed", endedAt: at(7) }),
        ],
        [{ runId: "asks", askedAt: at(3) }],
      ),
    ).toEqual([
      { id: "laptop:asks", version: ms(3), needsYou: true },
      { id: "laptop:crashed", version: ms(5), needsYou: true },
      { id: "laptop:done", version: ms(7), needsYou: false },
    ]);
  });

  it("counts an invoked run's pause for the run that started it, not its ending", () => {
    expect(
      items([
        run("root"),
        run("child", { parentRunId: "root", status: "paused" }),
        run("other", { parentRunId: "root", status: "completed", endedAt: at(8) }),
      ]),
    ).toEqual([{ id: "laptop:root", version: ms(5), needsYou: true }]);
  });
});

it("counts what needs you per server, leaving out servers with only news", () => {
  const item = (id: string, needsYou: boolean) => ({ id, version: 1, needsYou });
  expect([
    ...needsYouByEnvironment([
      item("server:a", true),
      item("server:b", true),
      item("mac:c", false),
    ]),
  ]).toEqual([["server", 2]]);
});

const pull = (number: number, over: object = {}) =>
  ({
    url: `https://github.com/Acme/app/pull/${number}`,
    updatedAt: at(number),
    isDraft: false,
    viewerReviewRequested: false,
    mergeability: "mergeable",
    ...over,
  }) as never;

it("asks for you on requested reviews and on your own blocked pull requests", () => {
  const needing = pullRequestAttentionItems({
    authored: [
      pull(1),
      pull(2, { checksState: "failing" }),
      pull(3, { reviewDecision: "changes-requested" }),
      pull(4, { mergeability: "conflicting" }),
      pull(5, { checksState: "failing", isDraft: true }),
    ],
    reviewing: [pull(6, { viewerReviewRequested: true }), pull(7, { checksState: "failing" })],
  }).flatMap((item) => (item.needsYou ? [item.id.at(-1)] : []));
  expect(needing).toEqual(["2", "3", "4", "6"]);
});

it("counts an issue several servers or lists return once, at its newest version", () => {
  const issue = (minute: number) =>
    ({
      url: "https://github.com/a/b/issues/1",
      updatedAt: at(minute),
      state: { category: "open" },
    }) as never;
  expect(issueAttentionItems({ assigned: [issue(1), issue(1)], involved: [issue(2)] })).toEqual([
    { id: "https://github.com/a/b/issues/1", version: ms(2), needsYou: true },
  ]);
});

describe("seen state", () => {
  const item = (version: number) => ({ id: "x", version, needsYou: false });
  const start = { since: 100, seen: {} };

  it("treats everything from before tracking began as read", () => {
    expect(isUnread(start, "issues", item(100))).toBe(false);
    expect(isUnread(start, "issues", item(101))).toBe(true);
  });

  it("reads an item until it changes again, per kind", () => {
    const seen = withSeen(start, "issues", [item(150)]);
    expect(isUnread(seen, "issues", item(150))).toBe(false);
    expect(isUnread(seen, "issues", item(151))).toBe(true);
    expect(isUnread(seen, "pullRequests", item(150))).toBe(true);
  });

  it("never moves an item back", () => {
    const seen = withSeen(start, "issues", [item(150)]);
    expect(withSeen(seen, "issues", [item(120)])).toBe(seen);
  });
});

it("names one link whatever its case, query or fragment", () => {
  expect(linkAttentionId("https://GitHub.com/A/b/pull/1?x=1#discussion")).toBe(
    "https://github.com/a/b/pull/1",
  );
});
