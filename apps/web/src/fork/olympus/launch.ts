import { DEFAULT_RUNTIME_MODE, type RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { type EnvironmentId, type ProjectId, type ThreadId } from "@t3tools/contracts/baseSchemas";

import { newMessageId, newThreadId } from "../../lib/utils";
import type { threadEnvironment } from "../../state/threads";
import { GODS, type GodId } from "../cabins/cabins";
import {
  createOlympusGroup,
  OLYMPUS_MIN_SEATS,
  olympusMeetingTitle,
  olympusPrompt,
} from "./olympus";

export type StartOlympusTurnFn = (
  args: Parameters<typeof threadEnvironment.startTurn.run>[1],
) => Promise<{ readonly _tag: string }>;

export interface OlympusStartGuard {
  readonly run: <T>(
    task: () => Promise<T>,
  ) => Promise<{ readonly started: true; readonly value: T } | { readonly started: false }>;
  readonly isInFlight: () => boolean;
}

export function createOlympusStartGuard(): OlympusStartGuard {
  let inFlight = false;
  return {
    isInFlight: () => inFlight,
    async run<T>(task: () => Promise<T>) {
      if (inFlight) return { started: false };
      inFlight = true;
      try {
        const value = await task();
        return { started: true, value };
      } finally {
        inFlight = false;
      }
    },
  };
}

export const olympusStartGuard = createOlympusStartGuard();

export async function launchOlympusMeeting({
  environmentId,
  projectId,
  projectName,
  question,
  seats,
  rounds,
  runtimeMode = DEFAULT_RUNTIME_MODE,
  startTurn,
  guard = olympusStartGuard,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly question: string;
  readonly seats: readonly GodId[];
  readonly rounds?: number | undefined;
  /** A meeting runs unattended, so a mode that asks first would leave it waiting. */
  readonly runtimeMode?: RuntimeMode | undefined;
  readonly startTurn: StartOlympusTurnFn;
  readonly guard?: OlympusStartGuard;
}): Promise<
  | { readonly ok: true; readonly threadId: ThreadId }
  | { readonly ok: false; readonly reason: "duplicate" | "invalid" | "failed" }
> {
  const trimmed = question.trim();
  if (!trimmed || seats.length < OLYMPUS_MIN_SEATS) {
    return { ok: false, reason: "invalid" };
  }

  const guarded = await guard.run(async () => {
    const threadId = newThreadId();
    const createdAt = new Date().toISOString();
    const title = olympusMeetingTitle(trimmed);
    const group = createOlympusGroup();
    const modelSelection = GODS.hermes.chat;
    const interactionMode = "default" as const;
    const prompt = olympusPrompt({
      question: trimmed,
      seats,
      project: projectName,
      rounds,
    });

    const result = await startTurn({
      environmentId,
      input: {
        threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: prompt,
          attachments: [],
        },
        modelSelection,
        titleSeed: title,
        runtimeMode,
        interactionMode,
        bootstrap: {
          createThread: {
            projectId,
            title,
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
  });

  if (!guarded.started) {
    return { ok: false, reason: "duplicate" };
  }
  if (guarded.value === null) {
    return { ok: false, reason: "failed" };
  }
  return { ok: true, threadId: guarded.value };
}
