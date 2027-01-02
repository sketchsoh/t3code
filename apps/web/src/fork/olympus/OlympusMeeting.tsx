/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- fork Olympus UI avoids upstream locale catalogs; mission and olympus classes live in local stylesheets */
import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { deriveThreadPendingBackgroundTasks } from "@t3tools/client-runtime/state/thread-execution";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useNavigate } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { useState } from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { newMessageId } from "../../lib/utils";
import {
  readEnvironmentThreadGroupsEnabled,
  useProjects,
  useQuietThreadShell,
  useThreadHistory,
} from "../../state/entities";
import { readEnvironment } from "../../state/environments";
import { environmentSummaries } from "../../state/presentation";
import { threadEnvironment, useEnvironmentThread } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { toastManager } from "../../components/ui/toast";
import { cabinGroup, GOD_IDS, GODS, withoutBrief, type GodId, modelName } from "../cabins/cabins";
import { resolveCabinJobModel } from "../cabins/cabinAgents";
import { GodFace } from "../cabins/GodFace";
import {
  GhostButton,
  MissionButton,
  MissionIcon,
  MissionMenu,
  ProviderMark,
  Segmented,
} from "../mission/ui";
import { missionSwap } from "../mission/zoom";
import {
  createOlympusParserCache,
  extractLatestOlympusResult,
  formatOlympusDuration,
  formatOlympusTokens,
  maskOlympusText,
  OLYMPUS_RETRY_RESULT_PROMPT,
  olympusDraftText,
  olympusFollowUpPrompt,
  parseOlympusSeatsFromPrompt,
  seatDisplayName,
  seatLetter,
  olympusRoundLabels,
  parseOlympusRoundsFromPrompt,
  type OlympusResult,
  type OlympusSeat,
} from "./olympus";
import "./olympus.css";

function isRunActive(status: string | undefined): boolean {
  return (
    status === "preparing" ||
    status === "queued" ||
    status === "starting" ||
    status === "running" ||
    status === "waiting"
  );
}

function isSubagentActive(status: string | undefined): boolean {
  return status === "pending" || status === "running" || status === "waiting";
}

const olympusParserCache = createOlympusParserCache();

function toMs(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (value instanceof Date) return value.getTime();
  if (DateTime.isDateTime(value)) return DateTime.toEpochMillis(value);
  return null;
}

function modelDriver(god: GodId): string {
  return (GODS[god].chat as unknown as { readonly instanceId: string }).instanceId;
}

function modelLabel(god: GodId): string {
  return modelName(GODS[god].chat);
}

interface StopTarget {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

async function runInterruptCouncil(input: {
  readonly targets: readonly StopTarget[];
  readonly interruptTurn: (
    args: Parameters<typeof threadEnvironment.interruptTurn.run>[1],
  ) => Promise<AtomCommandResult<unknown, unknown>>;
  readonly setStopping: (value: boolean) => void;
  readonly setActionError: (value: string | null) => void;
}) {
  input.setStopping(true);
  input.setActionError(null);
  try {
    const results = await Promise.all(
      input.targets.map((target) =>
        input.interruptTurn({
          environmentId: target.environmentId,
          input: { threadId: target.threadId },
        }),
      ),
    );
    const failed = results.find((result) => result._tag === "Failure");
    if (failed) {
      const msg =
        thrownErrorMessage(squashAtomCommandFailure(failed)) ??
        "Could not stop the meeting. Check the connection and try again.";
      input.setActionError(msg);
    }
  } finally {
    input.setStopping(false);
  }
}

async function runSendChairMessage(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly runtimeMode: RuntimeMode;
  readonly text: string;
  readonly startTurn: (
    args: Parameters<typeof threadEnvironment.startTurn.run>[1],
  ) => Promise<AtomCommandResult<unknown, unknown>>;
  readonly setSending: (value: boolean) => void;
  readonly setActionError: (value: string | null) => void;
  readonly onSuccess?: () => void;
}) {
  input.setSending(true);
  input.setActionError(null);
  try {
    const result = await input.startTurn({
      environmentId: input.environmentId,
      input: {
        threadId: input.threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: input.text,
          attachments: [],
        },
        runtimeMode: input.runtimeMode,
        interactionMode: "default",
        createdAt: new Date().toISOString(),
      },
    });
    if (result._tag === "Failure") {
      const msg =
        thrownErrorMessage(squashAtomCommandFailure(result)) ??
        "Could not send message to the chair. Check the connection and try again.";
      input.setActionError(msg);
      return;
    }
    input.onSuccess?.();
  } finally {
    input.setSending(false);
  }
}

