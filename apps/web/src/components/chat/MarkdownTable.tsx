import type { Element as HastElement } from "hast";
import { T, useGT } from "gt-react";
import { CheckIcon, CopyIcon, SearchIcon } from "lucide-react";
import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  type SetStateAction,
} from "react";

import { useRichTablesEnabled } from "../../fork/forkSettings";
import "../../fork/markdownTable.css";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import {
  serializeTableElementForChat,
  serializeTableElementToCsv,
  serializeTableElementToHtml,
  serializeTableElementToJson,
  serializeTableElementToMarkdown,
} from "@t3tools/shared/markdownClipboard";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { MarkdownDiffTable } from "./MarkdownDiffTable";
import { MarkdownHeatTable } from "./MarkdownHeatTable";
import { reportMarkdownActionFailure, type TableCopyFormat } from "./markdownActionFailure";
import { createTableColumnContextValue, TableColumnContext } from "./tableColumnContext";
import { splitTableSections, type TableElement } from "./tableModeView";
import { analyzeTable, type TableModel, type TableViewProps } from "./tableModel";
import {
  nextTableSort,
  orderedTableRows,
  TABLE_FILTER_ROW_THRESHOLD,
  TABLE_FOLD_ROW_LIMIT,
  type TableSortState,
} from "./tableSort";

type TableTextFormat = Exclude<TableCopyFormat, "png" | "chat">;
/** Formats the bar can show in place of the table. */
type TableSourceTab = Exclude<TableTextFormat, "html">;
type TableTab = TableSourceTab | "table";

const TABLE_COPY_SERIALIZERS: Record<TableTextFormat, (table: Element) => string> = {
  markdown: serializeTableElementToMarkdown,
  csv: serializeTableElementToCsv,
  html: serializeTableElementToHtml,
  json: serializeTableElementToJson,
};

const TABLE_SOURCE_TABS = [
  "markdown",
  "csv",
  "json",
] as const satisfies ReadonlyArray<TableSourceTab>;

const TABLE_TABS = ["table", ...TABLE_SOURCE_TABS] as const satisfies ReadonlyArray<TableTab>;

// A header's own controls keep their clicks; the cell only sorts on plain clicks.
const HEADER_CONTROL_SELECTOR = "button, a, input, select, textarea, [role='button']";

function nextTabStop(key: string, index: number, count: number): number | null {
  if (key === "ArrowRight") return (index + 1) % count;
  if (key === "ArrowLeft") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

// Loaded on first use; the clipboard write still starts inside the click.
const renderTablePng = (table: HTMLTableElement) =>
  import("./tablePng").then((module) => module.renderTablePng(table));

interface SortableHeaderCellProps {
  readonly "aria-sort": "ascending" | "descending" | "none";
  readonly onClick: (event: ReactMouseEvent<HTMLTableCellElement>) => void;
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLTableCellElement>) => void;
  readonly tabIndex: 0;
}

function TableTabLabel({ tab }: { readonly tab: TableTab }) {
  if (tab === "markdown") return <T>Markdown</T>;
  if (tab === "csv") return <T>CSV</T>;
  if (tab === "json") return <T>JSON</T>;
  return <T>Table</T>;
}

/** Every element in a header row is a header cell, host `th` or the renderer's component. */
function sortableHeaderRow(
  row: TableElement,
  sort: TableSortState | null,
  setSort: Dispatch<SetStateAction<TableSortState | null>>,
): ReactElement {
  const cells = Children.toArray(row.props.children)
    .filter((child): child is ReactElement => isValidElement(child))
    .map((cell, column) => {
      const toggle = () => setSort((current) => nextTableSort(current, column));
      const direction = sort?.column === column ? sort.direction : null;
      const overControl = (target: EventTarget | null) =>
        target instanceof Element && target.closest(HEADER_CONTROL_SELECTOR) !== null;
      return cloneElement(cell as ReactElement<SortableHeaderCellProps>, {
        "aria-sort":
          direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none",
        onClick: (event) => {
          if (overControl(event.target)) return;
          toggle();
        },
        onKeyDown: (event) => {
          if (overControl(event.target)) return;
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          toggle();
        },
        tabIndex: 0,
      });
    });
  return cloneElement(row, undefined, ...cells);
}

