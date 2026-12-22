/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs */
import { exitMs, prefersReducedMotion } from "../motion";
import { useEffect, useRef, useState } from "react";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { useLocation, useNavigate, useParams } from "@tanstack/react-router";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { movedThreadCopyKeys } from "@t3tools/client-runtime/state/threads";
import { threadKey } from "@t3tools/client-runtime/state/entities";

import { environmentThreadShells } from "../../../state/threads";
import { appAtomRegistry } from "../../../rpc/atomRegistry";
import { classifyThreadGroupKind } from "../../sidebar/sidebarMissionState";
import { hiddenAsGodChat } from "../../cabins/cabins";
import { homeTargetAtom, readHomeTarget } from "../../cabins/navigation";
import type { HomeTarget } from "../../cabins/cabinsHome";
import { useMissionStore } from "../stores";
import { resolveThreadRouteRef } from "../../../threadRoutes";
import { useMissionActions, useMissionFamilies, useMissionMode } from "../source";
import { missionThreadKey } from "../model";
import { MissionIcon } from "../ui";
import "./sidebar.css";

const ARTIFACTS_PATH = "/mission/artifacts";

function isShellSettled(shell: EnvironmentThreadShell): boolean {
  return (
    shell.settledOverride === "settled" ||
    (shell.settledOverride !== "active" && shell.settledAt !== null)
  );
}

function isShellOffline(shell: EnvironmentThreadShell): boolean {
  return (
    shell.connectionPhase === "offline" ||
    shell.connectionPhase === "reconnecting" ||
    shell.connectionPhase === "error" ||
    shell.connectionPhase === "unsupported"
  );
}

function resolveShellParentKey(
  shell: EnvironmentThreadShell,
  keySet: ReadonlySet<string>,
): string | null {
  const env = String(shell.environmentId);
  if (shell.lineage.sideChat === true || shell.lineage.relationshipToParent === "subagent") {
    const parentId = shell.lineage.parentThreadId;
    return parentId === null ? null : missionThreadKey(env, String(parentId));
  }
  if (shell.delegatedFrom !== undefined && shell.delegatedFrom !== null) {
    const parentKey = missionThreadKey(
      String(shell.delegatedFrom.environmentId),
      String(shell.delegatedFrom.threadId),
    );
    return keySet.has(parentKey) ? parentKey : null;
  }
  return null;
}

function filterLiveShells(
  shells: readonly EnvironmentThreadShell[],
  home: HomeTarget | null = readHomeTarget(),
) {
  const candidateShells: EnvironmentThreadShell[] = [];
  const seenKeys = new Set<string>();
  for (const shell of shells) {
    if (shell.archivedAt !== null || shell.deletedAt !== null) continue;
    if (shell.lineage.workflowStep === true || shell.workflowRun !== null) continue;
    if (hiddenAsGodChat(shell, home)) continue;
    if (
      shell.lineage.relationshipToParent === "subagent" &&
      shell.source.creationSource === "provider"
    ) {
      continue;
    }
    const key = missionThreadKey(String(shell.environmentId), String(shell.id));
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    candidateShells.push(shell);
  }
  const movedCopies = movedThreadCopyKeys(candidateShells);
  return movedCopies.size === 0
    ? candidateShells
    : candidateShells.filter(
        (shell) =>
          !movedCopies.has(threadKey({ environmentId: shell.environmentId, threadId: shell.id })),
      );
}

function findLeadKeyForShells(
  shells: readonly EnvironmentThreadShell[],
  targetKey: string,
): string {
  const baseShells = filterLiveShells(shells);
  const byKey = new Map<string, EnvironmentThreadShell>();
  const keySet = new Set<string>();
  for (const shell of baseShells) {
    const key = missionThreadKey(String(shell.environmentId), String(shell.id));
    byKey.set(key, shell);
    keySet.add(key);
  }
  let currentKey = targetKey;
  const visited = new Set<string>();
  while (!visited.has(currentKey)) {
    visited.add(currentKey);
    const current = byKey.get(currentKey);
    if (!current) break;
    const parentKey = resolveShellParentKey(current, keySet);
    if (parentKey === null || !byKey.has(parentKey)) break;
    currentKey = parentKey;
  }
  return currentKey;
}

