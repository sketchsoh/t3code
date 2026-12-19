/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { create } from "zustand";

import {
  buildMissionFamilies,
  indexMissionThreads,
  clockLabel,
  isMissionThreadOk,
  missionThreadKey,
  pluralize,
  type MissionChangeCounts,
  type MissionFamily,
  type MissionFileChange,
  type MissionGroupKind,
  type MissionMessage,
  type MissionProject,
  type MissionState,
  type MissionThread,
  missionHarnessKey,
} from "./model";
import {
  missionActionFailure,
  missionActionSuccess,
  MissionSourceProvider,
  type MissionActionResult,
  type MissionActions,
  type MissionArtifact,
  type MissionArtifactKind,
  type MissionArtifactPreview,
  type MissionArtifactPreviewState,
  type MissionArtifactScope,
  type MissionDetailStore,
  type MissionEvent,
  type MissionHarness,
  type MissionHarnessLimits,
  type MissionPending,
  type MissionPendingPermit,
  type MissionPendingAsk,
  type MissionPendingPlan,
  type MissionSourceValue,
  type MissionToast,
  type MissionUndo,
} from "./source";
import { MissionToastHost } from "./ui";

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

export function parseMissionFixtureSearch(raw: Record<string, unknown>): MissionFixtureSearch {
  const surfaceValues: readonly MissionFixtureSurface[] = [
    "overview",
    "review",
    "race",
    "race-setup",
    "thread",
  ];
  const surface =
    typeof raw.surface === "string" && surfaceValues.includes(raw.surface as MissionFixtureSurface)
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

export function missionFixtureHref(search: MissionFixtureSearch): string {
  const params = new URLSearchParams();
  if (search.surface) params.set("surface", search.surface);
  if (search.rail) params.set("rail", search.rail);
  if (search.drawer) params.set("drawer", search.drawer);
  if (search.thread) params.set("thread", search.thread);
  if (search.race) params.set("race", search.race);
  if (search.panel) params.set("panel", search.panel);
  if (search.focus) params.set("focus", search.focus);
  if (search.select) params.set("select", search.select);
  if (search.harnesses) params.set("harnesses", search.harnesses);
  const query = params.toString();
  return query ? `/mission/fixture?${query}` : "/mission/fixture";
}

export const MISSION_FIXTURE_DRIVERS = {
  codex: { label: "Codex", models: ["GPT-6.3 Astra", "GPT-6.2 Sol", "GPT-6 Luna"] },
  claudeAgent: {
    label: "Claude",
    models: ["Opus 5.5", "Sonnet 5.5", "Haiku 5.5", "Fable 5.2"],
  },
  antigravity: {
    label: "Antigravity",
    models: ["Gemini 4 Neon", "Gemini 4 Hydrogen", "Gemini 4 Carbon"],
  },
  opencode: { label: "OpenCode", models: ["DeepSeek V4.1 Flash", "DeepSeek V4.1 Flash Fast"] },
  pi: { label: "Pi", models: ["DeepSeek mixed", "Reviewers"] },
  cursor: { label: "Cursor", models: ["Default model"] },
  grok: { label: "Grok", models: ["Default model"] },
  kiro: { label: "Kiro", models: ["Default model"] },
  muse: { label: "Muse Code", models: ["Default model"] },
  fx: { label: "fx", models: ["Default model"] },
  acpRegistry: { label: "ACP agent", models: ["Default model"] },
} as const;

type FixtureDriverKind = keyof typeof MISSION_FIXTURE_DRIVERS;

const PROJECTS = {
  T: { id: "t3code", name: "T3 Code" },
  A: { id: "atlas", name: "Atlas" },
  S: { id: "server", name: "Server" },
} as const satisfies Record<string, MissionProject>;

export const MISSION_FIXTURE_PROJECT_ORDER = [PROJECTS.T.id, PROJECTS.A.id, PROJECTS.S.id] as const;

export const MISSION_FIXTURE_ENVIRONMENT_ORDER = ["Desktop", "Laptop", "build-box"] as const;

function fixtureNowMs(): number {
  return Date.now();
}

function fixtureSinceMs(seedSince: number): number {
  const nowMinutes = 13 * 60 + 57;
  return fixtureNowMs() - Math.max(0, nowMinutes - seedSince) * 60_000;
}

function fixtureResetAt(label: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(label.trim());
  const now = new Date(fixtureNowMs());
  if (match) {
    const target = new Date(now);
    target.setHours(Number(match[1]), Number(match[2]), 0, 0);
    if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
    return target.toISOString();
  }
  const duration = /(\d+)d\s*(\d+)?h?/.exec(label.trim());
  const days = duration ? Number(duration[1]) : 0;
  const hours = duration?.[2] ? Number(duration[2]) : 0;
  const ms = (days * 24 + hours) * 60 * 60_000;
  return new Date(now.getTime() + ms).toISOString();
}

interface FixtureHarnessSeed {
  readonly id: string;
  readonly driver: FixtureDriverKind;
  readonly enabled: boolean;
  readonly removed?: boolean;
  readonly limits?: readonly [number, number, string, string];
}

const HARNESS_SEEDS: readonly FixtureHarnessSeed[] = [
  { id: "claude", driver: "claudeAgent", enabled: true, limits: [83, 85, "3:20", "4d 21h"] },
  { id: "codex", driver: "codex", enabled: true, limits: [60, 57, "2:17", "4d 7h"] },
  { id: "anti", driver: "antigravity", enabled: true, limits: [34, 71, "4:45", "2d 3h"] },
  { id: "open", driver: "opencode", enabled: true },
  { id: "pi", driver: "pi", enabled: false, removed: true },
];

const FIXTURE_RACE_WINS: Readonly<Record<string, string>> = {
  claude: "7 of 11, mostly interface work",
  codex: "4 of 11, mostly fixes",
  open: "1 of 3, small changes",
};

function harnessLimits(seed: readonly [number, number, string, string]): MissionHarnessLimits {
  const [primary, secondary, reset, resetIn] = seed;
  const primaryReset = fixtureResetAt(reset);
  const secondaryReset = fixtureResetAt(resetIn);
  return {
    remainingPercent: primary,
    secondaryRemainingPercent: secondary,
    resetsAt: primaryReset,
    windows: [
      {
        id: "primary",
        label: "Session",
        remainingPercent: primary,
        resetsAt: primaryReset,
      },
      {
        id: "secondary",
        label: "Weekly",
        remainingPercent: secondary,
        resetsAt: secondaryReset,
      },
    ],
  };
}

function buildHarness(seed: FixtureHarnessSeed, label?: string): MissionHarness {
  const driver = MISSION_FIXTURE_DRIVERS[seed.driver];
  return {
    id: missionHarnessKey("Desktop", seed.id),
    environmentId: "Desktop",
    environmentLabel: "Desktop",
    providerInstanceId: seed.id,
    driverKind: seed.driver,
    label: label ?? driver.label,
    enabled: seed.enabled,
    available: !seed.removed && seed.enabled,
    removed: seed.removed === true,
    models: driver.models,
    modelOptions: driver.models.map((name) => ({ slug: name, name })),
    limits: seed.limits ? harnessLimits(seed.limits) : null,
    accentColor: null,
    acpRegistryAgentId: null,
    acpRegistryIconUrl: null,
    raceWinsLabel: FIXTURE_RACE_WINS[seed.id] ?? null,
  };
}

const INITIAL_HARNESSES: readonly MissionHarness[] = HARNESS_SEEDS.map((seed) =>
  buildHarness(seed),
);

interface SeedArtifact {
  readonly name: string;
  readonly kind: string;
  readonly width: number;
  readonly height: number;
  readonly versions: readonly {
    readonly label?: string;
    readonly preview: MissionArtifactPreview;
  }[];
}

interface SeedThread {
  readonly id: string;
  readonly title: string;
  readonly project: keyof typeof PROJECTS;
  readonly env?: string;
  readonly provider: string;
  readonly model?: string;
  readonly branch: string;
  readonly state?: MissionState;
  readonly since: number;
  readonly seen?: 0 | 1;
  readonly pin?: boolean;
  readonly snooze?: string;
  readonly line: string;
  readonly prompt?: string;
  readonly say?: string;
  readonly ran?: string;
  readonly tok?: string;
  readonly tests?: string;
  readonly race?: string;
  readonly raceRun?: string;
  readonly won?: boolean;
  readonly parent?: string;
  readonly after?: readonly string[];
  readonly fin?: string;
  readonly plan?: readonly string[];
  readonly ask?: {
    readonly q: string;
    readonly o: readonly (readonly [string, string])[];
  };
  readonly cmd?: string;
  readonly scope?: string;
  readonly files?: readonly (readonly [string, number, number])[];
  readonly arts?: readonly SeedArtifact[];
}

const sceneArtifact = (name: string, weather: "clear" | "snow" | "rain"): SeedArtifact => ({
  name,
  kind: "image",
  width: 960,
  height: 480,
  versions: [{ preview: { type: "scene", weather } }],
});

const SWATCH_ROWS = [
  { label: "Table caption", ratio: "3.9:1", beforeColor: "#767c87", afterColor: "#9aa1ae" },
  { label: "Table header", ratio: "4.1:1", beforeColor: "#7b818d", afterColor: "#a0a7b4" },
  { label: "Code gutter", ratio: "4.2:1", beforeColor: "#7d838f", afterColor: "#9ca3b0" },
] as const;

const TABLE_HEADERS = ["Surface", "Before", "After"] as const;
const TABLE_ROWS = [
  { cells: ["Caption", "3.9:1", "4.7:1"] },
  { cells: ["Header", "4.1:1", "5.2:1"] },
  { cells: ["Gutter", "4.2:1", "4.6:1"] },
] as const;

const CACHE_BARS = [
  { harnessId: "claude", driverKind: "claudeAgent", label: "Claude", percent: 91 },
  { harnessId: "codex", driverKind: "codex", label: "Codex", percent: 74 },
  { harnessId: "anti", driverKind: "antigravity", label: "Antigravity", percent: 38 },
  { harnessId: "open", driverKind: "opencode", label: "OpenCode", percent: 52 },
] as const;

const RACE_SEED = {
  race: "r1",
  state: "race" as const,
  project: "T" as const,
  prompt: "Try a night scene for Meridian. Keep the weather easy to read.",
  tests: "18 of 18",
  seen: 0 as const,
};

function raceRun(
  id: string,
  input: {
    readonly title: string;
    readonly provider: string;
    readonly model: string;
    readonly branch: string;
    readonly since: number;
    readonly ran: string;
    readonly tok: string;
    readonly line: string;
    readonly say: string;
    readonly tests?: string;
    readonly files: readonly (readonly [string, number, number])[];
    readonly arts: readonly SeedArtifact[];
  },
): SeedThread {
  return { ...RACE_SEED, ...input, id };
}

const SEED_THREADS: readonly SeedThread[] = [
  raceRun("aurora", {
    title: "Night scenes, clear sky",
    provider: "codex",
    model: "GPT-6.3 Astra",
    branch: "race-night-codex",
    since: 822,
    ran: "28m 48s",
    tok: "412k",
    line: "Clear sky is ready",
    say: "<h2>Clear sky</h2><p>A low teal band sits behind the ridge. The clock stays readable when the band brightens.</p>",
    arts: [sceneArtifact("Clear sky", "clear")],
    files: [
      ["MeridianSky.tsx", 84, 12],
      ["meridianWeather.ts", 22, 3],
    ],
  }),
  raceRun("snow", {
    title: "Night scenes, snowfall",
    provider: "claude",
    model: "Opus 5.5",
    branch: "race-night-claude",
    since: 826,
    ran: "33m 10s",
    tok: "388k",
    line: "Snowfall is ready",
    say: "<h2>Snowfall</h2><p>Flakes fade near the digits. I dropped the stars on snowy nights so the sky stays calm.</p>",
    arts: [sceneArtifact("Snowfall", "snow")],
    files: [["MeridianSky.tsx", 112, 31]],
  }),
  raceRun("rain", {
    title: "Night scenes, rain",
    provider: "open",
    model: "DeepSeek V4.1 Flash",
    branch: "race-night-open",
    since: 824,
    ran: "19m 05s",
    tok: "",
    tests: "17 of 18",
    line: "Rain is ready, 1 check fails",
    say: "<h2>Rain</h2><p>Streaks stop above the clock. One reduced motion check still fails.</p>",
    arts: [sceneArtifact("Rain", "rain")],
    files: [["MeridianSky.tsx", 97, 18]],
  }),
  {
    id: "weather",
    title: "Place the weather menu",
    project: "T",
    provider: "codex",
    model: "GPT-6.2 Sol",
    branch: "weather-menu",
    state: "ask",
    since: 828,
    ran: "6m 02s",
    prompt: "Give the weather menu a permanent home.",
    line: "Where should the weather menu live?",
    ask: {
      q: "Where should the weather menu live?",
      o: [
        ["Beside the date", "One click, visible on new threads"],
        ["In the sidebar footer", "Reachable from any thread"],
        ["In Settings only", "Keeps the clock area clean"],
      ],
    },
    say: "<p>All three places work with the keyboard. I need your pick before I delete the other two.</p>",
    arts: [
      {
        name: "Weather menu",
        kind: "page",
        width: 560,
        height: 330,
        versions: [
          {
            preview: {
              type: "window",
              weather: "clear",
              weatherMenuOpen: false,
              weatherMenuLabel: "Weather",
            },
          },
        ],
      },
    ],
    files: [["WeatherMenu.tsx", 64, 0]],
  },
  {
    id: "tables",
    title: "Polish glass tables",
    project: "T",
    provider: "claude",
    model: "Opus 5.5",
    branch: "glass-tables",
    state: "done",
    seen: 0,
    since: 813,
    ran: "12m 20s",
    prompt: "Give Markdown tables the glass treatment.",
    line: "Tables now use the glass surface",
    say: "<h2>Tables now match the glass</h2><p>Headers lost their solid fill and rows use <code>--gline</code>. The copy button moved into the tab bar.</p>",
    arts: [
      {
        name: "Tables",
        kind: "image",
        width: 640,
        height: 300,
        versions: [
          {
            preview: {
              type: "table",
              variant: "old",
              big: true,
              headers: TABLE_HEADERS,
              rows: TABLE_ROWS,
            },
          },
          {
            preview: {
              type: "table",
              variant: "new",
              big: true,
              headers: TABLE_HEADERS,
              rows: TABLE_ROWS,
            },
          },
        ],
      },
    ],
    files: [
      ["ChatMarkdown.tsx", 26, 9],
      ["markdownTable.css", 8, 3],
    ],
    tests: "24 of 24",
  },
  {
    id: "contrast",
    title: "Tune chat contrast",
    project: "T",
    provider: "anti",
    model: "Gemini 4 Neon",
    branch: "chat-contrast",
    state: "failed",
    seen: 0,
    since: 806,
    ran: "22m 05s",
    prompt: "Raise muted text to 4.5:1 without flattening the hierarchy.",
    line: "3 of 24 contrast checks fail",
    say: "<p>21 surfaces pass. Three still miss 4.5:1, and raising them further makes captions as loud as body text.</p>",
    arts: [
      {
        name: "Contrast report",
        kind: "report",
        width: 470,
        height: 300,
        versions: [{ preview: { type: "swatch", ok: false, rows: SWATCH_ROWS } }],
      },
    ],
    files: [
      ["theme.css", 29, 17],
      ["ChatMarkdown.tsx", 14, 11],
    ],
    tests: "21 of 24",
  },
  {
    id: "queue",
    title: "Rework the queue panel",
    project: "T",
    provider: "open",
    model: "DeepSeek V4.1 Flash",
    branch: "queue-panel",
    state: "plan",
    since: 831,
    ran: "2m 14s",
    prompt: "Plan a calmer queue panel. Do not edit yet.",
    line: "Plan ready, 4 steps",
    plan: [
      "Move queued messages above the composer",
      "Let each one be edited in place",
      "Add drag to reorder",
      "Cover it with browser tests",
    ],
    say: "<p>The queue can live above the composer without a new panel.</p>",
  },
  {
    id: "focus",
    title: "Fix focus on return",
    project: "A",
    env: "Laptop",
    provider: "claude",
    model: "Opus 5.5",
    branch: "focus-return",
    state: "running",
    since: 834,
    prompt: "Return focus to the trigger when the city picker closes.",
    line: "Testing tab order, 12 of 18",
    say: "<p>Escape now returns focus to the trigger. I am checking the full tab order.</p>",
    arts: [
      {
        name: "Focus test",
        kind: "video",
        width: 440,
        height: 190,
        versions: [
          {
            preview: {
              type: "focusLog",
              lines: [
                { text: "opens from the keyboard", status: "good" },
                { text: "Escape restores focus", status: "good" },
                { text: "selecting a city restores focus", status: "good" },
                { text: "tab order, 12 of 18", status: "info" },
              ],
            },
          },
        ],
      },
    ],
    files: [
      ["CityPicker.tsx", 19, 6],
      ["CityPicker.test.ts", 52, 0],
    ],
  },
  {
    id: "mobile",
    title: "Fix mobile navigation",
    project: "A",
    env: "Laptop",
    provider: "codex",
    model: "GPT-6.3 Astra",
    branch: "mobile-nav",
    state: "pr",
    seen: 0,
    since: 810,
    ran: "14m 32s",
    prompt: "Close the drawer after navigation on phones.",
    line: "PR 148 passed its checks",
    say: "<p>The drawer closes after every navigation, including the back gesture. PR 148 is open and its checks pass.</p>",
    arts: [
      {
        name: "Drawer",
        kind: "video",
        width: 300,
        height: 300,
        versions: [
          {
            preview: {
              type: "phone",
              open: true,
              title: "Atlas",
              items: ["Cities", "Saved", "Offline maps", "Settings"],
              activeItem: "Cities",
            },
          },
          {
            preview: {
              type: "phone",
              open: false,
              title: "Atlas",
              items: ["Lisbon", "Osaka", "Tromsø", "Quito"],
              activeItem: null,
            },
          },
        ],
      },
    ],
    files: [
      ["NavDrawer.tsx", 58, 14],
      ["routes.ts", 24, 5],
    ],
    tests: "9 of 9",
  },
  {
    id: "cities",
    title: "Index city names",
    project: "A",
    env: "Laptop",
    provider: "claude",
    model: "Sonnet 5.5",
    branch: "city-index",
    state: "limit",
    since: 801,
    prompt: "Index 40,000 city names for search.",
    line: "Claude limit on Laptop resets at 3:20",
    say: "<p>Indexed 26,400 of 40,000 names before the limit.</p>",
    files: [["cities.ts", 210, 0]],
  },
  {
    id: "pairing",
    title: "Test device pairing",
    project: "A",
    env: "build-box",
    provider: "codex",
    model: "GPT-6.2 Sol",
    branch: "device-pairing",
    state: "offline",
    since: 814,
    prompt: "Cover expired pairing links on a second device.",
    line: "build-box offline, last heard 1:34",
    say: "<p>Running the pairing suite.</p>",
    files: [["pairing.ts", 37, 8]],
  },
  {
    id: "notes",
    title: "Draft the release notes",
    project: "A",
    provider: "pi",
    model: "DeepSeek mixed",
    branch: "main",
    state: "done",
    seen: 0,
    since: 792,
    ran: "1m 40s",
    prompt: "Draft release notes for 1.4 from the merged pull requests.",
    line: "Notes cover 11 merged changes",
    say: "<p>Eleven merged changes, grouped by what a reader would notice. Two need a screenshot.</p>",
    arts: [
      {
        name: "Release notes",
        kind: "document",
        width: 470,
        height: 300,
        versions: [
          {
            preview: {
              type: "document",
              title: "Atlas 1.4",
              paragraphs: [
                "The drawer closes after you pick a city.",
                "Search finds names without accents.",
                "Pairing links say when they expire.",
              ],
            },
          },
        ],
      },
    ],
  },
  {
    id: "draft",
    title: "Review draft layout",
    project: "S",
    provider: "claude",
    model: "Opus 5.5",
    branch: "draft-layout",
    state: "dep",
    since: 818,
    prompt: "Line the draft composer up with the chat column, then have it reviewed.",
    line: "Waiting on Verify the fix",
    say: "<p>The composer now uses the chat column width. Three agents are checking it before I finish.</p>",
    files: [["Composer.tsx", 46, 21]],
  },
  {
    id: "kidA",
    title: "Check in the browser",
    project: "S",
    provider: "codex",
    model: "GPT-6 Luna",
    branch: "draft-layout",
    state: "permit",
    since: 829,
    parent: "draft",
    prompt: "Check the draft composer in the browser.",
    line: "Wants to open localhost:5733",
    cmd: "browser open http://localhost:5733/draft",
    scope: "This site, until the thread ends",
    say: "<p>I need the browser to measure the column.</p>",
  },
  {
    id: "kidB",
    title: "Check narrow windows",
    project: "S",
    provider: "anti",
    model: "Gemini 4 Hydrogen",
    branch: "draft-layout",
    state: "settled",
    since: 831,
    parent: "draft",
    prompt: "Check the draft composer at 900 px and below.",
    line: "No overlap down to 720 px",
    say: "<p>No overlap down to 720 px.</p>",
  },
  {
    id: "kidC",
    title: "Verify the fix",
    project: "S",
    provider: "open",
    model: "DeepSeek V4.1 Flash",
    branch: "draft-layout",
    state: "dep",
    since: 830,
    parent: "draft",
    after: ["kidA", "kidB"],
    prompt: "Verify both checks and report.",
    line: "Waiting on Check in the browser",
    say: "<p>I start when both checks are in.</p>",
    fin: "Both checks agree",
  },
  {
    id: "cache",
    title: "Audit cache usage",
    project: "S",
    provider: "claude",
    model: "Sonnet 5.5",
    branch: "main",
    state: "done",
    seen: 0,
    since: 797,
    ran: "3m 41s",
    prompt: "Why is my cache hit rate so low this week?",
    line: "One server restarts and empties the cache",
    say: "<h2>One MCP server empties the cache</h2><p>It reconnects every few minutes and changes the tool list, so the next turn starts cold.</p>",
    arts: [
      {
        name: "Cache report",
        kind: "report",
        width: 470,
        height: 330,
        versions: [
          {
            preview: {
              type: "cacheReport",
              quote: "One MCP server reconnects every few minutes and empties the cache.",
              bars: CACHE_BARS,
            },
          },
        ],
      },
    ],
  },
  {
    id: "sync",
    title: "Speed up sync tests",
    project: "S",
    provider: "anti",
    model: "Gemini 4 Neon",
    branch: "sync-tests",
    state: "ci",
    since: 826,
    ran: "9m 12s",
    prompt: "Cut the sync suite under two minutes.",
    line: "CI is running, 3 of 5 jobs done",
    say: "<p>The suite runs in 1m 48s here. I am waiting for CI to agree.</p>",
    files: [["sync.test.ts", 71, 140]],
  },
  {
    id: "schema",
    title: "Trim thread summaries",
    project: "S",
    provider: "open",
    model: "DeepSeek V4.1 Flash",
    branch: "thread-shells",
    state: "running",
    since: 832,
    prompt: "Send smaller thread summaries to the sidebar.",
    line: "Editing threadShell.ts",
    say: "<p>Summaries drop from 2.1 KB to 900 bytes. Updating the last reader.</p>",
    files: [["threadShell.ts", 33, 48]],
  },
  {
    id: "strings",
    title: "Translate the new strings",
    project: "S",
    provider: "codex",
    model: "GPT-6.3 Astra",
    branch: "new-strings",
    state: "dep",
    since: 823,
    prompt: "Translate the 46 new strings, then check every language together.",
    line: "Waiting on Check every language",
    say: "<p>Seven languages, one agent each. I check them together when they are all in.</p>",
    fin: "All 7 languages agree",
    files: [["translations.json", 322, 0]],
  },
];

const LANGUAGE_SEEDS: readonly (readonly [string, string, string, MissionState])[] = [
  ["trEs", "Spanish", "open", "settled"],
  ["trDe", "German", "open", "settled"],
  ["trJa", "Japanese", "anti", "running"],
  ["trFr", "French", "open", "settled"],
  ["trPt", "Portuguese", "anti", "settled"],
  ["trKo", "Korean", "claude", "running"],
  ["trZh", "Chinese", "anti", "settled"],
];

const ALL_SEEDS: readonly SeedThread[] = [
  ...SEED_THREADS,
  ...LANGUAGE_SEEDS.map(([id, name, provider, state], index): SeedThread => {
    const driver = HARNESS_SEEDS.find((harness) => harness.id === provider)?.driver ?? "opencode";
    return {
      id,
      title: name,
      project: "S",
      provider,
      model: MISSION_FIXTURE_DRIVERS[driver].models[0],
      branch: "new-strings",
      state,
      since: 824 + index,
      parent: "strings",
      prompt: `Translate the 46 new strings to ${name}.`,
      line:
        state === "settled"
          ? "46 of 46 strings"
          : index === 2
            ? "31 of 46 strings"
            : "38 of 46 strings",
      say: `<p>${name} follows the tone of the existing strings.</p>`,
    };
  }),
  {
    id: "trAll",
    title: "Check every language",
    project: "S",
    provider: "claude",
    model: "Sonnet 5.5",
    branch: "new-strings",
    state: "dep",
    since: 824,
    parent: "strings",
    after: ["trEs", "trDe", "trJa", "trFr", "trPt", "trKo", "trZh"],
    fin: "Every language fits its button",
    prompt: "Check all languages for overflow.",
    line: "Waiting on Korean",
    say: "<p>I start when every language is in.</p>",
  },
];

const DIFF_SEEDS: Readonly<Record<string, readonly [string, number, number, readonly string[]]>> = {
  tables: [
    "ChatMarkdown.tsx",
    26,
    9,
    [
      "  <table data-table-root>",
      '-   <thead className="bg-muted">',
      '+   <thead className="bg-transparent">',
      "+     {/* tab bar keeps the copy button */}",
      "      <tr>{head}</tr>",
      '-   <tr className="border-b">',
      '+   <tr className="border-b border-(--gline)">',
    ],
  ],
  contrast: [
    "theme.css",
    29,
    17,
    ["  .k-caption {", "-   color: #7f848e;", "+   color: #8a909c;", "  }"],
  ],
  focus: [
    "CityPicker.tsx",
    19,
    6,
    [
      "- onClose={() => setOpen(false)}",
      "+ onClose={() => {",
      "+   setOpen(false);",
      "+   trigger.current?.focus();",
      "+ }}",
    ],
  ],
  mobile: [
    "NavDrawer.tsx",
    58,
    14,
    [
      "+ useEffect(() => {",
      "+   closeDrawer();",
      "+ }, [pathname]);",
      "  return <Drawer open={open}>",
    ],
  ],
  draft: [
    "Composer.tsx",
    46,
    21,
    ['- className="max-w-3xl px-4"', '+ className="max-w-(--chat-column)"'],
  ],
  aurora: [
    "MeridianSky.tsx",
    84,
    12,
    [
      '- night: ["#040b16", "#102531"]',
      '+ night: ["#040b16", "#102531", "#347278"]',
      "+ starCount: Math.floor(width * 0.51)",
      "  drawRidges(ctx, width, height)",
    ],
  ],
  snow: [
    "MeridianSky.tsx",
    112,
    31,
    [
      '+ case "snow":',
      "+   return drawFlakes(ctx, width * 0.77)",
      "- starCount: Math.floor(width * 0.51)",
      "  drawRidges(ctx, width, height)",
    ],
  ],
  rain: [
    "MeridianSky.tsx",
    97,
    18,
    [
      '+ case "rain":',
      "+   return drawStreaks(ctx, height * 0.6)",
      "- starCount: Math.floor(width * 0.51)",
      "  drawRidges(ctx, width, height)",
    ],
  ],
};

const EVENT_SEEDS = [
  ["Prompt", "0:00", "message-square", "You asked for the change", false],
  ["Edited 2 files", "0:32", "pencil", "+18 -4", true],
  ["Check failed", "1:07", "triangle-alert", "The copy button overlapped the header", false],
  ["Preview", "1:42", "image", "First render with the glass surface", false],
  ["Checks passed", "2:14", "circle-check", "24 of 24, +34 -12", true],
  ["Compacted", "2:40", "layers", "The conversation was shortened. Files did not change", false],
  ["Committed", "2:58", "git-branch", "Saved to the branch", true],
] as const;

function buildEvents(threadKey: string): readonly MissionEvent[] {
  const base = fixtureNowMs() - 178_000;
  return EVENT_SEEDS.map(([label, timeLabel, icon, detail, restorable], index) => {
    const [minutes = "0", seconds = "0"] = timeLabel.split(":");
    const offset = Number(minutes) * 60 + Number(seconds);
    const checkpointId =
      label === "Edited 2 files" || label === "Checks passed" || label === "Committed"
        ? `${threadKey}:checkpoint:${index}`
        : null;
    return {
      id: `${threadKey}:event:${index}`,
      index,
      label,
      at: base + offset * 1000,
      icon,
      detail,
      restorable,
      tone: label === "Check failed" ? "bad" : "normal",
      runId: label === "Prompt" ? null : `${threadKey}:run:1`,
      checkpointId,
      messageId: label === "Prompt" ? `${threadKey}:message:1` : null,
    };
  });
}

function changesFromFiles(files: readonly MissionFileChange[]): MissionChangeCounts {
  if (files.length === 0) return { files: null, additions: null, deletions: null };
  let additions = 0;
  let deletions = 0;
  for (const file of files) {
    additions += file.additions;
    deletions += file.deletions;
  }
  return { files: files.length, additions, deletions };
}

function groupKindForRace(raceId: string | null): MissionGroupKind | null {
  return raceId === null ? null : "race";
}

function buildThread(
  seed: SeedThread,
  harnessById: ReadonlyMap<string, MissionHarness>,
): MissionThread {
  const env = seed.env ?? "Desktop";
  const key = missionThreadKey(env, seed.id);
  const harness = harnessById.get(seed.provider);
  const files: readonly MissionFileChange[] = (seed.files ?? []).map(
    ([path, additions, deletions]) => ({ path, additions, deletions }),
  );
  const raceId = seed.race ?? seed.raceRun ?? null;
  return {
    key,
    environmentId: env,
    threadId: seed.id,
    title: seed.title,
    project: PROJECTS[seed.project],
    environmentLabel: env,
    environmentIcon: env === "Laptop" ? "laptop" : env === "build-box" ? "server" : "monitor",
    providerInstanceId: seed.provider,
    driverKind: harness?.driverKind ?? "opencode",
    model: seed.model ?? harness?.models[0] ?? null,
    branch: seed.branch,
    state: seed.state ?? "running",
    since: fixtureSinceMs(seed.since),
    line: seed.line,
    pinned: seed.pin ?? false,
    unread: seed.seen === 0,
    snoozedUntil: seed.snooze ?? null,
    parentKey: seed.parent ? missionThreadKey(env, seed.parent) : null,
    groupId: raceId === null ? null : `race-${raceId}`,
    groupKind: groupKindForRace(raceId),
    groupTitle: null,
    changes: changesFromFiles(files),
    pullRequest:
      (seed.state ?? "running") === "pr"
        ? {
            number: 148,
            url: null,
            title: null,
            state: "open",
            isDraft: false,
            checksState: "passing",
            mergeability: "mergeable",
            repository: PROJECTS[seed.project].id,
            projectId: PROJECTS[seed.project].id,
            host: null,
            headSha: null,
          }
        : null,
    lastError: null,
    prompt: seed.prompt ?? null,
    raceId,
    won: seed.won ?? false,
    afterKeys: (seed.after ?? []).map((id) => missionThreadKey(env, id)),
    tests: seed.tests ?? null,
    workedFor: seed.ran ?? null,
    startedAt: null,
    endedAt: null,
    outcome: null,
    tokens: seed.tok ? seed.tok : null,
    artifactCount: seed.arts && seed.arts.length > 0 ? seed.arts.length : null,
    updatedAt: fixtureSinceMs(seed.since),
    say: seed.say ?? null,
    messages: [],
    planSteps: seed.plan ?? null,
    files,
    finishLine: seed.fin ?? null,
  };
}

function buildArtifacts(seed: SeedThread, threadKey: string): readonly MissionArtifact[] {
  return (seed.arts ?? []).map((artifact, artifactIndex) => {
    const id = `${threadKey}:artifact:${artifactIndex}`;
    const kind: MissionArtifactKind =
      artifact.kind === "page" ||
      artifact.kind === "document" ||
      artifact.kind === "diff" ||
      artifact.kind === "report"
        ? artifact.kind
        : "image";
    return {
      id,
      threadKey,
      name: artifact.name,
      kind,
      createdAt: new Date(fixtureSinceMs(seed.since)).toISOString(),
      runId: null,
      messageId: null,
      url: null,
      width: artifact.width,
      height: artifact.height,
      versions: artifact.versions.map((version, versionIndex) => ({
        id: `${id}:v${versionIndex}`,
        label: version.label ?? `Version ${versionIndex + 1}`,
        preview: { status: "ready", preview: version.preview } as MissionArtifactPreviewState,
      })),
    };
  });
}

function buildPending(seed: SeedThread, threadKey: string, title: string): MissionPending | null {
  if (seed.state === "ask" && seed.ask) {
    const options = seed.ask.o.map(([label, description]) => ({
      label,
      description,
      value: label,
    }));
    return {
      kind: "ask",
      requestId: `ask-${seed.id}`,
      question: seed.ask.q,
      header: null,
      options,
      questions: [
        {
          id: `${seed.id}-question`,
          header: null,
          question: seed.ask.q,
          options,
          multiSelect: false,
          allowCustomAnswer: false,
        },
      ],
      responseCapability: "live",
    } satisfies MissionPendingAsk;
  }
  if (seed.state === "permit" && seed.cmd) {
    const permit: MissionPendingPermit = {
      kind: "permit",
      requestId: `permit-${seed.id}`,
      title,
      summary: seed.cmd.startsWith("browser") ? `${title} wants to use the browser` : title,
      command: seed.cmd,
      scope: seed.scope ?? null,
      detail: seed.cmd,
      reason: null,
      requestKind: "command",
      options: [
        { decision: "accept", label: "Allow once", scope: null, warning: null },
        { decision: "decline", label: "Refuse", scope: null, warning: null },
      ],
      responseCapability: "live",
      supportsFeedback: false,
    };
    return permit;
  }
  if (seed.state === "plan" && seed.plan) {
    return {
      kind: "plan",
      requestId: `plan-${seed.id}`,
      title: "Plan",
      steps: seed.plan,
      summary: null,
    } satisfies MissionPendingPlan;
  }
  void threadKey;
  return null;
}

export interface MissionFixtureDiff {
  readonly threadKey: string;
  readonly file: string;
  readonly additions: number;
  readonly deletions: number;
  readonly lines: readonly string[];
}

interface FixtureStoreState {
  readonly threads: ReadonlyMap<string, MissionThread>;
  readonly threadOrder: readonly string[];
  readonly harnesses: readonly MissionHarness[];
  readonly artifacts: ReadonlyMap<string, readonly MissionArtifact[]>;
  readonly pending: ReadonlyMap<string, MissionPending>;
  readonly diffs: ReadonlyMap<string, MissionFixtureDiff>;
  readonly toast: MissionToast | null;
  readonly activeThreadKey: string | null;
}

const finishLines = new Map<string, string>();
const undoPrev = new Map<string, MissionThread>();
const runTokens = new Map<string, number>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let toastSequence = 0;

function buildInitialState(): FixtureStoreState {
  finishLines.clear();
  undoPrev.clear();
  runTokens.clear();
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  const harnessById = new Map(
    INITIAL_HARNESSES.map((harness) => [harness.providerInstanceId, harness]),
  );
  const threads = new Map<string, MissionThread>();
  const threadOrder: string[] = [];
  const artifacts = new Map<string, readonly MissionArtifact[]>();
  const pending = new Map<string, MissionPending>();
  const diffs = new Map<string, MissionFixtureDiff>();
  for (const seed of ALL_SEEDS) {
    const thread = buildThread(seed, harnessById);
    threads.set(thread.key, thread);
    threadOrder.push(thread.key);
    if (thread.finishLine !== null) finishLines.set(thread.key, thread.finishLine);
    const threadArtifacts = buildArtifacts(seed, thread.key);
    if (threadArtifacts.length > 0) artifacts.set(thread.key, threadArtifacts);
    const threadPending = buildPending(seed, thread.key, thread.title);
    if (threadPending !== null) pending.set(thread.key, threadPending);
    const diffSeed = DIFF_SEEDS[seed.id];
    if (diffSeed) {
      const [file, additions, deletions, lines] = diffSeed;
      diffs.set(thread.key, {
        threadKey: thread.key,
        file,
        additions,
        deletions,
        lines,
      });
    }
  }
  return {
    threads,
    threadOrder,
    harnesses: INITIAL_HARNESSES,
    artifacts,
    pending,
    diffs,
    toast: null,
    activeThreadKey: missionThreadKey("Desktop", "tables"),
  };
}

const useFixtureStore = create<FixtureStoreState>(() => buildInitialState());

export function resetMissionFixture(): void {
  useFixtureStore.setState(buildInitialState(), true);
}

function showFixtureToast(message: string, undo: MissionUndo | null = null): void {
  toastSequence += 1;
  useFixtureStore.setState({
    toast: {
      id: toastSequence,
      message,
      undoLabel: undo ? "Undo" : null,
      undo,
    },
  });
}

function clearFixtureToast(): void {
  useFixtureStore.setState({ toast: null });
}

function currentThread(key: string): MissionThread | null {
  return useFixtureStore.getState().threads.get(key) ?? null;
}

function liveHarnesses(harnesses: readonly MissionHarness[]): readonly MissionHarness[] {
  return harnesses.filter((harness) => harness.enabled && !harness.removed);
}

function harnessById(harnesses: readonly MissionHarness[], id: string): MissionHarness | undefined {
  return (
    harnesses.find((harness) => harness.id === id) ??
    harnesses.find((harness) => harness.providerInstanceId === id)
  );
}

function bumpRunToken(key: string): number {
  const next = (runTokens.get(key) ?? 0) + 1;
  runTokens.set(key, next);
  const timer = timers.get(key);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(key);
  }
  return next;
}

