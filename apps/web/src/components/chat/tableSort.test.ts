import { describe, expect, it } from "vite-plus/test";

import {
  compareTableCells,
  nextTableSort,
  orderedTableRows,
  type TableSortState,
} from "./tableSort";
import type { TableCellModel, TableColumnModel, TableModel } from "./tableModel";

const cell = (
  rowIndex: number,
  colIndex: number,
  text: string,
  extra: Partial<TableCellModel> = {},
): TableCellModel => ({ rowIndex, colIndex, text, kind: "text", ...extra });

const column = (
  index: number,
  kind: TableColumnModel["kind"],
  comparable: boolean,
): TableColumnModel => ({
  index,
  header: `Column ${index}`,
  kind,
  lowerIsBetter: false,
  comparable,
  unitFamily: comparable ? "scalar" : null,
  values: [],
  min: null,
  max: null,
  bestRowIndex: null,
});

function modelOf(rows: ReadonlyArray<ReadonlyArray<TableCellModel>>): TableModel {
  const colCount = rows[0]?.length ?? 0;
  // Column 1 is the numeric one; the rest are text.
  const columns = Array.from({ length: colCount }, (_, index) =>
    column(index, index === 1 ? "number" : "text", index === 1),
  );
  return {
    mode: "grid",
    rectangular: true,
    headers: columns.map((entry) => entry.header),
    columns,
    rows,
    rowNodes: [],
    rowCount: rows.length,
    colCount,
    headerColumnByNode: new Map(),
    cellByNode: new Map(),
  };
}

describe("table sorting", () => {
  it("cycles a header from ascending to descending to unsorted, and starts over on a new column", () => {
    const ascending = nextTableSort(null, 1);
    const descending = nextTableSort(ascending, 1);

    expect([
      ascending,
      descending,
      nextTableSort(descending, 1),
      nextTableSort(descending, 0),
    ]).toEqual([
      { column: 1, direction: "asc" },
      { column: 1, direction: "desc" },
      null,
      { column: 0, direction: "asc" },
    ]);
  });

  it("orders numeric columns by value rather than text and keeps missing values last in both directions", () => {
    const model = modelOf([
      [cell(0, 0, "a"), cell(0, 1, "9 ms", { kind: "number", comparableValue: 9 })],
      [cell(1, 0, "b"), cell(1, 1, "1.2 s", { kind: "number", comparableValue: 1200 })],
      [cell(2, 0, "c"), cell(2, 1, "-", { kind: "null" })],
      [cell(3, 0, "d"), cell(3, 1, "40 ms", { kind: "number", comparableValue: 40 })],
    ]);
    const order = (direction: TableSortState["direction"]) =>
      orderedTableRows(model, { column: 1, direction }, "");

    expect(order("asc")).toEqual([0, 3, 1, 2]);
    expect(order("desc")).toEqual([1, 3, 0, 2]);
  });

  it("text-sorts with numeric collation so thread 2 comes before thread 10", () => {
    const model = modelOf([
      [cell(0, 0, "thread 10"), cell(0, 1, "1")],
      [cell(1, 0, "thread 2"), cell(1, 1, "2")],
      [cell(2, 0, "Thread 1"), cell(2, 1, "3")],
    ]);

    expect(orderedTableRows(model, { column: 0, direction: "asc" }, "")).toEqual([2, 1, 0]);
    expect(compareTableCells(model, 1, 0, 0)).toBeLessThan(0);
  });

  it("filters on cell text, case-insensitively, and keeps the sorted order within the matches", () => {
    const model = modelOf([
      [cell(0, 0, "Alpha"), cell(0, 1, "3", { kind: "number", comparableValue: 3 })],
      [cell(1, 0, "beta"), cell(1, 1, "1", { kind: "number", comparableValue: 1 })],
      [cell(2, 0, "ALPHABET"), cell(2, 1, "2", { kind: "number", comparableValue: 2 })],
    ]);

    expect(orderedTableRows(model, null, "  alpha ")).toEqual([0, 2]);
    expect(orderedTableRows(model, { column: 1, direction: "desc" }, "a")).toEqual([0, 2, 1]);
    expect(orderedTableRows(model, null, "nothing")).toEqual([]);
  });

  it("ignores a sort on a column the table no longer has", () => {
    const model = modelOf([
      [cell(0, 0, "a"), cell(0, 1, "1")],
      [cell(1, 0, "A"), cell(1, 1, "2")],
    ]);

    expect(orderedTableRows(model, { column: 7, direction: "asc" }, "")).toEqual([0, 1]);
  });
});
