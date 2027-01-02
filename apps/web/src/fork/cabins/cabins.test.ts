import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import {
  cabinBrief,
  buildGodThreadIndex,
  cabinBriefGodOfText,
  cabinGroup,
  claimGroup,
  filterNonGodCaptains,
  GOD_IDS,
  GODS,
  godCaptainOfThread,
  godChatBrief,
  godChatGroup,
  HERMES_FORWARD_PREFIX,
  godOfCaptainThread,
  godOfChat,
  godOfThread,
  hiddenAsGodChat,
  isCabinTaggedGroupId,
  isGodChatThread,
  nativeCaptainGodOfThread,
  normalizeForGodCaptainMove,
  resolveGodOfThread,
  isOlympusGroup,
  isReservedGodChatGroup,
  modelName,
  providerDisplayName,
  stripBriefOrLeadingFragment,
  withBrief,
  withoutBrief,
} from "./cabins";
import { buildCabinAndCaptainMenuItem } from "./claim";

describe("cabin ownership", () => {
  it("falls back to Hermes for anything unclaimed", () => {
    for (const id of [
      null,
      undefined,
      "",
      "mission-x",
      "race-abc",
      "cabin-zeus",
      "race-cabin_zeus-1",
    ])
      expect(godOfThread(id)).toBe("hermes");
  });

  it("keeps a race together through repeated claims", () => {
    const race = { id: "race-1234-ab-cd", name: "Night scenes" };
    const first = claimGroup(race, "aphrodite");
    const second = claimGroup(first, "anubis");
    expect(godOfThread(first?.id)).toBe("aphrodite");
    expect(godOfThread(second?.id)).toBe("anubis");
    expect(second?.name).toBe("Night scenes");
    expect(claimGroup(second, "hermes")).toEqual(race);
  });

  it("round-trips every god and keeps chats out of cabins", () => {
    for (const god of GOD_IDS) {
      expect(godOfThread(cabinGroup(god).id)).toBe(god);
      expect(godOfChat(cabinGroup(god).id)).toBeNull();
      expect(isReservedGodChatGroup(cabinGroup(god).id)).toBe(false);
      expect(isReservedGodChatGroup(godChatGroup(god).id)).toBe(true);
    }
  });

  it("recognises a god chat only in the home environment and home project", () => {
    const home = {
      environmentId: EnvironmentId.make("home-env"),
      projectId: ProjectId.make("home-proj"),
    };
    const matching = {
      ...home,
      group: godChatGroup("aphrodite"),
    };
    expect(isGodChatThread(matching, home)).toBe("aphrodite");
    expect(
      isGodChatThread({ ...matching, environmentId: EnvironmentId.make("other-env") }, home),
    ).toBeNull();
    expect(
      isGodChatThread({ ...matching, projectId: ProjectId.make("other-proj") }, home),
    ).toBeNull();
    expect(isGodChatThread(matching, null)).toBeNull();
    // A thread the god launched starts in the same group, but it is work and stays visible.
    const launched = { ...matching, id: "mcp:123" };
    expect(isGodChatThread(launched, home)).toBeNull();
    expect(hiddenAsGodChat(launched, home)).toBe(false);
    expect(hiddenAsGodChat(launched, null)).toBe(false);
  });

  it("strips only exact generated briefs and leaves user brackets untouched", () => {
    for (const god of GOD_IDS) {
      expect(withoutBrief(withBrief(cabinBrief(god), "Hi [there]"))).toBe("Hi [there]");
      expect(withoutBrief(withBrief(godChatBrief(god), "Hi"))).toBe("Hi");
      expect(cabinBriefGodOfText(withBrief(cabinBrief(god), "Hi"))).toBe(god);
    }
    expect(withoutBrief("[note] keep")).toBe("[note] keep");
    const senior = "[You are a senior engineer]\n\nReview this diff.";
    expect(withoutBrief(senior)).toBe(senior);
    const fakeCabin = "[Cabin: Zeus. Read something.]\n\nHi there.";
    expect(withoutBrief(fakeCabin)).toBe(fakeCabin);
    const multiParagraph = "[You are testing this]\n\nParagraph 1.\n\nParagraph 2.";
    expect(withoutBrief(multiParagraph)).toBe(multiParagraph);
    expect(cabinBriefGodOfText(fakeCabin)).toBeNull();
  });

  it("gives each god the exact settings its new threads need", () => {
    for (const god of GOD_IDS.filter((id) => id !== "hermes")) {
      const brief = godChatBrief(god);
      expect(brief).toContain("native T3 captain");
      expect(brief).toContain("delegate_task");
      expect(brief).not.toContain("t3_thread_launch");
      expect(brief).not.toContain("t3_thread_group");
      expect(brief).toContain("Start at most 4 jobs at once");
      expect(brief).toContain(`"model":"${GODS[god].work.model}"`);
      expect(brief).toContain(cabinBrief(god));
      expect(brief).toContain(HERMES_FORWARD_PREFIX);
    }
    expect(godChatBrief("aphrodite")).toContain(
      '{"providerInstanceId":"antigravity","model":"gemini-helium","options":{"thought_level":"medium"}}',
    );
  });

  it("has Hermes forward other cabins' work to their god chat instead of launching it", () => {
    const hermes = GODS.hermes;
    const brief = godChatBrief("hermes");
    expect(brief).toContain("t3_thread_send");
    expect(brief).toContain(HERMES_FORWARD_PREFIX);
    expect(brief).toContain("god-<id>");
    expect(brief).toContain("mcp:");
    expect(brief).toContain("t3_thread_list");
    expect(brief).toContain(`"model":"${GODS.hermes.work.model}"`);
    expect(brief).toContain("delegate_task");
    expect(brief).not.toContain("t3_thread_launch");
    expect(brief).not.toContain("t3_thread_group");
    expect(brief).not.toContain(`"model":"${GODS.aphrodite.work.model}"`);
    for (const god of GOD_IDS.filter((id) => id !== "hermes")) {
      expect(brief).toContain(`"${godChatGroup(god).id}"`);
      expect(brief).not.toContain(JSON.stringify(cabinGroup(god)));
      if (GODS[god].work.model !== hermes.work.model) {
        expect(brief).not.toContain(`"model":"${GODS[god].work.model}"`);
      }
    }
  });

  it("hides a chat brief in search excerpts, whole or cut", () => {
    for (const god of GOD_IDS) {
      const collapsed = withBrief(godChatBrief(god), "Hi there").replace(/\s+/g, " ");
      expect(stripBriefOrLeadingFragment(collapsed)).toBe("Hi there");
      expect(stripBriefOrLeadingFragment(`…${collapsed.slice(-60)}`)).toBe("Hi there");
      expect(stripBriefOrLeadingFragment(`${collapsed.slice(0, 90)}…`)).toBe("");
    }
  });

  it("still hides a chat brief written before a god's job or model changed", () => {
    const old = godChatBrief("pluto")
      .replace("Quota and spending", "Money")
      .replaceAll("deepseek-v4.1-flash", "deepseek-v3");
    expect(old).not.toBe(godChatBrief("pluto"));
    expect(withoutBrief(withBrief(old, "Hi\n\nthere"))).toBe("Hi\n\nthere");
  });

  it("hides chats by group alone only while the home is unknown", () => {
    const home = {
      environmentId: EnvironmentId.make("home-env"),
      projectId: ProjectId.make("home-proj"),
    };
    const stray = { ...home, projectId: ProjectId.make("other"), group: godChatGroup("pluto") };
    expect(hiddenAsGodChat(stray, home)).toBe(false);
    expect(hiddenAsGodChat(stray, null)).toBe(true);
    expect(hiddenAsGodChat({ ...stray, ...home }, home)).toBe(true);
    expect(hiddenAsGodChat({ ...home, group: cabinGroup("pluto") }, null)).toBe(false);
  });

  it("strips a server-truncated leading fragment of a known brief without touching user text", () => {
    const full = withBrief(cabinBrief("anubis"), "Run the test suite");
    const truncated = `…${full.slice(12)}`;
    expect(stripBriefOrLeadingFragment(truncated)).toBe("Run the test suite");

    // Collapsed single-space excerpts shaped like ThreadSearch.ts buildSnippet() output.
    const collapsed = full.replace(/\s+/g, " ").trim();
    expect(stripBriefOrLeadingFragment(collapsed)).toBe("Run the test suite");
    expect(stripBriefOrLeadingFragment(`…${collapsed.slice(18)}`)).toBe("Run the test suite");
    const midBriefOnly = `…${cabinBrief("aphrodite").slice(10, 48)}…`;
    expect(stripBriefOrLeadingFragment(midBriefOnly)).toBe("");

    const userText = "…a normal excerpt]\n\nSecond paragraph.";
    expect(stripBriefOrLeadingFragment(userText)).toBe(userText);
  });

  it("formats short model names and provider display names", () => {
    expect(modelName("claude-opus-5-6")).toBe("Opus 5.6");
    expect(modelName("gpt-6.3-astra")).toBe("GPT-6.3 Astra");
    expect(modelName("gemini-helium")).toBe("Gemini Helium");
    expect(modelName("gemini-4-neon")).toBe("Gemini 4 Neon");
    expect(modelName("opencode-go/deepseek-v4.1-flash")).toBe("DeepSeek V4.1 Flash");
    expect(modelName("custom/unknown-model")).toBe("custom/unknown-model");
    expect(providerDisplayName("opencode")).toBe("OpenCode");
    expect(providerDisplayName("claudeAgent")).toBe("Claude");
  });

  it("maps native captain threads and their assigned workers back to their god", () => {
    const captain = {
      environmentId: "server",
      id: "captain-aphrodite",
      group: { id: "god-aphrodite", name: "Aphrodite" },
      captain: { promotedAt: "2027-01-01T00:00:00Z" },
      lineage: { parentThreadId: null, rootThreadId: "captain-aphrodite" },
    };
    const child = {
      environmentId: "server",
      id: "child",
      group: { id: "work", name: "Work" },
      lineage: {
        parentThreadId: "captain-aphrodite",
        rootThreadId: "captain-aphrodite",
        relationshipToParent: "subagent",
      },
    };
    const claimed = {
      environmentId: "desktop",
      id: "claimed",
      delegatedFrom: { environmentId: "server", threadId: "captain-aphrodite" },
      lineage: { parentThreadId: null, rootThreadId: "claimed" },
    };
    const unclaimed = {
      environmentId: "desktop",
      id: "unclaimed",
      lineage: { parentThreadId: null, rootThreadId: "unclaimed" },
    };
    const index = buildGodThreadIndex([captain, child, claimed, unclaimed]);
    expect(nativeCaptainGodOfThread(child, index)).toBe("aphrodite");
    expect(nativeCaptainGodOfThread(claimed, index)).toBe("aphrodite");
    expect(resolveGodOfThread(child, index)).toBe("aphrodite");
    expect(resolveGodOfThread(claimed, index)).toBe("aphrodite");
    expect(resolveGodOfThread(unclaimed, index)).toBe("hermes");
  });

  it("keeps olympus groups across repeated cabin claims and hands back to Hermes", () => {
    const start = { id: "olympus-12345678-1234-1234-1234-1234567890ab", name: "Olympus" };
    expect(isOlympusGroup(start.id)).toBe(true);
    expect(godOfThread(start.id)).toBe("hermes");

    const claimed1 = claimGroup(start, "aphrodite");
    expect(claimed1).toEqual({
      id: "olympus-cabin_aphrodite-12345678-1234-1234-1234-1234567890ab",
      name: "Olympus",
    });
    expect(isOlympusGroup(claimed1?.id)).toBe(true);
    expect(godOfThread(claimed1?.id)).toBe("aphrodite");

    const claimed2 = claimGroup(claimed1, "hephaestus");
    expect(claimed2).toEqual({
      id: "olympus-cabin_hephaestus-12345678-1234-1234-1234-1234567890ab",
      name: "Olympus",
    });
    expect(claimed2?.id.length).toBeLessThanOrEqual(64);
    expect(isOlympusGroup(claimed2?.id)).toBe(true);
    expect(godOfThread(claimed2?.id)).toBe("hephaestus");

    const backToHermes = claimGroup(claimed2, "hermes");
    expect(backToHermes).toEqual(start);
    expect(godOfThread(backToHermes?.id)).toBe("hermes");
  });

  it("identifies cabin-tagged groups, native god captains, and non-god captains", () => {
    expect(isCabinTaggedGroupId("cabin-aphrodite")).toBe(true);
    expect(isCabinTaggedGroupId("race-cabin_anubis-123")).toBe(true);
    expect(isCabinTaggedGroupId("olympus-cabin_pluto-123")).toBe(true);
    expect(isCabinTaggedGroupId("race-123")).toBe(false);
    expect(isCabinTaggedGroupId("custom-group")).toBe(false);
    expect(isCabinTaggedGroupId(null)).toBe(false);

    const godCaptain = {
      environmentId: "server",
      id: "captain-aphrodite",
      group: { id: "god-aphrodite", name: "Aphrodite" },
      captain: { promotedAt: "2027-01-01T00:00:00Z" },
      lineage: { parentThreadId: null, rootThreadId: "captain-aphrodite" },
    };
    const otherCaptain = {
      environmentId: "server",
      id: "captain-custom",
      group: null,
      captain: { promotedAt: "2027-01-01T00:00:00Z" },
      lineage: { parentThreadId: null, rootThreadId: "captain-custom" },
    };
    const worker = {
      environmentId: "server",
      id: "worker-1",
      group: { id: "cabin-aphrodite", name: "Aphrodite" },
      lineage: {
        parentThreadId: "captain-aphrodite",
        rootThreadId: "captain-aphrodite",
        relationshipToParent: "subagent",
      },
    };
    const threads = [godCaptain, otherCaptain, worker];
    const index = buildGodThreadIndex(threads);
    expect(
      godOfCaptainThread({ environmentId: "server", threadId: "captain-aphrodite" }, threads),
    ).toBe("aphrodite");
    expect(
      godOfCaptainThread({ environmentId: "server", threadId: "captain-custom" }, threads),
    ).toBeNull();
    expect(godCaptainOfThread(worker, index)).toEqual({
      environmentId: "server",
      threadId: "captain-aphrodite",
      god: "aphrodite",
    });
    expect(
      filterNonGodCaptains(
        [
          { environmentId: "server", id: "captain-aphrodite", title: "Aphrodite" },
          { environmentId: "server", id: "captain-custom", title: "Release Captain" },
        ],
        threads,
      ),
    ).toEqual([{ environmentId: "server", id: "captain-custom", title: "Release Captain" }]);
  });

  it("builds one menu with gods and non-god captains separated by a divider", () => {
    const item = buildCabinAndCaptainMenuItem({
      label: "Move to cabin",
      availability: { ok: true },
      disabled: false,
      checkedGod: (god) => god === "aphrodite",
      nonGodCaptains: [{ id: "captain-custom", title: "Release Captain" }],
    });
    expect(item.disabled).toBe(false);
    expect(item.children?.map((child) => child.id)).toEqual([
      "cabin:aphrodite",
      "cabin:anubis",
      "cabin:hephaestus",
      "cabin:pluto",
      "cabin:hermes",
      "captain:captain-custom",
    ]);
    expect(item.children?.[0]?.checked).toBe(true);
    expect(item.children?.[5]?.separatorBefore).toBe(true);
  });

  it("normalizes threads under a native god captain so non-god captains remain listed", () => {
    const godCaptain = {
      environmentId: "server",
      id: "captain-anubis",
      group: { id: "god-anubis", name: "Anubis" },
      captain: { promotedAt: "2027-01-01T00:00:00Z" },
      lineage: { parentThreadId: null, rootThreadId: "captain-anubis" },
    };
    const underGod = {
      environmentId: "server",
      id: "worker-1",
      group: null,
      lineage: {
        parentThreadId: "captain-anubis",
        rootThreadId: "captain-anubis",
        relationshipToParent: "subagent",
      },
    };
    const underRegular = {
      environmentId: "server",
      id: "worker-2",
      group: null,
      lineage: {
        parentThreadId: "captain-custom",
        rootThreadId: "captain-custom",
        relationshipToParent: "subagent",
      },
    };
    const otherCaptain = {
      environmentId: "server",
      id: "captain-custom",
      group: null,
      captain: { promotedAt: "2027-01-01T00:00:00Z" },
      lineage: { parentThreadId: null, rootThreadId: "captain-custom" },
    };
    const normalized = normalizeForGodCaptainMove(
      [underGod, underRegular],
      [godCaptain, otherCaptain, underGod, underRegular],
    );
    expect(normalized[0]?.lineage?.relationshipToParent).toBeNull();
    expect(normalized[0]?.lineage?.parentThreadId).toBeNull();
    expect(normalized[1]?.lineage?.relationshipToParent).toBe("subagent");
    expect(normalized[1]?.lineage?.parentThreadId).toBe("captain-custom");
  });
});
