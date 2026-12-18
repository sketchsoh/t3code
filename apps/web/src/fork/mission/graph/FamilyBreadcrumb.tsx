/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI uses local styles */
import { useMissionFamilies, useMissionThreads, useMissionActions } from "../source";
import { MissionIcon } from "../ui";
import "./graph.css";
type Props = { readonly threadKey: string; readonly fixture?: boolean };
export function FamilyBreadcrumb({ threadKey }: Props) {
  const threads = useMissionThreads(),
    families = useMissionFamilies(),
    actions = useMissionActions();
  const family = families.find(
    (f) => f.kind === "agents" && f.lead !== threadKey && f.members.includes(threadKey),
  );
  if (!family) return null;
  return (
    <>
      <button
        key={family.lead}
        type="button"
        className="mission-scope mission-up inline-flex min-w-0 max-w-full cursor-pointer items-center truncate rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        onClick={() => void actions.open(family.lead)}
      >
        {threads.get(family.lead)?.title ?? family.title}
      </button>
      <i aria-hidden className="not-italic opacity-60">
        /
      </i>
    </>
  );
}
export function SiblingArrows({ threadKey, fixture }: Props) {
  const threads = useMissionThreads(),
    families = useMissionFamilies(),
    actions = useMissionActions();
  const parent = threads.get(threadKey)?.parentKey;
  if (!parent && !fixture) return null;
  const keys = parent
    ? [...threads.values()].filter((t) => t.parentKey === parent).map((t) => t.key)
    : families.map((f) => f.lead);
  const index = keys.indexOf(threadKey);
  if (index < 0) return null;
  return (
    <span className="mission-scope mission-pn">
      {([-1, 1] as const).map((delta) => {
        const target = keys[index + delta];
        return (
          <button
            key={delta}
            type="button"
            className="mission-ctl"
            aria-label={delta < 0 ? "Previous thread" : "Next thread"}
            disabled={!target}
            onClick={() => {
              if (target) void actions.open(target);
            }}
          >
            <MissionIcon name={delta < 0 ? "chevron-left" : "chevron-right"} />
          </button>
        );
      })}
    </span>
  );
}
