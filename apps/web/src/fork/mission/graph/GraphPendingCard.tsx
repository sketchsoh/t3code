/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- fixture shell reproduces the approved mockup with local stylesheet classes */
import { exitMs, prefersReducedMotion } from "../motion";
import { useEffect, useRef, useState } from "react";
import {
  canRefuse,
  isOneTimeApproval,
  permitKindLabel,
  useMissionActions,
  useMissionPending,
  type MissionActionResult,
  type MissionPending,
} from "../source";
import { MissionButton } from "../ui";

function PendingCardBody({
  threadKey,
  pending,
}: {
  readonly threadKey: string;
  readonly pending: MissionPending;
}) {
  const actions = useMissionActions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAction = async (work: () => Promise<MissionActionResult>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await work();
    if (!result.ok) {
      setError(result.error ?? result.message ?? "Action could not be completed.");
    }
    setBusy(false);
  };

  if (pending.kind === "permit") {
    if (!isOneTimeApproval(pending)) return null;
    const allow = pending.options.find((option) => option.decision === "accept");
    const kind = permitKindLabel(pending);
    return (
      <section className="mission-ask" aria-label="Permission request">
        <h3>{pending.summary === pending.command ? pending.title : pending.summary}</h3>
        {pending.reason && pending.reason !== pending.summary ? <p>{pending.reason}</p> : null}
        {pending.command !== null ? <pre>{pending.command}</pre> : null}
        {kind || pending.scope ? (
          <small>{[kind, pending.scope].filter(Boolean).join(". ")}</small>
        ) : null}
        {allow?.warning ? <p>{allow.warning}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        <div className="mission-card-actions">
          <MissionButton
            variant="primary"
            disabled={busy}
            onClick={() =>
              void runAction(() =>
                actions.allow({
                  key: threadKey,
                  requestId: pending.requestId,
                  decision: "accept",
                }),
              )
            }
          >
            Allow once
          </MissionButton>
          {canRefuse(pending) ? (
            <MissionButton
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void runAction(() => actions.deny({ key: threadKey, requestId: pending.requestId }))
              }
            >
              Refuse
            </MissionButton>
          ) : null}
        </div>
      </section>
    );
  }
  if (pending.kind === "ask") {
    if (pending.responseCapability === "not_resumable") {
      return (
        <section className="mission-ask" aria-label="Question">
          <p>This question can no longer be answered.</p>
        </section>
      );
    }
    return (
      <form
        className="mission-ask"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const answers: Record<string, string | readonly string[]> = {};
          for (const question of pending.questions) {
            const values = form.getAll(question.id).map(String);
            const custom = String(form.get("custom-" + question.id) ?? "").trim();
            if (custom) values.push(custom);
            if (!values.length) {
              setError("Choose or enter an answer for each question.");
              return;
            }
            answers[question.id] = question.multiSelect ? values : custom || values[0] || "";
          }
          void runAction(() =>
            actions.answer({ key: threadKey, requestId: pending.requestId, answers }),
          );
        }}
      >
        {pending.questions.map((question) => (
          <fieldset key={question.id}>
            <legend>{question.question}</legend>
            {question.options.map((option) => (
              <label key={option.label}>
                <input
                  name={question.id}
                  type={question.multiSelect ? "checkbox" : "radio"}
                  value={option.value ?? option.label}
                />
                <span>
                  <b>{option.label}</b>
                  {option.description ? <i>{option.description}</i> : null}
                </span>
              </label>
            ))}
            {question.allowCustomAnswer || !question.options.length ? (
              <input
                type="text"
                name={"custom-" + question.id}
                aria-label={question.question}
                placeholder="Or type an answer"
              />
            ) : null}
          </fieldset>
        ))}
        {error ? <p role="alert">{error}</p> : null}
        <div className="mission-card-actions">
          <MissionButton variant="primary" type="submit" disabled={busy}>
            Answer
          </MissionButton>
        </div>
      </form>
    );
  }
  return (
    <section className="mission-ask" aria-label="Plan">
      <h3>{pending.title}</h3>
      <ol>
        {pending.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {error ? <p role="alert">{error}</p> : null}
      <div className="mission-card-actions">
        <MissionButton
          variant="primary"
          disabled={busy || pending.requestId === null}
          onClick={() => {
            if (pending.requestId !== null) {
              const requestId = pending.requestId;
              void runAction(() => actions.approvePlan({ key: threadKey, planId: requestId }));
            }
          }}
        >
          Approve plan
        </MissionButton>
      </div>
    </section>
  );
}

export function GraphPendingCard({ threadKey }: { readonly threadKey: string }) {
  const pending = useMissionPending(threadKey, true);
  const [shown, setShown] = useState<{
    readonly threadKey: string;
    readonly pending: MissionPending;
  } | null>(pending === null ? null : { threadKey, pending });
  const collapseRef = useRef<HTMLDivElement | null>(null);
  const isOpen = pending !== null;
  if (pending !== null && (shown?.threadKey !== threadKey || shown.pending !== pending)) {
    setShown({ threadKey, pending });
  } else if (pending === null && shown !== null && prefersReducedMotion()) {
    setShown(null);
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- unmounts the exiting pending card once its collapse transition finishes
  useEffect(() => {
    if (pending !== null || shown === null) return;
    const node = collapseRef.current;
    const done = () => setShown(null);
    const timer = window.setTimeout(done, exitMs(165));
    const onEnd = (event: TransitionEvent) => {
      if (event.target === node && event.propertyName === "grid-template-rows") done();
    };
    node?.addEventListener("transitionend", onEnd);
    return () => {
      window.clearTimeout(timer);
      node?.removeEventListener("transitionend", onEnd);
    };
  }, [pending, shown]);

  const active = pending !== null ? { threadKey, pending } : shown;
  if (active === null) return null;
  const resetKey = `${active.threadKey}:${active.pending.kind}:${active.pending.requestId ?? "none"}`;
  return (
    <div
      ref={collapseRef}
      className="mission-ask-collapse"
      data-open={isOpen ? "" : undefined}
      aria-hidden={!isOpen || undefined}
      inert={!isOpen || undefined}
    >
      <div className="mission-ask-inner">
        <PendingCardBody key={resetKey} threadKey={active.threadKey} pending={active.pending} />
      </div>
    </div>
  );
}