function scheduleTransition(key: string, ms: number, run: () => void): void {
  const token = bumpRunToken(key);
  const timer = setTimeout(() => {
    timers.delete(key);
    if (runTokens.get(key) === token) run();
  }, ms);
  timers.set(key, timer);
}

function patchThreadInState(
  state: FixtureStoreState,
  key: string,
  patch: Partial<MissionThread>,
): FixtureStoreState {
  const thread = state.threads.get(key);
  if (thread === undefined) return state;
  let next: MissionThread = { ...thread, ...patch };
  if (patch.state !== undefined && patch.state !== thread.state) {
    next = {
      ...next,
      since: patch.since ?? fixtureNowMs(),
      unread:
        patch.unread !== undefined
          ? patch.unread
          : patch.state === "done" || patch.state === "pr"
            ? true
            : next.unread,
    };
  }
  const threads = new Map(state.threads);
  threads.set(key, next);
  return { ...state, threads };
}

function updateThread(
  key: string,
  patch: Partial<MissionThread>,
  options: { readonly chain?: boolean } = {},
): void {
  useFixtureStore.setState((state) => patchThreadInState(state, key, patch));
  if (options.chain !== false) runChain();
}

function removePending(key: string): void {
  useFixtureStore.setState((state) => {
    if (!state.pending.has(key)) return state;
    const pending = new Map(state.pending);
    pending.delete(key);
    return { ...state, pending };
  });
}

