import { useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { KeyboardIcon, LayersIcon, PencilIcon, ZapIcon } from "lucide-react";
import { useRef, useState } from "react";

import { openCommandPalette } from "../commandPaletteBus";
import { MissionNamePopover } from "../components/sidebar/MissionNamePopover";
import { Button } from "../components/ui/button";
import {
  readComposerDraftPrompt,
  type DraftId,
  useComposerDraftStore,
} from "../composerDraftStore";
import { useDraftProjectSelection } from "../hooks/useDraftProjectSelection";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { shortcutLabelForCommand } from "../keybindings";
import { useEnvironmentIdentities } from "../state/environments";
import { useProject } from "../state/entities";
import { primaryServerKeybindingsAtom } from "../state/server";
import { buildTypedGroupId } from "./sidebar/sidebarMissionState";
import { useForkRaceLauncher } from "./sidebar/useForkRaceLauncher";

export function MeridianActions({
  draftId,
  activeProjectRef,
}: {
  readonly runtimeMode: RuntimeMode;
  readonly draftId: DraftId;
  readonly activeProjectRef: ScopedProjectRef | null;
}) {
  const gt = useGT();
  const environmentIdentities = useEnvironmentIdentities();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const draftSession = useComposerDraftStore((state) => state.getDraftSession(draftId));
  const handleNewThread = useNewThreadHandler();

  const missionButtonRef = useRef<HTMLButtonElement>(null);
  const [missionNaming, setMissionNaming] = useState(false);

  const targetProjectRef =
    activeProjectRef ??
    (draftSession ? scopeProjectRef(draftSession.environmentId, draftSession.projectId) : null);

  const targetProject = useProject(targetProjectRef);

  const targetEnvironmentLabel = targetProjectRef
    ? environmentIdentities.find(
        (identity) => identity.environmentId === targetProjectRef.environmentId,
      )?.label
    : undefined;

  const targetProjectLabel = targetProject
    ? targetProject.isScratch
      ? gt`No project`
      : targetProject.title
    : undefined;

  const targetProjectDisplay = [targetProjectLabel, targetEnvironmentLabel]
    .filter(Boolean)
    .join(" · ");

  const { scratchWorkspaceRoot, isScratchDraft, startScratch } = useDraftProjectSelection(
    draftId,
    targetProjectRef,
    targetProject,
  );
  const canScratch = targetProjectRef && scratchWorkspaceRoot !== null && !isScratchDraft;
  const shortcut = shortcutLabelForCommand(keybindings, "commandPalette.toggle");

  const openRaceSetup = useForkRaceLauncher();
  const handleOpenRace = () => {
    if (!targetProjectRef) return;
    openRaceSetup(targetProjectRef, readComposerDraftPrompt(draftId) ?? "");
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <Button
          ref={missionButtonRef}
          type="button"
          variant="ghost"
          size="sm"
          disabled={!targetProjectRef}
          onClick={() => setMissionNaming(true)}
        >
          <LayersIcon className="text-info" />
          {gt`New mission`}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!targetProjectRef}
          onClick={handleOpenRace}
        >
          <ZapIcon className="text-warning" />
          {gt`Race models`}
        </Button>
        {canScratch ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => void startScratch()}>
            <PencilIcon className="text-muted-foreground" />
            {gt`Scratch thread`}
          </Button>
        ) : null}
        <span aria-hidden="true" className="hidden h-3.5 w-px bg-border sm:block" />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={gt`Command palette`}
          title={shortcut ? `${gt`Command palette`} · ${shortcut}` : gt`Command palette`}
          onClick={() => openCommandPalette()}
        >
          <KeyboardIcon />
        </Button>
      </div>
      {missionNaming && targetProjectRef ? (
        <MissionNamePopover
          anchor={missionButtonRef}
          projectName={targetProjectDisplay || undefined}
          onCancel={() => setMissionNaming(false)}
          onContinue={(name) => {
            setMissionNaming(false);
            const group = { id: buildTypedGroupId("mission"), name };
            void handleNewThread(targetProjectRef, { group });
          }}
        />
      ) : null}
    </>
  );
}
