/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { useState } from "react";

import { appAtomRegistry } from "../../../rpc/atomRegistry";
import { environmentPresentations } from "../../../state/presentation";
import { environmentProjects, projectEnvironment } from "../../../state/projects";
import { DERN_CODE_REPO_KEY, GODS, type GodId } from "../../cabins/cabins";
import { isPreferredHomeServerLabel } from "../../cabins/cabinsHome";
import { useMissionMode } from "../source";
import { MissionMenu, type MissionMenuItem } from "../ui";

type RulesState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "offline"; readonly reason: string }
  | { readonly status: "empty" }
  | { readonly status: "ready"; readonly lines: readonly string[] };

export function parseCabinRuleLines(markdown: string): readonly string[] {
  return markdown
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, "").trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

async function readCabinRules(god: GodId): Promise<RulesState> {
  const presentations = appAtomRegistry.get(environmentPresentations.presentationsAtom);
  const projects = appAtomRegistry.get(environmentProjects.projectsAtom);

  const candidates = [...presentations.entries()].flatMap(([environmentId, environment]) => {
    const project = projects.find(
      (candidate) =>
        candidate.environmentId === environmentId &&
        candidate.repositoryIdentity?.canonicalKey === DERN_CODE_REPO_KEY,
    );
    return project
      ? [{ environmentId, label: environment.entry.target.label, environment, project }]
      : [];
  });

  if (candidates.length === 0) {
    return { status: "offline", reason: "No dern-code project connected." };
  }

  const preferred =
    candidates.find((candidate) => isPreferredHomeServerLabel(candidate.label)) ??
    candidates.find((candidate) => candidate.environment.connection.phase === "connected") ??
    candidates[0]!;

  if (preferred.environment.connection.phase !== "connected") {
    return {
      status: "offline",
      reason: `${preferred.label} is offline.`,
    };
  }

  const result = await executeAtomQuery(
    appAtomRegistry,
    projectEnvironment.readFile({
      environmentId: preferred.environmentId,
      input: {
        cwd: preferred.project.workspaceRoot,
        relativePath: `cabins/${god}.md`,
        allowMissing: true,
      },
    }),
    { label: "Read cabin rules", reportFailure: false, refresh: true },
  );

  if (result._tag === "Failure") {
    return { status: "offline", reason: `Could not reach ${preferred.label}.` };
  }

  if (result.value.exists === false) {
    return { status: "empty" };
  }

  const lines = parseCabinRuleLines(result.value.contents);
  return lines.length === 0 ? { status: "empty" } : { status: "ready", lines };
}

export function CabinRulesButton({
  god,
  onTalk,
}: {
  readonly god: GodId;
  readonly onTalk: () => void;
}) {
  const mode = useMissionMode();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [rulesState, setRulesState] = useState<RulesState>({ status: "idle" });
  const name = GODS[god].name;

  const toggle = (target: HTMLElement) => {
    setAnchor(target);
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (mode === "fixture") {
      setRulesState({ status: "empty" });
      return;
    }
    setRulesState({ status: "loading" });
    void readCabinRules(god).then((next) => {
      setRulesState(next);
    });
  };

  const items: MissionMenuItem[] = [{ key: "head", header: `${name}'s cabin rules` }];
  if (rulesState.status === "loading" || rulesState.status === "idle") {
    items.push({ key: "loading", label: "Loading rules...", disabled: true });
  } else if (rulesState.status === "offline") {
    items.push({ key: "offline", label: rulesState.reason, icon: "wifi-off", disabled: true });
  } else if (rulesState.status === "empty") {
    items.push({ key: "empty", label: "No rules yet", disabled: true });
  } else {
    for (const [index, line] of rulesState.lines.entries()) {
      items.push({
        key: `rule-${index}`,
        label: line,
        icon: "scroll",
        disabled: true,
      });
    }
  }
  items.push(
    { key: "sep", separator: true },
    {
      key: "talk",
      label: `Talk to ${name}`,
      icon: "message-square",
      onSelect: () => {
        setOpen(false);
        onTalk();
      },
    },
  );

  return (
    <>
      <button
        type="button"
        className="mission-cabin-action"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => toggle(event.currentTarget)}
      >
        Rules
      </button>
      <MissionMenu
        open={open}
        anchor={anchor}
        width={400}
        onClose={() => setOpen(false)}
        items={items}
      />
    </>
  );
}
