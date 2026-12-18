/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork fixture */
import {
  ChevronDown,
  FileDiff,
  Folder,
  GitBranch,
  Monitor,
  SquareArrowOutUpRight,
} from "lucide-react";
import { useDisplayedRail } from "../railAdapter";
import { useMissionHarnesses, useMissionThread } from "../source";
import { ProviderMark } from "../ui";

export function FixtureDetailsRail({ threadKey }: { threadKey: string | null }) {
  const { present, leaving } = useDisplayedRail("details");
  const thread = useMissionThread(threadKey);
  const harnesses = useMissionHarnesses();
  if (!present) return null;
  const files = thread?.files ?? [];
  return (
    <aside className="mission-scope mission-root mission-rail" aria-label="Details">
      <div className="mission-rail-shell mission-stock-details" data-leaving={leaving || undefined}>
        <section aria-label="Usage limits">
          <div>
            <strong>USAGE LIMITS</strong>
            <span>Remaining ⇅</span>
          </div>
          <div>
            <span>Resets in</span>
            <span>Session</span>
            <span>Weekly</span>
          </div>
          {harnesses
            .filter((h) => h.enabled && !h.removed && h.providerInstanceId !== "kiro")
            .map((h) => (
              <div key={h.id}>
                <span>
                  <ProviderMark driverKind={h.driverKind} label={h.label} size={14} />
                  <em>{h.label}</em>
                </span>
                {h.limits ? (
                  h.limits.windows.map((w) => (
                    <span key={w.label}>
                      <u>
                        <i style={{ width: `${w.remainingPercent ?? 0}%` }} />
                      </u>
                      {w.remainingPercent === null ? "Not reported" : `${w.remainingPercent}%`}
                    </span>
                  ))
                ) : (
                  <small>No limit reported</small>
                )}
              </div>
            ))}
        </section>
        <section>
          <div>
            <Monitor />
            <span>{thread?.environmentLabel}</span>
          </div>
          <div>
            <Folder />
            <span>{thread?.branch === "main" ? "Local checkout" : "Worktree"}</span>
          </div>
          <div>
            <SquareArrowOutUpRight />
            <span>Open in Zed</span>
            <ChevronDown className="mission-details-chevron" />
          </div>
        </section>
        <section>
          <div>
            <GitBranch />
            <span>{thread?.branch}</span>
            <ChevronDown className="mission-details-chevron" />
          </div>
          <div>
            <FileDiff />
            <span>Changes</span>
            <em>vs origin/main</em>
            <b className="mission-details-add">+{files.reduce((n, f) => n + f.additions, 0)}</b>
            <b className="mission-details-del">−{files.reduce((n, f) => n + f.deletions, 0)}</b>
          </div>
        </section>
      </div>
    </aside>
  );
}
