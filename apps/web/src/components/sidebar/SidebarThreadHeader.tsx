/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useGT } from "gt-react";
import {
  ChevronDownIcon,
  LayersIcon,
  NotebookPenIcon,
  PlusIcon,
  SearchIcon,
  SquarePenIcon,
  XIcon,
  ZapIcon,
} from "lucide-react";
import {
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useStore } from "zustand";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { SidebarInput, SidebarMenuButton } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  Menu,
  MenuItem,
  MenuItemDetail,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { textDirection } from "~/textDirection";
import {
  activeSearchResultIndex,
  searchResultElementId,
  type SearchHighlight,
} from "./SidebarSearchResults";

export interface SidebarThreadHeaderProps {
  hasProjects: boolean;
  projectScope: ReactNode;
  onNewThread: (event: ReactMouseEvent) => void;
  onNewScratchThread?: (() => void) | undefined;
  onNewMission?: (() => void) | undefined;
  onRaceModels?: (() => void) | undefined;
  newThreadDisabled: boolean;
  newThreadShortcutLabel: string | null | undefined;
  newThreadInProjectShortcutLabel: string | null | undefined;
  showNewThreadInProjectHint: boolean;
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
  hasProjects,
  projectScope,
  onNewThread,
  onNewScratchThread,
  onNewMission,
  onRaceModels,
  newThreadDisabled,
  newThreadShortcutLabel,
  newThreadInProjectShortcutLabel,
  showNewThreadInProjectHint,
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
  void newThreadInProjectShortcutLabel;
  void showNewThreadInProjectHint;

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
        {hasProjects ? projectScope : null}
        <Menu>
          <MenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                disabled={newThreadDisabled}
                aria-label="New"
                className="h-8 shrink-0 gap-1 rounded-lg border border-border/60 bg-sidebar-accent/45 px-2.5 text-xs font-medium text-sidebar-foreground hover:bg-sidebar-accent/80"
              />
            }
          >
            <PlusIcon className="size-3.5" />
            <span>New</span>
            <ChevronDownIcon className="size-3 opacity-65" />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={(event) => onNewThread(event)}>
              <SquarePenIcon className="size-3.5" />
              <MenuItemLabel>New thread</MenuItemLabel>
              {newThreadShortcutLabel ? (
                <MenuItemDetail>{newThreadShortcutLabel}</MenuItemDetail>
              ) : null}
            </MenuItem>
            {onNewScratchThread ? (
              <MenuItem onClick={onNewScratchThread}>
                <NotebookPenIcon className="size-3.5" />
                <MenuItemLabel>Scratch thread</MenuItemLabel>
              </MenuItem>
            ) : null}
            {onNewMission || onRaceModels ? <MenuSeparator /> : null}
            {onNewMission ? (
              <MenuItem onClick={onNewMission}>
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
          </MenuPopup>
        </Menu>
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
