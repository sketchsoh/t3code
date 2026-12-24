/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { exitMs } from "../motion";
import { useRouter } from "@tanstack/react-router";
import { ensureLocalApi } from "~/localApi";
import * as Option from "effect/Option";
import { create } from "zustand";
import { useState, useEffect, useEffectEvent, useRef, type ReactNode } from "react";

import type { MissionThread } from "../model";
import { canSettleReviewThread } from "../liveCore";
import { withoutBrief } from "../../cabins/cabins";
import { isMistActive, maskMistText, orderRaceRuns, raceRunName } from "../mist";
import { missionSwap } from "../zoom";
import { canShowDocument, ReviewDocument } from "./ReviewDocument";
import {
  artifactFileKey,
  useMissionActions,
  useMissionArtifactPreview,
  useMissionModelName,
  useMissionArtifacts,
  useMissionFamilies,
  useMissionHarnesses,
  useMissionHistory,
  useMissionMode,
  useMissionSource,
  useMissionThread,
  useMissionThreads,
} from "../source";
import { useMissionStore, type MissionReviewQueueItem } from "../stores";
import {
  GhostButton,
  MissionArtifactPreview,
  MissionButton,
  MissionIcon,
  ProviderMark,
  MissionProjectMark,
} from "../ui";
import "./review.css";

function stripMarkup(markup: string | null | undefined): string {
  if (markup === null || markup === undefined) return "";
  return markup
    .replace(/<h2>.*?<\/h2>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type Pin = { id: number; x: number; y: number; text: string; line?: string | undefined };
type LeavingPin = { leaveId: number; draftKey: string; pin: Pin; index: number };
type Draft = { pins: Pin[]; composer: string };
const emptyPins: Pin[] = [];
const emptyDraft: Draft = { pins: emptyPins, composer: "" };
const useDrafts = create<Record<string, Draft>>(() => ({}));
const REVIEW_EXIT_MS = 135;

function ReviewWipeComparison({
  previousState,
  previewState,
  designWidth,
  designHeight,
  natural,
  leftLabel,
  rightLabel,
}: {
  readonly previousState: ReturnType<typeof useMissionArtifactPreview>;
  readonly previewState: ReturnType<typeof useMissionArtifactPreview>;
  readonly designWidth: number | undefined;
  readonly designHeight: number | undefined;
  readonly natural: boolean;
  readonly leftLabel: string;
  readonly rightLabel: string;
}) {
  const [wipe, setWipe] = useState(50);
  return (
    <div className="mission-review-wipe" style={{ ["--x" as string]: `${wipe}%` }}>
      <div className="mission-review-wipe-layer">
        <MissionArtifactPreview
          state={previousState}
          width={1120}
          height={520}
          designWidth={designWidth}
          designHeight={designHeight}
          fill
          natural={natural}
        />
      </div>
      <div className="mission-review-wipe-layer mission-review-wipe-right">
        <MissionArtifactPreview
          state={previewState}
          width={1120}
          height={520}
          designWidth={designWidth}
          designHeight={designHeight}
          fill
          natural={natural}
        />
      </div>
      <span className="mission-review-wipe-label mission-review-wipe-left-label">{leftLabel}</span>
      <span className="mission-review-wipe-label mission-review-wipe-right-label">
        {rightLabel}
      </span>
      <input
        type="range"
        min={2}
        step={4}
        max={98}
        value={wipe}
        aria-label="Compare versions"
        className="mission-review-wipe-range"
        onChange={(event) => setWipe(Number(event.target.value))}
      />
      <span className="mission-review-wipe-handle" style={{ left: `${wipe}%` }}>
        <MissionIcon name="move-horizontal" />
      </span>
    </div>
  );
}

function ReviewComposer({
  draftKey,
  busy,
  compare,
  readyNoteCount,
  isCode,
  isLink,
  onSend,
}: {
  readonly draftKey: string;
  readonly busy: boolean;
  readonly compare: boolean;
  readonly readyNoteCount: number;
  readonly isCode: boolean;
  readonly isLink: boolean;
  readonly onSend: (extra: string) => void;
}) {
  const composer = useDrafts((state) => state[draftKey]?.composer ?? "");
  const setComposer = (value: string) =>
    useDrafts.setState((state) => ({
      [draftKey]: { ...(state[draftKey] ?? emptyDraft), composer: value },
    }));
  return (
    <div className="mission-review-composer">
      <input
        aria-label="Notes and message"
        placeholder={
          compare
            ? "Compare versions, or write here"
            : readyNoteCount > 0
              ? `${readyNoteCount} note${readyNoteCount === 1 ? "" : "s"} ready. Add more, or press Enter to send`
              : isCode
                ? "Click a line to pin a note, or write here"
                : isLink
                  ? "Write a note about this file"
                  : "Click the piece to pin a note, or write here"
        }
        disabled={busy}
        value={composer}
        onChange={(event) => setComposer(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") event.currentTarget.blur();
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onSend(composer);
          }
        }}
      />
      <button
        type="button"
        className="mission-send"
        disabled={busy || (!composer.trim() && readyNoteCount === 0)}
        aria-label="Send notes"
        onClick={() => onSend(composer)}
      >
        <MissionIcon name="arrow-up" />
      </button>
    </div>
  );
}

function ReviewCollapse<T>({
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
    const timer = window.setTimeout(() => setSnapshot(null), exitMs(REVIEW_EXIT_MS));
    return () => window.clearTimeout(timer);
  }, [open, snapshot]);

  return (
    <div
      className={className ? `mission-review-collapse ${className}` : "mission-review-collapse"}
      data-open={open ? "true" : "false"}
      data-leaving={!open && shown !== null ? "true" : undefined}
      inert={!open || undefined}
      aria-hidden={!open || undefined}
    >
      <div className="mission-review-collapse-clip">
        {shown !== null ? children(shown, open) : null}
      </div>
    </div>
  );
}

