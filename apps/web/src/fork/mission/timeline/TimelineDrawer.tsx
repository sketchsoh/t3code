/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { motionMs, prefersReducedMotion } from "../motion";
import type { LegendListRef } from "@legendapp/list/react";
import type { MessageId } from "@t3tools/contracts";
import type { MessagesTimelineRow } from "../../../components/chat/MessagesTimeline.logic";
import { useState, type RefObject } from "react";

import { elapsedClockLabel } from "../model";
import { isMistActive, maskMistText } from "../mist";
import {
  useMissionActions,
  useMissionEvents,
  useMissionHarnesses,
  useMissionMode,
  useMissionThread,
  useMissionThreads,
  type MissionEvent,
} from "../source";
import { useMissionStore } from "../stores";
import { observeResize } from "~/lib/observeResize";
import { useProjects } from "../../../state/entities";
import { GhostButton, MissionButton, MissionIcon, MissionMenu, type MissionMenuItem } from "../ui";
import { missionSwap } from "../zoom";
import { useDrawer } from "./useDrawer";
import "./timeline.css";

const turnTimeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});
const turnDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

function eventTimeLabel(event: MissionEvent, start: number | null): string {
  if (event.at === null || start === null) return "";
  return elapsedClockLabel(event.at, start);
}

const TURN_PAGE = 40;

interface Props {
  threadKey: string | null;
  list?: RefObject<LegendListRef | null>;
  history?: { hasMoreHistory: boolean; loading: boolean; onLoadEarlier: () => void } | undefined;
  rewind?: (count: number, id: MessageId) => void;
}
function findRow(list: LegendListRef | null | undefined, event: MissionEvent) {
  const rows = list?.getState().data as readonly MessagesTimelineRow[] | undefined;
  const exact = rows?.find((row) => {
    if (row.kind === "work" || row.kind === "work-live")
      return row.groupedEntries.some((entry) => entry.projectedItem?.item.id === event.id);
    return (
      (row.kind === "event" || row.kind === "message") && row.projectedItem?.item.id === event.id
    );
  });
  return exact ?? rows?.find((row) => row.kind === "message" && row.message.id === event.messageId);
}
function glide(instant: boolean): ScrollBehavior {
  return instant || prefersReducedMotion() ? "instant" : "smooth";
}
/** Nearby rows scroll. Far ones would race past hundreds of messages, so the list fades in there. */
function showRow(list: LegendListRef, index: number) {
  const { start, end } = list.getState();
  const near = index >= start - 8 && index <= end + 8;
  const animated = near && glide(false) === "smooth";
  void list.scrollToIndex({ index, animated });
  if (near || glide(false) === "instant") return;
  list
    .getScrollableNode()
    ?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motionMs(200), easing: "ease-out" });
}
/** Scrolls only the track. scrollIntoView would also move the clipped chat panes around it. */
function keepInView(node: HTMLElement | null) {
  const scroller = node?.closest<HTMLElement>(".mission-timeline-scroll");
  if (!node || !scroller) return;
  place(node, scroller);
  // Opening a rail narrows the track, which would leave the chosen prompt cut off.
  let width = scroller.clientWidth;
  return observeResize(scroller, () => {
    if (scroller.clientWidth === width) return;
    width = scroller.clientWidth;
    place(node, scroller, true);
  });
}
function place(node: HTMLElement, scroller: HTMLElement, instant = false) {
  const start = node.offsetLeft - 24;
  const end = node.offsetLeft + node.offsetWidth + 24;
  const left =
    start < scroller.scrollLeft
      ? start
      : end > scroller.scrollLeft + scroller.clientWidth
        ? end - scroller.clientWidth
        : null;
  const first = scroller.dataset.placed === undefined;
  scroller.dataset.placed = "";
  if (left !== null) scroller.scrollTo({ left, behavior: glide(first || instant) });
}

interface Step {
  readonly event: MissionEvent;
  readonly text: string;
  readonly count: number;
}
interface Turn {
  readonly head: MissionEvent;
  readonly title: string;
  readonly steps: readonly Step[];
}

function useScratchThread(threadKey: string): boolean {
  const thread = useMissionThread(threadKey);
  return useProjects().some(
    (project) =>
      project.isScratch === true &&
      project.id === thread?.project?.id &&
      project.environmentId === thread.environmentId,
  );
}

