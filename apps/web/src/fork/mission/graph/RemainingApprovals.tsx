import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { ChildThreadApprovals } from "../../../components/chat/ChildThreadApprovals";
import { useMissionThreads, useMissionPending } from "../source";
import { findBlocker, useDelegation } from "./AgentGraph";

export function RemainingApprovals({ threadRef }: { readonly threadRef: ScopedThreadRef | null }) {
  const threads = useMissionThreads();
  const key = threadRef ? scopedThreadKey(threadRef) : null;
  const family = useDelegation(key);
  const blocker = family ? findBlocker(family, threads) : undefined;
  const pending = useMissionPending(blocker?.key ?? null, blocker?.state === "permit");
  return (
    <ChildThreadApprovals
      threadRef={threadRef}
      omit={(entry) =>
        pending?.kind === "permit" &&
        pending.responseCapability === "live" &&
        scopedThreadKey(entry.thread) === blocker?.key &&
        String(entry.approval.requestId) === pending.requestId &&
        !pending.nativeOnly
      }
    />
  );
}
