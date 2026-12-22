import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import { cabinBrief, cabinGroup, godChatGroup, withBrief } from "./cabins";
import {
  applyCabinBriefForSend,
  createGodChatGuard,
  extractBriefPrefix,
  isPreferredHomeServerLabel,
  normalizeMachineLabel,
  resolveCabinBriefForSend,
} from "./cabinsHome";

describe("home server label matching", () => {
  it("normalises curly and straight apostrophes, case and whitespace", () => {
    expect(normalizeMachineLabel("  Dern\u2019s   Server ")).toBe("dern's server");
    expect(normalizeMachineLabel("DERN'S SERVER")).toBe("dern's server");
    expect(isPreferredHomeServerLabel("Dern\u2019s Server")).toBe(true);
    expect(isPreferredHomeServerLabel("dern's  server")).toBe(true);
    expect(isPreferredHomeServerLabel("Laptop")).toBe(false);
  });
});

describe("god chat duplicate-create guard", () => {
  it("runs creation only once for concurrent sends and reuses the created ref", async () => {
    const guard = createGodChatGuard();
    let resolveCreate!: (value: { environmentId: EnvironmentId; threadId: ThreadId }) => void;
    const create = vi.fn(
      () =>
        new Promise<{ environmentId: EnvironmentId; threadId: ThreadId }>((resolve) => {
          resolveCreate = resolve;
        }),
    );

    const first = guard.run("aphrodite", create);
    const second = guard.run("aphrodite", create);
    expect(create).toHaveBeenCalledTimes(1);

    const ref = {
      environmentId: EnvironmentId.make("env-1"),
      threadId: ThreadId.make("thread-1"),
    };
    resolveCreate(ref);
    expect(await Promise.all([first, second])).toEqual([ref, ref]);

    const third = await guard.run("aphrodite", create);
    expect(third).toEqual(ref);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("allows retry after a failed create", async () => {
    const guard = createGodChatGuard();
    const ref = {
      environmentId: EnvironmentId.make("env-1"),
      threadId: ThreadId.make("thread-2"),
    };
    const create = vi
      .fn<() => Promise<typeof ref | null>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(ref);

    await expect(guard.run("anubis", create)).rejects.toThrow("offline");
    expect(await guard.run("anubis", create)).toEqual(ref);
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe("cabin brief-once logic", () => {
  it("prefixes the first user message in a claimed cabin thread only once", () => {
    const groupId = cabinGroup("aphrodite").id;
    const brief = cabinBrief("aphrodite");

    const first = applyCabinBriefForSend({
      threadGroupId: groupId,
      messageText: "Polish the header",
      hasAttachments: false,
      existingUserMessageTexts: [],
    });
    expect(first).toBe(withBrief(brief, "Polish the header"));
    expect(extractBriefPrefix(first)).toBe(`${brief}\n\n`);

    const second = applyCabinBriefForSend({
      threadGroupId: groupId,
      messageText: "Now reduce the shadow",
      hasAttachments: false,
      existingUserMessageTexts: [first],
    });
    expect(second).toBe("Now reduce the shadow");
  });

  it("skips hermes, god chats, slash commands, and empty or attachment-only messages", () => {
    const groupId = cabinGroup("anubis").id;
    expect(
      resolveCabinBriefForSend({
        threadGroupId: null,
        messageText: "Hello",
        hasAttachments: false,
        existingUserMessageTexts: [],
      }),
    ).toBeNull();
    expect(
      resolveCabinBriefForSend({
        threadGroupId: cabinGroup("hermes").id,
        messageText: "Hello",
        hasAttachments: false,
        existingUserMessageTexts: [],
      }),
    ).toBeNull();
    expect(
      resolveCabinBriefForSend({
        threadGroupId: godChatGroup("anubis").id,
        messageText: "Hello",
        hasAttachments: false,
        existingUserMessageTexts: [],
      }),
    ).toBeNull();
    expect(
      resolveCabinBriefForSend({
        threadGroupId: groupId,
        messageText: "/compact",
        hasAttachments: false,
        existingUserMessageTexts: [],
      }),
    ).toBeNull();
    expect(
      resolveCabinBriefForSend({
        threadGroupId: groupId,
        messageText: "   ",
        hasAttachments: true,
        existingUserMessageTexts: [],
      }),
    ).toBeNull();
    expect(
      resolveCabinBriefForSend({
        threadGroupId: groupId,
        messageText: "Run checks",
        hasAttachments: false,
        existingUserMessageTexts: ["/compact", "   "],
      }),
    ).toBe(cabinBrief("anubis"));
  });
});
