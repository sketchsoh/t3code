import { RunId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import {
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { deriveTimelineEntriesFromVisibleTurnItems } from "../session-logic";
import { forkPiPlanItem } from "./forkPiPlan";

const now = DateTime.makeUnsafe("2026-12-11T00:00:00.000Z");
const threadId = ThreadId.make("thread-pi-plan");

const planCall = (id: string, input: unknown, status: "completed" | "failed" = "completed") =>
  ({
    id: TurnItemId.make(id),
    threadId,
    runId: RunId.make("run-pi-plan"),
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    status,
    title: "update_plan",
    startedAt: now,
    completedAt: now,
    updatedAt: now,
    type: "dynamic_tool",
    toolName: "update_plan",
    input,
  }) satisfies OrchestrationV2TurnItem;

describe("forkPiPlanItem", () => {
  it("draws a pi update_plan call as the task card", () => {
    const item = forkPiPlanItem(
      planCall("item-plan", {
        explanation: "Started on the fix",
        plan: [
          { step: "Read the config", status: "completed" },
          { step: "Write the fix", status: "in_progress" },
          { step: "  ", status: "pending" },
          { step: "Run the tests", status: "pending" },
        ],
      }),
    );
    expect(item.type).toBe("todo_list");
    if (item.type !== "todo_list") return;
    expect(item.explanation).toBe("Started on the fix");
    expect(item.steps.map((step) => [step.text, step.status])).toEqual([
      ["Read the config", "completed"],
      ["Write the fix", "running"],
      ["Run the tests", "pending"],
    ]);

    const visibleTurnItems: ReadonlyArray<OrchestrationV2ProjectedTurnItem> = [
      {
        position: 0,
        visibility: "local",
        sourceThreadId: threadId,
        sourceItemId: TurnItemId.make("item-plan"),
        item: planCall("item-plan", { plan: [{ step: "Only step", status: "pending" }] }),
      },
    ];
    const entries = deriveTimelineEntriesFromVisibleTurnItems({
      visibleTurnItems,
      optimisticMessages: [],
    });
    expect(entries.map((entry) => entry.kind === "work" && entry.entry.itemType)).toEqual([
      "todo_list",
    ]);
  });

  it("leaves failed calls and other tools as tool rows", () => {
    expect(forkPiPlanItem(planCall("item-failed", { plan: [] }, "failed")).type).toBe(
      "dynamic_tool",
    );
    expect(forkPiPlanItem(planCall("item-bad", { plan: "not a list" })).type).toBe("dynamic_tool");
  });
});
