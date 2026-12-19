import {
  readWorkflowQuestion,
  type WorkflowRunNode,
  workflowReferenceIssue,
  workflowReferenceLabel,
  workflowReferencePullRequest,
  workflowReferenceThreadId,
  type WorkflowQuestionView,
} from "@t3tools/client-runtime/workflows";
import {
  workflowQuestionKey,
  type WorkflowQuestion,
  type WorkflowRun,
  type WorkflowRunSubject,
  type WorkflowRunsSnapshot,
} from "@t3tools/contracts/workflow";
import { foldSearchText } from "@t3tools/shared/path";
import { parseUrl } from "@t3tools/shared/url";
import { runWaitsForPerson } from "~/fork/attention/attention.logic";

/** A question open on a run: what a row is decided by. */
export interface WorkflowInboxAsk {
  /** The question's own key, which its draft, answer and progress are kept under. */
  readonly key: string;
  readonly question: WorkflowQuestion;
  readonly view: WorkflowQuestionView;
  /** The question's kind, or "" for one asked without one. */
  readonly kind: string;
}

/**
 * A row of the list, in either scope: an open question with its run under Needs you, a whole run
 * under All runs. Either way the same row, decided where it stands when it has an ask.
 */
export interface WorkflowInboxRow {
  readonly key: string;
  /** The run the row is: the one that asks under Needs you, the whole piece of work under All. */
  readonly runId: string;
  readonly run: WorkflowRun | null;
  readonly ask: WorkflowInboxAsk | null;
  readonly item: "issue" | "pr" | "other";
}

const workflowInboxAsk = (question: WorkflowQuestion): WorkflowInboxAsk => ({
  key: workflowQuestionKey(question),
  question,
  view: readWorkflowQuestion(question),
  kind: question.kind ?? "",
});

export type WorkflowInboxSort = "oldest" | "newest";

export interface WorkflowInboxFilter {
  readonly text: string;
  /** null for every kind. */
  readonly kind: string | null;
  readonly sort: WorkflowInboxSort;
}

const itemOf = (run: WorkflowRun | null): WorkflowInboxRow["item"] => {
  const subject = run?.subject;
  if (subject === undefined) return "other";
  if (subject.kind === "pullRequest") return "pr";
  if (subject.kind === "issue") return "issue";
  const path = subject.url === null ? "" : (parseUrl(subject.url)?.pathname ?? "");
  if (/\/pulls?\/\d+/.test(path)) return "pr";
  if (/\/issues\/\d+/.test(path)) return "issue";
  return "other";
};

export function workflowInboxRows(snapshot: WorkflowRunsSnapshot): ReadonlyArray<WorkflowInboxRow> {
  const runs = new Map(snapshot.runs.map((run) => [run.runId, run]));
  const questions = snapshot.questions.map((question) => {
    const run = runs.get(question.runId) ?? null;
    const ask = workflowInboxAsk(question);
    return { key: ask.key, runId: question.runId, run, ask, item: itemOf(run) };
  });
  const asking = new Set(snapshot.questions.map((question) => question.runId));
  const crashed = snapshot.runs.flatMap((run) =>
    runWaitsForPerson(run) && !asking.has(run.runId)
      ? [{ key: `run:${run.runId}`, runId: run.runId, run, ask: null, item: itemOf(run) }]
      : [],
  );
  return [...questions, ...crashed];
}

const firstQuestion = (node: WorkflowRunNode): WorkflowQuestion | undefined => {
  const own = node.questions[0];
  if (own !== undefined) return own;
  for (const child of node.children) {
    const question = firstQuestion(child);
    if (question !== undefined) return question;
  }
  return undefined;
};

/** All runs as rows: one per piece of work, with the first question open in it, if any. */
export function workflowInboxRunRows(
  nodes: ReadonlyArray<WorkflowRunNode>,
): ReadonlyArray<WorkflowInboxRow> {
  return nodes.map((node) => {
    const question = firstQuestion(node);
    return {
      key: `run:${node.run.runId}`,
      runId: node.run.runId,
      run: node.run,
      ask: question === undefined ? null : workflowInboxAsk(question),
      item: itemOf(node.run),
    };
  });
}

