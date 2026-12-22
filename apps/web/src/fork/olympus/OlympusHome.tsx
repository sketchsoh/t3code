/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- fork Olympus UI avoids upstream locale catalogs; mission and olympus classes live in local stylesheets */
import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { formatModelSlugName } from "@t3tools/shared/model";
import { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { useRef, useState } from "react";

import { readLastUsedProjectKey, resolveDefaultProjectRef } from "../../hooks/useHandleNewThread";
import { useProjects } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { environmentSummaries } from "../../state/presentation";
import { environmentServerConfigsAtom } from "../../state/server";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { useUiStateStore } from "../../uiStateStore";
import { GOD_IDS, GODS, type GodId } from "../cabins/cabins";
import { GodFace } from "../cabins/GodFace";
import { agoLabel } from "../mission/model";
import { machineLabelWithPlace } from "../mission/places";
import {
  GhostButton,
  MissionButton,
  MissionIcon,
  MissionMenu,
  PageHeader,
  ProviderMark,
  type MissionMenuItem,
} from "../mission/ui";
import { launchOlympusMeeting } from "./launch";
import {
  isOlympusGroup,
  OLYMPUS_DEFAULT_SEATS,
  OLYMPUS_MAX_SEATS,
  OLYMPUS_MIN_SEATS,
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

function modelDriver(god: GodId): string {
  return (GODS[god].chat as unknown as { readonly instanceId: string }).instanceId;
}

function modelLabel(god: GodId): string {
  return formatModelSlugName(GODS[god].chat.model);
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
  const [projectAnchor, setProjectAnchor] = useState<HTMLElement | null>(null);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [picked, setPicked] = useState<readonly GodId[]>(OLYMPUS_DEFAULT_SEATS);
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

  const machineOnline = chosenProject !== null && connectedSet.has(chosenProject.environmentId);
  const machineLabel = chosenProject
    ? (envLabelById.get(chosenProject.environmentId) ?? "this machine")
    : "no machine";
  const threadGroupsEnabled =
    chosenProject !== null &&
    serverConfigs.get(chosenProject.environmentId)?.settings.threadGroupsEnabled !== false;

  const disabledReason = !chosenProject
    ? "Pick a project first."
    : !machineOnline
      ? `${machineLabelWithPlace(machineLabel)} is offline.`
      : !threadGroupsEnabled
        ? `Thread groups are turned off on ${machineLabelWithPlace(machineLabel)}.`
        : picked.length < OLYMPUS_MIN_SEATS
          ? `Pick at least ${OLYMPUS_MIN_SEATS} gods.`
          : picked.length > OLYMPUS_MAX_SEATS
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

  const projectItems: MissionMenuItem[] = projects.map((project) => {
    const key = `${project.environmentId}:${project.id}`;
    const envLabel = envLabelById.get(project.environmentId) ?? "Unknown machine";
    const online = connectedSet.has(project.environmentId);
    return {
      key,
      label: project.title,
      description: online
        ? machineLabelWithPlace(envLabel)
        : `${machineLabelWithPlace(envLabel)} (offline)`,
      checked:
        chosenProject?.id === project.id && chosenProject.environmentId === project.environmentId,
      onSelect: () => {
        setSelectedProjectKey(key);
        setProjectMenuOpen(false);
      },
    };
  });

  const handleToggleGod = (god: GodId) => {
    const on = picked.includes(god);
    if (on) {
      setPicked(picked.filter((item) => item !== god));
    } else if (picked.length < OLYMPUS_MAX_SEATS) {
      setPicked([...picked, god]);
    }
  };

  const handleStart = async () => {
    if (!chosenProject || disabledReason !== null || submitLockRef.current) return;
    submitLockRef.current = true;
    setStarting(true);
    setError(null);
    try {
      const ref = scopeProjectRef(chosenProject.environmentId, chosenProject.id as ProjectId);
      const result = await launchOlympusMeeting({
        environmentId: ref.environmentId,
        projectId: ref.projectId,
        projectName: chosenProject.title,
        question,
        seats: picked,
        startTurn,
      });
      if (!result.ok) {
        if (result.reason === "failed") {
          setError("Could not start the meeting. Check that the machine is online and try again.");
        }
        return;
      }
      void navigate({
        to: "/mission/olympus/$environmentId/$threadId",
        params: {
          environmentId: ref.environmentId,
          threadId: result.threadId,
        },
      });
    } finally {
      submitLockRef.current = false;
      setStarting(false);
    }
  };

  const chairModelName = modelLabel("hermes");
  const seatModelsLine = picked.map((god) => `${GODS[god].name} (${modelLabel(god)})`).join(", ");
  const totalThreads = picked.length + 1;

  return (
    <section className="mission-scope mission-root olympus-page" aria-label="Olympus">
      <PageHeader
        left={
          <GhostButton icon="arrow-left" onClick={() => void navigate({ to: "/mission" })}>
            Back
          </GhostButton>
        }
        crumbs={[<span key="mission">Mission Control</span>]}
        title="Olympus"
      />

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
            const on = picked.includes(god);
            const atMax = !on && picked.length >= OLYMPUS_MAX_SEATS;
            return (
              <div key={god} className="olympus-setup-row">
                <GodFace god={god} size={26} />
                <b>{GODS[god].name}</b>
                <span className="olympus-setup-row-model">
                  <ProviderMark driverKind={modelDriver(god)} label={modelLabel(god)} size={14} />
                  {modelLabel(god)}
                </span>
                <span className="olympus-setup-row-meta">{GODS[god].job}</span>
                <span className="olympus-spacer" />
                <GhostButton
                  icon={on ? "check" : "plus"}
                  aria-pressed={on}
                  disabled={atMax}
                  onClick={() => handleToggleGod(god)}
                >
                  {on ? "Seated" : "Add"}
                </GhostButton>
              </div>
            );
          })}
        </section>

        <section className="olympus-section" aria-label="Setup">
          <h3>Setup</h3>
          <div className="olympus-setup-row">
            <MissionIcon name="folder" className="mission-race-row-icon" />
            <b>{chosenProject ? chosenProject.title : "No project"}</b>
            <span className="olympus-setup-row-meta">
              {chosenProject
                ? `${machineLabelWithPlace(machineLabel)}${machineOnline ? "" : " (offline)"}`
                : ""}
            </span>
            <span className="olympus-spacer" />
            <GhostButton
              aria-haspopup="menu"
              aria-expanded={projectMenuOpen}
              disabled={projects.length === 0}
              onClick={(event) => {
                setProjectAnchor(event.currentTarget);
                setProjectMenuOpen(!projectMenuOpen);
              }}
            >
              Change
            </GhostButton>
          </div>
          <div className="olympus-setup-row">
            <MissionIcon name="message-square" className="mission-race-row-icon" />
            <b>3 rounds</b>
            <span className="olympus-spacer" />
            <span className="olympus-setup-row-meta">read only, no files change</span>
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
                `Starts ${totalThreads} threads (1 Hermes chair on ${chairModelName} + ${picked.length} seats: ${seatModelsLine}).`}
            </span>
          </div>
          {error ? <p className="olympus-error-text">{error}</p> : null}
        </div>

        {pastMeetings.length > 0 ? (
          <section className="olympus-section" aria-label="Past meetings">
            <h3>Past meetings</h3>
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
                        to: "/mission/olympus/$environmentId/$threadId",
                        params: {
                          environmentId: meeting.environmentId,
                          threadId: meeting.id,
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
          </section>
        ) : null}
      </div>

      <MissionMenu
        open={projectMenuOpen}
        anchor={projectAnchor}
        width={280}
        onClose={() => setProjectMenuOpen(false)}
        items={projectItems}
      />
    </section>
  );
}
