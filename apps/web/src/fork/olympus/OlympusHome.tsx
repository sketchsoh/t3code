/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- fork Olympus UI avoids upstream locale catalogs; mission and olympus classes live in local stylesheets */
import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { useRef, useState } from "react";

import { readLastUsedProjectKey, resolveDefaultProjectRef } from "../../hooks/useHandleNewThread";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useProjects } from "../../state/entities";
import {
  useEnvironmentProvidersIgnoringCheckedAt,
  useEnvironments,
} from "../../state/environments";
import { environmentSummaries } from "../../state/presentation";
import { environmentServerConfigsAtom } from "../../state/server";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { useUiStateStore } from "../../uiStateStore";
import { GOD_IDS, GODS, type GodId, modelName } from "../cabins/cabins";
import { GodFace } from "../cabins/GodFace";
import { agoLabel } from "../mission/model";
import { machineLabelWithPlace } from "../mission/places";
import { MissionMachinePicker, MissionProjectPicker } from "../mission/ProjectPicker";
import {
  GhostButton,
  MissionButton,
  MissionIcon,
  MissionMenu,
  ProviderMark,
  type MissionMenuItem,
} from "../mission/ui";
import { launchOlympusMeeting, type StartOlympusTurnFn } from "./launch";
import {
  isOlympusGroup,
  OLYMPUS_DEFAULT_ROUNDS,
  OLYMPUS_DEFAULT_SEATS,
  OLYMPUS_MAX_SEATS,
  OLYMPUS_MIN_SEATS,
  OLYMPUS_ROUND_OPTIONS,
} from "./olympus";
import "./olympus.css";

const olympusPastMeetingsAtom = Atom.make((get) =>
  get(environmentThreadShells.quietThreadShellsAtom)
    .filter((thread) => !thread.archivedAt && isOlympusGroup(thread.group?.id))
    .map((thread) => ({
      id: thread.id,
      environmentId: thread.environmentId,
      projectId: thread.projectId,
      title: thread.title,
      status: thread.latestRun?.status ?? "idle",
      updatedAt: thread.updatedAt,
      createdAt: thread.createdAt,
    })),
);

const ROUND_DESCRIPTIONS: Readonly<Record<(typeof OLYMPUS_ROUND_OPTIONS)[number], string>> = {
  1: "Opinions only, no debate",
  2: "One quick challenge",
  3: "Challenge, then settle",
  4: "An extra round of challenges",
  5: "Longest, uses the most quota",
};

const roundsLabel = (rounds: number) => (rounds === 1 ? "1 round" : `${rounds} rounds`);

function modelDriver(god: GodId): string {
  return (GODS[god].chat as unknown as { readonly instanceId: string }).instanceId;
}

function modelLabel(god: GodId): string {
  return modelName(GODS[god].chat);
}

interface ProviderEntryStatus {
  readonly instanceId: string;
  readonly enabled: boolean;
  readonly isAvailable: boolean;
  readonly status: string;
}

function checkModelReason(
  god: GodId,
  machineOnline: boolean,
  providersLoading: boolean,
  entriesByInstanceId: ReadonlyMap<string, ProviderEntryStatus>,
): string | null {
  if (!machineOnline || providersLoading) return null;
  const instanceId = modelDriver(god);
  const entry = entriesByInstanceId.get(instanceId);
  const label = modelLabel(god);
  if (!entry) return `${label} is not set up on this machine`;
  if (!entry.enabled) return `${label} is turned off on this machine`;
  if (!entry.isAvailable || entry.status !== "ready") {
    return `${label} is unavailable on this machine`;
  }
  return null;
}

async function runStartOlympus(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly question: string;
  readonly seats: readonly GodId[];
  readonly rounds: number;
  readonly runtimeMode: RuntimeMode | undefined;
  readonly startTurn: StartOlympusTurnFn;
  readonly submitLockRef: { current: boolean };
  readonly setStarting: (value: boolean) => void;
  readonly setError: (value: string | null) => void;
  readonly onStarted: (environmentId: EnvironmentId, threadId: string) => void;
}) {
  input.submitLockRef.current = true;
  input.setStarting(true);
  input.setError(null);
  try {
    const result = await launchOlympusMeeting({
      environmentId: input.environmentId,
      projectId: input.projectId,
      projectName: input.projectName,
      question: input.question,
      seats: input.seats,
      rounds: input.rounds,
      runtimeMode: input.runtimeMode,
      startTurn: input.startTurn,
    });
    if (!result.ok) {
      if (result.reason === "failed") {
        input.setError(
          "Could not start the meeting. Check that the machine is online and try again.",
        );
      }
      return;
    }
    input.onStarted(input.environmentId, result.threadId);
  } finally {
    input.submitLockRef.current = false;
    input.setStarting(false);
  }
}

