import type { OrchestrationGetTurnDiffResult } from "@t3tools/contracts/checkpointDiff";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as Cause from "effect/Cause";
import { Atom, AtomRegistry } from "effect/reactivity";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { describe, expect, it } from "vite-plus/test";

import {
  artifactProjectionSignature,
  awaitAsyncResultValue,
  classifyArtifactImageTarget,
  extractArtifactTextSignature,
  hostFileLinks,
  markdownImages,
  parseRows,
  resolveDiffFromResult,
  reuseEqualArtifacts,
  sameArtifacts,
  unavailableArtifactMessage,
} from "./artifactLogic";
import { createThreadDrawerCoordinator } from "../railAdapter";
import type { MissionDrawer } from "../stores";
import type { MissionArtifact } from "../source";

const DIFF_PATCH = [
  "diff --git a/src/table.css b/src/table.css",
  "index 1111111..2222222 100644",
  "--- a/src/table.css",
  "+++ b/src/table.css",
  "@@ -1,2 +1,2 @@",
  "-color: gray;",
  "+color: #f5f5f5;",
].join("\n");

describe("artifact diff loading (N5)", () => {
  it("waits for an atom that starts in AsyncResult.initial() to succeed", async () => {
    const registry = AtomRegistry.make();
    const diffAtom = Atom.make<AsyncResult.AsyncResult<OrchestrationGetTurnDiffResult, Error>>(
      AsyncResult.initial(),
    );
    const pending = awaitAsyncResultValue({
      registry,
      atom: diffAtom,
      timeoutMs: 2_000,
    });
    queueMicrotask(() => {
      registry.set(
        diffAtom,
        AsyncResult.success({
          diff: DIFF_PATCH,
          files: [],
        } as unknown as OrchestrationGetTurnDiffResult),
      );
    });
    const result = await pending;
    expect(AsyncResult.isSuccess(result)).toBe(true);
    const lines = AsyncResult.isSuccess(result)
      ? resolveDiffFromResult(result.value, "src/table.css")
      : null;
    expect(lines).toEqual(["@@ -1,2 +1,2 @@", "-color: gray;", "+color: #f5f5f5;"]);
  });

  it("returns AsyncResult.failure when the diff atom fails", async () => {
    const registry = AtomRegistry.make();
    const diffAtom = Atom.make<AsyncResult.AsyncResult<OrchestrationGetTurnDiffResult, Error>>(
      AsyncResult.initial(),
    );
    const pending = awaitAsyncResultValue({
      registry,
      atom: diffAtom,
      timeoutMs: 2_000,
    });
    queueMicrotask(() => {
      registry.set(diffAtom, AsyncResult.failure(Cause.fail(new Error("boom"))));
    });
    const result = await pending;
    expect(AsyncResult.isFailure(result)).toBe(true);
  });
});

describe("per-thread drawer and terminal coordinator (N6)", () => {
  function setup() {
    const drawers = new Map<string, MissionDrawer | null>();
    const terminals = new Map<string, boolean>();
    const writes: string[] = [];
    const coordinator = createThreadDrawerCoordinator({
      readThreadDrawer: (key) => drawers.get(key) ?? null,
      writeThreadDrawer: (key, value) => {
        writes.push(`drawer:${key}:${String(value)}`);
        drawers.set(key, value);
      },
      readTerminalOpen: (key) => terminals.get(key) ?? false,
      writeTerminalOpen: (key, open) => {
        writes.push(`terminal:${key}:${String(open)}`);
        terminals.set(key, open);
      },
    });
    return { drawers, terminals, writes, coordinator };
  }

  it("isolates terminals and timelines between two threads", () => {
    const { drawers, terminals, writes, coordinator } = setup();
    terminals.set("Desktop:a", true);
    terminals.set("Desktop:b", true);

    drawers.set("Desktop:a", "timeline");
    coordinator.onThreadDrawerChange("Desktop:a", null, "timeline");

    expect(terminals.get("Desktop:a")).toBe(false);
    expect(terminals.get("Desktop:b")).toBe(true);
    expect(coordinator.readActiveDrawer("Desktop:a")).toBe("timeline");
    expect(coordinator.readActiveDrawer("Desktop:b")).toBe("terminal");
    expect(writes).toEqual(["terminal:Desktop:a:false"]);
  });

  it("clears timeline only for the thread whose terminal opens", () => {
    const { drawers, terminals, coordinator } = setup();
    drawers.set("Desktop:a", "timeline");
    drawers.set("Desktop:b", "timeline");

    terminals.set("Desktop:a", true);
    coordinator.onThreadTerminalChange("Desktop:a", false, true);

    expect(drawers.get("Desktop:a")).toBeNull();
    expect(drawers.get("Desktop:b")).toBe("timeline");
    expect(coordinator.readActiveDrawer("Desktop:a")).toBe("terminal");
    expect(coordinator.readActiveDrawer("Desktop:b")).toBe("timeline");
  });
});

