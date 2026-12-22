import { create } from "zustand";

import {
  EMPTY_MISSION_FILTERS,
  type MissionAgeFilter,
  type MissionFilters,
  type MissionGroupBy,
  type MissionStatusFilter,
} from "./model";
import { canonicalRaceId } from "./mist";

export type MissionRail = "artifacts" | "details";
export type MissionDrawer = "timeline" | "terminal";
export type MissionRaceViewMode = "preview" | "files" | "checks";
export type MissionRaceSurfaceMode = "compare" | "setup";

export interface MissionRaceSelection {
  readonly harnessId: string;
  readonly model: string;
}

export interface MissionRaceState {
  readonly raceId: string | null;
  readonly mode: MissionRaceSurfaceMode;
  readonly view: MissionRaceViewMode;
  readonly leftRunKey: string | null;
  readonly rightRunKey: string | null;
  readonly blind: boolean;
  readonly blindByRace: Readonly<Record<string, boolean>>;
  readonly judge: string | null;
  readonly prompt: string;
  readonly projectId: string | null;
  readonly selections: readonly MissionRaceSelection[];
}

export interface MissionReviewQueueItem {
  readonly threadKey: string;
  readonly artifactIndex: number;
  /** Finds the file again when the thread gains others. The index is used when this is absent. */
  readonly fileKey?: string;
}

export interface MissionReviewState {
  readonly queue: readonly MissionReviewQueueItem[];
  readonly index: number;
  readonly version: number | "wipe";
  /** Opened from a list of files to look at, so there is no result to decide on. */
  readonly browse?: boolean;
}

export interface MissionOverviewSelectionState {
  readonly filters: MissionFilters;
  readonly scrollY: number;
  readonly cursorKey: string | null;
  readonly selectedKeys: readonly string[];
}

export interface MissionState {
  readonly overview: MissionOverviewSelectionState;
  readonly rail: MissionRail | null;
  readonly drawer: MissionDrawer | null;
  readonly drawerByThread: Readonly<Record<string, MissionDrawer | null>>;
  readonly review: MissionReviewState;
  readonly race: MissionRaceState;
  readonly activeThreadKey: string | null;
  setFilters: (patch: Partial<MissionFilters>) => void;
  setStatusFilter: (status: MissionStatusFilter) => void;
  toggleHarnessFilter: (...harnessIds: readonly string[]) => void;
  clearHarnessFilters: () => void;
  setEnvironmentFilter: (environment: string | null) => void;
  setQuery: (query: string) => void;
  setGroupBy: (groupBy: MissionGroupBy) => void;
  setAgeFilter: (age: MissionAgeFilter) => void;
  resetFilters: () => void;
  setScrollY: (scrollY: number) => void;
  setCursorKey: (cursorKey: string | null) => void;
  setSelectedKeys: (selectedKeys: readonly string[]) => void;
  toggleSelectedKey: (key: string) => void;
  clearSelection: () => void;
  setRail: (rail: MissionRail | null) => void;
  toggleRail: (rail: MissionRail) => void;
  setDrawer: (drawer: MissionDrawer | null) => void;
  toggleDrawer: (drawer: MissionDrawer) => void;
  setThreadDrawer: (threadKey: string, drawer: MissionDrawer | null) => void;
  toggleThreadDrawer: (threadKey: string, drawer: MissionDrawer) => void;
  setActiveThreadKey: (key: string | null) => void;
  openReview: (queue: readonly MissionReviewQueueItem[], index?: number, browse?: boolean) => void;
  setReviewIndex: (index: number) => void;
  setReviewVersion: (version: number | "wipe") => void;
  closeReview: () => void;
  setRaceState: (patch: Partial<MissionRaceState>) => void;
  setRaceMist: (raceId: string, blind: boolean) => void;
  openRace: (options?: {
    readonly raceId?: string | null;
    readonly mode?: MissionRaceSurfaceMode;
    readonly prompt?: string;
    readonly view?: MissionRaceViewMode;
  }) => void;
  closeRace: () => void;
}

const DEFAULT_RACE_STATE: MissionRaceState = {
  raceId: null,
  mode: "compare",
  view: "preview",
  leftRunKey: null,
  rightRunKey: null,
  blind: true,
  blindByRace: {},
  judge: null,
  prompt: "",
  projectId: null,
  selections: [],
};