function debateRoundTitle(round: number, roundLabels: readonly string[]): string {
  return `Round ${round}, ${roundLabels[round - 1]?.toLowerCase() ?? "follow-up"}`;
}

function maskDebateTo(
  to: string | undefined,
  seats: readonly OlympusSeat[],
  hidden: boolean,
): string {
  if (!to) return "";
  const lower = to.trim().toLowerCase();
  const godIndex = seats.findIndex((seat) => seat.god === lower);
  if (godIndex >= 0) {
    return hidden ? "" : `to ${GODS[seats[godIndex]!.god].name}`;
  }
  if (lower === "both" || lower === "all") {
    return `to ${lower}`;
  }
  const masked = maskOlympusText(to, seats, hidden);
  return hidden && masked.startsWith("to ") ? "" : masked;
}

export function OlympusMeeting({
  environmentId,
  threadId,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const navigate = useNavigate();
  const openNewThread = useNewThreadHandler();
  const projects = useProjects();
  const connectedIds = useAtomValue(environmentSummaries.connectedEnvironmentIdsAtom);
  const threadState = useEnvironmentThread(environmentId, threadId);
  const threadShell = useQuietThreadShell({ environmentId, threadId });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });

  const history = useThreadHistory(scopeThreadRef(environmentId, threadId));
  const loadEarlierHistory = useAtomCommand(threadEnvironment.loadEarlierHistory);

  const [view, setView] = useState("positions");
  const [hidden, setHidden] = useState(false);
  const [followUp, setFollowUp] = useState("");
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

  const online = connectedIds.includes(environmentId);
  const projection = Option.isSome(threadState.data) ? threadState.data.value : null;
  const thread = projection?.thread ?? null;
  const messages = projection?.messages ?? [];
  const runs = projection?.runs ?? [];
  const subagents = projection?.subagents ?? [];
  const pendingRequests = projection?.runtimeRequests ?? [];

  const pendingBackgroundTasks = deriveThreadPendingBackgroundTasks(projection, threadShell);
  const activeRuns = runs.filter((run) => isRunActive(run.status) && !run.queueHeld);
  const activeSubagents = subagents.filter((subagent) => isSubagentActive(subagent.status));
  const latestRun = runs.at(-1) ?? null;
  const firstRun = runs[0] ?? null;
  const latestFinishedRun = runs.findLast((run) => !isRunActive(run.status)) ?? null;
  const running =
    activeRuns.length > 0 ||
    activeSubagents.length > 0 ||
    backgroundWorkHoldsCompletion(pendingBackgroundTasks);
  const hasApproval = pendingRequests.some((req) => req.status === "pending");
  const failed = !running && latestRun?.status === "failed";
  const stopped =
    !running && (latestRun?.status === "interrupted" || latestRun?.status === "cancelled");

  const firstUserMessage = messages.find((message) => message.role === "user") ?? null;
  const requestedSeats = firstUserMessage
    ? parseOlympusSeatsFromPrompt(firstUserMessage.text)
    : null;
  const missingPromptSeats = requestedSeats === null;
  olympusParserCache.reset(`${environmentId}:${threadId}`);
  const extracted =
    requestedSeats !== null
      ? extractLatestOlympusResult(
          messages,
          requestedSeats,
          olympusParserCache,
          latestFinishedRun?.id ?? null,
        )
      : {
          result: null,
          resultRunId: null,
          hasAnyBlock: false,
          latestBlockInvalid: false,
          latestFinishedRunHasValidBlock: false,
        };
  const result = extracted.result;

  const isStaleResult =
    !running &&
    result !== null &&
    latestFinishedRun !== null &&
    !extracted.latestFinishedRunHasValidBlock;
  const needsRetryResult =
    !running &&
    !stopped &&
    !missingPromptSeats &&
    (thread !== null || extracted.hasAnyBlock) &&
    (result === null || isStaleResult);

  const firstStartMs =
    toMs(firstRun?.startedAt) ?? toMs(firstRun?.requestedAt) ?? toMs(thread?.createdAt);
  const lastEndMs = toMs(latestRun?.completedAt);
  const elapsedMs =
    firstStartMs !== null && lastEndMs !== null && lastEndMs >= firstStartMs
      ? lastEndMs - firstStartMs
      : null;

  const rawQuestion =
    result?.question ?? (firstUserMessage ? withoutBrief(firstUserMessage.text).trim() : "") ?? "";
  const displayQuestion = rawQuestion || thread?.title || "Olympus meeting";

  const seats: readonly OlympusSeat[] = result?.seats ?? [];
  const maskedQuestion = maskOlympusText(displayQuestion, seats, hidden);
  const seatCount = seats.length || requestedSeats?.length || 3;
  const round = result?.round ?? 0;
  const done = Boolean(result?.done && !running && !isStaleResult);
  const roundLabels = olympusRoundLabels(
    parseOlympusRoundsFromPrompt(firstUserMessage?.text ?? ""),
  );
  const progressSteps = [...roundLabels, "Writing the verdict"];
  const progressStep = done ? progressSteps.length : Math.min(progressSteps.length, round);

  const progressText = !online
    ? "Offline"
    : hasApproval
      ? "Waiting for approval"
      : running
        ? round > roundLabels.length
          ? `Follow-up round ${round}`
          : (progressSteps[round] ?? "Running")
        : failed
          ? "Failed"
          : stopped
            ? "Stopped"
            : isStaleResult
              ? "Previous round shown"
              : done
                ? elapsedMs !== null
                  ? `Finished in ${formatOlympusDuration(elapsedMs)}`
                  : "Finished"
                : extracted.hasAnyBlock && !result
                  ? "Result could not be read"
                  : "Waiting";

  const nameFor = (god: GodId): string => {
    const index = seats.findIndex((seat) => seat.god === god);
    return seatDisplayName(god, index >= 0 ? index : 0, hidden);
  };

  const markFor = (god: GodId, size: number) => {
    const index = seats.findIndex((seat) => seat.god === god);
    if (hidden) {
      return (
        <span
          className="olympus-letter"
          style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.44)) }}
          aria-label={`Seat ${seatLetter(index >= 0 ? index : 0)}`}
        >
          {seatLetter(index >= 0 ? index : 0)}
        </span>
      );
    }
    return <GodFace god={god} size={size} />;
  };

  const childStatsByGod = new Map<GodId, { readonly duration: string; readonly tokens: string }>();
  for (const seat of seats) {
    const subagent = seat.threadId
      ? subagents.find((candidate) => candidate.childThreadId === seat.threadId)
      : undefined;
    const startMs = toMs(subagent?.startedAt);
    const endMs = toMs(subagent?.completedAt);
    const duration =
      startMs !== null && endMs !== null && endMs >= startMs
        ? formatOlympusDuration(endMs - startMs)
        : "";
    const rawTokens =
      subagent?.workflow && "totalTokens" in subagent.workflow
        ? (subagent.workflow as { readonly totalTokens?: number }).totalTokens
        : undefined;
    const tokens = typeof rawTokens === "number" ? formatOlympusTokens(rawTokens) : "";
    childStatsByGod.set(seat.god, { duration, tokens });
  }
  const showTokens = [...childStatsByGod.values()].some((stats) => stats.tokens !== "");

  const openChairThread = () => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams({ environmentId, threadId }),
    });
  };

  const handleStop = () => {
    if (!running || stopping || !online) return;
    // Stopping the chair cancels its delegated tasks on the server without hitting unrelated child runs.
    void runInterruptCouncil({
      targets: [{ environmentId, threadId }],
      interruptTurn,
      setStopping,
      setActionError,
    });
  };

  const sendChairMessage = (text: string, onSuccess?: () => void) => {
    const trimmed = text.trim();
    if (!trimmed || !online || sending || !thread || running) return;
    void runSendChairMessage({
      environmentId,
      threadId,
      runtimeMode: thread.runtimeMode,
      text: trimmed,
      startTurn,
      setSending,
      setActionError,
      ...(onSuccess ? { onSuccess } : {}),
    });
  };

  const handleFollowUp = () => {
    const trimmed = followUp.trim();
    if (!trimmed || !online || sending || !thread || running || requestedSeats === null) return;
    const targetSeats = seats.length > 0 ? seats.map((seat) => seat.god) : requestedSeats;
    sendChairMessage(olympusFollowUpPrompt(trimmed, targetSeats), () => {
      setFollowUp("");
      setView("debate");
    });
  };

  const openDraftWithAnswer = async (god: GodId | null) => {
    const project = thread
      ? (projects.find(
          (candidate) =>
            candidate.environmentId === environmentId && candidate.id === thread.projectId,
        ) ?? null)
      : null;
    if (!project) {
      toastManager.add({
        type: "warning",
        title: "Project not found",
        description: "Could not find this meeting's project to start a draft.",
      });
      return;
    }
    if (god !== null && god !== "hermes" && !readEnvironmentThreadGroupsEnabled(environmentId)) {
      const label = readEnvironment(environmentId)?.label ?? "this machine";
      toastManager.add({
        type: "warning",
        title: `Thread groups are turned off on ${label}`,
        description: `Turn on Thread groups in Labs settings before giving this to ${GODS[god].name}.`,
      });
      return;
    }
    const ref = scopeProjectRef(environmentId, project.id as ProjectId);
    const group = god !== null && god !== "hermes" ? cabinGroup(god) : undefined;
    const opened = await openNewThread(ref, {
      envMode: "worktree",
      prompt: olympusDraftText({ question: displayQuestion, answer: result?.answer }),
      ...(group ? { group } : {}),
    });
    if (opened && god !== null) {
      useComposerDraftStore
        .getState()
        .setModelSelection(opened.draftId, resolveCabinJobModel(god), {
          explicit: true,
          replaceOptions: true,
        });
    }
  };

  const debateGroups: {
    readonly round: number;
    readonly lines: typeof result extends null ? never : NonNullable<typeof result>["debate"];
  }[] = [];
  if (result) {
    const byRound = new Map<number, OlympusResult["debate"][number][]>();
    for (const line of result.debate) {
      const list = byRound.get(line.round) ?? [];
      list.push(line);
      byRound.set(line.round, list);
    }
    for (const [roundNumber, lines] of [...byRound.entries()].toSorted((a, b) => a[0] - b[0])) {
      debateGroups.push({ round: roundNumber, lines });
    }
  }

  return (
    <section
      className="mission-scope mission-root olympus-page"
      aria-label="Olympus meeting"
      style={
        {
          "--olympus-seat-cols": String(Math.max(2, Math.min(5, seatCount))),
        } as React.CSSProperties
      }
    >
      <header className="mission-hd olympus-header">
        <GhostButton icon="arrow-left" onClick={() => void navigate({ to: "/mission/olympus" })}>
          Back
        </GhostButton>
        <nav aria-label="Breadcrumb">
          <span>Olympus</span>
          <i>/</i>
          <h2>{maskedQuestion}</h2>
        </nav>
        <div className="mission-hd-actions">
          {running ? (
            <MissionButton variant="secondary" disabled={stopping || !online} onClick={handleStop}>
              {stopping ? "Stopping..." : "Stop"}
            </MissionButton>
          ) : null}
          <GhostButton icon="arrow-up-right" onClick={openChairThread}>
            Open thread
          </GhostButton>
        </div>
      </header>

      <div className="olympus-toolbar">
        <Segmented
          ariaLabel="View"
          value={view}
          onChange={(next) => missionSwap(() => setView(next), ".olympus-view")}
          options={[
            { value: "positions", label: "Positions" },
            { value: "debate", label: "Debate" },
            { value: "agree", label: "Where they agree" },
          ]}
        />
        <GhostButton
          icon="eye"
          aria-pressed={hidden}
          onClick={() => missionSwap(() => setHidden(!hidden), ".olympus-view")}
        >
          {hidden ? "Show names" : "Hide names"}
        </GhostButton>
        <GhostButton icon="plus" onClick={() => void navigate({ to: "/mission/olympus" })}>
          New meeting
        </GhostButton>
        <div className="olympus-progress" aria-live="polite">
          {progressSteps.map((label, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- steps never reorder and labels repeat
            <i key={`${index}-${label}`} data-on={index < progressStep || undefined} />
          ))}
          <span>{progressText}</span>
        </div>
      </div>

      <div className="olympus-body">
        {!online ? (
          <div className="olympus-banner" data-tone="warn">
            <MissionIcon name="wifi-off" />
            <div>
              <b>This machine is offline</b>
              <p>
                Showing the last data received. Follow-ups and Stop are disabled until it
                reconnects.
              </p>
            </div>
          </div>
        ) : null}

        {actionError ? (
          <div className="olympus-banner" data-tone="bad" role="alert">
            <MissionIcon name="triangle-alert" />
            <div>
              <b>Action failed</b>
              <p>{actionError}</p>
            </div>
          </div>
        ) : null}

        {hasApproval ? (
          <div className="olympus-banner" data-tone="warn">
            <MissionIcon name="triangle-alert" />
            <div>
              <b>Waiting for approval</b>
              <p>The chair or one of the gods needs a decision before continuing.</p>
            </div>
            <MissionButton variant="secondary" onClick={openChairThread}>
              Open thread
            </MissionButton>
          </div>
        ) : null}

        {failed ? (
          <div className="olympus-banner" data-tone="bad">
            <MissionIcon name="triangle-alert" />
            <div>
              <b>The meeting failed</b>
              <p>Open the thread to inspect what went wrong.</p>
            </div>
            <MissionButton variant="secondary" onClick={openChairThread}>
              Open thread
            </MissionButton>
          </div>
        ) : stopped && !done ? (
          <div className="olympus-banner" data-tone="warn">
            <MissionIcon name="circle" />
            <div>
              <b>The meeting was stopped</b>
              <p>You can send a follow-up to continue or inspect the thread.</p>
            </div>
          </div>
        ) : null}

        {missingPromptSeats && thread !== null && !running ? (
          <div className="olympus-banner" data-tone="warn">
            <MissionIcon name="triangle-alert" />
            <div>
              <b>Could not read the seated gods</b>
              <p>
                {history.hasMoreHistory
                  ? "The start of this meeting is not loaded yet."
                  : "The original meeting prompt is missing or could not be parsed."}
              </p>
            </div>
            {history.hasMoreHistory ? (
              <MissionButton
                variant="secondary"
                disabled={!online || history.loading}
                onClick={() =>
                  void loadEarlierHistory({
                    environmentId,
                    input: { threadId, throughStart: true },
                  })
                }
              >
                {history.loading ? "Loading..." : "Load the start"}
              </MissionButton>
            ) : null}
            <MissionButton variant="secondary" onClick={openChairThread}>
              Open thread
            </MissionButton>
          </div>
        ) : null}

        {needsRetryResult ? (
          <div className="olympus-banner" data-tone="warn">
            <MissionIcon name="triangle-alert" />
            <div>
              <b>
                {isStaleResult
                  ? "Latest round did not post a valid Olympus result"
                  : "No valid Olympus result yet"}
              </b>
              <p>
                {isStaleResult
                  ? "Showing the result from the previous round."
                  : extracted.hasAnyBlock
                    ? "The chair's latest result block could not be parsed."
                    : "The chair finished without posting an Olympus result block."}
              </p>
            </div>
            <MissionButton
              variant="secondary"
              disabled={!online || sending}
              onClick={() => sendChairMessage(OLYMPUS_RETRY_RESULT_PROMPT)}
            >
              Ask chair again
            </MissionButton>
            <MissionButton variant="secondary" onClick={openChairThread}>
              Open thread
            </MissionButton>
          </div>
        ) : null}

        <div className="olympus-view">
          {view === "positions" ? (
            seats.length > 0 ? (
              <div className="olympus-stage">
                {seats.map((seat, index) => (
                  <article key={seat.god} className="olympus-seat olympus-in">
                    <div className="olympus-who">
                      {markFor(seat.god, 38)}
                      <span>
                        <b>{seatDisplayName(seat.god, index, hidden)}</b>
                        {hidden ? null : (
                          <small>
                            <ProviderMark
                              driverKind={modelDriver(seat.god)}
                              label={modelLabel(seat.god)}
                              size={14}
                            />
                            {modelLabel(seat.god)}
                          </small>
                        )}
                      </span>
                      {seat.absent ? (
                        <em className="mission-warn">Skipped</em>
                      ) : seat.moved !== undefined ? (
                        <em className={seat.moved ? "mission-info" : "mission-muted"}>
                          {seat.moved ? "Changed position" : "Held"}
                        </em>
                      ) : null}
                    </div>
                    <h3>{maskOlympusText(seat.start, seats, hidden)}</h3>
                    <p>{maskOlympusText(seat.why, seats, hidden)}</p>
                    {seat.risk ? (
                      <>
                        <h4>Biggest risk</h4>
                        <p>{maskOlympusText(seat.risk, seats, hidden)}</p>
                      </>
                    ) : null}
                    {seat.files.length > 0 ? (
                      <>
                        <h4>Read in the code</h4>
                        {seat.files.map((file) => (
                          <div key={`${file.path}:${file.note}`} className="olympus-ref">
                            <MissionIcon name="file-text" className="mission-icon-small" />
                            <code>{maskOlympusText(file.path, seats, hidden)}</code>
                            <span>{maskOlympusText(file.note, seats, hidden)}</span>
                          </div>
                        ))}
                      </>
                    ) : null}
                    {seat.asked || seat.reply ? (
                      <div className="olympus-in">
                        <h4>Asked by the others</h4>
                        <p className="olympus-qa">
                          {seat.asked ? <b>{maskOlympusText(seat.asked, seats, hidden)} </b> : null}
                          {seat.reply ? maskOlympusText(seat.reply, seats, hidden) : null}
                        </p>
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            ) : (
              <div className="olympus-wait">
                <MissionIcon name="circle-dashed" />
                {running
                  ? "Waiting for opening positions from the gods"
                  : "No positions recorded yet"}
              </div>
            )
          ) : view === "debate" ? (
            <div className="olympus-debate">
              {debateGroups.length > 0 ? (
                debateGroups.map((group) => (
                  <div key={group.round} className="olympus-in">
                    <h4>{debateRoundTitle(group.round, roundLabels)}</h4>
                    {group.lines.map((line) => (
                      <div
                        key={`${group.round}-${line.from}-${line.to ?? ""}-${line.text}`}
                        className="olympus-say"
                      >
                        {markFor(line.from, 30)}
                        <div>
                          <b>{nameFor(line.from)}</b>{" "}
                          <span>{maskDebateTo(line.to, seats, hidden)}</span>
                          <p>{maskOlympusText(line.text, seats, hidden)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ))
              ) : (
                <div className="olympus-wait">
                  <MissionIcon name="circle-dashed" />
                  The debate starts after the opening positions
                </div>
              )}
            </div>
          ) : (
            <div className="olympus-split" role="table" aria-label="Where they agree">
              <div className="olympus-split-row olympus-row-head" role="row">
                <span>Point</span>
                {seats.map((seat, index) => (
                  <span key={seat.god} className="olympus-split-cell">
                    {markFor(seat.god, 20)}
                    {seatDisplayName(seat.god, index, hidden)}
                  </span>
                ))}
                <span className="olympus-row-end">Result</span>
              </div>
              {result && result.agree.length > 0 ? (
                result.agree.map((entry) => {
                  const agreeSet = new Set<GodId>(entry.gods);
                  const yes = seats.filter((seat) => agreeSet.has(seat.god)).length;
                  return (
                    <div key={entry.point} className="olympus-split-row" role="row">
                      <span>
                        <b>{maskOlympusText(entry.point, seats, hidden)}</b>
                      </span>
                      {seats.map((seat) => {
                        const agrees = agreeSet.has(seat.god);
                        return (
                          <span
                            key={seat.god}
                            className={`olympus-split-cell ${agrees ? "mission-good" : "mission-muted"}`}
                          >
                            <MissionIcon name={agrees ? "check" : "minus"} />
                            {agrees ? "Agrees" : "Disagrees"}
                          </span>
                        );
                      })}
                      <span
                        className={`olympus-row-end ${yes === seats.length ? "mission-good" : "mission-muted"}`}
                      >
                        {yes === seats.length ? "All agree" : `${yes} of ${seats.length}`}
                      </span>
                    </div>
                  );
                })
              ) : (
                <div className="olympus-wait">No agreement points recorded yet</div>
              )}
            </div>
          )}
        </div>

        {result?.answer ? (
          <div className="olympus-verdict olympus-in">
            <div>
              {isStaleResult ? (
                <small className="olympus-setup-row-meta">From previous round</small>
              ) : null}
              <b>{maskOlympusText(result.answer.title, seats, hidden)}</b>
              <p>{maskOlympusText(result.answer.detail, seats, hidden)}</p>
            </div>
            <MissionButton
              variant="secondary"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={(event) => {
                setMenuAnchor(event.currentTarget);
                setMenuOpen(!menuOpen);
              }}
            >
              Give to a cabin
            </MissionButton>
            <MissionButton variant="primary" onClick={() => void openDraftWithAnswer(null)}>
              Use this answer
            </MissionButton>
          </div>
        ) : null}

        {seats.length > 0 ? (
          <div
            className="olympus-table"
            role="table"
            aria-label="Seats"
            data-tokens={showTokens || undefined}
          >
            <div className="olympus-row olympus-row-head" role="row">
              <span>God</span>
              <span>Started with</span>
              <span>Ended with</span>
              <span>Time</span>
              {showTokens ? <span>Tokens</span> : null}
              <span className="olympus-row-end">Final</span>
            </div>
            {seats.map((seat, index) => {
              const stats = childStatsByGod.get(seat.god);
              return (
                <div key={seat.god} className="olympus-row" role="row">
                  <span className="olympus-row-who">
                    {markFor(seat.god, 22)}
                    <b>{seatDisplayName(seat.god, index, hidden)}</b>
                    {hidden ? null : <i>{modelLabel(seat.god)}</i>}
                  </span>
                  <span className="olympus-stance">
                    {maskOlympusText(seat.start, seats, hidden)}
                  </span>
                  <span className={seat.end ? "olympus-stance" : "mission-muted"}>
                    {seat.end
                      ? maskOlympusText(seat.end, seats, hidden)
                      : seat.absent
                        ? "Skipped"
                        : running
                          ? "Working"
                          : "Not yet"}
                  </span>
                  <span>{stats?.duration ?? ""}</span>
                  {showTokens ? <span>{stats?.tokens ?? ""}</span> : null}
                  <span
                    className={`olympus-row-end ${seat.moved ? "mission-info" : "mission-muted"}`}
                  >
                    {seat.absent
                      ? "Skipped"
                      : seat.moved === undefined
                        ? ""
                        : seat.moved
                          ? "Changed"
                          : "Held"}
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="mission-composer-box olympus-composer">
          <input
            className="mission-field"
            aria-label="Ask the council"
            placeholder={
              missingPromptSeats ? "Ask a follow-up" : `Ask all ${seatCount} a follow-up`
            }
            value={followUp}
            disabled={!online || sending || missingPromptSeats}
            onChange={(event) => setFollowUp(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !running) {
                handleFollowUp();
              }
            }}
          />
          <button
            type="button"
            className="mission-send"
            aria-label="Send"
            disabled={!followUp.trim() || !online || sending || running || missingPromptSeats}
            onClick={handleFollowUp}
          >
            <MissionIcon name="arrow-up" />
          </button>
        </div>
        {running ? (
          <p className="olympus-start-note">
            Wait for the current round to finish before sending a follow-up.
          </p>
        ) : null}
      </div>

      <MissionMenu
        open={menuOpen}
        anchor={menuAnchor}
        width={220}
        up
        onClose={() => setMenuOpen(false)}
        items={GOD_IDS.map((god) => ({
          key: god,
          label: GODS[god].name,
          logo: <GodFace god={god} size={18} />,
          onSelect: () => {
            setMenuOpen(false);
            void openDraftWithAnswer(god);
          },
        }))}
      />
    </section>
  );
}
