import { describe, expect, it } from "vite-plus/test";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerSettings } from "@t3tools/contracts/settings";

import type { ProviderInstanceEntry } from "../../providerInstances";
import {
  CABIN_AGENTS_SETTINGS_KEY,
  checkCabinModelAvailability,
  modelSelectionsEqual,
  parseCabinAgentsFromServerSettings,
  resolveCabinJobModel,
  resolveCabinSubagentModel,
  serializeCabinAgentsPatch,
  withCabinAgentChoice,
} from "./cabinAgents";
import {
  cabinBrief,
  cabinBriefGodOfText,
  cabinGroup,
  godChatBrief,
  godChatGroup,
  GODS,
  stripBriefOrLeadingFragment,
  withBrief,
  withoutBrief,
} from "./cabins";
import { applyCabinBriefForSend, briefForCabinMessage } from "./cabinsHome";

const makeModel = (
  instanceId: string,
  model: string,
  optionId: string,
  value: string,
): ModelSelection =>
  ({ instanceId, model, options: [{ id: optionId, value }] }) as unknown as ModelSelection;

const makeEntry = (
  overrides: Partial<ProviderInstanceEntry> & {
    readonly authStatus?: "authenticated" | "unauthenticated";
  },
): ProviderInstanceEntry => {
  const { authStatus = "authenticated", ...rest } = overrides;
  return {
    instanceId: "antigravity" as ProviderInstanceId,
    driverKind: "antigravity",
    displayName: "Antigravity",
    enabled: true,
    installed: true,
    isAvailable: true,
    isDefault: true,
    status: "ready",
    snapshot: { auth: { status: authStatus } },
    models: [],
    ...rest,
  } as unknown as ProviderInstanceEntry;
};

