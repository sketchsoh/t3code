/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { useParams } from "@tanstack/react-router";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useState, useSyncExternalStore } from "react";
import { resolveThreadRouteRef } from "../../../threadRoutes";
import {
  isMissionThreadComplete,
  missionStateIcon,
  missionStateTone,
  type MissionThread,
  type MissionFamily,
} from "../model";
import {
  useMissionActions,
  useMissionFamilies,
  useMissionHarnesses,
  useMissionSource,
  useMissionThreads,
} from "../source";
import { MissionIcon, ProviderMark } from "../ui";
import "./sidebar.css";

const leadIndexes = new WeakMap<readonly MissionFamily[], Map<string, MissionFamily>>();
function familyAt(families: readonly MissionFamily[], key: string) {
  let index = leadIndexes.get(families);
  if (!index) {
    index = new Map(families.filter((f) => f.members.length > 1).map((f) => [f.lead, f]));
    leadIndexes.set(families, index);
  }
  return index.get(key);
}

function membersOf(family: MissionFamily, threads: ReadonlyMap<string, MissionThread>) {
  return family.members.flatMap((key) => {
    const t = threads.get(key);
    return t && (key !== family.lead || family.kind === "race") ? [t] : [];
  });
}

export function familyProgress(family: MissionFamily, threads: ReadonlyMap<string, MissionThread>) {
  if (family.kind === "race") return `${family.members.length} runs`;
  const kids = membersOf(family, threads);
  return `${kids.filter(isMissionThreadComplete).length} of ${family.members.length - 1} agents done`;
}

export function useSidebarFamily(key: string) {
  const source = useMissionSource();
  const family = useSyncExternalStore(
    source.subscribe,
    () => familyAt(source.getFamilies(), key) ?? null,
    () => null,
  );
  const progress = useSyncExternalStore(
    source.subscribe,
    () => (family ? familyProgress(family, source.getThreads()) : ""),
    () => "",
  );
  const open = useParams({
    strict: false,
    select: (params) => {
      const ref = family ? resolveThreadRouteRef(params) : null;
      return ref !== null && (family?.members.includes(scopedThreadKey(ref)) ?? false);
    },
  });
  return family ? { family, progress, open } : null;
}

export function MissionRaceMembers({
  groupId,
  environmentId,
}: {
  groupId: string;
  environmentId: string | undefined;
}) {
  const threads = useMissionThreads();
  const family = useMissionFamilies().find((f) => {
    const lead = threads.get(f.lead);
    return f.kind === "race" && lead?.groupId === groupId && lead.environmentId === environmentId;
  });
  return family ? <MissionMembers family={family} /> : null;
}

export function MissionMembers({
  family,
  activeKey,
}: {
  family: MissionFamily;
  activeKey?: string | null;
}) {
  const threads = useMissionThreads();
  const actions = useMissionActions();
  const harnesses = useMissionHarnesses();
  const ref = resolveThreadRouteRef(useParams({ strict: false }));
  const current = activeKey === undefined && ref ? scopedThreadKey(ref) : activeKey;
  const [expanded, setExpanded] = useState(false);
  const race = family.kind === "race";
  const kids = membersOf(family, threads).sort(
    (a, b) => Number(isMissionThreadComplete(a)) - Number(isMissionThreadComplete(b)),
  );
  const active = kids.find((t) => t.key === current);
  const head = kids.slice(0, 5);
  if (!expanded && active !== undefined && !head.includes(active)) head[4] = active;
  const tail = kids.filter((t) => !head.includes(t));
  const renderMember = (t: MissionThread) => {
    const harness = harnesses.find(
      (h) => h.environmentId === t.environmentId && h.providerInstanceId === t.providerInstanceId,
    );
    const done = isMissionThreadComplete(t);
    return (
      <button
        key={t.key}
        type="button"
        aria-current={current === t.key ? "true" : undefined}
        onClick={() => void actions.open(t.key)}
      >
        <ProviderMark driverKind={t.driverKind} label={harness?.label ?? t.driverKind} size={14} />
        <span>{race ? (harness?.label ?? t.model ?? t.title) : t.title}</span>
        {race && t.tests ? (
          <em>{t.tests}</em>
        ) : (
          <MissionIcon
            name={done ? "check" : missionStateIcon(t.state)}
            className={`mission-tone-${done ? "good" : missionStateTone(t.state)}`}
          />
        )}
      </button>
    );
  };
  return (
    <div className="mission-scope mission-kids" role="group" aria-label={race ? "Runs" : "Agents"}>
      {head.map(renderMember)}
      {kids.length > 5 && (
        <>
          <div
            className="mission-kids-more"
            data-open={expanded ? "" : undefined}
            aria-hidden={!expanded || undefined}
            inert={!expanded || undefined}
          >
            <div className="mission-kids-more-inner">{tail.map(renderMember)}</div>
          </div>
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <span>{expanded ? "Show less" : `${kids.length - 5} more`}</span>
          </button>
        </>
      )}
    </div>
  );
}
