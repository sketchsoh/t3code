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
