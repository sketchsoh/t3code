/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI uses local styles */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { useQuietThreadShells } from "../../../state/entities";
import { classifyThreadGroupKind } from "../../sidebar/sidebarMissionState";
import { missionThreadKey } from "../model";
import {
  useMissionActions,
  useMissionFamilies,
  useMissionMode,
  useMissionThreads,
} from "../source";
import { MissionIcon } from "../ui";
import "./graph.css";

type Props = { readonly threadKey: string; readonly fixture?: boolean };

function shellParentKey(
  shell: EnvironmentThreadShell,
  byKey: ReadonlyMap<string, EnvironmentThreadShell>,
): string | null {
  const env = String(shell.environmentId);
  if (shell.lineage.sideChat === true || shell.lineage.relationshipToParent === "subagent") {
    const parentId = shell.lineage.parentThreadId;
    if (parentId === null) return null;
    const key = missionThreadKey(env, String(parentId));
    return byKey.has(key) ? key : null;
  }
  if (shell.delegatedFrom !== undefined && shell.delegatedFrom !== null) {
    const key = missionThreadKey(
      String(shell.delegatedFrom.environmentId),
      String(shell.delegatedFrom.threadId),
    );
    return byKey.has(key) ? key : null;
  }
  return null;
}

function liveShellMap(shells: readonly EnvironmentThreadShell[]) {
  const byKey = new Map<string, EnvironmentThreadShell>();
  for (const shell of shells) {
    if (shell.archivedAt !== null || shell.deletedAt !== null) continue;
    if (shell.lineage.workflowStep === true || shell.workflowRun !== null) continue;
    if (
      shell.lineage.relationshipToParent === "subagent" &&
      shell.source.creationSource === "provider"
    ) {
      continue;
    }
    const key = missionThreadKey(String(shell.environmentId), String(shell.id));
    if (!byKey.has(key)) byKey.set(key, shell);
  }
  return byKey;
}

function FamilyBreadcrumbLive({ threadKey }: Props) {
  const shells = useQuietThreadShells();
  const actions = useMissionActions();
  const byKey = liveShellMap(shells);
  const current = byKey.get(threadKey);
  let lead: { readonly key: string; readonly title: string } | null = null;
  if (current) {
    let cursorKey = threadKey;
    let cursor = current;
    const seen = new Set<string>();
    while (!seen.has(cursorKey)) {
      seen.add(cursorKey);
      const parentKey = shellParentKey(cursor, byKey);
      if (parentKey === null) break;
      const parent = byKey.get(parentKey);
      if (!parent) break;
      cursorKey = parentKey;
      cursor = parent;
    }
    const groupKind = cursor.group ? classifyThreadGroupKind(cursor.group.id) : null;
    if (cursorKey !== threadKey && groupKind !== "race") {
      lead = { key: cursorKey, title: cursor.title };
    }
  }
  if (!lead) return null;
  return (
    <>
      <button
        key={lead.key}
        type="button"
        className="mission-scope mission-up inline-flex min-w-0 max-w-full cursor-pointer items-center truncate rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        onClick={() => void actions.open(lead.key)}
      >
        {lead.title}
      </button>
      <i aria-hidden className="not-italic opacity-60">
        /
      </i>
    </>
  );
}

function FamilyBreadcrumbFixture({ threadKey }: Props) {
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

export function FamilyBreadcrumb(props: Props) {
  if (useMissionMode() === "fixture") return <FamilyBreadcrumbFixture {...props} />;
  return <FamilyBreadcrumbLive {...props} />;
}

function SiblingArrowsView({
  keys,
  threadKey,
  onOpen,
}: {
  readonly keys: readonly string[];
  readonly threadKey: string;
  readonly onOpen: (key: string) => void;
}) {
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
              if (target) onOpen(target);
            }}
          >
            <MissionIcon name={delta < 0 ? "chevron-left" : "chevron-right"} />
          </button>
        );
      })}
    </span>
  );
}

function SiblingArrowsLive({ threadKey }: Props) {
  const shells = useQuietThreadShells();
  const actions = useMissionActions();
  const byKey = liveShellMap(shells);
  const current = byKey.get(threadKey);
  const parent = current ? shellParentKey(current, byKey) : null;
  if (!parent) return null;
  const keys: string[] = [];
  for (const [key, shell] of byKey) {
    if (shellParentKey(shell, byKey) === parent) keys.push(key);
  }
  return (
    <SiblingArrowsView
      keys={keys}
      threadKey={threadKey}
      onOpen={(target) => void actions.open(target)}
    />
  );
}

function SiblingArrowsFixture({ threadKey, fixture }: Props) {
  const threads = useMissionThreads(),
    families = useMissionFamilies(),
    actions = useMissionActions();
  const parent = threads.get(threadKey)?.parentKey;
  if (!parent && !fixture) return null;
  const keys = parent
    ? [...threads.values()].filter((t) => t.parentKey === parent).map((t) => t.key)
    : families.map((f) => f.lead);
  return (
    <SiblingArrowsView
      keys={keys}
      threadKey={threadKey}
      onOpen={(target) => void actions.open(target)}
    />
  );
}

export function SiblingArrows(props: Props) {
  if (useMissionMode() === "fixture") return <SiblingArrowsFixture {...props} />;
  return <SiblingArrowsLive {...props} />;
}
