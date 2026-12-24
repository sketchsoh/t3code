/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { type ScopedProjectRef } from "@t3tools/contracts/environment";
import { exitMs } from "../motion";
import { useNavigate } from "@tanstack/react-router";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
  type UIEvent,
} from "react";

import { useMissionTestResult } from "../testResults";
import { agoLabel, pluralize, resetAtLabel, type MissionThread } from "../model";
import {
  isMistActive,
  canonicalRaceId,
  maskMistText,
  orderRaceRuns,
  raceRunLetter,
  raceRunName,
} from "../mist";
import { MissionMachinePicker, MissionProjectPicker } from "../ProjectPicker";
import { missionSwap } from "../zoom";
import {
  useMissionActions,
  useMissionMode,
  useMissionRaceProjects,
  useMissionSource,
  type MissionArtifact,
  type MissionActionResult,
  useMissionArtifactPreview,
  useMissionArtifacts,
  useMissionFamilies,
  useMissionHarnesses,
  useMissionNow,
  useMissionThreads,
  type MissionHarness,
} from "../source";
import { useMissionStore, type MissionRaceSelection } from "../stores";
import {
  DiffBlock,
  GhostButton,
  MissionArtifactPreview,
  MissionButton,
  MissionIcon,
  MissionMenu,
  ProviderMark,
  Segmented,
  type MissionMenuItem,
} from "../ui";
import "./race.css";

const RACE_EXIT_MS = 140;

