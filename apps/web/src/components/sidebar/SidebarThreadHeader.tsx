/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useGT } from "gt-react";
import {
  LayersIcon,
  NotebookPenIcon,
  PlusIcon,
  SearchIcon,
  SquarePenIcon,
  XIcon,
  ZapIcon,
} from "lucide-react";
import {
  useRef,
  useState,
  type ReactElement,
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useStore } from "zustand";

import { cn } from "~/lib/utils";
import type { CreationProjectOption } from "./CreationProjectPicker";
import { MissionNamePopover } from "./MissionNamePopover";
import { Button } from "../ui/button";
import { SidebarInput, SidebarMenuButton } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { textDirection } from "~/textDirection";
import {
  activeSearchResultIndex,
  searchResultElementId,
  type SearchHighlight,
} from "./SidebarSearchResults";

export interface SidebarThreadHeaderProps {
  onNewThread: (event: ReactMouseEvent) => void;
  projectName?: string | undefined;
  missionProjectOptions?: ReadonlyArray<CreationProjectOption> | undefined;
  defaultMissionProjectKey?: string | undefined;
  onNewScratchThread?: (() => void) | undefined;
  onNewMission?: ((name: string, projectKey?: string) => void) | undefined;
  onRaceModels?: (() => void) | undefined;
  newThreadDisabled: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onSearchClick: () => void;
  onSearchKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  searchResultKeys: ReadonlyArray<string>;
  searchHighlight: SearchHighlight;
  onClearSearch: () => void;
}

