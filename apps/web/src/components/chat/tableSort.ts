import type { TableModel } from "./tableModel";

export type TableSortDirection = "asc" | "desc";

export interface TableSortState {
  readonly column: number;
  readonly direction: TableSortDirection;
}

/** Rows shown before a long grid folds. */
export const TABLE_FOLD_ROW_LIMIT = 8;

/** Rows a table needs before its bar offers a filter. */
export const TABLE_FILTER_ROW_THRESHOLD = 6;

const textCollator = new Intl.Collator(undefined, { numeric: true });

/** A header click cycles ascending, descending, then unsorted. */
export function nextTableSort(
  current: TableSortState | null,
  column: number,
): TableSortState | null {
  if (current?.column !== column) return { column, direction: "asc" };
  return current.direction === "asc" ? { column, direction: "desc" } : null;
}

function isMissingCell(model: TableModel, rowIndex: number, column: number): boolean {
  const cell = model.rows[rowIndex]?.[column];
  if (!cell || cell.kind === "null") return true;
  return cell.comparableValue === undefined && cell.text.length === 0;
}

/** Compares two present cell values: parsed numbers when the column is numeric, else text. */
export function compareTableCells(
  model: TableModel,
  leftRow: number,
  rightRow: number,
  column: number,
): number {
  const left = model.rows[leftRow]?.[column];
  const right = model.rows[rightRow]?.[column];
  const numeric = model.columns[column]?.comparable === true;
  if (numeric) {
    return (left?.comparableValue ?? 0) - (right?.comparableValue ?? 0);
  }
  return textCollator.compare(left?.text ?? "", right?.text ?? "");
}

/** Row indices in display order: filtered by `query`, sorted when a column is chosen. */
export function orderedTableRows(
  model: TableModel,
  sort: TableSortState | null,
  query: string,
): ReadonlyArray<number> {
  const needle = query.trim().toLowerCase();
  const indices: Array<number> = [];
  for (let rowIndex = 0; rowIndex < model.rowCount; rowIndex++) {
    const row = model.rows[rowIndex];
    if (!needle || row?.some((cell) => cell.text.toLowerCase().includes(needle))) {
      indices.push(rowIndex);
    }
  }
  if (!sort || sort.column < 0 || sort.column >= model.colCount) return indices;
  const direction = sort.direction === "asc" ? 1 : -1;
  // Missing values sink to the end whichever way the column is ordered.
  return indices.toSorted((leftRow, rightRow) => {
    const leftMissing = isMissingCell(model, leftRow, sort.column);
    const rightMissing = isMissingCell(model, rightRow, sort.column);
    if (leftMissing || rightMissing) {
      return leftMissing === rightMissing ? 0 : leftMissing ? 1 : -1;
    }
    return direction * compareTableCells(model, leftRow, rightRow, sort.column);
  });
}
