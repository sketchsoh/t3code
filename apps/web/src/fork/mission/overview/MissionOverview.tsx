/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { create } from "zustand";
import { motionMs } from "../motion";
import { useNavigate } from "@tanstack/react-router";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { observeResize } from "../../../lib/observeResize";
import { createPortal } from "react-dom";

import {
  cleanSummaryText,
  enabledMissionHarnesses,
  groupMissionHarnesses,
  agoLabel,
  missionStateTone,
  missionStateIcon,
  missionStateLabel,
  isMissionThreadOk,
  resetAtLabel,
  groupMissionFamilies,
  missionSnoozeActive,
  type MissionFamily,
  type MissionThread,
} from "../model";
import {
  artifactFileKey,
  canRefuse,
  isOneTimeApproval,
  permitKindLabel,
  useMissionActions,
  useMissionMode,
  useMissionModelName,
  useMissionArtifactPreview,
  useMissionArtifacts,
  useMissionFamilies,
  useMissionHarnesses,
  useMissionLatestReply,
  useMissionNow,
  useMissionPending,
  useMissionSource,
  useMissionThreads,
  type MissionHarness,
} from "../source";
import { useOlderSettled } from "../settled";
import { useMissionStore } from "../stores";
import {
  GhostButton,
  Kbd,
  MissionArtifactPreview,
  MissionButton,
  MissionIcon,
  MissionMenu,
  MissionProjectMark,
  ProviderMark,
  Segmented,
  Switch,
  type MissionMenuItem,
} from "../ui";
import { useMissionTestResult } from "../testResults";
import { createFlipController, type FlipController, type FlipMode } from "../flip";
import { GODS, type GodId } from "../../cabins/cabins";
import { GodFace } from "../../cabins/GodFace";
import { useNewCabinThread, useOpenGod } from "../../cabins/navigation";
import { isMistActive, maskMistText, orderRaceRuns, raceRunLetter, raceRunName } from "../mist";
import { machineLabelWithPlace, placeOfMachine } from "../places";
import { CabinRulesButton } from "./CabinRulesButton";
import { missionSwap } from "../zoom";
import { useKeptHarnesses, usePresence, usePresenceValue, useSwapExit } from "./presence";
import "./overview.css";

const visibleCardKeys = new Set<string>();
const detailedCardKeys = new Set<string>();

interface CardVisibilityObserver {
  readonly observe: (node: Element, onChange: (isIntersecting: boolean) => void) => () => void;
  readonly disconnect: () => void;
}

function createCardVisibilityObserver(): CardVisibilityObserver {
  const listeners = new Map<Element, (isIntersecting: boolean) => void>();
  let observer: IntersectionObserver | null = null;
  const ensureObserver = () => {
    if (observer === null) {
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const listener = listeners.get(entry.target);
          if (listener) listener(Boolean(entry.isIntersecting));
        }
      });
    }
    return observer;
  };
  return {
    observe(node, onChange) {
      listeners.set(node, onChange);
      ensureObserver().observe(node);
      return () => {
        listeners.delete(node);
        observer?.unobserve(node);
      };
    },
    disconnect() {
      listeners.clear();
      observer?.disconnect();
      observer = null;
    },
  };
}

const CardVisibilityContext = createContext<CardVisibilityObserver | null>(null);