function pushMessage(key: string, text: string): void {
  const thread = currentThread(key);
  if (thread === null) return;
  const message: MissionMessage = {
    id: `${key}:message:${thread.messages.length + 1}`,
    role: "user",
    text,
    at: fixtureNowMs(),
  };
  updateThread(key, { messages: [...thread.messages, message] }, { chain: false });
}

function childKeysOf(threads: ReadonlyMap<string, MissionThread>, key: string): readonly string[] {
  const children: string[] = [];
  for (const thread of threads.values()) {
    if (thread.parentKey === key) children.push(thread.key);
  }
  return children;
}

let chainScheduled = false;

function runChain(): void {
  if (chainScheduled) return;
  chainScheduled = true;
  try {
    const state = useFixtureStore.getState();
    const patches: Array<{ key: string; patch: Partial<MissionThread> }> = [];
    const completions: Array<{ key: string; patch: Partial<MissionThread>; ms: number }> = [];
    for (const thread of state.threads.values()) {
      if (thread.state !== "dep") continue;
      const kids = childKeysOf(state.threads, thread.key);
      const dependencies = thread.afterKeys.length > 0 ? thread.afterKeys : kids;
      const waiting = dependencies.filter((dependencyKey) => {
        const dependency = state.threads.get(dependencyKey);
        return dependency === undefined || !isMissionThreadOk(dependency.state);
      });
      if (waiting.length === 0) {
        patches.push({
          key: thread.key,
          patch: {
            state: "running",
            line: kids.length > 0 ? "Reading the reports" : "Comparing the reports",
            since: fixtureNowMs(),
            unread: false,
            snoozedUntil: null,
          },
        });
        completions.push({
          key: thread.key,
          ms: 4200,
          patch: {
            state: "done",
            line:
              finishLines.get(thread.key) ??
              (kids.length > 0 ? "Layout reviewed, no overlap" : "Both checks agree"),
          },
        });
      } else {
        const blockerKey = waiting[waiting.length - 1]!;
        const blocker = state.threads.get(blockerKey);
        const line =
          blocker?.state === "failed"
            ? `Blocked: ${blocker.title} was refused`
            : `Waiting on ${blocker?.title ?? blockerKey}`;
        if (thread.line !== line) patches.push({ key: thread.key, patch: { line } });
      }
    }
    if (patches.length > 0) {
      useFixtureStore.setState((current) => {
        let next = current;
        for (const { key, patch } of patches) next = patchThreadInState(next, key, patch);
        return next;
      });
    }
    for (const completion of completions) {
      scheduleTransition(completion.key, completion.ms, () => {
        updateThread(completion.key, completion.patch);
      });
    }
  } finally {
    chainScheduled = false;
  }
}