const matchesText = (row: WorkflowInboxRow, text: string) => {
  const words = foldSearchText(text.trim()).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = foldSearchText(
    [
      row.ask?.view.title ?? "",
      row.run?.title ?? "",
      row.run?.workflow ?? "",
      ...(row.run?.tags ?? []),
    ].join(" "),
  );
  return words.every((word) => haystack.includes(word));
};

/** All runs as shown: in the order given, narrowed by the filter's words. */
export function workflowInboxRunList(
  rows: ReadonlyArray<WorkflowInboxRow>,
  text: string,
): ReadonlyArray<WorkflowInboxRow> {
  return rows.filter((row) => matchesText(row, text));
}

export interface WorkflowHistoryGroup {
  title: string | null;
  readonly key: string;
  readonly workflow: string;
  readonly rows: WorkflowInboxRow[];
}

export function workflowRunHistory(rows: ReadonlyArray<WorkflowInboxRow>) {
  const days = new Map<number | null, Map<string, WorkflowHistoryGroup>>();
  for (const row of rows.toSorted((a, b) =>
    (b.run?.updatedAt ?? "").localeCompare(a.run?.updatedAt ?? ""),
  )) {
    if (row.run === null) continue;
    const { workflow, updatedAt } = row.run;
    const parsed = Date.parse(updatedAt);
    const day = Number.isFinite(parsed) ? new Date(parsed).setHours(0, 0, 0, 0) : null;
    const groups = days.get(day) ?? new Map<string, WorkflowHistoryGroup>();
    days.set(day, groups);
    const group = groups.get(workflow) ?? {
      key: `group:${day ?? "unknown"}:${workflow}`,
      workflow,
      title: row.run.title,
      rows: [],
    };
    if (group.title !== row.run.title) group.title = null;
    group.rows.push(row);
    groups.set(workflow, group);
  }
  return Array.from(days, ([day, groups]) => ({ day, groups: [...groups.values()] }));
}

interface HistoryPosition {
  readonly position: number;
  readonly size: number;
}

export type WorkflowListItem =
  | { readonly key: string; readonly day: number }
  | ({
      readonly key: string;
      readonly group: WorkflowHistoryGroup;
      readonly expanded: boolean;
    } & HistoryPosition)
  | ({
      readonly key: string;
      readonly row: WorkflowInboxRow;
      readonly parent?: WorkflowHistoryGroup;
    } & HistoryPosition);

export function workflowHistoryItems(
  history: ReturnType<typeof workflowRunHistory>,
  current: string | undefined,
  expanded: ReadonlySet<string>,
  collapsed: string | null,
) {
  const items: WorkflowListItem[] = [];
  const size = history.reduce((n, day) => n + day.groups.length, 0);
  let position = 0;
  for (const { day, groups } of history) {
    if (day !== null) items.push({ key: `day:${day}`, day });
    for (const group of groups) {
      position++;
      const { rows, key } = group;
      if (rows.length > 1) {
        const open =
          expanded.has(key) || (current !== collapsed && rows.some((row) => row.key === current));
        items.push({ key, group, expanded: open, position, size });
        if (!open) continue;
      }
      rows.forEach((row, index) =>
        items.push({
          key: row.key,
          row,
          ...(rows.length > 1
            ? { parent: group, position: index + 1, size: rows.length }
            : { position, size }),
        }),
      );
    }
  }
  return items;
}

/**
 * The queue as shown: `open` rows plus the rows answered this session, which keep their place so
 * the rows around them do not move when one is resolved.
 */
