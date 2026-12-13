import { EnvironmentId, ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import "../index.css";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import { MeridianActions } from "./MeridianActions";
import { launchForkRace, type StartRaceTurnFn } from "./sidebar/launchForkRace";

const ENV_ID = EnvironmentId.make("env-local");
const PROJECT_ID = ProjectId.make("proj-1");
const DRAFT_ID = DraftId.make("draft-meridian-actions");
const ACTIVE_PROJECT_REF = { environmentId: ENV_ID, projectId: PROJECT_ID } as const;

it("disables project actions when no active project is available and hides Scratch thread", async () => {
  await using screen = await render(
    <MeridianActions runtimeMode="full-access" draftId={DRAFT_ID} activeProjectRef={null} />,
  );

  await expect.element(screen.getByRole("button", { name: "New mission" })).toBeDisabled();
  await expect.element(screen.getByRole("button", { name: "Race models" })).toBeDisabled();
  await expect.element(screen.getByRole("button", { name: "Command palette" })).toBeEnabled();
  await expect
    .element(screen.getByRole("button", { name: "Scratch thread" }))
    .not.toBeInTheDocument();
});

it("opens MissionNamePopover and prefills ForkRaceModelsDialog from the active draft without mutating it", async () => {
  useComposerDraftStore.getState().setPrompt(DRAFT_ID, "Compare two implementations");
  using _resetDraft = {
    [Symbol.dispose]: () => {
      useComposerDraftStore.getState().setPrompt(DRAFT_ID, "");
    },
  };

  await using screen = await render(
    <MeridianActions
      runtimeMode="full-access"
      draftId={DRAFT_ID}
      activeProjectRef={ACTIVE_PROJECT_REF}
    />,
  );

  await screen.getByRole("button", { name: "New mission" }).click();
  await expect.element(screen.getByRole("textbox", { name: "Mission name" })).toBeVisible();
  await screen.getByRole("button", { name: "Cancel" }).click();

  await screen.getByRole("button", { name: "Race models" }).click();
  await expect
    .element(screen.getByRole("textbox", { name: "Prompt" }))
    .toHaveValue("Compare two implementations");
  await screen.getByRole("button", { name: "Cancel" }).click();

  expect(useComposerDraftStore.getState().getComposerDraft(DRAFT_ID)?.prompt).toBe(
    "Compare two implementations",
  );
});

it("launchForkRace starts one turn per model selection in a race group", async () => {
  const startTurn = vi.fn<StartRaceTurnFn>(async () => ({ _tag: "Success" }));
  const { firstCreatedThreadId, failedModels } = await launchForkRace({
    projectRef: ACTIVE_PROJECT_REF,
    input: {
      name: "Bench",
      prompt: "Compare two implementations",
      selections: [
        { instanceId: ProviderInstanceId.make("claude"), model: "claude-sonnet" },
        { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
      ],
    },
    runtimeMode: "approval-required",
    startTurn,
  });

  expect(firstCreatedThreadId).not.toBeNull();
  expect(failedModels).toEqual([]);
  for (const [turn] of startTurn.mock.calls) {
    expect(turn.input.runtimeMode).toBe("approval-required");
    expect(turn.input.bootstrap?.createThread?.runtimeMode).toBe("approval-required");
  }
  expect(startTurn).toHaveBeenCalledTimes(2);
  const firstCall = startTurn.mock.calls[0]?.[0];
  expect(firstCall?.environmentId).toBe(ENV_ID);
  expect(firstCall?.input.message.text).toBe("Compare two implementations");
  expect(firstCall?.input.bootstrap?.createThread?.group?.id.startsWith("race-")).toBe(true);
  expect(firstCall?.input.bootstrap?.createThread?.group?.name).toBe("Bench");
});