function stepText(event: MissionEvent): string {
  if (event.icon === "pencil") return event.detail.split("/").at(-1) || event.label;
  if (event.icon === "triangle-alert" || event.icon === "circle-check")
    return event.detail.split("\n")[0]?.slice(0, 80) || event.label;
  return event.label;
}

/** One column per prompt. A checkpoint marks the end of every turn, so only a failed one is shown. */
function groupTurns(events: readonly MissionEvent[], everyEvent: boolean): readonly Turn[] {
  const turns: { head: MissionEvent; title: string; steps: Step[] }[] = [];
  let stepIndexByKey = new Map<string, number>();
  for (const event of events) {
    const prompt = event.icon === "message-square";
    const last = turns.at(-1);
    if (prompt || everyEvent || last === undefined) {
      turns.push({
        head: event,
        title: everyEvent
          ? event.label
          : prompt
            ? event.detail
                .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
                .slice(0, 240)
                .trim() || "Prompt without text"
            : "Before the loaded messages",
        steps: [],
      });
      stepIndexByKey = new Map<string, number>();
      if (prompt || everyEvent) continue;
    }
    if (event.checkpointId !== null && event.tone !== "bad") continue;
    const steps = turns.at(-1)?.steps;
    if (steps === undefined) continue;
    const text = stepText(event);
    const key = `${event.label}\0${text}`;
    const same = stepIndexByKey.get(key);
    const earlier = same === undefined ? undefined : steps[same];
    if (earlier !== undefined && same !== undefined) {
      steps[same] = { ...earlier, event, count: earlier.count + 1 };
    } else {
      stepIndexByKey.set(key, steps.length);
      steps.push({ event, text, count: 1 });
    }
  }
  return turns;
}

function turnTime(at: number | null, todayStr: string): string {
  if (at === null) return "Not reported";
  const date = new Date(at);
  const time = turnTimeFormatter.format(date);
  return date.toDateString() === todayStr ? time : `${turnDateFormatter.format(date)}, ${time}`;
}

