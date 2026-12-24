// pi has no native task list; Dern's pi extension adds an update_plan tool that T3's stock pi
// adapter reports as a plain dynamic_tool. These helpers present that tool call as the same
// todo_list the other harnesses send, so the thread and Thread Details draw the usual task card.
import type {
  OrchestrationV2PlanStep,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import type { PlanId, RunId } from "@t3tools/contracts/baseSchemas";
import type { ThreadStructureTurnItem } from "@t3tools/client-runtime/state/models";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";

import type { TaskListPlan } from "../session-logic";

const PI_PLAN_TOOL = "update_plan";

type DynamicToolItem = Extract<OrchestrationV2TurnItem, { readonly type: "dynamic_tool" }>;
type TodoListItem = Extract<OrchestrationV2TurnItem, { readonly type: "todo_list" }>;

function isPiPlanCall(item: { readonly type: string }): item is DynamicToolItem {
  return (
    item.type === "dynamic_tool" &&
    (item as DynamicToolItem).toolName === PI_PLAN_TOOL &&
    (item as DynamicToolItem).status !== "failed"
  );
}

function stepStatus(value: unknown): OrchestrationV2PlanStep["status"] {
  if (value === "completed") return "completed";
  if (value === "in_progress" || value === "running") return "running";
  return "pending";
}

function readPlan(input: unknown): {
  readonly steps: Array<OrchestrationV2PlanStep>;
  readonly explanation?: string;
} | null {
  if (typeof input !== "object" || input === null) return null;
  const record = input as { readonly plan?: unknown; readonly explanation?: unknown };
  if (!Array.isArray(record.plan)) return null;
  const steps: Array<OrchestrationV2PlanStep> = [];
  for (const entry of record.plan) {
    const text = typeof entry?.step === "string" ? entry.step.trim() : "";
    if (text.length === 0) continue;
    steps.push({ id: `step-${steps.length + 1}`, text, status: stepStatus(entry.status) });
  }
  if (steps.length === 0) return null;
  const explanation =
    typeof record.explanation === "string" && record.explanation.trim().length > 0
      ? record.explanation.trim()
      : undefined;
  return explanation === undefined ? { steps } : { steps, explanation };
}

/** A pi update_plan call as a todo_list item; any other item comes back unchanged. */
export function forkPiPlanItem<T extends OrchestrationV2TurnItem | ThreadStructureTurnItem>(
  item: T,
): T | TodoListItem {
  if (!isPiPlanCall(item)) return item;
  const plan = readPlan(item.input);
  if (plan === null) return item;
  const {
    toolName: _toolName,
    input: _input,
    output: _output,
    outputOmitted: _outputOmitted,
    viewedImagePath: _viewedImagePath,
    ...base
  } = item;
  return {
    ...base,
    type: "todo_list",
    planId: item.id as unknown as PlanId,
    ...plan,
  };
}

/** The newest pi update_plan call as a task list, for threads with no native todo_list plan. */
export function forkLatestPiTaskList(projection: ThreadStructure | null): TaskListPlan | null {
  if (projection === null) return null;
  const runOrdinals = new Map<RunId | null, number>(
    projection.runs.map((run) => [run.id, run.ordinal]),
  );
  const runOrdinal = (item: DynamicToolItem) => runOrdinals.get(item.runId) ?? -1;
  let latest: DynamicToolItem | null = null;
  let latestPlan: NonNullable<ReturnType<typeof readPlan>> | null = null;
  for (const item of projection.turnItems) {
    if (!isPiPlanCall(item) || item.nodeId === null) continue;
    const plan = readPlan(item.input);
    if (plan === null) continue;
    if (
      latest === null ||
      runOrdinal(item) > runOrdinal(latest) ||
      (runOrdinal(item) === runOrdinal(latest) && item.ordinal >= latest.ordinal)
    ) {
      latest = item;
      latestPlan = plan;
    }
  }
  if (latest === null || latest.nodeId === null || latestPlan === null) return null;
  return {
    id: latest.id as unknown as PlanId,
    threadId: latest.threadId,
    runId: latest.runId,
    nodeId: latest.nodeId,
    kind: "todo_list",
    status: "active",
    ...latestPlan,
  };
}
