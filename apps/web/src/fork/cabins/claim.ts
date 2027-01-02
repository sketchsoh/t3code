/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import * as Schema from "effect/Schema";
import { readEnvironmentThreadGroupsEnabled } from "../../state/entities";
import { claimGroup, GOD_IDS, GODS, type GodId } from "./cabins";
import { GOD_ART } from "./GodFace";

export const FOLDED_CABINS_KEY = "dern.cabins.folded";
export const foldedCabinsSchema = Schema.Array(Schema.Literals(GOD_IDS));

export function isCabinGroupId(groupId: string | null | undefined): boolean {
  if (!groupId?.startsWith("cabin-")) return false;
  const id = groupId.slice("cabin-".length);
  return GOD_IDS.some((god) => god === id);
}

export interface CabinClaimChange {
  readonly thread: EnvironmentThreadShell;
  readonly group: ThreadGroup | null;
}

export interface CabinGroupUpdateInput {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly group: ThreadGroup | null;
  readonly expectedGroup: ThreadGroup | null;
}

export type CabinGroupUpdateResult =
  | { readonly _tag: "Success" }
  | { readonly _tag: "Failure"; readonly error?: unknown };

export type CabinGroupUpdateFn = (input: CabinGroupUpdateInput) => Promise<CabinGroupUpdateResult>;

export type CabinClaimOutcome =
  | { readonly status: "empty" }
  | { readonly status: "in-flight" }
  | { readonly status: "succeeded"; readonly changes: readonly CabinClaimChange[] }
  | {
      readonly status: "rolled-back";
      readonly changes: readonly CabinClaimChange[];
      readonly failedCount: number;
      readonly rollbackFailedCount: number;
      readonly error?: unknown;
      readonly title: string;
      readonly description: string;
    };

const defaultInFlightClaimKeys = new Set<string>();

function claimLockKeys(changes: readonly CabinClaimChange[]): readonly string[] {
  const keys = new Set<string>();
  for (const change of changes) {
    keys.add(scopedThreadKey(scopeThreadRef(change.thread.environmentId, change.thread.id)));
    if (change.thread.group?.id.startsWith("race-")) keys.add(`race:${change.thread.group.id}`);
    if (change.group?.id.startsWith("race-")) keys.add(`race:${change.group.id}`);
  }
  return [...keys];
}

async function safeUpdate(
  update: CabinGroupUpdateFn,
  input: CabinGroupUpdateInput,
): Promise<CabinGroupUpdateResult> {
  try {
    return await update(input);
  } catch (error) {
    return { _tag: "Failure", error };
  }
}

export async function runCabinClaim(
  changes: readonly CabinClaimChange[],
  update: CabinGroupUpdateFn,
  options?: {
    readonly inFlight?: Set<string>;
    readonly undo?: boolean;
    readonly onOptimisticStart?: (changes: readonly CabinClaimChange[]) => void;
    readonly onRollback?: (changes: readonly CabinClaimChange[]) => void;
  },
): Promise<CabinClaimOutcome> {
  if (changes.length === 0) return { status: "empty" };
  const inFlight = options?.inFlight ?? defaultInFlightClaimKeys;
  const locks = claimLockKeys(changes);
  if (locks.some((key) => inFlight.has(key))) return { status: "in-flight" };
  for (const key of locks) inFlight.add(key);

  try {
    options?.onOptimisticStart?.(changes);
    const results = await Promise.all(
      changes.map((change) =>
        safeUpdate(update, {
          environmentId: change.thread.environmentId,
          threadId: change.thread.id,
          group: change.group,
          expectedGroup: change.thread.group ?? null,
        }),
      ),
    );
    const failedIndices: number[] = [];
    const succeededChanges: CabinClaimChange[] = [];
    let firstError: unknown;
    for (let index = 0; index < results.length; index += 1) {
      const result = results[index]!;
      if (result._tag === "Failure") {
        failedIndices.push(index);
        if (firstError === undefined) firstError = result.error;
      } else {
        succeededChanges.push(changes[index]!);
      }
    }
    if (failedIndices.length === 0) {
      return { status: "succeeded", changes };
    }

    const rollbackResults = await Promise.all(
      succeededChanges.map((change) =>
        safeUpdate(update, {
          environmentId: change.thread.environmentId,
          threadId: change.thread.id,
          group: change.thread.group ?? null,
          expectedGroup: change.group,
        }),
      ),
    );
    const rollbackFailedCount = rollbackResults.filter(
      (result) => result._tag === "Failure",
    ).length;

    options?.onRollback?.(changes);

    const isUndo = options?.undo === true;
    const title =
      rollbackFailedCount > 0
        ? isUndo
          ? "Could not finish undoing cabin move"
          : "Could not finish moving to cabin"
        : isUndo
          ? "Could not undo cabin move"
          : "Could not move to cabin";
    const description =
      rollbackFailedCount > 0
        ? "Some threads could not be put back in their previous group. Check the connection and refresh."
        : "Nothing was changed. Check the connection and try again.";

    return {
      status: "rolled-back",
      changes,
      failedCount: failedIndices.length,
      rollbackFailedCount,
      error: firstError,
      title,
      description,
    };
  } finally {
    for (const key of locks) inFlight.delete(key);
  }
}

