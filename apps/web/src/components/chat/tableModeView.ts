import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

/** A host or component element that renders one table cell or row. */
export type TableElement = ReactElement<{ children?: ReactNode } & Record<string, unknown>>;

export interface TableSections {
  readonly headerRow: TableElement | null;
  readonly bodyRows: ReadonlyArray<TableElement>;
}

function readChildren(element: ReactElement): ReactNode {
  return (element.props as { children?: ReactNode }).children ?? null;
}

function asTableElement(node: ReactNode): TableElement | null {
  return isValidElement(node) ? (node as TableElement) : null;
}

function flattenChildren(children: ReactNode, out: ReactNode[]): void {
  Children.forEach(children, (child) => {
    if (isValidElement(child) && child.type === Fragment) {
      flattenChildren(readChildren(child), out);
      return;
    }
    out.push(child);
  });
}

function collectRows(children: ReactNode): TableElement[] {
  const rows: TableElement[] = [];
  Children.forEach(children, (child) => {
    const element = asTableElement(child);
    if (element && element.type === "tr") rows.push(element);
  });
  return rows;
}

/**
 * Pulls the header row and body rows out of the rendered table children so each
 * row can be decorated while its original cells keep rendering their own text.
 */
export function splitTableSections(children: ReactNode): TableSections {
  const nodes: ReactNode[] = [];
  flattenChildren(children, nodes);

  let headerRow: TableElement | null = null;
  const bodyRows: TableElement[] = [];
  let sawSection = false;

  for (const node of nodes) {
    const element = asTableElement(node);
    if (!element) continue;

    if (element.type === "thead") {
      sawSection = true;
      for (const row of collectRows(readChildren(element))) headerRow ??= row;
      continue;
    }
    if (element.type === "tbody") {
      sawSection = true;
      bodyRows.push(...collectRows(readChildren(element)));
      continue;
    }
    if (element.type !== "tr") continue;
    if (!sawSection && headerRow === null && bodyRows.length === 0) {
      headerRow = element;
      continue;
    }
    bodyRows.push(element);
  }

  return { headerRow, bodyRows };
}

export interface RowDecoration {
  readonly keyPrefix: string;
  readonly rowIndex: number;
  readonly attributes?: Record<string, string> | undefined;
  readonly prepend?: ReactNode;
  readonly append?: ReactNode;
  readonly decorateCell?:
    | ((cell: TableElement, cellIndex: number) => Record<string, string> | null)
    | undefined;
}

/** Clones a row with extra attributes and cells, leaving every original cell untouched. */
export function decorateRow(row: TableElement, decoration: RowDecoration): TableElement {
  let cellIndex = -1;
  const cells = Children.toArray(readChildren(row)).map((child) => {
    const cell = asTableElement(child);
    if (!cell) return child;
    cellIndex += 1;
    const attributes = decoration.decorateCell?.(cell, cellIndex) ?? null;
    return attributes ? cloneElement(cell, attributes) : cell;
  });

  return cloneElement(
    row,
    {
      key: row.key ?? `${decoration.keyPrefix}-${decoration.rowIndex}`,
      ...decoration.attributes,
    },
    [
      ...(decoration.prepend === undefined ? [] : [decoration.prepend]),
      ...cells,
      ...(decoration.append === undefined ? [] : [decoration.append]),
    ],
  );
}
