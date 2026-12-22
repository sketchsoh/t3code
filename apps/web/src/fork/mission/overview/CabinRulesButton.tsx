/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { executeAtomQuery } from "@t3tools/client-runtime/state/runtime";
import { useState, type ComponentProps } from "react";

import { Button } from "../../../components/ui/button";
import { appAtomRegistry } from "../../../rpc/atomRegistry";
import { environmentProjects, projectEnvironment } from "../../../state/projects";
import { GODS, type GodId } from "../../cabins/cabins";
import { readHomeTarget } from "../../cabins/navigation";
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
  const home = readHomeTarget();
  const project = appAtomRegistry
    .get(environmentProjects.projectsAtom)
    .find(
      (candidate) =>
        candidate.id === home?.projectId && candidate.environmentId === home.environmentId,
    );
  if (!project) {
    return { status: "offline", reason: "Your server is offline, or it has no dern-code project." };
  }

  const result = await executeAtomQuery(
    appAtomRegistry,
    projectEnvironment.readFile({
      environmentId: project.environmentId,
      input: {
        cwd: project.workspaceRoot,
        relativePath: `cabins/${god}.md`,
        allowMissing: true,
      },
    }),
    { label: "Read cabin rules", reportFailure: false, refresh: true },
  );

  if (result._tag === "Failure") {
    return { status: "offline", reason: "Your server did not answer. Try again." };
  }

  if (result.value.exists === false) {
    return { status: "empty" };
  }

  const lines = parseCabinRuleLines(result.value.contents);
  return lines.length === 0 ? { status: "empty" } : { status: "ready", lines };
}

function RulesTrigger({
  inHeader,
  ...props
}: ComponentProps<"button"> & { readonly inHeader: boolean }) {
  return inHeader ? (
    <Button type="button" variant="ghost" size="sm" {...props} />
  ) : (
    <button type="button" className="mission-cabin-action" {...props} />
  );
}

export function CabinRulesButton({
  god,
  onTalk,
}: {
  readonly god: GodId;
  /** Leave out on the god's own page, where the popup needs no way there. */
  readonly onTalk?: (() => void) | undefined;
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
  if (onTalk !== undefined) {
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
  }

  return (
    <>
      <RulesTrigger
        inHeader={onTalk === undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => toggle(event.currentTarget)}
      >
        Rules
      </RulesTrigger>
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
