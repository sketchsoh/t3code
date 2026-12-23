/* oxlint-disable t3code/no-untranslated-copy -- fork cabins feature copy */
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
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
  LoaderCircleIcon,
  MessagesSquareIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import ChatMarkdown from "../../components/ChatMarkdown";
import { Button } from "../../components/ui/button";
import { Spinner } from "../../components/ui/spinner";
import { cn } from "../../lib/utils";
import { usePanelAnimationSettings } from "../../panelAnimations";
import { GraphPendingCard } from "../mission/graph/GraphPendingCard";
import { agoLabel, type MissionThread } from "../mission/model";
import {
  type MissionArtifact,
  type MissionPendingAsk,
  useMissionActions,
  useMissionArtifactPreview,
  useMissionArtifacts,
  useMissionFamilies,
  useMissionLatestReplyMarkdown,
  useMissionNow,
  useMissionPending,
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
  type GodMessageImage,
  godMessagePreview,
  stepQueue,
  useGodBoardStore,
} from "./board";
import { GODS, type GodId } from "./cabins";
import { GodFace } from "./GodFace";

const COLUMNS = {
  waiting: ["Waiting", ClockIcon, "text-muted-foreground"],
  working: ["Working", LoaderCircleIcon, "text-info-foreground"],
  needs: ["Needs you", CircleHelpIcon, "text-warning-foreground"],
  ready: ["Ready", CircleCheckIcon, "text-success-foreground"],
} as const satisfies Partial<Record<BoardColumn, readonly unknown[]>>;
type OpenColumn = keyof typeof COLUMNS;

