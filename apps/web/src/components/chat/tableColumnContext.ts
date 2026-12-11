import { createContext } from "react";
import type { TableColumnContextValue, TableModel } from "./tableModel";

export const TableColumnContext = createContext<TableColumnContextValue | null>(null);

export function createTableColumnContextValue(model: TableModel): TableColumnContextValue {
  return {
    model,
    columns: model.columns,
    getColumnForHeaderNode: (node) => (node ? model.headerColumnByNode.get(node) : undefined),
    getCellForNode: (node) => (node ? model.cellByNode.get(node) : undefined),
  };
}
