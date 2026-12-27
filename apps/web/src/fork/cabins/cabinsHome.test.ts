import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it, vi } from "vite-plus/test";

import { DraftId } from "../../composerDraftStore";
import {
  cabinBrief,
  cabinGroup,
  DERN_CODE_REPO_KEY,
  GOD_IDS,
  godChatBrief,
  godChatGroup,
  withBrief,
  withoutBrief,
} from "./cabins";
import {
  applyCabinBriefForSend,
  briefForCabinMessage,
  buildGodSuggestions,
  createGodChatGuard,
  extractBriefPrefix,
  findGodChatDraft,
  findGodChatThread,
  formatCabinNeedsYou,
  hiddenAsGodDraft,
  isPreferredHomeServerLabel,
  normalizeMachineLabel,
  PENDING_GOD_CHAT_TTL_MS,
  resolveCabinBriefForSend,
  resolveHomeTarget,
} from "./cabinsHome";

describe("home server label matching", () => {
  it("normalises curly and straight apostrophes, case and whitespace", () => {
    expect(normalizeMachineLabel("  Dern\u2019s   Server ")).toBe("dern's server");
    expect(normalizeMachineLabel("DERN'S SERVER")).toBe("dern's server");
    expect(isPreferredHomeServerLabel("Dern\u2019s Server")).toBe(true);
    expect(isPreferredHomeServerLabel("dern's  server")).toBe(true);
    expect(isPreferredHomeServerLabel("Laptop")).toBe(false);
  });

  it("resolves home strictly to Dern’s Server with dern-code and never falls back", () => {
    const laptopEnv = EnvironmentId.make("laptop");
    const serverEnv = EnvironmentId.make("server");
    const dernCode = ProjectId.make("dern-code");
    const otherProjects = [
      {
        environmentId: laptopEnv,
        id: ProjectId.make("laptop-dern-code"),
        repositoryIdentity: {
          canonicalKey: DERN_CODE_REPO_KEY,
        } as unknown as Parameters<
          typeof resolveHomeTarget
        >[0]["projects"][number]["repositoryIdentity"],
      },
    ];
    expect(
      resolveHomeTarget({
        environments: [{ environmentId: laptopEnv, label: "Laptop" }],
        connectedEnvironmentIds: new Set([laptopEnv]),
        projects: otherProjects,
      }),
    ).toBeNull();

    expect(
      resolveHomeTarget({
        environments: [
          { environmentId: laptopEnv, label: "Laptop" },
          { environmentId: serverEnv, label: "Dern\u2019s Server" },
        ],
        connectedEnvironmentIds: new Set([laptopEnv, serverEnv]),
        projects: [
          ...otherProjects,
          {
            environmentId: serverEnv,
            id: dernCode,
            repositoryIdentity: {
              canonicalKey: DERN_CODE_REPO_KEY,
            } as unknown as Parameters<
              typeof resolveHomeTarget
            >[0]["projects"][number]["repositoryIdentity"],
          },
        ],
      }),
    ).toEqual({ environmentId: serverEnv, projectId: dernCode });
  });
});