function goThread(
  key: string,
  line: string,
  ms: number,
  complete: Partial<MissionThread> | (() => void),
): void {
  updateThread(key, {
    state: "running",
    line,
    snoozedUntil: null,
    unread: false,
    since: fixtureNowMs(),
  });
  scheduleTransition(key, ms, () => {
    if (typeof complete === "function") complete();
    else updateThread(key, complete);
  });
}

function restoreThread(key: string, prev: MissionThread): void {
  const thread = currentThread(key);
  if (thread === null) return;
  bumpRunToken(key);
  updateThread(key, {
    state: prev.state,
    line: prev.line,
    since: prev.since,
    unread: prev.unread,
    tests: prev.tests,
    snoozedUntil: prev.snoozedUntil,
  });
}

function addArtifactVersion(
  key: string,
  artifactIndex: number,
  preview: MissionArtifactPreview,
): void {
  useFixtureStore.setState((state) => {
    const artifacts = state.artifacts.get(key);
    if (artifacts === undefined) return state;
    const nextArtifacts = [...artifacts];
    const artifact = nextArtifacts[artifactIndex];
    if (artifact === undefined) return state;
    const nextVersion = {
      id: `${artifact.id}:v${artifact.versions.length}`,
      label: `Version ${artifact.versions.length + 1}`,
      preview: { status: "ready", preview } as MissionArtifactPreviewState,
    };
    nextArtifacts[artifactIndex] = {
      ...artifact,
      versions: [...artifact.versions, nextVersion],
    };
    const map = new Map(state.artifacts);
    map.set(key, nextArtifacts);
    return { ...state, artifacts: map };
  });
}

