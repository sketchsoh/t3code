import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { DraftId } from "../composerDraftStore";
import { MeridianActions } from "./MeridianActions";
import { MeridianPresets } from "./MeridianPresets";
import { MeridianSuggestions } from "./MeridianSuggestions";

export function ForkNewThreadLaunchpad({
  draftId,
  runtimeMode,
  hasChanges,
  activeProjectRef,
  onFocusComposer,
}: {
  draftId: DraftId;
  runtimeMode: RuntimeMode;
  hasChanges: boolean;
  activeProjectRef: ScopedProjectRef | null;
  onFocusComposer: () => void;
}) {
  return (
    <div
      data-fork-launchpad=""
      className="chat-composer-lane pointer-events-auto min-h-0 scrollbar-gutter-both overflow-y-auto overscroll-contain pb-6"
    >
      <div className="mx-auto flex max-w-(--chat-content-max-width) flex-col items-center gap-2 py-1">
        <MeridianPresets draftId={draftId} onFocusComposer={onFocusComposer} />
        <MeridianActions
          runtimeMode={runtimeMode}
          draftId={draftId}
          activeProjectRef={activeProjectRef}
        />
        <div className="mt-3 w-full max-w-2xl">
          <MeridianSuggestions
            hasChanges={hasChanges}
            draftId={draftId}
            activeProjectRef={activeProjectRef}
            onFocusComposer={onFocusComposer}
          />
        </div>
      </div>
    </div>
  );
}
