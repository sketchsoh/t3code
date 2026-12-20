import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { projectScriptCwd, projectScriptRuntimeEnv } from "@t3tools/shared/projectScripts";
import { resolveTerminalSessionLabel } from "@t3tools/shared/terminalLabelsCopy";
import { useMessages } from "gt-react";
import { memo, Suspense, useEffect, useLayoutEffect, useState } from "react";
import { useComposerDraftStore } from "../composerDraftStore";
import { useStableCallback } from "../hooks/useStableCallback";
import { lazyPanel } from "../lib/lazyPanel";
import type { TerminalContextSelection } from "../lib/terminalContext";
import { focusActiveDrawerTerminal, focusTerminal } from "../lib/terminalFocus";
import { usePanelAnimationSettings } from "../panelAnimations";
import { cn } from "~/lib/utils";
import {
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "../rightPanelStore";
import { useProject, useThreadWorkspace } from "../state/entities";
import { useEnvironmentScope } from "../state/session";
import { useKnownTerminalSessions, useTerminalDrawerSessions } from "../state/terminalSessions";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { useThreadTerminalActions } from "./terminal/useThreadTerminalActions";
import { resolveTerminalWorktreePath } from "./ChatView.logic";

const ThreadTerminalDrawer = lazyPanel(() => import("./ThreadTerminalDrawer"));
export const preloadThreadTerminalDrawer = ThreadTerminalDrawer.preload;

/** Where a drawer or panel opens new terminals when a script run overrides the thread's own. */
export type PersistentTerminalLaunchContext = {
  readonly cwd: string;
  readonly worktreePath: string | null;
};

interface TerminalLaunchLocationWithEnv {
  readonly cwd: string;
  readonly worktreePath: string | null;
  readonly runtimeEnv: Record<string, string>;
}

interface PersistentThreadTerminalDrawerProps {
  threadRef: { environmentId: EnvironmentId; threadId: ThreadId };
  threadId: ThreadId;
  active: boolean;
  composerHeight: number;
  launchContext: PersistentTerminalLaunchContext | null;
  onTerminalOpenChange: (open: boolean) => void;
  toggleShortcutLabel: string | undefined;
  splitShortcutLabel: string | undefined;
  splitVerticalShortcutLabel: string | undefined;
  newShortcutLabel: string | undefined;
  closeShortcutLabel: string | undefined;
  keybindings: ResolvedKeybindingsConfig;
  onAddTerminalContext: (selection: TerminalContextSelection) => void;
}

export const PersistentThreadTerminalDrawer = memo(function PersistentThreadTerminalDrawer({
  threadRef,
  threadId,
  active,
  composerHeight,
  launchContext,
  onTerminalOpenChange,
  toggleShortcutLabel,
  splitShortcutLabel,
  splitVerticalShortcutLabel,
  newShortcutLabel,
  closeShortcutLabel,
  keybindings,
  onAddTerminalContext,
}: PersistentThreadTerminalDrawerProps) {
  const messages = useMessages();
  const canOperateTerminal = useEnvironmentScope(threadRef.environmentId, AuthTerminalOperateScope);
  const terminalActions = useThreadTerminalActions(threadRef);
  const serverWorkspace = useThreadWorkspace(threadRef);
  const draftThread = useComposerDraftStore((store) => store.getDraftThreadByRef(threadRef));
  const projectRef = serverWorkspace
    ? scopeProjectRef(threadRef.environmentId, serverWorkspace.projectId)
    : draftThread
      ? scopeProjectRef(draftThread.environmentId, draftThread.projectId)
      : null;
  const project = useProject(projectRef);
  const terminalUiState = useTerminalUiStateStore((state) =>
    selectThreadTerminalUiState(state.terminalUiStateByThreadKey, threadRef),
  );
  const visible = active && terminalUiState.terminalOpen;
  const metadata = useTerminalDrawerSessions(threadRef.environmentId, threadId);
  const knownTerminalSessions = metadata?.sessions;
  const snapshotId = metadata?.snapshotId;
  const panelSurfaces = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, threadRef).surfaces,
  );
  const panelTerminalIds = new Set(
    panelSurfaces.flatMap((surface) => (surface.kind === "terminal" ? surface.terminalIds : [])),
  );
  const drawerTerminalSessions =
    knownTerminalSessions?.filter((session) => !panelTerminalIds.has(session.target.terminalId)) ??
    [];
  const terminalLabelsById = new Map<string, string>();
  for (const session of drawerTerminalSessions) {
    terminalLabelsById.set(
      session.target.terminalId,
      resolveTerminalSessionLabel(session.target.terminalId, session.state.summary, messages),
    );
  }
  const terminalLaunchLocationsById = new Map<string, TerminalLaunchLocationWithEnv>();
  for (const session of drawerTerminalSessions) {
    const summary = session.state.summary;
    if (!project || !summary) continue;
    const worktreePathForLaunch =
      launchContext !== null ? launchContext.worktreePath : summary.worktreePath;
    terminalLaunchLocationsById.set(session.target.terminalId, {
      cwd: launchContext?.cwd ?? summary.cwd,
      worktreePath: worktreePathForLaunch,
      runtimeEnv: projectScriptRuntimeEnv({
        project: { cwd: project.workspaceRoot },
        worktreePath: worktreePathForLaunch,
      }),
    });
  }
  const serverOrderedTerminalIds = drawerTerminalSessions.map(
    (session) => session.target.terminalId,
  );
  const storeSetTerminalHeight = useTerminalUiStateStore((state) => state.setTerminalHeight);
  const storeSplitTerminal = useTerminalUiStateStore((state) => state.splitTerminal);
  const storeSplitTerminalVertical = useTerminalUiStateStore(
    (state) => state.splitTerminalVertical,
  );
  const storeNewTerminal = useTerminalUiStateStore((state) => state.newTerminal);
  const storeSetActiveTerminal = useTerminalUiStateStore((state) => state.setActiveTerminal);
  const storeCloseTerminal = useTerminalUiStateStore((state) => state.closeTerminal);
  const reconcileTerminalIds = useTerminalUiStateStore((state) => state.reconcileTerminalIds);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- feeds the server's terminal list into the terminal UI store, which owns how local ids follow it
  useEffect(() => {
    if (snapshotId === undefined) return;
    reconcileTerminalIds(threadRef, serverOrderedTerminalIds, snapshotId);
  }, [reconcileTerminalIds, serverOrderedTerminalIds, snapshotId, threadRef]);
  const worktreePath = serverWorkspace?.worktreePath ?? draftThread?.worktreePath ?? null;
  const effectiveWorktreePath = launchContext !== null ? launchContext.worktreePath : worktreePath;
  const cwd =
    launchContext?.cwd ??
    (project
      ? projectScriptCwd({
          project: { cwd: project.workspaceRoot },
          worktreePath: effectiveWorktreePath,
        })
      : null);
  const runtimeEnv = project
    ? projectScriptRuntimeEnv({
        project: { cwd: project.workspaceRoot },
        worktreePath: effectiveWorktreePath,
      })
    : {};

  const setTerminalHeight = (height: number) => {
    storeSetTerminalHeight(threadRef, height);
  };

  const launchDrawerTerminal = (place: (terminalId: string) => void) => {
    if (!cwd) return;
    const launched = terminalActions.launchTerminal({
      place,
      location: { cwd, worktreePath: effectiveWorktreePath },
    });
    if (!launched) return;
    if (visible) focusTerminal(threadRef, launched.terminalId);
    void launched.result;
  };
  const splitTerminal = useStableCallback(() =>
    launchDrawerTerminal((terminalId) => storeSplitTerminal(threadRef, terminalId)),
  );
  const splitTerminalVertical = useStableCallback(() =>
    launchDrawerTerminal((terminalId) => storeSplitTerminalVertical(threadRef, terminalId)),
  );
  const createNewTerminal = useStableCallback(() =>
    launchDrawerTerminal((terminalId) => storeNewTerminal(threadRef, terminalId)),
  );

  const activateTerminal = (terminalId: string) => {
    storeSetActiveTerminal(threadRef, terminalId);
    if (visible) focusTerminal(threadRef, terminalId);
  };

  const closeTerminal = useStableCallback((terminalId: string) => {
    if (!terminalActions.canWrite()) return;
    terminalActions.closeTerminalSession(terminalId);
    storeCloseTerminal(threadRef, terminalId);
    if (visible) focusActiveDrawerTerminal(threadRef);
  });

  const handleAddTerminalContext = (selection: TerminalContextSelection) => {
    if (!visible) {
      return;
    }
    onAddTerminalContext(selection);
  };

  const { active: panelAnimationsActive, durationMs: panelAnimationDurationMs } =
    usePanelAnimationSettings();
  const [heightTransition, setHeightTransition] = useState(() => ({
    visible,
    height: terminalUiState.terminalHeight,
    enabled: true,
  }));
  if (
    heightTransition.visible !== visible ||
    heightTransition.height !== terminalUiState.terminalHeight
  ) {
    setHeightTransition({
      visible,
      height: terminalUiState.terminalHeight,
      enabled: heightTransition.visible !== visible,
    });
  }
  const [hiddenAfterClose, setHiddenAfterClose] = useState(!visible);
  const [prevVisible, setPrevVisible] = useState(visible);
  const [isTransitioning, setIsTransitioning] = useState(
    () => active && visible && panelAnimationsActive && panelAnimationDurationMs > 0,
  );
  if (prevVisible !== visible) {
    setPrevVisible(visible);
    if (visible && hiddenAfterClose) setHiddenAfterClose(false);
    setIsTransitioning(active && panelAnimationsActive && panelAnimationDurationMs > 0);
  }
  if (visible && hiddenAfterClose) setHiddenAfterClose(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears will-change after open/close transitions and hides the offscreen terminal layer after its exit slide finishes
  useLayoutEffect(() => {
    if (!active) return;
    if (visible) {
      if (!isTransitioning) return;
      if (!panelAnimationsActive || panelAnimationDurationMs <= 0) {
        const frame = window.requestAnimationFrame(() => setIsTransitioning(false));
        return () => window.cancelAnimationFrame(frame);
      }
      const timer = window.setTimeout(() => setIsTransitioning(false), panelAnimationDurationMs);
      return () => window.clearTimeout(timer);
    }
    if (hiddenAfterClose && !isTransitioning) return;
    if (!panelAnimationsActive || panelAnimationDurationMs <= 0) {
      const frame = window.requestAnimationFrame(() => {
        setHiddenAfterClose(true);
        setIsTransitioning(false);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    const timer = window.setTimeout(() => {
      setHiddenAfterClose(true);
      setIsTransitioning(false);
    }, panelAnimationDurationMs);
    return () => window.clearTimeout(timer);
  }, [
    active,
    visible,
    hiddenAfterClose,
    isTransitioning,
    panelAnimationsActive,
    panelAnimationDurationMs,
  ]);

  if (!project || (!terminalUiState.terminalOpen && !active) || !cwd) {
    return null;
  }

  return (
    <ThreadTerminalDrawer.Ready>
      <div
        aria-hidden
        data-terminal-drawer-transition
        className={cn(
          "pointer-events-none shrink-0",
          !active && "hidden",
          active &&
            "[[data-panel-animations=true]_&]:transition-[height] [[data-panel-animations=true]_&]:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:ease-out",
          active && visible && "[[data-panel-animations=true]_&]:starting:h-0!",
        )}
        style={
          active
            ? {
                height: visible ? `${terminalUiState.terminalHeight}px` : "0px",
                transitionDuration: !heightTransition.enabled ? "0ms" : undefined,
              }
            : undefined
        }
      />
      <div
        inert={!visible}
        className={cn(
          "absolute inset-x-0 bottom-0 z-20 overflow-clip [contain:layout_style_paint]",
          !active && "hidden",
          active &&
            "[[data-panel-animations=true]_&]:transition-transform [[data-panel-animations=true]_&]:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:ease-out",
          active && isTransitioning && "[[data-panel-animations=true]_&]:will-change-transform",
          active &&
            visible &&
            "translate-y-0 [[data-panel-animations=true]_&]:starting:translate-y-full",
          active && !visible && "pointer-events-none translate-y-full",
          active && !visible && hiddenAfterClose && "invisible",
        )}
        style={active ? { height: `${terminalUiState.terminalHeight}px` } : undefined}
      >
        <ThreadTerminalDrawer
          threadRef={threadRef}
          threadId={threadId}
          cwd={cwd}
          worktreePath={effectiveWorktreePath}
          runtimeEnv={runtimeEnv}
          visible={visible}
          height={terminalUiState.terminalHeight}
          composerHeight={composerHeight}
          // Known-session order is MRU and changes on focus; persisted store order keeps sidebar labels stable.
          terminalIds={canOperateTerminal ? terminalUiState.terminalIds : serverOrderedTerminalIds}
          activeTerminalId={terminalUiState.activeTerminalId}
          terminalGroups={terminalUiState.terminalGroups}
          activeTerminalGroupId={terminalUiState.activeTerminalGroupId}
          onSplitTerminal={splitTerminal}
          onSplitTerminalVertical={splitTerminalVertical}
          onNewTerminal={createNewTerminal}
          onHideTerminal={() => onTerminalOpenChange(false)}
          toggleShortcutLabel={visible ? toggleShortcutLabel : undefined}
          splitShortcutLabel={visible ? splitShortcutLabel : undefined}
          splitVerticalShortcutLabel={visible ? splitVerticalShortcutLabel : undefined}
          newShortcutLabel={visible ? newShortcutLabel : undefined}
          closeShortcutLabel={visible ? closeShortcutLabel : undefined}
          keybindings={keybindings}
          onActiveTerminalChange={activateTerminal}
          onCloseTerminal={closeTerminal}
          onHeightChange={setTerminalHeight}
          onAddTerminalContext={handleAddTerminalContext}
          terminalLabelsById={terminalLabelsById}
          terminalLaunchLocationsById={terminalLaunchLocationsById}
        />
      </div>
    </ThreadTerminalDrawer.Ready>
  );
});

export interface PersistentThreadTerminalPanelProps {
  visible: boolean;
  threadRef: ScopedThreadRef;
  surface: Extract<RightPanelSurface, { kind: "terminal" }>;
  launchContext: PersistentTerminalLaunchContext | null;
  keybindings: ResolvedKeybindingsConfig;
  onAddTerminalContext: (selection: TerminalContextSelection) => void;
  onSplitTerminal: () => void;
  onSplitTerminalVertical: () => void;
  onNewTerminal: () => void;
  onActiveTerminalChange: (terminalId: string) => void;
  onCloseTerminal: (terminalId: string, threadRef?: ScopedThreadRef) => void;
  splitShortcutLabel?: string | undefined;
  splitVerticalShortcutLabel?: string | undefined;
  newShortcutLabel?: string | undefined;
  closeShortcutLabel?: string | undefined;
}

export const PersistentThreadTerminalPanel = memo(function PersistentThreadTerminalPanel({
  visible,
  threadRef,
  surface,
  launchContext,
  keybindings,
  onAddTerminalContext,
  onSplitTerminal,
  onSplitTerminalVertical,
  onNewTerminal,
  onActiveTerminalChange,
  onCloseTerminal,
  splitShortcutLabel,
  splitVerticalShortcutLabel,
  newShortcutLabel,
  closeShortcutLabel,
}: PersistentThreadTerminalPanelProps) {
  const messages = useMessages();
  const serverWorkspace = useThreadWorkspace(threadRef);
  const draftThread = useComposerDraftStore((store) => store.getDraftThreadByRef(threadRef));
  const projectRef = serverWorkspace
    ? scopeProjectRef(threadRef.environmentId, serverWorkspace.projectId)
    : draftThread
      ? scopeProjectRef(draftThread.environmentId, draftThread.projectId)
      : null;
  const project = useProject(projectRef);
  const knownTerminalSessions = useKnownTerminalSessions({
    environmentId: threadRef.environmentId,
    threadId: threadRef.threadId,
  });
  const threadWorktreePath = serverWorkspace?.worktreePath ?? draftThread?.worktreePath ?? null;
  const activeSummary =
    knownTerminalSessions?.find((session) => session.target.terminalId === surface.activeTerminalId)
      ?.state.summary ?? null;
  const worktreePath = resolveTerminalWorktreePath({
    launchContext,
    summary: activeSummary,
    threadWorktreePath,
  });
  const cwd =
    launchContext?.cwd ??
    activeSummary?.cwd ??
    (project ? projectScriptCwd({ project: { cwd: project.workspaceRoot }, worktreePath }) : null);
  const runtimeEnv = project
    ? projectScriptRuntimeEnv({ project: { cwd: project.workspaceRoot }, worktreePath })
    : {};
  const terminalLabelsById = new Map<string, string>();
  const terminalLaunchLocationsById = new Map<string, TerminalLaunchLocationWithEnv>();
  for (const terminalId of surface.terminalIds) {
    const summary =
      knownTerminalSessions?.find((session) => session.target.terminalId === terminalId)?.state
        .summary ?? null;
    terminalLabelsById.set(terminalId, resolveTerminalSessionLabel(terminalId, summary, messages));
    if (!project) continue;
    const terminalWorktreePath = resolveTerminalWorktreePath({
      launchContext,
      summary,
      threadWorktreePath,
    });
    terminalLaunchLocationsById.set(terminalId, {
      cwd:
        launchContext?.cwd ??
        summary?.cwd ??
        projectScriptCwd({
          project: { cwd: project.workspaceRoot },
          worktreePath: terminalWorktreePath,
        }),
      worktreePath: terminalWorktreePath,
      runtimeEnv: projectScriptRuntimeEnv({
        project: { cwd: project.workspaceRoot },
        worktreePath: terminalWorktreePath,
      }),
    });
  }

  if (!project || !cwd) return null;

  return (
    <Suspense fallback={null}>
      <ThreadTerminalDrawer
        mode="panel"
        visible={visible}
        threadRef={threadRef}
        threadId={threadRef.threadId}
        cwd={cwd}
        worktreePath={worktreePath}
        runtimeEnv={runtimeEnv}
        height={0}
        terminalIds={surface.terminalIds}
        activeTerminalId={surface.activeTerminalId}
        terminalGroups={[
          {
            id: surface.id,
            terminalIds: surface.terminalIds,
            ...(surface.splitDirection === "vertical"
              ? { splitDirection: "vertical" as const }
              : {}),
          },
        ]}
        activeTerminalGroupId={surface.id}
        onSplitTerminal={onSplitTerminal}
        onSplitTerminalVertical={onSplitTerminalVertical}
        onNewTerminal={onNewTerminal}
        splitShortcutLabel={splitShortcutLabel}
        splitVerticalShortcutLabel={splitVerticalShortcutLabel}
        newShortcutLabel={newShortcutLabel}
        closeShortcutLabel={closeShortcutLabel}
        onActiveTerminalChange={onActiveTerminalChange}
        onCloseTerminal={onCloseTerminal}
        onHeightChange={() => undefined}
        onAddTerminalContext={onAddTerminalContext}
        terminalLabelsById={terminalLabelsById}
        terminalLaunchLocationsById={terminalLaunchLocationsById}
        keybindings={keybindings}
      />
    </Suspense>
  );
});

/**
 * Panel terminals behind another tab have no viewport to see their session end,
 * so this drops the ones the server stops listing, as the drawer's reconcile does.
 */
export function RightPanelTerminalReconciler({ threadRef }: { threadRef: ScopedThreadRef }) {
  const metadata = useTerminalDrawerSessions(threadRef.environmentId, threadRef.threadId);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- feeds the server's terminal list into the right panel store, which drops panel terminals it no longer lists
  useEffect(() => {
    if (!metadata) return;
    useRightPanelStore.getState().reconcileTerminalSurfaces(
      threadRef,
      metadata.sessions.map((session) => session.target.terminalId),
      metadata.snapshotId,
    );
  }, [metadata, threadRef]);

  return null;
}
