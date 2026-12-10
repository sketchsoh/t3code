/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import { useGT } from "gt-react";
import {
  ChevronDownIcon,
  HistoryIcon,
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
import { useSearchQueryHistoryStore } from "../../searchQueryHistoryStore";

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
  onSearchKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  isSearching: boolean;
  searchResultCount: number;
  activeSearchResultIndex: number;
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
  onSearchKeyDown,
  isSearching,
  searchResultCount,
  activeSearchResultIndex,
  onClearSearch,
}: SidebarThreadHeaderProps) {
  const gt = useGT();
  const history = useSearchQueryHistoryStore();
  const resultsVisible = isSearching && searchResultCount > 0;
  // Shrinking results can remove the active option; never leave aria-activedescendant pointing at it.
  const activeResultExists = resultsVisible && activeSearchResultIndex < searchResultCount;
  void newThreadInProjectShortcutLabel;
  void showNewThreadInProjectHint;

  return (
    <div className="isolate flex items-center gap-1">
      <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-within:bg-sidebar-row-hover focus-within:text-sidebar-foreground focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70">
        <SearchIcon className="size-4 shrink-0 text-(--sidebar-icon-color)" />
        <SidebarInput
          ref={searchInputRef}
          nativeInput
          type="search"
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.currentTarget.value)}
          onKeyDown={onSearchKeyDown}
          placeholder={gt({ context: "search field placeholder" })`Search`}
          aria-label={gt`Search threads`}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={resultsVisible}
          aria-controls={resultsVisible ? "sidebar-thread-search-results" : undefined}
          aria-activedescendant={
            activeResultExists
              ? `sidebar-thread-search-result-${activeSearchResultIndex}`
              : undefined
          }
          className="min-w-0 flex-1"
        />
        {history.queries.length > 0 ? (
          <Menu>
            <MenuTrigger
              render={
                <Button size="icon-micro" variant="ghost-muted" aria-label={gt`Recent searches`} />
              }
            >
              <HistoryIcon className="size-3" />
            </MenuTrigger>
            <MenuPopup align="end" finalFocus={searchInputRef}>
              {history.queries.map((query) => (
                <MenuItem key={query} onClick={() => onSearchQueryChange(query)}>
                  <MenuItemLabel>{query}</MenuItemLabel>
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem
                onClick={() => {
                  onSearchQueryChange("");
                  history.clear();
                }}
              >
                <MenuItemLabel>{gt`Clear search history`}</MenuItemLabel>
              </MenuItem>
            </MenuPopup>
          </Menu>
        ) : null}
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
