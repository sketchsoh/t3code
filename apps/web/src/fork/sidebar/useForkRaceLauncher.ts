import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useMissionStore } from "../mission/stores";

export function useForkRaceLauncher() {
  const navigate = useNavigate();
  return (project: ScopedProjectRef, prompt = "") => {
    const store = useMissionStore.getState();
    store.openRace({ mode: "setup", raceId: null, prompt });
    store.setRaceState({ projectId: scopedProjectKey(project), selections: [] });
    void navigate({ to: "/mission/race" });
  };
}