function countNeedYouFamilies(
  shells: readonly EnvironmentThreadShell[],
  home: HomeTarget | null,
): number {
  const baseShells = filterLiveShells(shells, home);
  if (baseShells.length === 0) return 0;
  const keySet = new Set<string>();
  const byKey = new Map<string, EnvironmentThreadShell>();
  for (const shell of baseShells) {
    const key = missionThreadKey(String(shell.environmentId), String(shell.id));
    keySet.add(key);
    byKey.set(key, shell);
  }
  const parentByKey = new Map<string, string | null>();
  const requiredParent = new Set<string>();
  for (const shell of baseShells) {
    const key = missionThreadKey(String(shell.environmentId), String(shell.id));
    const isRequired =
      shell.lineage.sideChat === true || shell.lineage.relationshipToParent === "subagent";
    parentByKey.set(key, resolveShellParentKey(shell, keySet));
    if (isRequired) requiredParent.add(key);
  }
  const kept = new Set(byKey.keys());
  let changed = true;
  while (changed) {
    changed = false;
    for (const key of kept) {
      const parentKey = parentByKey.get(key) ?? null;
      const required = requiredParent.has(key);
      if (parentKey !== null && !kept.has(parentKey)) {
        if (required) {
          kept.delete(key);
          changed = true;
        } else {
          parentByKey.set(key, null);
        }
      } else if ((parentKey === null && required) || parentKey === key) {
        kept.delete(key);
        changed = true;
      }
    }
  }
  const rootOf = (key: string): string => {
    let curr = key;
    const seen = new Set<string>();
    while (!seen.has(curr)) {
      seen.add(curr);
      const p = parentByKey.get(curr) ?? null;
      if (p === null || !kept.has(p)) return curr;
      curr = p;
    }
    return curr;
  };
  const nowIso = new Date().toISOString();
  const raceCounts = new Map<string, number>();
  const raceRoot = new Map<string, string>();
  const youFamilies = new Set<string>();
  for (const key of kept) {
    const shell = byKey.get(key);
    if (!shell) continue;
    const root = rootOf(key);
    const rootShell = byKey.get(root);
    if (
      rootShell &&
      rootShell.snoozedUntil !== null &&
      effectiveSnoozed(rootShell, { now: nowIso })
    ) {
      continue;
    }
    const groupKind = shell.group ? classifyThreadGroupKind(shell.group.id) : null;
    if (groupKind === "race" && shell.group) {
      if (!raceRoot.has(shell.group.id)) raceRoot.set(shell.group.id, key);
      if (!isShellSettled(shell)) {
        raceCounts.set(shell.group.id, (raceCounts.get(shell.group.id) ?? 0) + 1);
      }
    }
    if (isShellSettled(shell) || isShellOffline(shell)) continue;
    if (
      shell.hasPendingApprovals ||
      shell.hasPendingUserInput ||
      shell.hasActionableProposedPlan ||
      shell.latestRun?.status === "failed" ||
      shell.runtime?.status === "failed"
    ) {
      youFamilies.add(groupKind === "race" && shell.group ? `race:${shell.group.id}` : root);
    }
  }
  for (const [raceId, activeCount] of raceCounts) {
    if (activeCount < 2) continue;
    const familyKey = `race:${raceId}`;
    if (youFamilies.has(familyKey)) continue;
    for (const key of kept) {
      const shell = byKey.get(key);
      if (
        shell &&
        shell.group?.id === raceId &&
        !isShellSettled(shell) &&
        !isShellOffline(shell) &&
        shell.latestRun?.status === "completed"
      ) {
        youFamilies.add(familyKey);
        break;
      }
    }
  }
  return youFamilies.size;
}

const needYouCountAtom = Atom.make((get) =>
  countNeedYouFamilies(get(environmentThreadShells.quietThreadShellsAtom), get(homeTargetAtom)),
);

/** Files from every thread. Pressing it again goes back, like Mission Control. */
export function ArtifactsSidebarButton() {
  const current = useLocation({ select: (location) => location.pathname === ARTIFACTS_PATH });
  const navigate = useNavigate();
  const actions = useMissionActions();
  const ref = resolveThreadRouteRef(useParams({ strict: false }));
  return (
    <button
      type="button"
      className="mission-scope mission-mcb mission-mcb-next"
      aria-current={current ? "page" : undefined}
      onClick={() => {
        const store = useMissionStore.getState();
        if (current) {
          if (store.activeThreadKey) void actions.open(store.activeThreadKey);
          else void navigate({ to: "/" });
          return;
        }
        if (ref) store.setActiveThreadKey(scopedThreadKey(ref));
        void navigate({ to: ARTIFACTS_PATH });
      }}
    >
      <MissionIcon name="images" />
      <span>Artifacts</span>
    </button>
  );
}