export function workflowInboxQueue(
  open: ReadonlyArray<WorkflowInboxRow>,
  answered: ReadonlyArray<WorkflowInboxRow>,
  filter: WorkflowInboxFilter,
): ReadonlyArray<WorkflowInboxRow> {
  const openKeys = new Set(open.map((row) => row.key));
  const rows = [...open, ...answered.filter((row) => !openKeys.has(row.key))];
  const matches = (row: WorkflowInboxRow) =>
    (filter.kind === null || row.ask?.kind === filter.kind) && matchesText(row, filter.text);
  const since = (row: WorkflowInboxRow) => row.ask?.question.askedAt ?? row.run?.updatedAt ?? "";
  const direction = filter.sort === "oldest" ? 1 : -1;
  return rows
    .filter(matches)
    .toSorted(
      (left, right) =>
        direction * since(left).localeCompare(since(right)) || left.key.localeCompare(right.key),
    );
}

/**
 * Where the selection goes once `from` is resolved: the next open row after it in the queue as
 * shown, else the nearest open one before it, else nowhere (the queue is clear).
 */
export function workflowInboxNext(
  queue: ReadonlyArray<WorkflowInboxRow>,
  from: string,
  isOpen: (key: string) => boolean,
): string | null {
  const at = queue.findIndex((row) => row.key === from);
  if (at === -1) return queue.find((row) => isOpen(row.key))?.key ?? null;
  const after = queue.slice(at + 1).find((row) => isOpen(row.key));
  if (after !== undefined) return after.key;
  return queue.slice(0, at).findLast((row) => isOpen(row.key))?.key ?? null;
}

/** The open row `step` rows away from `from`, skipping answered ones; stays put at either end. */
export function workflowInboxStep(
  queue: ReadonlyArray<WorkflowInboxRow>,
  from: string | null,
  step: 1 | -1,
  isOpen: (key: string) => boolean,
): string | null {
  const openRows = queue.filter((row) => isOpen(row.key) || row.key === from);
  if (openRows.length === 0) return null;
  const at = from === null ? -1 : openRows.findIndex((row) => row.key === from);
  if (at === -1) return (step === 1 ? openRows[0] : openRows.at(-1))?.key ?? null;
  const next = Math.min(openRows.length - 1, Math.max(0, at + step));
  return openRows[next]?.key ?? null;
}

/** What a question links to: what opens beside the queue, and what only opens on the web. */
export interface WorkflowInboxLinks {
  /** Issues, pull requests and agent threads the app's own views open; the run's subject first. */
  readonly inApp: ReadonlyArray<WorkflowRunSubject>;
  readonly external: ReadonlyArray<{ readonly label: string; readonly url: string }>;
}

const opensInApp = (reference: WorkflowRunSubject) =>
  workflowReferenceIssue(reference) !== null ||
  workflowReferencePullRequest(reference) !== null ||
  workflowReferenceThreadId(reference) !== null;

/** The subject, when the app can open it beside the queue: what a moved selection follows. */
export function workflowInboxPrimaryLink(row: WorkflowInboxRow): WorkflowRunSubject | null {
  const subject = row.run?.subject;
  return subject !== undefined && opensInApp(subject) ? subject : null;
}

export function workflowInboxLinks(
  row: WorkflowInboxRow,
  references: ReadonlyArray<WorkflowRunSubject>,
): WorkflowInboxLinks {
  const seen = new Set<string>();
  const all = [...(row.run?.subject === undefined ? [] : [row.run.subject]), ...references].filter(
    (reference) => {
      const key = `${reference.kind}:${reference.key}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
  );
  const inApp = all.filter(opensInApp);
  const covered = new Set(
    inApp.flatMap((reference) => (reference.url === null ? [] : [reference.url])),
  );
  const external: Array<{ readonly label: string; readonly url: string }> = [];
  const addExternal = (label: string, url: string) => {
    if (covered.has(url)) return;
    covered.add(url);
    external.push({ label, url });
  };
  for (const reference of all) {
    if (!opensInApp(reference) && reference.url !== null) {
      addExternal(workflowReferenceLabel(reference), reference.url);
    }
  }
  for (const link of row.ask?.view.links ?? []) addExternal(link.label, link.url);
  return { inApp, external };
}
