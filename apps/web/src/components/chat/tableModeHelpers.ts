import type { TableCellModel, TableColumnModel, TableDiffRow, TableModel } from "./tableModel";

export type DiffRowState = "improved" | "regressed" | "unchanged" | "neutral";

export interface DiffRowGroup {
  readonly kind: "row" | "fold";
  /** First row the group covers; also the fold's stable key and toggle id. */
  readonly firstRowIndex: number;
  readonly rowIndexes: ReadonlyArray<number>;
}

const MIN_FOLDED_ROWS = 2;

/** Consecutive unchanged rows of `minFoldSize` or more collapse into one fold group. */
export function groupDiffRows(
  rows: ReadonlyArray<{ readonly changed: boolean }>,
  minFoldSize = MIN_FOLDED_ROWS,
): DiffRowGroup[] {
  const groups: DiffRowGroup[] = [];
  let index = 0;
  while (index < rows.length) {
    if (rows[index]!.changed) {
      groups.push({ kind: "row", firstRowIndex: index, rowIndexes: [index] });
      index += 1;
      continue;
    }
    let end = index;
    while (end < rows.length && !rows[end]!.changed) end += 1;
    const rowIndexes: number[] = [];
    for (let current = index; current < end; current++) rowIndexes.push(current);
    if (rowIndexes.length >= minFoldSize) {
      groups.push({ kind: "fold", firstRowIndex: index, rowIndexes });
    } else {
      for (const rowIndex of rowIndexes) {
        groups.push({ kind: "row", firstRowIndex: rowIndex, rowIndexes: [rowIndex] });
      }
    }
    index = end;
  }
  return groups;
}

/**
 * Whether a row's change is an improvement for the reader, using that row's own
 * direction. Falls back to the comparable values when the row has no percentage
 * (for example, before was 0). Rows whose label and unit give no direction stay
 * neutral instead of guessing.
 */
export function diffRowState(
  row: TableDiffRow,
  before: TableCellModel | undefined,
  after: TableCellModel | undefined,
): DiffRowState {
  if (!row.changed) return "unchanged";
  if (row.lowerIsBetter === null) return "neutral";

  const beforeValue = before?.comparableValue;
  const afterValue = after?.comparableValue;
  let direction = row.deltaPct;
  if (direction === null && beforeValue !== undefined && afterValue !== undefined) {
    direction = afterValue - beforeValue;
  }
  if (direction === null) return "neutral";
  if (direction === 0) return "unchanged";

  const improved = row.lowerIsBetter ? direction < 0 : direction > 0;
  return improved ? "improved" : "regressed";
}

export function formatDeltaPct(deltaPct: number): string {
  const rounded = Math.abs(deltaPct) < 0.05 ? 0 : deltaPct;
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${Math.abs(rounded).toFixed(1)}%`;
}

export const HEAT_RAMP_STEPS = 5;

export interface HeatDomain {
  readonly min: number;
  readonly max: number;
}

export interface HeatLegend {
  readonly min: number;
  readonly max: number;
  readonly unit: string;
}

export interface HeatScale {
  /** Tint position per column index; null when that column has no readable spread. */
  readonly domains: ReadonlyArray<HeatDomain | null>;
  readonly legend: HeatLegend | null;
}

/** 0 is the worst end of the ramp, HEAT_RAMP_STEPS - 1 the best. */
export function heatBucket(
  value: number,
  domain: HeatDomain,
  lowerIsBetter: boolean,
): number | null {
  const span = domain.max - domain.min;
  if (!Number.isFinite(value) || !Number.isFinite(span) || span <= 0) return null;
  const position = Math.min(1, Math.max(0, (value - domain.min) / span));
  const goodness = lowerIsBetter ? 1 - position : position;
  const bucket = Math.round(goodness * (HEAT_RAMP_STEPS - 1));
  return Math.min(HEAT_RAMP_STEPS - 1, Math.max(0, bucket));
}

function sharedUnit(model: TableModel, columns: ReadonlyArray<TableColumnModel>): string | null {
  let unit: string | null = null;
  for (const column of columns) {
    for (const row of model.rows) {
      const cell = row[column.index];
      if (cell?.comparableValue === undefined) continue;
      const cellUnit = cell.unit ?? "";
      if (unit === null) {
        unit = cellUnit;
      } else if (unit !== cellUnit) {
        return null;
      }
    }
  }
  return unit;
}

export function resolveHeatScale(model: TableModel): HeatScale {
  // The first column labels the row, so only the columns after it carry heat.
  const heatColumns = model.columns.filter((column) => column.index > 0 && column.comparable);
  const families = new Set(heatColumns.map((column) => column.unitFamily));

  let sharedMin: number | null = null;
  let sharedMax: number | null = null;
  if (families.size === 1) {
    for (const column of heatColumns) {
      if (column.min !== null && (sharedMin === null || column.min < sharedMin)) {
        sharedMin = column.min;
      }
      if (column.max !== null && (sharedMax === null || column.max > sharedMax)) {
        sharedMax = column.max;
      }
    }
  }

  const sharedDomain: HeatDomain | null =
    sharedMin !== null && sharedMax !== null && sharedMax > sharedMin
      ? { min: sharedMin, max: sharedMax }
      : null;

  const domains = model.columns.map((column) => {
    if (column.index === 0 || !column.comparable) return null;
    if (sharedDomain !== null) return sharedDomain;
    if (column.min === null || column.max === null || column.max <= column.min) return null;
    return { min: column.min, max: column.max };
  });

  if (sharedDomain === null) return { domains, legend: null };

  // Only units a bare number can stand for describe the whole scale honestly.
  const unit = sharedUnit(model, heatColumns);
  const legend =
    unit === "" || unit === "%" ? { min: sharedDomain.min, max: sharedDomain.max, unit } : null;
  return { domains, legend };
}

const HEAT_BOUND_FORMATTER = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export function formatHeatBound(value: number): string {
  return HEAT_BOUND_FORMATTER.format(value);
}