describe("god chat duplicate-create guard and pending lifecycle", () => {
  it("runs creation only once for concurrent sends and drops pending once synced or offline", async () => {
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

    const env = EnvironmentId.make("env-1");
    const threadId = ThreadId.make("thread-1");
    const ref = { environmentId: env, threadId };
    resolveCreate(ref);
    expect(await Promise.all([first, second])).toEqual([ref, ref]);

    expect(guard.getPending("aphrodite", [], new Set([env]))).toEqual(ref);
    // Sync delivered the shell -> drop pending immediately.
    expect(
      guard.getPending(
        "aphrodite",
        [{ environmentId: env, projectId: ProjectId.make("dern-code"), id: threadId }],
        new Set([env]),
      ),
    ).toBeNull();
    // Subsequent lookup stays cleared.
    expect(guard.getPending("aphrodite", [], new Set([env]))).toBeNull();

    // Disconnecting the environment drops pending too.
    guard.rememberCreated("anubis", ref);
    expect(guard.getPending("anubis", [], new Set())).toBeNull();

    // Pending entry expires after PENDING_GOD_CHAT_TTL_MS.
    let fakeNow = 1_000;
    const timed = createGodChatGuard(() => fakeNow);
    timed.rememberCreated("pluto", ref, fakeNow);
    expect(timed.getPending("pluto", [], new Set([env]))).toEqual(ref);
    fakeNow += PENDING_GOD_CHAT_TTL_MS;
    expect(timed.getPending("pluto", [], new Set([env]))).toBeNull();
  });

  it("finds existing god chats only within the home environment and project", () => {
    const home = {
      environmentId: EnvironmentId.make("server"),
      projectId: ProjectId.make("dern-code"),
    };
    const otherThread = {
      id: ThreadId.make("wrong-proj"),
      environmentId: home.environmentId,
      projectId: ProjectId.make("other"),
      group: godChatGroup("aphrodite"),
      archivedAt: null,
      createdAt: "2026-12-22T00:00:00.000Z",
      updatedAt: "2026-12-22T02:00:00.000Z",
    };
    const homeThread = {
      id: ThreadId.make("real-god"),
      environmentId: home.environmentId,
      projectId: home.projectId,
      group: godChatGroup("aphrodite"),
      archivedAt: null,
      createdAt: "2026-12-22T00:00:00.000Z",
      updatedAt: "2026-12-22T01:00:00.000Z",
    };
    expect(
      findGodChatThread("aphrodite", [otherThread, homeThread], new Set([home.environmentId]), home)
        ?.id,
    ).toBe(homeThread.id);
    expect(
      findGodChatThread("aphrodite", [otherThread], new Set([home.environmentId]), home),
    ).toBeNull();
  });
});

