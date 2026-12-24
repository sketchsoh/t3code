import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import * as Schema from "effect/Schema";

const parseCache = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);
const parsePlan = Schema.decodeUnknownOption(
  Schema.Struct({
    at: Schema.String,
    quota: Schema.Struct({
      provider: Schema.Literal("commandcode-plan"),
      windows: Schema.Array(
        Schema.Struct({
          name: Schema.String,
          used: Schema.Number,
          resetsAt: Schema.optional(Schema.String),
          display: Schema.optional(Schema.String),
        }),
      ),
    }),
  }),
);

export function commandCodeQuota(contents: string, now: number) {
  const cache = parseCache(contents);
  if (cache._tag === "None") return null;
  const plans = Object.entries(cache.value).flatMap(([key, entry]) => {
    if (!key.startsWith("commandcode-plan/")) return [];
    const plan = parsePlan(entry);
    return plan._tag === "Some" && Number.isFinite(Date.parse(plan.value.at)) ? [plan.value] : [];
  });
  if (plans.length === 0) return null;
  plans.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const plan = plans[0]!;
  const windows: ServerProviderUsageWindow[] = [];
  for (const [name, kind, minutes] of [
    ["5 hours", "session", 300],
    ["Weekly", "weekly", 10080],
    ["Credits", "other", null],
  ] as const) {
    const item = plan.quota.windows.find((w) => w.name === name);
    if (!item || (item.resetsAt && !(Date.parse(item.resetsAt) > now))) continue;
    windows.push({
      id: name,
      label: name,
      kind,
      usedPercent: Math.max(0, Math.min(100, item.used)),
      ...(minutes ? { windowDurationMins: minutes } : {}),
      ...(item.resetsAt ? { resetsAt: item.resetsAt } : {}),
    });
  }
  if (!windows.length) return null;
  return {
    windows,
    at: plan.at,
    credits: plan.quota.windows.find((w) => w.name === "Credits")?.display,
  };
}