function CollapsePresence<T>({
  value,
  className,
  children,
}: {
  readonly value: T | null | undefined;
  readonly className?: string;
  readonly children: (value: T, active: boolean) => ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<T | null>(value ?? null);
  const [prevValue, setPrevValue] = useState<T | null | undefined>(value);
  if (prevValue !== value) {
    setPrevValue(value);
    if (value !== null && value !== undefined) setSnapshot(value);
  }
  const open = value !== null && value !== undefined;
  const shown = open ? value : snapshot;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears retained content after its collapse exit finishes
  useEffect(() => {
    if (open || snapshot === null) return;
    const timer = window.setTimeout(() => setSnapshot(null), exitMs(RACE_EXIT_MS));
    return () => window.clearTimeout(timer);
  }, [open, snapshot]);

  return (
    <div
      className={className ? `mission-race-collapse ${className}` : "mission-race-collapse"}
      data-open={open ? "true" : "false"}
      data-leaving={!open && shown !== null ? "true" : undefined}
      inert={!open || undefined}
      aria-hidden={!open || undefined}
    >
      <div className="mission-race-collapse-clip">
        {shown !== null ? children(shown, open) : null}
      </div>
    </div>
  );
}

interface LeavingSelectionRow {
  readonly key: string;
  readonly insertIndex: number;
  readonly selection: MissionRaceSelection;
  readonly harness: MissionHarness | undefined;
}

function RaceScrollColumn({
  scrollKey,
  className,
  savedScroll,
  syncingRef,
  children,
}: {
  readonly scrollKey: string;
  readonly className: string;
  readonly savedScroll: Map<string, { top: number; left: number }>;
  readonly syncingRef: MutableRefObject<boolean>;
  readonly children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores saved column scroll offsets after view swaps
  useLayoutEffect(() => {
    const col = ref.current;
    if (!col) return;
    const saved = savedScroll.get(scrollKey);
    if (saved) {
      col.scrollTop = saved.top;
      col.scrollLeft = saved.left;
    }
  }, [scrollKey, savedScroll]);

  return (
    <div
      ref={ref}
      data-scroll-key={scrollKey}
      onScroll={(event) => {
        const source = event.currentTarget;
        savedScroll.set(scrollKey, { top: source.scrollTop, left: source.scrollLeft });
        syncScroll(event, syncingRef);
        const target = source.nextElementSibling ?? source.previousElementSibling;
        if (target instanceof HTMLElement) {
          const siblingKey = target.dataset.scrollKey;
          if (siblingKey) {
            savedScroll.set(siblingKey, { top: target.scrollTop, left: target.scrollLeft });
          }
        }
      }}
      className={className}
    >
      {children}
    </div>
  );
}

function harnessModels(harness: MissionHarness | undefined) {
  if (harness === undefined) return [];
  return (
    harness.modelOptions ??
    harness.models.map((name) => ({
      slug: name,
      name,
    }))
  );
}

function modelLabel(harness: MissionHarness | undefined, modelSlug: string): string {
  return harnessModels(harness).find((model) => model.slug === modelSlug)?.name ?? modelSlug;
}

function harnessLimitLabel(harness: MissionHarness, now: number): string {
  const limits = harness.limits;
  if (limits === null || limits.remainingPercent === null) return "No limit reported";
  return `${Math.round(limits.remainingPercent)}% left, resets ${resetAtLabel(limits.resetsAt, now)}`;
}

function harnessForThread(
  harnesses: readonly MissionHarness[],
  thread: MissionThread,
): MissionHarness | undefined {
  return (
    harnesses.find(
      (harness) => harness.id === `${thread.environmentId}:${thread.providerInstanceId}`,
    ) ?? harnesses.find((harness) => harness.providerInstanceId === thread.providerInstanceId)
  );
}

function runLabel(
  run: MissionThread,
  index: number,
  blind: boolean,
  harnesses: readonly MissionHarness[],
): string {
  if (blind) return raceRunName(index);
  const harness = harnessForThread(harnesses, run);
  return harness?.label ?? run.driverKind ?? run.providerInstanceId;
}

const isPreview = (artifact: { readonly kind: string }) =>
  artifact.kind === "image" || artifact.kind === "page";
function RaceRunPreview({
  runKey,
  width,
  height,
}: {
  readonly runKey: string;
  readonly width: number;
  readonly height: number;
}) {
  const live = useMissionMode() === "live";
  const artifacts = useMissionArtifacts(runKey, true);
  const artifact = artifacts.find(isPreview);
  const versionIndex = artifact === undefined ? 0 : artifact.versions.length - 1;
  const state = useMissionArtifactPreview(
    artifact ?? {
      id: "none",
      threadKey: runKey,
      name: "",
      kind: "image",
      createdAt: null,
      runId: null,
      messageId: null,
      url: null,
      width: 0,
      height: 0,
      versions: [],
    },
    versionIndex,
    artifact !== undefined,
  );
  if (artifact === undefined) {
    return (
      <div className="mission-race-empty">
        These runs did not produce a preview. Compare their files instead.
      </div>
    );
  }
  return (
    <MissionArtifactPreview
      state={state}
      width={width}
      height={height}
      designWidth={artifact.width || undefined}
      designHeight={artifact.height || undefined}
      fill
      natural={live}
    />
  );
}

function RaceDiff({ artifact }: { readonly artifact: MissionArtifact }) {
  const state = useMissionArtifactPreview(artifact, artifact.versions.length - 1, true);
  if (state.status === "unavailable") return <p>{state.reason}</p>;
  return state.status === "ready" && state.preview.type === "diff" ? (
    <DiffBlock {...state.preview} />
  ) : null;
}

function RaceRunFiles({
  runKey,
  label,
  onOpen,
}: {
  readonly runKey: string;
  readonly label: string;
  readonly onOpen: () => void;
}) {
  const artifacts = useMissionArtifacts(runKey, true);
  const sample = useMissionSource().fixtureDiff?.(runKey);
  if (sample) return <DiffBlock {...sample} />;
  const diffs = artifacts.filter((a) => a.kind === "diff");
  if (diffs.length === 0) {
    return (
      <div className="mission-arena-empty">
        <p>No changed files reported for {label}.</p>
        <GhostButton icon="arrow-up-right" onClick={onOpen}>
          Open {label}
        </GhostButton>
      </div>
    );
  }
  return diffs.map((a) => <RaceDiff key={a.id} artifact={a} />);
}

function RaceChecks({
  runKey,
  summary = false,
  runLabelText,
  onOpen,
}: {
  readonly runKey: string;
  readonly summary?: boolean;
  readonly runLabelText?: string;
  readonly onOpen?: () => void;
}) {
  const result = useMissionTestResult(runKey, true);
  const fixture = useMissionMode() === "fixture";
  const hasDetails =
    fixture && result.total !== null
      ? true
      : Boolean(result.command) ||
        result.total !== null ||
        result.state === "passed" ||
        result.state === "failed";
  if (!summary && !hasDetails) {
    const shownLabel = runLabelText ?? "this run";
    return (
      <div className="mission-arena-empty">
        <p>No checks reported for {shownLabel}.</p>
        {onOpen ? (
          <GhostButton icon="arrow-up-right" onClick={onOpen}>
            Open {shownLabel}
          </GhostButton>
        ) : null}
      </div>
    );
  }
  const label =
    result.total !== null && result.passed !== null
      ? `${result.passed} of ${result.total}`
      : result.state === "passed"
        ? "Passed"
        : result.state === "failed"
          ? "Failed"
          : "Not reported";
  const status = (
    <span
      className={
        result.state === "passed"
          ? "mission-good"
          : result.state === "failed"
            ? "mission-bad"
            : "mission-muted"
      }
    >
      {label}
    </span>
  );
  if (summary) return status;
  return (
    <pre className="mission-terminal-preview">
      {fixture && result.total !== null ? (
        <>
          <i className="g">✓</i> renders at 3 sizes{"\n"}
          <i className="g">✓</i> clock contrast above 7:1{"\n"}
          <i className="g">✓</i> no repainting when idle{"\n"}
          {result.state === "passed" ? <i className="g">✓</i> : <i className="r">✗</i>} respects
          reduced motion
        </>
      ) : (
        <>
          {result.command}
          {result.command ? "\n" : null}
          {status}
        </>
      )}
    </pre>
  );
}

function syncScroll(event: UIEvent<HTMLDivElement>, syncingRef: MutableRefObject<boolean>) {
  if (syncingRef.current) return;
  const source = event.currentTarget;
  const target = source.nextElementSibling ?? source.previousElementSibling;
  if (!(target instanceof HTMLElement)) return;
  syncingRef.current = true;
  const max = source.scrollHeight - source.clientHeight;
  if (max > 0) {
    const nextTop = Math.round(
      (source.scrollTop / max) * (target.scrollHeight - target.clientHeight),
    );
    if (Math.abs(target.scrollTop - nextTop) > 1) target.scrollTop = nextTop;
  }
  if (Math.abs(target.scrollLeft - source.scrollLeft) > 1) target.scrollLeft = source.scrollLeft;
  requestAnimationFrame(() => {
    syncingRef.current = false;
  });
}

function RaceWipeComparison({
  leftRunKey,
  rightRunKey,
  leftLabel,
  rightLabel,
}: {
  readonly leftRunKey: string;
  readonly rightRunKey: string;
  readonly leftLabel: string;
  readonly rightLabel: string;
}) {
  const [wipe, setWipe] = useState(50);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLSpanElement | null>(null);
  const dragRectRef = useRef<DOMRect | null>(null);
  const liveWipeRef = useRef(50);

  const clampWipe = (clientX: number, rect: DOMRect) =>
    Math.round(Math.max(2, Math.min(98, ((clientX - rect.left) / rect.width) * 100)));

  const applyWipeDom = (value: number) => {
    liveWipeRef.current = value;
    if (containerRef.current !== null) {
      containerRef.current.style.setProperty("--x", `${value}%`);
    }
    if (handleRef.current !== null) {
      handleRef.current.style.left = `${value}%`;
    }
  };

  return (
    <div
      ref={containerRef}
      className="mission-arena-wipe"
      style={{ ["--x" as string]: `${wipe}%` }}
    >
      <div className="mission-arena-wipe-layer">
        <RaceRunPreview runKey={leftRunKey} width={1200} height={520} />
      </div>
      <div className="mission-arena-wipe-layer mission-arena-wipe-right">
        <RaceRunPreview runKey={rightRunKey} width={1200} height={520} />
      </div>
      <span className="mission-arena-wipe-label mission-arena-wipe-left-label">{leftLabel}</span>
      <span className="mission-arena-wipe-label mission-arena-wipe-right-label">{rightLabel}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={wipe}
        aria-label="Compare runs"
        className="mission-arena-wipe-range"
        onChange={(event) => {
          const next = Number(event.target.value);
          applyWipeDom(next);
          setWipe(next);
        }}
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          const container = containerRef.current;
          if (container === null) return;
          const rect = container.getBoundingClientRect();
          if (rect.width <= 0) return;
          dragRectRef.current = rect;
          applyWipeDom(clampWipe(event.clientX, rect));
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const rect = dragRectRef.current;
          if (rect === null || rect.width <= 0) return;
          applyWipeDom(clampWipe(event.clientX, rect));
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          if (dragRectRef.current !== null) {
            dragRectRef.current = null;
            setWipe(liveWipeRef.current);
          }
        }}
        onPointerCancel={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          if (dragRectRef.current !== null) {
            dragRectRef.current = null;
            setWipe(liveWipeRef.current);
          }
        }}
      />
      <span ref={handleRef} className="mission-arena-wipe-handle" style={{ left: `${wipe}%` }}>
        <MissionIcon name="move-horizontal" />
      </span>
    </div>
  );
}