describe("cabin brief-once and handoff logic", () => {
  it("re-sends the brief when the most recent brief belonged to another cabin", () => {
    const aphrodite = cabinGroup("aphrodite");
    const anubis = cabinGroup("anubis");
    const aphroditeMsg = withBrief(cabinBrief("aphrodite"), "Polish header");
    const anubisMsg = withBrief(cabinBrief("anubis"), "Check layout");

    // Most recent brief is Aphrodite -> no duplicate brief.
    expect(briefForCabinMessage({ group: aphrodite }, [aphroditeMsg], "More polish")).toBe(
      "More polish",
    );
    // Moved to Anubis -> needs Anubis brief.
    expect(briefForCabinMessage({ group: anubis }, [aphroditeMsg], "Verify at 900px")).toBe(
      withBrief(cabinBrief("anubis"), "Verify at 900px"),
    );
    // Moved back to Aphrodite after Anubis -> needs Aphrodite brief again.
    expect(
      briefForCabinMessage({ group: aphrodite }, [aphroditeMsg, anubisMsg], "Fix contrast"),
    ).toBe(withBrief(cabinBrief("aphrodite"), "Fix contrast"));
    // Unloaded history -> send the brief.
    expect(briefForCabinMessage({ group: aphrodite }, null, "First check")).toBe(
      withBrief(cabinBrief("aphrodite"), "First check"),
    );
  });

  it("prefixes once and skips unclaimed threads, slash commands, and empty/attachment-only", () => {
    const groupId = cabinGroup("anubis").id;
    const first = applyCabinBriefForSend({
      threadGroupId: cabinGroup("aphrodite").id,
      messageText: "Polish the header",
      hasAttachments: false,
      existingUserMessageTexts: [],
    });
    expect(extractBriefPrefix(first)).toBe(`${cabinBrief("aphrodite")}\n\n`);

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

  it("tells every god who it is and how to start work, once per chat", () => {
    for (const god of GOD_IDS) {
      const threadGroupId = godChatGroup(god).id;
      const send = (messageText: string, existingUserMessageTexts: readonly string[] | null) =>
        applyCabinBriefForSend({
          threadGroupId,
          messageText,
          hasAttachments: false,
          existingUserMessageTexts,
        });
      const first = send("The picker is slow", []);
      expect(first).toBe(withBrief(godChatBrief(god), "The picker is slow"));
      expect(withoutBrief(first)).toBe("The picker is slow");
      expect(send("A bit faster", [first])).toBe("A bit faster");
      // A chat that began without instructions still gets them with its next message.
      expect(send("Now do it", ["Hello"])).toBe(withBrief(godChatBrief(god), "Now do it"));
      expect(send("/compact", [])).toBe("/compact");
      // Older instructions are replaced, and a launched thread not yet moved keeps its cabin brief.
      const older = first.replace(
        god === "hermes" ? "routing it is your first move" : "starting it is your first move",
        "start it",
      );
      expect(older).not.toBe(first);
      expect(send("Now do it", [older])).toBe(withBrief(godChatBrief(god), "Now do it"));
      expect(send("Slower", [withBrief(cabinBrief("anubis"), "Check it")])).toBe("Slower");
    }
  });

  it("uses neutral labels for race runs and quotes titles in suggestions", () => {
    expect(formatCabinNeedsYou(1)).toBe("1 needs you");
    expect(formatCabinNeedsYou(2)).toBe("2 need you");
    const raceItem = {
      id: ThreadId.make("r1"),
      environmentId: EnvironmentId.make("e1"),
      projectId: ProjectId.make("p1"),
      title: "Night scene (claude-opus-5-6)",
      group: { id: "race-cabin_aphrodite-123", name: "Night scene" },
      createdAt: "2026-12-22T00:00:00.000Z",
      updatedAt: "2026-12-22T00:00:00.000Z",
      needsYou: true,
      working: false,
    };
    const suggestions = buildGodSuggestions("aphrodite", {
      threads: [raceItem],
      needsYou: [raceItem],
      working: [],
      needsYouCount: 1,
    });
    expect(suggestions.join(" ")).toContain("“Night scene”");
    expect(suggestions.join(" ")).not.toContain("claude-opus");
  });
});

describe("findGodChatDraft", () => {
  const home = {
    environmentId: EnvironmentId.make("server"),
    projectId: ProjectId.make("dern-code"),
  };
  const draft = (id: string, god: "aphrodite" | "anubis") => ({
    ...home,
    draftId: DraftId.make(id),
    group: godChatGroup(god),
  });

  it("stays on the god's open draft, even with the server offline", () => {
    const open = draft("open", "aphrodite");
    const stored = draft("stored", "aphrodite");
    expect(findGodChatDraft("aphrodite", { open, stored }, home)).toBe("open");
    expect(findGodChatDraft("aphrodite", { open, stored: null }, null)).toBe("open");
  });

  it("returns to the god's stored draft from any other page", () => {
    const stored = draft("stored", "aphrodite");
    expect(findGodChatDraft("aphrodite", { open: null, stored }, home)).toBe("stored");
    expect(findGodChatDraft("aphrodite", { open: draft("other", "anubis"), stored }, home)).toBe(
      "stored",
    );
  });

  it("ignores drafts of other gods, cabins and projects", () => {
    const cabin = { ...draft("cabin", "aphrodite"), group: cabinGroup("aphrodite") };
    const elsewhere = { ...draft("elsewhere", "aphrodite"), projectId: ProjectId.make("other") };
    for (const other of [draft("other", "anubis"), cabin, elsewhere]) {
      expect(findGodChatDraft("aphrodite", { open: other, stored: other }, home)).toBeNull();
    }
    expect(findGodChatDraft("aphrodite", { open: null, stored: null }, home)).toBeNull();
  });
});

describe("hiddenAsGodDraft", () => {
  const home = {
    environmentId: EnvironmentId.make("server"),
    projectId: ProjectId.make("dern-code"),
  };
  const chat = (group: { id: string; name: string }, archivedAt: string | null = null) => ({
    ...home,
    id: ThreadId.make("chat"),
    group,
    archivedAt,
  });
  const draft = { ...home, group: godChatGroup("anubis") };

  it("hides a draft its god reopens", () => {
    expect(hiddenAsGodDraft(draft, [], home)).toBe(true);
    expect(hiddenAsGodDraft(draft, [chat(godChatGroup("pluto"))], home)).toBe(true);
    expect(hiddenAsGodDraft(draft, [chat(godChatGroup("anubis"), "2026-01-01")], home)).toBe(true);
  });

  it("lists a draft its god cannot reopen because the god has a chat", () => {
    expect(hiddenAsGodDraft(draft, [chat(godChatGroup("anubis"))], home)).toBe(false);
  });

  it("lists ordinary and cabin drafts", () => {
    expect(hiddenAsGodDraft({ ...home, group: null }, [], home)).toBe(false);
    expect(hiddenAsGodDraft({ ...home, group: cabinGroup("anubis") }, [], home)).toBe(false);
  });
});
