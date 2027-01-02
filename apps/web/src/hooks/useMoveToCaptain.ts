import { captainsFor, type ListedCaptain } from "@t3tools/client-runtime/state/captain";
import {
  captainClaimEnvironments,
  type CaptainMove,
  sendCaptainMoves,
} from "@t3tools/client-runtime/state/captain-moves";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { msg, useMessages } from "gt-react";

import { offerCaptainLink } from "../captainLinkStore";
import { stackedThreadToast, toastManager } from "../components/ui/toast";
import {
  buildGodThreadIndex,
  claimGroup,
  filterNonGodCaptains,
  godCaptainOfThread,
  godOfCaptainThread,
  isCabinTaggedGroupId,
  normalizeForGodCaptainMove,
  type GodThreadLike,
} from "../fork/cabins/cabins";
import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  readEnvironmentCaptainsEnabled,
  readThreadShell,
  readThreadShells,
} from "../state/entities";
import { environmentServerConfigsAtom } from "../state/server";
import { environmentThreadShells, threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { showThreadUndoNotice } from "./showThreadUndoNotice";

/** The captains that take threads now, the newest first. */
export const readCaptains = () =>
  appAtomRegistry
    .get(environmentThreadShells.listedCaptainsAtom)
    .filter(({ environmentId }) => readEnvironmentCaptainsEnabled(environmentId));

/** The machines that hand threads to captains on other machines. */
export const readCaptainClaims = () =>
  captainClaimEnvironments(appAtomRegistry.get(environmentServerConfigsAtom));

/** The captains these threads can move to now, the newest first. */
export const readCaptainsFor = (threads: ReadonlyArray<EnvironmentThreadShell>) =>
  captainsFor(threads, readCaptains(), readCaptainClaims());

/** Non-god captains these threads can move to now, the newest first. */
export const readNonGodCaptainsFor = (threads: ReadonlyArray<EnvironmentThreadShell>) => {
  const allThreads = readThreadShells() as unknown as readonly GodThreadLike[];
  const normalized = normalizeForGodCaptainMove(
    threads as unknown as readonly GodThreadLike[],
    allThreads,
  ) as ReadonlyArray<EnvironmentThreadShell>;
  return filterNonGodCaptains(readCaptainsFor(normalized), allThreads);
};

/**
 * Moves threads to a captain, or takes them back from the one that runs them.
 * For god captains and cabin-tagged threads, keeps cabin group and captain ownership in sync.
 * Both directions can be undone.
 */
export function useMoveToCaptain() {
  const m = useMessages();
  const assign = useAtomCommand(threadEnvironment.assignCaptain, { reportFailure: false });
  const moveLinked = useAtomCommand(threadEnvironment.moveLinkedToCaptain, {
    reportFailure: false,
  });
  const setThreadGroup = useAtomCommand(threadEnvironment.setGroup, { reportFailure: false });
  const updateGroup = async (
    thread: ScopedThreadRef,
    group: ThreadGroup | null,
    expectedGroup: ThreadGroup | null,
  ) =>
    setThreadGroup({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.threadId,
        group,
        expectedGroup,
      },
    });
  return async (threads: ReadonlyArray<ScopedThreadRef>, move: CaptainMove) => {
    const moves = "to" in move;
    const allShells = readThreadShells();
    const godIndex = buildGodThreadIndex(allShells as unknown as readonly GodThreadLike[]);
    const targetGod = moves
      ? godOfCaptainThread(move.to, allShells as unknown as readonly GodThreadLike[])
      : null;
    const send = (batch: ReadonlyArray<ScopedThreadRef>, direction: CaptainMove) =>
      sendCaptainMoves(batch, direction, {
        assign: (thread, input) =>
          assign({
            environmentId: thread.environmentId,
            input: { threadId: thread.threadId, move: input },
          }),
        moveLinked: (captain, thread, input) =>
          moveLinked({
            environmentId: captain.environmentId,
            input: {
              captainThreadId: captain.threadId,
              environmentId: thread.environmentId,
              threadId: thread.threadId,
              move: input,
            },
          }),
        offerLink: offerCaptainLink,
      });
    const moving = threads
      .filter((thread) => !(moves && readThreadShell(thread)?.captain))
      .map((thread) => {
        const shell = readThreadShell(thread);
        const previousGroup = shell?.group ?? null;
        const oldGodCaptain =
          moves && shell ? godCaptainOfThread(shell as unknown as GodThreadLike, godIndex) : null;
        const previousCaptainRef =
          "to" in move &&
          oldGodCaptain &&
          (oldGodCaptain.environmentId !== move.to.environmentId ||
            oldGodCaptain.threadId !== move.to.threadId)
            ? scopeThreadRef(
                oldGodCaptain.environmentId as EnvironmentId,
                oldGodCaptain.threadId as ScopedThreadRef["threadId"],
              )
            : null;
        const nextGroup = isCabinTaggedGroupId(previousGroup?.id)
          ? claimGroup(previousGroup, moves ? (targetGod ?? "hermes") : "hermes")
          : previousGroup;
        const changesGroup = (nextGroup?.id ?? null) !== (previousGroup?.id ?? null);
        return {
          thread,
          previousGroup,
          nextGroup,
          changesGroup,
          previousCaptainRef,
          claim: ThreadUndo.begin("captain", scopedThreadKey(thread)),
        };
      });
    const directBatch = moving.filter((entry) => entry.previousCaptainRef === null);
    const switchingBatch = moving.filter((entry) => entry.previousCaptainRef !== null);
    const resultsByKey = new Map<
      string,
      {
        readonly result: Awaited<ReturnType<typeof send>>[number];
        readonly rollbackFailed?: boolean;
      }
    >();
    if (directBatch.length > 0) {
      const directResults = await send(
        directBatch.map(({ thread }) => thread),
        move,
      );
      directBatch.forEach(({ thread }, index) => {
        resultsByKey.set(scopedThreadKey(thread), { result: directResults[index]! });
      });
    }
    if (switchingBatch.length > 0 && moves) {
      await Promise.all(
        switchingBatch.map(async ({ thread, previousCaptainRef }) => {
          const [detached] = await send([thread], { from: previousCaptainRef! });
          if (detached!._tag !== "Success") {
            resultsByKey.set(scopedThreadKey(thread), { result: detached! });
            return;
          }
          const [attached] = await send([thread], move);
          if (attached!._tag !== "Success") {
            const [restored] = await send([thread], { to: previousCaptainRef! });
            resultsByKey.set(scopedThreadKey(thread), {
              result: attached!,
              rollbackFailed: restored!._tag !== "Success",
            });
            return;
          }
          resultsByKey.set(scopedThreadKey(thread), { result: attached! });
        }),
      );
    }
    await Promise.all(
      moving.map(
        async ({ claim, thread, previousGroup, nextGroup, changesGroup, previousCaptainRef }) => {
          const { result, rollbackFailed } = resultsByKey.get(scopedThreadKey(thread))!;
          if (result._tag === "Success") {
            if (changesGroup) {
              await updateGroup(thread, nextGroup, previousGroup);
            }
            showThreadUndoNotice({
              action: moves ? "MovedToCaptain" : "RemovedFromCaptain",
              claim,
              undo: async () => {
                const [undone] = await send(
                  [thread],
                  moves ? { from: move.to } : { to: move.from },
                );
                if (undone!._tag !== "Success") {
                  return undone!._tag === "Declined"
                    ? { _tag: "Refused", message: m(msg("The machines are not linked.")) }
                    : undone!;
                }
                if (previousCaptainRef !== null) {
                  await send([thread], { to: previousCaptainRef });
                }
                if (changesGroup) {
                  await updateGroup(thread, previousGroup, nextGroup);
                }
                return undone!;
              },
              failureTitle: moves
                ? msg("Could not remove the thread from the captain")
                : msg("Could not move the thread to the captain"),
            });
            return;
          }
          claim.finish();
          if (rollbackFailed) {
            toastManager.add(
              stackedThreadToast({
                type: "error",
                title: m(msg("Could not move the thread to the new captain")),
                description: m(
                  msg(
                    "The thread was removed from its previous captain and could not be restored. It currently has no captain.",
                  ),
                ),
              }),
            );
            return;
          }
          if (result._tag === "Declined" || isAtomCommandInterrupted(result)) return;
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: moves
                ? m(msg("Could not move the thread to the captain"))
                : m(msg("Could not remove the thread from the captain")),
              description:
                thrownErrorMessage(squashAtomCommandFailure(result), m) ??
                m(msg("An error occurred.")),
            }),
          );
        },
      ),
    );
  };
}

export const threadRefsOf = (threads: ReadonlyArray<EnvironmentThreadShell>) =>
  threads.map((thread) => scopeThreadRef(thread.environmentId, thread.id));

export const captainRefOf = (captain: Pick<ListedCaptain, "environmentId" | "id">) =>
  scopeThreadRef(captain.environmentId, captain.id);