export function TimelineDrawer(props: Props) {
  const { present, exiting } = useDrawer(props.threadKey, "timeline");
  if (!present || !props.threadKey) return null;
  return <Drawer key={props.threadKey} {...props} threadKey={props.threadKey} exiting={exiting} />;
}
function Drawer({
  threadKey,
  list,
  history,
  rewind,
  exiting,
}: Props & { threadKey: string; exiting: boolean | undefined }) {
  const actions = useMissionActions();
  const fixture = useMissionMode() === "fixture";
  const thread = useMissionThread(threadKey);
  const threads = useMissionThreads();
  const harnesses = useMissionHarnesses();
  const blindByRace = useMissionStore((state) => state.race.blindByRace);
  const raceRuns =
    thread?.raceId !== null && thread?.raceId !== undefined
      ? [...threads.values()].filter((candidate) => candidate.raceId === thread.raceId)
      : [];
  const mist =
    thread?.raceId !== null &&
    thread?.raceId !== undefined &&
    isMistActive(thread.raceId, raceRuns, blindByRace);
  const mask = (text: string) => (mist ? maskMistText(text, raceRuns, harnesses, "Run") : text);
  const all = useMissionEvents(threadKey, true);
  const [limit, setLimit] = useState(TURN_PAGE);
  const allTurns = groupTurns(all, fixture);
  const turns = allTurns.slice(-limit);
  const events = turns.flatMap((turn) => [turn.head, ...turn.steps.map((step) => step.event)]);
  const start = events.find((item) => item.at !== null)?.at ?? null;
  const [todayStr] = useState(() => new Date().toDateString());
  const scratch = useScratchThread(threadKey);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [diff, setDiff] = useState<string | null>(null);
  const [restoreAnchor, setRestoreAnchor] = useState<HTMLElement | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [rewindAnchor, setRewindAnchor] = useState<HTMLElement | null>(null);
  const [rewindTarget, setRewindTarget] = useState<{
    readonly turnCount: number;
    readonly messageId: MessageId;
  } | null>(null);
  const index = turns.findIndex(
    (turn) => turn.head.id === selected || turn.steps.some((step) => step.event.id === selected),
  );
  const activeIndex = index >= 0 ? index : fixture ? 4 : Math.max(0, turns.length - 1);
  const activeTurn = turns[activeIndex];
  const active = events.find((event) => event.id === selected) ?? activeTurn?.head;
  const restoreItems: readonly MissionMenuItem[] = [
    {
      key: "head",
      header: active
        ? `Put files back to ${eventTimeLabel(active, start)}. The conversation stays.`
        : "No checkpoint selected.",
    },
    {
      key: "restore",
      label: "Restore files",
      icon: "undo-2",
      disabled: active === undefined || !active.restorable || active.checkpointId === null,
      onSelect: () => {
        if (active?.checkpointId !== null && active?.checkpointId !== undefined) {
          void actions.restoreCheckpoint({
            key: threadKey,
            checkpointId: active.checkpointId,
            files: true,
          });
        }
      },
    },
    {
      key: "keep",
      label: "Keep files as they are",
      icon: "x",
      onSelect: () => {},
    },
  ];
  const rewindItems: readonly MissionMenuItem[] = [
    {
      key: "head",
      header:
        "Rewind the conversation to before this prompt. Later messages are removed. Next, choose whether to keep or revert files.",
    },
    {
      key: "rewind",
      label: "Continue to rewind",
      icon: "history",
      onSelect: () => {
        if (!rewind || !rewindTarget) return;
        rewind(rewindTarget.turnCount, rewindTarget.messageId);
      },
    },
    {
      key: "cancel",
      label: "Keep conversation",
      icon: "x",
      onSelect: () => {},
    },
  ];
  const select = (point: MissionEvent | undefined) => {
    if (!point) return;
    setSelected(point.id);
    setNotice(null);
    const target = list?.current;
    const row = findRow(target, point);
    if (target && row) showRow(target, target.getState().data.indexOf(row));
    else if (!fixture) setNotice("This event is outside the loaded conversation.");
  };
  const step = (delta: number) =>
    select(turns[Math.max(0, Math.min(turns.length - 1, activeIndex + delta))]?.head);
  const branchRunId =
    active?.runId ?? activeTurn?.steps.find((item) => item.event.runId !== null)?.event.runId;
  const hasOlder = allTurns.length > limit || history?.hasMoreHistory === true;
  return (
    <aside
      className="mission-scope mission-root mission-drawer"
      aria-label="Timeline"
      data-exiting={exiting}
      inert={exiting}
    >
      <div className="mission-drawer-shell mission-timeline-shell">
        <div className="mission-dh">
          <h3>Timeline</h3>
          <span className="n" role="status">
            {notice ?? (fixture && active ? mask(active.detail) : null)}
          </span>
          {scratch ? null : (
            <GhostButton
              icon="file-diff"
              disabled={!active}
              aria-pressed={diff !== null}
              onClick={() => {
                if (diff !== null) {
                  missionSwap(
                    () => setDiff(null),
                    ".mission-timeline-diff, .mission-timeline-scroll",
                  );
                  return;
                }
                if (!active) return;
                void actions.timelineDiff(threadKey, active.id).then((result) => {
                  missionSwap(
                    () => setDiff(result.error ?? result.message),
                    ".mission-timeline-diff, .mission-timeline-scroll",
                  );
                });
              }}
            >
              Changes since
            </GhostButton>
          )}
          {fixture ? (
            <GhostButton
              icon="undo-2"
              disabled={!active?.restorable}
              aria-expanded={restoreOpen}
              onClick={(event) => {
                setRestoreAnchor(event.currentTarget);
                setRestoreOpen(!restoreOpen);
              }}
            >
              Restore files
            </GhostButton>
          ) : (
            <GhostButton
              icon="history"
              disabled={!activeTurn}
              aria-expanded={rewindTarget !== null}
              onClick={(event) => {
                const row = activeTurn ? findRow(list?.current, activeTurn.head) : undefined;
                if (!rewind || row?.kind !== "message" || row.revertTurnCount === undefined) {
                  setRewindTarget(null);
                  setNotice("This prompt cannot be rewound. Choose a loaded one.");
                  return;
                }
                setNotice(null);
                setRewindAnchor(event.currentTarget);
                setRewindTarget({
                  turnCount: row.revertTurnCount,
                  messageId: row.message.id,
                });
              }}
            >
              {scratch ? "Rewind conversation" : "Rewind conversation and files"}
            </GhostButton>
          )}
          {scratch ? null : (
            <MissionButton
              variant="secondary"
              icon="git-branch"
              disabled={!branchRunId || (fixture && !active?.restorable)}
              onClick={() => {
                if (!branchRunId) return;
                setNotice(null);
                void actions
                  .branchFrom({
                    key: threadKey,
                    runId: branchRunId,
                  })
                  .then((result) => setNotice(result.error));
              }}
            >
              Branch from here
            </MissionButton>
          )}
        </div>
        {diff !== null ? (
          <pre
            className="mission-timeline-diff"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Escape")
                missionSwap(
                  () => setDiff(null),
                  ".mission-timeline-diff, .mission-timeline-scroll",
                );
            }}
          >
            {diff}
          </pre>
        ) : (
          <>
            {turns.length === 0 ? (
              <p className="mission-muted mission-timeline-empty">No prompts yet.</p>
            ) : (
              <div
                className="mission-timeline-scroll"
                onWheel={(event) => {
                  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
                  event.currentTarget.scrollLeft +=
                    event.deltaMode === WheelEvent.DOM_DELTA_LINE
                      ? event.deltaY * 32
                      : event.deltaY;
                }}
              >
                {!fixture && hasOlder ? (
                  <button
                    type="button"
                    className="mission-timeline-older"
                    disabled={history?.loading}
                    onClick={() => {
                      if (allTurns.length <= limit) history?.onLoadEarlier();
                      setLimit(limit + TURN_PAGE);
                    }}
                  >
                    {history?.loading ? "Loading" : "Load older"}
                  </button>
                ) : null}
                <div
                  className="mission-timeline-track"
                  role="slider"
                  tabIndex={0}
                  aria-label="Timeline"
                  aria-valuemin={1}
                  aria-valuemax={Math.max(1, turns.length)}
                  aria-valuenow={activeIndex + 1}
                  aria-valuetext={activeTurn ? mask(activeTurn.title) : ""}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                    event.preventDefault();
                    event.stopPropagation();
                    step(event.key === "ArrowLeft" ? -1 : 1);
                  }}
                >
                  {turns.map((turn, turnIndex) => (
                    <button
                      key={turn.head.id}
                      ref={turnIndex === activeIndex ? keepInView : undefined}
                      type="button"
                      tabIndex={-1}
                      aria-pressed={turnIndex === activeIndex}
                      className={turnIndex > activeIndex ? "mission-timeline-future" : ""}
                      data-bad={
                        turn.head.tone === "bad" ||
                        turn.steps.some((item) => item.event.tone === "bad") ||
                        undefined
                      }
                      onClick={() => select(turn.head)}
                    >
                      <u />
                      <i>
                        {fixture
                          ? eventTimeLabel(turn.head, start)
                          : turnTime(turn.head.at, todayStr)}
                      </i>
                      <b>{mask(turn.title)}</b>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {activeTurn && !fixture ? (
              <div
                key={activeTurn.head.id}
                className="mission-timeline-steps"
                aria-label="What happened after this prompt"
              >
                {activeTurn.steps.length === 0 ? (
                  <span>No edits or failures after this prompt.</span>
                ) : (
                  activeTurn.steps.map((item) => (
                    <button
                      key={item.event.id}
                      type="button"
                      aria-pressed={item.event.id === active?.id}
                      className={item.event.tone === "bad" ? "mission-timeline-bad" : ""}
                      onClick={() => select(item.event)}
                    >
                      <MissionIcon name={item.event.icon} className="mission-icon-small" />
                      <span>{mask(item.text)}</span>
                      {item.count > 1 ? <small>{item.count}</small> : null}
                    </button>
                  ))
                )}
              </div>
            ) : null}
          </>
        )}
      </div>
      <MissionMenu
        open={fixture && restoreOpen}
        anchor={restoreAnchor}
        items={restoreItems}
        onClose={() => setRestoreOpen(false)}
        width={290}
        up
      />
      <MissionMenu
        open={!fixture && rewindTarget !== null}
        anchor={rewindAnchor}
        items={rewindItems}
        onClose={() => setRewindTarget(null)}
        width={320}
        up
      />
    </aside>
  );
}