function updateHarnesses(
  updater: (harnesses: readonly MissionHarness[]) => readonly MissionHarness[],
): void {
  useFixtureStore.setState((state) => ({ ...state, harnesses: updater(state.harnesses) }));
}

function makeUndo(label: string, run: () => void): MissionUndo {
  return { label, run };
}

function fixtureAnswer(
  key: string,
  requestId: string,
  answers: Record<string, string | readonly string[]>,
): MissionActionResult {
  const thread = currentThread(key);
  if (thread === null) return missionActionFailure("Thread not found");
  const pending = useFixtureStore.getState().pending.get(key);
  if (pending?.kind !== "ask" || pending.requestId !== requestId) {
    return missionActionFailure("That question is no longer waiting.");
  }
  const firstAnswer = Object.values(answers)[0];
  const answer =
    typeof firstAnswer === "string"
      ? firstAnswer
      : Array.isArray(firstAnswer)
        ? firstAnswer.join(", ")
        : "";
  removePending(key);
  updateThread(key, { unread: false }, { chain: false });
  pushMessage(key, answer);
  goThread(key, `Going with "${answer}"`, 6000, {
    state: "done",
    line: `Done: ${answer.toLowerCase()}`,
    tests: "6 of 6",
  });
  return missionActionSuccess();
}

function fixtureAllow(key: string, requestId: string): MissionActionResult {
  const thread = currentThread(key);
  if (thread === null) return missionActionFailure("Thread not found");
  const pending = useFixtureStore.getState().pending.get(key);
  if (pending?.kind !== "permit" || pending.requestId !== requestId) {
    return missionActionFailure("That permission request is no longer waiting.");
  }
  removePending(key);
  updateThread(key, { unread: false }, { chain: false });
  pushMessage(key, "Allowed once.");
  goThread(key, "Measuring the column in the browser", 5000, {
    state: "done",
    line: "Column matches at 3 widths",
  });
  return missionActionSuccess();
}

function fixtureDeny(key: string, requestId: string): MissionActionResult {
  const thread = currentThread(key);
  if (thread === null) return missionActionFailure("Thread not found");
  const pending = useFixtureStore.getState().pending.get(key);
  if (pending?.kind !== "permit" || pending.requestId !== requestId) {
    return missionActionFailure("That permission request is no longer waiting.");
  }
  removePending(key);
  updateThread(
    key,
    { state: "failed", line: "You refused browser access", unread: false },
    { chain: true },
  );
  const message = "Refused. It can continue without the browser.";
  showFixtureToast(message);
  return missionActionSuccess(message);
}

function fixtureApprovePlan(key: string, planId: string): MissionActionResult {
  const thread = currentThread(key);
  if (thread === null) return missionActionFailure("Thread not found");
  const pending = useFixtureStore.getState().pending.get(key);
  if (pending?.kind !== "plan" || pending.requestId !== planId) {
    return missionActionFailure("That plan is no longer waiting.");
  }
  removePending(key);
  updateThread(key, { unread: false }, { chain: false });
  pushMessage(key, "Plan approved. Go ahead.");
  goThread(key, "Step 1 of 4: moving queued messages", 8000, {
    state: "done",
    line: "Queue moved above the composer",
    tests: "12 of 12",
  });
  return missionActionSuccess();
}

function fixturePickRace(key: string): MissionActionResult {
  const thread = currentThread(key);
  if (thread === null) return missionActionFailure("Thread not found");
  const state = useFixtureStore.getState();
  const family = getFixtureFamilies().find((candidate) => candidate.members.includes(key));
  if (family === undefined || family.kind !== "race") {
    return missionActionFailure("This thread is not in a race.");
  }
  const raceId = thread.raceId;
  const losers = Array.from(state.threads.values()).filter(
    (other) => other.key !== key && other.raceId !== null && other.raceId === raceId,
  );
  const loserPrev = new Map<string, MissionThread>();
  for (const loser of losers) loserPrev.set(loser.key, loser);
  pushMessage(key, "This one wins. Apply it to the main checkout.");
  updateThread(key, { won: true, unread: false }, { chain: false });
  for (const loser of losers) {
    updateThread(
      loser.key,
      {
        state: "settled",
        line: "Kept as a branch, not applied",
        since: fixtureNowMs(),
        unread: false,
      },
      { chain: false },
    );
  }
  const checks = thread.tests ?? "";
  goThread(key, "Applying to the main checkout", 5000, {
    state: "done",
    line: checks ? `Applied, ${checks} checks pass` : "Applied to the main checkout",
  });
  const harness = harnessById(state.harnesses, thread.providerInstanceId);
  const message = `${harness?.label ?? thread.providerInstanceId} wins. The other branches are kept.`;
  const undo = makeUndo("Undo", () => {
    for (const [loserKey, prev] of loserPrev) restoreThread(loserKey, prev);
    restoreThread(key, thread);
    clearFixtureToast();
  });
  showFixtureToast(message, undo);
  return missionActionSuccess(message, undo);
}

function fixtureRetry(key: string, harnessId?: string): MissionActionResult {
  const state = useFixtureStore.getState();
  const thread = state.threads.get(key);
  if (thread === undefined) return missionActionFailure("Thread not found");
  const requested = harnessId ? harnessById(state.harnesses, harnessId) : undefined;
  const chosen =
    (requested !== undefined && !requested.removed ? requested : undefined) ??
    liveHarnesses(state.harnesses)[0];
  if (chosen === undefined) {
    const message = "Turn on a harness first";
    showFixtureToast(message);
    return missionActionFailure(message);
  }
  const wasDenied = thread.line === "You refused browser access";
  pushMessage(key, "Try the failing part again.");
  updateThread(
    key,
    {
      providerInstanceId: chosen.providerInstanceId,
      driverKind: chosen.driverKind,
      model: chosen.models[0] ?? null,
      unread: false,
    },
    { chain: false },
  );
  goThread(key, wasDenied ? "Measuring from the DOM instead" : "Trying again", 6500, () => {
    if (thread.threadId === "contrast") {
      addArtifactVersion(key, 0, { type: "swatch", ok: true, rows: SWATCH_ROWS });
      updateThread(key, {
        state: "done",
        line: "24 of 24 contrast checks pass",
        tests: "24 of 24",
      });
      return;
    }
    const current = currentThread(key);
    updateThread(key, {
      state: "done",
      line: `Finished on ${chosen.label}`,
      tests: current?.tests ?? null,
    });
  });
  return missionActionSuccess();
}

function normalizeFixtureKeys(keys: string | readonly string[]): readonly string[] {
  const list = typeof keys === "string" ? [keys] : keys;
  return [...new Set(list.filter((key) => key.length > 0))];
}

function replaceThreads(patches: ReadonlyMap<string, MissionThread>): void {
  useFixtureStore.setState((state) => {
    const threads = new Map(state.threads);
    for (const [key, thread] of patches) threads.set(key, thread);
    return { ...state, threads };
  });
}