interface GridTableParts {
  readonly content: ReadonlyArray<ReactNode>;
  readonly visibleRowCount: number;
  readonly hiddenRowCount: number;
  readonly folded: boolean;
}

/** The header and body elements rebuilt in display order, with sort and filter applied. */
function buildGridTableParts(options: {
  readonly children: ReactNode;
  readonly model: TableModel;
  readonly sort: TableSortState | null;
  readonly query: string;
  readonly expanded: boolean;
  readonly setSort: Dispatch<SetStateAction<TableSortState | null>>;
}): GridTableParts | null {
  const { headerRow, bodyRows } = splitTableSections(options.children);
  // Rectangular tables hold one body row per model row, in order.
  if (!headerRow || bodyRows.length !== options.model.rowCount) return null;
  const order = orderedTableRows(options.model, options.sort, options.query);
  const matchedSet = new Set(order);
  const overLimit = order.length > TABLE_FOLD_ROW_LIMIT;
  const folded = overLimit && !options.expanded;
  const visibleRows = order.flatMap((rowIndex, position) => {
    const row = bodyRows[rowIndex];
    if (!row) return [];
    return folded && position >= TABLE_FOLD_ROW_LIMIT
      ? [cloneElement(row, { "data-folded-row": "" })]
      : [row];
  });
  const filteredOutRows = bodyRows.flatMap((row, rowIndex) =>
    matchedSet.has(rowIndex) ? [] : [cloneElement(row, { "data-filtered-out": "" })],
  );
  return {
    content: [
      <thead key="thead">{sortableHeaderRow(headerRow, options.sort, options.setSort)}</thead>,
      <tbody key="tbody">{[...visibleRows, ...filteredOutRows]}</tbody>,
    ],
    visibleRowCount: visibleRows.length,
    hiddenRowCount: overLimit ? visibleRows.length - TABLE_FOLD_ROW_LIMIT : 0,
    folded,
  };
}

export interface MarkdownTableProps extends ComponentProps<"table"> {
  node?: HastElement | undefined;
  settled?: boolean | undefined;
}

