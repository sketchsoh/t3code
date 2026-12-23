/* oxlint-disable t3code/no-untranslated-copy -- fork cabins feature copy */
import { toastManager } from "../../components/ui/toast";
import {
  type ComposerThreadTarget,
  composerDraftHasNonPromptContent,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { useMissionActions } from "../mission/source";
import { useGodBoardStore } from "./board";
import { GODS, type GodId } from "./cabins";

/**
 * Routes composer sends while a job is open on the god's board.
 * When target mode is "job", sends plain text directly to that job in Dern's exact words.
 * When target mode is "god", lets the ordinary composer send run (including files and images)
 * and confirms with a toast while keeping the open job in view.
 */
export function useGodCardReply(god: GodId | null, target: ComposerThreadTarget) {
  const actions = useMissionActions();
  return (event?: { preventDefault: () => void }): boolean => {
    if (god === null) return false;
    const boardState = useGodBoardStore.getState();
    const key = boardState.openKey[god] ?? null;
    if (key === null) return false;
    const mode = boardState.replyMode[god] ?? "job";
    if (mode === "god") {
      toastManager.add({
        type: "success",
        title: `Sent to ${GODS[god].name}`,
        description: "The open job stayed put. Switch back to the board to read the reply.",
      });
      return false;
    }
    const store = useComposerDraftStore.getState();
    const draft = store.getComposerDraft(target);
    const text = draft?.prompt.trim() ?? "";
    if (!draft || (text === "" && !composerDraftHasNonPromptContent(draft))) return false;
    event?.preventDefault();
    if (composerDraftHasNonPromptContent(draft)) {
      toastManager.add({
        type: "warning",
        title: "Files can’t be sent to a job card yet",
        description: `Switch to ${GODS[god].name} above the composer, or click Open thread.`,
      });
      return true;
    }
    const sent = draft.prompt;
    store.clearComposerContent(target);
    void actions.message(key, text).then((result) => {
      if (result.ok) return;
      const latest = useComposerDraftStore.getState();
      // Text typed since then stays; the unsent message goes back above it.
      const typed = latest.getComposerDraft(target)?.prompt ?? "";
      latest.setPrompt(target, typed.trim() === "" ? sent : `${sent}\n\n${typed}`);
      toastManager.add({
        type: "error",
        title: "Your reply was not sent",
        ...(result.error ? { description: result.error } : {}),
      });
    });
    return true;
  };
}