function fixtureBatch(
  keys: string | readonly string[],
  options: {
    readonly update: (thread: MissionThread, stateSecondsMs: number) => Partial<MissionThread>;
    readonly message: (titles: readonly string[], count: number) => string;
    readonly bumpRuns?: boolean;
  },
): MissionActionResult {
  const keyList = normalizeFixtureKeys(keys);
  const state = useFixtureStore.getState();
  const targets = keyList.flatMap((key) => {
    const thread = state.threads.get(key);
    return thread === undefined ? [] : [thread];
  });
  if (targets.length === 0) return missionActionFailure("Thread not found");
  const previous = new Map<string, MissionThread>();
  for (const thread of targets) {
    previous.set(thread.key, thread);
    if (options.bumpRuns === true) bumpRunToken(thread.key);
    updateThread(thread.key, options.update(thread, fixtureNowMs()), { chain: false });
  }
  const message = options.message(
    targets.map((thread) => thread.title),
    targets.length,
  );
  const undo = makeUndo("Undo", () => {
    replaceThreads(previous);
    clearFixtureToast();
  });
  showFixtureToast(message, undo);
  return missionActionSuccess(message, undo);
}

function fixtureSettle(keys: string | readonly string[]): MissionActionResult {
  return fixtureBatch(keys, {
    update: () => ({ state: "settled", unread: false }),
    message: (titles, count) => (count === 1 ? `Settled ${titles[0]}` : `Settled ${count} threads`),
  });
}

function fixtureReopen(keys: string | readonly string[]): MissionActionResult {
  const keyList = normalizeFixtureKeys(keys);
  const prev = keyList[0] ? undoPrev.get(keyList[0]) : undefined;
  return fixtureBatch(keys, {
    update: (thread) => ({
      state: prev?.state ?? "done",
      line: prev?.line ?? thread.line,
      unread: true,
    }),
    message: (titles, count) =>
      count === 1 ? `Reopened ${titles[0]}` : `Reopened ${count} threads`,
  });
}

function fixtureStop(keys: string | readonly string[]): MissionActionResult {
  return fixtureBatch(keys, {
    bumpRuns: true,
    update: (thread) => {
      const hasKids = childKeysOf(useFixtureStore.getState().threads, thread.key).length > 0;
      return {
        state: "stopped",
        line: hasKids ? "Stopped with its agents" : "Stopped by you",
        unread: false,
      };
    },
    message: (titles, count) => (count === 1 ? `Stopped ${titles[0]}` : `Stopped ${count} threads`),
  });
}

function fixtureSnooze(keys: string | readonly string[], untilIso: string): MissionActionResult {
  const parsed = untilIso.trim().length > 0 ? untilIso : resolveDefaultSnoozeIso();
  const until = Number.isFinite(Date.parse(parsed))
    ? new Date(parsed).toISOString()
    : resolveDefaultSnoozeIso();
  const clock = clockLabel(new Date(until).getTime());
  return fixtureBatch(keys, {
    update: () => ({ snoozedUntil: until, unread: false }),
    message: (titles, count) =>
      count === 1 ? `Snoozed until ${clock}` : `Snoozed ${count} threads until ${clock}`,
  });
}

function resolveDefaultSnoozeIso(): string {
  const now = new Date(fixtureNowMs());
  const target = new Date(now);
  target.setHours(3, 0, 0, 0);
  if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  return target.toISOString();
}

function fixtureWake(keys: string | readonly string[]): MissionActionResult {
  return fixtureBatch(keys, {
    update: () => ({ snoozedUntil: null }),
    message: (titles, count) => (count === 1 ? `Woke ${titles[0]}` : `Woke ${count} threads`),
  });
}

function fixturePin(keys: string | readonly string[]): MissionActionResult {
  return fixtureBatch(keys, {
    update: () => ({ pinned: true }),
    message: (titles, count) => (count === 1 ? `Pinned ${titles[0]}` : `Pinned ${count} threads`),
  });
}

function fixtureUnpin(keys: string | readonly string[]): MissionActionResult {
  return fixtureBatch(keys, {
    update: () => ({ pinned: false }),
    message: (titles, count) =>
      count === 1 ? `Unpinned ${titles[0]}` : `Unpinned ${count} threads`,
  });
}

function fixtureMarkUnread(keys: string | readonly string[]): MissionActionResult {
  return fixtureBatch(keys, {
    update: () => ({ unread: true }),
    message: (titles, count) =>
      count === 1 ? `Marked ${titles[0]} unread` : `Marked ${count} threads unread`,
  });
}

function fixtureMessage(key: string, text: string): MissionActionResult {
  const thread = currentThread(key);
  if (thread === null) return missionActionFailure("Thread not found");
  pushMessage(key, text);
  goThread(key, "Reading your message", 5200, () => {
    const current = currentThread(key);
    if (current === null) return;
    const state = useFixtureStore.getState();
    let nextState: MissionState = "done";
    if (current.raceId !== null) {
      const leadKey = buildMissionFamilies(state.threads).find((family) =>
        family.members.includes(key),
      )?.lead;
      const lead = leadKey ? state.threads.get(leadKey) : undefined;
      if (lead !== undefined && !lead.won) nextState = "race";
    }
    updateThread(key, { state: nextState, line: "Updated from your message" });
  });
  return missionActionSuccess();
}

function fixtureOpen(key: string): MissionActionResult {
  if (!useFixtureStore.getState().threads.has(key)) {
    return missionActionFailure("Thread not found");
  }
  useFixtureStore.setState({ activeThreadKey: key });
  return missionActionSuccess();
}

function fixtureMergePullRequest(key: string): MissionActionResult {
  const thread = currentThread(key);
  if (thread === null) return missionActionFailure("Thread not found");
  if (thread.pullRequest === null) {
    return missionActionFailure("This thread has no pull request to merge.");
  }
  const prev = thread;
  updateThread(
    key,
    { state: "settled", line: `PR ${thread.pullRequest.number} merged`, unread: false },
    { chain: false },
  );
  const message = `Merged PR ${thread.pullRequest.number}`;
  const undo = makeUndo("Undo", () => {
    restoreThread(key, prev);
    clearFixtureToast();
  });
  showFixtureToast(message, undo);
  return missionActionSuccess(message, undo);
}

function fixtureRestoreCheckpoint(
  key: string,
  checkpointId: string,
  files: boolean,
): MissionActionResult {
  const thread = currentThread(key);
  if (thread === null) return missionActionFailure("Thread not found");
  const event = buildEvents(key).find((candidate) => candidate.checkpointId === checkpointId);
  if (event === undefined) return missionActionFailure("That checkpoint is no longer available.");
  const message = files
    ? `Files are back to ${clockLabel(event.at ?? fixtureNowMs())}`
    : `Conversation is back to ${clockLabel(event.at ?? fixtureNowMs())}`;
  const undo = makeUndo("Undo", () => clearFixtureToast());
  showFixtureToast(message, undo);
  return missionActionSuccess(message, undo);
}

function fixtureBranchFrom(key: string, runId: string): MissionActionResult {
  const thread = currentThread(key);
  if (thread === null) return missionActionFailure("Thread not found");
  const state = useFixtureStore.getState();
  const suffix = state.threads.size + 1;
  const newId = `${thread.threadId}-fork-${suffix}`;
  const newKey = missionThreadKey(thread.environmentId, newId);
  const branchThread: MissionThread = {
    ...thread,
    key: newKey,
    threadId: newId,
    title: `${thread.title}, second try`,
    state: "running",
    since: fixtureNowMs(),
    updatedAt: fixtureNowMs(),
    line: `Branched from run ${runId}`,
    parentKey: null,
    groupId: null,
    groupKind: null,
    raceId: null,
    won: false,
    unread: false,
    snoozedUntil: null,
  };
  useFixtureStore.setState((current) => {
    const threads = new Map(current.threads);
    threads.set(newKey, branchThread);
    return { ...current, threads, threadOrder: [...current.threadOrder, newKey] };
  });
  scheduleTransition(newKey, 6000, () => {
    updateThread(newKey, { state: "done", line: "The branch is ready to read" });
  });
  showFixtureToast(`Branched from ${thread.title}`);
  return missionActionSuccess();
}

function fixtureLaunchRace(input: {
  readonly projectKey: string;
  readonly prompt: string;
  readonly baseBranch: string;
  readonly entries: readonly { readonly harnessId: string; readonly model: string }[];
}): MissionActionResult {
  if (input.entries.length < 2) return missionActionFailure("A race needs at least two runs.");
  const state = useFixtureStore.getState();
  const raceId = `r${state.threads.size + 1}`;
  const projectEntry = Object.values(PROJECTS).find(
    (project) =>
      project.id === input.projectKey || `${project.id}:${project.id}` === input.projectKey,
  );
  const project = projectEntry ?? PROJECTS.T;
  const created: string[] = [];
  const threads = new Map(state.threads);
  const order = [...state.threadOrder];
  for (const [index, entry] of input.entries.entries()) {
    const harness = harnessById(state.harnesses, entry.harnessId);
    if (harness === undefined) return missionActionFailure("That harness is not configured.");
    const id = `${raceId}-run-${index + 1}`;
    const key = missionThreadKey("Desktop", id);
    const title = input.prompt.trim().split(". ")[0]?.slice(0, 36) || `Run ${index + 1}`;
    const thread: MissionThread = {
      key,
      environmentId: "Desktop",
      threadId: id,
      title: `${title} ${index + 1}`,
      project,
      environmentLabel: "Desktop",
      environmentIcon: "monitor",
      providerInstanceId: harness.providerInstanceId,
      driverKind: harness.driverKind,
      model: entry.model,
      branch: `race-${raceId}-${index + 1}`,
      state: "running",
      since: fixtureNowMs(),
      line: "Run started in its own worktree",
      pinned: false,
      unread: false,
      snoozedUntil: null,
      parentKey: null,
      groupId: `race-${raceId}`,
      groupKind: "race",
      groupTitle: null,
      changes: { files: null, additions: null, deletions: null },
      pullRequest: null,
      lastError: null,
      prompt: input.prompt,
      raceId,
      won: false,
      afterKeys: [],
      tests: null,
      workedFor: null,
      startedAt: null,
      endedAt: null,
      outcome: null,
      tokens: null,
      artifactCount: null,
      updatedAt: fixtureNowMs(),
      say: null,
      messages: [],
      planSteps: null,
      files: [],
      finishLine: null,
    };
    threads.set(key, thread);
    order.push(key);
    created.push(key);
    scheduleTransition(key, 2200 + index * 700, () => {
      updateThread(key, {
        state: "race",
        line: "Ready to compare",
        tests: "12 of 12",
        workedFor: "0m 31s",
        since: fixtureNowMs(),
      });
    });
  }
  useFixtureStore.setState({ threads, threadOrder: order });
  const message = `${created.length} runs started`;
  showFixtureToast(message);
  return missionActionSuccess(message);
}