/** The text line under the pointer, so a note on code can quote it instead of giving a position. */
function lineAt(event: React.MouseEvent): string | undefined {
  if (!(event.target instanceof Element)) return undefined;
  const line = event.target.closest(".mission-diff pre > span")?.textContent;
  if (line !== undefined) return line?.trim() || undefined;
  if (event.target.closest(".mission-text-preview") === null) return undefined;
  const caret = document.caretPositionFromPoint(event.clientX, event.clientY);
  const text = caret?.offsetNode.textContent;
  if (!caret || !text) return undefined;
  const start = text.lastIndexOf("\n", caret.offset - 1) + 1;
  const end = text.indexOf("\n", caret.offset);
  return text.slice(start, end < 0 ? undefined : end).trim() || undefined;
}

function renderCaption(text: string): React.ReactNode[] {
  const seen = new Map<string, number>();
  const parts = text.split("\u0001");
  const nodes: React.ReactNode[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] ?? "";
    if (i % 2 === 1) {
      const count = (seen.get(part) ?? 0) + 1;
      seen.set(part, count);
      nodes.push(<code key={count > 1 ? `${part}#${count}` : part}>{part}</code>);
    } else {
      nodes.push(part);
    }
  }
  return nodes;
}

function ReviewPin({
  x,
  y,
  index,
  text,
  autoFocus,
  leaving,
  onChange,
  onRemove,
}: {
  readonly x: number;
  readonly y: number;
  readonly index: number;
  readonly text: string;
  readonly autoFocus: boolean;
  readonly leaving?: boolean;
  readonly onChange: (text: string) => void;
  readonly onRemove: () => void;
}) {
  return (
    <span
      className={`mission-pin ${x > 62 ? "mission-pin-left" : ""}`}
      data-leaving={leaving ? "true" : undefined}
      inert={leaving || undefined}
      aria-hidden={leaving || undefined}
      style={{ left: `${x}%`, top: `${y}%` }}
    >
      <b>{index + 1}</b>
      <input
        autoFocus={autoFocus}
        aria-label={`Note ${index + 1}`}
        placeholder="What should change here?"
        value={text}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter")
            document.querySelector<HTMLInputElement>(".mission-review-composer input")?.focus();
          if (event.key === "Escape") {
            if (!text) onRemove();
            event.currentTarget.blur();
          }
        }}
      />
      <button
        type="button"
        className="mission-ctl"
        aria-label={`Remove note ${index + 1}`}
        onClick={(event) => {
          event.stopPropagation();
          onRemove();
        }}
      >
        <MissionIcon name="x" />
      </button>
    </span>
  );
}

