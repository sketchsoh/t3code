export type MissionFixtureSurface = "overview" | "review" | "race" | "race-setup" | "thread";

export interface MissionFixtureSearch {
  readonly surface?: MissionFixtureSurface;
  readonly rail?: "artifacts" | "details";
  readonly drawer?: "timeline" | "terminal";
  readonly thread?: string;
  readonly race?: string;
  readonly panel?: "1";
  readonly focus?: string;
  readonly select?: string;
  readonly harnesses?: "1";
}

const SURFACE_VALUES: readonly MissionFixtureSurface[] = [
  "overview",
  "review",
  "race",
  "race-setup",
  "thread",
];

export function parseMissionFixtureSearch(raw: Record<string, unknown>): MissionFixtureSearch {
  const surface =
    typeof raw.surface === "string" && SURFACE_VALUES.includes(raw.surface as MissionFixtureSurface)
      ? (raw.surface as MissionFixtureSurface)
      : undefined;
  const rail =
    raw.rail === "artifacts" || raw.rail === "details"
      ? (raw.rail as "artifacts" | "details")
      : undefined;
  const drawer =
    raw.drawer === "timeline" || raw.drawer === "terminal"
      ? (raw.drawer as "timeline" | "terminal")
      : undefined;
  const panel = raw.panel === "1" || raw.panel === 1 || raw.panel === true ? "1" : undefined;
  return {
    ...(surface ? { surface } : {}),
    ...(rail ? { rail } : {}),
    ...(drawer ? { drawer } : {}),
    ...(typeof raw.thread === "string" && raw.thread.trim() ? { thread: raw.thread.trim() } : {}),
    ...(typeof raw.race === "string" && raw.race.trim() ? { race: raw.race.trim() } : {}),
    ...(panel ? { panel } : {}),
    ...(typeof raw.focus === "string" && raw.focus.trim() ? { focus: raw.focus.trim() } : {}),
    ...(typeof raw.select === "string" && raw.select.trim() ? { select: raw.select.trim() } : {}),
    ...(raw.harnesses === "1" || raw.harnesses === 1 ? { harnesses: "1" as const } : {}),
  };
}
