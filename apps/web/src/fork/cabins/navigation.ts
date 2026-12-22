/* oxlint-disable t3code/no-untranslated-copy -- fork cabins feature copy */
import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";

import { toastManager } from "../../components/ui/toast";
import { useComposerDraftStore } from "../../composerDraftStore";
import {
  readLastUsedProjectKey,
  resolveDefaultProjectRef,
  useNewThreadHandler,
} from "../../hooks/useHandleNewThread";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import {
  readEnvironmentThreadGroupsEnabled,
  readProjects,
  readThreadShells,
} from "../../state/entities";
import { readEnvironment } from "../../state/environments";
import { environmentPresentations, environmentSummaries } from "../../state/presentation";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { cabinGroup, GODS, type GodId } from "./cabins";
import {
  findGodChatThread,
  godChatCreateGuard,
  resolveHomeTarget,
  type HomeTarget,
} from "./cabinsHome";

/** The home project on the server, or null while either is out of reach. */
export function readHomeTarget(): HomeTarget | null {
  const presentations = appAtomRegistry.get(environmentPresentations.presentationsAtom);
  return resolveHomeTarget({
    environments: [...presentations.entries()].map(([environmentId, presentation]) => ({
      environmentId,
      label: presentation.entry.target.label,
    })),
    connectedEnvironmentIds: new Set<EnvironmentId>(
      appAtomRegistry.get(environmentSummaries.connectedEnvironmentIdsAtom),
    ),
    projects: readProjects(),
  });
}

/** Opens a god's own chat, whether or not it has messages yet. */
export function useOpenGod(): (god: GodId) => void {
  const navigate = useNavigate();
  return (god: GodId) => {
    const connectedIds = new Set<EnvironmentId>(
      appAtomRegistry.get(environmentSummaries.connectedEnvironmentIdsAtom),
    );
    const home = readHomeTarget();
    const threads = readThreadShells();
    const existing = findGodChatThread(god, threads, connectedIds, home);
    if (existing) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams({
          environmentId: existing.environmentId,
          threadId: existing.id,
        }),
      });
      return;
    }
    const pending = godChatCreateGuard.getPending(god, threads, connectedIds);
    if (pending) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(pending),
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
    if (god !== "hermes" && !readEnvironmentThreadGroupsEnabled(projectRef.environmentId)) {
      const label = readEnvironment(projectRef.environmentId)?.label ?? "this machine";
      toastManager.add({
        type: "warning",
        title: `Thread groups are turned off on ${label}`,
        description: `Turn on Thread groups in Labs settings before starting a thread in ${GODS[god].name}’s cabin.`,
      });
      return;
    }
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
