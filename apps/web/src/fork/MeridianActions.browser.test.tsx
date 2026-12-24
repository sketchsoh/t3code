import { useMissionStore } from "./mission/stores";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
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

it("opens MissionNamePopover and prefills race setup from the active draft without mutating it", async () => {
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
  expect(useMissionStore.getState().race).toMatchObject({
    mode: "setup",
    prompt: "Compare two implementations",
  });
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
    projectCwd: "/repo",
    baseBranch: "trunk",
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

it("launchForkRace refuses missing project folder or base branch and normalizes group name (N9/N10)", async () => {
  const startTurn = vi.fn<StartRaceTurnFn>(async () => ({ _tag: "Success" }));
  const selections = [
    { instanceId: ProviderInstanceId.make("claude"), model: "claude-sonnet" },
    { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
  ];

  const missingBranch = await launchForkRace({
    projectRef: ACTIVE_PROJECT_REF,
    input: { name: "Bench", prompt: "Compare", selections },
    runtimeMode: "approval-required",
    projectCwd: "/repo",
    baseBranch: "   ",
    startTurn,
  });
  expect(missingBranch.firstCreatedThreadId).toBeNull();
  expect(missingBranch.failedModels).toEqual(["claude-sonnet", "gpt-5"]);
  expect(startTurn).not.toHaveBeenCalled();

  const missingCwd = await launchForkRace({
    projectRef: ACTIVE_PROJECT_REF,
    input: { name: "Bench", prompt: "Compare", selections },
    runtimeMode: "approval-required",
    projectCwd: "",
    baseBranch: "master",
    startTurn,
  });
  expect(missingCwd.firstCreatedThreadId).toBeNull();
  expect(missingCwd.failedModels).toEqual(["claude-sonnet", "gpt-5"]);
  expect(startTurn).not.toHaveBeenCalled();

  await launchForkRace({
    projectRef: ACTIVE_PROJECT_REF,
    input: { name: "Bench\nline two  ", prompt: "Compare", selections },
    runtimeMode: "approval-required",
    projectCwd: "/repo",
    baseBranch: "master",
    startTurn,
  });
  expect(startTurn.mock.calls[0]?.[0]?.input.bootstrap?.createThread?.group?.name).toBe(
    "Bench line two",
  );
  expect(startTurn.mock.calls[0]?.[0]?.input.bootstrap?.prepareWorktree?.baseBranch).toBe("master");
});