export function MarkdownTable({ children, node, settled = true, ...props }: MarkdownTableProps) {
  const gt = useGT();
  const richTables = useRichTablesEnabled();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hoveredColRef = useRef<number | null>(null);
  const idBase = useId();
  const analyzed = settled && richTables && node ? analyzeTable(node) : null;
  const model = analyzed?.rectangular ? analyzed : null;
  const [sort, setSort] = useState<TableSortState | null>(null);
  const [filterText, setFilterText] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [sourceView, setSourceView] = useState<{
    readonly tab: TableSourceTab;
    readonly text: string;
    readonly node: HastElement;
  } | null>(null);
  const activeSourceView = sourceView && sourceView.node === node ? sourceView : null;
  // A new table can be shorter than the one the sort was chosen on.
  const activeSort = sort && model && sort.column < model.colCount ? sort : null;
  const grid =
    model?.mode === "grid"
      ? buildGridTableParts({
          children,
          model,
          sort: activeSort,
          query: filterText,
          expanded,
          setSort,
        })
      : null;
  const {
    copyToClipboard,
    copyPngToClipboard,
    isCopied: copied,
  } = useCopyToClipboard<TableCopyFormat>({
    timeout: 1200,
    onError: (cause, format) =>
      reportMarkdownActionFailure({ operation: "copy-table", format }, cause),
  });
  const copyLabel = copied ? gt`Copied` : gt`Copy table`;
  // Insecure origins (plain http over a LAN or tailnet) have no async clipboard for images.
  const canCopyPng =
    typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function";

  const tableElement = () => containerRef.current?.querySelector("table") ?? null;

  const handleCopy = (format: TableTextFormat) => {
    const table = tableElement();
    if (!table) return;
    const text = TABLE_COPY_SERIALIZERS[format](table);
    // Plain-text targets get the markup; rich targets (mail, docs, wikis) paste a real table.
    copyToClipboard(
      text,
      format,
      format === "html" ? { "text/html": `<meta charset="utf-8">${text}` } : undefined,
      { requireHtml: format === "html" },
    );
  };

  const handleCopyForChat = () => {
    const table = tableElement();
    if (!table) return;
    const { text, html } = serializeTableElementForChat(table);
    copyToClipboard(text, "chat", { "text/html": html });
  };

  const handleCopyPng = () => {
    const table = tableElement();
    if (!table) return;
    copyPngToClipboard(() => renderTablePng(table), "png");
  };

  const openSourceTab = (tab: TableSourceTab) => {
    if (!node) return;
    const table = tableElement();
    setSourceView({ tab, text: table ? TABLE_COPY_SERIALIZERS[tab](table) : "", node });
  };

  // The stock table keeps the menu it had before rich tables; only a rich render adds JSON
  // and hides PNG behind a live source view.
  const buildCopyMenu = (rich: boolean) => {
    const showPng = canCopyPng && (!rich || activeSourceView === null);
    return (
      <Menu>
        <SharedTooltipTrigger
          render={
            <MenuTrigger
              render={
                <Button type="button" variant="ghost-muted" size="icon-xs" aria-label={copyLabel} />
              }
            />
          }
          label={copyLabel}
        >
          {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
        </SharedTooltipTrigger>
        <MenuPopup align="end">
          <MenuItem onClick={() => handleCopy("markdown")}>
            <T>Copy as Markdown</T>
          </MenuItem>
          <MenuItem onClick={() => handleCopy("csv")}>
            <T>Copy as CSV</T>
          </MenuItem>
          {rich ? (
            <MenuItem onClick={() => handleCopy("json")}>
              <T>Copy as JSON</T>
            </MenuItem>
          ) : null}
          <MenuItem onClick={() => handleCopy("html")}>
            <T>Copy as HTML</T>
          </MenuItem>
          <MenuItem onClick={handleCopyForChat}>
            <T>Copy for chat apps</T>
          </MenuItem>
          {showPng ? (
            <MenuItem onClick={handleCopyPng}>
              <T>Copy as PNG</T>
            </MenuItem>
          ) : null}
        </MenuPopup>
      </Menu>
    );
  };

  const selectTab = (tab: TableTab) => {
    if (tab === "table") {
      setSourceView(null);
      return;
    }
    openSourceTab(tab);
  };

  const handleTabListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
    const index = tabs.indexOf(event.target as HTMLElement);
    if (index === -1) return;
    const next = nextTabStop(event.key, index, TABLE_TABS.length);
    if (next === null) return;
    event.preventDefault();
    const nextTab = TABLE_TABS[next];
    if (nextTab) selectTab(nextTab);
    tabs[next]?.focus();
  };

  const clearColHover = (table: HTMLTableElement) => {
    if (hoveredColRef.current === null) return;
    hoveredColRef.current = null;
    for (const cell of table.querySelectorAll("[data-col-hover]")) {
      cell.removeAttribute("data-col-hover");
    }
  };

  const handleTablePointerOver = (event: ReactPointerEvent<HTMLTableElement>) => {
    const table = event.currentTarget;
    const cell =
      event.target instanceof Element
        ? event.target.closest<HTMLTableCellElement>("tbody > tr > td")
        : null;
    if (!cell || !table.contains(cell)) {
      clearColHover(table);
      return;
    }
    const colIndex = cell.cellIndex;
    if (colIndex === hoveredColRef.current) return;
    clearColHover(table);
    hoveredColRef.current = colIndex;
    for (const row of table.rows) {
      row.cells[colIndex]?.setAttribute("data-col-hover", "");
    }
  };

  const handleTablePointerLeave = (event: ReactPointerEvent<HTMLTableElement>) => {
    clearColHover(event.currentTarget);
  };

  if (!model) {
    return (
      <div ref={containerRef} className="chat-markdown-table-container">
        <ScrollArea radius="none" chainVerticalScroll scrollFade="horizontal" className="w-full max-w-full">
          <table {...props}>{children}</table>
        </ScrollArea>
        {/* Stays within the row's px-1: the chat lane clips sideways overflow. */}
        <div className="mt-0.5 -mx-1 flex items-center justify-end select-none">
          {buildCopyMenu(false)}
        </div>
      </div>
    );
  }

  const viewProps: TableViewProps = {
    model,
    children,
    tableProps: props,
  };
  const activeTab = activeSourceView?.tab ?? "table";
  const visibleRowCount = grid?.visibleRowCount ?? model.rowCount;
  const showFilter =
    model.mode === "grid" &&
    model.rowCount >= TABLE_FILTER_ROW_THRESHOLD &&
    activeSourceView === null &&
    grid !== null;

  return (
    <div
      ref={containerRef}
      className="chat-markdown-table-container"
      data-table-mode={model.mode}
      data-active-tab={activeTab}
    >
      <TableColumnContext value={createTableColumnContextValue(model)}>
        <div data-table-bar="" data-copy-skip="">
          <div
            data-table-tabs=""
            role="tablist"
            aria-label={gt`Table source`}
            onKeyDown={handleTabListKeyDown}
          >
            {TABLE_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                id={`${idBase}-tab-${tab}`}
                aria-controls={`${idBase}-panel-${tab}`}
                aria-selected={activeTab === tab}
                tabIndex={activeTab === tab ? 0 : -1}
                data-table-tab=""
                onClick={() => selectTab(tab)}
              >
                <TableTabLabel tab={tab} />
              </button>
            ))}
          </div>
          {showFilter ? (
            <div data-table-filter="">
              <SearchIcon aria-hidden="true" />
              <input
                type="search"
                value={filterText}
                aria-label={gt`Filter table rows`}
                placeholder={gt`Filter`}
                onChange={(event) => setFilterText(event.currentTarget.value)}
              />
            </div>
          ) : null}
          {showFilter && filterText.trim() ? (
            <span data-table-count="" aria-live="polite">
              {gt`${{ matched: visibleRowCount }} of ${{ total: model.rowCount }}`}
            </span>
          ) : null}
          <span data-table-bar-spacer="" />
          {buildCopyMenu(true)}
        </div>
        {TABLE_SOURCE_TABS.map((tab) => (
          <pre
            key={tab}
            data-table-source=""
            role="tabpanel"
            id={`${idBase}-panel-${tab}`}
            aria-labelledby={`${idBase}-tab-${tab}`}
            hidden={activeTab !== tab}
            data-copy-skip={activeTab === tab ? undefined : ""}
            tabIndex={0}
          >
            {activeTab === tab ? activeSourceView?.text : null}
          </pre>
        ))}
        <ScrollArea
          radius="none"
          chainVerticalScroll
          scrollFade="horizontal"
          data-table-scroll=""
          data-copy-skip={activeSourceView ? "" : undefined}
          role="tabpanel"
          id={`${idBase}-panel-table`}
          aria-labelledby={`${idBase}-tab-table`}
          hidden={activeTab !== "table"}
          className="w-full max-w-full"
        >
          {model.mode === "diff" && model.diff ? (
            <MarkdownDiffTable {...viewProps} diff={model.diff} />
          ) : model.mode === "heat" ? (
            <MarkdownHeatTable {...viewProps} />
          ) : (
            <table
              {...props}
              data-table-root=""
              onPointerOver={handleTablePointerOver}
              onPointerLeave={handleTablePointerLeave}
            >
              {grid?.content ?? children}
            </table>
          )}
        </ScrollArea>
        {grid && grid.hiddenRowCount > 0 ? (
          <div data-table-fold="" data-collapsed={grid.folded ? "" : undefined} data-copy-skip="">
            <Button
              type="button"
              variant="ghost-muted"
              size="xs"
              aria-expanded={!grid.folded}
              onClick={() => setExpanded((current) => !current)}
            >
              {grid.folded ? gt`Show ${{ count: grid.hiddenRowCount }} more` : <T>Show less</T>}
            </Button>
          </div>
        ) : null}
      </TableColumnContext>
    </div>
  );
}
