import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  ChevronRightIcon,
  Clock3Icon,
  FlaskConicalIcon,
  GitBranchIcon,
  HistoryIcon,
  LightbulbIcon,
} from "lucide-react";
import { useState } from "react";
import { Button } from "../components/ui/button";
import {
  readComposerDraftPrompt,
  type DraftId,
  useComposerDraftStore,
} from "../composerDraftStore";
import { useNowMinute } from "../hooks/useNowMinute";
import { environmentThreadShells } from "../state/threads";
import { buildThreadRouteParams } from "../threadRoutes";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import {
  buildMeridianSuggestions,
  scopedMeridianThreads,
  type MeridianSuggestionThread,
} from "./meridianSuggestions.logic";

export function MeridianSuggestions({
  draftId,
  activeProjectRef,
  onFocusComposer,
  hasChanges,
}: {
  draftId: DraftId;
  activeProjectRef: ScopedProjectRef | null;
  onFocusComposer: () => void;
  hasChanges: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const nowMs = Date.parse(`${useNowMinute()}:00Z`);
  const [recent, setRecent] = useState(false);
  const threads = scopedMeridianThreads(
    useAtomValue(
      environmentThreadShells.threadShellsForProjectRefsAtom(
        activeProjectRef ? [activeProjectRef] : [],
      ),
    ),
    activeProjectRef,
  );
  const { unfinished, failure, edits } = buildMeridianSuggestions(threads, nowMs, hasChanges);
  const fill = (prompt: string) => {
    const draft = readComposerDraftPrompt(draftId) ?? "";
    const separator = draft.length === 0 || draft.endsWith("\n") ? "" : "\n";
    useComposerDraftStore.getState().setPrompt(draftId, draft + separator + prompt);
    onFocusComposer();
  };
  const resume = (thread: MeridianSuggestionThread) => ({
    icon: Clock3Icon,
    tone: "text-info",
    title: thread.title,
    detail: formatRelativeTimeLabel(
      thread.latestUserMessageAt ?? thread.updatedAt,
      messages,
      nowMs,
    ),
    action: gt`Resume`,
    key: thread.id,
    run: () =>
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
      }),
  });
  const suggestions = [];
  if (unfinished) {
    const row = resume(unfinished);
    suggestions.push({
      ...row,
      detail: [gt`Unfinished thread`, row.detail].filter(Boolean).join(" · "),
    });
  }
  if (failure)
    suggestions.push({
      icon: FlaskConicalIcon,
      tone: "text-destructive",
      title: gt`Fix failing checks`,
      detail: [
        `#${failure.number}`,
        failure.watch?.failedChecks.join(", ") || failure.snapshot?.title,
      ].join(" · "),
      action: gt`Debug`,
      key: "checks",
      run: () =>
        fill(
          `Diagnose the failing checks on ${failure.url}. Read the latest check output, reproduce the failures, fix the cause, and rerun the checks.`,
        ),
    });
  if (hasChanges || edits)
    suggestions.push({
      icon: GitBranchIcon,
      tone: "text-success",
      title: gt`Review changes`,
      detail: edits ? `#${edits.number} · ${edits.snapshot?.title}` : gt`Current checkout`,
      action: gt`Review`,
      key: "review",
      run: () =>
        fill(
          `Review ${edits ? edits.url : "the uncommitted changes in this checkout"} for bugs, regressions, and missing tests.`,
        ),
    });
  const latest = threads.filter((thread) => thread.title.trim()).slice(0, 5);
  const showingRecent = !suggestions.length || (recent && latest.length > 0);
  const rows = showingRecent ? latest.map(resume) : suggestions;
  if (!rows.length) return null;
  return (
    <div data-fork-suggestions="" className="flex w-full flex-col">
      <div className="mb-1 flex items-center justify-between gap-2 border-b border-foreground/10 pb-1 ps-2 pe-1">
        <strong className="text-xs font-medium text-foreground/80">
          {showingRecent ? gt`Recent threads` : gt`Suggested for you`}
        </strong>
        {suggestions.length && latest.length ? (
          <Button
            type="button"
            variant="ghost-muted"
            size="sm"
            onClick={() => setRecent(!showingRecent)}
          >
            {showingRecent ? <LightbulbIcon /> : <HistoryIcon />}
            {showingRecent ? gt`Suggestions` : gt`Recent threads`}
          </Button>
        ) : null}
      </div>
      {rows.map(({ icon: Icon, tone, title, detail, action, key, run }) => (
        <button
          key={key}
          type="button"
          onClick={run}
          className="flex w-full cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-start hover:bg-foreground/5"
        >
          <Icon className={`size-4 shrink-0 ${tone}`} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-foreground" dir="auto">
              {title}
            </span>
            <span className="block truncate text-xs text-muted-foreground" dir="auto">
              {detail}
            </span>
          </span>
          <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{action}</span>
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      ))}
    </div>
  );
}
