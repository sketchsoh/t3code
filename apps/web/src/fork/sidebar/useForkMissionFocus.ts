/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import {
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ScopedProjectRef, type ScopedThreadRef } from "@t3tools/contracts/environment";
import { type ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

import { toastManager } from "../../components/ui/toast";
import { newMessageId, newThreadId } from "../../lib/utils";
import { usePanelAnimationSettings } from "../../panelAnimations";
import { readEnvironmentThreadGroupsEnabled } from "../../state/entities";
import { readEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { exitMissionFocus } from "./sidebarMissionState";

const EMPTY_THREADS: readonly EnvironmentThreadShell[] = [];

function threadShellKey(thread: Pick<EnvironmentThreadShell, "environmentId" | "id">): string {
  return scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
}

export function useForkMissionFocus({
  missionFocusGroupId,
  threads,
  allThreads,
  sidebarContentRef,
  scrollSidebarToTop,
  projectByKey,
  connectedEnvironmentIds,
  isMobile,
  setOpenMobile,
  handleNewThread,
  checkThreadOperations,
  attemptSettle,
  navigateToThread,
}: {
  readonly missionFocusGroupId: string | null;
  readonly threads: readonly EnvironmentThreadShell[];
  /** Includes the environments hidden by the sidebar filter. */
  readonly allThreads: readonly EnvironmentThreadShell[];
  readonly sidebarContentRef: RefObject<HTMLDivElement | null>;
  readonly scrollSidebarToTop: (pane: HTMLDivElement) => void;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
  readonly isMobile: boolean;
  readonly setOpenMobile: (open: boolean) => void;
  readonly handleNewThread: (
    projectRef: ScopedProjectRef,
    options?: { group?: ThreadGroup },
  ) => Promise<unknown>;
  readonly checkThreadOperations: (
    members: readonly EnvironmentThreadShell[],
    allowSettled?: boolean,
  ) => boolean;
  readonly attemptSettle: (
    ref: ScopedThreadRef,
    options?: { coSettlingKeys?: ReadonlySet<string> },
  ) => void;
  readonly navigateToThread: (threadRef: ScopedThreadRef) => Promise<void>;
}) {
  const startMissionTurn = useOrchestrationCommand(threadEnvironment.startTurn);
  const panelAnimations = usePanelAnimationSettings();
  const isMember = (thread: EnvironmentThreadShell) =>
    thread.group?.id === missionFocusGroupId && thread.archivedAt === null;
  const missionMembers = missionFocusGroupId === null ? EMPTY_THREADS : threads.filter(isMember);
  const hiddenMissionMembers =
    missionFocusGroupId === null ? 0 : allThreads.filter(isMember).length - missionMembers.length;
  const missionGroup = missionMembers[0]?.group ?? null;
  const visibleMissionId = missionGroup?.id ?? null;
  const previousMissionId = useRef(visibleMissionId);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears focus when the loaded shells lose the group
  useEffect(() => {
    if (missionFocusGroupId !== null && visibleMissionId === null) exitMissionFocus();
  }, [missionFocusGroupId, visibleMissionId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the entering pane at the top of the sidebar viewport
  useLayoutEffect(() => {
    const previous = previousMissionId.current;
    previousMissionId.current = visibleMissionId;
    const pane = sidebarContentRef.current;
    if (previous === visibleMissionId || !pane) return;
    scrollSidebarToTop(pane);
    if (!panelAnimations.active) return;
    const animation = pane.animate(
      [
        { opacity: 0, transform: `translateX(${visibleMissionId === null ? -8 : 8}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ],
      { duration: panelAnimations.durationMs, easing: "cubic-bezier(.2,.8,.2,1)" },
    );
    return () => animation.cancel();
  }, [
    visibleMissionId,
    sidebarContentRef,
    scrollSidebarToTop,
    panelAnimations.active,
    panelAnimations.durationMs,
  ]);

  const missionDestination = () => {
    const member = missionMembers.find((candidate) => {
      const { environmentId, projectId } = candidate;
      const project = projectByKey.get(`${environmentId}:${projectId}`);
      return (
        project !== undefined &&
        project.archivedAt == null &&
        connectedEnvironmentIds.includes(environmentId) &&
        readEnvironmentThreadGroupsEnabled(environmentId) &&
        readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
      );
    });
    if (!member) {
      toastManager.add({ type: "error", title: "No writable project for this group" });
    }
    return member;
  };

  const newMissionThread = () => {
    if (!missionGroup) return;
    const member = missionDestination();
    if (!member) return;
    if (isMobile) setOpenMobile(false);
    void handleNewThread(scopeProjectRef(member.environmentId, member.projectId), {
      group: missionGroup,
    });
  };

  const briefMission = async (prompt: string) => {
    if (!missionGroup) return;
    const member = missionDestination();
    if (!member) return;
    const threadId = newThreadId();
    const createdAt = new Date().toISOString();
    const { environmentId, projectId, modelSelection, runtimeMode } = member;
    const interactionMode = "default";
    const result = await startMissionTurn({
      environmentId,
      input: {
        threadId,
        message: { messageId: newMessageId(), role: "user", text: prompt, attachments: [] },
        runtimeMode,
        interactionMode,
        bootstrap: {
          createThread: {
            projectId,
            title: "Mission briefing",
            modelSelection,
            runtimeMode,
            interactionMode,
            branch: null,
            worktreePath: null,
            createdAt,
            group: missionGroup,
          },
        },
        createdAt,
      },
    });
    if (result._tag === "Success") void navigateToThread(scopeThreadRef(environmentId, threadId));
  };

  const settleMission = (members: readonly EnvironmentThreadShell[]) => {
    const unsettled = members.filter((member) => member.settledOverride !== "settled");
    if (!checkThreadOperations(unsettled, true)) return;
    const coSettlingKeys = new Set(unsettled.map(threadShellKey));
    for (const member of unsettled) {
      attemptSettle(scopeThreadRef(member.environmentId, member.id), { coSettlingKeys });
    }
  };

  const broadcastMission = (members: readonly EnvironmentThreadShell[], text: string) => {
    if (!checkThreadOperations(members)) return false;
    const createdAt = new Date().toISOString();
    for (const member of members) {
      void startMissionTurn({
        environmentId: member.environmentId,
        input: {
          threadId: member.id,
          message: { messageId: newMessageId(), role: "user", text, attachments: [] },
          runtimeMode: member.runtimeMode,
          interactionMode: member.interactionMode,
          dispatchMode: "auto",
          createdAt,
        },
      });
    }
  };

  const openMissionThread = (member: EnvironmentThreadShell) => {
    void navigateToThread(scopeThreadRef(member.environmentId, member.id));
  };

  return {
    missionGroup,
    missionMembers,
    hiddenMissionMembers,
    newMissionThread,
    briefMission,
    settleMission,
    broadcastMission,
    openMissionThread,
  };
}