function MissionSidebarButtonView({
  current,
  need,
  onClick,
}: {
  readonly current: boolean;
  readonly need: number;
  readonly onClick: () => void;
}) {
  const [badgeCount, setBadgeCount] = useState(need);
  const badgeRef = useRef<HTMLElement | null>(null);
  if (need > 0 && need !== badgeCount) setBadgeCount(need);
  else if (need === 0 && badgeCount > 0 && prefersReducedMotion()) setBadgeCount(0);
  const badgeLeaving = need === 0 && badgeCount > 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the badge once its exit opacity transition completes
  useEffect(() => {
    if (!badgeLeaving) return;
    const node = badgeRef.current;
    const done = () => setBadgeCount(0);
    const timer = window.setTimeout(done, exitMs(150));
    const onEnd = (event: TransitionEvent) => {
      if (event.target === node && event.propertyName === "opacity") done();
    };
    node?.addEventListener("transitionend", onEnd);
    return () => {
      window.clearTimeout(timer);
      node?.removeEventListener("transitionend", onEnd);
    };
  }, [badgeLeaving]);

  const shownCount = need > 0 ? need : badgeCount;
  return (
    <button
      type="button"
      className="mission-scope mission-mcb"
      aria-current={current ? "page" : undefined}
      onClick={onClick}
    >
      <MissionIcon name="layout-dashboard" />
      <span>Mission Control</span>
      {shownCount > 0 ? (
        <small
          ref={badgeRef}
          className="mission-mcb-badge"
          data-leaving={badgeLeaving ? "" : undefined}
          aria-hidden={badgeLeaving || undefined}
        >
          <span key={shownCount} className="mission-mcb-badge-val">
            {shownCount}
          </span>
        </small>
      ) : null}
    </button>
  );
}

function MissionSidebarButtonLive({
  current,
  onFixtureClick,
}: {
  readonly current: boolean;
  readonly onFixtureClick?: () => void;
}) {
  const navigate = useNavigate();
  const ref = resolveThreadRouteRef(useParams({ strict: false }));
  const actions = useMissionActions();
  const need = useAtomValue(needYouCountAtom);
  function toggle() {
    if (onFixtureClick) return onFixtureClick();
    const store = useMissionStore.getState();
    if (current) {
      if (store.activeThreadKey) void actions.open(store.activeThreadKey);
      else void navigate({ to: "/" });
    } else {
      if (ref) {
        const key = scopedThreadKey(ref);
        store.setActiveThreadKey(key);
        const shells = appAtomRegistry.get(environmentThreadShells.quietThreadShellsAtom);
        store.setCursorKey(findLeadKeyForShells(shells, key));
      }
      void navigate({ to: "/mission" });
    }
  }
  return <MissionSidebarButtonView current={current} need={need} onClick={toggle} />;
}

function MissionSidebarButtonFixture({
  current,
  onFixtureClick,
}: {
  readonly current: boolean;
  readonly onFixtureClick?: () => void;
}) {
  const navigate = useNavigate();
  const families = useMissionFamilies();
  const ref = resolveThreadRouteRef(useParams({ strict: false }));
  const actions = useMissionActions();
  function toggle() {
    if (onFixtureClick) return onFixtureClick();
    const store = useMissionStore.getState();
    if (current) {
      if (store.activeThreadKey) void actions.open(store.activeThreadKey);
      else void navigate({ to: "/" });
    } else {
      if (ref) {
        const key = scopedThreadKey(ref);
        store.setActiveThreadKey(key);
        store.setCursorKey(families.find((family) => family.members.includes(key))?.lead ?? key);
      }
      void navigate({ to: "/mission" });
    }
  }
  const need = families.filter((family) => family.bucket === "you").length;
  return <MissionSidebarButtonView current={current} need={need} onClick={toggle} />;
}

export function MissionSidebarButton({
  fixtureCurrent,
  onFixtureClick,
}: {
  fixtureCurrent?: boolean;
  onFixtureClick?: () => void;
}) {
  const mode = useMissionMode();
  const pathname = useLocation({ select: (location) => location.pathname });
  const current =
    fixtureCurrent ?? (pathname.startsWith("/mission") && pathname !== ARTIFACTS_PATH);
  if (mode === "fixture") {
    return (
      <MissionSidebarButtonFixture
        current={current}
        {...(onFixtureClick ? { onFixtureClick } : {})}
      />
    );
  }
  return (
    <MissionSidebarButtonLive current={current} {...(onFixtureClick ? { onFixtureClick } : {})} />
  );
}
