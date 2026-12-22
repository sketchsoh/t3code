import { currentThreadGroup } from "@t3tools/client-runtime/state/thread-groups";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";

import { godOfChat, godOfThread, type GodId } from "../fork/cabins/cabins";
import { readEnvironmentThreadGroupsEnabled, readThreadShells } from "../state/entities";

/**
 * The group a group draft's first send starts its thread in, under the group's current name.
 * Undefined when the draft has no group or the machine it sends to has Thread groups off.
 */
export function draftSendGroup(
  group: ThreadGroup | undefined,
  environmentId: EnvironmentId,
): ThreadGroup | undefined {
  if (!group || !readEnvironmentThreadGroupsEnabled(environmentId)) return undefined;
  return currentThreadGroup(group, readThreadShells());
}

/**
 * Returns the cabin god if a draft's claimed cabin group would be silently dropped because the
 * target machine has Thread groups turned off.
 */
export function cabinDraftBlockedByGroupsOff(
  group: ThreadGroup | undefined,
  environmentId: EnvironmentId,
): GodId | null {
  if (!group || godOfChat(group.id) !== null) return null;
  const god = godOfThread(group.id);
  if (god === "hermes") return null;
  return readEnvironmentThreadGroupsEnabled(environmentId) ? null : god;
}