function CardAge({ lead, since }: { readonly lead: MissionThread; readonly since: number }) {
  const now = useMissionNow();
  return (
    <span className="mission-card-age">
      {lead.snoozedUntil !== null && missionSnoozeActive(lead, now)
        ? `until ${new Date(lead.snoozedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
        : agoLabel(since, now)}
    </span>
  );
}
const CARD_REPLY_EXIT_MS = 130;
const CARD_ACTION_EXIT_MS = 120;
const CARD_BODY_EXIT_MS = 130;
const DOCK_EXIT_MS = 140;
const HARNESS_EXIT_MS = 130;
const EMPTY_EXIT_MS = 130;
const FLIP_INTENT_MS = 2500;

function markFlipIntent(ref: { current: number }) {
  ref.current = performance.now() + FLIP_INTENT_MS;
}

function hasFlipIntent(ref: { current: number }) {
  return performance.now() < ref.current;
}

const DRIVER_LABELS: Readonly<Record<string, string>> = {
  codex: "Codex",
  claudeAgent: "Claude",
  antigravity: "Antigravity",
  opencode: "OpenCode",
  pi: "Pi",
  cursor: "Cursor",
  grok: "Grok",
  kiro: "Kiro",
  muse: "Muse Code",
  fx: "fx",
  acpRegistry: "ACP agent",
};

const STATUS_OPTIONS: readonly {
  readonly value: "all" | "you" | "res" | "run" | "wait" | "snooze" | "set";
  readonly label: string;
}[] = [
  { value: "all", label: "All" },
  { value: "you", label: "Needs you" },
  { value: "res", label: "Finished" },
  { value: "run", label: "Working" },
  { value: "wait", label: "Waiting" },
  { value: "snooze", label: "Snoozed" },
  { value: "set", label: "Settled" },
];

function nextSnoozeIso(): string {
  const now = new Date();
  const target = new Date(now);
  target.setHours(3, 0, 0, 0);
  if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  return target.toISOString();
}

function harnessLimitLine(harness: MissionHarness, now: number): string {
  if (!harness.enabled) return "Off";
  const limits = harness.limits;
  if (limits === null || limits.remainingPercent === null) return "No limit reported";
  return `${Math.round(limits.remainingPercent)}% left, resets ${resetAtLabel(limits.resetsAt, now)}`;
}

function machineLabelFor(thread: MissionThread | undefined): string {
  return thread?.environmentLabel ?? "Not reported";
}

function BlindMark({ index, label }: { readonly index: number; readonly label?: string }) {
  return (
    <span className="mission-blind-mark" aria-label={label ?? raceRunName(index)}>
      {raceRunLetter(index)}
    </span>
  );
}

function CardArtifact({
  threadKey,
  width,
  height,
  detailed,
}: {
  readonly threadKey: string;
  readonly width: number;
  readonly height: number;
  readonly detailed: boolean;
}) {
  const live = useMissionMode() === "live";
  const box = useRef<HTMLSpanElement>(null);
  const [measured, setMeasured] = useState(width);
  const artifacts = useMissionArtifacts(threadKey, detailed);
  const artifact = artifacts[0];
  const hasArtifact = artifact !== undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scale each preview to the actual grid column width
  useLayoutEffect(() => {
    if (!hasArtifact) return;
    const node = box.current;
    if (!node) return;
    return observeResize(node, () => setMeasured(Math.floor(node.getBoundingClientRect().width)));
  }, [hasArtifact]);
  const versionIndex = artifact === undefined ? 0 : artifact.versions.length - 1;
  const state = useMissionArtifactPreview(
    artifact ?? {
      id: "none",
      threadKey,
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
  const previewUrl =
    state.status === "ready" && state.preview.type === "image" ? state.preview.url : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fade image thumbnails in after decode without layout shift
  useLayoutEffect(() => {
    const node = box.current;
    if (!node || previewUrl === null) return;
    const img = node.querySelector("img");
    if (!img || img.complete) {
      node.removeAttribute("data-img-loading");
      return;
    }
    node.setAttribute("data-img-loading", "true");
    const done = () => node.removeAttribute("data-img-loading");
    img.addEventListener("load", done, { once: true });
    img.addEventListener("error", done, { once: true });
    return () => {
      img.removeEventListener("load", done);
      img.removeEventListener("error", done);
    };
  }, [previewUrl]);
  if (artifact === undefined || state.status === "unavailable") return null;
  const readable =
    live &&
    state.status === "ready" &&
    (state.preview.type === "diff" || state.preview.type === "text");
  return (
    <span
      ref={box}
      className={readable ? "mission-card-preview mission-code-thumb" : "mission-card-preview"}
    >
      <MissionArtifactPreview
        state={state}
        width={measured}
        height={height}
        designWidth={readable ? measured : artifact.width || undefined}
        designHeight={readable ? height : artifact.height || undefined}
      />
    </span>
  );
}

function CardFileList({ thread }: { readonly thread: MissionThread }) {
  if (thread.files.length === 0) return null;
  return (
    <div className="mission-card-files">
      {thread.files.slice(0, 3).map((file) => (
        <span key={file.path}>
          <b className="mission-mono">{file.path}</b>
          <em className="mission-add">+{file.additions}</em>
          <em className="mission-del">-{file.deletions}</em>
        </span>
      ))}
    </div>
  );
}

function CardChildList({
  threads,
  family,
}: {
  readonly threads: ReadonlyMap<string, MissionThread>;
  readonly family: MissionFamily;
}) {
  const kids = family.members
    .filter((key) => key !== family.lead)
    .map((key) => threads.get(key))
    .filter((thread): thread is MissionThread => thread !== undefined);
  const active = kids.filter((thread) => !isMissionThreadOk(thread.state));
  const shown = active.slice(0, 3);
  return (
    <div className="mission-card-children">
      {shown.map((thread) => (
        <span key={thread.key}>
          <ProviderMark
            driverKind={thread.driverKind}
            label={thread.model ?? thread.title}
            size={14}
          />
          <b>{thread.title}</b>
          <MissionIcon
            name={missionStateIcon(thread.state)}
            className={`mission-tone-${missionStateTone(thread.state)}`}
          />
        </span>
      ))}
    </div>
  );
}

function RaceLine({
  runs,
  detailed,
}: {
  readonly runs: readonly MissionThread[];
  readonly detailed: boolean;
}) {
  const a = useMissionTestResult(runs[0]?.key ?? null, detailed);
  const b = useMissionTestResult(runs[1]?.key ?? null, detailed);
  const c = useMissionTestResult(runs[2]?.key ?? null, detailed);
  const d = useMissionTestResult(runs[3]?.key ?? null, detailed);
  const results = [a, b, c, d].slice(0, runs.length);
  const passing = results.filter((result) => result.state === "passed").length;
  const ready = runs.filter((run) => run.state === "race").length;
  if (runs.some((run) => run.state === "running"))
    return (
      <p>
        {ready} of {runs.length} runs ready
      </p>
    );
  return (
    <p>
      {runs.length} runs
      {runs.length > 4 ||
      results.some((result) => result.state === "unknown" || result.state === "none")
        ? ""
        : passing === runs.length
          ? ", all pass"
          : `, ${passing} pass every check`}
    </p>
  );
}

const ThreadPane = lazy(() => import("../../../components/workflows/WorkflowThreadPane"));

function ComparisonColumn({ thread }: { readonly thread: MissionThread }) {
  const mode = useMissionMode();
  const actions = useMissionActions();
  const threads = useMissionThreads();
  const harnesses = useMissionHarnesses();
  const blindByRace = useMissionStore((state) => state.race.blindByRace);
  const raceRuns =
    thread.raceId !== null
      ? orderRaceRuns(
          [...threads.values()].filter((candidate) => candidate.raceId === thread.raceId),
          thread.raceId,
        )
      : [];
  const mist = thread.raceId !== null && isMistActive(thread.raceId, raceRuns, blindByRace);
  const runIndex = mist ? raceRuns.findIndex((candidate) => candidate.key === thread.key) : -1;
  const label = mist
    ? runIndex >= 0
      ? raceRunName(runIndex)
      : maskMistText(thread.title, raceRuns, harnesses, "Run")
    : thread.title;
  const ref = parseScopedThreadKey(thread.key);
  return (
    <section aria-label={label}>
      <header>
        {mist ? (
          <BlindMark index={Math.max(0, runIndex)} label={label} />
        ) : (
          <ProviderMark driverKind={thread.driverKind} label={thread.model ?? ""} size={15} />
        )}
        <button type="button" onClick={() => void actions.open(thread.key)}>
          {label}
        </button>
      </header>
      {mist ? (
        <div className="mission-compare-blind">
          <p className={`mission-tone-${missionStateTone(thread.state)}`}>
            {missionStateLabel(thread.state)}
          </p>
          <p>Model controls are hidden until a winner is picked.</p>
        </div>
      ) : mode === "live" && ref ? (
        <Suspense fallback={null}>
          <ThreadPane viaEnvironmentId={ref.environmentId} threadRef={ref} />
        </Suspense>
      ) : (
        <p>{cleanSummaryText(thread.line) ?? ""}</p>
      )}
    </section>
  );
}

function VisibleCard(
  props: Omit<Parameters<typeof OverviewCard>[0], "detailed"> & { readonly groupId: string },
) {
  const ref = useRef<HTMLDivElement>(null);
  const visibility = useContext(CardVisibilityContext);
  const zoom = useMissionStore(
    (state) => (state.overview.cursorKey ?? state.activeThreadKey) === props.family.lead,
  );
  const [visible, setVisible] = useState(() => visibleCardKeys.has(props.family.lead));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mount detail subscriptions only inside the scroll viewport
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !visibility) return;
    const lead = props.family.lead;
    let hideTimer: number | null = null;
    const unobserve = visibility.observe(node, (next) => {
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
      if (next) {
        visibleCardKeys.add(lead);
        setVisible(true);
      } else if (node.hasAttribute("data-flip-moving")) {
        hideTimer = window.setTimeout(() => {
          hideTimer = null;
          visibleCardKeys.delete(lead);
          detailedCardKeys.delete(lead);
          setVisible(false);
        }, motionMs(220));
      } else {
        visibleCardKeys.delete(lead);
        detailedCardKeys.delete(lead);
        setVisible(false);
      }
    });
    return () => {
      if (hideTimer !== null) window.clearTimeout(hideTimer);
      unobserve();
    };
  }, [props.family.lead, visibility]);
  const [detailed, setDetailed] = useState(() => detailedCardKeys.has(props.family.lead));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a card scrolled past must not request its whole thread
  useEffect(() => {
    if (!visible) {
      detailedCardKeys.delete(props.family.lead);
      return;
    }
    if (detailedCardKeys.has(props.family.lead)) return;
    const lead = props.family.lead;
    const timer = setTimeout(() => {
      detailedCardKeys.add(lead);
      setDetailed(true);
    }, 150);
    return () => {
      clearTimeout(timer);
    };
  }, [visible, props.family.lead]);
  return (
    <div
      className="mission-slot"
      ref={ref}
      data-key={props.family.lead}
      data-flip-key={`card:${props.family.lead}`}
      data-flip-kind="card"
      data-flip-group={props.groupId}
      data-zoom={zoom || undefined}
      tabIndex={-1}
    >
      {visible ? <OverviewCard {...props} detailed={detailed} /> : null}
    </div>
  );
}

function statusLine(lead: MissionThread, front: MissionThread): string {
  if (front.key !== lead.key) {
    const line = front.line ?? "";
    if (front.state === "permit")
      return `${front.title} ${(line[0]?.toLowerCase() ?? "") + line.slice(1)}`;
    return `${front.title}: ${line}`;
  }
  return front.line ?? lead.line ?? "";
}

interface Reply {
  readonly text: string;
  /** Fixed when the reply opens. The card can move to another agent while you type. */
  readonly target: { readonly key: string; readonly title: string } | null;
  readonly unsent: readonly string[] | null;
}
const EMPTY_REPLY: Reply = { text: "", target: null, unsent: null };
/** Cards unmount when they scroll away, so drafts live outside them. */
const useReplies = create<Readonly<Record<string, Reply>>>(() => ({}));

function OverviewCard({
  family,
  threads,
  harnesses,
  detailed,
  onMutate,
}: {
  readonly family: MissionFamily;
  readonly threads: ReadonlyMap<string, MissionThread>;
  readonly harnesses: readonly MissionHarness[];
  readonly detailed: boolean;
  readonly onMutate: () => void;
}) {
  const mode = useMissionMode();
  const source = useMissionSource();
  const actions = useMissionActions();
  const navigate = useNavigate();
  const selected = useMissionStore((state) => state.overview.selectedKeys.includes(family.lead));
  const toggleSelectedKey = useMissionStore((state) => state.toggleSelectedKey);
  const focused = useMissionStore(
    (state) => (state.overview.cursorKey ?? state.activeThreadKey) === family.lead,
  );
  const blindByRace = useMissionStore((state) => state.race.blindByRace);
  const setCursorKey = useMissionStore((state) => state.setCursorKey);
  const now = useMissionNow();
  const lead = threads.get(family.lead);
  const front = threads.get(family.front) ?? lead;
  const artifacts = useMissionArtifacts(front?.key ?? null, detailed);
  const pending = useMissionPending(front?.key ?? null, detailed);
  const reply = useMissionLatestReply(
    detailed && front !== undefined && front.line === null && front.state !== "running"
      ? front.key
      : null,
  );
  const cardRef = useRef<HTMLElement>(null);
  const [memberAnchor, setMemberAnchor] = useState<HTMLElement | null>(null);
  const [retryAnchor, setRetryAnchor] = useState<HTMLElement | null>(null);
  const [retryOpen, setRetryOpen] = useState(false);
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const {
    text: replyText,
    target: replyTarget,
    unsent,
  } = useReplies((replies) => replies[family.lead]) ?? EMPTY_REPLY;
  const replyOpen = replyTarget !== null;
  const updateReply = (patch: Partial<Reply>) =>
    useReplies.setState((replies) => ({
      [family.lead]: { ...(replies[family.lead] ?? EMPTY_REPLY), ...patch },
    }));
  const closeReply = () => updateReply(EMPTY_REPLY);
  const openReply = () => {
    if (front !== undefined && !replyOpen)
      updateReply({ target: { key: front.key, title: front.title } });
  };
  const [sending, setSending] = useState(false);
  const modelName = useMissionModelName(lead ?? null);
  const replyInputRef = useRef<HTMLInputElement>(null);
  const replyPresence = usePresence(replyOpen, CARD_REPLY_EXIT_MS);
  const restoredReply = useRef(replyOpen);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focus the reply box when it opens, but not when a card with a draft scrolls back in
  useLayoutEffect(() => {
    if (restoredReply.current) {
      restoredReply.current = false;
      return;
    }
    if (replyOpen) replyInputRef.current?.focus({ preventScroll: true });
  }, [replyOpen]);
  const state = front?.state ?? null;
  const rawRuns = family.members.flatMap((key) => threads.get(key) ?? []);
  const isRace =
    lead !== undefined && family.kind === "race" && family.raceId !== null && !lead.won;
  const runs = isRace ? orderRaceRuns(rawRuns, family.raceId) : rawRuns;
  const mistActive = isRace && isMistActive(family.raceId, runs, blindByRace);
  const kids = lead === undefined ? [] : runs.filter((run) => run.key !== lead.key);
  const displayTitle =
    lead === undefined
      ? ""
      : mistActive
        ? maskMistText(family.title || lead.title, runs, harnesses)
        : family.title || lead.title;
  const runArt0 = useMissionArtifacts(isRace ? (runs[0]?.key ?? null) : null, detailed && isRace);
  const runArt1 = useMissionArtifacts(isRace ? (runs[1]?.key ?? null) : null, detailed && isRace);
  const runArt2 = useMissionArtifacts(isRace ? (runs[2]?.key ?? null) : null, detailed && isRace);
  const runArt3 = useMissionArtifacts(isRace ? (runs[3]?.key ?? null) : null, detailed && isRace);
  const hasRacePreview =
    isRace &&
    (runArt0.length > 0 || runArt1.length > 0 || runArt2.length > 0 || runArt3.length > 0);
  const showPreview =
    lead !== undefined &&
    !isRace &&
    state !== "ask" &&
    state !== "permit" &&
    state !== "plan" &&
    artifacts.length > 0;
  const hasActionRow =
    isRace && front !== undefined
      ? !family.members.some((key) => threads.get(key)?.state === "running")
      : state === "done" ||
        state === "pr" ||
        state === "settled" ||
        state === "failed" ||
        state === "stopped" ||
        state === "limit";
  const showFooter =
    !isRace && !hasActionRow && state !== "ask" && state !== "permit" && state !== "plan";
  const actionPresence = usePresence(hasActionRow && !replyOpen, CARD_ACTION_EXIT_MS);
  const footerPresence = usePresence(showFooter && !replyOpen, CARD_ACTION_EXIT_MS);

  const bodyKey =
    lead === undefined || front === undefined
      ? "none"
      : isRace
        ? "race"
        : state === "ask" && pending?.kind === "ask"
          ? `ask:${pending.requestId}`
          : state === "permit" && pending?.kind === "permit"
            ? `permit:${pending.requestId}`
            : state === "plan"
              ? `plan:${pending?.kind === "plan" ? (pending.requestId ?? "") : ""}`
              : showPreview
                ? `preview:${front.key}`
                : family.members.length > 1
                  ? "children"
                  : front.files.length > 0
                    ? "files"
                    : "empty";

  const ask = pending?.kind === "ask" ? pending : null;
  const question =
    ask === null
      ? null
      : (ask.questions[0] ?? {
          id: "answer",
          header: ask.header,
          question: ask.question,
          options: ask.options,
          multiSelect: false,
          allowCustomAnswer: false,
        });
  const open = () => {
    if (isRace && family.raceId !== null) void actions.openRace(family.raceId);
    else void actions.open(family.lead);
  };
  const reviewThread = () => {
    if (front === undefined) return;
    const last = artifacts.at(-1);
    useMissionStore.getState().openReview(
      [
        {
          threadKey: front.key,
          artifactIndex: Math.max(0, artifacts.length - 1),
          ...(last ? { fileKey: artifactFileKey(last) } : {}),
        },
      ],
      0,
    );
    void navigate({ to: "/mission/review" });
  };

  // A thread that failed or was stopped may try again where it was. Otherwise the point is to move it.
  const retryHarnesses =
    front === undefined || ["running", "settled", "offline", "ask", "permit"].includes(front.state)
      ? []
      : harnesses.filter(
          (harness) =>
            harness.enabled &&
            !harness.removed &&
            harness.environmentId === front.environmentId &&
            (state === "failed" ||
              state === "stopped" ||
              harness.providerInstanceId !== front.providerInstanceId),
        );
  const canRetry = !isRace && retryHarnesses.length > 0;
  const reviewAction =
    artifacts.length > 0 || (front?.artifactCount ?? 0) > 0 ? (
      <MissionButton
        variant="secondary"
        className="mission-card-review"
        onClick={(event) => {
          event.stopPropagation();
          reviewThread();
        }}
      >
        Review
      </MissionButton>
    ) : null;

  let body: ReactNode = null;
  let actionRow: ReactNode = null;
  if (lead !== undefined && front !== undefined && state !== null) {
    if (isRace) {
      const count = Math.min(4, runs.length);
      body = hasRacePreview ? (
        <div className="mission-race-strip">
          {runs.slice(0, 4).map((run, index) => (
            <button
              type="button"
              key={run.key}
              aria-label={
                mistActive ? `Compare ${raceRunName(index)}` : `Compare ${run.model ?? run.title}`
              }
              className="mission-race-strip-run"
              onClick={(event) => {
                event.stopPropagation();
                open();
              }}
            >
              <span
                style={{
                  display: "block",
                  width: `calc(${count * 100}% + ${(count - 1) * 3}px)`,
                  marginLeft: `calc(${-index * 100}% - ${index * 1.5}px)`,
                }}
              >
                <CardArtifact threadKey={run.key} width={234} height={9999} detailed={detailed} />
              </span>
              <span className="mission-run-mark">
                {mistActive ? (
                  <BlindMark index={index} />
                ) : (
                  <ProviderMark driverKind={run.driverKind} label={run.title} size={14} />
                )}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="mission-race-rows">
          {runs.slice(0, 4).map((run, index) => (
            <button
              type="button"
              key={run.key}
              aria-label={
                mistActive ? `Compare ${raceRunName(index)}` : `Compare ${run.model ?? run.title}`
              }
              className="mission-race-row-item"
              onClick={(event) => {
                event.stopPropagation();
                open();
              }}
            >
              {mistActive ? (
                <BlindMark index={index} />
              ) : (
                <ProviderMark driverKind={run.driverKind} label={run.title} size={14} />
              )}
              <b>{mistActive ? raceRunName(index) : (run.model ?? run.title)}</b>
              <span className={`mission-tone-${missionStateTone(run.state)}`}>
                {missionStateLabel(run.state)}
              </span>
              {!mistActive ? <em>{run.workedFor ?? agoLabel(run.since, now)}</em> : null}
            </button>
          ))}
        </div>
      );
      if (!runs.some((run) => run.state === "running"))
        actionRow = (
          <div
            className="mission-card-actions"
            data-leaving={actionPresence.leaving || undefined}
            inert={actionPresence.leaving}
          >
            <MissionButton
              variant="secondary"
              onClick={(event) => {
                event.stopPropagation();
                open();
              }}
            >
              Compare {runs.length} runs
            </MissionButton>
          </div>
        );
    } else if (
      state === "ask" &&
      ask !== null &&
      question !== null &&
      ask.questions.length <= 1 &&
      !question.multiSelect &&
      question.options.length > 0 &&
      ask.responseCapability !== "not_resumable"
    ) {
      body = (
        <div className="mission-card-options">
          {question.options.slice(0, 3).map((option, index) => (
            <button
              className="mission-answer"
              key={option.label}
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onMutate();
                void actions.answer({
                  key: front.key,
                  requestId: ask.requestId,
                  answers: {
                    [question.id]: option.value ?? option.label,
                  },
                });
              }}
            >
              <Kbd>{index + 1}</Kbd>
              <span>{option.label}</span>
            </button>
          ))}
          {question.options.length > 3 ? (
            <button
              className="mission-answer"
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                void actions.open(front.key);
              }}
            >
              <span>{question.options.length - 3} more in the thread</span>
            </button>
          ) : null}
        </div>
      );
    } else if (state === "ask" && ask !== null) {
      body = (
        <div className="mission-card-actions">
          <MissionButton
            variant="secondary"
            onClick={(event) => {
              event.stopPropagation();
              void actions.open(front.key);
            }}
          >
            Open thread
          </MissionButton>
        </div>
      );
    } else if (
      state === "permit" &&
      pending?.kind === "permit" &&
      mode !== "fixture" &&
      !isOneTimeApproval(pending)
    ) {
      body = (
        <>
          <p>This request needs its full details. Read it in the thread before you answer.</p>
          <div className="mission-card-actions">
            <MissionButton
              variant="secondary"
              onClick={(event) => {
                event.stopPropagation();
                void actions.open(front.key);
              }}
            >
              Open thread
            </MissionButton>
          </div>
        </>
      );
    } else if (state === "permit" && pending?.kind === "permit") {
      body = (
        <>
          <code className="mission-card-command">
            {(mode === "live"
              ? [
                  permitKindLabel(pending),
                  pending.appName ? `For ${pending.appName}` : null,
                  pending.command ?? pending.detail,
                  pending.reason === pending.command ? null : pending.reason,
                  pending.scope,
                  pending.options.find((option) => option.decision === "accept")?.warning,
                ]
              : [pending.command ?? pending.detail]
            )
              .filter(Boolean)
              .join("\n")}
          </code>
          <div className="mission-card-actions">
            <MissionButton
              variant="secondary"
              onClick={(event) => {
                event.stopPropagation();
                onMutate();
                void actions.allow({ key: front.key, requestId: pending.requestId });
              }}
            >
              Allow once
            </MissionButton>
            {canRefuse(pending) ? (
              <MissionButton
                variant="secondary"
                onClick={(event) => {
                  event.stopPropagation();
                  onMutate();
                  void actions.deny({ key: front.key, requestId: pending.requestId });
                }}
              >
                Refuse
              </MissionButton>
            ) : null}
          </div>
        </>
      );
    } else if (state === "plan") {
      const steps =
        pending?.kind === "plan" && pending.steps.length > 0
          ? pending.steps
          : (front.planSteps ?? []);
      const planId = pending?.kind === "plan" ? pending.requestId : null;
      body = (
        <>
          <ol className="mission-card-plan">
            {steps.slice(0, 3).map((step, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- plan steps are positional
              <li key={index}>{step}</li>
            ))}
          </ol>
          <div className="mission-card-actions">
            {planId !== null ? (
              <MissionButton
                variant="secondary"
                onClick={(event) => {
                  event.stopPropagation();
                  onMutate();
                  void actions.approvePlan({ key: front.key, planId });
                }}
              >
                Approve plan
              </MissionButton>
            ) : null}
            <MissionButton
              variant="secondary"
              onClick={(event) => {
                event.stopPropagation();
                open();
              }}
            >
              Read
            </MissionButton>
          </div>
        </>
      );
    } else {
      body = (
        <>
          {showPreview ? (
            <CardArtifact threadKey={front.key} width={234} height={9999} detailed={detailed} />
          ) : null}
          {!showPreview && family.members.length > 1 ? (
            <CardChildList threads={threads} family={family} />
          ) : null}
          {!showPreview && family.members.length <= 1 ? <CardFileList thread={front} /> : null}
        </>
      );
    }

    if (state === "done") {
      actionRow = (
        <div
          className="mission-card-actions"
          data-leaving={actionPresence.leaving || undefined}
          inert={actionPresence.leaving}
        >
          <MissionButton
            variant="secondary"
            onClick={(event) => {
              event.stopPropagation();
              onMutate();
              void actions.settle(family.members);
            }}
          >
            Settle
          </MissionButton>
          {reviewAction}
        </div>
      );
    } else if (state === "pr") {
      actionRow = (
        <div
          className="mission-card-actions"
          data-leaving={actionPresence.leaving || undefined}
          inert={actionPresence.leaving}
        >
          {mode === "fixture" || front.pullRequest?.headSha ? (
            <MissionButton
              variant="secondary"
              onClick={(event) => {
                event.stopPropagation();
                onMutate();
                void actions.mergePullRequest(front.key);
              }}
            >
              Merge PR {front.pullRequest?.number ?? ""}
            </MissionButton>
          ) : (
            <MissionButton
              variant="secondary"
              onClick={(event) => {
                event.stopPropagation();
                void actions.open(front.key);
              }}
            >
              Open thread
            </MissionButton>
          )}
          {reviewAction}
        </div>
      );
    } else if (state === "settled") {
      actionRow = (
        <div
          className="mission-card-actions"
          data-leaving={actionPresence.leaving || undefined}
          inert={actionPresence.leaving}
        >
          <MissionButton
            variant="secondary"
            onClick={(event) => {
              event.stopPropagation();
              onMutate();
              void actions.reopen(family.members);
            }}
          >
            Reopen
          </MissionButton>
        </div>
      );
    } else if (state === "failed" || state === "stopped" || state === "limit") {
      actionRow = (
        <div
          className="mission-card-actions"
          data-leaving={actionPresence.leaving || undefined}
          inert={actionPresence.leaving}
        >
          {canRetry ? (
            <MissionButton
              variant="secondary"
              onClick={(event) => {
                event.stopPropagation();
                setRetryAnchor(event.currentTarget);
                setRetryOpen(true);
              }}
            >
              Continue on
            </MissionButton>
          ) : null}
        </div>
      );
    }
  }

  const bodyNode = bodyKey === "empty" || bodyKey === "none" ? null : body;
  const exitingBody = useSwapExit(bodyKey, bodyNode, CARD_BODY_EXIT_MS);

  if (lead === undefined || front === undefined || state === null) return null;

  const working = kids.filter((run) => run.state === "running").length;
  const done = kids.filter((run) => isMissionThreadOk(run.state)).length;
  const waiting = kids.length - working - done;
  const agents = !isRace && kids.length > 0 && !isMissionThreadOk(lead.state);
  const unread = lead.unread && !agents && state !== "running" && state !== "dep" && state !== "ci";
  const retryItems: readonly MissionMenuItem[] = [
    { key: "head", header: "Continue on" },
    ...retryHarnesses.map((harness) => ({
      key: harness.id,
      label: harness.label,
      description:
        harness.environmentId !== "Desktop" || harnesses.length > 1
          ? harness.environmentLabel
          : harness.limits !== null && harness.limits.remainingPercent !== null
            ? `${Math.round(harness.limits.remainingPercent)}% left`
            : "No limit reported",
      logo: <ProviderMark driverKind={harness.driverKind} label={harness.label} size={16} />,
      disabled: !harness.available,
      onSelect: () => {
        onMutate();
        void actions.retry(front.key, harness.id);
      },
    })),
  ];
  const moreItems: readonly MissionMenuItem[] = [
    {
      key: "open",
      label: isRace ? "Compare runs" : "Open",
      icon: isRace ? "trophy" : "maximize-2",
      onSelect: open,
    },
    ...(kids.length
      ? [
          {
            key: "agents",
            label: isRace ? "Show runs" : "Show agents",
            icon: "network",
            onSelect: () => setMemberAnchor(moreAnchor),
          },
        ]
      : []),
    ...(canRetry
      ? [
          {
            key: "retry",
            label: "Continue on",
            icon: "zap",
            onSelect: () => {
              setRetryAnchor(moreAnchor);
              setRetryOpen(true);
            },
          },
        ]
      : []),
    {
      key: "message",
      label: isRace ? "Message every run" : "Message",
      icon: "message-square",
      onSelect: openReply,
    },
    ...(lead.state === "settled"
      ? []
      : [
          {
            key: "pin",
            label: lead.pinned ? "Unpin" : "Pin",
            icon: "pin",
            onSelect: () => {
              onMutate();
              void (lead.pinned ? actions.unpin(family.members) : actions.pin(family.members));
            },
          },
          lead.snoozedUntil !== null && missionSnoozeActive(lead, source.getNow())
            ? {
                key: "wake",
                label: "Wake now",
                icon: "clock",
                onSelect: () => {
                  onMutate();
                  void actions.wake(family.members);
                },
              }
            : {
                key: "snooze",
                label: "Snooze until 3:00",
                icon: "clock",
                onSelect: () => {
                  onMutate();
                  void actions.snooze(family.members, nextSnoozeIso());
                },
              },
        ]),
    ...(lead.unread
      ? []
      : [
          {
            key: "unread",
            label: "Mark unread",
            icon: "circle",
            onSelect: () => void actions.markUnread(family.members),
          },
        ]),
    runs.some((run) => run.state === "running")
      ? {
          key: "stop",
          label: family.members.length > 1 ? "Stop with its agents" : "Stop",
          icon: "minus",
          tone: "bad" as const,
          onSelect: () => {
            onMutate();
            void actions.stop(family.members);
          },
        }
      : lead.state === "settled"
        ? {
            key: "reopen",
            label: "Reopen",
            icon: "undo-2",
            onSelect: () => {
              onMutate();
              void actions.reopen(family.members);
            },
          }
        : {
            key: "settle",
            label: "Settle",
            icon: "check",
            onSelect: () => {
              onMutate();
              void actions.settle(family.members);
            },
          },
  ];

  const summaryOnly =
    (family.bucket === "res" || family.bucket === "set") &&
    !isRace &&
    !showPreview &&
    family.members.length <= 1 &&
    front.files.length === 0;

  return (
    <>
      <article
        ref={cardRef}
        className={`mission-card ${selected ? "mission-card-selected" : ""} ${focused ? "mission-card-focus" : ""}`}
        tabIndex={0}
        aria-label={displayTitle}
        aria-description={selected ? "Selected" : undefined}
        data-family={family.lead}
        data-summary-only={summaryOnly || undefined}
        onFocus={() => setCursorKey(family.lead)}
        onKeyDown={(event) => {
          if (
            event.target instanceof HTMLInputElement ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.repeat ||
            event.defaultPrevented
          )
            return;
          const key = event.key;
          if (key === "r") {
            event.preventDefault();
            openReply();
          }
          if (key === "a" && kids.length) setMemberAnchor(cardRef.current);
          if (key === "c" && canRetry) {
            setRetryAnchor(cardRef.current);
            setRetryOpen(true);
          }
          if (key === "v" && artifacts.length) reviewThread();
          if (/^[1-3]$/.test(key))
            cardRef.current
              ?.querySelector<HTMLButtonElement>(
                `.mission-card-body:not([data-leaving]) .mission-answer:nth-child(${key})`,
              )
              ?.click();
        }}
        onClickCapture={(event) => {
          setCursorKey(family.lead);
          if (event.shiftKey || event.ctrlKey || event.metaKey) {
            event.preventDefault();
            event.stopPropagation();
            toggleSelectedKey(family.lead);
          }
        }}
        data-state={family.bucket}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey) {
            event.preventDefault();
            toggleSelectedKey(family.lead);
            return;
          }
          setCursorKey(family.lead);
          open();
        }}
      >
        <div className="mission-card-top">
          {isRace ? (
            <span className="mission-card-marks">
              {runs
                .slice(0, 4)
                .map((run, index) =>
                  mistActive ? (
                    <BlindMark key={run.key} index={index} />
                  ) : (
                    <ProviderMark
                      key={run.key}
                      driverKind={run.driverKind}
                      label={run.title}
                      size={15}
                    />
                  ),
                )}
            </span>
          ) : (
            <ProviderMark driverKind={lead.driverKind} label={lead.model ?? lead.title} size={15} />
          )}
          <span className={`mission-card-status mission-tone-${family.statusTone}`}>
            {family.kind === "race" && !isRace ? "" : family.statusLabel}
          </span>
          <CardAge lead={lead} since={family.since} />
          <span className="mission-card-hover-actions">
            <button
              type="button"
              aria-label="Message"
              onClick={(event) => {
                event.stopPropagation();
                if (replyOpen) updateReply({ target: null });
                else openReply();
              }}
            >
              <MissionIcon name="message-square" />
            </button>
            <button
              type="button"
              aria-label="More"
              aria-haspopup="menu"
              onClick={(event) => {
                event.stopPropagation();
                setMoreAnchor(event.currentTarget);
                setMoreOpen(true);
              }}
            >
              <MissionIcon name="ellipsis" />
            </button>
          </span>
        </div>
        <h3>
          {unread ? <u className="mission-dotn" aria-label="Not opened yet" /> : null}
          {lead.pinned ? <MissionIcon name="pin" className="mission-icon-small" /> : null}
          <span>{displayTitle}</span>
        </h3>
        {isRace ? (
          <RaceLine runs={runs} detailed={detailed} />
        ) : (
          <p>
            {front.key !== lead.key
              ? statusLine(lead, front)
              : state === "dep" && working
                ? `${working} agent${working === 1 ? "" : "s"} working${waiting ? ", " + waiting + " waiting" : ""}`
                : (question?.question ?? cleanSummaryText(front.line) ?? cleanSummaryText(reply))}
          </p>
        )}
        {agents ? (
          <button
            type="button"
            className="mission-progress"
            aria-haspopup="menu"
            aria-expanded={memberAnchor !== null}
            onClick={(event) => {
              event.stopPropagation();
              setMemberAnchor(event.currentTarget);
            }}
          >
            <span>
              {kids.map((kid) => (
                <i
                  key={kid.key}
                  className={`mission-tone-${isMissionThreadOk(kid.state) ? "good" : missionStateTone(kid.state)}`}
                />
              ))}
            </span>
            <b>
              {done} of {kids.length} done
            </b>
          </button>
        ) : null}
        <div className="mission-card-body-wrap">
          {exitingBody !== null ? (
            <div
              key={`exit:${exitingBody.key}`}
              className="mission-card-body"
              data-leaving="true"
              aria-hidden="true"
              inert
            >
              {exitingBody.node}
            </div>
          ) : null}
          {bodyNode !== null ? (
            <div key={bodyKey} className="mission-card-body">
              {bodyNode}
            </div>
          ) : null}
        </div>
        {replyPresence.mounted ? (
          <input
            ref={replyInputRef}
            className="mission-card-reply"
            data-leaving={replyPresence.leaving || undefined}
            aria-hidden={replyPresence.leaving || undefined}
            inert={replyPresence.leaving}
            placeholder={
              isRace ? "Message every run" : `Message ${replyTarget?.title ?? front.title}`
            }
            aria-label={
              isRace ? "Message every run" : `Message ${replyTarget?.title ?? front.title}`
            }
            value={replyText}
            disabled={sending || replyPresence.leaving}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => updateReply({ text: event.target.value })}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") {
                closeReply();
                cardRef.current?.focus({ preventScroll: true });
              }
              if (event.key === "Enter" && replyText.trim().length > 0) {
                event.preventDefault();
                const text = replyText.trim();
                setSending(true);
                onMutate();
                void (
                  isRace
                    ? actions.messageMany(unsent ?? family.members, text)
                    : actions.message(replyTarget?.key ?? front.key, text)
                ).then((result) => {
                  setSending(false);
                  if (result.ok) closeReply();
                  else updateReply({ unsent: result.failedKeys ?? null });
                });
              }
            }}
          />
        ) : null}
        {actionPresence.mounted ? actionRow : null}
        {footerPresence.mounted ? (
          <div
            className="mission-card-footer"
            data-leaving={footerPresence.leaving || undefined}
            aria-hidden={footerPresence.leaving || undefined}
            inert={footerPresence.leaving}
          >
            <span>
              {lead.environmentIcon !== null ? (
                <MissionIcon name={lead.environmentIcon} className="mission-icon-small" />
              ) : null}
              <span>{machineLabelFor(lead)}</span>
            </span>
            {!isRace ? <span>{modelName}</span> : null}
          </div>
        ) : null}
      </article>
      <MissionMenu
        open={memberAnchor !== null}
        anchor={memberAnchor}
        onClose={() => setMemberAnchor(null)}
        width={330}
        items={[
          { key: "head", header: isRace ? displayTitle : `Agents for ${lead.title}` },
          ...(isRace ? runs : kids).map((run, index) => ({
            key: run.key,
            label: mistActive ? raceRunName(index) : run.title,
            description: mistActive ? missionStateLabel(run.state) : (run.line ?? ""),
            logo: mistActive ? (
              <BlindMark index={index} />
            ) : (
              <ProviderMark driverKind={run.driverKind} label={run.title} size={16} />
            ),
            onSelect: () => void actions.open(run.key),
          })),
        ]}
      />
      <MissionMenu
        open={retryOpen}
        anchor={retryAnchor}
        items={retryItems}
        onClose={() => setRetryOpen(false)}
        width={250}
      />
      <MissionMenu
        open={moreOpen}
        anchor={moreAnchor}
        items={moreItems}
        onClose={() => setMoreOpen(false)}
        width={210}
        end
      />
    </>
  );
}

function HarnessPanel({
  harnesses,
  rect,
  leaving,
  onClose,
}: {
  readonly harnesses: readonly MissionHarness[];
  readonly rect: { readonly left: number; readonly top: number };
  readonly leaving: boolean;
  readonly onClose: () => void;
}) {
  const now = useMissionNow();
  const actions = useMissionActions();
  const [adding, setAdding] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const mode = useMissionMode();
  const navigate = useNavigate();
  const visible = harnesses.filter((harness) => !harness.removed);
  const keptRows = useKeptHarnesses(visible, HARNESS_EXIT_MS);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- move focus into the harness dialog once on open
  useLayoutEffect(() => {
    if (!leaving) panelRef.current?.focus({ preventScroll: true });
  }, [leaving]);
  const panel = (
    <div className="mission-root">
      <div
        className="mission-harness-backdrop"
        data-leaving={leaving || undefined}
        onClick={leaving ? undefined : onClose}
      />
      <div
        ref={panelRef}
        className="mission-menu mission-harness-panel"
        data-leaving={leaving || undefined}
        aria-hidden={leaving || undefined}
        inert={leaving}
        role="dialog"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
        aria-label="Harnesses"
        style={{ left: rect.left, top: rect.top }}
      >
        <header>
          <h3 key={adding ? "add" : "list"}>{adding ? "Add a harness" : "Harnesses"}</h3>
          <button
            type="button"
            className="mission-ctl"
            aria-label={adding ? "Back" : "Close"}
            onClick={() => {
              if (adding) setAdding(false);
              else onClose();
            }}
          >
            <MissionIcon name={adding ? "arrow-left" : "x"} />
          </button>
        </header>
        <div key={adding ? "add" : "list"} className="mission-harness-view">
          {adding ? (
            Object.entries(DRIVER_LABELS).map(([driverKind, label]) => {
              const count = visible.filter((harness) => harness.driverKind === driverKind).length;
              const removedBefore = harnesses.some(
                (harness) => harness.driverKind === driverKind && harness.removed,
              );
              return (
                <button
                  key={driverKind}
                  type="button"
                  className="mission-harness-row"
                  onClick={() => {
                    void actions.addHarness(driverKind);
                    setAdding(false);
                  }}
                >
                  <ProviderMark driverKind={driverKind} label={label} size={18} />
                  <span className="mission-harness-row-label">
                    {label}
                    <small>
                      {count > 0
                        ? "Add another account"
                        : removedBefore
                          ? "Used before, history kept"
                          : "Not added"}
                    </small>
                  </span>
                  <MissionIcon name="plus" />
                </button>
              );
            })
          ) : (
            <>
              {keptRows.length === 0 ? <p className="mission-muted">No harness yet.</p> : null}
              {keptRows.map(({ harness, leaving: rowLeaving }) => (
                <div
                  key={harness.id}
                  className="mission-harness-row-wrap"
                  data-leaving={rowLeaving || undefined}
                  aria-hidden={rowLeaving || undefined}
                  inert={rowLeaving}
                >
                  <div>
                    <div className="mission-harness-row mission-harness-row-static">
                      <ProviderMark
                        driverKind={harness.driverKind}
                        label={harness.label}
                        size={18}
                      />
                      <span className="mission-harness-row-label">
                        {harness.label}
                        <small>{harnessLimitLine(harness, now)}</small>
                      </span>
                      <button
                        type="button"
                        className="mission-ctl mission-harness-remove"
                        aria-label={`Remove ${harness.label}`}
                        onClick={() => void actions.removeHarness(harness.id)}
                      >
                        <MissionIcon name="x" />
                      </button>
                      <Switch
                        checked={harness.enabled && !harness.removed}
                        label={harness.label}
                        onCheckedChange={(checked) => {
                          void actions.setHarnessEnabled(harness.id, checked);
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="mission-harness-row mission-harness-add"
                onClick={() =>
                  mode === "live" ? void navigate({ to: "/settings/providers" }) : setAdding(true)
                }
              >
                <MissionIcon name="plus" />
                <span className="mission-harness-row-label">
                  {mode === "live" ? "Manage harnesses" : "Add a harness"}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
  if (typeof document === "undefined") return null;
  return createPortal(panel, document.querySelector(".mission-fixture-app") ?? document.body);
}

export function MissionOverview() {
  const mode = useMissionMode();
  const source = useMissionSource();
  const navigate = useNavigate();
  const openGod = useOpenGod();
  const newCabinThread = useNewCabinThread();
  const families = useMissionFamilies();
  const threads = useMissionThreads();
  const instances = useMissionHarnesses();
  const harnesses = enabledMissionHarnesses(instances);
  const actions = useMissionActions();
  const now = source.getNow();
  const older = useOlderSettled();
  const filters = useMissionStore((state) => state.overview.filters);
  const selectedKeys = useMissionStore((state) => state.overview.selectedKeys);
  const setStatusFilter = useMissionStore((state) => state.setStatusFilter);
  const toggleHarnessFilter = useMissionStore((state) => state.toggleHarnessFilter);
  const setEnvironmentFilter = useMissionStore((state) => state.setEnvironmentFilter);
  const setQuery = useMissionStore((state) => state.setQuery);
  const setGroupBy = useMissionStore((state) => state.setGroupBy);
  const setSelectedKeys = useMissionStore((state) => state.setSelectedKeys);
  const clearSelection = useMissionStore((state) => state.clearSelection);
  const resetFilters = useMissionStore((state) => state.resetFilters);
  const [machineAnchor, setMachineAnchor] = useState<HTMLElement | null>(null);
  const [machineOpen, setMachineOpen] = useState(false);
  const [groupAnchor, setGroupAnchor] = useState<HTMLElement | null>(null);
  const [groupOpen, setGroupOpen] = useState(false);
  const manageHarnessesRef = useRef<HTMLButtonElement>(null);
  const [harnessPanel, setHarnessPanel] = useState<{
    readonly left: number;
    readonly top: number;
  } | null>(null);
  const [comparison, setComparison] = useState<readonly string[]>([]);
  const [dockMessage, setDockMessage] = useState(false);
  const [dockText, setDockText] = useState("");
  const dockInputRef = useRef<HTMLInputElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restore focus when re-opening the dock message box mid-exit
  useLayoutEffect(() => {
    if (dockMessage) dockInputRef.current?.focus({ preventScroll: true });
  }, [dockMessage]);
  const [dockSending, setDockSending] = useState(false);
  const [dockUnsent, setDockUnsent] = useState<{
    readonly selection: string;
    readonly keys: readonly string[];
  } | null>(null);
  const harnessPresence = usePresenceValue(harnessPanel, HARNESS_EXIT_MS);
  const ghostOverlay = useRef<HTMLDivElement>(null);
  const flipRef = useRef<FlipController | null>(null);
  const scrollSizeRef = useRef({ w: 0, h: 0 });
  const flipIntentUntilRef = useRef(0);
  const flipStateRef = useRef<{
    initialized: boolean;
    query: string;
    filterKey: string;
    hasGroups: boolean;
    layoutSig: string;
  }>({ initialized: false, query: "", filterKey: "", hasGroups: false, layoutSig: "" });
  const markFlip = () => {
    markFlipIntent(flipIntentUntilRef);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- open the requested fixture dialog after toolbar layout
  useLayoutEffect(() => {
    const harnessesParam = new URLSearchParams(window.location.search).get("harnesses");
    if (mode !== "fixture" || (harnessesParam !== "1" && harnessesParam !== '"1"')) {
      return;
    }
    const button = manageHarnessesRef.current;
    if (button === null) return;
    const rect = button.getBoundingClientRect();
    setHarnessPanel({
      left: Math.max(8, Math.min(window.innerWidth - 308, rect.left - 8)),
      top: rect.bottom + 6,
    });
  }, [mode]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clear filters when the server disables a provider instance
  useEffect(() => {
    for (const id of filters.harnessIds) {
      if (
        !harnesses.some((h) => h.id === id) &&
        !(mode === "fixture" && instances.some((h) => h.id === id && h.removed))
      )
        toggleHarnessFilter(id);
    }
  }, [filters.harnessIds, harnesses, instances, mode, toggleHarnessFilter]);
  const threadList = [...threads.values()];
  const harnessLabels = new Map(harnesses.map((harness) => [harness.id, harness.label] as const));
  const environmentOrder = [
    ...new Set(
      threadList
        .map((thread) => thread.environmentLabel)
        .filter((label): label is string => label !== null),
    ),
  ];
  const environmentIcons = new Map<string, string>();
  const environmentOs = new Map<string, string | null>();
  for (const thread of threadList) {
    if (thread.environmentLabel !== null && thread.environmentIcon !== null) {
      environmentIcons.set(thread.environmentLabel, thread.environmentIcon);
    }
    if (thread.environmentLabel !== null && thread.environmentOs !== undefined) {
      environmentOs.set(thread.environmentLabel, thread.environmentOs);
    }
  }
  const projectOrder = [
    ...new Set(
      threadList.map((thread) => thread.project?.id).filter((id): id is string => id !== undefined),
    ),
  ];
  const context = {
    now,
    harnessLabels,
    harnessOrder: harnesses.filter((harness) => !harness.removed).map((harness) => harness.id),
    environmentOrder,
    environmentIcons,
    projectOrder,
  };
  const wantedHarnesses = filters.harnessIds.length > 0 ? new Set(filters.harnessIds) : null;
  const normalizedQuery = filters.query.trim().toLowerCase();
  const bucketCounts: Record<"you" | "res" | "run" | "wait" | "snooze" | "set", number> = {
    you: 0,
    res: 0,
    run: 0,
    wait: 0,
    snooze: 0,
    set: 0,
  };
  for (const family of families) {
    bucketCounts[family.bucket] += 1;
  }
  const flow = families
    .filter((family) => {
      if (filters.status === "all") {
        const lead = threads.get(family.lead);
        if (lead === undefined) return false;
        if (
          family.bucket === "set" &&
          lead.parentKey === null &&
          !lead.won &&
          now - lead.since > 3 * 60_000 &&
          lead.raceId === null
        ) {
          return false;
        }
        if (family.bucket === "snooze") return false;
      } else if (family.bucket !== filters.status) {
        return false;
      }
      if (wantedHarnesses !== null) {
        const matches = family.members.some((key) => {
          const thread = threads.get(key);
          return (
            thread !== undefined &&
            wantedHarnesses.has(`${thread.environmentId}:${thread.providerInstanceId}`)
          );
        });
        if (!matches) return false;
      }
      const lead = threads.get(family.lead);
      if (filters.environment !== null && lead?.environmentLabel !== filters.environment) {
        return false;
      }
      if (filters.age !== "any") {
        const elapsed = Math.max(0, now - family.since);
        const day = 24 * 60 * 60_000;
        if (filters.age === "today" && elapsed > day) return false;
        if (filters.age === "week" && (elapsed <= day || elapsed > 7 * day)) return false;
        if (filters.age === "older" && elapsed <= 7 * day) return false;
      }
      if (normalizedQuery.length > 0) {
        const haystack = family.members
          .map((key) => threads.get(key))
          .flatMap((thread) => {
            if (thread === undefined) return [];
            return [
              thread.title,
              thread.line ?? "",
              thread.branch ?? "",
              thread.project?.name ?? "",
              harnessLabels.get(`${thread.environmentId}:${thread.providerInstanceId}`) ?? "",
              thread.driverKind,
              thread.model ?? "",
              thread.prompt ?? "",
            ];
          })
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    })
    .toSorted(
      (left, right) =>
        Number(right.pinned) - Number(left.pinned) ||
        (filters.status === "set" ? right.since - left.since : 0),
    );
  const groups = groupMissionFamilies(threads, flow, filters.groupBy, context);
  const countFor = (value: (typeof STATUS_OPTIONS)[number]["value"]): number => {
    if (value === "all") return families.length;
    return bucketCounts[value];
  };
  const statusOptions = STATUS_OPTIONS.filter(
    (option) => option.value !== "snooze" || filters.status === "snooze" || countFor("snooze") > 0,
  ).map((option) => ({
    value: option.value,
    label: option.label,
    count:
      option.value === "all"
        ? null
        : countFor(option.value) + (option.value === "set" ? older.unloaded : 0),
  }));
  const reviewQueue = families
    .filter((family) => {
      const thread = threads.get(family.front);
      return (
        family.bucket === "res" &&
        thread?.state !== "stopped" &&
        thread?.unread &&
        thread.artifactCount !== 0
      );
    })
    .map((family) => ({
      threadKey: family.front,
      artifactIndex: Math.max(0, (threads.get(family.front)?.artifactCount ?? 1) - 1),
    }));
  const reviewable = reviewQueue.length;
  const selectedKeySet = new Set(selectedKeys);
  const selectedFamilies = flow.filter((family) => selectedKeySet.has(family.lead));
  const selectedThreadKeys = selectedFamilies.flatMap((family) => family.members);
  const selectedRunning = selectedFamilies.some((family) =>
    family.members.some((key) => threads.get(key)?.state === "running"),
  );
  const selectedSettled =
    selectedFamilies.length > 0 &&
    selectedFamilies.every((family) => threads.get(family.lead)?.state === "settled");
  const dockPresence = usePresence(selectedFamilies.length > 0, DOCK_EXIT_MS);
  const [keptDockCount, setKeptDockCount] = useState(selectedFamilies.length);
  if (selectedFamilies.length > 0 && keptDockCount !== selectedFamilies.length) {
    setKeptDockCount(selectedFamilies.length);
  }
  const displayDockCount = selectedFamilies.length > 0 ? selectedFamilies.length : keptDockCount;
  const emptyPresence = usePresence(groups.length === 0, EMPTY_EXIT_MS);
  // Held through the fade, so the words do not change while they leave.
  const emptyCopy = usePresenceValue(
    groups.length > 0
      ? null
      : filters.query || filters.harnessIds.length > 0 || filters.environment !== null
        ? "matches"
        : filters.status === "you"
          ? "you"
          : "filtered",
    EMPTY_EXIT_MS,
  );
  const olderPresence = usePresence(filters.status === "set" && older.unloaded > 0, EMPTY_EXIT_MS);
  const filterKey = `${filters.status}|${filters.harnessIds.join(",")}|${filters.environment ?? ""}|${filters.age}|${filters.groupBy}`;
  const hasGroups = groups.length > 0;
  const layoutSig = groups
    .map((group) => `${group.id}:${group.families.map((family) => family.lead).join(",")}`)
    .join("|");
  const machineItems: readonly MissionMenuItem[] = [
    {
      key: "any",
      label: "Any machine",
      icon: "monitor",
      checked: filters.environment === null,
      onSelect: () => {
        markFlip();
        setEnvironmentFilter(null);
      },
    },
    ...environmentOrder.map((label) => {
      const place = placeOfMachine(label, { os: environmentOs.get(label) });
      return {
        key: label,
        label: place ?? label,
        description: place ? label : null,
        icon: environmentIcons.get(label) ?? "server",
        checked: filters.environment === label,
        onSelect: () => {
          markFlip();
          setEnvironmentFilter(label);
        },
      };
    }),
  ];
  const groupItems: readonly MissionMenuItem[] = [
    { key: "head", header: "Group by" },
    ...(
      [
        ["cabin", "Cabin", "landmark"],
        ["project", "Project", "folder"],
        ["status", "Status", "circle-help"],
        ["harness", "Harness", "zap"],
        ["machine", "Machine", "monitor"],
        ["age", "Age", "clock"],
      ] as const
    ).map(([value, label, icon]) => ({
      key: value,
      label,
      icon,
      checked: filters.groupBy === value,
      onSelect: () => {
        markFlip();
        setGroupBy(value);
      },
    })),
  ];

  const scroll = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const scrollYRef = useRef(0);
  const [visibilityObserver] = useState(createCardVisibilityObserver);
  const keydownRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const activeThreadKey = useMissionStore((state) => state.activeThreadKey);
  const cursor = useMissionStore((state) => state.overview.cursorKey ?? state.activeThreadKey);
  const ordered = groups.flatMap((group) => group.families);
  const decisions = families.filter((f) => f.bucket === "you");
  function reveal(key: string) {
    useMissionStore.getState().setCursorKey(key);
    requestAnimationFrame(() => {
      const node = scroll.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
      node?.scrollIntoView({ block: "nearest" });
      node?.focus({ preventScroll: true });
    });
  }
  function nextDecision() {
    const next = decisions[(decisions.findIndex((f) => f.lead === cursor) + 1) % decisions.length];
    if (!next) return;
    if (!ordered.includes(next)) {
      markFlip();
      resetFilters();
    }
    reveal(next.lead);
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronize native scroll and the custom scrollbar with the restored viewport
  useLayoutEffect(() => {
    const node = scroll.current,
      bar = thumb.current;
    if (!node || !bar) return;
    let flushTimer: number | null = null;
    const flushScrollY = () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (useMissionStore.getState().overview.scrollY !== scrollYRef.current) {
        useMissionStore.getState().setScrollY(scrollYRef.current);
      }
    };
    const initialScrollY = useMissionStore.getState().overview.scrollY;
    node.scrollTop = initialScrollY;
    scrollYRef.current = initialScrollY;
    function update() {
      if (!node || !bar) return;
      const v =
        node.clientHeight -
        (node.nextElementSibling?.classList.contains("mission-selection-dock") ? 68 : 8);
      const max = node.scrollHeight - node.clientHeight;
      const height = Math.max(40, (v * v) / (v + max));
      bar.hidden = max < 4;
      bar.style.height = height + "px";
      bar.style.transform = `translateY(${((v - height) * node.scrollTop) / (max || 1)}px)`;
      scrollYRef.current = node.scrollTop;
    }
    const disconnect = observeResize(node, () => {
      update();
      const w = node.clientWidth;
      const h = node.clientHeight;
      const last = scrollSizeRef.current;
      if (last.w === 0 && last.h === 0) {
        scrollSizeRef.current = { w, h };
        return;
      }
      if (w !== last.w || h !== last.h) {
        scrollSizeRef.current = { w, h };
        flipRef.current?.syncRects();
      }
    });
    const onScroll = () => {
      update();
      flipRef.current?.syncScroll();
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      flushTimer = window.setTimeout(flushScrollY, 150);
    };
    node.addEventListener("scroll", onScroll, { passive: true });
    node.addEventListener("scrollend", flushScrollY, { passive: true });
    update();
    return () => {
      disconnect();
      node.removeEventListener("scroll", onScroll);
      node.removeEventListener("scrollend", flushScrollY);
      flushScrollY();
    };
  }, [scroll, thumb, scrollYRef, scrollSizeRef, flipRef]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bind the FLIP controller to the overview scroll viewport and clean up ghosts on unmount
  useLayoutEffect(() => {
    const node = scroll.current;
    const overlay = ghostOverlay.current;
    if (!node || !overlay) return;
    const controller = createFlipController(node, overlay);
    flipRef.current = controller;
    return () => {
      controller.cancel();
      flipRef.current = null;
      visibilityObserver.disconnect();
      visibleCardKeys.clear();
      detailedCardKeys.clear();
    };
  }, [scroll, visibilityObserver, flipRef]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animate card and group-heading layout changes when layout changes
  useLayoutEffect(() => {
    const controller = flipRef.current;
    if (!controller) return;
    const prev = flipStateRef.current;
    if (prev.initialized && prev.layoutSig === layoutSig && prev.query === filters.query) return;
    const explicitIntent = hasFlipIntent(flipIntentUntilRef);
    let mode: FlipMode = "groupsOnly";
    if (!prev.initialized || (!explicitIntent && prev.query !== filters.query)) {
      mode = "none";
    } else if (prev.filterKey !== filterKey || prev.hasGroups !== hasGroups || explicitIntent) {
      mode = "full";
      flipIntentUntilRef.current = 0;
    }
    flipStateRef.current = {
      initialized: true,
      query: filters.query,
      filterKey,
      hasGroups,
      layoutSig,
    };
    controller.commit(mode);
  }, [layoutSig, filters.query, filterKey, hasGroups, flipStateRef, flipRef]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the latest keyboard shortcut handler in a ref so the window listener binds once
  useLayoutEffect(() => {
    keydownRef.current = (e: KeyboardEvent) => {
      if (comparison.length) {
        if (e.key === "Escape") missionSwap(() => setComparison([]), ".mission-overview-scroll");
        return;
      }
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.repeat && !e.key.startsWith("Arrow")) ||
        !(e.target instanceof HTMLElement) ||
        !(e.target === document.body || e.target.closest(".mission-overview")) ||
        e.target.closest("input,textarea,[contenteditable=true],[role=menu],dialog") ||
        document.querySelector(".mission-menu")
      )
        return;
      const k = e.key;
      if (k === "?") {
        help.current?.showModal();
        return;
      }
      if (k === "/") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>(".mission-toolbar-search input")?.focus();
        return;
      }
      if (k === "n") {
        nextDecision();
        return;
      }
      if (k === "Escape" && selectedKeys.length) {
        clearSelection();
        return;
      }
      const index = ordered.findIndex((f) => f.lead === cursor);
      const f = ordered[index];
      const nodes = Array.from(
        scroll.current?.querySelectorAll<HTMLElement>(".mission-slot") ?? [],
      );
      const node = nodes[index];
      if (k.startsWith("Arrow")) {
        e.preventDefault();
        let next = index + (k === "ArrowLeft" ? -1 : 1);
        if (node && (k === "ArrowUp" || k === "ArrowDown")) {
          const dir = k === "ArrowUp" ? -1 : 1;
          let best = Infinity;
          next = index;
          nodes.forEach((other, i) => {
            const delta = (other.offsetTop - node.offsetTop) * dir;
            const score = delta * 3 + Math.abs(other.offsetLeft - node.offsetLeft);
            if (delta > 0 && score < best) {
              best = score;
              next = i;
            }
          });
        }
        const target = ordered[index < 0 ? 0 : next];
        if (target) reveal(target.lead);
        return;
      }
      if (!f || !node) return;
      if ((k === "Enter" || k === " ") && e.target.closest("button")) return;
      if (k === "Enter" || k === "Escape") {
        e.preventDefault();
        node.querySelector("article")?.click();
      }
      if (k === " ") {
        e.preventDefault();
        useMissionStore.getState().toggleSelectedKey(f.lead);
      }
      const settled = threads.get(f.lead)?.state === "settled";
      if (k === "s") {
        markFlip();
        void (settled ? actions.reopen(f.members) : actions.settle(f.members));
      }
      if (k === "p" && !settled) {
        markFlip();
        void (f.pinned ? actions.unpin(f.members) : actions.pin(f.members));
      }
      if (k === "u") void actions.markUnread(f.members);
      if (k === "z" && !settled) {
        markFlip();
        void actions.snooze(f.members, nextSnoozeIso());
      }
      if (/^[arcv123]$/.test(k) && !e.target.closest("article")) {
        e.preventDefault();
        node
          .querySelector("article")
          ?.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
      }
    };
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- overview shortcuts also work before a card receives focus
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keydownRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [keydownRef]);
  return (
    <section
      className="mission-scope mission-root mission-overview"
      aria-label="Mission Control"
      data-comparing={comparison.length > 0 || undefined}
    >
      {comparison.length ? (
        <div className="mission-compare">
          <button
            type="button"
            aria-label="Back to overview"
            onClick={() => missionSwap(() => setComparison([]), ".mission-overview-scroll")}
          >
            <MissionIcon name="x" />
          </button>
          {comparison.map((key) => {
            const thread = threads.get(key);
            return thread ? <ComparisonColumn key={key} thread={thread} /> : null;
          })}
        </div>
      ) : null}
      <header className="mission-hd mission-overview-header">
        <nav aria-label="Breadcrumb">
          <h2>Mission Control</h2>
        </nav>
        <div className="mission-hd-actions">
          <MissionButton
            variant="secondary"
            onClick={() => void navigate({ to: "/mission/olympus" })}
          >
            Olympus
          </MissionButton>
          {decisions.length ? (
            <MissionButton variant="secondary" onClick={nextDecision}>
              Next decision
            </MissionButton>
          ) : null}
          {reviewable ? (
            <MissionButton
              variant="secondary"
              onClick={() => {
                useMissionStore.getState().openReview(reviewQueue, 0);
                void navigate({ to: "/mission/review" });
              }}
            >
              Review {reviewable}{" "}
              {mode === "fixture"
                ? reviewable === 1
                  ? "result"
                  : "results"
                : reviewable === 1
                  ? "thread"
                  : "threads"}
            </MissionButton>
          ) : null}
          {activeThreadKey !== null && threads.has(activeThreadKey) ? (
            <GhostButton icon="maximize-2" onClick={() => void actions.open(activeThreadKey)}>
              Back to thread
            </GhostButton>
          ) : null}
        </div>
      </header>

      <div className="mission-toolbar" role="toolbar" aria-label="Filter threads">
        <label className="mission-toolbar-search">
          <MissionIcon name="search" />
          <input
            placeholder="Filter threads"
            aria-label="Filter threads"
            value={filters.query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter" && ordered[0]) void actions.open(ordered[0].lead);
              if (event.key === "ArrowDown" && ordered[0]) reveal(ordered[0].lead);
              if (event.key === "Escape") {
                setQuery("");
                event.currentTarget.blur();
              }
            }}
          />
        </label>
        <Segmented
          options={statusOptions}
          value={filters.status}
          ariaLabel="Status"
          onChange={(value) => {
            markFlip();
            setStatusFilter(
              value === filters.status
                ? "all"
                : (value as (typeof STATUS_OPTIONS)[number]["value"]),
            );
          }}
          className="mission-toolbar-status"
        />
        <div className="mission-toolbar-harnesses" role="group" aria-label="Harness">
          {groupMissionHarnesses(
            instances.filter(
              (h) =>
                (h.enabled && !h.removed) ||
                (mode === "fixture" &&
                  h.removed &&
                  threadList.some(
                    (t) => t.providerInstanceId === h.providerInstanceId && t.state !== "settled",
                  )),
            ),
          ).map(({ first: harness, ids }) => {
            const available = instances.some((h) => ids.includes(h.id) && h.enabled && h.available);
            return (
              <button
                key={harness.id}
                type="button"
                aria-pressed={ids.some((id) => filters.harnessIds.includes(id))}
                aria-label={`${harness.label}${harness.removed ? ", removed" : available ? "" : ", unavailable"}`}
                onClick={() => {
                  markFlip();
                  toggleHarnessFilter(...ids);
                }}
              >
                <ProviderMark
                  driverKind={harness.driverKind}
                  label={harness.label}
                  size={16}
                  removed={harness.removed}
                  enabled={available}
                />
              </button>
            );
          })}
          <button
            ref={manageHarnessesRef}
            type="button"
            aria-label="Manage harnesses"
            aria-haspopup="dialog"
            onClick={(event) => {
              if (mode === "live") {
                void navigate({ to: "/settings/providers" });
                return;
              }
              const rect = event.currentTarget.getBoundingClientRect();
              setHarnessPanel({
                left: Math.max(8, Math.min(window.innerWidth - 308, rect.left - 8)),
                top: rect.bottom + 6,
              });
            }}
          >
            <MissionIcon name="plus" />
          </button>
        </div>
        <span className="mission-toolbar-spacer" />
        <button
          type="button"
          className="mission-toolbar-menu"
          aria-haspopup="menu"
          onClick={(event) => {
            setMachineAnchor(event.currentTarget);
            setMachineOpen(true);
          }}
        >
          <MissionIcon
            name={
              filters.environment === null
                ? "monitor"
                : (environmentIcons.get(filters.environment) ?? "monitor")
            }
          />
          <span>
            {filters.environment === null
              ? "Any machine"
              : machineLabelWithPlace(filters.environment, {
                  os: environmentOs.get(filters.environment),
                })}
          </span>
        </button>
        <button
          type="button"
          className="mission-toolbar-menu"
          aria-haspopup="menu"
          onClick={(event) => {
            setGroupAnchor(event.currentTarget);
            setGroupOpen(true);
          }}
        >
          <MissionIcon name="rows-3" />
          <span>
            {filters.groupBy === "cabin"
              ? "Cabin"
              : filters.groupBy === "project"
                ? "Project"
                : filters.groupBy === "status"
                  ? "Status"
                  : filters.groupBy === "harness"
                    ? "Harness"
                    : filters.groupBy === "machine"
                      ? "Machine"
                      : "Age"}
          </span>
        </button>
      </div>

      <dialog ref={help} className="mission-key-help">
        <button type="button" aria-label="Close" onClick={() => help.current?.close()}>
          <MissionIcon name="x" />
        </button>
        <h2>Keyboard</h2>
        {Object.entries({
          "Next decision": "N",
          Filter: "/",
          "Open, or go back": "Enter, Esc",
          Move: "Arrows",
          Answer: "1 to 3",
          Select: "Space",
          Message: "R",
          "Review result": "V",
          "Continue on": "C",
          Settle: "S",
          Snooze: "Z",
          Pin: "P",
          "Mark unread": "U",
          "Show agents or runs": "A",
        }).map(([label, key]) => (
          <span key={key}>
            {label}
            <Kbd>{key}</Kbd>
          </span>
        ))}
      </dialog>
      <div ref={thumb} className="mission-scroll-thumb" />
      <div ref={ghostOverlay} className="mission-flip-ghosts" aria-hidden="true" inert />
      <CardVisibilityContext.Provider value={visibilityObserver}>
        <div
          ref={scroll}
          className="mission-overview-scroll"
          data-has-groups={hasGroups || undefined}
        >
          {emptyPresence.mounted ? (
            <div
              className="mission-empty"
              data-leaving={emptyPresence.leaving || undefined}
              aria-hidden={emptyPresence.leaving || undefined}
              inert={emptyPresence.leaving}
            >
              <h2>{emptyCopy.value === "matches" ? "Nothing matches" : "Nothing here"}</h2>
              <p>
                {emptyCopy.value === "you"
                  ? "No thread needs you right now."
                  : "Clear a filter to see more threads."}
              </p>
              <MissionButton
                variant="primary"
                onClick={() => {
                  markFlip();
                  resetFilters();
                }}
              >
                Show everything
              </MissionButton>
            </div>
          ) : null}
          {groups.map((group) => {
            const byCabin = filters.groupBy === "cabin";
            const god = byCabin ? (group.id as GodId) : null;
            const groupLead = threads.get(group.families[0]?.lead ?? "");
            const machinePlace =
              filters.groupBy === "machine"
                ? placeOfMachine(group.id, {
                    os: environmentOs.get(group.id) ?? groupLead?.environmentOs,
                  })
                : null;
            const needCount = group.families.filter((family) => family.bucket === "you").length;
            const allSelected =
              group.families.length > 0 &&
              group.families.every((family) => selectedKeySet.has(family.lead));
            const span =
              !byCabin && group.families.length < 4
                ? String(Math.max(1, group.families.length))
                : undefined;
            return (
              <section
                key={group.id}
                className="mission-overview-group"
                aria-label={machinePlace ? `${machinePlace} (${group.label})` : group.label}
                data-span={span}
              >
                <div className="mission-cabin-heading">
                  <button
                    type="button"
                    className="mission-group-heading"
                    data-flip-key={`group:${group.id}`}
                    data-flip-kind="group"
                    aria-pressed={allSelected}
                    aria-label={`Select ${group.label}`}
                    onClick={() => {
                      const keys = group.families.map((family) => family.lead);
                      setSelectedKeys(
                        allSelected
                          ? selectedKeys.filter((key) => !keys.includes(key))
                          : [...new Set([...selectedKeys, ...keys])],
                      );
                    }}
                  >
                    {god !== null ? (
                      <GodFace god={god} size={24} />
                    ) : filters.groupBy === "project" ? (
                      <MissionProjectMark
                        project={groupLead?.project ?? null}
                        environmentId={groupLead?.environmentId ?? ""}
                        size={18}
                      />
                    ) : group.icon !== null ? (
                      <MissionIcon name={group.icon} />
                    ) : null}
                    <b>{god !== null ? GODS[god].name : (machinePlace ?? group.label)}</b>
                    {god !== null ? (
                      <span className="mission-group-job">{GODS[god].job}</span>
                    ) : machinePlace !== null ? (
                      <span className="mission-group-job">{group.label}</span>
                    ) : null}
                    <span>{group.families.length}</span>
                    {needCount > 0 ? (
                      <em>
                        {needCount} need{needCount === 1 ? "s" : ""} you
                      </em>
                    ) : null}
                  </button>
                  {god !== null ? (
                    <div className="mission-cabin-actions">
                      <CabinRulesButton god={god} onTalk={() => openGod(god)} />
                      <button
                        type="button"
                        className="mission-cabin-action"
                        onClick={() => openGod(god)}
                      >
                        Talk
                      </button>
                      <button
                        type="button"
                        className="mission-cabin-action"
                        onClick={() => newCabinThread(god)}
                      >
                        New thread
                      </button>
                    </div>
                  ) : null}
                </div>
                <div className="mission-card-grid">
                  {group.families.map((family) => (
                    <VisibleCard
                      key={family.lead}
                      groupId={group.id}
                      family={family}
                      threads={threads}
                      harnesses={harnesses}
                      onMutate={markFlip}
                    />
                  ))}
                </div>
              </section>
            );
          })}
          {olderPresence.mounted ? (
            <div
              className="mission-older"
              data-leaving={olderPresence.leaving || undefined}
              aria-hidden={olderPresence.leaving || undefined}
              inert={olderPresence.leaving}
            >
              <MissionButton
                variant="secondary"
                disabled={older.loading}
                onClick={() => {
                  markFlip();
                  older.more();
                }}
              >
                {older.loading
                  ? "Loading"
                  : older.failed
                    ? "Could not load older threads. Try again"
                    : `Load older threads (${older.unloaded} left)`}
              </MissionButton>
            </div>
          ) : null}
        </div>
      </CardVisibilityContext.Provider>

      {dockPresence.mounted ? (
        <div
          className="mission-selection-dock"
          role="toolbar"
          aria-label="Selected threads"
          data-leaving={dockPresence.leaving || undefined}
          aria-hidden={dockPresence.leaving || undefined}
          inert={dockPresence.leaving}
        >
          {dockMessage ? (
            <div key="msg" className="mission-selection-dock-body">
              <input
                ref={dockInputRef}
                placeholder={`Message ${displayDockCount} ${displayDockCount === 1 ? "thread" : "threads"}`}
                aria-label={`Message ${displayDockCount} ${displayDockCount === 1 ? "thread" : "threads"}`}
                value={dockText}
                disabled={dockSending || dockPresence.leaving}
                autoFocus={!dockPresence.leaving}
                onChange={(event) => setDockText(event.target.value)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Escape") {
                    setDockMessage(false);
                    setDockText("");
                    setDockUnsent(null);
                  }
                  if (event.key === "Enter" && dockText.trim().length > 0) {
                    const selection = JSON.stringify(selectedKeys);
                    const targets =
                      dockUnsent?.selection === selection ? dockUnsent.keys : selectedThreadKeys;
                    setDockSending(true);
                    markFlip();
                    void actions.messageMany(targets, dockText.trim()).then((result) => {
                      setDockSending(false);
                      if (!result.ok) {
                        if (result.failedKeys)
                          setDockUnsent({ selection, keys: result.failedKeys });
                        return;
                      }
                      setDockUnsent(null);
                      setDockText("");
                      setDockMessage(false);
                      clearSelection();
                    });
                  }
                }}
              />
              <button
                type="button"
                className="mission-ctl"
                aria-label="Cancel message"
                onClick={() => {
                  setDockMessage(false);
                  setDockText("");
                  setDockUnsent(null);
                }}
              >
                <MissionIcon name="x" />
              </button>
            </div>
          ) : (
            <div key="bar" className="mission-selection-dock-body">
              <span className="mission-selection-count">
                <span key={displayDockCount} className="mission-selection-count-num">
                  {displayDockCount}
                </span>{" "}
                selected
              </span>
              <GhostButton icon="message-square" onClick={() => setDockMessage(true)}>
                Message
              </GhostButton>
              {selectedKeys.length > 1 && selectedKeys.length < 4 ? (
                <GhostButton
                  icon="columns-2"
                  onClick={() => {
                    missionSwap(() => {
                      setComparison(selectedKeys);
                      clearSelection();
                    }, ".mission-compare");
                  }}
                >
                  Side by side
                </GhostButton>
              ) : null}
              {selectedSettled ? (
                <GhostButton
                  icon="undo-2"
                  onClick={() => {
                    markFlip();
                    void actions.reopen(selectedThreadKeys).then(() => clearSelection());
                  }}
                >
                  Reopen
                </GhostButton>
              ) : (
                <>
                  <GhostButton
                    icon="check"
                    onClick={() => {
                      markFlip();
                      void actions.settle(selectedThreadKeys).then(() => clearSelection());
                    }}
                  >
                    Settle
                  </GhostButton>
                  <GhostButton
                    icon="clock"
                    onClick={() => {
                      markFlip();
                      void actions
                        .snooze(selectedThreadKeys, nextSnoozeIso())
                        .then(() => clearSelection());
                    }}
                  >
                    Snooze
                  </GhostButton>
                </>
              )}
              {selectedRunning ? (
                <GhostButton
                  icon="minus"
                  onClick={() => {
                    markFlip();
                    void actions.stop(selectedThreadKeys).then(() => clearSelection());
                  }}
                >
                  Stop
                </GhostButton>
              ) : null}
              <button
                type="button"
                className="mission-ctl"
                aria-label="Clear selection"
                onClick={() => clearSelection()}
              >
                <MissionIcon name="x" />
              </button>
            </div>
          )}
        </div>
      ) : null}

      <MissionMenu
        open={machineOpen}
        anchor={machineAnchor}
        items={machineItems}
        onClose={() => setMachineOpen(false)}
        width={260}
        end
      />
      <MissionMenu
        open={groupOpen}
        anchor={groupAnchor}
        items={groupItems}
        onClose={() => setGroupOpen(false)}
        width={180}
        end
      />
      {harnessPresence.value !== null ? (
        <HarnessPanel
          harnesses={mode === "fixture" ? instances : harnesses}
          rect={harnessPresence.value}
          leaving={harnessPresence.leaving}
          onClose={() => {
            setHarnessPanel(null);
            manageHarnessesRef.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}
    </section>
  );
}
