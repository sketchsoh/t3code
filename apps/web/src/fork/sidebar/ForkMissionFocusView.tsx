/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { formatModelSlugName } from "@t3tools/shared/model";
import { ArrowLeftIcon, CheckIcon, FileTextIcon, FolderIcon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";

import {
  isThreadWorking,
  resolveEnvHue,
  resolveThreadAttention,
  summarizeGroupDiff,
} from "./sidebarFork";
import {
  buildMissionBriefPrompt,
  exitMissionFocus,
  isDefaultGitBranch,
  partitionMissionMembers,
} from "./sidebarMissionState";

interface MissionFocusProps {
  readonly groupName: string;
  readonly members: readonly EnvironmentThreadShell[];
  /** Members in environments the sidebar filter hides. Group actions leave them out. */
  readonly hiddenMembers: number;
  readonly environmentLabels: ReadonlyMap<string, string>;
  readonly selectedThreadKey?: string | null;
  readonly onOpenThread: (member: EnvironmentThreadShell) => void;
  readonly canAddThreads?: boolean;
  readonly onNewThreadInGroup: () => void;
  readonly onBriefGroup: (prompt: string) => void;
  readonly onSettleAll: (members: readonly EnvironmentThreadShell[]) => void;
  readonly onBroadcast: (members: readonly EnvironmentThreadShell[], text: string) => void | false;
}

function memberKey(member: EnvironmentThreadShell) {
  return scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
}

function shortMachineLabel(label: string): string {
  const cleaned = label
    .replace(/^dern['’]s\s+/i, "")
    .replace(/\b(desktop|book\s*pro|macbook\s*pro|macbook)\b/gi, (m) =>
      /mac/i.test(m) ? "Mac" : "",
    )
    .replace(/\bserver\b/gi, "Srv")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || label;
}

const ACTION_BUTTON_CLASS =
  "inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-sidebar-border/70 bg-sidebar-row-hover/60 px-2.5 text-xs font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

export function ForkMissionFocusView({
  groupName,
  members,
  hiddenMembers,
  environmentLabels,
  selectedThreadKey,
  onOpenThread,
  canAddThreads = true,
  onNewThreadInGroup,
  onBriefGroup,
  onSettleAll,
  onBroadcast,
}: MissionFocusProps) {
  const { blocked, running, completed } = partitionMissionMembers(members);
  const activeMembers = [...blocked, ...running];
  const canSettle = members.some((member) => member.settledOverride !== "settled");
  const { prNumber, checksState, additions, deletions } = summarizeGroupDiff(members);
  const machineIds = [...new Set(members.map((member) => member.environmentId))];
  const rowsRef = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState("");
  const [broadcastNotice, setBroadcastNotice] = useState<{
    readonly count: number;
    readonly seq: number;
  } | null>(null);

  const broadcast = () => {
    const text = message.trim();
    if (text.length === 0 || activeMembers.length === 0) return;
    if (onBroadcast(activeMembers, text) === false) return;
    setMessage("");
    setBroadcastNotice((current) => ({
      count: activeMembers.length,
      seq: (current?.seq ?? 0) + 1,
    }));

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
    <section aria-label={groupName} className="flex min-h-0 flex-1 flex-col gap-3">
      <header className="space-y-2.5 border-b border-sidebar-border/50 px-2 pt-1.5 pb-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={exitMissionFocus}
            className="inline-flex h-7 cursor-pointer items-center gap-2.5 rounded-md px-(--sidebar-row-content-inset) text-xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center">
              <ArrowLeftIcon className="size-3.5" />
            </span>
            <span>All threads</span>
          </button>
          <span className="px-(--sidebar-row-content-inset) font-mono text-2xs text-sidebar-muted-foreground tabular-nums">
            {completed.length}/{members.length}
          </span>
        </div>

        <div className="space-y-1.5 px-(--sidebar-row-content-inset)">
          <div className="flex items-center gap-2.5">
            <span className="grid size-5 shrink-0 place-items-center rounded-md bg-sidebar-row-hover text-sidebar-foreground/80">
              <FolderIcon aria-hidden="true" className="size-3.5" />
            </span>
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-sidebar-foreground">
              {groupName}
            </h2>
          </div>

          {(prNumber !== null || additions !== 0 || deletions !== 0 || machineIds.length > 0) && (
            <div className="flex items-center gap-2.5 text-2xs text-sidebar-muted-foreground">
              <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center">
                <span
                  data-env-hue={resolveEnvHue(environmentLabels.get(machineIds[0] ?? "") ?? "")}
                  className="size-1.5 rounded-full data-[env-hue=desktop]:bg-muted-foreground data-[env-hue=mac]:bg-guest data-[env-hue=remote]:bg-info"
                />
              </span>
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                {machineIds.map((id, index) => {
                  const rawLabel = environmentLabels.get(id) ?? id;
                  return (
                    <span key={id} className="inline-flex min-w-0 items-center gap-1">
                      {index > 0 ? (
                        <span
                          aria-hidden="true"
                          data-env-hue={resolveEnvHue(rawLabel)}
                          className="size-1.5 shrink-0 rounded-full data-[env-hue=desktop]:bg-muted-foreground data-[env-hue=mac]:bg-guest data-[env-hue=remote]:bg-info"
                        />
                      ) : null}
                      <span className="truncate">{shortMachineLabel(rawLabel)}</span>
                    </span>
                  );
                })}
                {prNumber !== null && (
                  <span className="inline-flex items-center gap-0.5 font-mono text-success-foreground tabular-nums">
                    #{prNumber}
                    {checksState === "passing" && (
                      <CheckIcon
                        role="img"
                        aria-label="Checks passing"
                        className="size-3 text-success-foreground"
                      />
                    )}
                  </span>
                )}
                {(additions !== 0 || deletions !== 0) && (
                  <span className="inline-flex gap-1 font-mono tabular-nums">
                    <span className="text-success-foreground">+{additions}</span>
                    <span className="text-destructive">-{deletions}</span>
                  </span>
                )}
              </div>
            </div>
          )}

          {hiddenMembers > 0 && (
            <p className="text-2xs text-sidebar-muted-foreground">
              {hiddenMembers === 1
                ? "1 thread is hidden by your environment filter and gets no group actions."
                : `${hiddenMembers} threads are hidden by your environment filter and get no group actions.`}
            </p>
          )}

          {members.length > 1 && (
            <div className="flex gap-1 pt-0.5" aria-hidden="true">
              {members.slice(0, 12).map((member) => {
                const isBlocked = resolveThreadAttention(member) !== null;
                const isRunning = !isBlocked && isThreadWorking(member);
                return (
                  <span
                    key={memberKey(member)}
                    className={cn(
                      "h-1 flex-1 rounded-full",
                      isBlocked ? "bg-warning/80" : isRunning ? "bg-info" : "bg-success/75",
                    )}
                  />
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 pt-0.5">
          {canAddThreads && (
            <>
              <button type="button" onClick={onNewThreadInGroup} className={ACTION_BUTTON_CLASS}>
                <PlusIcon aria-hidden="true" className="size-3.5 shrink-0" />
                <span>Thread</span>
              </button>
              <button
                type="button"
                onClick={() => onBriefGroup(buildMissionBriefPrompt(groupName, members))}
                className={ACTION_BUTTON_CLASS}
              >
                <FileTextIcon aria-hidden="true" className="size-3.5 shrink-0" />
                <span>Brief me</span>
              </button>
            </>
          )}
          {canSettle && (
            <button
              type="button"
              onClick={() => onSettleAll(members)}
              className={ACTION_BUTTON_CLASS}
            >
              <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span>Settle all</span>
            </button>
          )}
        </div>
      </header>

      <div ref={rowsRef} className="flex flex-1 flex-col gap-3 overflow-y-auto px-2 pb-2">
        {(
          [
            ["Blocked", blocked, "blocked"],
            ["Running", running, "running"],
            ["Completed", completed, "completed"],
          ] as const
        ).map(
          ([label, threads, state]) =>
            threads.length > 0 && (
              <section key={label} className="space-y-1">
                <div className="flex items-center gap-1.5 px-(--sidebar-row-content-inset)">
                  <h3 className="text-3xs font-semibold tracking-wider text-sidebar-muted-foreground/80 uppercase">
                    {label}
                  </h3>
                  <span
                    aria-hidden="true"
                    className="font-mono text-3xs text-sidebar-muted-foreground/65 tabular-nums"
                  >
                    {threads.length}
                  </span>
                </div>
                <ul className="space-y-0.5">
                  {threads.map((member) => {
                    const key = memberKey(member);
                    const modelName = formatModelSlugName(member.modelSelection.model);
                    const branch = isDefaultGitBranch(member.branch) ? null : member.branch;
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          aria-current={selectedThreadKey === key ? "page" : undefined}
                          onClick={() => onOpenThread(member)}
                          className="relative flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-(--sidebar-row-content-inset) py-1.5 text-left outline-none transition-colors hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:bg-sidebar-row-hover"
                        >
                          <span
                            aria-hidden="true"
                            className="grid size-5 shrink-0 place-items-center"
                          >
                            {state === "completed" ? (
                              <CheckIcon className="size-3.5 text-success-foreground" />
                            ) : state === "running" ? (
                              <span className="grid size-2.5 place-items-center rounded-full border border-info/50">
                                <span className="size-1 rounded-full bg-info" />
                              </span>
                            ) : (
                              <span className="size-2 rounded-full bg-warning" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium text-sidebar-foreground">
                              {member.title}
                            </span>
                            <span className="mt-0.5 flex items-center gap-1.5 truncate text-2xs text-sidebar-muted-foreground">
                              <span className="truncate">{modelName}</span>
                              {branch ? (
                                <>
                                  <span aria-hidden="true" className="opacity-40">
                                    ·
                                  </span>
                                  <span className="truncate">{branch}</span>
                                </>
                              ) : null}
                            </span>
                          </span>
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
        {broadcastNotice !== null &&
          `Broadcast submitted to ${broadcastNotice.count} ${broadcastNotice.count === 1 ? "thread" : "threads"}.${broadcastNotice.seq % 2 === 1 ? "\u200B" : ""}`}
      </span>
      {activeMembers.length > 0 && (
        <form
          aria-label="Broadcast"
          className="sticky bottom-0 flex items-center gap-2 border-t border-sidebar-border/60 bg-sidebar/90 px-2 py-2 backdrop-blur-sm"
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
