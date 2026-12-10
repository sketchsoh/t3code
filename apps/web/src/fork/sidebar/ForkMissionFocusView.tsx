/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { ArrowLeftIcon, CheckIcon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

import { resolveEnvHue, summarizeGroupDiff } from "./sidebarFork";
import {
  buildMissionBriefPrompt,
  exitMissionFocus,
  partitionMissionMembers,
} from "./sidebarMissionState";

interface MissionFocusProps {
  readonly groupName: string;
  readonly members: readonly EnvironmentThreadShell[];
  readonly environmentLabels: ReadonlyMap<string, string>;
  readonly selectedThreadKey?: string | null;
  readonly onOpenThread: (member: EnvironmentThreadShell) => void;
  readonly onNewThreadInGroup: () => void;
  readonly onBriefGroup: (prompt: string) => void;
  readonly onSettleAll: (members: readonly EnvironmentThreadShell[]) => void;
  readonly onBroadcast: (members: readonly EnvironmentThreadShell[], text: string) => void | false;
}

function memberKey(member: EnvironmentThreadShell) {
  return scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
}

export function ForkMissionFocusView({
  groupName,
  members,
  environmentLabels,
  selectedThreadKey,
  onOpenThread,
  onNewThreadInGroup,
  onBriefGroup,
  onSettleAll,
  onBroadcast,
}: MissionFocusProps) {
  const { blocked, running, completed } = partitionMissionMembers(members);
  const activeMembers = [...blocked, ...running];
  const canSettle = members.some((member) => member.settledOverride !== "settled");
  const { prNumber, checksState, additions, deletions } = summarizeGroupDiff(members);
  const machineIds = new Set(members.map((member) => member.environmentId));
  const rowsRef = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState("");
  const [broadcastCount, setBroadcastCount] = useState(0);

  const broadcast = () => {
    const text = message.trim();
    if (text.length === 0 || activeMembers.length === 0) return;
    if (onBroadcast(activeMembers, text) === false) return;
    setMessage("");
    setBroadcastCount(activeMembers.length);

    const rows = rowsRef.current;
    if (
      !rows ||
      rows.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const targets = new Set(activeMembers.map(memberKey));
    for (const highlight of rows.querySelectorAll<HTMLElement>("[data-broadcast-target]")) {
      const key = highlight.dataset.broadcastTarget;
      if (key === undefined || !targets.has(key)) continue;
      for (const animation of highlight.getAnimations()) animation.cancel();
      highlight.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, easing: "ease-out" });
    }
  };

  return (
    <section aria-label={groupName} className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="space-y-2 px-2 pt-2">
        <Button variant="ghost" size="compact" onClick={exitMissionFocus}>
          <ArrowLeftIcon aria-hidden="true" />
          All threads
        </Button>
        <h2 className="wrap-anywhere px-(--sidebar-row-content-inset) text-sm font-semibold">{groupName}</h2>
        {(prNumber !== null || additions !== 0 || deletions !== 0 || machineIds.size > 0) && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-(--sidebar-row-content-inset) text-xs text-sidebar-muted-foreground">
            {prNumber !== null && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                #{prNumber}
                {checksState === "passing" && (
                  <CheckIcon
                    role="img"
                    aria-label="Checks passing"
                    className="size-3 text-success"
                  />
                )}
              </span>
            )}
            {(additions !== 0 || deletions !== 0) && (
              <span className="inline-flex gap-1 tabular-nums">
                <span className="text-success">+{additions}</span>
                <span className="text-destructive">−{deletions}</span>
              </span>
            )}
            {[...machineIds].map((id) => {
              const label = environmentLabels.get(id) ?? id;
              return (
                <span key={id} className="inline-flex min-w-0 items-center gap-1">
                  <span
                    aria-hidden="true"
                    data-env-hue={resolveEnvHue(label)}
                    className="size-1.5 shrink-0 rounded-full data-[env-hue=desktop]:bg-muted-foreground data-[env-hue=mac]:bg-guest data-[env-hue=remote]:bg-info"
                  />
                  <span className="wrap-anywhere">{label}</span>
                </span>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center">
          <Button variant="ghost" size="micro" onClick={onNewThreadInGroup}>
            <PlusIcon aria-hidden="true" />
            Thread
          </Button>
          <Button
            variant="ghost"
            size="micro"
            onClick={() => onBriefGroup(buildMissionBriefPrompt(groupName, members))}
          >
            Brief me
          </Button>
          {canSettle && (
            <Button variant="ghost" size="micro" onClick={() => onSettleAll(members)}>
              Settle all
            </Button>
          )}
        </div>
      </header>

      <div ref={rowsRef} className="flex flex-1 flex-col gap-3 px-2">
        {(
          [
            ["Blocked", blocked],
            ["Running", running],
            ["Completed", completed],
          ] as const
        ).map(
          ([label, threads]) =>
            threads.length > 0 && (
              <section key={label}>
                <h3 className="px-(--sidebar-row-content-inset) pb-1 text-xs font-medium text-sidebar-muted-foreground">
                  {label}
                </h3>
                <ul>
                  {threads.map((member) => {
                    const key = memberKey(member);
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          aria-current={selectedThreadKey === key ? "page" : undefined}
                          onClick={() => onOpenThread(member)}
                          className="relative flex min-h-8 w-full min-w-0 cursor-pointer items-center rounded-md px-(--sidebar-row-content-inset) text-left text-sm outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:bg-sidebar-row-hover"
                        >
                          <span className="truncate">{member.title}</span>
                          <span
                            aria-hidden="true"
                            data-broadcast-target={key}
                            className="pointer-events-none absolute inset-0 rounded-[inherit] bg-info/20 opacity-0"
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ),
        )}
      </div>

      <span role="status" className="sr-only">
        {broadcastCount > 0 &&
          `Broadcast submitted to ${broadcastCount} ${broadcastCount === 1 ? "thread" : "threads"}.`}
      </span>
      {activeMembers.length > 0 && (
        <form
          aria-label="Broadcast"
          className="sticky bottom-0 flex items-center gap-2 border-t border-sidebar-border bg-sidebar px-2 py-2"
          onSubmit={(event) => {
            event.preventDefault();
            broadcast();
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              size="compact"
              aria-label="Broadcast message"
              placeholder={`Steer ${activeMembers.length} active ${activeMembers.length === 1 ? "thread" : "threads"}...`}
              value={message}
              onChange={(event) => setMessage(event.currentTarget.value)}
            />
          </div>
          <Button type="submit" size="compact" disabled={message.trim().length === 0}>
            Send
          </Button>
        </form>
      )}
    </section>
  );
}