describe("artifact streaming memoization (N8)", () => {
  const baseProjection = (text: string): OrchestrationV2ThreadProjection =>
    ({
      messages: [
        {
          id: "m1",
          runId: "r1",
          createdAt: "2026-12-19T00:00:00.000Z",
          text,
          attachments: [],
        },
      ],
      checkpoints: [],
    }) as unknown as OrchestrationV2ThreadProjection;

  it("ignores streaming prose changes that do not alter artifact structure", () => {
    const first = artifactProjectionSignature(baseProjection("Working on it"));
    const second = artifactProjectionSignature(baseProjection("Working on it, almost done..."));
    expect(second).toBe(first);
  });

  it("changes signature when a markdown image appears", () => {
    const first = artifactProjectionSignature(baseProjection("Rendering preview"));
    const second = artifactProjectionSignature(
      baseProjection("Rendering preview ![Shot](https://example.com/a.png)"),
    );
    expect(second).not.toBe(first);
  });

  it("reuses the previous artifact array when elements are equal", () => {
    const artifact: MissionArtifact = {
      id: "Desktop:t1:diff:c1:a.ts",
      threadKey: "Desktop:t1",
      name: "a.ts",
      kind: "diff",
      createdAt: "2026-12-19T00:00:00.000Z",
      runId: "r1",
      messageId: "m1",
      url: null,
      width: 640,
      height: 360,
      versions: [{ id: "v1", label: "Checkpoint diff", preview: { status: "idle" } }],
    };
    const prev = [artifact];
    const next = [{ ...artifact, versions: [{ ...artifact.versions[0]! }] }];
    expect(sameArtifacts(prev, next)).toBe(true);
    expect(reuseEqualArtifacts(prev, next)).toBe(prev);
  });
});

describe("artifact image target and type wording (N22)", () => {
  it("classifies remote URLs, workspace files, and external host files", () => {
    expect(classifyArtifactImageTarget("https://example.com/a.png", "/repo")).toEqual({
      kind: "url",
      url: "https://example.com/a.png",
    });
    expect(classifyArtifactImageTarget("/repo/out/shot.png", "/repo")).toEqual({
      kind: "host-file",
      path: "/repo/out/shot.png",
      insideWorkspace: true,
    });
    expect(classifyArtifactImageTarget("file:///tmp/shot.png", "/repo")).toEqual({
      kind: "host-file",
      path: "/tmp/shot.png",
      insideWorkspace: false,
    });
  });

  it("uses artifact-type-specific unavailable wording", () => {
    expect(unavailableArtifactMessage("image")).toMatch(/image/i);
    expect(unavailableArtifactMessage("document")).toMatch(/document/i);
    expect(unavailableArtifactMessage("page")).toMatch(/page/i);
    expect(unavailableArtifactMessage("diff")).toMatch(/checkpoint/i);
  });
});

describe("host file links", () => {
  it("keeps files on the host, decoded, and leaves cited web pages out", () => {
    const text =
      "[Report](/work/my%20report.html#top), [Sheet](</work/a b.csv>), [Docs](https://example.com/a.pdf), [Code](/work/main.ts)";
    expect(hostFileLinks(text)).toEqual([
      { label: "Report", path: "/work/my report.html", kind: "page" },
      { label: "Sheet", path: "/work/a b.csv", kind: "document" },
    ]);
    expect(extractArtifactTextSignature("Done.")).not.toBe(extractArtifactTextSignature(text));
  });
});

describe("markdown images", () => {
  it("reads bracketed targets and skips examples in code", () => {
    const text = [
      "![Core tab](</tmp/with space/core.png>)",
      "`![inline](/tmp/inline.png)`",
      "```md",
      "![fenced](/tmp/fenced.png)",
      "```",
      "![Plain](/tmp/plain.png)",
    ].join("\n");
    expect(markdownImages(text)).toEqual([
      { alt: "Core tab", target: "/tmp/with space/core.png" },
      { alt: "Plain", target: "/tmp/plain.png" },
    ]);
  });
});

describe("table rows", () => {
  it("keeps separators and line breaks inside quotes, and evens out short rows", () => {
    const text = 'name,note\r\n"Doe, J","two\nlines"\nonly\n';
    expect(parseRows(text, ",", 8, 5)).toEqual([
      ["name", "note"],
      ["Doe, J", "two\nlines"],
      ["only", ""],
    ]);
  });
});