export function undoCabinClaim(
  changes: readonly CabinClaimChange[],
  update: CabinGroupUpdateFn,
  options?: {
    readonly inFlight?: Set<string>;
    readonly onOptimisticStart?: (changes: readonly CabinClaimChange[]) => void;
    readonly onRollback?: (changes: readonly CabinClaimChange[]) => void;
  },
): Promise<CabinClaimOutcome> {
  const reverted: CabinClaimChange[] = changes.map((change) => ({
    thread: { ...change.thread, group: change.group },
    group: change.thread.group ?? null,
  }));
  return runCabinClaim(reverted, update, { ...options, undo: true });
}

export function expandRaceMembers(
  targets: readonly EnvironmentThreadShell[],
  allThreads: readonly EnvironmentThreadShell[],
): readonly EnvironmentThreadShell[] {
  const raceIds = new Set<string>();
  const byKey = new Map<string, EnvironmentThreadShell>();
  for (const thread of targets) {
    byKey.set(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)), thread);
    if (thread.group?.id.startsWith("race-")) raceIds.add(thread.group.id);
  }
  if (raceIds.size === 0) return targets;
  for (const thread of allThreads) {
    if (thread.archivedAt !== null) continue;
    if (thread.group && raceIds.has(thread.group.id)) {
      byKey.set(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)), thread);
    }
  }
  return [...byKey.values()];
}

export function buildCabinClaimChanges(
  threads: readonly EnvironmentThreadShell[],
  god: GodId,
): readonly CabinClaimChange[] {
  const changes: CabinClaimChange[] = [];
  for (const thread of threads) {
    const next = claimGroup(thread.group, god);
    if ((next?.id ?? null) === (thread.group?.id ?? null)) continue;
    changes.push({ thread, group: next });
  }
  return changes;
}

export type CabinClaimAvailability =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: "offline" | "groups-disabled";
      readonly label: string;
      readonly title: string;
      readonly description: string;
    };

export function checkCabinClaimAvailability(
  threads: readonly EnvironmentThreadShell[],
  connectedEnvironmentIds: ReadonlySet<EnvironmentId>,
): CabinClaimAvailability {
  const envIds = new Set(threads.map((thread) => thread.environmentId));
  for (const environmentId of envIds) {
    if (!connectedEnvironmentIds.has(environmentId)) {
      return {
        ok: false,
        reason: "offline",
        label: "Offline",
        title: "Machine is offline",
        description: "Reconnect this machine before moving threads between cabins.",
      };
    }
  }
  for (const environmentId of envIds) {
    if (!readEnvironmentThreadGroupsEnabled(environmentId)) {
      return {
        ok: false,
        reason: "groups-disabled",
        label: "Groups off",
        title: "Thread groups are turned off",
        description: "Enable Labs -> Thread groups on this machine to move threads between cabins.",
      };
    }
  }
  return { ok: true };
}

function panelAnimationsActive(element: Element | null): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const host = element?.closest("[data-panel-animations]");
  if (host && host.getAttribute("data-panel-animations") !== "true") return false;
  return true;
}

export function playClaimAnimation(god: GodId, row: HTMLElement | null): void {
  if (typeof document === "undefined") return;
  const animated = panelAnimationsActive(
    row ?? document.querySelector(`[data-cabin-drop="${god}"]`),
  );
  const color = GOD_ART[god].light;
  const heading = document.querySelector<HTMLElement>(`[data-cabin-drop="${god}"]`);
  const face = heading?.querySelector<Element>("[data-god-face]");
  if (animated && face) {
    face.animate(
      [
        { transform: "translateY(0px) rotate(0deg)" },
        { transform: "translateY(3px) rotate(6deg)", offset: 0.35 },
        { transform: "translateY(-2px) rotate(0deg)", offset: 0.7 },
        { transform: "translateY(0px) rotate(0deg)" },
      ],
      { duration: 420, easing: "cubic-bezier(.25,1,.5,1)" },
    );
  }
  if (!row) return;
  const glyph = heading?.querySelector("[data-god-glyph]");
  const mark = (
    row.querySelector("img, [data-testid='project-favicon'], [data-sidebar-row] > span") ?? row
  ).getBoundingClientRect();
  if (!glyph || mark.width === 0 || mark.height === 0) return;

  row.style.setProperty("--cabin-color", color);
  row.classList.add("cabin-claim-row");

  const sign = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  sign.setAttribute("viewBox", "0 0 48 48");
  sign.setAttribute("class", "cabin-claim-sign");
  sign.setAttribute("aria-hidden", "true");
  sign.style.left = `${mark.left + mark.width / 2 - 30}px`;
  sign.style.top = `${mark.top - 42}px`;
  sign.style.setProperty("--cabin-color", color);
  sign.append(glyph.cloneNode(true));
  document.body.append(sign);

  const cleanup = () => {
    sign.remove();
    row.classList.remove("cabin-claim-row");
  };

  const duration = animated ? 1500 : 1200;
  const animation = sign.animate(
    animated
      ? [
          { opacity: 0, transform: "translateY(26px) scale(0.35)" },
          { opacity: 1, transform: "translateY(0px) scale(1)", offset: 0.28 },
          { opacity: 1, transform: "translateY(-3px) scale(1)", offset: 0.72 },
          { opacity: 0, transform: "translateY(-14px) scale(1.06)" },
        ]
      : [
          { opacity: 0, transform: "none" },
          { opacity: 1, transform: "none", offset: 0.2 },
          { opacity: 1, transform: "none", offset: 0.8 },
          { opacity: 0, transform: "none" },
        ],
    { duration, easing: "cubic-bezier(.22,1,.36,1)", fill: "both" },
  );
  void animation.finished.catch(() => undefined).then(cleanup);
}

