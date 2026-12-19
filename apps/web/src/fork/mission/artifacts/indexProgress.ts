import { create } from "zustand";

import type { MissionArtifact } from "../source";

export interface ArtifactIndexProgress {
  readonly read: number;
  readonly total: number;
  readonly notLoaded: number;
  readonly loading: boolean;
  readonly retry: () => void;
  readonly older: number;
  readonly readOlder: () => void;
}

export const threadsRead = new WeakMap<readonly MissionArtifact[], number>();
export const artifactIndexProgress = new WeakMap<
  readonly MissionArtifact[],
  ArtifactIndexProgress
>();
export const previewRetryHandlers = new Map<string, () => void>();
/** Reads a thread's older messages again, by thread key. */
export const artifactRetries = new Map<string, () => void>();

interface ArtifactStatus {
  /** Files that no longer exist anywhere, by artifact id. */
  readonly gone: ReadonlySet<string>;
  readonly reading: Readonly<Record<string, "reading" | "failed">>;
  readonly setGone: (id: string, gone: boolean) => void;
  readonly setReading: (key: string, state: "reading" | "failed" | null) => void;
}

export const useArtifactStatus = create<ArtifactStatus>((set) => ({
  gone: new Set(),
  reading: {},
  setGone: (id, gone) =>
    set((state) => {
      if (state.gone.has(id) === gone) return state;
      const next = new Set(state.gone);
      if (gone) next.add(id);
      else next.delete(id);
      return { gone: next };
    }),
  setReading: (key, value) =>
    set((state) => {
      const { [key]: _previous, ...reading } = state.reading;
      return { reading: value === null ? reading : { ...reading, [key]: value } };
    }),
}));
