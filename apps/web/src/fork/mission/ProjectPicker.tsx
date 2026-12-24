/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- fork Mission pages avoid upstream locale catalogs and use classes from mission.css */
import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef, scopedProjectKey } from "@t3tools/client-runtime/environment";
import {
  isPickableProjectMember,
  pickableProjectGroups,
} from "@t3tools/client-runtime/state/project-grouping";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { type ScopedProjectRef } from "@t3tools/contracts/environment";
import { useRef, useState } from "react";

import { DraftHeroProjectPicker } from "../../components/chat/DraftHeroHeadline";
import { useSortedProjectGroups } from "../../components/CommandPaletteLookups";
import { projectGroupsSpanEnvironments } from "../../sidebarProjectGrouping";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { environmentSummaries } from "../../state/presentation";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { machineLabelWithPlace } from "./places";
import { GhostButton, MissionMenu } from "./ui";

interface MissionProjectProps {
  readonly value: ScopedProjectRef | null;
  readonly onChange: (project: ScopedProjectRef) => void;
}

function useProjectGroups(value: ScopedProjectRef | null) {
  const { environments } = useEnvironments();
  const groups = useSortedProjectGroups(
    new Map(environments.map((entry) => [entry.environmentId, entry.label] as const)),
  );
  const key = value === null ? null : scopedProjectKey(value);
  const active =
    groups.find((group) => group.memberProjectRefs.some((ref) => scopedProjectKey(ref) === key)) ??
    null;
  return { environments, groups, active };
}

/** T3 Code's own project picker from the new thread page, for Mission pages. */
export function MissionProjectPicker({
  value,
  onChange,
  allowNoProject = false,
}: MissionProjectProps & {
  /** Offers T3 Code's Scratch folder as "No project". */
  readonly allowNoProject?: boolean;
}) {
  const { environments, groups, active } = useProjectGroups(value);
  const scratch = allowNoProject
    ? groups
        .filter((group) => group.isScratch)
        .flatMap((group) => group.memberProjects)
        .find((project) => value === null || project.environmentId === value.environmentId)
    : undefined;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  return (
    <DraftHeroProjectPicker
      launchpad
      triggerRef={triggerRef}
      onStartScratch={
        scratch && active?.isScratch !== true
          ? () => onChange(scopeProjectRef(scratch.environmentId, scratch.id))
          : null
      }
      pickableGroups={pickableProjectGroups(groups).filter((group) => !group.isScratch)}
      activeProjectRef={value}
      activeProjectKey={active?.projectKey ?? ""}
      resolvedProjectTitle={active?.displayName ?? null}
      isScratchDraft={active?.isScratch === true}
      showProjectEnvironments={projectGroupsSpanEnvironments(groups)}
      primaryEnvironmentId={primaryEnvironmentId}
      environmentMachineById={
        new Map(
          environments.map(
            (entry) =>
              [entry.environmentId, resolveEnvironmentMachineKind(entry.serverConfig)] as const,
          ),
        )
      }
      keybindings={keybindings}
      scratchWorkspaceRootFor={() => null}
      onSelectProject={(project) => onChange(scopeProjectRef(project.environmentId, project.id))}
    />
  );
}

/** Which machine runs it, for a project that lives on several. */
export function MissionMachinePicker({ value, onChange }: MissionProjectProps) {
  const { environments, active } = useProjectGroups(value);
  const connected = new Set(useAtomValue(environmentSummaries.connectedEnvironmentIdsAtom));
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  if (value === null) return null;
  const labelFor = (environmentId: ScopedProjectRef["environmentId"]) =>
    machineLabelWithPlace(
      environments.find((entry) => entry.environmentId === environmentId)?.label ??
        "Unknown machine",
    );
  const members = active?.memberProjects.filter(isPickableProjectMember) ?? [];
  const machineCount = new Set(members.map((project) => project.environmentId)).size;
  if (members.length < 2) {
    return <span className="mission-muted">{labelFor(value.environmentId)}</span>;
  }
  return (
    <>
      <GhostButton
        trail="chevron-down"
        aria-label={`Machine: ${labelFor(value.environmentId)}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          setAnchor(event.currentTarget);
          setOpen(!open);
        }}
      >
        {labelFor(value.environmentId)}
      </GhostButton>
      <MissionMenu
        open={open}
        anchor={anchor}
        width={300}
        onClose={() => setOpen(false)}
        items={members.map((project) => ({
          key: scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
          label: labelFor(project.environmentId),
          // One machine can hold several checkouts of a project.
          description: connected.has(project.environmentId)
            ? machineCount < members.length
              ? project.workspaceRoot
              : undefined
            : "Offline",
          checked: project.environmentId === value.environmentId && project.id === value.projectId,
          onSelect: () => {
            setOpen(false);
            onChange(scopeProjectRef(project.environmentId, project.id));
          },
        }))}
      />
    </>
  );
}
