import type { RuntimeMode, ScopedProjectRef } from "@t3tools/contracts";

import { newMessageId, newThreadId } from "../../lib/utils";
import type { threadEnvironment } from "../../state/threads";
import type { ForkRaceLaunchInput } from "./ForkRaceModelsDialog";
import { buildTypedGroupId } from "./sidebarMissionState";

export type StartRaceTurnFn = (
  args: Parameters<typeof threadEnvironment.startTurn.run>[1],
) => Promise<{ readonly _tag: string }>;

export async function launchForkRace({
  projectRef,
  input,
  runtimeMode,
  startTurn,
}: {
  readonly projectRef: ScopedProjectRef;
  readonly input: ForkRaceLaunchInput;
  readonly runtimeMode: RuntimeMode;
  readonly startTurn: StartRaceTurnFn;
}) {
  const group = { id: buildTypedGroupId("race"), name: input.name };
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
              group,
            },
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