const COLUMN_PAGE = 20;
const DRAG_TYPE = "application/x-god-card";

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
  onOpen,
}: {
  card: BoardCard;
  column: OpenColumn;
  onOpen: (card: BoardCard) => void;
}) {
  const thread = useMissionThread(card.key);
  const now = useMissionNow();
  const actions = useMissionActions();
  const asks = column === "needs" && thread?.state !== "failed" && card.raceId === null;
  const line = boardCardLine(thread);
  return (
    <article
      data-god-card={card.key}
      draggable={column === "ready"}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(card.memberKeys));
        event.dataTransfer.effectAllowed = "move";
      }}
      className={cn(
        "group relative shrink-0 overflow-hidden rounded-xl border border-border bg-card/90 hover:border-foreground/25",
        column === "waiting" && "bg-card/60",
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
          <span className="ml-auto shrink-0 tabular-nums">{agoLabel(card.since, now)}</span>
          {column === "ready" ? (
            <span className="relative -mr-1.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => void actions.settle(card.memberKeys)}
              >
                Done
              </Button>
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function Column({
  column,
  cards,
  onOpen,
}: {
  column: OpenColumn;
  cards: readonly BoardCard[];
  onOpen: (card: BoardCard) => void;
}) {
  const [shown, setShown] = useState(COLUMN_PAGE);
  const [label, Icon, tone] = COLUMNS[column];
  if (cards.length === 0) return null;
  return (
    <section
      aria-label={label}
      className="flex min-h-0 w-[18rem] min-w-0 max-w-full shrink flex-col"
    >
      <header className="flex h-8 shrink-0 items-center gap-2 px-1 text-sm">
        {column === "working" ? (
          <span className="inline-flex text-info-foreground">
            <Spinner size="md" aria-hidden="true" />
          </span>
        ) : (
          <Icon aria-hidden="true" className={cn("size-4", tone)} />
        )}
        <h2 className="truncate font-medium text-foreground">{label}</h2>
        <span className="text-muted-foreground tabular-nums">{cards.length}</span>
      </header>
      <div className="mt-1.5 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pb-6 [mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)] [scrollbar-width:none]">
        {cards.slice(0, shown).map((card) => (
          <Card key={card.key} card={card} column={column} onOpen={onOpen} />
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
    </section>
  );
}

function DoneStrip({
  cards,
  onOpen,
}: {
  cards: readonly BoardCard[];
  onOpen: (card: BoardCard) => void;
}) {
  const actions = useMissionActions();
  const [expanded, setExpanded] = useState(false);
  const [over, setOver] = useState(false);
  return (
    <div
      className={cn("flex min-h-0 shrink-0 gap-2.5", expanded && "w-60")}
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
      {expanded ? (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-0.5 overflow-y-auto pt-10 [scrollbar-width:none]">
          {cards.map((card) => (
            <button
              key={card.key}
              type="button"
              className="shrink-0 truncate rounded-md px-2 py-1.5 text-left text-xs text-foreground/75 hover:bg-foreground/5"
              onClick={() => onOpen(card)}
            >
              {card.title}
            </button>
          ))}
        </div>
      ) : null}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
        className={cn(
          "flex w-9 shrink-0 flex-col items-center gap-2.5 self-start rounded-xl border border-border bg-card/40 py-3 text-xs text-muted-foreground hover:text-foreground",
          over && "border-success bg-success/15 text-foreground",
        )}
      >
        <CheckIcon aria-hidden="true" className="size-4" />
        <span className="[writing-mode:vertical-rl]">Done today</span>
        <span className="tabular-nums">{cards.length}</span>
      </button>
    </div>
  );
}

const TABS = ["Preview", "Changes", "Reply"] as const;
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

function OpenCard({
  thread,
  queue,
  onOpen,
}: {
  thread: MissionThread;
  queue: readonly string[];
  onOpen: (key: string | null) => void;
}) {
  const actions = useMissionActions();
  const artifacts = useMissionArtifacts(thread.key, true);
  const reply = useMissionLatestReplyMarkdown(thread.key);
  const pending = useMissionPending(thread.key, true);
  const [picked, setPicked] = useState<Tab | null>(null);
  const picture = pictureOf(artifacts);
  const diffs = artifacts.filter((artifact) => artifact.kind === "diff");
  const ready: Record<Tab, boolean> = {
    Preview: picture !== undefined,
    Changes: diffs.length > 0,
    Reply: true,
  };
  const tab =
    picked !== null && ready[picked]
      ? picked
      : pending === null && ready.Preview
        ? "Preview"
        : "Reply";
  const position = queue.indexOf(thread.key);
  const previous = stepQueue(queue, thread.key, -1);
  const next = stepQueue(queue, thread.key, 1);
  const finished = thread.state === "done" || thread.state === "pr" || thread.state === "stopped";
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card/80">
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
        <div className="flex shrink-0 gap-1">
          {TABS.map((label) => (
            <Button
              key={label}
              type="button"
              size="sm"
              variant={label === tab ? "secondary" : "ghost"}
              aria-pressed={label === tab}
              disabled={!ready[label]}
              onClick={() => setPicked(label)}
            >
              {label}
            </Button>
          ))}
        </div>
      </header>
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        {tab === "Preview" && picture ? (
          <Picture artifact={picture} large />
        ) : tab === "Changes" ? (
          diffs.map((artifact) => <Diff key={artifact.id} artifact={artifact} />)
        ) : (
          <div className="mx-auto max-w-3xl p-5 text-sm">
            {thread.prompt ? (
              <p className="mb-5 whitespace-pre-wrap text-muted-foreground">{thread.prompt}</p>
            ) : null}
            {reply ? (
              <ChatMarkdown
                text={reply}
                cwd={undefined}
                threadRef={parseScopedThreadKey(thread.key) ?? undefined}
              />
            ) : (
              <p className="text-foreground">{boardCardLine(thread)}</p>
            )}
          </div>
        )}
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
  const transitionStyle = animatePanels
    ? { transitionDuration: `${durationMs}ms` }
    : { transitionDuration: "0ms" };
  return (
    <div
      data-god-message={god}
      data-god-message-expanded={expanded ? "true" : "false"}
      data-god-message-folded={folded ? "true" : "false"}
      className="mx-auto mt-3 flex w-full max-w-(--chat-content-max-width) shrink-0 items-start gap-3"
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
  const openKey = useGodBoardStore((state) => state.openKey[god] ?? null);
  const open = useGodBoardStore((state) => state.open);
  const thread = useMissionThread(openKey);
  const actions = useMissionActions();
  const openCard = (card: BoardCard) =>
    card.raceId === null ? open(god, card.key) : void actions.openRace(card.raceId);
  const columns = Object.keys(COLUMNS) as OpenColumn[];
  const empty = columns.every((column) => board[column].length === 0);
  return (
    <div
      data-god-board={god}
      className="absolute inset-0 z-10 flex flex-col px-6 pt-3"
      style={{ paddingBottom: bottomInset + 12 }}
    >
      {thread ? (
        <div className="mx-auto flex min-h-0 w-full max-w-[1280px] flex-1 flex-col">
          <OpenCard
            key={thread.key}
            thread={thread}
            queue={boardQueue(board)}
            onOpen={(key) => open(god, key)}
          />
        </div>
      ) : (
        <div className="mx-auto flex min-h-0 w-full max-w-[1720px] flex-1 justify-start gap-4">
          {empty ? (
            <p className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
              Nothing running. Ask for something below and it shows up here.
            </p>
          ) : (
            columns.map((column) => (
              <Column key={column} column={column} cards={board[column]} onOpen={openCard} />
            ))
          )}
          <DoneStrip cards={board.done} onOpen={openCard} />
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
  const open = useGodBoardStore((state) => state.open);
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
      <Button
        type="button"
        size="xs"
        variant="ghost-muted"
        className="ml-auto shrink-0"
        onClick={() => open(god, null)}
      >
        Back to board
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
