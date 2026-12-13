/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { RuntimeMode, ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts";

import { toastManager } from "../../components/ui/toast";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import type { ForkRaceLaunchInput } from "./ForkRaceModelsDialog";
import { launchForkRace } from "./launchForkRace";

export function useForkRaceLauncher({
  projectRef,
  runtimeMode,
  onLaunched,
}: {
  readonly projectRef: ScopedProjectRef | null;
  readonly runtimeMode: RuntimeMode;
  readonly onLaunched: (firstThreadRef: ScopedThreadRef) => void;
}) {
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn);

  return async (input: ForkRaceLaunchInput): Promise<boolean> => {
    if (!projectRef) return false;
    const { firstCreatedThreadId, failedModels } = await launchForkRace({
      projectRef,
      input,
      runtimeMode,
      startTurn,
    });
    if (firstCreatedThreadId === null) {
      toastManager.add({ type: "error", title: "Could not start the race" });
      return false;
    }
    if (failedModels.length > 0) {
      toastManager.add({
        type: "error",
        title: `Failed to start ${failedModels.join(", ")}`,
      });
    }
    onLaunched(scopeThreadRef(projectRef.environmentId, firstCreatedThreadId));
    return true;
  };
}