export function SidebarThreadHeader({
  projectName,
  missionProjectOptions,
  defaultMissionProjectKey,
  onNewThread,
  onNewScratchThread,
  onNewMission,
  onRaceModels,
  newThreadDisabled,
  searchInputRef,
  searchQuery,
  onSearchQueryChange,
  onSearchClick,
  onSearchKeyDown,
  isSearching,
  searchResultKeys,
  searchHighlight,
  onClearSearch,
}: SidebarThreadHeaderProps) {
  const gt = useGT();

  return (
    <div className="isolate flex items-center gap-1">
      <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-within:bg-sidebar-row-hover focus-within:text-sidebar-foreground focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70">
        <SearchIcon className="size-4 shrink-0 text-(--sidebar-icon-color)" />
        <SidebarSearchInput
          inputRef={searchInputRef}
          query={searchQuery}
          onQueryChange={onSearchQueryChange}
          onClick={onSearchClick}
          onKeyDown={onSearchKeyDown}
          isSearching={isSearching}
          resultKeys={searchResultKeys}
          highlight={searchHighlight}
        />
        {isSearching ? (
          <Button
            type="button"
            size="icon-micro"
            variant="ghost-muted"
            className="shrink-0"
            aria-label={gt`Clear thread search`}
            onClick={() => {
              onClearSearch();
              searchInputRef.current?.focus();
            }}
          >
            <XIcon className="size-3" />
          </Button>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <CreationMenu
          projectName={projectName}
          missionProjectOptions={missionProjectOptions}
          defaultMissionProjectKey={defaultMissionProjectKey}
          onNewThread={onNewThread}
          onNewScratchThread={onNewScratchThread}
          onNewMission={onNewMission}
          onRaceModels={onRaceModels}
          trigger={
            <Button
              type="button"
              variant="outline"
              disabled={newThreadDisabled}
              aria-label="New"
              size="sm"
            >
              <PlusIcon className="size-3.5" />
              <span>New</span>
            </Button>
          }
        />
      </div>
    </div>
  );
}

/** The part of the header that follows the highlighted result. */
function SidebarSearchInput({
  inputRef,
  ...props
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  onQueryChange: (value: string) => void;
  onClick: () => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  resultKeys: ReadonlyArray<string>;
  highlight: SearchHighlight;
}) {
  const gt = useGT();
  const activeIndex = useStore(props.highlight, ({ key }) =>
    activeSearchResultIndex(props.resultKeys, key, !props.isSearching),
  );
  const resultsVisible = props.resultKeys.length > 0;
  return (
    // Native search inputs clear on Escape even during IME composition.
    <SidebarInput
      ref={inputRef}
      nativeInput
      type="text"
      enterKeyHint="search"
      dir={textDirection(props.query) ?? "auto"}
      value={props.query}
      onChange={(event) => props.onQueryChange(event.currentTarget.value)}
      onClick={props.onClick}
      onKeyDown={props.onKeyDown}
      placeholder={gt({ context: "search field placeholder" })`Search`}
      aria-label={gt`Search threads`}
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={resultsVisible}
      aria-controls={resultsVisible ? "sidebar-thread-search-results" : undefined}
      aria-activedescendant={
        resultsVisible && activeIndex >= 0 ? searchResultElementId(activeIndex) : undefined
      }
      className="min-w-0 flex-1"
    />
  );
}

export function SidebarHeaderIconButton({
  label,
  tooltip = label,
  className,
  children,
  ...rest
}: {
  label: string;
  tooltip?: ReactNode;
  className?: string | undefined;
  children?: ReactNode;
} & Omit<
  ComponentProps<typeof SidebarMenuButton>,
  "children" | "className" | "tooltip" | "isActive" | "aria-label"
>) {
  return (
    <SharedTooltipTrigger
      render={
        <SidebarMenuButton
          size="icon"
          type="button"
          aria-label={label}
          {...rest}
          className={cn("relative size-7 shrink-0 not-pointer-fine:overflow-visible", className)}
        />
      }
      label={tooltip}
    >
      {children}
      <span
        aria-hidden
        className="absolute left-1/2 top-1/2 -z-10 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
      />
    </SharedTooltipTrigger>
  );
}

export function CreationMenu({
  trigger,
  projectName,
  missionProjectOptions,
  defaultMissionProjectKey,
  onNewThread,
  onNewScratchThread,
  onNewMission,
  onRaceModels,
}: Pick<
  SidebarThreadHeaderProps,
  | "projectName"
  | "missionProjectOptions"
  | "defaultMissionProjectKey"
  | "onNewThread"
  | "onNewScratchThread"
  | "onNewMission"
  | "onRaceModels"
> & { trigger: ReactElement }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [naming, setNaming] = useState(false);
  return (
    <>
      <Menu>
        <MenuTrigger ref={anchor} render={trigger} />
        <MenuPopup align="end" finalFocus={naming ? false : undefined}>
          {projectName && (
            <div className="max-w-52 truncate px-2 py-1.5 text-xs text-muted-foreground">
              {projectName}
            </div>
          )}
          <MenuItem onClick={(event) => onNewThread(event)}>
            <SquarePenIcon className="size-3.5" />
            <MenuItemLabel>New thread</MenuItemLabel>
          </MenuItem>
          {onNewMission ? (
            <MenuItem onClick={() => setNaming(true)}>
              <LayersIcon className="size-3.5" />
              <MenuItemLabel>New mission</MenuItemLabel>
            </MenuItem>
          ) : null}
          {onRaceModels ? (
            <MenuItem onClick={onRaceModels}>
              <ZapIcon className="size-3.5" />
              <MenuItemLabel>Race models</MenuItemLabel>
            </MenuItem>
          ) : null}
          {onNewScratchThread ? (
            <>
              <MenuSeparator />
              <MenuItem onClick={onNewScratchThread}>
                <NotebookPenIcon className="size-3.5" />
                <MenuItemLabel>Scratch thread</MenuItemLabel>
              </MenuItem>
            </>
          ) : null}
        </MenuPopup>
      </Menu>
      {naming && onNewMission && (
        <MissionNamePopover
          anchor={anchor}
          projectName={projectName}
          projectOptions={missionProjectOptions}
          defaultProjectKey={defaultMissionProjectKey}
          onCancel={() => setNaming(false)}
          onContinue={(name, projectKey) => {
            setNaming(false);
            onNewMission(name, projectKey);
          }}
        />
      )}
    </>
  );
}
