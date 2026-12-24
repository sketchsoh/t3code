/* oxlint-disable t3code/no-untranslated-copy -- fork cabins feature copy */
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  CircleHelpIcon,
  ClockIcon,
  CornerDownRightIcon,
  ImageIcon,
  LayersIcon,
  LoaderCircleIcon,
  MessagesSquareIcon,
} from "lucide-react";
import * as Option from "effect/Option";
import { type ReactNode, useEffectEvent, useLayoutEffect, useRef, useState } from "react";

import { useAssetUrlState } from "../../assets/assetUrls";
import { ExpandedImageDialog } from "../../components/chat/ExpandedImageDialog";
import ChatMarkdown from "../../components/ChatMarkdown";
import { Button } from "../../components/ui/button";
import { Spinner } from "../../components/ui/spinner";
import { toastManager } from "../../components/ui/toast";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { usePanelAnimationSettings } from "../../panelAnimations";
import { createFlipController, type FlipController } from "../mission/flip";
import { GraphPendingCard } from "../mission/graph/GraphPendingCard";
import { agoLabel, type MissionThread } from "../mission/model";
import {
  type MissionArtifact,
  type MissionPendingAsk,
  useMissionActions,
  useMissionArtifactPreview,
  useMissionArtifacts,
  useMissionFamilies,
  useMissionHistory,
  useMissionLatestReplyMarkdown,
  useMissionNow,
  useMissionPending,
  useMissionSource,
  useMissionThread,
  useMissionThreads,
} from "../mission/source";
import { DiffBlock, MissionArtifactPreview, ProviderMark } from "../mission/ui";
import {
  type Board,
  type BoardCard,
  boardCardLine,
  type BoardColumn,
  boardHasCards,
  boardQueue,
  buildBoard,
  extractMarkdownImages,
  type GodMessageImage,
  godMessagePreview,
  isWaitingPlaceholder,
  MAX_RUNNING_JOBS,
  plainFailure,
  START_NOW_TIMEOUT_MS,
  startWaitingJobMessage,
  stepQueue,
  useGodBoardStore,
} from "./board";
import { GODS, type GodId, withoutBrief } from "./cabins";
import { GodFace } from "./GodFace";

const COLUMNS = {
  waiting: ["Waiting", ClockIcon, "text-muted-foreground", "No jobs queued"],
  working: ["Working", LoaderCircleIcon, "text-info-foreground", "Idle"],
  needs: ["Needs you", CircleHelpIcon, "text-warning-foreground", "All clear"],
  ready: ["Ready", CircleCheckIcon, "text-success-foreground", "Nothing to review"],
  done: ["Done", CheckIcon, "text-muted-foreground", "None today"],
} as const satisfies Record<BoardColumn, readonly unknown[]>;
type OpenColumn = BoardColumn;

const COLUMN_PAGE = 20;
const DRAG_TYPE = "application/x-god-card";
const BOARD_COLUMNS_SEARCH: readonly BoardColumn[] = [
  "waiting",
  "working",
  "needs",
  "ready",
  "done",
];

export function useGodBoard(god: GodId): Board {
  return buildBoard(god, useMissionFamilies(), useMissionThreads(), useMissionNow());
}

export function useGodCabinHasCards(god: GodId | null): boolean {
  const families = useMissionFamilies();
  const threads = useMissionThreads();
  const now = useMissionNow();
  return god !== null && boardHasCards(buildBoard(god, families, threads, now));
}

function pictureOf(artifacts: readonly MissionArtifact[]): MissionArtifact | undefined {
  return artifacts.findLast((artifact) => artifact.kind !== "diff");
}

function Picture({ artifact, large = false }: { artifact: MissionArtifact; large?: boolean }) {
  const state = useMissionArtifactPreview(artifact, artifact.versions.length - 1, true);
  return (
    <MissionArtifactPreview
      state={state}
      width={large ? 1120 : 320}
      height={large ? 640 : 180}
      designWidth={artifact.width || undefined}
      designHeight={artifact.height || undefined}
      fill
      natural={large}
    />
  );
}

/** The one question a card can answer in place; anything longer is answered in the open card. */
function quickQuestion(pending: MissionPendingAsk) {
  const [question, ...rest] = pending.questions;
  if (!question || rest.length > 0 || question.multiSelect || question.options.length === 0) {
    return null;
  }
  return question.options.length <= 4 ? question : null;
}