describe("cabinAgents", () => {
  it("parses and serializes cabin agent settings under sourceControlHosts", () => {
    const customWork = makeModel("codex", "gpt-6.3-astra", "reasoningEffort", "high");
    const customSubagent = makeModel("claudeAgent", "claude-sonnet-5-6", "effort", "low");

    const config = withCabinAgentChoice({}, "aphrodite", {
      work: customWork,
      subagent: customSubagent,
    });
    const patch = serializeCabinAgentsPatch(config);
    const settings = {
      sourceControlHosts: patch,
    } as unknown as Pick<ServerSettings, "sourceControlHosts">;

    const parsed = parseCabinAgentsFromServerSettings(settings);
    expect(modelSelectionsEqual(resolveCabinJobModel("aphrodite", parsed), customWork)).toBe(true);
    expect(
      modelSelectionsEqual(resolveCabinSubagentModel("aphrodite", parsed), customSubagent),
    ).toBe(true);
    expect(modelSelectionsEqual(resolveCabinJobModel("anubis", parsed), GODS.anubis.work)).toBe(
      true,
    );
    expect(resolveCabinSubagentModel("anubis", parsed)).toBeNull();
  });

  it("ignores malformed persisted entries and removes a cabin when reset to defaults", () => {
    const bad = {
      sourceControlHosts: {
        [CABIN_AGENTS_SETTINGS_KEY]: {
          version: 1,
          cabins: {
            aphrodite: { work: { instanceId: "", model: "x" }, subagent: "nope" },
            zeus: { work: { instanceId: "codex", model: "gpt-6.3-astra" } },
          },
        },
      },
    } as unknown as Pick<ServerSettings, "sourceControlHosts">;
    expect(parseCabinAgentsFromServerSettings(bad)).toEqual({});

    const custom = withCabinAgentChoice({}, "pluto", {
      work: makeModel("codex", "gpt-6.3-astra", "reasoningEffort", "low"),
    });
    const reset = withCabinAgentChoice(custom, "pluto", { work: null });
    expect(reset).toEqual({});
  });

  it("generates and strips dynamic cabin briefs with subagent instructions", () => {
    const subagent = makeModel("claudeAgent", "claude-sonnet-5-6", "effort", "medium");
    const brief = cabinBrief("aphrodite", subagent);
    expect(brief).toContain("delegate_task");
    expect(brief).toContain(
      '{"providerInstanceId":"claudeAgent","model":"claude-sonnet-5-6","options":{"effort":"medium"}}',
    );
    expect(brief).toContain("do not switch models silently");

    const message = withBrief(brief, "Polish the settings row");
    expect(cabinBriefGodOfText(message)).toBe("aphrodite");
    expect(withoutBrief(message)).toBe("Polish the settings row");
    expect(stripBriefOrLeadingFragment(message.replace(/\s+/g, " "))).toBe(
      "Polish the settings row",
    );
  });

  it("updates existing god chats on A -> B -> A and updates cabin threads when subagent changes", () => {
    const modelB = makeModel("codex", "gpt-6.3-astra", "reasoningEffort", "high");
    const subB = makeModel("claudeAgent", "claude-sonnet-5-6", "effort", "low");

    const firstA = applyCabinBriefForSend({
      threadGroupId: godChatGroup("aphrodite").id,
      messageText: "First",
      hasAttachments: false,
      existingUserMessageTexts: [],
      cabinAgents: {},
    });
    expect(firstA).toBe(withBrief(godChatBrief("aphrodite"), "First"));

    const switchToB = applyCabinBriefForSend({
      threadGroupId: godChatGroup("aphrodite").id,
      messageText: "Second",
      hasAttachments: false,
      existingUserMessageTexts: [firstA],
      cabinAgents: { aphrodite: { work: modelB, subagent: subB } },
    });
    expect(switchToB).toContain('"model":"gpt-6.3-astra"');
    expect(switchToB).toContain('"model":"claude-sonnet-5-6"');

    const backToA = applyCabinBriefForSend({
      threadGroupId: godChatGroup("aphrodite").id,
      messageText: "Third",
      hasAttachments: false,
      existingUserMessageTexts: [firstA, switchToB],
      cabinAgents: {},
    });
    expect(backToA).toBe(withBrief(godChatBrief("aphrodite"), "Third"));

    const cabinDefault = withBrief(cabinBrief("anubis"), "Run checks");
    const updatedCabin = briefForCabinMessage(
      { group: cabinGroup("anubis") },
      [cabinDefault],
      "Run more checks",
      { anubis: { subagent: subB } },
    );
    expect(updatedCabin).toBe(withBrief(cabinBrief("anubis", subB), "Run more checks"));
  });

  it("reports unavailable providers and models without silent fallback", () => {
    const selection = makeModel("codex", "gpt-6.3-astra", "reasoningEffort", "medium");
    const codexId = "codex" as ProviderInstanceId;

    expect(checkCabinModelAvailability(selection, [], new Map(), "Dern's Server")).toEqual({
      available: false,
      reason: 'Provider "codex" is not available on Dern\'s Server.',
    });

    expect(
      checkCabinModelAvailability(
        selection,
        [
          makeEntry({
            instanceId: codexId,
            displayName: "Codex",
            status: "error",
            authStatus: "unauthenticated",
          }),
        ],
        new Map([[codexId, [{ slug: "gpt-6.3-astra", name: "GPT-6.3 Astra" }]]]),
        "Dern's Server",
      ),
    ).toEqual({
      available: false,
      reason: "Codex is signed out on Dern's Server.",
    });

    expect(
      checkCabinModelAvailability(
        selection,
        [makeEntry({ instanceId: codexId, displayName: "Codex" })],
        new Map([[codexId, [{ slug: "other-model", name: "Other" }]]]),
        "Dern's Server",
      ),
    ).toEqual({
      available: false,
      reason: 'Model "gpt-6.3-astra" is not offered by Codex on Dern\'s Server.',
    });

    expect(
      checkCabinModelAvailability(
        selection,
        [makeEntry({ instanceId: codexId, displayName: "Codex" })],
        new Map([
          [codexId, [{ slug: "gpt-6.3-astra", name: "GPT-6.3 Astra", isUnavailable: true }]],
        ]),
        "Dern's Server",
      ),
    ).toEqual({
      available: false,
      reason: 'Model "gpt-6.3-astra" is unavailable on Dern\'s Server.',
    });

    expect(
      checkCabinModelAvailability(
        selection,
        [makeEntry({ instanceId: codexId, displayName: "Codex" })],
        new Map([[codexId, [{ slug: "gpt-6.3-astra", name: "GPT-6.3 Astra" }]]]),
        "Dern's Server",
      ),
    ).toEqual({ available: true, reason: null });
  });
});
