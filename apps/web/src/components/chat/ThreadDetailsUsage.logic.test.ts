import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageLimits,
  UsageLimitSourceSnapshot,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { UsageLimitSourceId } from "@t3tools/contracts/usageLimitSourceId";
import { describe, expect, it } from "vite-plus/test";

import { commandCodeQuota } from "../../fork/magpieQuota";
import { generationTimeMs, turnOutputRate } from "../../fork/promptCache";
import { poolSources, resolveThreadDetailsLimits } from "./ThreadDetailsUsage.logic";

const now = Date.parse("2026-10-30T12:00:00.000Z");
const checkedAt = "2026-10-30T11:59:00.000Z";
const claude = ProviderDriverKind.make("claudeAgent");
const codex = ProviderDriverKind.make("codex");
const instanceId = ProviderInstanceId.make("claudeAgent");

function limitsAt(usedPercent: number): ServerProviderUsageLimits {
  return {
    checkedAt,
    windows: [
      {
        id: "five_hour",
        kind: "session",
        label: "Session",
        usedPercent,
        windowDurationMins: 300,
        resetsAt: "2026-10-30T13:17:00.000Z",
      },
    ],
  };
}

const unsupported: ServerProviderUsageLimits = {
  checkedAt,
  windows: [],
  unavailable: { reason: "unsupported" },
};

function claudeInstance(usageLimits: ServerProviderUsageLimits): ServerProvider {
  return {
    instanceId,
    driver: claude,
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: {
      status: "authenticated",
      type: "customEndpoint",
      label: "Custom API endpoint",
      endpoint: "http://127.0.0.1:8317",
    },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits,
  };
}

interface HubAccountInput {
  readonly id: string;
  readonly driver?: ProviderDriverKind;
  readonly models?: readonly string[];
  readonly limits: ServerProviderUsageLimits;
}

function hub(
  label: string,
  accounts: readonly HubAccountInput[],
  origin = "http://127.0.0.1:8317",
): UsageLimitSourceSnapshot {
  return {
    id: UsageLimitSourceId.make(label),
    kind: "cliproxy",
    label,
    origin,
    checkedAt,
    accounts: accounts.map((account) => ({
      id: account.id,
      driver: account.driver ?? claude,
      ...(account.models ? { models: account.models } : {}),
      usageLimits: account.limits,
    })),
  };
}

function shown(
  own: ServerProviderUsageLimits,
  sources: readonly UsageLimitSourceSnapshot[],
  model: string | null,
) {
  const resolved = resolveThreadDetailsLimits(
    instanceId,
    model,
    [claudeInstance(own)],
    sources,
    now,
  );
  if (resolved?.kind !== "pool") return resolved;
  return {
    kind: resolved.kind,
    rows: resolved.windows.map((window) => ({
      label: window.label,
      left: window.remainingPercent,
      accounts: window.members.length,
      from: poolSources(window),
    })),
  };
}

describe("resolveThreadDetailsLimits", () => {
  it("pools only the accounts the hub routes the model to, even of another driver", () => {
    const sources = [
      hub("Hub", [
        { id: "a.json", models: ["claude-opus-5-5"], limits: limitsAt(10) },
        { id: "c.json", driver: codex, models: ["gpt-5.6-sol"], limits: limitsAt(30) },
      ]),
    ];
    expect(shown(unsupported, sources, "gpt-5.6-sol[1m]")).toEqual({
      kind: "pool",
      rows: [{ label: "Session", left: 70, accounts: 1, from: { hubs: ["Hub"], signedIn: false } }],
    });
  });
});

describe("Magpie Command Code limits", () => {
  const entry = {
    at: checkedAt,
    quota: {
      provider: "commandcode-plan",
      windows: [
        { name: "5 hours", used: 24, resetsAt: "2026-10-30T13:00:00Z" },
        { name: "Weekly", used: 50, resetsAt: checkedAt },
        { name: "Credits", used: 10, display: "90 credits" },
      ],
    },
  };

  it("keeps current windows and credits without showing expired limits", () => {
    const result = commandCodeQuota(JSON.stringify({ "commandcode-plan/a": entry }), now);
    expect(result?.windows.map((item) => [item.kind, item.usedPercent])).toEqual([
      ["session", 24],
      ["other", 10],
    ]);
    expect(result?.credits).toBe("90 credits");
  });

  it("picks the newest valid commandcode-plan entry and returns null for malformed or missing data", () => {
    expect(commandCodeQuota("{", now)).toBeNull();
    expect(commandCodeQuota(JSON.stringify({ "other-provider/a": entry }), now)).toBeNull();
    const newerAt = "2026-10-30T11:59:30.000Z";
    const newer = {
      at: newerAt,
      quota: {
        provider: "commandcode-plan",
        windows: [{ name: "5 hours", used: 42, resetsAt: "2026-10-30T13:00:00Z" }],
      },
    };
    const result = commandCodeQuota(
      JSON.stringify({ "commandcode-plan/a": entry, "commandcode-plan/b": newer }),
      now,
    );
    expect(result?.at).toBe(newerAt);
    expect(result?.windows.map((item) => [item.kind, item.usedPercent])).toEqual([["session", 42]]);
  });
});

describe("generation speed", () => {
  it("counts overlapping tool waits once and excludes time outside the turn", () => {
    const elapsed = generationTimeMs(1000, 11000, [
      { start: 0, end: 2000 },
      { start: 4000, end: 7000 },
      { start: 5000, end: 8000 },
      { start: 10000, end: 13000 },
    ]);
    expect(elapsed).toBe(4000);
    expect(turnOutputRate(200, elapsed)).toBe(50);
  });
  it("freezes while a tool runs and reports no rate without generation time", () => {
    const waits = [{ start: 3000, end: Infinity }];
    expect(generationTimeMs(1000, 6000, waits)).toBe(2000);
    expect(generationTimeMs(1000, 16000, waits)).toBe(2000);
    expect(turnOutputRate(100, generationTimeMs(3000, 9000, waits))).toBeNull();
  });
});
