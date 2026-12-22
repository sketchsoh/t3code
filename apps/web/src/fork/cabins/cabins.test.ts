import { describe, expect, it } from "vite-plus/test";
import {
  cabinBrief,
  cabinGroup,
  claimGroup,
  GOD_IDS,
  godChatBrief,
  godOfChat,
  godOfThread,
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
    }
  });

  it("strips only our own brief", () => {
    for (const god of GOD_IDS) {
      expect(withoutBrief(withBrief(cabinBrief(god), "Hi [there]"))).toBe("Hi [there]");
      expect(withoutBrief(withBrief(godChatBrief(god), "Hi"))).toBe("Hi");
    }
    expect(withoutBrief("[note] keep")).toBe("[note] keep");
  });
});
