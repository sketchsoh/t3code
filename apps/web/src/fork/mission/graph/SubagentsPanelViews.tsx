/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { sideThreadOpenIntentOf } from "@t3tools/client-runtime/side-thread";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useState, type MouseEvent, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { forkChildThreadRefsAtom } from "~/fork/sidebar/forkChildThreads";
import { openSideThread } from "~/lib/sideChatPane";
import { isMacPlatform } from "~/lib/utils";
import { buildThreadRouteParams } from "~/threadRoutes";

import type { MissionThread } from "../model";
import { useMissionMode } from "../source";
import { AgentGraph, useDelegation } from "./AgentGraph";

type PanelView = "graph" | "list";
let lastView: PanelView = "graph";

function GraphPanelView({
  threadKey,
  total,
  openAgent,
  toggle,
  onShowList,
}: {
  readonly threadKey: string;
  readonly total: number;
  readonly openAgent: (thread: MissionThread, event: MouseEvent) => void;
  readonly toggle: ReactNode;
  readonly onShowList: () => void;
}) {
  const family = useDelegation(threadKey);
  const onlyInList = family ? total - (family.members.length - 1) : 0;
  return (
    <div key="graph" className="mission-agents-view flex min-h-0 flex-1 flex-col">
      <ScrollArea scrollFade className="min-h-0 flex-1">
        <div className="p-3">
          <AgentGraph threadKey={threadKey} onOpenAgent={openAgent} trailing={toggle} />
        </div>
      </ScrollArea>
      {onlyInList > 0 ? (
        <footer className="border-t border-border/60 px-2 py-1">
          <Button size="xs" variant="ghost" onClick={onShowList}>
            {onlyInList} more in the list
          </Button>
        </footer>
      ) : null}
    </div>
  );
}

/**
 * The Subagents panel opens on the graph of delegated agents. The stock list stays one click away
 * because only it shows a provider's own subagents, nested agents and the stop buttons.
 */
export function SubagentsPanelViews({
  threadRef,
  total,
  focusAgent,
  children,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly total: number;
  readonly focusAgent: (panelRef: ScopedThreadRef, threadId: ThreadId) => void;
  readonly children: ReactNode;
}) {
  const navigate = useNavigate();
  const mode = useMissionMode();
  const threadKey = scopedThreadKey(threadRef);
  const childRefs = useAtomValue(forkChildThreadRefsAtom(threadKey));
  const [view, setView] = useState<PanelView>(lastView);
  if (mode !== "fixture" && childRefs.length === 0) return children;

  const show = (next: PanelView) => {
    lastView = next;
    setView(next);
  };
  const openAgent = (thread: MissionThread, event: MouseEvent) => {
    const agentRef = scopeThreadRef(
      EnvironmentId.make(thread.environmentId),
      ThreadId.make(thread.threadId),
    );
    const target = openSideThread({
      threadRef: agentRef,
      panelRef: threadRef,
      intent: sideThreadOpenIntentOf(event, isMacPlatform(navigator.platform)),
      navigate: (ref) =>
        void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) }),
    });
    if (target === "panel") focusAgent(threadRef, agentRef.threadId);
  };
  const toggle = (
    <ToggleGroup
      aria-label="Subagents view"
      value={[view]}
      onValueChange={(next) => {
        const picked = next[0];
        if (picked === "graph" || picked === "list") show(picked);
      }}
    >
      <ToggleGroupItem value="graph">Graph</ToggleGroupItem>
      <ToggleGroupItem value="list">List</ToggleGroupItem>
    </ToggleGroup>
  );

  if (view === "list") {
    return (
      <div key="list" className="mission-agents-view flex min-h-0 flex-1 flex-col">
        <div className="flex h-[57px] shrink-0 items-center justify-end px-3 pt-3">{toggle}</div>
        {children}
      </div>
    );
  }
  return (
    <GraphPanelView
      threadKey={threadKey}
      total={total}
      openAgent={openAgent}
      toggle={toggle}
      onShowList={() => show("list")}
    />
  );
}