export function playClaimCancelAnimation(
  fromPoint: { readonly x: number; readonly y: number },
  target: HTMLElement | null,
): void {
  if (!target || !panelAnimationsActive(target)) return;
  const rect = target.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const dx = fromPoint.x - (rect.left + rect.width / 2);
  const dy = fromPoint.y - (rect.top + rect.height / 2);
  if (Math.hypot(dx, dy) < 8) return;
  target.animate(
    [
      {
        transform: `translate(${Math.round(dx * 0.28)}px, ${Math.round(dy * 0.28)}px)`,
        opacity: 0.65,
      },
      { transform: "translate(0px, 0px)", opacity: 1 },
    ],
    { duration: 220, easing: "cubic-bezier(.25,1,.5,1)" },
  );
}

export const CLAIM_OVERRIDE_TTL_MS = 4000;

export interface PendingClaimEntry {
  readonly fromGroupId: string | null;
  readonly to: ThreadGroup | null;
  readonly settledAtMs: number | null;
  readonly settledUpdatedAt: string | null;
}

export function releaseMatchedClaims(
  pendingClaims: ReadonlyMap<string, PendingClaimEntry>,
  threads: readonly EnvironmentThreadShell[],
  nowMs = Date.now(),
): ReadonlyMap<string, PendingClaimEntry> {
  if (pendingClaims.size === 0) return pendingClaims;
  let next: Map<string, PendingClaimEntry> | null = null;
  for (const thread of threads) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const entry = pendingClaims.get(key);
    if (!entry || entry.settledAtMs === null) continue;
    const currentId = thread.group?.id ?? null;
    const targetId = entry.to?.id ?? null;
    const syncedPast =
      entry.settledUpdatedAt !== null && thread.updatedAt !== entry.settledUpdatedAt;
    const expired = nowMs - entry.settledAtMs >= CLAIM_OVERRIDE_TTL_MS;
    if (currentId === targetId || currentId !== entry.fromGroupId || syncedPast || expired) {
      if (next === null) next = new Map(pendingClaims);
      next.delete(key);
    }
  }
  return next ?? pendingClaims;
}

export function cabinName(god: GodId): string {
  return GODS[god].name;
}

export interface CabinAndCaptainMenuItem {
  readonly id: "cabins";
  readonly label: string;
  readonly detail?: string;
  readonly disabled?: boolean;
  readonly children?: ReadonlyArray<{
    readonly id: `cabin:${GodId}` | `captain:${string}`;
    readonly label: string;
    readonly checked?: boolean;
    readonly separatorBefore?: boolean;
    readonly disabled?: boolean;
  }>;
}

export function buildCabinAndCaptainMenuItem(options: {
  readonly label: string;
  readonly availability: CabinClaimAvailability;
  readonly disabled: boolean;
  readonly checkedGod: (god: GodId) => boolean;
  readonly nonGodCaptains: ReadonlyArray<{ readonly id: string; readonly title: string }>;
  readonly captainsDisabled?: boolean;
}): CabinAndCaptainMenuItem {
  const captainsDisabled = options.captainsDisabled ?? options.disabled;
  const captainChildren = options.nonGodCaptains.map((captain, index) => ({
    id: `captain:${captain.id}` as const,
    label: captain.title,
    ...(index === 0 ? { separatorBefore: true } : {}),
    ...(captainsDisabled ? { disabled: true } : {}),
  }));
  if (!options.availability.ok) {
    if (captainChildren.length === 0) {
      return {
        id: "cabins",
        label: options.label,
        detail: options.availability.label,
        disabled: true,
      };
    }
    return {
      id: "cabins",
      label: options.label,
      disabled: false,
      children: [
        ...GOD_IDS.map((god) => ({
          id: `cabin:${god}` as const,
          label: GODS[god].name,
          checked: options.checkedGod(god),
          disabled: true,
        })),
        ...captainChildren,
      ],
    };
  }
  return {
    id: "cabins",
    label: options.label,
    disabled: options.disabled && captainChildren.length === 0,
    children: [
      ...GOD_IDS.map((god) => ({
        id: `cabin:${god}` as const,
        label: GODS[god].name,
        checked: options.checkedGod(god),
        ...(options.disabled ? { disabled: true } : {}),
      })),
      ...captainChildren,
    ],
  };
}
