/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  CircleDashedIcon,
  CircleIcon,
  LoaderCircleIcon,
} from "lucide-react";
import { useState } from "react";

export interface ForkTodoStep {
  readonly text: string;
  readonly status: string;
}

export function ForkTodoListCard({
  steps,
  explanation,
}: {
  readonly steps: ReadonlyArray<ForkTodoStep>;
  readonly explanation?: string | undefined;
}) {
  const [open, setOpen] = useState(true);
  const total = steps.length;
  const completed = steps.filter((s) => s.status === "completed").length;
  const activeStep = steps.find(
    (s) => s.status === "running" || s.status === "in_progress",
  );
  const allDone = total > 0 && completed === total;
  const progressPct = total > 0 ? Math.round((completed / total) * 100) : 0;

  return (
    <div
      data-fork-todo-card="true"
      data-fork-todo-complete={allDone ? "true" : "false"}
      className="my-1 flex w-full max-w-2xl flex-col gap-2 p-2.5 text-xs"
    >
      {/* Clickable Header + Progress Bar */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full cursor-pointer flex-col gap-1.5 text-left"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate font-medium text-foreground/95">
            {allDone
              ? "All tasks completed"
              : !open && activeStep
                ? activeStep.text
                : "Tasks"}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <span
              data-fork-todo-pill={allDone ? "done" : "active"}
              className="rounded-full px-2 py-0.5 font-mono text-2xs tabular-nums"
            >
              {completed}/{total}
            </span>
            <ChevronDownIcon
              aria-hidden
              className={`size-3.5 text-muted-foreground transition-transform duration-200 ${
                open ? "rotate-180" : ""
              }`}
            />
          </div>
        </div>
        <div className="h-1 w-full overflow-hidden rounded-full bg-foreground/10">
          <div
            data-fork-todo-bar={allDone ? "done" : "active"}
            className="h-full rounded-full transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </button>

      {/* Auto-Open Collapsible Steps List */}
      <div
        className="grid transition-[grid-template-rows,opacity] duration-200 ease-out"
        style={{
          gridTemplateRows: open ? "1fr" : "0fr",
          opacity: open ? 1 : 0,
        }}
      >
        <div className="min-h-0 overflow-hidden">
          {explanation ? (
            <p className="mb-1.5 text-2xs text-muted-foreground">{explanation}</p>
          ) : null}

          <ul className="flex flex-col gap-1">
            {steps.map((step) => {
              const isDone = step.status === "completed";
              const isRunning = step.status === "running" || step.status === "in_progress";
              const state = isDone ? "completed" : isRunning ? "running" : "pending";
              return (
                <li
                  key={step.text}
                  data-fork-todo-step={state}
                  className="flex items-start gap-2 rounded-md px-2 py-1.5 transition-colors"
                >
                  <span className="mt-0.5 shrink-0" aria-hidden>
                    {isDone ? (
                      <CheckCircle2Icon data-fork-todo-icon="completed" className="size-3.5" />
                    ) : isRunning ? (
                      <LoaderCircleIcon
                        data-fork-todo-icon="running"
                        className="size-3.5 animate-spin"
                      />
                    ) : step.status === "skipped" ? (
                      <CircleDashedIcon data-fork-todo-icon="pending" className="size-3.5" />
                    ) : (
                      <CircleIcon data-fork-todo-icon="pending" className="size-3.5" />
                    )}
                  </span>
                  <span
                    className={
                      isDone
                        ? "min-w-0 flex-1 text-muted-foreground line-through decoration-muted-foreground/45"
                        : isRunning
                          ? "min-w-0 flex-1 font-medium text-foreground"
                          : "min-w-0 flex-1 text-foreground/75"
                    }
                  >
                    {step.text}
                  </span>
                  {isRunning ? (
                    <span
                      data-fork-todo-active-tag="true"
                      className="shrink-0 rounded-sm px-1.5 py-0.5 font-mono text-3xs"
                    >
                      Active
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
