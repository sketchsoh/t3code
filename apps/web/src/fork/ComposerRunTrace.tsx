import "./composerRunTrace.css";

/** A light that loops the composer border while a turn runs. */
export function ComposerRunTrace() {
  return (
    <div data-fork-run-trace="true" aria-hidden="true">
      <span data-fork-run-trace-comet="" />
    </div>
  );
}