export const useMissionStore = create<MissionState>((set) => ({
  overview: {
    filters: EMPTY_MISSION_FILTERS,
    scrollY: 0,
    cursorKey: null,
    selectedKeys: [],
  },
  rail: null,
  drawer: null,
  drawerByThread: {},
  review: { queue: [], index: 0, version: 0 },
  race: DEFAULT_RACE_STATE,
  activeThreadKey: null,
  setFilters: (patch) =>
    set((state) => ({
      overview: { ...state.overview, scrollY: 0, filters: { ...state.overview.filters, ...patch } },
    })),
  setStatusFilter: (status) =>
    set((state) => ({
      overview: { ...state.overview, scrollY: 0, filters: { ...state.overview.filters, status } },
    })),
  toggleHarnessFilter: (...toggled) =>
    set((state) => {
      const current = state.overview.filters.harnessIds;
      const rest = current.filter((id) => !toggled.includes(id));
      const harnessIds = rest.length < current.length ? rest : [...current, ...toggled];
      return {
        overview: {
          ...state.overview,
          scrollY: 0,
          filters: { ...state.overview.filters, harnessIds },
        },
      };
    }),
  clearHarnessFilters: () =>
    set((state) => ({
      overview: {
        ...state.overview,
        scrollY: 0,
        filters: { ...state.overview.filters, harnessIds: [] },
      },
    })),
  setEnvironmentFilter: (environment) =>
    set((state) => ({
      overview: {
        ...state.overview,
        scrollY: 0,
        filters: { ...state.overview.filters, environment },
      },
    })),
  setQuery: (query) =>
    set((state) => ({
      overview: { ...state.overview, scrollY: 0, filters: { ...state.overview.filters, query } },
    })),
  setGroupBy: (groupBy) =>
    set((state) => ({
      overview: {
        ...state.overview,
        scrollY: 0,
        filters: { ...state.overview.filters, groupBy },
      },
    })),
  setAgeFilter: (age) =>
    set((state) => ({
      overview: { ...state.overview, scrollY: 0, filters: { ...state.overview.filters, age } },
    })),
  resetFilters: () =>
    set((state) => ({
      overview: {
        ...state.overview,
        scrollY: 0,
        filters: { ...state.overview.filters, ...EMPTY_MISSION_FILTERS },
      },
    })),
  setScrollY: (scrollY) => set((state) => ({ overview: { ...state.overview, scrollY } })),
  setCursorKey: (cursorKey) => set((state) => ({ overview: { ...state.overview, cursorKey } })),
  setSelectedKeys: (selectedKeys) =>
    set((state) => ({ overview: { ...state.overview, selectedKeys } })),
  toggleSelectedKey: (key) =>
    set((state) => {
      const selected = state.overview.selectedKeys;
      return {
        overview: {
          ...state.overview,
          selectedKeys: selected.includes(key)
            ? selected.filter((candidate) => candidate !== key)
            : [...selected, key],
        },
      };
    }),
  clearSelection: () => set((state) => ({ overview: { ...state.overview, selectedKeys: [] } })),
  setRail: (rail) => set({ rail }),
  toggleRail: (rail) => set((state) => ({ rail: state.rail === rail ? null : rail })),
  setDrawer: (drawer) => set({ drawer }),
  toggleDrawer: (drawer) => set((state) => ({ drawer: state.drawer === drawer ? null : drawer })),
  setThreadDrawer: (threadKey, drawer) =>
    set((state) => {
      const current = state.drawerByThread[threadKey] ?? null;
      if (current === drawer) return state;
      return { drawerByThread: { ...state.drawerByThread, [threadKey]: drawer } };
    }),
  toggleThreadDrawer: (threadKey, drawer) =>
    set((state) => {
      const current = state.drawerByThread[threadKey] ?? null;
      const next = current === drawer ? null : drawer;
      return { drawerByThread: { ...state.drawerByThread, [threadKey]: next } };
    }),
  setActiveThreadKey: (activeThreadKey) => set({ activeThreadKey }),
  openReview: (queue, index = 0, browse = false) =>
    set({
      review: {
        queue,
        index: queue.length === 0 ? 0 : Math.max(0, Math.min(queue.length - 1, index)),
        version: 0,
        browse,
      },
    }),
  setReviewIndex: (index) =>
    set((state) => {
      const length = state.review.queue.length;
      const nextIndex = length === 0 ? 0 : ((index % length) + length) % length;
      return { review: { ...state.review, index: nextIndex, version: 0 } };
    }),
  setReviewVersion: (version) => set((state) => ({ review: { ...state.review, version } })),
  closeReview: () => set({ review: { queue: [], index: 0, version: 0 } }),
  setRaceState: (patch) => set((state) => ({ race: { ...state.race, ...patch } })),
  setRaceMist: (raceId, blind) =>
    set((state) => ({
      race: {
        ...state.race,
        blind,
        blindByRace: { ...state.race.blindByRace, [canonicalRaceId(raceId)]: blind },
      },
    })),
  openRace: (options = {}) =>
    set((state) => {
      const raceChanged = options.raceId !== undefined && options.raceId !== state.race.raceId;
      if (raceChanged) {
        return {
          race: {
            ...DEFAULT_RACE_STATE,
            blindByRace: state.race.blindByRace,
            raceId: options.raceId ?? null,
            mode: options.mode ?? "compare",
            view: options.view ?? "preview",
            prompt: options.prompt ?? "",
          },
        };
      }
      return {
        race: {
          ...state.race,
          ...(options.raceId !== undefined ? { raceId: options.raceId } : {}),
          mode: options.mode ?? "compare",
          view: options.view ?? state.race.view,
          prompt: options.prompt ?? state.race.prompt,
        },
      };
    }),
  closeRace: () => set((state) => ({ race: { ...state.race, mode: "compare", judge: null } })),
}));

export function getMissionStoreState(): MissionState {
  return useMissionStore.getState();
}

export function selectMissionRail(state: MissionState): MissionRail | null {
  return state.rail;
}

export function selectMissionDrawer(state: MissionState): MissionDrawer | null {
  return state.drawer;
}

export function selectMissionThreadDrawer(
  state: MissionState,
  threadKey: string | null,
): MissionDrawer | null {
  if (threadKey === null || threadKey === "") return null;
  return state.drawerByThread[threadKey] ?? null;
}

export function selectMissionFilters(state: MissionState): MissionFilters {
  return state.overview.filters;
}

export function selectMissionScrollY(state: MissionState): number {
  return state.overview.scrollY;
}

export function selectMissionCursorKey(state: MissionState): string | null {
  return state.overview.cursorKey;
}

export function selectMissionSelectedKeys(state: MissionState): readonly string[] {
  return state.overview.selectedKeys;
}

export function resetMissionStoreForTests(): void {
  useMissionStore.setState({
    overview: {
      filters: EMPTY_MISSION_FILTERS,
      scrollY: 0,
      cursorKey: null,
      selectedKeys: [],
    },
    rail: null,
    drawer: null,
    drawerByThread: {},
    review: { queue: [], index: 0, version: 0 },
    race: DEFAULT_RACE_STATE,
    activeThreadKey: null,
  });
}
