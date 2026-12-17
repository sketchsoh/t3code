import type { CSSProperties } from "react";
import "../../fork/markdownTableCells.css";
import type { CellDecorationProps, TableCellModel, TableColumnModel } from "./tableModel";

export type CellTokenKind = "key" | "string" | "enum";

export type PercentMeterRange = "low" | "mid" | "full";

function isQuotedString(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 2) return false;
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  return (first === '"' && last === '"') || (first === "'" && last === "'");
}

export function resolveCellToken(
  cell: TableCellModel,
  column: TableColumnModel,
): CellTokenKind | undefined {
  if (cell.kind !== "text") return undefined;
  if (isQuotedString(cell.text)) return "string";
  if (column.kind === "enum") return "enum";
  if (cell.colIndex === 0) return "key";
  return undefined;
}

function resolvePercentMeterRange(pct: number): PercentMeterRange {
  if (pct >= 100) return "full";
  if (pct < 40) return "low";
  return "mid";
}

export function CellDecoration({ cell, mode, children }: CellDecorationProps) {
  if (mode !== "grid") return children;
  if (cell.kind === "status") return <span data-table-status="">{children}</span>;
  if (cell.kind !== "percent" || cell.value === undefined || !Number.isFinite(cell.value)) {
    return children;
  }
  const pct = Math.max(0, Math.min(100, cell.value));
  const meterStyle = { "--pct": `${pct}%` } as CSSProperties;
  return (
    <>
      <span
        data-copy-skip=""
        data-percent-meter={resolvePercentMeterRange(pct)}
        aria-hidden="true"
        style={meterStyle}
      />
      {children}
    </>
  );
}
