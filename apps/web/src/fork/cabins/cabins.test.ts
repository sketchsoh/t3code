import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  cabinBrief,
  cabinBriefGodOfText,
  cabinGroup,
  claimGroup,
  GOD_IDS,
  godChatBrief,
  godChatGroup,
  godOfChat,
  godOfThread,
  isGodChatThread,
  isReservedGodChatGroup,
  stripBriefOrLeadingFragment,
  withBrief,
  withoutBrief,
} from "./cabins";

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

  it("strips a server-truncated leading fragment of a known brief without touching user text", () => {
    const full = withBrief(cabinBrief("anubis"), "Run the test suite");
    const truncated = `…${full.slice(12)}`;
    expect(stripBriefOrLeadingFragment(truncated)).toBe("Run the test suite");

    const userText = "…a normal excerpt]\n\nSecond paragraph.";
    expect(stripBriefOrLeadingFragment(userText)).toBe(userText);
  });
});
