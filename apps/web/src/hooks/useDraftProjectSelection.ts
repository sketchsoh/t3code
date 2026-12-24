import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { useRef } from "react";
import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
import { moveDraftToProject } from "../lib/moveDraftToProject";
import { useNewThreadHandler } from "./useHandleNewThread";
import { useScratchProject } from "./useScratchProject";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";

export function useDraftProjectSelection(
  draftId: DraftId | null,
  activeProjectRef: ScopedProjectRef | null,
  activeProject: EnvironmentProject | null,
) {
  const { scratchEnvironmentId, scratchWorkspaceRootFor, openScratchProject } = useScratchProject();
  const openProjectDraft = useNewThreadHandler();
  const scratchTargetEnvironmentId = scratchEnvironmentId(activeProjectRef?.environmentId ?? null);
  const scratchWorkspaceRoot = scratchWorkspaceRootFor(scratchTargetEnvironmentId);
  const isScratchDraft =
    activeProject !== null &&
    isScratchProject(activeProject, scratchWorkspaceRootFor(activeProject.environmentId));

  // The picker can change the draft's target while the no-project home is
  // still being opened; a stale continuation must not retarget it again. Picking
  // a project clears the pending request, and the draft session is compared
  // against the store when the scratch project arrives.
  const pendingScratchRef = useRef<symbol | null>(null);
  const draftTargetKey = () => {
    const session = draftId ? useComposerDraftStore.getState().getDraftSession(draftId) : null;
    return session
      ? `${session.environmentId}:${session.projectId}:${session.logicalProjectKey}`
      : null;
  };
  const selectProject = (project: EnvironmentProject) => {
    if (!draftId) {
      return;
    }
    pendingScratchRef.current = null;
    if (!moveDraftToProject(draftId, project)) {
      const projectRef = scopeProjectRef(project.environmentId, project.id);
      const group = useComposerDraftStore.getState().getDraftSession(draftId)?.group;
      return group ? openProjectDraft(projectRef, { group }) : openProjectDraft(projectRef);
    }
  };
  const startScratch = async (): Promise<boolean> => {
    if (scratchTargetEnvironmentId === null || isScratchDraft) {
      return false;
    }
    const request = Symbol("scratch");
    pendingScratchRef.current = request;
    const requestedTarget = draftTargetKey();
    const project = await openScratchProject(scratchTargetEnvironmentId);
    if (!project || pendingScratchRef.current !== request || draftTargetKey() !== requestedTarget) {
      return false;
    }
    pendingScratchRef.current = null;
    await selectProject(project);
    return true;
  };

  return {
    scratchWorkspaceRoot,
    scratchWorkspaceRootFor,
    isScratchDraft,
    selectProject,
    startScratch,
  };
}
