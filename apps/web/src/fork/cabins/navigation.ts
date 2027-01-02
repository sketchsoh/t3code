/* oxlint-disable t3code/no-untranslated-copy -- fork cabins feature copy */
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type AnyRouter, useNavigate, useRouter } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";

import { toastManager } from "../../components/ui/toast";
import { useComposerDraftStore } from "../../composerDraftStore";
import {
  readLastUsedProjectKey,
  resolveDefaultProjectRef,
  useNewThreadHandler,
} from "../../hooks/useHandleNewThread";
import { getClientSettings } from "../../hooks/useSettings";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import {
  readEnvironmentThreadGroupsEnabled,
  readProjects,
  readThreadShells,
} from "../../state/entities";
import { readEnvironment } from "../../state/environments";
import { environmentPresentations, environmentSummaries } from "../../state/presentation";
import { environmentProjects } from "../../state/projects";
import { buildThreadRouteParams, resolveThreadRouteTarget } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { cabinGroup, godChatGroup, GODS, type GodId } from "./cabins";
import { resolveCabinJobModel } from "./cabinAgents";
import {
  findGodChatDraft,
  findGodChatThread,
  godChatCreateGuard,
  resolveHomeTarget,
  type HomeTarget,
} from "./cabinsHome";

let lastHomeTarget: HomeTarget | null = null;

/** The home project on the server, or null while either is out of reach. Stable while unchanged. */
export const homeTargetAtom = Atom.make((get): HomeTarget | null => {
  const next = resolveHomeTarget({
    environments: [...get(environmentPresentations.presentationsAtom).entries()].map(
      ([environmentId, presentation]) => ({
        environmentId,
        label: presentation.entry.target.label,
      }),
    ),
    connectedEnvironmentIds: new Set(get(environmentSummaries.connectedEnvironmentIdsAtom)),
    projects: get(environmentProjects.projectsAtom),
  });
  if (
    next?.environmentId !== lastHomeTarget?.environmentId ||
    next?.projectId !== lastHomeTarget?.projectId
  ) {
    lastHomeTarget = next;
  }
  return lastHomeTarget;
}).pipe(Atom.withLabel("fork-cabins-home-target"));

export const readHomeTarget = () => appAtomRegistry.get(homeTargetAtom);

function readGodChatDraft(router: AnyRouter, god: GodId, home: HomeTarget | null) {
  const { getDraftSession, getDraftSessionByLogicalProjectKey } = useComposerDraftStore.getState();
  const route = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  const openSession = route?.kind === "draft" ? getDraftSession(route.draftId) : null;
  const project = readProjects().find(
    (candidate) =>
      candidate.id === home?.projectId && candidate.environmentId === home.environmentId,
  );
  return findGodChatDraft(
    god,
    {
      open:
        route?.kind === "draft" && openSession ? { ...openSession, draftId: route.draftId } : null,
      stored: project
        ? getDraftSessionByLogicalProjectKey(
            deriveLogicalProjectKeyFromSettings(
              project,
              selectProjectGroupingSettings(getClientSettings()),
            ),
            godChatGroup(god).id,
          )
        : null,
    },
    home,
  );
}

/** Opens a god's own chat, whether or not it has messages yet. */
export function useOpenGod(): (god: GodId) => void {
  const navigate = useNavigate();
  const router = useRouter();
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
    const draftId = readGodChatDraft(router, god, home);
    if (draftId) {
      void navigate({ to: "/draft/$draftId", params: { draftId } });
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
      useComposerDraftStore
        .getState()
        .setModelSelection(opened.draftId, resolveCabinJobModel(god), {
          explicit: true,
          replaceOptions: true,
        });
    });
  };
}