function toMs(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value instanceof Date) return value.getTime();
  return 0;
}

function statusLabel(status: string): string {
  switch (status) {
    case "running":
    case "starting":
    case "preparing":
    case "queued":
      return "Running";
    case "failed":
    case "error":
      return "Failed";
    case "interrupted":
    case "cancelled":
    case "stopped":
      return "Stopped";
    default:
      return "Finished";
  }
}

export function OlympusHome() {
  const navigate = useNavigate();
  const projects = useProjects();
  const environmentsState = useEnvironments();
  const connectedIds = useAtomValue(environmentSummaries.connectedEnvironmentIdsAtom);
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const pastRaw = useAtomValue(olympusPastMeetingsAtom);
  const projectOrder = useUiStateStore((state) => state.projectOrder);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });

  const defaultProjectRef = resolveDefaultProjectRef(
    projects,
    projectOrder,
    readLastUsedProjectKey(),
  );
  const [selectedProjectKey, setSelectedProjectKey] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [picked, setPicked] = useState<readonly GodId[]>(OLYMPUS_DEFAULT_SEATS);
  const [rounds, setRounds] = useState<number>(OLYMPUS_DEFAULT_ROUNDS);
  const [roundsAnchor, setRoundsAnchor] = useState<HTMLElement | null>(null);
  const [roundsMenuOpen, setRoundsMenuOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const submitLockRef = useRef(false);

  const connectedSet = new Set<EnvironmentId>(connectedIds);
  const envLabelById = new Map<EnvironmentId, string>();
  for (const env of environmentsState.environments) {
    envLabelById.set(env.environmentId, env.label);
  }

  const chosenProject =
    (selectedProjectKey
      ? projects.find((project) => `${project.environmentId}:${project.id}` === selectedProjectKey)
      : undefined) ??
    (defaultProjectRef
      ? projects.find(
          (project) =>
            project.environmentId === defaultProjectRef.environmentId &&
            project.id === defaultProjectRef.projectId,
        )
      : undefined) ??
    projects[0] ??
    null;

  const chosenProjectRef = chosenProject
    ? scopeProjectRef(chosenProject.environmentId, chosenProject.id)
    : null;
  const chooseProject = (project: ScopedProjectRef) =>
    setSelectedProjectKey(`${project.environmentId}:${project.projectId}`);

  const machineOnline = chosenProject !== null && connectedSet.has(chosenProject.environmentId);
  const machineLabel = chosenProject
    ? (envLabelById.get(chosenProject.environmentId) ?? "this machine")
    : "no machine";
  const threadGroupsEnabled =
    chosenProject !== null &&
    serverConfigs.get(chosenProject.environmentId)?.settings.threadGroupsEnabled !== false;

  const chosenProviders = chosenProject
    ? providersByEnvironment.get(chosenProject.environmentId)
    : undefined;
  const providersLoading =
    chosenProject !== null && machineOnline && (!chosenProviders || chosenProviders.length === 0);
  const chosenServerSettings = chosenProject
    ? serverConfigs.get(chosenProject.environmentId)?.settings
    : undefined;
  const entriesByInstanceId = new Map<string, ProviderEntryStatus>();
  if (chosenProject && chosenProviders && chosenProviders.length > 0) {
    const entries = providerInstanceEntriesFor(
      chosenProviders,
      {
        providerInstances: chosenServerSettings?.providerInstances ?? {},
        projectSettingsOverrides: chosenServerSettings?.projectSettingsOverrides ?? {},
      },
      chosenProject.id,
    );
    for (const entry of entries) {
      entriesByInstanceId.set(entry.instanceId, {
        instanceId: entry.instanceId,
        enabled: entry.enabled,
        isAvailable: entry.isAvailable,
        status: entry.status,
      });
    }
  }

  const unavailableReasonByGod = new Map<GodId, string>();
  for (const god of GOD_IDS) {
    const reason = checkModelReason(god, machineOnline, providersLoading, entriesByInstanceId);
    if (reason !== null) unavailableReasonByGod.set(god, reason);
  }
  const chairUnavailableReason = unavailableReasonByGod.get("hermes") ?? null;
  const availableSeats = picked.filter((god) => !unavailableReasonByGod.has(god));

  const disabledReason = !chosenProject
    ? "Pick a project first."
    : !machineOnline
      ? `${machineLabelWithPlace(machineLabel)} is offline.`
      : !threadGroupsEnabled
        ? `Thread groups are turned off on ${machineLabelWithPlace(machineLabel)}.`
        : providersLoading
          ? "Checking available models on this machine..."
          : chairUnavailableReason !== null
            ? `Hermes chair model is missing: ${chairUnavailableReason}.`
            : availableSeats.length < OLYMPUS_MIN_SEATS
              ? `Pick at least ${OLYMPUS_MIN_SEATS} available gods.`
              : availableSeats.length > OLYMPUS_MAX_SEATS
                ? `Pick at most ${OLYMPUS_MAX_SEATS} gods.`
                : !question.trim()
                  ? "Write a question to start."
                  : null;

  const pastMeetings = pastRaw
    .filter((meeting) => connectedSet.has(meeting.environmentId))
    .toSorted(
      (left, right) =>
        (toMs(right.updatedAt) || toMs(right.createdAt)) -
        (toMs(left.updatedAt) || toMs(left.createdAt)),
    );

  const roundItems: MissionMenuItem[] = OLYMPUS_ROUND_OPTIONS.map((option) => ({
    key: `rounds-${option}`,
    label: roundsLabel(option),
    description: ROUND_DESCRIPTIONS[option],
    checked: rounds === option,
    onSelect: () => {
      setRounds(option);
      setRoundsMenuOpen(false);
    },
  }));

  const handleToggleGod = (god: GodId) => {
    const on = picked.includes(god);
    if (on) {
      setPicked(picked.filter((item) => item !== god));
    } else if (!unavailableReasonByGod.has(god) && picked.length < OLYMPUS_MAX_SEATS) {
      setPicked([...picked, god]);
    }
  };

  const handleStart = () => {
    if (!chosenProject || disabledReason !== null || submitLockRef.current) return;
    const ref = scopeProjectRef(chosenProject.environmentId, chosenProject.id as ProjectId);
    void runStartOlympus({
      environmentId: ref.environmentId,
      projectId: ref.projectId,
      projectName: chosenProject.title,
      question,
      seats: availableSeats,
      rounds,
      runtimeMode:
        chosenServerSettings &&
        resolveProjectSettings(chosenServerSettings, ref.projectId).settings.defaultRuntimeMode,
      startTurn,
      submitLockRef,
      setStarting,
      setError,
      onStarted: (environmentId, threadId) => {
        void navigate({
          to: "/mission/olympus/$machine/$meeting",
          params: { machine: environmentId, meeting: threadId },
        });
      },
    });
  };

  const chairModelName = modelLabel("hermes");
  const seatModelsLine = availableSeats
    .map((god) => `${GODS[god].name} (${modelLabel(god)})`)
    .join(", ");
  const totalThreads = availableSeats.length + 1;

  return (
    <section className="mission-scope mission-root olympus-page" aria-label="Olympus">
      <header className="mission-hd olympus-header">
        <GhostButton icon="arrow-left" onClick={() => void navigate({ to: "/mission" })}>
          Back
        </GhostButton>
        <nav aria-label="Breadcrumb">
          <span>Olympus</span>
          <i>/</i>
          <h2>New meeting</h2>
        </nav>
      </header>

      <div className="olympus-setup-body">
        <textarea
          className="olympus-question-input"
          rows={3}
          aria-label="Question"
          placeholder="What do you want a second opinion on?"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />

        <section className="olympus-section" aria-label="Seats">
          <h3>Seats</h3>
          {GOD_IDS.map((god) => {
            const unavailableReason = unavailableReasonByGod.get(god) ?? null;
            const on = unavailableReason === null && picked.includes(god);
            const atMax = !on && picked.length >= OLYMPUS_MAX_SEATS;
            return (
              <div key={god} className="olympus-setup-row">
                <GodFace god={god} size={26} />
                <b>{GODS[god].name}</b>
                <span className="olympus-setup-row-model">
                  <ProviderMark driverKind={modelDriver(god)} label={modelLabel(god)} size={14} />
                  {modelLabel(god)}
                </span>
                <span className="olympus-setup-row-meta">{unavailableReason ?? GODS[god].job}</span>
                <span className="olympus-spacer" />
                <GhostButton
                  icon={unavailableReason !== null ? "wifi-off" : on ? "check" : "plus"}
                  aria-pressed={on}
                  disabled={unavailableReason !== null || atMax}
                  onClick={() => handleToggleGod(god)}
                >
                  {unavailableReason !== null ? "Unavailable" : on ? "Seated" : "Add"}
                </GhostButton>
              </div>
            );
          })}
        </section>

        <section className="olympus-section" aria-label="Setup">
          <h3>Setup</h3>
          <div className="olympus-setup-row">
            <MissionIcon name="folder" className="mission-race-row-icon" />
            <b>Project</b>
            <span className="olympus-spacer" />
            <MissionProjectPicker
              value={chosenProjectRef}
              onChange={chooseProject}
              allowNoProject
            />
          </div>
          <div className="olympus-setup-row">
            <MissionIcon name="monitor" className="mission-race-row-icon" />
            <b>Runs on</b>
            <span className="olympus-spacer" />
            <MissionMachinePicker value={chosenProjectRef} onChange={chooseProject} />
          </div>
          <div className="olympus-setup-row">
            <MissionIcon name="message-square" className="mission-race-row-icon" />
            <b>Rounds</b>
            <span className="olympus-setup-row-meta">read only, no files change</span>
            <span className="olympus-spacer" />
            <GhostButton
              trail="chevron-down"
              aria-label={`Rounds: ${rounds}`}
              aria-haspopup="menu"
              aria-expanded={roundsMenuOpen}
              onClick={(event) => {
                setRoundsAnchor(event.currentTarget);
                setRoundsMenuOpen(!roundsMenuOpen);
              }}
            >
              {roundsLabel(rounds)}
            </GhostButton>
          </div>
        </section>

        <div className="olympus-setup-footer">
          <div className="olympus-start-row">
            <MissionButton
              variant="primary"
              disabled={disabledReason !== null || starting}
              onClick={() => void handleStart()}
            >
              {starting ? "Starting..." : "Call the meeting"}
            </MissionButton>
            <span className="olympus-start-note">
              {disabledReason ??
                `Starts ${totalThreads} threads (1 Hermes chair on ${chairModelName} + ${availableSeats.length} seats: ${seatModelsLine}).`}
            </span>
          </div>
          {error ? <p className="olympus-error-text">{error}</p> : null}
        </div>

        <section className="olympus-section" aria-label="Past meetings">
          <h3>Past meetings</h3>
          {pastMeetings.length > 0 ? (
            <div className="olympus-past-list">
              {pastMeetings.map((meeting) => {
                const envLabel = envLabelById.get(meeting.environmentId) ?? "Unknown machine";
                const updatedMs = toMs(meeting.updatedAt) || toMs(meeting.createdAt);
                return (
                  <button
                    key={`${meeting.environmentId}:${meeting.id}`}
                    type="button"
                    className="olympus-past-row"
                    onClick={() =>
                      void navigate({
                        to: "/mission/olympus/$machine/$meeting",
                        params: {
                          machine: meeting.environmentId,
                          meeting: meeting.id,
                        },
                      })
                    }
                  >
                    <span className="olympus-past-title">{meeting.title}</span>
                    <span className="olympus-past-meta">{statusLabel(meeting.status)}</span>
                    <span className="olympus-past-meta">{machineLabelWithPlace(envLabel)}</span>
                    {updatedMs > 0 ? (
                      <span className="olympus-past-meta">{agoLabel(updatedMs, now)}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="olympus-past-empty">
              No meetings yet. Call one above and it will show up here.
            </p>
          )}
        </section>
      </div>

      <MissionMenu
        open={roundsMenuOpen}
        anchor={roundsAnchor}
        width={280}
        onClose={() => setRoundsMenuOpen(false)}
        items={roundItems}
      />
    </section>
  );
}
