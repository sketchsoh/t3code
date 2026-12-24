import { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { ArrowRightIcon, FolderIcon, LayersIcon } from "lucide-react";
import { useId, useRef, useState, type RefObject } from "react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Popover, PopoverClose, PopoverPopup } from "../ui/popover";
import { CreationProjectPicker, type CreationProjectOption } from "./CreationProjectPicker";

const isMissionName = Schema.is(ThreadGroup.fields.name);

export function MissionNamePopover({
  anchor,
  projectName,
  projectOptions,
  defaultProjectKey,
  onCancel,
  onContinue,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  projectName: string | undefined;
  projectOptions?: ReadonlyArray<CreationProjectOption> | undefined;
  defaultProjectKey?: string | undefined;
  onCancel: () => void;
  onContinue: (name: string, projectKey?: string) => void;
}) {
  const gt = useGT();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [value, setValue] = useState("");
  const [selectedProjectKey, setSelectedProjectKey] = useState<string | undefined>(
    () => defaultProjectKey ?? projectOptions?.[0]?.key,
  );
  const resolvedProjectKey =
    projectOptions && projectOptions.length > 0
      ? (projectOptions.find((option) => option.key === selectedProjectKey)?.key ??
        projectOptions[0]?.key)
      : undefined;
  const name = value.trim();
  const valid = isMissionName(name);
  return (
    <Popover
      modal
      defaultOpen
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <PopoverPopup
        anchor={anchor}
        align="end"
        width="sm"
        padding="compact"
        initialFocus={input}
        finalFocus={anchor}
        aria-label={gt`Mission name`}
      >
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) onContinue(name, resolvedProjectKey);
          }}
        >
          {projectOptions && projectOptions.length > 1 && resolvedProjectKey ? (
            <CreationProjectPicker
              options={projectOptions}
              value={resolvedProjectKey}
              onValueChange={setSelectedProjectKey}
            />
          ) : projectName ? (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <FolderIcon className="size-3.5 shrink-0" />
              <span className="truncate">{projectName}</span>
            </div>
          ) : null}
          <label htmlFor={id} className="flex items-center gap-1.5 text-sm font-medium">
            <LayersIcon className="size-3.5" />
            <T>Mission name</T>
          </label>
          <Input
            ref={input}
            id={id}
            size="sm"
            placeholder={gt`e.g. Release prep`}
            value={value}
            maxLength={80}
            onChange={(event) => setValue(event.target.value)}
          />
          <div className="flex justify-end gap-1.5">
            <PopoverClose render={<Button type="button" variant="ghost" size="sm" />}>
              <T>Cancel</T>
            </PopoverClose>
            <Button type="submit" size="sm" disabled={!valid}>
              <T>Continue</T>
              <ArrowRightIcon aria-hidden />
            </Button>
          </div>
        </form>
      </PopoverPopup>
    </Popover>
  );
}