function fixtureJudgeRace(input: {
  readonly raceId: string;
  readonly harnessId: string;
  readonly model: string;
}): MissionActionResult {
  const state = useFixtureStore.getState();
  const harness = harnessById(state.harnesses, input.harnessId);
  if (harness === undefined) return missionActionFailure("That harness is not configured.");
  const runs = [...state.threads.values()].filter((thread) => thread.raceId === input.raceId);
  if (runs.length < 2) return missionActionFailure("This race has no runs to compare.");
  const preferred = runs[0];
  const message = `${harness.label} prefers ${preferred?.title ?? "the first run"}. It keeps the clock readable and passes every check.`;
  const undo = makeUndo("Undo", () => clearFixtureToast());
  showFixtureToast(message, undo);
  return missionActionSuccess(message, undo);
}

function fixtureCombineRace(input: {
  readonly raceId: string;
  readonly harnessId: string;
  readonly model: string;
  readonly instructions: string;
}): MissionActionResult {
  const state = useFixtureStore.getState();
  const harness = harnessById(state.harnesses, input.harnessId);
  if (harness === undefined) return missionActionFailure("That harness is not configured.");
  const runs = [...state.threads.values()].filter((thread) => thread.raceId === input.raceId);
  const project = runs[0]?.project ?? PROJECTS.T;
  const suffix = state.threads.size + 1;
  const id = `combine-${suffix}`;
  const key = missionThreadKey("Desktop", id);
  const prompt = input.instructions.trim() || "Combine the runs";
  const thread: MissionThread = {
    key,
    environmentId: "Desktop",
    threadId: id,
    title: prompt.slice(0, 40),
    project,
    environmentLabel: "Desktop",
    environmentIcon: "monitor",
    providerInstanceId: harness.providerInstanceId,
    driverKind: harness.driverKind,
    model: input.model,
    branch: "combine",
    state: "running",
    since: fixtureNowMs(),
    line: "Reading both branches",
    pinned: false,
    unread: false,
    snoozedUntil: null,
    parentKey: null,
    groupId: null,
    groupKind: null,
    groupTitle: null,
    changes: { files: null, additions: null, deletions: null },
    pullRequest: null,
    lastError: null,
    prompt,
    raceId: null,
    won: false,
    afterKeys: [],
    tests: null,
    workedFor: null,
    startedAt: null,
    endedAt: null,
    outcome: null,
    tokens: null,
    artifactCount: null,
    updatedAt: fixtureNowMs(),
    say: null,
    messages: [],
    planSteps: null,
    files: [],
    finishLine: null,
  };
  useFixtureStore.setState((current) => {
    const threads = new Map(current.threads);
    threads.set(key, thread);
    return { ...current, threads, threadOrder: [...current.threadOrder, key] };
  });
  scheduleTransition(key, 5000, () => {
    updateThread(key, { state: "done", line: "Combined the two night scenes" });
  });
  showFixtureToast("Combined both runs");
  return missionActionSuccess();
}

function fixtureAddHarness(driverKind: string): MissionActionResult {
  if (!(driverKind in MISSION_FIXTURE_DRIVERS)) {
    return missionActionFailure(`Unknown harness ${driverKind}`);
  }
  const driver = driverKind as FixtureDriverKind;
  const definition = MISSION_FIXTURE_DRIVERS[driver];
  const state = useFixtureStore.getState();
  const removed = state.harnesses.find(
    (harness) => harness.driverKind === driver && harness.removed,
  );
  if (removed !== undefined) {
    updateHarnesses((harnesses) =>
      harnesses.map((harness) =>
        harness.id === removed.id
          ? { ...harness, removed: false, enabled: true, available: true }
          : harness,
      ),
    );
    const message = `${removed.label} added`;
    showFixtureToast(message);
    return missionActionSuccess(message);
  }
  const sameCount = state.harnesses.filter((harness) => harness.driverKind === driver).length;
  let id = `${driverKind}${sameCount + 1}`;
  let suffix = sameCount + 1;
  while (state.harnesses.some((harness) => harness.providerInstanceId === id)) {
    suffix += 1;
    id = `${driverKind}${suffix}`;
  }
  const label = sameCount > 0 ? `${definition.label} ${sameCount + 1}` : definition.label;
  const harness = buildHarness({ id, driver, enabled: true }, label);
  updateHarnesses((harnesses) => [...harnesses, harness]);
  const message = `${harness.label} added`;
  showFixtureToast(message);
  return missionActionSuccess(message);
}

function fixtureSetHarnessEnabled(harnessId: string, enabled: boolean): MissionActionResult {
  const state = useFixtureStore.getState();
  const existing = harnessById(state.harnesses, harnessId);
  if (existing === undefined || existing.removed) return missionActionFailure("Harness not found");
  updateHarnesses((harnesses) =>
    harnesses.map((harness) =>
      harness.id === existing.id ? { ...harness, enabled, available: enabled } : harness,
    ),
  );
  return missionActionSuccess();
}

function fixtureRemoveHarness(harnessId: string): MissionActionResult {
  const state = useFixtureStore.getState();
  const existing = harnessById(state.harnesses, harnessId);
  if (existing === undefined) return missionActionFailure("Harness not found");
  const count = [...state.threads.values()].filter(
    (thread) => thread.providerInstanceId === existing.providerInstanceId,
  ).length;
  updateHarnesses((harnesses) =>
    harnesses.map((harness) =>
      harness.id === existing.id
        ? { ...harness, removed: true, enabled: false, available: false }
        : harness,
    ),
  );
  const message = `${existing.label} removed.${count > 0 ? ` ${pluralize(count, "thread")} kept.` : ""}`;
  const undo = makeUndo("Undo", () => {
    updateHarnesses((harnesses) =>
      harnesses.map((harness) =>
        harness.id === existing.id
          ? {
              ...harness,
              removed: false,
              enabled: existing.enabled,
              available: existing.available,
            }
          : harness,
      ),
    );
    clearFixtureToast();
  });
  showFixtureToast(message, undo);
  return missionActionSuccess(message, undo);
}

let cachedFamiliesThreads: ReadonlyMap<string, MissionThread> | null = null;
let cachedFamilies: readonly MissionFamily[] = [];
const EMPTY_FIXTURE_ARTIFACTS: readonly MissionArtifact[] = [];
const EMPTY_FIXTURE_EVENTS: readonly MissionEvent[] = [];
const EMPTY_FIXTURE_PREVIEW: MissionArtifactPreviewState = { status: "idle" };
const fixtureEventCache = new Map<string, readonly MissionEvent[]>();
let fixtureNowValue = fixtureNowMs();

function getFixtureEvents(key: string): readonly MissionEvent[] {
  const cached = fixtureEventCache.get(key);
  if (cached !== undefined) return cached;
  const events = buildEvents(key);
  fixtureEventCache.set(key, events);
  return events;
}

function getFixtureFamilies(): readonly MissionFamily[] {
  const { threads } = useFixtureStore.getState();
  if (cachedFamiliesThreads !== threads) {
    cachedFamiliesThreads = threads;
    cachedFamilies = buildMissionFamilies(threads, { now: fixtureNowMs() });
  }
  return cachedFamilies;
}

function makeFixtureDetailStore<T>(
  derive: (state: FixtureStoreState) => T,
  initial: T,
): MissionDetailStore<T> {
  let lastState: FixtureStoreState | null = null;
  let value = initial;
  const listeners = new Set<() => void>();
  let unsubscribe: (() => void) | null = null;
  const get = (): T => {
    const state = useFixtureStore.getState();
    if (state !== lastState) {
      lastState = state;
      const next = derive(state);
      if (!Object.is(value, next)) value = next;
    }
    return value;
  };
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      if (unsubscribe === null) {
        unsubscribe = useFixtureStore.subscribe(() => {
          const previous = value;
          get();
          if (value !== previous) {
            for (const item of listeners) item();
          }
        });
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && unsubscribe !== null) {
          unsubscribe();
          unsubscribe = null;
        }
      };
    },
    get,
  };
}

const fixturePendingStores = new Map<string, MissionDetailStore<MissionPending | null>>();
const fixtureArtifactStores = new Map<string, MissionDetailStore<readonly MissionArtifact[]>>();
const fixtureEventStores = new Map<string, MissionDetailStore<readonly MissionEvent[]>>();
const fixturePreviewStores = new Map<string, MissionDetailStore<MissionArtifactPreviewState>>();
const fixtureIndexStores = new Map<string, MissionDetailStore<readonly MissionArtifact[]>>();

const EMPTY_FIXTURE_PENDING_STORE: MissionDetailStore<MissionPending | null> = {
  subscribe: () => () => {},
  get: () => null,
};
const EMPTY_FIXTURE_ARTIFACT_STORE: MissionDetailStore<readonly MissionArtifact[]> = {
  subscribe: () => () => {},
  get: () => EMPTY_FIXTURE_ARTIFACTS,
};
const EMPTY_FIXTURE_EVENT_STORE: MissionDetailStore<readonly MissionEvent[]> = {
  subscribe: () => () => {},
  get: () => EMPTY_FIXTURE_EVENTS,
};

function fixturePendingStore(
  key: string,
  enabled: boolean,
): MissionDetailStore<MissionPending | null> {
  if (!enabled) return EMPTY_FIXTURE_PENDING_STORE;
  const cached = fixturePendingStores.get(key);
  if (cached !== undefined) return cached;
  const store = makeFixtureDetailStore<MissionPending | null>(
    (state) => state.pending.get(key) ?? null,
    null,
  );
  fixturePendingStores.set(key, store);
  return store;
}

function fixtureArtifactStore(
  key: string,
  enabled: boolean,
): MissionDetailStore<readonly MissionArtifact[]> {
  if (!enabled) return EMPTY_FIXTURE_ARTIFACT_STORE;
  const cached = fixtureArtifactStores.get(key);
  if (cached !== undefined) return cached;
  const store = makeFixtureDetailStore<readonly MissionArtifact[]>(
    (state) => state.artifacts.get(key) ?? EMPTY_FIXTURE_ARTIFACTS,
    EMPTY_FIXTURE_ARTIFACTS,
  );
  fixtureArtifactStores.set(key, store);
  return store;
}

