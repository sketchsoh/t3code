import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";

import { useComposerDraftStore } from "../../composerDraftStore";
import {
  readLastUsedProjectKey,
  resolveDefaultProjectRef,
  useNewThreadHandler,
} from "../../hooks/useHandleNewThread";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readProjects, readThreadShells } from "../../state/entities";
import { environmentSummaries } from "../../state/presentation";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { cabinGroup, GODS, type GodId } from "./cabins";
import { findGodChatThread, godChatCreateGuard } from "./cabinsHome";

/** Opens a god's own chat, whether or not it has messages yet. */
export function useOpenGod(): (god: GodId) => void {
  const navigate = useNavigate();
  return (god: GodId) => {
    const connectedIds = new Set<EnvironmentId>(
      appAtomRegistry.get(environmentSummaries.connectedEnvironmentIdsAtom),
    );
    const existing = findGodChatThread(god, readThreadShells(), connectedIds);
    if (existing) {
      const ref = { environmentId: existing.environmentId, threadId: existing.id };
      godChatCreateGuard.rememberCreated(god, ref);
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(ref),
      });
      return;
    }
    const remembered = godChatCreateGuard.getCreated(god);
    if (remembered && connectedIds.has(remembered.environmentId)) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(remembered),
      });
      return;
    }
    void navigate({
      to: "/god/$god",
      params: { god },
    });
  };
}

/** Opens the new thread page for a thread that starts claimed by the god. */
export function useNewCabinThread(): (god: GodId) => void {
  const openNewThread = useNewThreadHandler();
  return (god: GodId) => {
    const projectRef = resolveDefaultProjectRef(
      readProjects(),
      useUiStateStore.getState().projectOrder,
      readLastUsedProjectKey(),
    );
    if (!projectRef) return;
    const group = god === "hermes" ? undefined : cabinGroup(god);
    void openNewThread(projectRef, {
      envMode: "worktree",
      ...(group ? { group } : {}),
    }).then((opened) => {
      if (!opened) return;
      useComposerDraftStore.getState().setModelSelection(opened.draftId, GODS[god].work, {
        explicit: true,
        replaceOptions: true,
      });
    });
  };
}