export function MissionReview() {
  const router = useRouter();
  const source = useMissionSource();
  const families = useMissionFamilies();
  const threads = useMissionThreads();
  const harnesses = useMissionHarnesses();
  const actions = useMissionActions();
  const mode = useMissionMode();
  const supplied = useMissionStore((state) => state.review.queue);
  const queueIndex = useMissionStore((state) => state.review.index);
  const browse = useMissionStore((state) => state.review.browse === true);
  const blindByRace = useMissionStore((state) => state.race.blindByRace);
  const queue: readonly MissionReviewQueueItem[] = supplied.length
    ? supplied
    : families
        .filter((f) => f.bucket === "res")
        .map((f) => ({ threadKey: f.front, artifactIndex: 0 }));
  const [version, setVersion] = useState<number | null>(null);
  const [compare, setCompare] = useState(false);
  const [focusPinKey, setFocusPinKey] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [leavingPins, setLeavingPins] = useState<readonly LeavingPin[]>([]);
  const nextLeaveIdRef = useRef(0);
  const leaveTimersRef = useRef(new Map<number, number>());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears pending pin exit timers on unmount
  useEffect(() => {
    const timers = leaveTimersRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);
  const currentQueueItem =
    queue.length > 0 ? queue[Math.min(queueIndex, queue.length - 1)] : undefined;
  const threadKey = currentQueueItem?.threadKey ?? null;
  const thread: MissionThread | null = useMissionThread(threadKey);
  const artifacts = useMissionArtifacts(threadKey, true, browse);
  const history = useMissionHistory(threadKey);
  const fileKey = currentQueueItem?.fileKey;
  const artifactIndex =
    fileKey === undefined
      ? Math.min(currentQueueItem?.artifactIndex ?? 0, Math.max(0, artifacts.length - 1))
      : artifacts.findIndex((candidate) => artifactFileKey(candidate) === fileKey);
  const artifact = artifacts[artifactIndex];
  const versionCount = artifact?.versions.length ?? 0;
  const activeVersion =
    version === null || version >= versionCount ? Math.max(0, versionCount - 1) : version;
  const target = artifact ?? {
    id: "none",
    threadKey: threadKey ?? "",
    name: "",
    kind: "image" as const,
    createdAt: null,
    runId: null,
    messageId: null,
    url: null,
    width: 0,
    height: 0,
    versions: [],
  };
  const previousVersion = Math.max(0, Math.min(activeVersion, versionCount - 2));
  const currentVersionIndex = compare ? versionCount - 1 : activeVersion;
  const harnessLabel = useMissionModelName(thread);
  const previewState = useMissionArtifactPreview(
    target,
    currentVersionIndex,
    artifact !== undefined,
  );
  const previousState = useMissionArtifactPreview(
    target,
    previousVersion,
    artifact !== undefined && compare,
  );

  const draftKey = JSON.stringify([
    mode,
    threadKey,
    artifact && artifactFileKey(artifact),
    artifact?.versions[activeVersion]?.id,
  ]);
  const previewImageKey = JSON.stringify([
    mode,
    threadKey,
    artifact?.id,
    artifact?.versions[currentVersionIndex]?.id,
  ]);
  const previousImageKey = JSON.stringify([
    mode,
    threadKey,
    artifact?.id,
    artifact?.versions[previousVersion]?.id,
  ]);
  const pins = useDrafts((state) => state[draftKey]?.pins ?? emptyPins);
  const setPins = (change: (pins: Pin[]) => Pin[]) =>
    useDrafts.setState((state) => {
      const current = state[draftKey] ?? emptyDraft;
      return { [draftKey]: { ...current, pins: change(current.pins) } };
    });
  const schedulePinLeave = (pin: Pin, index: number) => {
    const leaveId = ++nextLeaveIdRef.current;
    setLeavingPins((current) => [
      ...current.filter((item) => !(item.draftKey === draftKey && item.pin.id === pin.id)),
      { leaveId, draftKey, pin, index },
    ]);
    const delay = exitMs(REVIEW_EXIT_MS);
    const timer = window.setTimeout(() => {
      leaveTimersRef.current.delete(leaveId);
      setLeavingPins((current) => current.filter((item) => item.leaveId !== leaveId));
    }, delay);
    leaveTimersRef.current.set(leaveId, timer);
  };
  const visibleLeavingPins = leavingPins.filter((item) => item.draftKey === draftKey);
  const displayPins: (
    | { readonly kind: "active"; readonly pin: Pin; readonly index: number }
    | { readonly kind: "leaving"; readonly item: LeavingPin }
  )[] = pins.map((pin, index) => ({ kind: "active" as const, pin, index }));
  const sortedLeavingPins = [...visibleLeavingPins].toSorted((a, b) => a.index - b.index);
  let pinInserted = 0;
  for (const item of sortedLeavingPins) {
    const pos = Math.min(displayPins.length, item.index + pinInserted);
    displayPins.splice(pos, 0, { kind: "leaving", item });
    pinInserted += 1;
  }
  const exit = () => {
    useMissionStore.getState().closeReview();
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: "/mission" });
  };
  const goRelative = (delta: number) => {
    if (queue.length < 2 || busy) return;
    missionSwap(() => {
      setFocusPinKey(null);
      setVersion(null);
      setCompare(false);
      setError("");
      setLeavingPins([]);
      useMissionStore
        .getState()
        .openReview(queue, (queueIndex + delta + queue.length) % queue.length, browse);
    }, ".mission-review-piece");
  };
  /** A result can hold several files. This steps through them without leaving the result. */
  const goFile = (delta: number) => {
    if (artifacts.length < 2 || busy || currentQueueItem === undefined) return;
    const next = (artifactIndex + delta + artifacts.length) % artifacts.length;
    const file = artifacts[next];
    if (file === undefined) return;
    missionSwap(() => {
      setFocusPinKey(null);
      setVersion(null);
      setCompare(false);
      setError("");
      setLeavingPins([]);
      useMissionStore.getState().openReview(
        queue.map((item, index) =>
          index === Math.min(queueIndex, queue.length - 1)
            ? { ...item, artifactIndex: next, fileKey: artifactFileKey(file) }
            : item,
        ),
        queueIndex,
        browse,
      );
    }, ".mission-review-piece");
  };
  const onReviewKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (
      e.defaultPrevented ||
      (e.target instanceof HTMLInputElement && (e.target.type !== "range" || e.key !== "Escape")) ||
      e.target instanceof HTMLTextAreaElement ||
      (e.target instanceof HTMLElement && e.target.isContentEditable) ||
      e.altKey ||
      e.metaKey ||
      e.ctrlKey
    )
      return;
    if (e.key === "Escape") exit();
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
      (queue.length > 1 ? goRelative : goFile)(e.key === "ArrowLeft" ? -1 : 1);
    else if (e.key === "s" && thread?.state === "done" && !browse) {
      document
        .querySelector<HTMLButtonElement>(".mission-review-brief-actions .mission-btn")
        ?.click();
    } else return;
    e.preventDefault();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- review shortcuts also work when focus is outside the stage
  useEffect(() => {
    window.addEventListener("keydown", onReviewKeyDown);
    return () => window.removeEventListener("keydown", onReviewKeyDown);
  }, []);
  const finish = async (
    operation: ReturnType<typeof actions.message>,
    sent = false,
    sentDraft?: Draft,
  ) => {
    setBusy(true);
    const result = await operation.catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      setError(result?.error ?? result?.message ?? "Action failed");
      return;
    }
    if (sent && sentDraft !== undefined && useDrafts.getState()[draftKey] === sentDraft)
      useDrafts.setState({ [draftKey]: emptyDraft });
    if (useMissionStore.getState().review.queue !== supplied || browse) return;
    if (queue.length <= 1) return exit();
    const next = queue.filter((_, i) => i !== queueIndex);
    missionSwap(() => {
      setFocusPinKey(null);
      setVersion(null);
      setCompare(false);
      setError("");
      setLeavingPins([]);
      useMissionStore.getState().openReview(next, queueIndex % next.length);
    }, ".mission-review-piece");
  };
  const raceRuns =
    thread?.raceId !== null && thread?.raceId !== undefined
      ? orderRaceRuns(
          [...threads.values()].filter((candidate) => candidate.raceId === thread.raceId),
          thread.raceId,
        )
      : [];
  const mist =
    thread?.raceId !== null &&
    thread?.raceId !== undefined &&
    isMistActive(thread.raceId, raceRuns, blindByRace);
  const runIndex =
    mist && thread !== null ? raceRuns.findIndex((candidate) => candidate.key === thread.key) : -1;
  const displayThreadTitle =
    thread === null
      ? ""
      : mist
        ? maskMistText(thread.title, raceRuns, harnesses, "Run")
        : thread.title;
  const displayHarnessLabel =
    mist && runIndex >= 0 ? raceRunName(runIndex) : mist ? "Hidden" : harnessLabel;
  const settleCheck = canSettleReviewThread(thread, browse);
  const settleCurrent = () => {
    if (busy || thread === null) return;
    const liveCheck = canSettleReviewThread(source.getThread(thread.key), browse);
    if (!liveCheck.ok) {
      setError(liveCheck.reason);
      return;
    }
    setError("");
    void finish(actions.settle([thread.key]));
  };
  if (thread === null || artifact === undefined) {
    const loading =
      mode === "live" &&
      thread !== null &&
      history !== null &&
      Option.isNone(history.data) &&
      Option.isNone(history.error);
    return (
      <section className="mission-scope mission-root mission-review" aria-label="Review">
        <header className="mission-review-header mission-hd">
          <GhostButton icon="arrow-left" onClick={exit}>
            Back
          </GhostButton>
        </header>
        <div className="mission-review-empty">
          <h2>{loading ? "Loading" : "Nothing to review"}</h2>
          {thread ? (
            <>
              <p>
                {loading
                  ? `Reading ${displayThreadTitle}.`
                  : artifacts.length > 0
                    ? `That file is no longer in ${displayThreadTitle}.`
                    : `${displayThreadTitle} finished without a file to preview.`}
              </p>
              <ReviewCollapse value={error || null}>
                {(message, active) => (
                  <p className="mission-review-error" role={active ? "alert" : undefined}>
                    {message}
                  </p>
                )}
              </ReviewCollapse>
              <div className="mission-review-empty-actions">
                {!loading && settleCheck.ok ? (
                  <MissionButton variant="primary" icon="check" onClick={settleCurrent}>
                    Looks good
                  </MissionButton>
                ) : null}
                <GhostButton icon="arrow-up-right" onClick={() => void actions.open(thread.key)}>
                  Open thread
                </GhostButton>
                {queue.length > 1 ? (
                  <>
                    <GhostButton icon="chevron-left" onClick={() => goRelative(-1)}>
                      Previous
                    </GhostButton>
                    <GhostButton icon="chevron-right" onClick={() => goRelative(1)}>
                      Next
                    </GhostButton>
                  </>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <p>Nothing is waiting for review right now.</p>
              {queue.length > 1 ? (
                <div className="mission-review-empty-actions">
                  <GhostButton icon="chevron-left" onClick={() => goRelative(-1)}>
                    Previous
                  </GhostButton>
                  <GhostButton icon="chevron-right" onClick={() => goRelative(1)}>
                    Next
                  </GhostButton>
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>
    );
  }

  const readyNotes = pins.filter((p) => p.text.trim());
  const sendNotes = (extra: string) => {
    if (busy || (!extra.trim() && !readyNotes.length)) return;
    const sentDraft = useDrafts.getState()[draftKey];
    const lines = readyNotes.map(({ x, y, text, line }, i) =>
      line
        ? `${i + 1}. On \`${line}\`: ${text.trim()}`
        : `${i + 1}. ${y < 33 ? "top" : y > 66 ? "bottom" : "middle"} ${x < 33 ? "left" : x > 66 ? "right" : "center"} (${Math.round(x)}% from left, ${Math.round(y)}% from top): ${text.trim()}`,
    );
    void finish(
      actions.message(
        thread.key,
        [`Notes on ${artifact.name}, version ${activeVersion + 1}:`, ...lines, extra.trim()]
          .filter(Boolean)
          .join("\n"),
      ),
      true,
      sentDraft,
    );
  };
  const preview = previewState.status === "ready" ? previewState.preview : null;
  const markImageFailed = (imageKey: string) =>
    setFailedImages((current) => {
      if (current.has(imageKey)) return current;
      const next = new Set(current);
      next.add(imageKey);
      return next;
    });
  const resolveDisplayState = (
    state: typeof previewState,
    imageKey: string,
  ): typeof previewState => {
    if (state.status === "ready" && state.preview.type === "link") {
      return {
        status: "unavailable",
        reason: "Open this file to see it.",
      };
    }
    if (failedImages.has(imageKey)) {
      return { status: "unavailable", reason: "The image could not be loaded." };
    }
    return state;
  };
  const download = async () => {
    const url = preview?.type === "image" || preview?.type === "link" ? preview.url : artifact.url;
    const blob = url
      ? await fetch(url)
          .then((r) => (r.ok ? r.blob() : null))
          .catch(() => null)
      : preview?.type === "html"
        ? new Blob([preview.html], { type: "text/html" })
        : preview?.type === "document"
          ? new Blob([[preview.title, ...preview.paragraphs].filter(Boolean).join("\n\n")], {
              type: "text/plain",
            })
          : preview?.type === "text"
            ? new Blob([preview.text], { type: "text/plain" })
            : null;
    if (!blob) {
      setError(
        url
          ? "The file could not be downloaded. Open the thread for the original link."
          : "No downloadable file was supplied for this result.",
      );
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = artifact.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  // A diff is already in the project.
  const downloadable =
    preview !== null && !["diff", "scene", "window", "table"].includes(preview.type);
  // Sandboxed without its origin, so a page an agent wrote cannot reach this app.
  const pageUrl = preview?.type === "link" && artifact.kind === "page" ? preview.url : null;
  const documentUrl =
    preview?.type === "link" && artifact.kind === "document" && canShowDocument(preview.url)
      ? preview.url
      : null;
  const isCode = preview?.type === "diff" || preview?.type === "text";
  const addPin = (x: number, y: number, line?: string) => {
    if (busy) return;
    const current = useDrafts.getState()[draftKey] ?? emptyDraft;
    const maxLeaving = visibleLeavingPins.reduce((max, item) => Math.max(max, item.pin.id), 0);
    const nextId = Math.max(current.pins.at(-1)?.id ?? 0, maxLeaving) + 1;
    setFocusPinKey(draftKey + nextId);
    setPins((list) => [...list.filter((p) => p.text.trim()), { x, y, line, id: nextId, text: "" }]);
  };
  const firstUserPrompt =
    thread.prompt ??
    (history !== null
      ? (Option.getOrNull(history.data)?.messages.find(
          (message) => message.role === "user" && message.text.trim() !== "",
        )?.text ?? null)
      : null);
  const askedText = firstUserPrompt ? withoutBrief(firstUserPrompt).trim() : displayThreadTitle;
  const checkText = thread.title.toLowerCase().includes("tables")
    ? "Can you read the captions and headers easily?"
    : "Does this match what you asked for?";
  const caption = stripMarkup(thread.say?.replaceAll(/<\/?code>/g, "\u0001")) || thread.line || "";

  const displayPreviewState = resolveDisplayState(previewState, previewImageKey);
  const displayPreviousState = resolveDisplayState(previousState, previousImageKey);
  const hasImageMedia =
    (displayPreviewState.status === "ready" && displayPreviewState.preview.type === "image") ||
    (compare &&
      displayPreviousState.status === "ready" &&
      displayPreviousState.preview.type === "image");

  return (
    <section
      className="mission-scope mission-root mission-review"
      data-flow={mode === "live" || undefined}
      aria-label="Review"
    >
      <header className="mission-review-header mission-hd">
        <GhostButton icon="arrow-left" onClick={exit}>
          Back
        </GhostButton>
        <nav aria-label="Breadcrumb">
          {thread.project ? (
            <MissionProjectMark
              project={thread.project}
              environmentId={thread.environmentId}
              size={16}
            />
          ) : null}
          <span>{displayThreadTitle}</span>
          <i>/</i>
          <h2>{artifact.name}</h2>
        </nav>
      </header>
      <div className="mission-review-bar">
        <div className="mission-review-versions">
          {versionCount > 1 ? (
            <>
              <div className="mission-seg" role="group" aria-label="Version">
                {artifact.versions.map((candidate, index) => (
                  <button
                    key={candidate.id}
                    type="button"
                    aria-pressed={!compare && index === activeVersion}
                    onClick={() => {
                      missionSwap(() => {
                        setFocusPinKey(null);
                        setVersion(index);
                        setCompare(false);
                        setLeavingPins([]);
                      }, ".mission-review-piece");
                    }}
                  >
                    Version {index + 1}
                  </button>
                ))}
                {!isCode ? (
                  <button
                    type="button"
                    aria-pressed={compare}
                    onClick={() => {
                      missionSwap(() => {
                        setFocusPinKey(null);
                        setCompare(!compare);
                        setLeavingPins([]);
                      }, ".mission-review-piece");
                    }}
                  >
                    Compare
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
          {!browse && artifacts.length > 1 ? (
            <div className="mission-review-queue mission-review-files">
              <button
                type="button"
                className="mission-ctl"
                aria-label="Previous file"
                onClick={() => goFile(-1)}
              >
                <MissionIcon name="chevron-left" />
              </button>
              <span>
                File {artifactIndex + 1} of {artifacts.length}
              </span>
              <button
                type="button"
                className="mission-ctl"
                aria-label="Next file"
                onClick={() => goFile(1)}
              >
                <MissionIcon name="chevron-right" />
              </button>
            </div>
          ) : null}
        </div>
        {queue.length > 1 ? (
          <div className="mission-review-queue">
            <span>
              {browse ? "" : "Result "}
              {queueIndex + 1} of {queue.length}
            </span>
            <button
              type="button"
              className="mission-ctl"
              aria-label="Previous"
              onClick={() => goRelative(-1)}
            >
              <MissionIcon name="chevron-left" />
            </button>
            <button
              type="button"
              className="mission-ctl"
              aria-label="Next"
              onClick={() => goRelative(1)}
            >
              <MissionIcon name="chevron-right" />
            </button>
          </div>
        ) : null}
      </div>
      {!browse ? (
        <div className="mission-review-brief">
          <div>
            <small>You asked</small>
            <p>{mist ? maskMistText(askedText, raceRuns, harnesses, "Run prompt") : askedText}</p>
          </div>
          <div>
            <small>Check this</small>
            <p>{checkText}</p>
          </div>
          <div className="mission-review-brief-actions">
            <GhostButton
              icon="pencil"
              onClick={() => {
                const input = document.querySelector<HTMLElement>(
                  ".mission-review-composer :is(input,textarea)",
                );
                input?.scrollIntoView({ block: "nearest" });
                input?.focus();
              }}
            >
              Needs changes
            </GhostButton>
            <MissionButton
              variant="primary"
              icon="check"
              disabled={busy || !settleCheck.ok}
              title={settleCheck.ok ? undefined : settleCheck.reason}
              onClick={settleCurrent}
            >
              Looks good
            </MissionButton>
          </div>
          {!settleCheck.ok ? (
            <small className="mission-review-settle-note">{settleCheck.reason}</small>
          ) : null}
        </div>
      ) : null}
      <div className="mission-review-stage">
        <div
          className="mission-review-piece"
          data-flow={mode === "live" || undefined}
          data-media={hasImageMedia ? "image" : undefined}
          onErrorCapture={(e) => {
            if (!(e.target instanceof HTMLImageElement)) return;
            const inPrevious =
              compare &&
              e.target.closest(".mission-review-wipe-layer:not(.mission-review-wipe-right)") !==
                null;
            markImageFailed(inPrevious ? previousImageKey : previewImageKey);
          }}
          style={
            {
              "--dw": artifact.width || 1120,
              "--dh": artifact.height || 520,
            } as React.CSSProperties
          }
          tabIndex={compare ? -1 : 0}
          role="group"
          aria-label="Preview. Press Enter to pin a note in the center."
          onKeyDown={(e) => {
            if (e.target === e.currentTarget && !compare && e.key === "Enter") addPin(50, 50);
          }}
          onClick={(event) => {
            if (compare || busy || (event.target as Element).closest(".mission-pin")) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
            const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
            addPin(x, y, lineAt(event));
          }}
        >
          {compare ? (
            <ReviewWipeComparison
              key={`${threadKey ?? ""}\0${artifact.id}\0${versionCount}`}
              previousState={displayPreviousState}
              previewState={displayPreviewState}
              designWidth={artifact.width || undefined}
              designHeight={artifact.height || undefined}
              natural={mode === "live"}
              leftLabel={`Version ${Math.min(activeVersion + 1, versionCount - 1)}`}
              rightLabel={`Version ${versionCount}`}
            />
          ) : (
            <>
              {documentUrl !== null ? (
                <div className="mission-review-page mission-review-document">
                  <ReviewDocument url={documentUrl} name={artifact.name} />
                </div>
              ) : preview?.type === "link" && artifact.kind === "video" ? (
                <video className="mission-review-video" src={preview.url} controls />
              ) : pageUrl !== null ? (
                <iframe
                  className="mission-review-page"
                  src={pageUrl}
                  aria-label={artifact.name}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <MissionArtifactPreview
                  state={displayPreviewState}
                  width={1120}
                  height={520}
                  designWidth={artifact.width || undefined}
                  designHeight={artifact.height || undefined}
                  fill
                  natural={mode === "live"}
                />
              )}
              {displayPins.map((entry) => {
                if (entry.kind === "leaving") {
                  const { item } = entry;
                  return (
                    <ReviewPin
                      key={draftKey + item.pin.id}
                      x={item.pin.x}
                      y={item.pin.y}
                      index={item.index}
                      text={item.pin.text}
                      autoFocus={false}
                      leaving
                      onChange={() => undefined}
                      onRemove={() => undefined}
                    />
                  );
                }
                const { pin, index } = entry;
                return (
                  <ReviewPin
                    key={draftKey + pin.id}
                    x={pin.x}
                    y={pin.y}
                    index={index}
                    text={pin.text}
                    autoFocus={focusPinKey === draftKey + pin.id}
                    onChange={(text) =>
                      setPins((current) =>
                        current.map((candidate) =>
                          candidate.id === pin.id ? { ...candidate, text } : candidate,
                        ),
                      )
                    }
                    onRemove={() => {
                      schedulePinLeave(pin, index);
                      setPins((current) => current.filter((candidate) => candidate.id !== pin.id));
                    }}
                  />
                );
              })}
            </>
          )}
        </div>
      </div>
      <div className="mission-review-bottom">
        <div className="mission-review-summary">
          <p>{renderCaption(caption)}</p>
          <div className="mission-review-actions">
            {!browse &&
            thread.state === "pr" &&
            (mode === "fixture" || thread.pullRequest?.headSha) ? (
              <MissionButton
                variant="secondary"
                disabled={busy}
                icon="git-merge"
                onClick={() => {
                  void finish(actions.mergePullRequest(thread.key));
                }}
              >
                Merge PR {thread.pullRequest?.number ?? ""}
              </MissionButton>
            ) : null}
            {!browse && thread.state === "race" ? (
              <MissionButton
                variant="secondary"
                disabled={busy}
                icon="trophy"
                onClick={() => {
                  void finish(actions.pickRace(thread.key));
                }}
              >
                Pick this run
              </MissionButton>
            ) : null}
            {preview?.type === "link" ? (
              <MissionButton
                variant="secondary"
                icon="arrow-up-right"
                onClick={() =>
                  void ensureLocalApi()
                    .shell.openExternal(preview.url)
                    .catch(() => setError("The file could not be opened. Download it instead."))
                }
              >
                Open file
              </MissionButton>
            ) : null}
            {downloadable ? (
              <GhostButton icon="arrow-down" onClick={() => void download()}>
                Download
              </GhostButton>
            ) : null}
            <GhostButton icon="arrow-up-right" onClick={() => void actions.open(thread.key)}>
              Open thread
            </GhostButton>
          </div>
        </div>
        <ReviewCollapse value={error || null}>
          {(message, active) => (
            <div className="mission-review-error" role={active ? "alert" : undefined}>
              {message}
            </div>
          )}
        </ReviewCollapse>
        <ReviewComposer
          draftKey={draftKey}
          busy={busy}
          compare={compare}
          readyNoteCount={readyNotes.length}
          isCode={isCode}
          isLink={preview?.type === "link"}
          onSend={sendNotes}
        />
        <div className="mission-review-meta">
          <span>
            <MissionIcon name="folder" className="mission-icon-small" />
            {mode === "fixture" ? "Worktree" : thread.project?.name}
          </span>
          <span>
            {mist ? null : (
              <ProviderMark driverKind={thread.driverKind} label={displayHarnessLabel} size={16} />
            )}
            {displayHarnessLabel}
            {mode === "fixture" ? <MissionIcon name="lock-open" /> : null}
          </span>
          <span>
            {!mist && thread.branch ? (
              <>
                <MissionIcon name="git-branch" className="mission-icon-small" />
                {thread.branch}
              </>
            ) : null}
          </span>
        </div>
      </div>
    </section>
  );
}
