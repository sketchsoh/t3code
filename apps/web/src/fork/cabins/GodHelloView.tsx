/* oxlint-disable t3code/no-untranslated-copy -- fork cabins feature copy */
import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { CircleAlertIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { Button } from "../../components/ui/button";
import { SidebarInset } from "../../components/ui/sidebar";
import { WorkspacePageHeader } from "../../components/WorkspacePageHeader";
import { type DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { isElectron } from "../../env";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useProjects } from "../../state/entities";
import {
  useEnvironmentProvidersIgnoringCheckedAt,
  useEnvironments,
} from "../../state/environments";
import { environmentSummaries } from "../../state/presentation";
import { environmentServerConfigsAtom } from "../../state/server";
import { environmentThreadShells } from "../../state/threads";
import { buildThreadRouteParams } from "../../threadRoutes";
import { CabinRulesButton } from "../mission/overview/CabinRulesButton";
import {
  DERN_CODE_REPO_KEY,
  GODS,
  godChatGroup,
  modelName,
  providerDisplayName,
  type GodId,
} from "./cabins";
import "./cabins.css";
import {
  buildGodSuggestions,
  findGodChatThread,
  formatCabinNeedsYou,
  getCabinThreads,
  resolveHomeMachine,
  resolveHomeTarget,
} from "./cabinsHome";
import { GodBoard, GodDoneToggleButton } from "./GodBoard";
import { GodFace } from "./GodFace";
import { homeTargetAtom } from "./navigation";

const godHelloQuietShellsAtom = Atom.make((get) =>
  get(environmentThreadShells.quietThreadShellsAtom).map((thread) => ({
    id: thread.id,
    environmentId: thread.environmentId,
    projectId: thread.projectId,
    title: thread.title,
    group: thread.group,
    captain: thread.captain,
    lineage: thread.lineage,
    delegatedFrom: thread.delegatedFrom,
    archivedAt: thread.archivedAt,
    settledOverride: thread.settledOverride,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    hasPendingApprovals: thread.hasPendingApprovals,
    hasPendingUserInput: thread.hasPendingUserInput,
    pendingSubagentRequest: thread.pendingSubagentRequest ?? null,
    hasActionableProposedPlan: thread.hasActionableProposedPlan,
    remoteWorking: thread.remoteWorking,
    runtime: thread.runtime,
    latestRun: thread.latestRun,
  })),
);

/** The greeting above the ordinary composer in a god chat that has no messages yet. */
export function GodGreeting({
  god,
  draftId,
}: {
  readonly god: GodId;
  readonly draftId: DraftId | null;
}) {
  const info = GODS[god];
  const summary = getCabinThreads(
    god,
    useAtomValue(godHelloQuietShellsAtom),
    useAtomValue(homeTargetAtom),
  );
  return (
    <div
      data-cabin-draft-hero=""
      data-cabin-god-enter=""
      className="mx-auto flex w-full max-w-2xl flex-col items-center text-center"
    >
      <GodFace god={god} size={64} />
      <h1 className="mt-4 font-semibold text-2xl text-foreground">{info.name}</h1>
      <p className="mt-1 text-sm text-foreground/85">
        {info.job}
        {summary.needsYouCount > 0 ? `, ${formatCabinNeedsYou(summary.needsYouCount)}` : ""}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {buildGodSuggestions(god, summary).map((line) => (
          <Button
            key={line}
            type="button"
            variant="outline"
            size="sm"
            disabled={draftId === null}
            onClick={() => {
              if (draftId === null) return;
              useComposerDraftStore.getState().setPrompt(draftId, line);
              document
                .querySelector<HTMLElement>('[data-chat-composer-stack] [contenteditable="true"]')
                ?.focus();
            }}
          >
            {line}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Sends the god route to its chat, or to an ordinary draft that becomes that chat when sent. */
export function GodHelloView({ god }: { readonly god: GodId }) {
  const navigate = useNavigate();
  const openNewThread = useNewThreadHandler();
  const environmentsState = useEnvironments();
  const connectedIds = useAtomValue(environmentSummaries.connectedEnvironmentIdsAtom);
  const projects = useProjects();
  const quietShells = useAtomValue(godHelloQuietShellsAtom);
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const openedFor = useRef<GodId | null>(null);

  const connectedSet = new Set<EnvironmentId>(connectedIds);
  const homeTarget = resolveHomeTarget({
    environments: environmentsState.environments,
    connectedEnvironmentIds: connectedSet,
    projects,
  });
  const existingChat = findGodChatThread(god, quietShells, connectedSet, homeTarget);
  const serverSettingsByEnvironment = new Map<
    EnvironmentId,
    Pick<
      ServerSettings,
      | "providerInstances"
      | "projectSettingsOverrides"
      | "threadGroupsEnabled"
      | "captainsEnabled"
    >
  >();
  for (const [envId, config] of serverConfigs.entries()) {
    serverSettingsByEnvironment.set(envId, config.settings);
  }
  const home = resolveHomeMachine({
    god,
    environments: environmentsState.environments,
    connectedEnvironmentIds: connectedSet,
    projects,
    providersByEnvironment,
    serverSettingsByEnvironment,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the route only forwards, and the home machine can connect after it opens
  useEffect(() => {
    if (openedFor.current === god) return;
    if (existingChat) {
      openedFor.current = god;
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(existingChat.environmentId, existingChat.id)),
        replace: true,
      });
      return;
    }
    if (!home.ok) return;
    openedFor.current = god;
    const model = home.model;
    const captainsEnabled =
      serverSettingsByEnvironment.get(home.environment.environmentId)?.captainsEnabled === true;
    void openNewThread(scopeProjectRef(home.environment.environmentId, home.project.id), {
      envMode: "local",
      group: godChatGroup(god),
      ...(captainsEnabled ? { captain: true } : {}),
      replace: true,
    }).then((opened) => {
      if (!opened) return;
      const store = useComposerDraftStore.getState();
      // A model picked earlier in this unsent chat stays.
      if (store.getComposerDraft(opened.draftId)?.modelSelectionByProvider?.[model.instanceId]) {
        return;
      }
      store.setModelSelection(opened.draftId, model, { explicit: true, replaceOptions: true });
    });
  }, [existingChat, god, home, navigate, openNewThread]);

  const blocker =
    home.ok || home.reason === "loading"
      ? null
      : home.reason === "server-offline"
        ? {
            title: "Dern’s Server is offline.",
            detail: `Connect Dern’s Server to talk to ${GODS[god].name}.`,
            actionLabel: "Open Connections",
            onAction: () => void navigate({ to: "/settings/connections" }),
          }
        : home.reason === "no-project"
          ? {
              title: `Dern’s Server does not have ${DERN_CODE_REPO_KEY}.`,
              detail: "Add the dern-code repository on Dern’s Server to start god chats.",
              actionLabel: "Open Projects",
              onAction: () => void navigate({ to: "/settings/projects" }),
            }
          : home.reason === "groups-disabled"
            ? {
                title: `Thread groups are turned off on ${home.environment?.label ?? "Dern’s Server"}.`,
                detail: "Turn on Thread groups in Labs settings so god chats can stay grouped.",
                actionLabel: "Open Labs",
                onAction: () => void navigate({ to: "/settings/labs" }),
              }
            : {
                title: `${modelName(GODS[god].chat)} is unavailable on ${home.environment?.label ?? "Dern’s Server"}.`,
                detail: `Check the ${providerDisplayName(home.model.instanceId)} provider in Providers settings, then come back.`,
                actionLabel: "Open Providers",
                onAction: () => void navigate({ to: "/settings/providers" }),
              };

  const showBlockedBoard = !home.ok && home.reason === "provider-unavailable" && !existingChat;

  return (
    <SidebarInset className="flex h-dvh min-h-0 flex-col overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <GodFace god={god} size={20} />
            <h1 className="truncate font-semibold text-sm text-foreground">{GODS[god].name}</h1>
            {showBlockedBoard ? (
              <span className="truncate text-sm text-muted-foreground">{GODS[god].job}</span>
            ) : null}
          </div>
          {showBlockedBoard ? (
            <div className="flex shrink-0 items-center gap-2">
              <CabinRulesButton god={god} />
              <GodDoneToggleButton god={god} />
            </div>
          ) : null}
        </div>
      </WorkspacePageHeader>
      {showBlockedBoard && blocker ? (
        <div className="relative flex min-h-0 flex-1 flex-col bg-background">
          <GodBoard god={god} chatKey={null} working={false} bottomInset={108} />
          <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-20 px-5 pb-4">
            <div
              role="alert"
              data-god-composer-blocked={god}
              className="mx-auto flex w-full max-w-(--chat-content-max-width) items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card/85 px-4 py-3 shadow-sm backdrop-blur-md"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <CircleAlertIcon aria-hidden="true" className="size-4 shrink-0 text-warning" />
                <div className="min-w-0">
                  <p className="truncate font-medium text-sm text-foreground">{blocker.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{blocker.detail}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="shrink-0"
                onClick={blocker.onAction}
              >
                {blocker.actionLabel}
              </Button>
            </div>
          </div>
        </div>
      ) : blocker ? (
        <div className="flex min-h-0 flex-1 items-center justify-center px-6">
          <div
            role="alert"
            data-cabin-god-enter=""
            className="flex w-full max-w-lg flex-col items-center gap-2 rounded-xl border border-border bg-card/80 px-4 py-3 text-center"
          >
            <p className="font-medium text-sm text-foreground">{blocker.title}</p>
            <p className="text-xs text-muted-foreground">{blocker.detail}</p>
            <Button type="button" variant="secondary" size="sm" onClick={blocker.onAction}>
              {blocker.actionLabel}
            </Button>
          </div>
        </div>
      ) : null}
    </SidebarInset>
  );
}
