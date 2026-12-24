/* oxlint-disable t3code/no-untranslated-copy -- fork cabins feature copy */
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import { useRef } from "react";

import { toastManager } from "../../components/ui/toast";
import {
  type ComposerThreadTarget,
  composerDraftHasNonPromptContent,
  useComposerDraftStore,
} from "../../composerDraftStore";
import {
  awaitAttachmentUploads,
  getUploadedAttachments,
  refreshExpiredAttachmentUploads,
} from "../../lib/attachmentUploadQueue";
import { useMissionActions } from "../mission/source";
import { useGodBoardStore } from "./board";
import { GODS, type GodId } from "./cabins";

/**
 * Routes composer sends while a job is open on the god's board.
 * When target mode is "job", sends text and attached files to that job in Dern's exact words.
 * When target mode is "god", lets the ordinary composer send run (including files and images)
 * and confirms with a toast while keeping the open job in view.
 */
export function useGodCardReply(god: GodId | null, target: ComposerThreadTarget) {
  const actions = useMissionActions();
  const sendingFiles = useRef(false);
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
    const refuse = () => {
      toastManager.add({
        type: "warning",
        title: "This can’t be sent to a job card yet",
        description: `Switch to ${GODS[god].name} above the composer, or click Open thread.`,
      });
      return true;
    };
    const sendWithFiles = async (
      jobKey: string,
      message: string,
      images: Parameters<typeof getUploadedAttachments>[0]["images"],
      jobEnvironmentId: Parameters<typeof getUploadedAttachments>[0]["environmentId"],
    ) => {
      await refreshExpiredAttachmentUploads({
        environmentId: jobEnvironmentId,
        images,
        draftTarget: target,
      });
      await awaitAttachmentUploads(images.map((image) => image.id));
      const uploaded = getUploadedAttachments({ environmentId: jobEnvironmentId, images });
      const result = uploaded
        ? await actions.message(jobKey, message, uploaded as readonly ChatAttachment[])
        : { ok: false as const, error: "Wait for the upload, or remove the failed file." };
      if (result.ok) {
        const latest = useComposerDraftStore.getState();
        const typed = latest.getComposerDraft(target)?.prompt ?? "";
        latest.clearComposerContent(target);
        // Text typed while the files uploaded stays.
        if (typed.trim() !== message) latest.setPrompt(target, typed);
        return;
      }
      toastManager.add({
        type: "error",
        title: "Your reply was not sent",
        ...(result.error ? { description: result.error } : {}),
      });
    };
    const files = [...draft.images, ...draft.files];
    const onlyFiles = !composerDraftHasNonPromptContent({
      ...draft,
      images: [],
      files: [],
      persistedAttachments: [],
    });
    const environmentId = parseScopedThreadKey(key)?.environmentId;
    if (files.length === 0 && composerDraftHasNonPromptContent(draft)) {
      return refuse();
    }
    if (files.length > 0) {
      if (!onlyFiles || !environmentId) return refuse();
      if (sendingFiles.current) return true;
      sendingFiles.current = true;
      void sendWithFiles(key, text, files, environmentId).finally(() => {
        sendingFiles.current = false;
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
