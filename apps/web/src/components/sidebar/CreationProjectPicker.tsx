import { useGT } from "gt-react";
import { ChevronDownIcon, FolderIcon, MessageSquareDashedIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
} from "../ui/combobox";

export interface CreationProjectOption {
  readonly key: string;
  readonly label: string;
  readonly environmentLabel?: string | undefined;
  readonly isScratch?: boolean | undefined;
}

export function CreationProjectPicker({
  options,
  value,
  onValueChange,
}: {
  readonly options: ReadonlyArray<CreationProjectOption>;
  readonly value: string;
  readonly onValueChange: (key: string) => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const selected = options.find((option) => option.key === value) ?? options[0];
  const normalizedQuery = query.trim().toLowerCase();
  const filteredKeys = (
    normalizedQuery.length === 0
      ? options
      : options.filter(
          (option) =>
            option.label.toLowerCase().includes(normalizedQuery) ||
            (option.environmentLabel?.toLowerCase().includes(normalizedQuery) ?? false),
        )
  ).map((option) => option.key);
  const allKeys = options.map((option) => option.key);
  const optionByKey = new Map(options.map((option) => [option.key, option] as const));

  return (
    <Combobox
      items={allKeys}
      filteredItems={filteredKeys}
      value={selected?.key ?? null}
      onOpenChange={(open) => {
        if (!open) setQuery("");
      }}
      onValueChange={(next) => {
        if (next) onValueChange(next);
      }}
      autoHighlight
    >
      <ComboboxTrigger
        render={<Button type="button" variant="outline" size="sm" />}
        className="w-full justify-between"
        aria-label={gt`Project`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {selected?.isScratch ? (
            <MessageSquareDashedIcon className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate">{selected?.label ?? gt`Project`}</span>
          {selected?.environmentLabel ? (
            <span className="shrink-0 text-2xs text-muted-foreground">
              {selected.environmentLabel}
            </span>
          ) : null}
        </span>
        <ChevronDownIcon className="size-3.5 shrink-0 opacity-60" />
      </ComboboxTrigger>
      <ComboboxPopup
        side="bottom"
        align="start"
        className="w-72 min-w-0 max-w-[calc(100vw-1rem)] overflow-hidden"
      >
        <ComboboxSearchInput
          placeholder={gt`Search projects...`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ComboboxEmpty>{gt`No projects found.`}</ComboboxEmpty>
        <ComboboxList className="min-w-0 overflow-x-hidden" scrollAreaClassName="max-h-60">
          {(key: string) => {
            const option = optionByKey.get(key);
            if (!option) return null;
            return (
              <ComboboxItem key={option.key} value={option.key}>
                <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {option.isScratch ? (
                      <MessageSquareDashedIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">{option.label}</span>
                  </span>
                  {option.environmentLabel ? (
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      {option.environmentLabel}
                    </span>
                  ) : null}
                </span>
              </ComboboxItem>
            );
          }}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