export function MissionRace() {
  const navigate = useNavigate();
  const families = useMissionFamilies();
  const threads = useMissionThreads();
  const harnesses = useMissionHarnesses();
  const actions = useMissionActions();
  const now = useMissionNow();
  const race = useMissionStore((state) => state.race);
  const openRace = useMissionStore((state) => state.openRace);
  const setRaceState = useMissionStore((state) => state.setRaceState);
  const setRaceMist = useMissionStore((state) => state.setRaceMist);
  const fixture = useMissionMode() === "fixture";
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [branch, setBranch] = useState("");
  const [edited, setEdited] = useState(false);
  const [leavingRows, setLeavingRows] = useState<readonly LeavingSelectionRow[]>([]);
  const [rowKeyState, setRowKeyState] = useState<{
    readonly keys: readonly string[];
    readonly next: number;
  }>({ keys: [], next: 1 });
  const [columnScroll] = useState(() => new Map<string, { top: number; left: number }>());
  const syncingScrollRef = useRef(false);
  const leaveTimersRef = useRef(new Map<string, number>());
  const requestedCanonical = race.raceId ? canonicalRaceId(race.raceId) : null;
  const raceFamily =
    (requestedCanonical
      ? families.find(
          (family) =>
            family.kind === "race" && canonicalRaceId(family.raceId) === requestedCanonical,
        )
      : undefined) ?? families.find((family) => family.kind === "race");
  const activeRaceId = raceFamily?.raceId ?? race.raceId ?? null;
  const activeCanonical = activeRaceId ? canonicalRaceId(activeRaceId) : null;
  const rawRuns = [...threads.values()].filter(
    (thread) => activeCanonical !== null && canonicalRaceId(thread.raceId) === activeCanonical,
  );
  const runs = orderRaceRuns(rawRuns, activeRaceId);
  const mist = isMistActive(activeRaceId, runs, race.blindByRace);
  // Opened without a race, or after its threads were deleted, there is nothing to compare.
  const isSetup = race.mode === "setup" || (!fixture && threads.size > 0 && runs.length === 0);
  const projects = useMissionRaceProjects(race.projectId, isSetup);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears pending row exit timers on unmount
  useEffect(() => {
    const timers = leaveTimersRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const scheduleLeave = (rowKey: string, insertIndex: number, selection: MissionRaceSelection) => {
    const harness = harnesses.find((candidate) => candidate.id === selection.harnessId);
    const entry: LeavingSelectionRow = { key: rowKey, insertIndex, selection, harness };
    setLeavingRows((current) => [...current.filter((row) => row.key !== rowKey), entry]);
    const prevTimer = leaveTimersRef.current.get(rowKey);
    if (prevTimer !== undefined) window.clearTimeout(prevTimer);
    const delay = exitMs(RACE_EXIT_MS);
    const timer = window.setTimeout(() => {
      leaveTimersRef.current.delete(rowKey);
      setLeavingRows((current) => current.filter((row) => row.key !== rowKey));
    }, delay);
    leaveTimersRef.current.set(rowKey, timer);
  };
  const baseBranch =
    branch ||
    (fixture
      ? "main"
      : (projects.refs.find((ref) => ref.isDefault)?.name ??
        projects.refs.find((branchOption) => branchOption.current)?.name ??
        ""));
  async function perform(action: Promise<MissionActionResult>) {
    setError(null);
    setBusy(true);
    const result = await action.catch(() => null);
    setBusy(false);
    if (!result?.ok) setError(result?.error ?? "Could not complete the race action.");
    return result;
  }
  const [projectAnchor, setProjectAnchor] = useState<HTMLElement | null>(null);
  const [projectOpen, setProjectOpen] = useState(false);
  const [runModelAnchor, setRunModelAnchor] = useState<HTMLElement | null>(null);
  const [runModelIndex, setRunModelIndex] = useState<number | null>(null);
  const [addRunAnchor, setAddRunAnchor] = useState<HTMLElement | null>(null);
  const [addRunOpen, setAddRunOpen] = useState(false);
  const [judgeAnchor, setJudgeAnchor] = useState<HTMLElement | null>(null);
  const [judgeOpen, setJudgeOpen] = useState(false);
  const [combineAnchor, setCombineAnchor] = useState<HTMLElement | null>(null);
  const [combineOpen, setCombineOpen] = useState(false);

  const activeFamily =
    raceFamily ?? families.find((family) => runs.some((run) => family.members.includes(run.key)));
  const title = activeFamily?.title ?? runs[0]?.prompt ?? "New race";
  const displayTitle = mist ? maskMistText(title, runs, harnesses) : title;
  const someRunning = runs.some((run) => run.state === "running");
  const unsettledWinner =
    !fixture && runs.some((run) => !run.won && run.state !== "settled")
      ? runs.find((run) => run.won)
      : undefined;
  // Judging and combining need finished runs to read, and end with the pick.
  const comparable = runs.length > 1 && !someRunning && !runs.some((run) => run.won);
  const anyRaceState = runs.some((run) => run.state === "race");
  const leftKey = race.leftRunKey ?? runs[0]?.key ?? null;
  const rightKey = race.rightRunKey ?? runs[1]?.key ?? runs[0]?.key ?? null;
  const leftIndex = Math.max(
    0,
    runs.findIndex((run) => run.key === leftKey),
  );
  const rightIndex = Math.max(
    0,
    runs.findIndex((run) => run.key === rightKey),
  );
  const leftRun = runs[leftIndex];
  const rightRun = runs[rightIndex];
  const leftArtifacts = useMissionArtifacts(leftRun?.key ?? null, !isSetup);
  const rightArtifacts = useMissionArtifacts(rightRun?.key ?? null, !isSetup);
  const hasPreview = leftArtifacts.some(isPreview) && rightArtifacts.some(isPreview);
  const view = race.view === "preview" && !hasPreview ? "files" : race.view;
  const env = isSetup ? projects.active?.environmentId : leftRun?.environmentId;
  const availableHarnesses = harnesses.filter(
    (harness) => !harness.removed && harness.enabled && (fixture || env === harness.environmentId),
  );
  const defaultSelections = availableHarnesses
    .filter((h) => h.available && harnessModels(h).length > 0)
    .slice(0, 3)
    .map((harness) => ({
      harnessId: harness.id,
      model: harnessModels(harness)[0]?.slug ?? "",
    }));
  const selections =
    edited || race.selections.length > 0
      ? race.selections.filter((selection) =>
          availableHarnesses.some((h) => h.id === selection.harnessId),
        )
      : defaultSelections;
  const selectionOccurrences = new Map<string, number>();
  const selectionRows = selections.map((selection, index) => {
    const base = `${selection.harnessId}:${selection.model}`;
    const occurrence = selectionOccurrences.get(base) ?? 0;
    selectionOccurrences.set(base, occurrence + 1);
    const fallbackKey = `${base}:${occurrence}`;
    const stableKey =
      rowKeyState.keys.length === selections.length
        ? (rowKeyState.keys[index] ?? fallbackKey)
        : fallbackKey;
    return { key: stableKey, selection };
  });
  const projectOptions: { readonly key: string; readonly name: string }[] = [];
  const seenProjects = new Set<string>();
  for (const thread of threads.values()) {
    if (thread.project === null) continue;
    const key = `${thread.environmentId}:${thread.project.id}`;
    if (seenProjects.has(key)) continue;
    seenProjects.add(key);
    projectOptions.push({ key, name: thread.project.name });
  }
  const options = fixture ? projectOptions : projects.projects;
  const effectiveProjectKey = fixture
    ? (race.projectId ?? projectOptions[0]?.key ?? "")
    : (projects.active?.key ?? "");
  const taskText = race.prompt;

  const setupDisplayRows: (
    | {
        readonly kind: "active";
        readonly key: string;
        readonly selection: MissionRaceSelection;
        readonly index: number;
      }
    | {
        readonly kind: "leaving";
        readonly key: string;
        readonly leave: LeavingSelectionRow;
      }
  )[] = selectionRows.map((row, index) => ({
    kind: "active" as const,
    key: row.key,
    selection: row.selection,
    index,
  }));
  const sortedLeaving = [...leavingRows].toSorted((a, b) => a.insertIndex - b.insertIndex);
  let inserted = 0;
  for (const leave of sortedLeaving) {
    const pos = Math.min(setupDisplayRows.length, leave.insertIndex + inserted);
    setupDisplayRows.splice(pos, 0, {
      kind: "leaving",
      key: leave.key,
      leave,
    });
    inserted += 1;
  }

  const addHarnessItems: readonly MissionMenuItem[] = availableHarnesses.map((harness) => {
    const models = harnessModels(harness);
    return {
      key: harness.id,
      label: harness.label,
      description: harness.available ? harnessLimitLabel(harness, now) : "Harness unavailable",
      disabled: !harness.available || models.length === 0,
      logo: <ProviderMark driverKind={harness.driverKind} label={harness.label} size={16} />,
      onSelect: () => {
        setEdited(true);
        const currentKeys = selectionRows.map((row) => row.key);
        const newKey = `row-${rowKeyState.next}`;
        setRowKeyState({ keys: [...currentKeys, newKey], next: rowKeyState.next + 1 });
        setRaceState({
          selections: [
            ...selections,
            {
              harnessId: harness.id,
              model:
                models[selections.filter((s) => s.harnessId === harness.id).length % models.length]
                  ?.slug ?? "",
            },
          ],
        });
      },
    };
  });
  const chooseProject = (key: string) =>
    missionSwap(() => {
      setBranch("");
      setEdited(false);
      setError(null);
      setLeavingRows([]);
      setRowKeyState({ keys: [], next: rowKeyState.next + 1 });
      setRaceState({ projectId: key, selections: [] });
    }, ".mission-race-section");
  const projectItems: readonly MissionMenuItem[] = options.map((project) => ({
    key: project.key,
    label: project.name,
    icon: "folder",
    checked: project.key === effectiveProjectKey,
    onSelect: () => chooseProject(project.key),
  }));
  const liveProjectRef = projects.active
    ? scopeProjectRef(
        projects.active.environmentId,
        ProjectId.make(projects.active.key.slice(projects.active.environmentId.length + 1)),
      )
    : null;
  const chooseLiveProject = (project: ScopedProjectRef) =>
    chooseProject(`${project.environmentId}:${project.projectId}`);
  const judgeItems: readonly MissionMenuItem[] = [
    { key: "head", header: "Uses that harness's quota" },
    ...availableHarnesses.map((harness) => {
      const models = harnessModels(harness);
      return {
        key: harness.id,
        label: harness.label,
        logo: <ProviderMark driverKind={harness.driverKind} label={harness.label} size={16} />,
        disabled: !harness.available || models.length === 0 || busy,
        description: harness.available ? harnessLimitLabel(harness, now) : "Harness unavailable",
        onSelect: async () => {
          const result = await perform(
            actions.judgeRace({
              raceId: activeRaceId ?? "",
              harnessId: harness.id,
              model: models[0]?.slug ?? "",
              runKeys: runs.map((run) => run.key),
            }),
          );
          if (fixture && result?.ok) setRaceState({ judge: result.message });
        },
      };
    }),
  ];
  const combiner =
    availableHarnesses.find(
      (h) =>
        leftRun &&
        h.id === harnessForThread(harnesses, leftRun)?.id &&
        h.available &&
        harnessModels(h).length > 0,
    ) ?? availableHarnesses.find((h) => h.available && harnessModels(h).length > 0);
  const combineItems: readonly MissionMenuItem[] = [
    { key: "head", header: "Start a new attempt from two runs" },
    {
      key: "combine",
      icon: "layers",
      label:
        leftRun && rightRun
          ? `${runLabel(leftRun, leftIndex, mist, harnesses)} and ${runLabel(rightRun, rightIndex, mist, harnesses)}`
          : "Choose two runs",
      disabled: busy || !combiner || !leftRun || !rightRun || leftRun.key === rightRun.key,
      description: !combiner
        ? "No harness available"
        : fixture
          ? "Both originals are kept"
          : mist
            ? "Both originals are kept. Uses a harness quota."
            : `Both originals are kept. Uses ${combiner.label} quota.`,
      onSelect: () => {
        if (combiner && leftRun && rightRun && leftRun.key !== rightRun.key)
          void perform(
            actions.combineRace({
              raceId: activeRaceId ?? "",
              harnessId: combiner.id,
              model: harnessModels(combiner)[0]?.slug ?? "",
              runKeys: [leftRun.key, rightRun.key],
              instructions: `Combine the two runs for ${displayTitle} in this separate worktree.`,
            }),
          );
      },
    },
  ];
  const modelItemsFor = (index: number): readonly MissionMenuItem[] => {
    const selection = selections[index];
    if (selection === undefined) return [];
    const harness = harnesses.find((candidate) => candidate.id === selection.harnessId);
    if (harness === undefined) return [];
    return harnessModels(harness).map((model) => ({
      key: model.slug,
      label: model.name,
      checked: selection.model === model.slug,
      onSelect: () => {
        missionSwap(() => {
          const next = [...selections];
          next[index] = { harnessId: selection.harnessId, model: model.slug };
          setRaceState({ selections: next });
        }, ".mission-race-section");
      },
    }));
  };

  if (isSetup) {
    return (
      <section
        className="mission-scope mission-root mission-race mission-race-setup"
        aria-label="Race setup"
      >
        <header className="mission-hd">
          <GhostButton icon="arrow-left" onClick={() => void navigate({ to: "/mission" })}>
            Back
          </GhostButton>
          <nav aria-label="Breadcrumb">
            <span>Race Arena</span>
            <i>/</i>
            <h2>New race</h2>
          </nav>
        </header>
        <div className="mission-race-setup-body">
          <textarea
            className="mission-race-task"
            aria-label="Task"
            rows={3}
            placeholder="What should they all try?"
            value={taskText}
            onChange={(event) => {
              setRaceState({ prompt: event.target.value });
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") event.currentTarget.blur();
            }}
          />
          <section className="mission-race-section" aria-label="Runs">
            <h3>Runs</h3>
            {setupDisplayRows.map((row) => {
              if (row.kind === "leaving") {
                const { harness, selection } = row.leave;
                return (
                  <div
                    key={row.key}
                    className="mission-race-row-slot"
                    data-leaving="true"
                    inert
                    aria-hidden="true"
                  >
                    <div className="mission-race-row-clip">
                      <div className="mission-race-setup-row">
                        {harness !== undefined ? (
                          <ProviderMark
                            driverKind={harness.driverKind}
                            label={harness.label}
                            size={18}
                          />
                        ) : null}
                        <b>{harness?.label ?? selection.harnessId}</b>
                        <GhostButton trail="chevron-down" tabIndex={-1}>
                          {modelLabel(harness, selection.model)}
                        </GhostButton>
                        <span className="mission-spacer" />
                        <button type="button" className="mission-ctl" tabIndex={-1}>
                          <MissionIcon name="x" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }
              const { selection, index } = row;
              const harness = harnesses.find((candidate) => candidate.id === selection.harnessId);
              return (
                <div key={row.key} className="mission-race-row-slot">
                  <div className="mission-race-row-clip">
                    <div className="mission-race-setup-row">
                      {harness !== undefined ? (
                        <ProviderMark
                          driverKind={harness.driverKind}
                          label={harness.label}
                          size={18}
                        />
                      ) : null}
                      <b>{harness?.label ?? selection.harnessId}</b>
                      <GhostButton
                        trail="chevron-down"
                        aria-expanded={runModelIndex === index}
                        aria-haspopup="menu"
                        onClick={(event) => {
                          setRunModelAnchor(event.currentTarget);
                          setRunModelIndex(runModelIndex === index ? null : index);
                        }}
                      >
                        {modelLabel(harness, selection.model)}
                      </GhostButton>
                      <span className="mission-spacer" />
                      <button
                        type="button"
                        className="mission-ctl"
                        aria-label={`Remove ${harness?.label ?? selection.harnessId}`}
                        onClick={() => {
                          setEdited(true);
                          const currentKeys = selectionRows.map((candidate) => candidate.key);
                          const removedKey = currentKeys[index] ?? row.key;
                          setRowKeyState({
                            keys: currentKeys.filter((_, candidate) => candidate !== index),
                            next: rowKeyState.next,
                          });
                          scheduleLeave(removedKey, index, selection);
                          setRunModelIndex(null);
                          setRaceState({
                            selections: selections.filter((_, candidate) => candidate !== index),
                          });
                        }}
                      >
                        <MissionIcon name="x" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            <button
              type="button"
              className="mission-race-setup-row mission-race-add-row"
              aria-expanded={addRunOpen}
              aria-haspopup="menu"
              onClick={(event) => {
                setAddRunAnchor(event.currentTarget);
                setAddRunOpen(!addRunOpen);
              }}
            >
              <MissionIcon name="plus" />
              <b>Add a run</b>
            </button>
          </section>
          <section className="mission-race-section" aria-label="Setup">
            <h3>Setup</h3>
            <div className="mission-race-setup-row">
              <MissionIcon name="folder" className="mission-race-row-icon" />
              <b>Project</b>
              {fixture ? (
                <GhostButton
                  trail="chevron-down"
                  aria-expanded={projectOpen}
                  aria-haspopup="menu"
                  onClick={(event) => {
                    setProjectAnchor(event.currentTarget);
                    setProjectOpen(!projectOpen);
                  }}
                >
                  {options.find((project) => project.key === effectiveProjectKey)?.name ??
                    "Choose a project"}
                </GhostButton>
              ) : (
                <MissionProjectPicker value={liveProjectRef} onChange={chooseLiveProject} />
              )}
            </div>
            {fixture ? null : (
              <div className="mission-race-setup-row">
                <MissionIcon name="monitor" className="mission-race-row-icon" />
                <b>Runs on</b>
                <MissionMachinePicker value={liveProjectRef} onChange={chooseLiveProject} />
              </div>
            )}
            <div className="mission-race-setup-row">
              <MissionIcon name="git-branch" className="mission-race-row-icon" />
              <b>Start from</b>
              <span className="mission-spacer" />
              {fixture ? (
                <span className="mission-muted">main, one worktree for each run</span>
              ) : projects.error ? (
                <span className="mission-bad">{projects.error}</span>
              ) : !projects.isPending && projects.isSuccess && projects.refs.length === 0 ? (
                <span className="mission-muted">No git branches found</span>
              ) : (
                <>
                  <select
                    aria-label="Start from"
                    className="mission-race-branch-select"
                    value={baseBranch}
                    onChange={(e) => setBranch(e.target.value)}
                  >
                    <option value="">Choose a branch</option>
                    {projects.refs.map((branchOption) => (
                      <option key={branchOption.name}>{branchOption.name}</option>
                    ))}
                  </select>
                  <span className="mission-muted">one worktree for each run</span>
                </>
              )}
            </div>
          </section>
          <div className="mission-race-setup-footer">
            <div className="mission-race-start">
              <MissionButton
                variant="primary"
                icon="play"
                disabled={
                  busy ||
                  selections.length < 2 ||
                  selections.some(
                    (s) => !availableHarnesses.find((h) => h.id === s.harnessId)?.available,
                  )
                }
                onClick={() => {
                  if (taskText.trim().length === 0) {
                    document.querySelector<HTMLTextAreaElement>(".mission-race-task")?.focus();
                    return;
                  }
                  if (!effectiveProjectKey || !baseBranch) {
                    setError(
                      !fixture && !projects.isPending && projects.refs.length === 0
                        ? projects.error ||
                            "No git branches found. Choose a git project to start a race."
                        : "Choose a project folder and a starting branch.",
                    );
                    return;
                  }
                  void perform(
                    actions.launchRace({
                      projectKey: effectiveProjectKey,
                      prompt: taskText.trim(),
                      baseBranch,
                      entries: selections.map((selection) => ({
                        harnessId: selection.harnessId,
                        model: selection.model,
                      })),
                    }),
                  );
                }}
              >
                Start {pluralize(selections.length, "run")}
              </MissionButton>
              <span
                key={selections.length < 2 ? "need" : "quota"}
                className="mission-muted mission-race-hint"
              >
                {selections.length < 2
                  ? "A race needs two runs."
                  : "Each run uses its own harness quota."}
              </span>
            </div>
            <CollapsePresence value={error}>
              {(message, active) => (
                <p className="mission-race-error" role={active ? "alert" : undefined}>
                  {message}
                </p>
              )}
            </CollapsePresence>
            <CollapsePresence
              value={
                availableHarnesses.some((harness) => harness.raceWinsLabel !== null)
                  ? availableHarnesses.slice(0, 4)
                  : null
              }
            >
              {(winners) => (
                <section
                  className="mission-race-section mission-race-past-wins"
                  aria-label="Past wins"
                >
                  <h3>Past wins</h3>
                  {winners.map((harness) => (
                    <div key={harness.id} className="mission-race-setup-row">
                      <ProviderMark
                        driverKind={harness.driverKind}
                        label={harness.label}
                        size={18}
                      />
                      <b>{harness.label}</b>
                      <span className="mission-spacer" />
                      <span className="mission-muted">
                        {harness.raceWinsLabel ?? "No races yet"}
                      </span>
                    </div>
                  ))}
                </section>
              )}
            </CollapsePresence>
          </div>
        </div>
        <MissionMenu
          open={projectOpen}
          anchor={projectAnchor}
          items={projectItems}
          onClose={() => setProjectOpen(false)}
          width={180}
        />
        <MissionMenu
          open={addRunOpen}
          anchor={addRunAnchor}
          items={[
            ...addHarnessItems,
            { key: "divider", separator: true },
            {
              key: "manage",
              label: "Manage harnesses",
              icon: "plus",
              onSelect: () => void navigate({ to: "/settings/providers" }),
            },
          ]}
          onClose={() => setAddRunOpen(false)}
          width={250}
        />
        <MissionMenu
          open={runModelIndex !== null && runModelAnchor !== null}
          anchor={runModelAnchor}
          items={runModelIndex === null ? [] : modelItemsFor(runModelIndex)}
          onClose={() => {
            setRunModelIndex(null);
            setRunModelAnchor(null);
          }}
          width={220}
        />
      </section>
    );
  }

  return (
    <section
      className="mission-scope mission-root mission-race mission-arena"
      aria-label="Race Arena"
    >
      <header className="mission-hd">
        <GhostButton icon="arrow-left" onClick={() => void navigate({ to: "/mission" })}>
          Back
        </GhostButton>
        <nav aria-label="Breadcrumb">
          <span>Race Arena</span>
          <i>/</i>
          <h2>{displayTitle}</h2>
        </nav>
      </header>
      <div className="mission-arena-toolbar">
        <Segmented
          options={[
            ...(hasPreview ? [{ value: "preview", label: "Preview" }] : []),
            { value: "files", label: "Files" },
            { value: "checks", label: "Checks" },
          ]}
          value={view}
          ariaLabel="View"
          onChange={(value) => {
            missionSwap(() => {
              setRaceState({ view: value as "preview" | "files" | "checks" });
            }, ".mission-arena-stage");
          }}
        />
        <GhostButton
          icon="eye"
          aria-pressed={mist}
          onClick={() =>
            missionSwap(() => {
              if (activeRaceId !== null) setRaceMist(activeRaceId, !mist);
              else setRaceState({ blind: !mist });
            }, ".mission-arena-stage")
          }
        >
          {mist ? "Lift the Mist" : "Bring back the Mist"}
        </GhostButton>
        {unsettledWinner ? (
          <GhostButton
            icon="check"
            disabled={busy}
            onClick={() => void perform(actions.pickRace(unsettledWinner.key))}
          >
            Settle the others
          </GhostButton>
        ) : null}
        {comparable ? (
          <>
            <GhostButton
              icon="scan"
              aria-expanded={judgeOpen}
              aria-haspopup="menu"
              onClick={(event) => {
                setJudgeAnchor(event.currentTarget);
                setJudgeOpen(!judgeOpen);
              }}
            >
              Ask a judge
            </GhostButton>
            <GhostButton
              icon="layers"
              aria-expanded={combineOpen}
              aria-haspopup="menu"
              onClick={(event) => {
                setCombineAnchor(event.currentTarget);
                setCombineOpen(!combineOpen);
              }}
            >
              Combine
            </GhostButton>
          </>
        ) : null}
        <GhostButton
          icon="plus"
          onClick={() =>
            missionSwap(
              () =>
                openRace({
                  raceId: activeRaceId,
                  mode: "setup",
                  prompt: race.prompt,
                }),
              ".mission-race",
            )
          }
        >
          New race
        </GhostButton>
      </div>
      <div className="mission-arena-body">
        <div className="mission-arena-stage">
          {view === "preview" ? (
            someRunning ? (
              <p className="mission-muted">
                {pluralize(runs.filter((run) => run.state === "running").length, "run")} still
                working. The comparison opens when every run is ready.
              </p>
            ) : leftRun !== undefined && rightRun !== undefined ? (
              <RaceWipeComparison
                leftRunKey={leftRun.key}
                rightRunKey={rightRun.key}
                leftLabel={runLabel(leftRun, leftIndex, mist, harnesses)}
                rightLabel={runLabel(rightRun, rightIndex, mist, harnesses)}
              />
            ) : (
              <p className="mission-muted">No runs to compare yet.</p>
            )
          ) : view === "files" ? (
            <div className="mission-arena-two">
              {[leftRun, rightRun].map((run, side) => {
                if (run === undefined) return null;
                const runIndex = side === 0 ? leftIndex : rightIndex;
                const label = runLabel(run, runIndex, mist, harnesses);
                const scrollKey = `files:${run.key}:${side}`;
                return (
                  <RaceScrollColumn
                    key={run.key}
                    scrollKey={scrollKey}
                    savedScroll={columnScroll}
                    syncingRef={syncingScrollRef}
                    className="mission-arena-file-col"
                  >
                    <RaceRunFiles
                      runKey={run.key}
                      label={label}
                      onOpen={() => void actions.open(run.key)}
                    />
                    {fixture ? (
                      <div className="mission-race-file-list">
                        {run.files.length === 0 ? (
                          <p className="mission-muted">No changed files reported.</p>
                        ) : (
                          run.files.map((file) => (
                            <span key={file.path}>
                              <MissionIcon name="file-text" className="mission-icon-small" />
                              {file.path}
                              <b className="mission-add">+{file.additions}</b>
                              <b className="mission-del">-{file.deletions}</b>
                            </span>
                          ))
                        )}
                      </div>
                    ) : null}
                  </RaceScrollColumn>
                );
              })}
            </div>
          ) : (
            <div className="mission-arena-two">
              {[leftRun, rightRun].map((run, side) => {
                if (run === undefined) return null;
                const runIndex = side === 0 ? leftIndex : rightIndex;
                const label = runLabel(run, runIndex, mist, harnesses);
                const scrollKey = `checks:${run.key}:${side}`;
                return (
                  <RaceScrollColumn
                    key={run.key}
                    scrollKey={scrollKey}
                    savedScroll={columnScroll}
                    syncingRef={syncingScrollRef}
                    className="mission-arena-checks"
                  >
                    <RaceChecks
                      runKey={run.key}
                      runLabelText={label}
                      onOpen={() => void actions.open(run.key)}
                    />
                  </RaceScrollColumn>
                );
              })}
            </div>
          )}
        </div>
        <div className="mission-arena-banners">
          <CollapsePresence value={error}>
            {(message, active) => (
              <p className="mission-arena-error" role={active ? "alert" : undefined}>
                {message}
              </p>
            )}
          </CollapsePresence>
          <CollapsePresence value={race.judge}>
            {(verdict) => <p className="mission-arena-judge">{verdict}</p>}
          </CollapsePresence>
        </div>
        <div className="mission-race-table" role="table" aria-label="Runs">
          <div className="mission-race-row mission-race-head" role="row">
            <span>Run</span>
            <span>Checks</span>
            <span>Changed</span>
            <span>Time</span>
            <span>Tokens</span>
            <span>Left</span>
            <span>Right</span>
            <span />
          </div>
          {runs.map((run, index) => {
            const harness = harnessForThread(harnesses, run);
            const additions = run.changes.additions;
            const deletions = run.changes.deletions;
            const open = anyRaceState && !someRunning;
            return (
              <div
                key={run.key}
                role="row"
                className={`mission-race-row ${run.won ? "mission-race-won" : ""}`}
              >
                <span>
                  {mist ? (
                    <span className="mission-race-letter">{raceRunLetter(index)}</span>
                  ) : harness !== undefined ? (
                    <ProviderMark driverKind={harness.driverKind} label={harness.label} size={18} />
                  ) : null}
                  <b>{runLabel(run, index, mist, harnesses)}</b>
                  {!mist ? <i>{run.model ?? ""}</i> : null}
                </span>
                <RaceChecks runKey={run.key} summary />
                {run.state === "running" && !run.won ? (
                  <span className="mission-info">Working</span>
                ) : additions === null || deletions === null ? (
                  <span className="mission-muted">Not reported</span>
                ) : (
                  <span>
                    <b className="mission-add">+{additions}</b>{" "}
                    <b className="mission-del">-{deletions}</b>
                  </span>
                )}
                <span className={mist ? "mission-muted" : undefined}>
                  {mist
                    ? "Hidden"
                    : (run.workedFor ??
                      (fixture || run.state === "running"
                        ? agoLabel(run.since, now)
                        : "Not reported"))}
                </span>
                <span className={mist || run.tokens === null ? "mission-muted" : undefined}>
                  {mist ? "Hidden" : (run.tokens ?? "Not reported")}
                </span>
                <span>
                  <button
                    type="button"
                    role="radio"
                    className="mission-race-radio"
                    aria-checked={leftRun?.key === run.key}
                    aria-label={`Show ${runLabel(run, index, mist, harnesses)} on the left`}
                    onClick={() =>
                      missionSwap(
                        () =>
                          setRaceState({
                            leftRunKey: run.key,
                            ...(run.key === rightRun?.key && runs.length > 1
                              ? { rightRunKey: leftRun?.key ?? null }
                              : {}),
                          }),
                        ".mission-arena-stage",
                      )
                    }
                  />
                </span>
                <span>
                  <button
                    type="button"
                    role="radio"
                    className="mission-race-radio"
                    aria-checked={rightRun?.key === run.key}
                    aria-label={`Show ${runLabel(run, index, mist, harnesses)} on the right`}
                    onClick={() =>
                      missionSwap(
                        () =>
                          setRaceState({
                            rightRunKey: run.key,
                            ...(run.key === leftRun?.key && runs.length > 1
                              ? { leftRunKey: rightRun?.key ?? null }
                              : {}),
                          }),
                        ".mission-arena-stage",
                      )
                    }
                  />
                </span>
                <span>
                  {run.won ? (
                    <b className="mission-good mission-race-winner">Winner</b>
                  ) : (
                    <MissionButton
                      variant="secondary"
                      disabled={busy || !open || run.state === "running"}
                      onClick={() => {
                        void perform(actions.pickRace(run.key)).then((result) => {
                          if (!result?.ok) return;
                          if (activeRaceId !== null) setRaceMist(activeRaceId, false);
                          else setRaceState({ blind: false });
                        });
                      }}
                    >
                      Pick
                    </MissionButton>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <MissionMenu
        open={judgeOpen}
        anchor={judgeAnchor}
        items={judgeItems}
        onClose={() => setJudgeOpen(false)}
        width={250}
      />
      <MissionMenu
        open={combineOpen}
        anchor={combineAnchor}
        items={combineItems}
        onClose={() => setCombineOpen(false)}
        width={270}
      />
    </section>
  );
}
