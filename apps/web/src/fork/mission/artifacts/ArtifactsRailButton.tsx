/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */

import { useMissionStore } from "../stores";
import { MissionIcon } from "../ui";
import "./artifacts.css";

export function ArtifactsRailButton({ threadKey }: { readonly threadKey?: string | null }) {
  const rail = useMissionStore((state) => state.rail);
  const toggleRail = useMissionStore((state) => state.toggleRail);
  return (
    <button
      type="button"
      className="mission-scope mission-ctl"
      aria-label="Artifacts"
      aria-pressed={rail === "artifacts"}
      data-thread-key={threadKey ?? undefined}
      onClick={() => toggleRail("artifacts")}
    >
      <MissionIcon name="images" />
    </button>
  );
}
