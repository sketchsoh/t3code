import {
  executeConnectedEnvironmentHttpRequest,
  withOrchestrationProtocolHeader,
} from "@t3tools/client-runtime/state/environmentHttpAuth";
import { createEnvironmentCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { boundedSnapshotProjection } from "@t3tools/shared/orchestrationV2BoundedSnapshot";
import * as Effect from "effect/Effect";

import { connectionAtomRuntime } from "../../../connection/runtime";
import { appAtomRegistry } from "../../../rpc/atomRegistry";
import { extractArtifactTextSignature, type ArtifactMessage } from "./artifactLogic";

export interface WholeThread {
  /** Only the messages that hold a file, so a long thread stays small. */
  readonly messages: readonly ArtifactMessage[];
  readonly messageIds: ReadonlySet<string>;
  readonly checkpoints: OrchestrationV2ThreadProjection["checkpoints"];
}

const MAX_PAGES = 40;
const TIMEOUT_MS = 60_000;

/** Every row of a thread. The chat itself only loads the newest ones and folds finished work. */
const readRows = createEnvironmentCommand(connectionAtomRuntime, {
  label: "fork:mission:whole-thread",
  execute: Effect.fn("fork.mission.readWholeThread")(function* (input: {
    readonly threadId: ThreadId;
    readonly signal?: AbortSignal;
  }) {
    if (input.signal?.aborted) return null;
    const params = { threadId: input.threadId };
    const compact = { compactIds: "1", compactItemBodies: "1" };
    const snapshot = { params, query: { ...compact, compactTurnItems: "1" } };
    const newest = yield* executeConnectedEnvironmentHttpRequest({
      group: "orchestration",
      method: "GET",
      url: (urls) => urls.threadBoundedSnapshot(snapshot),
      timeoutMs: TIMEOUT_MS,
      request: ({ client, headers }) =>
        client.threadBoundedSnapshot({
          ...snapshot,
          headers: withOrchestrationProtocolHeader(headers),
        }),
    });
    if (input.signal?.aborted) return null;
    const projection = boundedSnapshotProjection(newest);
    const pages: (readonly OrchestrationV2ProjectedTurnItem[])[] = [projection.visibleTurnItems];
    let cursor = newest.hasMoreHistory ? newest.historyCursor : null;
    for (let page = 0; cursor !== null && page < MAX_PAGES; page += 1) {
      if (input.signal?.aborted) return null;
      const request = { params, query: { ...compact, cursor, throughStart: "1" as const } };
      const older = yield* executeConnectedEnvironmentHttpRequest({
        group: "orchestration",
        method: "GET",
        url: (urls) => urls.threadHistoryPage(request),
        timeoutMs: TIMEOUT_MS,
        request: ({ client, headers }) =>
          client.threadHistoryPage({
            ...request,
            headers: withOrchestrationProtocolHeader(headers),
          }),
      });
      if (input.signal?.aborted) return null;
      pages.unshift(older.items);
      cursor = older.hasMoreHistory && older.nextCursor !== cursor ? older.nextCursor : null;
    }
    return { rows: pages.flat(), checkpoints: projection.checkpoints };
  }),
});

export function collectThreadFiles(
  rows: readonly OrchestrationV2ProjectedTurnItem[],
): Pick<WholeThread, "messages" | "messageIds"> {
  const messages: ArtifactMessage[] = [];
  const messageIds = new Set<string>();
  for (const { item } of rows) {
    if (item.type === "user_message" || item.type === "assistant_message") {
      messageIds.add(String(item.messageId));
      const attachments = item.attachments ?? [];
      if (attachments.length === 0 && extractArtifactTextSignature(item.text) === "") continue;
      messages.push({
        id: String(item.messageId),
        role: item.type === "user_message" ? "user" : "assistant",
        runId: item.runId,
        createdAt: item.startedAt ?? item.updatedAt,
        text: item.text,
        attachments,
      });
    }
  }
  return { messages, messageIds };
}

export async function readWholeThread(
  ref: ScopedThreadRef,
  signal?: AbortSignal,
): Promise<WholeThread | null> {
  if (signal?.aborted) return null;
  const result = await runAtomCommand(
    appAtomRegistry,
    readRows,
    {
      environmentId: ref.environmentId,
      input: { threadId: ref.threadId, ...(signal ? { signal } : {}) },
    },
    { reportFailure: false },
  );
  if (signal?.aborted) return null;
  return result._tag === "Success" && result.value !== null
    ? { ...collectThreadFiles(result.value.rows), checkpoints: result.value.checkpoints }
    : null;
}
