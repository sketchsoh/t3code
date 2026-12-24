import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";

import { newMessageId, newThreadId } from "../../lib/utils";
import type { threadEnvironment } from "../../state/threads";

import { buildTypedGroupId } from "./sidebarMissionState";

interface ForkRaceLaunchInput {
  readonly name: string;
  readonly prompt: string;
  readonly selections: readonly ModelSelection[];
  readonly standalone?: boolean;
}
export type StartRaceTurnFn = (
  args: Parameters<typeof threadEnvironment.startTurn.run>[1],
) => Promise<{ readonly _tag: string }>;

export async function launchForkRace({
  projectRef,
  input,
  runtimeMode,
  projectCwd,
  baseBranch,
  startFromOrigin,
  repositories,
  startTurn,
}: {
  readonly projectRef: ScopedProjectRef;
  readonly input: ForkRaceLaunchInput;
  readonly runtimeMode: RuntimeMode;
  readonly projectCwd: string;
  readonly baseBranch: string;
  readonly startFromOrigin?: boolean;
  readonly repositories?: ReadonlyArray<{ readonly path: string }>;
  readonly startTurn: StartRaceTurnFn;
}) {
  if (!projectCwd.trim() || !baseBranch.trim())
    return {
      firstCreatedThreadId: null,
      failedModels: input.selections.map((selection) => selection.model),
    };
  const groupName =
    input.name
      .replace(/[\p{Cc}\s]+/gu, " ")
      .trim()
      .slice(0, 80)
      .trim() || "Race";
  const group = { id: buildTypedGroupId("race"), name: groupName };
  const createdAt = new Date().toISOString();
  const interactionMode = "default" as const;
  const launches = await Promise.allSettled(
    input.selections.map(async (modelSelection) => {
      const threadId = newThreadId();
      const result = await startTurn({
        environmentId: projectRef.environmentId,
        input: {
          threadId,
          message: {
            messageId: newMessageId(),
            role: "user",
            text: input.prompt,
            attachments: [],
          },
          runtimeMode,
          interactionMode,
          bootstrap: {
            createThread: {
              projectId: projectRef.projectId,
              title: `${input.name} (${modelSelection.model})`,
              modelSelection,
              runtimeMode,
              interactionMode,
              branch: null,
              worktreePath: null,
              createdAt,
              ...(!input.standalone ? { group } : {}),
            },
            prepareWorktree: {
              projectCwd,
              baseBranch,
              requireWorktree: true,
              ...(startFromOrigin ? { startFromOrigin: true } : {}),
              ...(repositories ? { repositories } : {}),
            },
            runSetupScript: true,
          },
          createdAt,
        },
      });
      return result._tag === "Success" ? threadId : null;
    }),
  );
  const created = launches.map((result) => (result.status === "fulfilled" ? result.value : null));
  const failedModels = input.selections
    .filter((_, index) => !created[index])
    .map((selection) => selection.model);
  return { firstCreatedThreadId: created.find((id) => id !== null) ?? null, failedModels };
}
