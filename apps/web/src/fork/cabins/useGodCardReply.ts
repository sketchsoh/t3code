/* oxlint-disable t3code/no-untranslated-copy -- fork cabins feature copy */
import { toastManager } from "../../components/ui/toast";
import {
  type ComposerThreadTarget,
  composerDraftHasNonPromptContent,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { useMissionActions } from "../mission/source";
import { useGodBoardStore } from "./board";
import type { GodId } from "./cabins";

/**
 * Sends the composer's text to the job open on the god's board, in Dern's exact words, instead of
 * through the god. Returns whether it took the message; false leaves it to the ordinary send.
 */
export function useGodCardReply(god: GodId | null, target: ComposerThreadTarget) {
  const actions = useMissionActions();
  return (event?: { preventDefault: () => void }): boolean => {
    const key = god === null ? null : (useGodBoardStore.getState().openKey[god] ?? null);
    if (key === null) return false;
    const store = useComposerDraftStore.getState();
    const draft = store.getComposerDraft(target);
    const text = draft?.prompt.trim() ?? "";
    if (!draft || (text === "" && !composerDraftHasNonPromptContent(draft))) return false;
    event?.preventDefault();
    if (composerDraftHasNonPromptContent(draft)) {
      toastManager.add({
        type: "warning",
        title: "Files can’t be sent from the board",
        description: "Open the thread to send them, or choose Ask something new.",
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