function QuickAnswer({ threadKey, onOpen }: { threadKey: string; onOpen: () => void }) {
  const pending = useMissionPending(threadKey, true);
  const actions = useMissionActions();
  const [sending, setSending] = useState(false);
  if (pending === null) return null;
  const question = pending.kind === "ask" ? quickQuestion(pending) : null;
  if (pending.kind !== "ask" || question === null) {
    return (
      <Button
        type="button"
        size="xs"
        variant="secondary"
        className="mt-2.5 w-full"
        onClick={onOpen}
      >
        Answer
      </Button>
    );
  }
  return (
    <>
      <p className="mt-1 text-xs leading-relaxed text-foreground/85">{question.question}</p>
      <div className="mt-2.5 flex flex-col gap-1.5">
        {question.options.map((option) => (
          <Button
            key={option.label}
            type="button"
            size="xs"
            variant="secondary"
            className="h-auto min-h-6 w-full whitespace-normal"
            disabled={sending}
            onClick={() => {
              setSending(true);
              void actions
                .answer({
                  key: threadKey,
                  requestId: pending.requestId,
                  answers: { [question.id]: option.value ?? option.label },
                })
                .finally(() => setSending(false));
            }}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </>
  );
}

function Card({
  card,
  column,
  chatKey,
  threads,
  onOpen,
}: {
  card: BoardCard;
  column: OpenColumn;
  chatKey: string | null;
  threads: ReadonlyMap<string, MissionThread>;
  onOpen: (card: BoardCard) => void;
}) {
  const thread = useMissionThread(card.key);
  const now = useMissionNow();
  const actions = useMissionActions();
  const { getThread } = useMissionSource();
  const { active: animatePanels, durationMs } = usePanelAnimationSettings();
  const [helpersOpen, setHelpersOpen] = useState(false);
  const starting = useGodBoardStore((state) => state.startingKeys[card.key] !== undefined);
  const markStarting = useGodBoardStore((state) => state.markStarting);
  const clearStarting = useGodBoardStore((state) => state.clearStarting);
  const asks = column === "needs" && thread?.state !== "failed" && card.raceId === null;
  const canStartNow =
    column === "waiting" && thread !== null && isWaitingPlaceholder(thread) && chatKey !== null;
  const line = boardCardLine(thread);
  const transitionStyle = animatePanels
    ? { transitionDuration: `${durationMs}ms` }
    : { transitionDuration: "0ms" };
  return (
    <article
      data-god-card={card.key}
      data-flip-key={card.key}
      data-flip-kind="card"
      data-flip-group={column}
      draggable={column === "ready"}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(card.memberKeys));
        event.dataTransfer.effectAllowed = "move";
      }}
      className={cn(
        "group relative shrink-0 overflow-hidden rounded-xl border border-border/80 bg-card/90 shadow-xs hover:border-foreground/25",
        column === "waiting" && "bg-card/65",
        column === "done" && "bg-card/55 opacity-80",
      )}
    >
      <div className="p-3">
        <h3 className="text-sm leading-snug font-medium text-foreground">
          <button
            type="button"
            className="line-clamp-2 cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
            onClick={() => onOpen(card)}
          >
            {card.title}
          </button>
        </h3>
        {asks ? (
          <div className="relative">
            <QuickAnswer threadKey={card.key} onOpen={() => onOpen(card)} />
          </div>
        ) : line ? (
          <p className="mt-1 line-clamp-3 text-xs leading-relaxed wrap-break-word text-muted-foreground">
            {line}
          </p>
        ) : null}
        <div className="mt-2.5 flex h-5 items-center gap-1.5 text-2xs text-muted-foreground">
          {thread ? (
            <ProviderMark driverKind={thread.driverKind} label={thread.model ?? ""} size={14} />
          ) : null}
          <span className="truncate">{thread?.environmentLabel}</span>
          {card.helperKeys.length > 0 ? (
            <button
              type="button"
              aria-expanded={helpersOpen}
              aria-label={
                card.helperAlert === "failed"
                  ? `${card.helperKeys.length} helpers, one failed`
                  : card.helperAlert === "needs"
                    ? `${card.helperKeys.length} helpers, one needs you`
                    : `${card.helperKeys.length} helpers`
              }
              onClick={() => setHelpersOpen((open) => !open)}
              className={cn(
                "relative z-10 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-2xs tabular-nums hover:bg-foreground/10",
                card.helperAlert === "failed"
                  ? "bg-destructive/15 text-destructive-foreground"
                  : card.helperAlert === "needs"
                    ? "bg-warning/15 text-warning-foreground"
                    : "bg-muted/60 text-muted-foreground",
              )}
            >
              <LayersIcon aria-hidden="true" className="size-3" />
              {card.helperKeys.length}
              {card.helperAlert === "failed"
                ? " failed"
                : card.helperAlert === "needs"
                  ? card.helperKeys.length === 1
                    ? " needs you"
                    : " need you"
                  : ""}
              <ChevronRightIcon
                aria-hidden="true"
                className={cn(
                  "size-3 transition-transform duration-150 motion-reduce:transition-none",
                  helpersOpen && "rotate-90",
                )}
              />
            </button>
          ) : null}
          <div className="relative ml-auto flex shrink-0 items-center">
            <span
              className={cn(
                "tabular-nums",
                column === "ready" && "group-focus-within:opacity-0 group-hover:opacity-0",
                canStartNow && !starting && "group-focus-within:opacity-0 group-hover:opacity-0",
                canStartNow && starting && "opacity-0",
              )}
            >
              {agoLabel(card.since, now)}
            </span>
            {column === "ready" ? (
              <span className="absolute right-0 -mr-1.5 hidden group-focus-within:inline-flex group-hover:inline-flex">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => void actions.settle(card.memberKeys)}
                >
                  Done
                </Button>
              </span>
            ) : canStartNow && starting ? (
              <span
                data-god-starting={card.key}
                className="absolute right-0 z-10 inline-flex items-center gap-1 whitespace-nowrap text-info-foreground"
              >
                <Spinner size="xs" aria-hidden="true" />
                Starting
              </span>
            ) : canStartNow ? (
              <span className="absolute right-0 -mr-1.5 hidden group-focus-within:inline-flex group-hover:inline-flex">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-god-start-now={card.key}
                  onClick={() => {
                    const pressedAt = Date.now();
                    markStarting(card.key, pressedAt);
                    void actions
                      .message(chatKey, startWaitingJobMessage(card, thread))
                      .then((result) => {
                        if (!result.ok) {
                          clearStarting(card.key, pressedAt);
                          toastManager.add({
                            type: "error",
                            title: "Could not start job",
                            ...(result.error ? { description: result.error } : {}),
                          });
                          return;
                        }
                        window.setTimeout(() => {
                          const state = useGodBoardStore.getState();
                          if (state.startingKeys[card.key] !== pressedAt) return;
                          state.clearStarting(card.key, pressedAt);
                          const latest = getThread(card.key);
                          if (latest === null || !isWaitingPlaceholder(latest)) return;
                          toastManager.add({
                            type: "warning",
                            title: "Job is still waiting",
                            description:
                              "The god has not started it yet. You can try Start now again.",
                          });
                        }, START_NOW_TIMEOUT_MS);
                      });
                  }}
                >
                  Start now
                </Button>
              </span>
            ) : null}
          </div>
        </div>
        {card.helperKeys.length > 0 ? (
          <div
            className={cn(
              "relative z-10 grid ease-out motion-reduce:transition-none",
              animatePanels && "transition-[grid-template-rows,opacity]",
              helpersOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
            )}
            style={transitionStyle}
            aria-hidden={!helpersOpen || undefined}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="mt-2 flex flex-col gap-0.5 border-t border-border/50 pt-2">
                {card.helperKeys.map((helperKey) => {
                  const helper = threads.get(helperKey);
                  return (
                    <button
                      key={helperKey}
                      type="button"
                      tabIndex={helpersOpen ? undefined : -1}
                      onClick={() => void actions.open(helperKey)}
                      className="flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-xs text-foreground/85 hover:bg-foreground/8"
                    >
                      <LayersIcon
                        aria-hidden="true"
                        className="size-3 shrink-0 text-muted-foreground"
                      />
                      <span className="min-w-0 flex-1 truncate">{helper?.title ?? helperKey}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function GodDoneToggleButton({ god }: { god: GodId }) {
  const board = useGodBoard(god);
  const actions = useMissionActions();
  const doneOpen = useGodBoardStore((state) => state.doneOpen);
  const setDoneOpen = useGodBoardStore((state) => state.setDoneOpen);
  const pendingDoneLanding = useGodBoardStore((state) => state.pendingDoneLanding[god] ?? 0);
  const [over, setOver] = useState(false);
  const displayedCount = Math.max(0, board.done.length - pendingDoneLanding);
  return (
    <span
      className={cn(
        "inline-flex rounded-md border border-transparent transition-colors duration-150",
        over && "border-success bg-success/15",
      )}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        const keys = event.dataTransfer.getData(DRAG_TYPE);
        if (!keys) return;
        event.preventDefault();
        void actions.settle(JSON.parse(keys) as string[]);
      }}
    >
      <Button
        type="button"
        size="sm"
        variant={doneOpen ? "secondary" : "ghost"}
        aria-pressed={doneOpen}
        data-god-done-toggle={god}
        onClick={() => setDoneOpen(!doneOpen)}
      >
        <CheckIcon aria-hidden="true" className="size-4" />
        Done {displayedCount}
      </Button>
    </span>
  );
}

function Column({
  column,
  cards,
  chatKey,
  threads,
  onOpen,
}: {
  column: OpenColumn;
  cards: readonly BoardCard[];
  chatKey: string | null;
  threads: ReadonlyMap<string, MissionThread>;
  onOpen: (card: BoardCard) => void;
}) {
  const actions = useMissionActions();
  const [shown, setShown] = useState(COLUMN_PAGE);
  const [over, setOver] = useState(false);
  const [label, Icon, tone, emptyText] = COLUMNS[column];
  const active = cards.length > 0;
  const isDone = column === "done";
  return (
    <section
      aria-label={label}
      onDragOver={
        isDone
          ? (event) => {
              if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
              event.preventDefault();
              setOver(true);
            }
          : undefined
      }
      onDragLeave={isDone ? () => setOver(false) : undefined}
      onDrop={
        isDone
          ? (event) => {
              setOver(false);
              const keys = event.dataTransfer.getData(DRAG_TYPE);
              if (!keys) return;
              event.preventDefault();
              void actions.settle(JSON.parse(keys) as string[]);
            }
          : undefined
      }
      className={cn(
        "flex max-h-full min-h-0 min-w-0 flex-col rounded-2xl border p-2.5 shadow-sm backdrop-blur-md transition-colors duration-150",
        active ? "border-foreground/15 bg-card/65" : "border-border/60 bg-card/45",
        isDone && over && "border-success bg-success/15",
      )}
    >
      <header className="flex h-7 shrink-0 items-center gap-2 px-1 text-sm">
        {column === "working" && active ? (
          <span className="inline-flex text-info-foreground">
            <Spinner size="sm" aria-hidden="true" />
          </span>
        ) : (
          <Icon
            aria-hidden="true"
            className={cn("size-4 shrink-0", active ? tone : "text-muted-foreground/60")}
          />
        )}
        <h2
          className={cn(
            "truncate font-medium",
            active ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {label}
        </h2>
        <span
          className={cn(
            "ml-auto rounded-full px-2 py-0.5 text-2xs tabular-nums",
            active ? "bg-foreground/10 text-foreground" : "bg-foreground/5 text-muted-foreground",
          )}
        >
          {column === "working" ? `${cards.length}/${MAX_RUNNING_JOBS}` : cards.length}
        </span>
      </header>
      {active ? (
        <div className="mt-1.5 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto border-t border-border/50 pt-2 [scrollbar-width:none]">
          {cards.slice(0, shown).map((card) => (
            <Card
              key={card.key}
              card={card}
              column={column}
              chatKey={chatKey}
              threads={threads}
              onOpen={onOpen}
            />
          ))}
          {cards.length > shown ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="shrink-0"
              onClick={() => setShown((count) => count + COLUMN_PAGE)}
            >
              Show {Math.min(COLUMN_PAGE, cards.length - shown)} more
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="mt-1.5 rounded-lg bg-foreground/[0.03] px-2.5 py-2 text-xs text-muted-foreground/80">
          {emptyText}
        </p>
      )}
    </section>
  );
}

const TABS = ["Preview", "Changes", "Conversation"] as const;
type Tab = (typeof TABS)[number];

function Diff({ artifact }: { artifact: MissionArtifact }) {
  const state = useMissionArtifactPreview(artifact, artifact.versions.length - 1, true);
  if (state.status === "unavailable") {
    return <p className="p-4 text-sm text-muted-foreground">{state.reason}</p>;
  }
  return state.status === "ready" && state.preview.type === "diff" ? (
    <DiffBlock {...state.preview} />
  ) : null;
}

function HelperStrip({
  helperKeys,
  threads,
  onOpenHelper,
}: {
  helperKeys: readonly string[];
  threads: ReadonlyMap<string, MissionThread>;
  onOpenHelper: (key: string) => void;
}) {
  if (helperKeys.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-border/70 bg-muted/20 px-3 py-1.5 text-xs">
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <LayersIcon aria-hidden="true" className="size-3.5" />
        Helpers ({helperKeys.length})
      </span>
      {helperKeys.map((key) => {
        const helper = threads.get(key);
        const failed = helper?.state === "failed";
        const needs =
          helper?.state === "ask" ||
          helper?.state === "permit" ||
          helper?.state === "plan" ||
          helper?.state === "race";
        return (
          <Button
            key={key}
            type="button"
            size="xs"
            variant={failed || needs ? "secondary" : "ghost"}
            className="max-w-56"
            onClick={() => onOpenHelper(key)}
          >
            <span className="truncate">{helper?.title ?? key}</span>
          </Button>
        );
      })}
    </div>
  );
}

function JobPicture({
  environmentId,
  attachment,
}: {
  environmentId: EnvironmentId;
  attachment: ChatAttachment;
}) {
  const [expanded, setExpanded] = useState(false);
  const asset = useAssetUrlState(environmentId, {
    _tag: "attachment",
    attachmentId: attachment.id,
    fileName: attachment.name,
    mimeType: attachment.mimeType,
  });
  if (attachment.type !== "image" || asset._tag !== "Success") {
    return (
      <span className="rounded-lg border border-border/60 px-2 py-1 text-xs text-muted-foreground">
        {attachment.name}
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        className="cursor-pointer overflow-hidden rounded-lg border border-border/70"
        aria-label={`Open ${attachment.name}`}
        onClick={() => setExpanded(true)}
      >
        <img src={asset.url} alt={attachment.name} className="h-40 max-w-72 object-contain" />
      </button>
      {expanded ? (
        <ExpandedImageDialog
          preview={{ images: [{ src: asset.url, name: attachment.name }], index: 0 }}
          onClose={() => setExpanded(false)}
        />
      ) : null}
    </>
  );
}

function Failure({ error }: { error: string }) {
  const { active: animatePanels, durationMs } = usePanelAnimationSettings();
  const [open, setOpen] = useState(false);
  return (
    <div
      role="alert"
      data-god-card-error=""
      className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5"
    >
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-foreground">{plainFailure(error)}</p>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          Details
          <ChevronRightIcon
            aria-hidden="true"
            className={cn(
              "size-3",
              animatePanels && "transition-transform motion-reduce:transition-none",
              open && "rotate-90",
            )}
          />
        </Button>
      </div>
      <div
        className={cn(
          "grid ease-out motion-reduce:transition-none",
          animatePanels && "transition-[grid-template-rows,opacity]",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
        style={{ transitionDuration: animatePanels ? `${durationMs}ms` : "0ms" }}
        aria-hidden={!open || undefined}
      >
        <div className="min-h-0 overflow-hidden">
          <p className="pt-2 text-xs whitespace-pre-wrap wrap-break-word text-muted-foreground">
            {error}
          </p>
        </div>
      </div>
    </div>
  );
}

function Conversation({ thread, working }: { thread: MissionThread; working: boolean }) {
  const history = useMissionHistory(thread.key);
  const reply = useMissionLatestReplyMarkdown(thread.key);
  const threadRef = parseScopedThreadKey(thread.key) ?? undefined;
  const messages = (history ? Option.getOrNull(history.data) : null)?.messages.filter(
    (message) => message.role === "user" || message.role === "assistant",
  );
  const prompt = thread.prompt ? withoutBrief(thread.prompt) : "";
  return (
    <div className="flex w-full flex-col gap-4 px-5 py-4 text-sm">
      {messages && messages.length > 0 ? (
        messages.map((message) => {
          const mine = message.role === "user";
          const text = mine ? withoutBrief(message.text) : message.text;
          const attachments = message.attachments ?? [];
          if (text.trim() === "" && attachments.length === 0) return null;
          const parsed = mine ? null : extractMarkdownImages(text);
          return (
            <div
              key={message.id}
              data-god-job-message={message.role}
              className={cn(
                "flex min-w-0 flex-col gap-2 text-foreground",
                mine &&
                  "ml-auto max-w-[80%] rounded-2xl border border-border/60 bg-muted/50 px-3.5 py-2.5",
              )}
            >
              {parsed && parsed.images.length > 1 ? (
                <>
                  {parsed.textWithoutImages ? (
                    <ChatMarkdown
                      text={parsed.textWithoutImages}
                      cwd={undefined}
                      threadRef={threadRef}
                    />
                  ) : null}
                  <GodMessageImages images={parsed.images} cwd={undefined} chatKey={thread.key} />
                </>
              ) : text ? (
                <ChatMarkdown text={text} cwd={undefined} threadRef={threadRef} lineBreaks={mine} />
              ) : null}
              {attachments.length > 0 && threadRef ? (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((attachment) => (
                    <JobPicture
                      key={attachment.id}
                      environmentId={threadRef.environmentId}
                      attachment={attachment}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          );
        })
      ) : (
        <>
          {prompt ? (
            <div className="ml-auto max-w-[80%] rounded-2xl border border-border/60 bg-muted/50 px-3.5 py-2.5 text-foreground">
              <ChatMarkdown text={prompt} cwd={undefined} threadRef={threadRef} lineBreaks />
            </div>
          ) : null}
          {reply ? (
            <ChatMarkdown text={reply} cwd={undefined} threadRef={threadRef} />
          ) : thread.state === "failed" && thread.lastError ? null : (
            <p className="text-muted-foreground">{boardCardLine(thread)}</p>
          )}
        </>
      )}
      {thread.state === "failed" && thread.lastError ? <Failure error={thread.lastError} /> : null}
      {working ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex text-info-foreground">
            <Spinner size="sm" aria-hidden="true" />
          </span>
          Working…
        </p>
      ) : null}
    </div>
  );
}

function OpenCard({
  thread,
  card,
  threads,
  queue,
  closing,
  onClosed,
  onOpen,
}: {
  thread: MissionThread;
  card: BoardCard | null;
  threads: ReadonlyMap<string, MissionThread>;
  queue: readonly string[];
  closing: boolean;
  onClosed: () => void;
  onOpen: (key: string | null) => void;
}) {
  const actions = useMissionActions();
  const { active: animatePanels, durationMs } = usePanelAnimationSettings();
  const artifacts = useMissionArtifacts(thread.key, true);
  const pending = useMissionPending(thread.key, true);
  const [picked, setPicked] = useState<Tab | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Follows the newest message until Dern scrolls up.
  const stickRef = useRef(true);
  const lastTopRef = useRef(0);
  const picture = pictureOf(artifacts);
  const diffs = artifacts.filter((artifact) => artifact.kind === "diff");
  const visibleTabs = TABS.filter((label) =>
    label === "Preview" ? picture !== undefined : label === "Changes" ? diffs.length > 0 : true,
  );
  const tab = picked !== null && visibleTabs.includes(picked) ? picked : "Conversation";
  const position = queue.indexOf(thread.key);
  const previous = stepQueue(queue, thread.key, -1);
  const next = stepQueue(queue, thread.key, 1);
  const finished = thread.state === "done" || thread.state === "pr" || thread.state === "stopped";
  const toBottom = () => {
    const node = scrollRef.current;
    if (node && stickRef.current) node.scrollTop = node.scrollHeight;
  };
  const measure = (node: HTMLDivElement | null) => {
    if (!node) return;
    // The scroller is watched too: a footer arriving late shrinks it under the newest message.
    return observeResize([node, node.parentElement!], () => {
      setHeight(node.offsetHeight);
      toBottom();
    });
  };
  const finishClose = useEffectEvent(onClosed);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Plays the panel in and out with the Web Animations API.
  useLayoutEffect(() => {
    const node = sectionRef.current;
    if (!node || !animatePanels) {
      if (closing) finishClose();
      return;
    }
    const shown = { opacity: 1, transform: "translateY(0px) scale(1)" };
    const hidden = { opacity: 0, transform: "translateY(12px) scale(0.98)" };
    const animation = node.animate(closing ? [shown, hidden] : [hidden, shown], {
      duration: durationMs,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: closing ? "forwards" : "none",
    });
    if (closing) animation.addEventListener("finish", () => finishClose(), { once: true });
    return () => animation.cancel();
  }, [animatePanels, closing, durationMs]);
  return (
    <section
      ref={sectionRef}
      data-god-open-card={thread.key}
      className="flex max-h-full min-h-0 origin-top flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/85 shadow-sm backdrop-blur-md"
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-border p-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => onOpen(null)}>
          <ArrowLeftIcon aria-hidden="true" className="size-4" />
          Board
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
          {thread.title}
        </h2>
        {position !== -1 && queue.length > 1 ? (
          <div className="flex shrink-0 items-center text-xs text-muted-foreground tabular-nums">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Previous job"
              disabled={previous === null}
              onClick={() => onOpen(previous)}
            >
              <ChevronLeftIcon className="size-4" />
            </Button>
            {position + 1} of {queue.length}
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Next job"
              disabled={next === null}
              onClick={() => onOpen(next)}
            >
              <ChevronRightIcon className="size-4" />
            </Button>
          </div>
        ) : null}
        {visibleTabs.length > 1 ? (
          <div className="flex shrink-0 gap-1">
            {visibleTabs.map((label) => (
              <Button
                key={label}
                type="button"
                size="sm"
                variant={label === tab ? "secondary" : "ghost"}
                aria-pressed={label === tab}
                onClick={() => {
                  stickRef.current = label === "Conversation";
                  if (scrollRef.current) scrollRef.current.scrollTop = 0;
                  setPicked(label);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        ) : null}
      </header>
      {card && card.helperKeys.length > 0 ? (
        <HelperStrip
          helperKeys={card.helperKeys}
          threads={threads}
          onOpenHelper={(key) => void actions.open(key)}
        />
      ) : null}
      <div
        ref={scrollRef}
        data-god-job-scroll=""
        className="scrollbar-gutter-both min-h-0 shrink overflow-y-auto ease-out motion-reduce:transition-none"
        style={{
          height: height ?? undefined,
          transitionProperty: "height",
          transitionDuration: animatePanels ? `${durationMs}ms` : "0ms",
        }}
        onScroll={(event) => {
          const node = event.currentTarget;
          // Only scrolling up lets go: a late scroll event can see content that has since grown.
          const up = node.scrollTop < lastTopRef.current;
          lastTopRef.current = node.scrollTop;
          if (node.scrollHeight - node.scrollTop - node.clientHeight < 40) {
            stickRef.current = tab === "Conversation";
          } else if (up) {
            stickRef.current = false;
          }
        }}
        onTransitionEnd={toBottom}
      >
        <div ref={measure}>
          {tab === "Preview" && picture ? (
            <div className="h-[60vh]">
              <Picture artifact={picture} large />
            </div>
          ) : tab === "Changes" ? (
            diffs.map((artifact) => <Diff key={artifact.id} artifact={artifact} />)
          ) : (
            <Conversation
              thread={thread}
              working={thread.state === "running" && pending === null}
            />
          )}
        </div>
      </div>
      <footer className="flex shrink-0 items-end gap-2 border-t border-border p-2 empty:hidden">
        <div className="min-w-0 flex-1">
          <GraphPendingCard threadKey={thread.key} />
        </div>
        <Button type="button" variant="ghost" onClick={() => void actions.open(thread.key)}>
          Open thread
        </Button>
        {finished ? (
          <Button
            type="button"
            onClick={() => {
              void actions.settle(thread.key);
              onOpen(next ?? previous);
            }}
          >
            Done
          </Button>
        ) : null}
      </footer>
    </section>
  );
}

function GodMessageImages({
  images,
  cwd,
  chatKey,
}: {
  images: readonly GodMessageImage[];
  cwd: string | undefined;
  chatKey: string | null;
}) {
  if (images.length === 0) return null;
  const threadRef = chatKey ? (parseScopedThreadKey(chatKey) ?? undefined) : undefined;
  const gridClass =
    images.length === 1
      ? "max-w-sm"
      : images.length === 2
        ? "grid max-w-2xl grid-cols-2 gap-2.5"
        : "grid max-w-3xl grid-cols-2 gap-2.5 sm:grid-cols-4";
  return (
    <div data-god-message-images className={cn("mt-2.5", gridClass)}>
      {images.map((image) => (
        <figure
          key={`${image.src}|${image.alt}`}
          className="min-w-0 overflow-hidden rounded-lg border border-border/70 bg-card/50"
        >
          <div className="flex aspect-video items-center justify-center overflow-hidden bg-muted/20 p-1 [&_figure]:m-0 [&_img]:max-h-full [&_img]:w-full [&_img]:object-contain [&_p]:m-0">
            <ChatMarkdown text={`![${image.alt}](${image.src})`} cwd={cwd} threadRef={threadRef} />
          </div>
          {image.alt ? (
            <figcaption className="truncate border-t border-border/50 px-2 py-1 text-2xs text-muted-foreground">
              {image.alt}
            </figcaption>
          ) : null}
        </figure>
      ))}
    </div>
  );
}

function GodMessageBody({
  god,
  chatKey,
  cwd,
  working,
  reply,
}: {
  god: GodId;
  chatKey: string | null;
  cwd: string | undefined;
  working: boolean;
  reply: string | null;
}) {
  const setConversation = useGodBoardStore((state) => state.setConversation);
  const { active: animatePanels, durationMs } = usePanelAnimationSettings();
  const [expanded, setExpanded] = useState(false);
  const [folded, setFolded] = useState(false);
  const threadRef = chatKey ? (parseScopedThreadKey(chatKey) ?? undefined) : undefined;
  const parsed =
    reply !== null ? godMessagePreview(reply) : { preview: "", hasMore: false, images: [] };
  const textToShow =
    expanded || !parsed.hasMore
      ? parsed.hasMore
        ? (reply ?? "")
        : parsed.preview
      : parsed.preview;
  const showImages = !working && parsed.images.length > 0;
  // Hide the empty row until the god is working or has sent a message, so no orphan icon sits on the composer.
  if (!working && !reply) return null;
  const transitionStyle = animatePanels
    ? { transitionDuration: `${durationMs}ms` }
    : { transitionDuration: "0ms" };
  return (
    <div
      data-god-message={god}
      data-god-message-expanded={expanded ? "true" : "false"}
      data-god-message-folded={folded ? "true" : "false"}
      className="mx-auto mt-3 mb-2 flex w-full max-w-(--chat-content-max-width) shrink-0 items-start gap-3"
    >
      <GodFace god={god} size={32} />
      <div className="min-w-0 flex-1 pt-0.5 text-sm">
        {working ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <span className="inline-flex text-info-foreground">
              <Spinner size="md" aria-hidden="true" />
            </span>
            Working on your message
          </p>
        ) : (
          <>
            <div
              className={cn(
                "grid ease-out motion-reduce:transition-none",
                animatePanels && "transition-[grid-template-rows,opacity]",
                folded ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
              )}
              style={transitionStyle}
              aria-hidden={folded || undefined}
            >
              <div className="min-h-0 overflow-hidden">
                <div
                  className={cn(
                    "min-w-0 ease-out motion-reduce:transition-none",
                    animatePanels && "transition-[padding,background-color,border-color]",
                    expanded
                      ? "max-h-[42vh] overflow-y-auto rounded-xl border border-border/70 bg-card/60 px-3.5 py-2.5 pr-2 [scrollbar-width:thin]"
                      : "overflow-hidden",
                  )}
                  style={transitionStyle}
                  aria-live="polite"
                >
                  {textToShow ? (
                    <ChatMarkdown text={textToShow} cwd={cwd} threadRef={threadRef} />
                  ) : null}
                  {showImages ? (
                    <GodMessageImages images={parsed.images} cwd={cwd} chatKey={chatKey} />
                  ) : null}
                </div>
              </div>
            </div>
            {folded ? (
              <p className="truncate text-xs text-muted-foreground">
                {parsed.preview.replace(/\s+/g, " ") || `${parsed.images.length} images`}
              </p>
            ) : null}
          </>
        )}
        <div className="mt-1.5 flex items-center gap-1">
          {!working && folded ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="-ml-2"
              onClick={() => setFolded(false)}
            >
              Show message
            </Button>
          ) : !working && parsed.hasMore ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="-ml-2"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "Show less" : "Show full message"}
            </Button>
          ) : null}
          {!working && !folded && (parsed.preview !== "" || parsed.images.length > 0) ? (
            <Button
              type="button"
              size="xs"
              variant="ghost-muted"
              className={parsed.hasMore ? undefined : "-ml-2"}
              onClick={() => setFolded(true)}
            >
              Hide
            </Button>
          ) : null}
          {!working && folded && parsed.images.length > 0 ? (
            <span className="inline-flex items-center gap-1 px-1.5 text-2xs text-muted-foreground">
              <ImageIcon aria-hidden="true" className="size-3" />
              {parsed.images.length}
            </span>
          ) : null}
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            onClick={() => setConversation(god, true)}
          >
            <MessagesSquareIcon aria-hidden="true" className="size-3.5" />
            Conversation
          </Button>
        </div>
      </div>
    </div>
  );
}

function GodMessage({
  god,
  chatKey,
  cwd,
  working,
}: {
  god: GodId;
  chatKey: string | null;
  cwd: string | undefined;
  working: boolean;
}) {
  const reply = useMissionLatestReplyMarkdown(chatKey);
  // Keying by reply resets folded/expanded automatically whenever a new message arrives.
  return (
    <GodMessageBody
      key={reply ?? "empty"}
      god={god}
      chatKey={chatKey}
      cwd={cwd}
      working={working}
      reply={reply}
    />
  );
}

/** A god's page: its cabin as a board, or one job opened from it, with the god's latest words. */
export function GodBoard({
  god,
  chatKey,
  cwd,
  working,
  bottomInset,
}: {
  god: GodId;
  chatKey: string | null;
  cwd?: string | undefined;
  working: boolean;
  bottomInset: number;
}) {
  const board = useGodBoard(god);
  const threads = useMissionThreads();
  const { active: animatePanels, durationMs } = usePanelAnimationSettings();
  const doneOpen = useGodBoardStore((state) => state.doneOpen);
  const openKey = useGodBoardStore((state) => state.openKey[god] ?? null);
  const open = useGodBoardStore((state) => state.open);
  // A closed job stays mounted until its panel has animated out.
  const [seenKey, setSeenKey] = useState(openKey);
  const [closingKey, setClosingKey] = useState<string | null>(null);
  if (seenKey !== openKey) {
    setSeenKey(openKey);
    setClosingKey(openKey === null && animatePanels ? seenKey : null);
  }
  const thread = useMissionThread(openKey ?? closingKey);
  const actions = useMissionActions();
  const lanesRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const flipRef = useRef<FlipController | null>(null);
  const prevLayoutKeyRef = useRef<string | null>(null);
  const prevDoneKeysRef = useRef<Set<string> | null>(null);
  const cardSnapshotsRef = useRef<Map<string, { rect: DOMRect; title: string }>>(new Map());
  const columns = (Object.keys(COLUMNS) as OpenColumn[]).filter(
    (col) => doneOpen || col !== "done",
  );
  const layoutKey = columns
    .map((col) => `${col}:${board[col].map((card) => card.key).join(",")}`)
    .join("|");
  const doneKeysKey = board.done.map((card) => card.key).join(",");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Run FLIP card transitions and Done-button glide ghosts when board layout changes.
  useLayoutEffect(() => {
    const container = lanesRef.current;
    const overlay = overlayRef.current;
    const nextDoneKeys = new Set(doneKeysKey === "" ? [] : doneKeysKey.split(","));
    const prevDoneKeys = prevDoneKeysRef.current;
    prevDoneKeysRef.current = nextDoneKeys;

    if (!container || !overlay || thread) {
      flipRef.current?.cancel();
      flipRef.current = null;
      prevLayoutKeyRef.current = null;
      cardSnapshotsRef.current.clear();
      return;
    }

    if (prevDoneKeys && !doneOpen && animatePanels && durationMs > 0) {
      const targetEl = document.querySelector<HTMLElement>(`[data-god-done-toggle="${god}"]`);
      if (targetEl) {
        const targetRect = targetEl.getBoundingClientRect();
        const targetX = targetRect.left + targetRect.width / 2;
        const targetY = targetRect.top + targetRect.height / 2;
        for (const key of nextDoneKeys) {
          if (prevDoneKeys.has(key)) continue;
          const snap = cardSnapshotsRef.current.get(key);
          if (!snap) continue;
          const ghost = document.createElement("div");
          ghost.dataset.godDoneGhost = key;
          ghost.className =
            "pointer-events-none fixed z-50 flex items-center truncate rounded-xl border border-border/80 bg-card/90 px-3.5 py-2.5 text-sm font-medium text-foreground shadow-lg backdrop-blur-sm";
          ghost.style.left = `${snap.rect.left}px`;
          ghost.style.top = `${snap.rect.top}px`;
          ghost.style.width = `${snap.rect.width}px`;
          ghost.style.height = `${snap.rect.height}px`;
          ghost.style.transformOrigin = "center center";
          ghost.textContent = snap.title;
          document.body.append(ghost);
          useGodBoardStore.getState().adjustPendingDoneLanding(god, 1);
          const dx = targetX - (snap.rect.left + snap.rect.width / 2);
          const dy = targetY - (snap.rect.top + snap.rect.height / 2);
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            ghost.remove();
            useGodBoardStore.getState().adjustPendingDoneLanding(god, -1);
          };
          const anim = ghost.animate(
            [
              { transform: "translate(0px, 0px) scale(1)", opacity: 1 },
              {
                transform: `translate(${dx}px, ${dy}px) scale(0.18)`,
                opacity: 0.15,
              },
            ],
            {
              duration: durationMs,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              fill: "forwards",
            },
          );
          anim.addEventListener("finish", finish, { once: true });
          anim.addEventListener("cancel", finish, { once: true });
        }
      }
    }

    if (!flipRef.current) {
      flipRef.current = createFlipController(container, overlay);
      flipRef.current.commit("none");
      if (animatePanels) {
        container.animate([{ opacity: 0 }, { opacity: 1 }], { duration: durationMs });
      }
      prevLayoutKeyRef.current = layoutKey;
    } else if (prevLayoutKeyRef.current !== layoutKey) {
      prevLayoutKeyRef.current = layoutKey;
      flipRef.current.commit(animatePanels ? "full" : "none");
    }

    const nextSnapshots = new Map<string, { rect: DOMRect; title: string }>();
    for (const el of container.querySelectorAll<HTMLElement>("[data-god-card]")) {
      const key = el.getAttribute("data-god-card");
      if (!key) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const heading = el.querySelector<HTMLElement>("h3, p, button");
      const title = (heading?.textContent ?? el.textContent ?? "").trim().slice(0, 80);
      nextSnapshots.set(key, { rect, title });
    }
    cardSnapshotsRef.current = nextSnapshots;
  }, [animatePanels, doneKeysKey, doneOpen, durationMs, god, layoutKey, thread]);
  const openCard = (card: BoardCard) =>
    card.raceId === null ? open(god, card.key) : void actions.openRace(card.raceId);
  const shownKey = openKey ?? closingKey;
  const openCardData =
    shownKey === null
      ? null
      : (BOARD_COLUMNS_SEARCH.flatMap((col) => board[col]).find(
          (card) => card.key === shownKey || card.memberKeys.includes(shownKey),
        ) ?? null);
  return (
    <div
      data-god-board={god}
      className="absolute inset-0 z-10 flex flex-col px-5 pt-3"
      style={{ paddingBottom: bottomInset + 12 }}
    >
      {thread ? (
        <div className="mx-auto flex min-h-0 w-full max-w-[1280px] flex-1 flex-col">
          <OpenCard
            key={thread.key}
            thread={thread}
            card={openCardData}
            threads={threads}
            queue={boardQueue(board)}
            closing={openKey === null}
            onClosed={() => setClosingKey(null)}
            onOpen={(key) => open(god, key)}
          />
        </div>
      ) : (
        <div className="relative mx-auto flex min-h-0 w-full max-w-[1880px] flex-1 flex-col">
          <div
            ref={lanesRef}
            className={cn(
              "grid min-h-0 w-full flex-1 items-start gap-3 ease-out motion-reduce:transition-none",
              animatePanels && "transition-[grid-template-columns]",
              doneOpen ? "grid-cols-5" : "grid-cols-4",
            )}
            style={
              animatePanels
                ? { transitionDuration: `${durationMs}ms` }
                : { transitionDuration: "0ms" }
            }
          >
            {columns.map((column) => (
              <Column
                key={column}
                column={column}
                cards={board[column]}
                chatKey={chatKey}
                threads={threads}
                onOpen={openCard}
              />
            ))}
          </div>
          <div ref={overlayRef} className="pointer-events-none absolute inset-0 overflow-visible" />
        </div>
      )}
      {thread ? null : <GodMessage god={god} chatKey={chatKey} cwd={cwd} working={working} />}
    </div>
  );
}

/** One-click target switcher above the composer while a job is open. */
export function GodReplyTarget({ god }: { god: GodId }) {
  const openKey = useGodBoardStore((state) => state.openKey[god] ?? null);
  const conversation = useGodBoardStore((state) => state.conversation[god] === true);
  const replyMode = useGodBoardStore((state) => state.replyMode[god] ?? "job");
  const setConversation = useGodBoardStore((state) => state.setConversation);
  const setReplyMode = useGodBoardStore((state) => state.setReplyMode);
  const thread = useMissionThread(openKey);
  if (conversation) {
    return (
      <div className="flex px-1 pb-1.5">
        <Button type="button" size="xs" variant="ghost" onClick={() => setConversation(god, false)}>
          <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
          Back to the board
        </Button>
      </div>
    );
  }
  if (!thread) return null;
  return (
    <div
      data-god-reply-target={replyMode}
      className="flex flex-wrap items-center gap-1.5 px-1 pb-1.5 text-xs"
    >
      <CornerDownRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="text-muted-foreground">Send to</span>
      <Button
        type="button"
        size="xs"
        variant={replyMode === "job" ? "secondary" : "ghost-muted"}
        aria-pressed={replyMode === "job"}
        className="max-w-72"
        onClick={() => setReplyMode(god, "job")}
      >
        <span className="truncate">{thread.title}</span>
      </Button>
      <Button
        type="button"
        size="xs"
        variant={replyMode === "god" ? "secondary" : "ghost-muted"}
        aria-pressed={replyMode === "god"}
        onClick={() => setReplyMode(god, "god")}
      >
        <GodFace god={god} size={14} />
        {GODS[god].name}
      </Button>
    </div>
  );
}

function PanelGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-2">
      <div className="flex h-5 items-center text-2xs text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

/** The cabin's jobs beside an open one, so another is a click away. */
export function GodBoardPanel({ god }: { god: GodId }) {
  const board = useGodBoard(god);
  const openKey = useGodBoardStore((state) => state.openKey[god] ?? null);
  const open = useGodBoardStore((state) => state.open);
  if (openKey === null) return null;
  return (
    <div className="border-b border-border px-4.75 pt-3 pb-3">
      <h2 className="flex h-6 items-center text-2xs font-semibold tracking-wider text-muted-foreground uppercase">
        Cabin
      </h2>
      {(["needs", "ready", "working", "waiting"] as const).map((column) => {
        const [label, Icon, tone] = COLUMNS[column];
        const cards = board[column].filter((card) => card.raceId === null);
        if (cards.length === 0) return null;
        return (
          <PanelGroup key={column} label={`${label} ${cards.length}`}>
            {cards.slice(0, 5).map((card) => (
              <button
                key={card.key}
                type="button"
                aria-current={card.key === openKey}
                onClick={() => open(god, card.key)}
                className={cn(
                  "-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground hover:bg-foreground/5",
                  card.key === openKey && "bg-foreground/8",
                )}
              >
                <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", tone)} />
                <span className="min-w-0 flex-1 truncate">{card.title}</span>
              </button>
            ))}
            {cards.length > 5 ? (
              <button
                type="button"
                onClick={() => open(god, null)}
                className="py-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                {cards.length - 5} more on the board
              </button>
            ) : null}
          </PanelGroup>
        );
      })}
    </div>
  );
}
