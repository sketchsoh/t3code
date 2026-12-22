/* oxlint-disable t3code/no-untranslated-copy -- fork cabins feature copy */
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ServerSettings } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { useMessages } from "gt-react";
import { ArrowUpIcon, PlusIcon, ServerIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../../components/ui/button";
import { SidebarInset } from "../../components/ui/sidebar";
import { readLastUsedProjectKey, resolveDefaultProjectRef } from "../../hooks/useHandleNewThread";
import { formatModelSlugName } from "@t3tools/shared/model";
import { newMessageId, newThreadId } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import {
  useEnvironmentProvidersIgnoringCheckedAt,
  useEnvironments,
} from "../../state/environments";
import { environmentSummaries } from "../../state/presentation";
import { environmentServerConfigsAtom } from "../../state/server";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import {
  DERN_CODE_REPO_KEY,
  GODS,
  godChatBrief,
  godChatGroup,
  withBrief,
  type GodId,
} from "./cabins";
import "./cabins.css";
import {
  buildGodSuggestions,
  findGodChatThread,
  getCabinThreads,
  godChatCreateGuard,
  resolveHomeMachine,
  resolveHomeTarget,
} from "./cabinsHome";
import { GodFace } from "./GodFace";
import { useNewCabinThread } from "./navigation";

const countLabel = (count: number, singular: string, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`;

const godHelloQuietShellsAtom = Atom.make((get) =>
  get(environmentThreadShells.quietThreadShellsAtom).map((thread) => ({
    id: thread.id,
    environmentId: thread.environmentId,
    projectId: thread.projectId,
    title: thread.title,
    group: thread.group,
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

export function GodHelloView({ god }: { readonly god: GodId }) {
  const navigate = useNavigate();
  const messages = useMessages();
  const newCabinThread = useNewCabinThread();
  const environmentsState = useEnvironments();
  const connectedIds = useAtomValue(environmentSummaries.connectedEnvironmentIdsAtom);
  const projects = useProjects();
  const quietShells = useAtomValue(godHelloQuietShellsAtom);
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const connectedSet = new Set<EnvironmentId>(connectedIds);
  const homeTarget = resolveHomeTarget({
    environments: environmentsState.environments,
    connectedEnvironmentIds: connectedSet,
    projects,
  });
  const existingChat = findGodChatThread(god, quietShells, connectedSet, homeTarget);
  const pendingRef = godChatCreateGuard.getPending(god, quietShells, connectedSet);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- redirects when a god chat thread already exists or arrives from another client
  useEffect(() => {
    const target = existingChat
      ? scopeThreadRef(existingChat.environmentId, existingChat.id)
      : pendingRef;
    if (!target) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(target),
      replace: true,
    });
  }, [existingChat, pendingRef, navigate]);

  const serverSettingsByEnvironment = new Map<
    EnvironmentId,
    Pick<ServerSettings, "providerInstances" | "projectSettingsOverrides" | "threadGroupsEnabled">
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

  const info = GODS[god];
  const projectOrder = useUiStateStore((state) => state.projectOrder);
  const defaultNewProjectRef = resolveDefaultProjectRef(
    projects,
    projectOrder,
    readLastUsedProjectKey(),
  );
  const defaultNewProjectEnv = defaultNewProjectRef
    ? (environmentsState.environments.find(
        (env) => env.environmentId === defaultNewProjectRef.environmentId,
      ) ?? null)
    : null;
  const newThreadGroupsDisabled =
    god !== "hermes" &&
    defaultNewProjectRef !== null &&
    serverConfigs.get(defaultNewProjectRef.environmentId)?.settings.threadGroupsEnabled === false;
  const newThreadDisabledReason = newThreadGroupsDisabled
    ? `Thread groups are turned off on ${defaultNewProjectEnv?.label ?? "this machine"}.`
    : null;

  const cabinSummary = getCabinThreads(god, quietShells, homeTarget);
  const suggestions = buildGodSuggestions(god, cabinSummary);
  const modelLabel = formatModelSlugName(info.chat.model);

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || !home.ok || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const target = await godChatCreateGuard.run(god, async () => {
        const latest = findGodChatThread(god, quietShells, connectedSet, {
          environmentId: home.environment.environmentId,
          projectId: home.project.id,
        });
        if (latest) return scopeThreadRef(latest.environmentId, latest.id);

        const threadId = newThreadId();
        const createdAt = new Date().toISOString();
        const runtimeMode = "approval-required" as const;
        const interactionMode = "default" as const;
        const result = await startTurn({
          environmentId: home.environment.environmentId,
          input: {
            threadId,
            message: {
              messageId: newMessageId(),
              role: "user",
              text: withBrief(godChatBrief(god), text),
              attachments: [],
            },
            modelSelection: home.model,
            titleSeed: info.name,
            runtimeMode,
            interactionMode,
            bootstrap: {
              createThread: {
                projectId: home.project.id,
                title: info.name,
                modelSelection: home.model,
                runtimeMode,
                interactionMode,
                branch: null,
                worktreePath: null,
                createdAt,
                group: godChatGroup(god),
              },
            },
            createdAt,
          },
        });
        if (result._tag === "Failure") {
          const failure = squashAtomCommandFailure(result);
          throw failure instanceof Error
            ? failure
            : new Error(thrownErrorMessage(failure, messages) ?? "Could not start this chat.");
        }
        return scopeThreadRef(home.environment.environmentId, threadId);
      });

      if (target) {
        setDraft("");
        void navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(target),
          replace: true,
        });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not start this chat. Try again.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const blocker =
    home.ok || home.reason === "loading"
      ? null
      : home.reason === "server-offline"
        ? {
            title: "Dern’s Server is offline.",
            detail: `Connect Dern’s Server to talk to ${info.name}.`,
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
                title: `${modelLabel} is unavailable on ${home.environment?.label ?? "Dern’s Server"}.`,
                detail: `Check the ${home.model.instanceId} provider in Providers settings, then come back.`,
                actionLabel: "Open Providers",
                onAction: () => void navigate({ to: "/settings/providers" }),
              };

  return (
    <SidebarInset className="flex h-dvh min-h-0 flex-col overflow-hidden">
      <header className="flex h-[var(--workspace-topbar-height)] min-h-[var(--workspace-topbar-height)] shrink-0 items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <GodFace god={god} size={20} />
          <h1 className="truncate font-semibold text-sm text-foreground">{info.name}</h1>
          <span className="truncate text-sm text-muted-foreground">{info.job}</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="shrink-0"
          disabled={newThreadGroupsDisabled || defaultNewProjectRef === null}
          title={
            newThreadDisabledReason ??
            (defaultNewProjectRef === null ? "Add a project first." : undefined)
          }
          onClick={() => newCabinThread(god)}
        >
          <PlusIcon className="size-4" />
          New thread
        </Button>
      </header>

      <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col items-center justify-center overflow-auto px-6 pb-8">
        <div
          data-cabin-god-enter=""
          className="flex w-full max-w-2xl flex-col items-center text-center"
        >
          <GodFace god={god} size={64} />
          <h2 className="mt-4 font-semibold text-2xl text-foreground">{info.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {god === "hermes"
              ? `Unclaimed threads. ${countLabel(cabinSummary.threads.length, "thread")}${cabinSummary.needsYouCount > 0 ? `, ${cabinSummary.needsYouCount} need you` : ""}.`
              : `${info.job}. ${countLabel(cabinSummary.threads.length, "thread")}${cabinSummary.needsYouCount > 0 ? `, ${cabinSummary.needsYouCount} need you` : ""}.`}
          </p>

          {suggestions.length > 0 ? (
            <div className="mt-6 flex max-w-xl flex-wrap justify-center gap-2">
              {suggestions.map((line) => (
                <Button
                  key={line}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting || (!home.ok && home.reason !== "loading")}
                  onClick={() => {
                    if (home.ok) void send(line);
                    else setDraft(line);
                  }}
                >
                  {line}
                </Button>
              ))}
            </div>
          ) : null}

          {blocker ? (
            <div
              role="alert"
              className="mt-6 flex w-full max-w-lg flex-col items-center gap-2 rounded-xl border border-border bg-card/80 px-4 py-3 text-center"
            >
              <p className="font-medium text-sm text-foreground">{blocker.title}</p>
              <p className="text-xs text-muted-foreground">{blocker.detail}</p>
              <Button type="button" variant="secondary" size="sm" onClick={blocker.onAction}>
                {blocker.actionLabel}
              </Button>
            </div>
          ) : null}

          {newThreadDisabledReason ? (
            <p className="mt-3 text-xs text-muted-foreground">{newThreadDisabledReason}</p>
          ) : null}

          {error ? (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mx-auto w-full max-w-(--chat-content-max-width) shrink-0 px-4 pb-5">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
          className="flex items-center gap-2 rounded-2xl border border-border bg-card/90 px-3 py-2 shadow-sm"
        >
          <textarea
            rows={1}
            autoFocus
            aria-label={`Message ${info.name}`}
            placeholder={`Message ${info.name}`}
            value={draft}
            disabled={submitting || !home.ok}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send(draft);
              }
            }}
            className="min-h-7 flex-1 resize-none bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-60"
          />
          <Button
            type="submit"
            size="icon-sm"
            disabled={!home.ok || !draft.trim() || submitting}
            aria-label={`Send message to ${info.name}`}
          >
            <ArrowUpIcon className="size-4" />
          </Button>
        </form>
        <div className="mt-2 flex items-center justify-between gap-3 px-1 text-xs text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
            <ServerIcon className="size-3.5 shrink-0" />
            <span className="truncate">
              {home.environment?.label ??
                (!home.ok && home.reason === "loading" ? "Connecting…" : "Dern’s Server offline")}
            </span>
          </span>
          <span className="truncate">{modelLabel}</span>
          <span className="shrink-0">
            Can reach {countLabel(cabinSummary.threads.length, "thread")}
          </span>
        </div>
      </div>
    </SidebarInset>
  );
}
