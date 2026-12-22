/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { MissionThread } from "./model";
import type { MissionHarness } from "./source";

const RUN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const DRIVER_NAME_MAP: Readonly<Record<string, string>> = {
  codex: "Codex",
  claudeAgent: "Claude",
  antigravity: "Antigravity",
  opencode: "OpenCode",
  pi: "Pi",
  cursor: "Cursor",
  grok: "Grok",
  kiro: "Kiro",
  muse: "Muse Code",
  fx: "fx",
  acpRegistry: "ACP agent",
};

export function raceHasWinner(runs: readonly Pick<MissionThread, "won">[]): boolean {
  return runs.some((run) => run.won);
}

/** Strips any cabin owner prefix so moving a race between cabins keeps its stable identity. */
export function canonicalRaceId(raceId: string | null | undefined): string {
  if (!raceId) return "";
  const match = /^race-cabin_[a-z]+-(.+)$/.exec(raceId);
  return match ? `race-${match[1]}` : raceId;
}

/** Deterministic FNV-1a 32-bit hash of canonical raceId + threadKey so Run A is not always the first model. */
export function hashRaceRun(raceId: string, threadKey: string): number {
  const input = `${canonicalRaceId(raceId)}\0${threadKey}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function orderRaceRuns<T extends Pick<MissionThread, "key" | "raceId">>(
  runs: readonly T[],
  raceId: string | null,
): readonly T[] {
  return [...runs].toSorted((left, right) => {
    const leftHash = hashRaceRun(raceId ?? left.raceId ?? "", left.key);
    const rightHash = hashRaceRun(raceId ?? right.raceId ?? "", right.key);
    if (leftHash !== rightHash) return leftHash - rightHash;
    return left.key.localeCompare(right.key);
  });
}

export function raceRunLetter(index: number): string {
  return RUN_LETTERS[index] ?? String(index + 1);
}

export function raceRunName(index: number): string {
  return `Run ${raceRunLetter(index)}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collectHiddenTokens(
  runs: readonly MissionThread[],
  harnesses: readonly MissionHarness[],
): readonly string[] {
  const tokens = new Set<string>();
  const add = (value: string | null | undefined) => {
    const trimmed = value?.trim();
    if (!trimmed || trimmed.length < 2) return;
    tokens.add(trimmed);
  };
  for (const run of runs) {
    add(run.model);
    add(run.driverKind);
    add(DRIVER_NAME_MAP[run.driverKind]);
    add(run.providerInstanceId);
    const harness = harnesses.find(
      (candidate) =>
        candidate.environmentId === run.environmentId &&
        candidate.providerInstanceId === run.providerInstanceId,
    );
    if (harness) {
      add(harness.label);
      add(DRIVER_NAME_MAP[harness.driverKind]);
      for (const option of harness.modelOptions ?? []) {
        if (option.slug === run.model || option.name === run.model) {
          add(option.slug);
          add(option.name);
        }
      }
    }
  }
  return [...tokens].toSorted((a, b) => b.length - a.length);
}

/** Strips model, harness, and driver names from race titles or captions while Mist is active. */
export function maskMistText(
  text: string,
  runs: readonly MissionThread[],
  harnesses: readonly MissionHarness[],
  fallback = "Race",
): string {
  if (!text) return fallback;
  const tokens = collectHiddenTokens(runs, harnesses);
  let masked = text;
  for (const token of tokens) {
    const pattern = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(token)}(?![A-Za-z0-9])`, "gi");
    masked = masked.replace(pattern, "");
  }
  masked = masked
    .replace(/\(\s*\)/g, "")
    .replace(/\[\s*\]/g, "")
    .replace(/\s*[-–—:/|·,]+\s*(?=$)/g, "")
    .replace(/^\s*[-–—:/|·,]+\s*/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return masked.length > 0 ? masked : fallback;
}

export function isMistActive(
  raceId: string | null,
  runs: readonly Pick<MissionThread, "won">[],
  blindByRace: Readonly<Record<string, boolean>>,
): boolean {
  if (raceId !== null) {
    const canonical = canonicalRaceId(raceId);
    if (canonical in blindByRace) return blindByRace[canonical] === true;
    if (raceId in blindByRace) return blindByRace[raceId] === true;
  }
  return !raceHasWinner(runs);
}