function fixtureEventStore(
  key: string,
  enabled: boolean,
): MissionDetailStore<readonly MissionEvent[]> {
  if (!enabled) return EMPTY_FIXTURE_EVENT_STORE;
  const cached = fixtureEventStores.get(key);
  if (cached !== undefined) return cached;
  const store = makeFixtureDetailStore<readonly MissionEvent[]>(
    () => getFixtureEvents(key),
    getFixtureEvents(key),
  );
  fixtureEventStores.set(key, store);
  return store;
}

function fixtureArtifactPreviewStore(
  artifactId: string,
  versionIndex: number,
): MissionDetailStore<MissionArtifactPreviewState> {
  const cacheKey = `${artifactId}:${versionIndex}`;
  const cached = fixturePreviewStores.get(cacheKey);
  if (cached !== undefined) return cached;
  const store = makeFixtureDetailStore<MissionArtifactPreviewState>((state) => {
    for (const artifacts of state.artifacts.values()) {
      const artifact = artifacts.find((candidate) => candidate.id === artifactId);
      if (artifact === undefined) continue;
      const version = artifact.versions[versionIndex];
      return (
        version?.preview ?? {
          status: "unavailable",
          reason: "This version is no longer in the artifact.",
        }
      );
    }
    return { status: "unavailable", reason: "This artifact is no longer in the loaded messages." };
  }, EMPTY_FIXTURE_PREVIEW);
  fixturePreviewStores.set(cacheKey, store);
  return store;
}

function fixtureIndexStore(
  scope: MissionArtifactScope,
): MissionDetailStore<readonly MissionArtifact[]> {
  const cacheKey = `${scope.kind}:${scope.key}`;
  const cached = fixtureIndexStores.get(cacheKey);
  if (cached !== undefined) return cached;
  const store = makeFixtureDetailStore<readonly MissionArtifact[]>((state) => {
    if (scope.kind === "thread") {
      return state.artifacts.get(scope.key) ?? EMPTY_FIXTURE_ARTIFACTS;
    }
    let projectId = scope.key;
    if (scope.kind === "project") {
      const thread = state.threads.get(scope.key);
      if (thread?.project) projectId = thread.project.id;
    }
    const result: MissionArtifact[] = [];
    for (const [threadKey, artifacts] of state.artifacts) {
      if (scope.kind === "project") {
        const thread = state.threads.get(threadKey);
        const id = thread?.project?.id ?? null;
        const separator = projectId.lastIndexOf(":");
        const bare = separator >= 0 ? projectId.slice(separator + 1) : projectId;
        if (id !== projectId && id !== bare) continue;
      }
      result.push(...artifacts);
    }
    return result.length === 0 ? EMPTY_FIXTURE_ARTIFACTS : result;
  }, EMPTY_FIXTURE_ARTIFACTS);
  fixtureIndexStores.set(cacheKey, store);
  return store;
}

let fixtureSubscribers = 0;
let fixtureNowTimer: ReturnType<typeof setInterval> | null = null;

function subscribeFixture(listener: () => void): () => void {
  fixtureSubscribers += 1;
  if (fixtureNowTimer === null) {
    fixtureNowTimer = setInterval(() => {
      fixtureNowValue = fixtureNowMs();
      listener();
    }, 30_000);
  }
  const unsubscribe = useFixtureStore.subscribe(listener);
  return () => {
    unsubscribe();
    fixtureSubscribers = Math.max(0, fixtureSubscribers - 1);
    if (fixtureSubscribers === 0 && fixtureNowTimer !== null) {
      clearInterval(fixtureNowTimer);
      fixtureNowTimer = null;
    }
  };
}

const fixtureSourceBase = {
  fixtureDiff: getMissionFixtureDiff,
  mode: "fixture" as const,
  subscribe: subscribeFixture,
  subscribeToast: (listener: () => void) => useFixtureStore.subscribe(listener),
  getNow: () => fixtureNowValue,
  getFamilies: getFixtureFamilies,
  getThreads: () => useFixtureStore.getState().threads,
  getThread: (key: string) => useFixtureStore.getState().threads.get(key) ?? null,
  getHarnesses: () => useFixtureStore.getState().harnesses,
  getToast: () => useFixtureStore.getState().toast,
  dismissToast: clearFixtureToast,
  getPendingStore: fixturePendingStore,
  getArtifactStore: fixtureArtifactStore,
  getEventStore: fixtureEventStore,
  getArtifactPreviewStore: fixtureArtifactPreviewStore,
  loadArtifactPreview: () => {},
  getArtifactIndexStore: fixtureIndexStore,
};

function buildFixtureActions(navigate: ReturnType<typeof useNavigate>): MissionActions {
  return {
    answer: (input) => Promise.resolve(fixtureAnswer(input.key, input.requestId, input.answers)),
    allow: (input) =>
      Promise.resolve(
        input.decision === "decline"
          ? fixtureDeny(input.key, input.requestId)
          : fixtureAllow(input.key, input.requestId),
      ),
    deny: (input) => Promise.resolve(fixtureDeny(input.key, input.requestId)),
    approvePlan: (input) => Promise.resolve(fixtureApprovePlan(input.key, input.planId)),
    message: (key, text) => Promise.resolve(fixtureMessage(key, text)),
    messageMany: (keys, text) => {
      for (const key of normalizeFixtureKeys(keys)) {
        const result = fixtureMessage(key, text);
        if (!result.ok) return Promise.resolve(result);
      }
      return Promise.resolve(
        missionActionSuccess(`Sent to ${normalizeFixtureKeys(keys).length} threads`),
      );
    },
    retry: (key, harnessId) => Promise.resolve(fixtureRetry(key, harnessId)),
    settle: (keys) => Promise.resolve(fixtureSettle(keys)),
    reopen: (keys) => Promise.resolve(fixtureReopen(keys)),
    snooze: (keys, untilIso) => Promise.resolve(fixtureSnooze(keys, untilIso)),
    wake: (keys) => Promise.resolve(fixtureWake(keys)),
    pin: (keys) => Promise.resolve(fixturePin(keys)),
    unpin: (keys) => Promise.resolve(fixtureUnpin(keys)),
    markRead: async (key) =>
      fixtureBatch(key, { update: () => ({ unread: false }), message: () => "Marked read" }),
    markUnread: (keys) => Promise.resolve(fixtureMarkUnread(keys)),
    stop: (keys) => Promise.resolve(fixtureStop(keys)),
    open: (key) => {
      const result = fixtureOpen(key);
      if (result.ok) {
        const thread = useFixtureStore.getState().threads.get(key);
        void navigate({
          href: missionFixtureHref({ surface: "thread", thread: thread?.threadId ?? key }),
        });
      }
      return Promise.resolve(result);
    },
    openRace: (raceId) => {
      void navigate({
        href: missionFixtureHref({
          surface: "race",
          ...(raceId ? { race: raceId } : {}),
        }),
      });
      return Promise.resolve(missionActionSuccess());
    },
    pickRace: (key) => Promise.resolve(fixturePickRace(key)),
    launchRace: (input) => Promise.resolve(fixtureLaunchRace(input)),
    judgeRace: (input) => Promise.resolve(fixtureJudgeRace(input)),
    combineRace: (input) => Promise.resolve(fixtureCombineRace(input)),
    mergePullRequest: (key) => Promise.resolve(fixtureMergePullRequest(key)),
    timelineDiff: async (key) =>
      missionActionSuccess(getMissionFixtureDiff(key)?.lines.join("\n") ?? "No changes to review."),
    restoreCheckpoint: (input) =>
      Promise.resolve(fixtureRestoreCheckpoint(input.key, input.checkpointId, input.files)),
    branchFrom: (input) => Promise.resolve(fixtureBranchFrom(input.key, input.runId)),
    addHarness: (driverKind) => Promise.resolve(fixtureAddHarness(driverKind)),
    setHarnessEnabled: (harnessId, enabled) =>
      Promise.resolve(fixtureSetHarnessEnabled(harnessId, enabled)),
    removeHarness: (harnessId) => Promise.resolve(fixtureRemoveHarness(harnessId)),
  };
}

export function getMissionFixtureDiff(threadKey: string): MissionFixtureDiff | null {
  return useFixtureStore.getState().diffs.get(threadKey) ?? null;
}

export function useMissionFixtureState(): FixtureStoreState {
  return useFixtureStore();
}

export function FixtureMissionProvider({ children }: { readonly children: ReactNode }) {
  const navigate = useNavigate();
  const baseSource = useState(fixtureSourceBase)[0];
  const actions = useState(() => buildFixtureActions(navigate))[0];
  const value = useState<MissionSourceValue>(() => ({ ...baseSource, actions }))[0];
  return (
    <MissionSourceProvider value={value}>
      {children}
      <MissionToastHost />
    </MissionSourceProvider>
  );
}

export function fixtureThreadsByName(): ReadonlyMap<string, MissionThread> {
  return indexMissionThreads([...useFixtureStore.getState().threads.values()]);
}

export function resolveMissionFixtureThreadKey(threadIdOrKey: string): string | null {
  const state = useFixtureStore.getState();
  if (state.threads.has(threadIdOrKey)) return threadIdOrKey;
  for (const thread of state.threads.values()) {
    if (thread.threadId === threadIdOrKey) return thread.key;
  }
  return null;
}

export function getMissionFixtureReviewQueue(): readonly {
  readonly threadKey: string;
  readonly artifactIndex: number;
}[] {
  const state = useFixtureStore.getState();
  const queue: { threadKey: string; artifactIndex: number }[] = [];
  for (const thread of state.threads.values()) {
    if (thread.state !== "done" && thread.state !== "pr") continue;
    const artifacts = state.artifacts.get(thread.key) ?? [];
    artifacts.forEach((_, artifactIndex) => {
      queue.push({ threadKey: thread.key, artifactIndex });
    });
  }
  return queue;
}

export function setMissionFixtureActiveThread(threadIdOrKey: string | null): string | null {
  const key =
    threadIdOrKey === null
      ? null
      : (resolveMissionFixtureThreadKey(threadIdOrKey) ?? threadIdOrKey);
  useFixtureStore.setState({ activeThreadKey: key });
  return key;
}
