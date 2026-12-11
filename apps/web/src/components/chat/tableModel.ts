import type { Element as HastElement, ElementContent } from "hast";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

export type TableColumnKind =
  | "number"
  | "percent"
  | "status"
  | "bool"
  | "code"
  | "enum"
  | "null"
  | "text";

export type TableCellKind = Exclude<TableColumnKind, "enum">;

export type StatusTone = "good" | "warn" | "bad" | "run" | "idle";

export type TableMode = "grid" | "diff" | "heat";

export type UnitFamily =
  | "scalar"
  | "ratio"
  | "percent"
  | "time"
  | "bytes"
  | "currency:$"
  | "currency:€"
  | "currency:£"
  | "currency:¥"
  | "rate:freq"
  | "rate:throughput"
  | "rate:ops";

export interface ParsedCellNumber {
  readonly value: number;
  readonly unit: string;
  readonly comparableValue: number;
  readonly unitFamily: UnitFamily;
}

export interface TableCellModel {
  readonly rowIndex: number;
  readonly colIndex: number;
  readonly text: string;
  readonly kind: TableCellKind;
  readonly tone?: StatusTone | undefined;
  readonly value?: number | undefined;
  readonly comparableValue?: number | undefined;
  readonly unit?: string | undefined;
  readonly unitFamily?: UnitFamily | undefined;
}

export interface TableColumnModel {
  readonly index: number;
  readonly header: string;
  readonly kind: TableColumnKind;
  readonly lowerIsBetter: boolean;
  readonly comparable: boolean;
  readonly unitFamily: UnitFamily | null;
  readonly values: ReadonlyArray<number | null>;
  readonly min: number | null;
  readonly max: number | null;
  readonly bestRowIndex: number | null;
}

export interface TableDiffRow {
  readonly deltaPct: number | null;
  readonly changed: boolean;
  /** Row-level reading direction; null when the label and unit say nothing. */
  readonly lowerIsBetter: boolean | null;
}

export interface TableDiffMeta {
  readonly beforeCol: number;
  readonly afterCol: number;
  readonly deltaCol?: number | undefined;
  readonly rows: ReadonlyArray<TableDiffRow>;
}

export interface TableModel {
  readonly mode: TableMode;
  readonly rectangular: boolean;
  readonly headers: ReadonlyArray<string>;
  readonly columns: ReadonlyArray<TableColumnModel>;
  readonly rows: ReadonlyArray<ReadonlyArray<TableCellModel>>;
  readonly rowNodes: ReadonlyArray<HastElement>;
  readonly rowCount: number;
  readonly colCount: number;
  readonly diff?: TableDiffMeta | undefined;
  readonly headerColumnByNode: ReadonlyMap<HastElement, TableColumnModel>;
  readonly cellByNode: ReadonlyMap<HastElement, TableCellModel>;
}

export interface TableViewProps {
  readonly model: TableModel;
  readonly children: ReactNode;
  readonly node: HastElement;
  readonly tableProps?: ComponentPropsWithoutRef<"table"> | undefined;
  readonly getMarkdownSource?: (() => string) | undefined;
  readonly renderRow?: ((rowIndex: number) => ReactNode) | undefined;
}

export interface DiffTableViewProps extends TableViewProps {
  readonly diff: TableDiffMeta;
}

export type HeatTableViewProps = TableViewProps;

export interface CellDecorationProps {
  readonly cell: TableCellModel;
  readonly column: TableColumnModel;
  readonly mode: TableMode;
  readonly isBest?: boolean | undefined;
  readonly children: ReactNode;
}

export interface TableColumnContextValue {
  readonly model: TableModel;
  readonly columns: ReadonlyArray<TableColumnModel>;
  readonly getColumnForHeaderNode: (node: HastElement | undefined) => TableColumnModel | undefined;
  readonly getCellForNode: (node: HastElement | undefined) => TableCellModel | undefined;
}

const LOWER_IS_BETTER_RE = /latency|time|ms|duration|size|cost|\$|bytes|kb|mb|error|fail/i;

const LOWER_BETTER_LABEL_RE =
  /\b(?:latency|time|duration|elapsed|wait|delay|size|bytes?|memory|ram|heap|cost|price|spend|errors?|failures?|fails?|timeouts?|retries|dropped|denied|p50|p95|p99)\b/i;

const HIGHER_BETTER_LABEL_RE =
  /\b(?:throughput|speed|score|pass(?:ed|es|ing)?|success(?:es)?|coverage|bandwidth|qps|rps|fps|tps|hits?|uptime|accuracy|precision|recall|revenue|profit|savings|income|life|lifetime|remaining|left|budget|headroom|runway|available|free|capacity)\b/i;

const LOWER_BETTER_FAMILIES: ReadonlySet<UnitFamily> = new Set<UnitFamily>([
  "time",
  "bytes",
  "currency:$",
  "currency:€",
  "currency:£",
  "currency:¥",
]);

const HIGHER_BETTER_FAMILIES: ReadonlySet<UnitFamily> = new Set<UnitFamily>([
  "rate:throughput",
  "rate:freq",
  "rate:ops",
]);

const IDENTIFIER_HEADER_RE =
  /^(?:id|#|no\.?|num|index|idx|rank|year|yr|port|pid|uid|gid|pr|issue|commit|version|ver|rev|build|zip|isbn|sku)$|\b(?:id|uuid|version|port|pid)$/i;

// Built from code points so the placeholder glyphs never reach product copy.
const EM_DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);

const NULL_VALUES = new Set(["", "-", EM_DASH, EN_DASH, "n/a", "null", "none"]);

const BOOL_VALUES = new Set(["true", "false", "yes", "no"]);

const STATUS_TONE_BY_WORD = new Map<string, StatusTone>([
  ["ok", "good"],
  ["pass", "good"],
  ["passed", "good"],
  ["done", "good"],
  ["success", "good"],
  ["green", "good"],
  ["✅", "good"],
  ["warn", "warn"],
  ["warning", "warn"],
  ["degraded", "warn"],
  ["⚠️", "warn"],
  ["⚠", "warn"],
  ["pending", "run"],
  ["running", "run"],
  ["in progress", "run"],
  ["fail", "bad"],
  ["failed", "bad"],
  ["error", "bad"],
  ["down", "bad"],
  ["blocked", "bad"],
  ["❌", "bad"],
  ["idle", "idle"],
]);

const DIFF_HEADER_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["before", "after"],
  ["old", "new"],
  ["was", "now"],
  ["from", "to"],
];

const DELTA_HEADER_RE = /^(?:Δ|delta|change|diff)(?:\s*\(.*\))?$|\b(?:delta|change)\b|Δ/i;

const CURRENCY_PREFIX_RE = /^([$€£¥])\s*/;
const NUMBER_CORE_RE = /^([+-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(.*)$/;

const CURRENCY_MAGNITUDE_MULTIPLIERS = new Map<string, number>([
  ["k", 1e3],
  ["K", 1e3],
  ["M", 1e6],
  ["B", 1e9],
  ["T", 1e12],
]);

const SCALAR_MAGNITUDE_MULTIPLIERS = new Map<string, number>([
  ["k", 1e3],
  ["K", 1e3],
  ["M", 1e6],
  ["T", 1e12],
]);

interface UnitSpec {
  readonly family: UnitFamily;
  readonly scale: number;
}

const CASE_SENSITIVE_UNIT_SPECS = new Map<string, UnitSpec>([
  ["B", { family: "bytes", scale: 1 }],
  ["KB", { family: "bytes", scale: 1e3 }],
  ["KiB", { family: "bytes", scale: 1024 }],
  ["MB", { family: "bytes", scale: 1e6 }],
  ["MiB", { family: "bytes", scale: 1024 ** 2 }],
  ["GB", { family: "bytes", scale: 1e9 }],
  ["GiB", { family: "bytes", scale: 1024 ** 3 }],
  ["TB", { family: "bytes", scale: 1e12 }],
  ["TiB", { family: "bytes", scale: 1024 ** 4 }],
  ["b/s", { family: "rate:throughput", scale: 1 }],
  ["kb/s", { family: "rate:throughput", scale: 1e3 }],
  ["Kb/s", { family: "rate:throughput", scale: 1e3 }],
  ["Kib/s", { family: "rate:throughput", scale: 1024 }],
  ["Mb/s", { family: "rate:throughput", scale: 1e6 }],
  ["Mib/s", { family: "rate:throughput", scale: 1024 ** 2 }],
  ["Gb/s", { family: "rate:throughput", scale: 1e9 }],
  ["Gib/s", { family: "rate:throughput", scale: 1024 ** 3 }],
  ["B/s", { family: "rate:throughput", scale: 8 }],
  ["KB/s", { family: "rate:throughput", scale: 8e3 }],
  ["KiB/s", { family: "rate:throughput", scale: 8 * 1024 }],
  ["MB/s", { family: "rate:throughput", scale: 8e6 }],
  ["MiB/s", { family: "rate:throughput", scale: 8 * 1024 ** 2 }],
  ["GB/s", { family: "rate:throughput", scale: 8e9 }],
  ["GiB/s", { family: "rate:throughput", scale: 8 * 1024 ** 3 }],
  ["bps", { family: "rate:throughput", scale: 1 }],
  ["kbps", { family: "rate:throughput", scale: 1e3 }],
  ["Kbps", { family: "rate:throughput", scale: 1e3 }],
  ["Mbps", { family: "rate:throughput", scale: 1e6 }],
  ["Gbps", { family: "rate:throughput", scale: 1e9 }],
]);

const SUFFIX_UNIT_SPECS = new Map<string, UnitSpec>([
  ["%", { family: "percent", scale: 1 }],
  ["ns", { family: "time", scale: 1e-6 }],
  ["us", { family: "time", scale: 1e-3 }],
  ["µs", { family: "time", scale: 1e-3 }],
  ["μs", { family: "time", scale: 1e-3 }],
  ["ms", { family: "time", scale: 1 }],
  ["s", { family: "time", scale: 1e3 }],
  ["sec", { family: "time", scale: 1e3 }],
  ["secs", { family: "time", scale: 1e3 }],
  ["min", { family: "time", scale: 60_000 }],
  ["mins", { family: "time", scale: 60_000 }],
  ["h", { family: "time", scale: 3_600_000 }],
  ["hr", { family: "time", scale: 3_600_000 }],
  ["hrs", { family: "time", scale: 3_600_000 }],
  ["d", { family: "time", scale: 86_400_000 }],
  ["bytes", { family: "bytes", scale: 1 }],
  ["hz", { family: "rate:freq", scale: 1 }],
  ["khz", { family: "rate:freq", scale: 1e3 }],
  ["mhz", { family: "rate:freq", scale: 1e6 }],
  ["ghz", { family: "rate:freq", scale: 1e9 }],
  ["fps", { family: "rate:ops", scale: 1 }],
  ["rps", { family: "rate:ops", scale: 1 }],
  ["qps", { family: "rate:ops", scale: 1 }],
  ["req/s", { family: "rate:ops", scale: 1 }],
  ["ops/s", { family: "rate:ops", scale: 1 }],
  ["x", { family: "ratio", scale: 1 }],
  ["×", { family: "ratio", scale: 1 }],
]);

function comparableEqual(a: number, b: number, sameUnit: boolean): boolean {
  if (a === b) return true;
  if (sameUnit || a === 0 || b === 0) return false;
  return Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * Number.EPSILON * 4;
}

const MAX_ENUM_DISTINCT = 6;
const MIN_ENUM_ROWS = 3;
const MAX_ENUM_VALUE_LENGTH = 24;

function currencyFamily(symbol: string): UnitFamily {
  if (symbol === "€") return "currency:€";
  if (symbol === "£") return "currency:£";
  if (symbol === "¥") return "currency:¥";
  return "currency:$";
}

export function parseCellNumber(text: string): ParsedCellNumber | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  let signPrefix = "";
  let rest = trimmed;

  if (rest.startsWith("+") || rest.startsWith("-") || rest.startsWith("−")) {
    signPrefix = rest[0] === "−" ? "-" : rest[0]!;
    rest = rest.slice(1).trim();
  }

  let currencyUnit = "";
  const currencyMatch = CURRENCY_PREFIX_RE.exec(rest);
  if (currencyMatch) {
    currencyUnit = currencyMatch[1]!;
    rest = rest.slice(currencyMatch[0].length);
  }

  const match = NUMBER_CORE_RE.exec(rest);
  if (!match) return null;

  const rawNumber = match[1]!.replace(/−/g, "-").replace(/,/g, "");
  if (signPrefix && (rawNumber.startsWith("+") || rawNumber.startsWith("-"))) {
    return null;
  }

  const value = Number(`${signPrefix}${rawNumber}`);
  if (!Number.isFinite(value)) return null;

  const suffixUnit = match[2]!.trim();

  if (currencyUnit) {
    if (!suffixUnit) {
      return {
        value,
        unit: currencyUnit,
        comparableValue: value,
        unitFamily: currencyFamily(currencyUnit),
      };
    }
    const mult = CURRENCY_MAGNITUDE_MULTIPLIERS.get(suffixUnit);
    if (mult === undefined) return null;
    const comparableValue = value * mult;
    if (!Number.isFinite(comparableValue)) return null;
    return {
      value,
      unit: `${currencyUnit}${suffixUnit}`,
      comparableValue,
      unitFamily: currencyFamily(currencyUnit),
    };
  }

  if (!suffixUnit) {
    return { value, unit: "", comparableValue: value, unitFamily: "scalar" };
  }

  const mult = SCALAR_MAGNITUDE_MULTIPLIERS.get(suffixUnit);
  if (mult !== undefined) {
    const comparableValue = value * mult;
    if (!Number.isFinite(comparableValue)) return null;
    return {
      value,
      unit: suffixUnit,
      comparableValue,
      unitFamily: "scalar",
    };
  }

  const spec =
    CASE_SENSITIVE_UNIT_SPECS.get(suffixUnit) ?? SUFFIX_UNIT_SPECS.get(suffixUnit.toLowerCase());
  if (!spec) return null;

  const comparableValue = value * spec.scale;
  if (!Number.isFinite(comparableValue)) return null;

  return {
    value,
    unit: suffixUnit,
    comparableValue,
    unitFamily: spec.family,
  };
}

function hastTextContent(node: ElementContent | HastElement): string {
  if (node.type === "text") return node.value;
  if (node.type !== "element") return "";
  let out = "";
  for (const child of node.children) {
    out += hastTextContent(child);
  }
  return out;
}

function isSingleCodeCell(cell: HastElement): boolean {
  let foundCode = false;
  for (const child of cell.children) {
    if (child.type === "text") {
      if (child.value.trim().length > 0) return false;
      continue;
    }
    if (child.type === "element" && child.tagName === "code" && !foundCode) {
      foundCode = true;
      continue;
    }
    return false;
  }
  return foundCode;
}

function hasSpanAttribute(cell: HastElement): boolean {
  const rawColSpan = cell.properties?.colSpan ?? cell.properties?.colspan;
  const rawRowSpan = cell.properties?.rowSpan ?? cell.properties?.rowspan;
  if (rawColSpan !== undefined) {
    const colSpan = Number(rawColSpan);
    if (!Number.isFinite(colSpan) || colSpan !== 1) return true;
  }
  if (rawRowSpan !== undefined) {
    const rowSpan = Number(rawRowSpan);
    if (!Number.isFinite(rowSpan) || rowSpan !== 1) return true;
  }
  return false;
}

function classifyCell(
  cell: HastElement,
  rowIndex: number,
  colIndex: number,
  isIdentifierColumn: boolean,
): TableCellModel {
  const text = hastTextContent(cell).trim();
  const lower = text.toLowerCase();

  if (NULL_VALUES.has(lower)) {
    return { rowIndex, colIndex, text, kind: "null" };
  }

  if (isSingleCodeCell(cell)) {
    return { rowIndex, colIndex, text, kind: "code" };
  }

  const statusTone = STATUS_TONE_BY_WORD.get(lower);
  if (statusTone !== undefined) {
    return { rowIndex, colIndex, text, kind: "status", tone: statusTone };
  }

  if (BOOL_VALUES.has(lower)) {
    return { rowIndex, colIndex, text, kind: "bool" };
  }

  const parsed = parseCellNumber(text);
  if (parsed !== null) {
    if (isIdentifierColumn && parsed.unitFamily === "scalar") {
      return { rowIndex, colIndex, text, kind: "text" };
    }
    const kind: TableCellKind = parsed.unitFamily === "percent" ? "percent" : "number";
    return {
      rowIndex,
      colIndex,
      text,
      kind,
      value: parsed.value,
      comparableValue: parsed.comparableValue,
      unit: parsed.unit,
      unitFamily: parsed.unitFamily,
    };
  }

  return { rowIndex, colIndex, text, kind: "text" };
}

function extractTableRows(table: HastElement): {
  headerCells: Array<HastElement>;
  bodyRows: Array<Array<HastElement>>;
  rowNodes: Array<HastElement>;
  rectangular: boolean;
} {
  let headerCells: Array<HastElement> = [];
  let headerRowCount = 0;
  let tbodyCount = 0;
  let rectangular = true;
  const bodyRows: Array<Array<HastElement>> = [];
  const rowNodes: Array<HastElement> = [];

  const collectRowCells = (tr: HastElement): Array<HastElement> => {
    const cells: Array<HastElement> = [];
    for (const child of tr.children) {
      if (child.type === "element" && (child.tagName === "th" || child.tagName === "td")) {
        if (hasSpanAttribute(child)) rectangular = false;
        cells.push(child);
      }
    }
    return cells;
  };

  for (const section of table.children) {
    if (section.type !== "element") continue;
    if (section.tagName === "thead") {
      for (const tr of section.children) {
        if (tr.type === "element" && tr.tagName === "tr") {
          headerRowCount += 1;
          const cells = collectRowCells(tr);
          if (headerRowCount === 1) {
            headerCells = cells;
          } else {
            rectangular = false;
          }
        }
      }
    } else if (section.tagName === "tbody") {
      tbodyCount += 1;
      if (tbodyCount > 1) rectangular = false;
      for (const tr of section.children) {
        if (tr.type === "element" && tr.tagName === "tr") {
          bodyRows.push(collectRowCells(tr));
          rowNodes.push(tr);
        }
      }
    } else if (section.tagName === "tfoot") {
      rectangular = false;
      for (const tr of section.children) {
        if (tr.type === "element" && tr.tagName === "tr") {
          bodyRows.push(collectRowCells(tr));
          rowNodes.push(tr);
        }
      }
    } else if (section.tagName === "tr") {
      const cells = collectRowCells(section);
      if (headerCells.length === 0 && cells.some((cell) => cell.tagName === "th")) {
        headerRowCount += 1;
        headerCells = cells;
      } else {
        bodyRows.push(cells);
        rowNodes.push(section);
      }
    }
  }

  // Ragged rows would shift the synthetic diff delta or leave holes in heat tiles.
  const expectedWidth = headerCells.length > 0 ? headerCells.length : bodyRows[0]?.length;
  if (bodyRows.some((row) => row.length !== expectedWidth)) {
    rectangular = false;
  }

  return { headerCells, bodyRows, rowNodes, rectangular };
}

function isNumericColumnKind(kind: TableColumnKind): boolean {
  return kind === "number" || kind === "percent";
}

function resolveRowLowerIsBetter(label: string, unitFamily: UnitFamily): boolean | null {
  const lowerWord = LOWER_BETTER_LABEL_RE.test(label);
  const higherWord = HIGHER_BETTER_LABEL_RE.test(label);
  if (lowerWord && higherWord) return null;
  if (lowerWord) return true;
  if (higherWord) return false;
  if (LOWER_BETTER_FAMILIES.has(unitFamily)) return true;
  if (HIGHER_BETTER_FAMILIES.has(unitFamily)) return false;
  return null;
}

// Benchmarks mix units down a column (ms, KB, %), so the pair qualifies row by row: each row
// compares two numbers of one unit family, or leaves a side empty.
function diffColumnsPair(
  rows: ReadonlyArray<ReadonlyArray<TableCellModel>>,
  beforeCol: number,
  afterCol: number,
): boolean {
  let comparedRows = 0;
  for (const row of rows) {
    const before = row[beforeCol];
    const after = row[afterCol];
    const beforeNull = !before || before.kind === "null";
    const afterNull = !after || after.kind === "null";
    if (!beforeNull && before.unitFamily === undefined) return false;
    if (!afterNull && after.unitFamily === undefined) return false;
    if (beforeNull || afterNull) continue;
    if (before.unitFamily !== after.unitFamily) return false;
    comparedRows += 1;
  }
  return comparedRows > 0;
}

function detectDiffMeta(
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<TableCellModel>>,
): TableDiffMeta | undefined {
  const normalizedHeaders = headers.map((header) => header.trim().toLowerCase());

  let beforeCol = -1;
  let afterCol = -1;

  for (const [beforeWord, afterWord] of DIFF_HEADER_PAIRS) {
    const beforeIndex = normalizedHeaders.findIndex((header) => header === beforeWord);
    const afterIndex = normalizedHeaders.findIndex((header) => header === afterWord);
    if (beforeIndex === -1 || afterIndex === -1 || beforeIndex === afterIndex) continue;

    if (diffColumnsPair(rows, beforeIndex, afterIndex)) {
      beforeCol = beforeIndex;
      afterCol = afterIndex;
      break;
    }
  }

  if (beforeCol === -1 || afterCol === -1) return undefined;

  let deltaCol: number | undefined;
  for (let index = 0; index < headers.length; index++) {
    if (index === beforeCol || index === afterCol) continue;
    if (DELTA_HEADER_RE.test(headers[index]!.trim())) {
      deltaCol = index;
      break;
    }
  }

  const labelCol = headers.findIndex(
    (_, index) => index !== beforeCol && index !== afterCol && index !== deltaCol,
  );
  const diffRows: Array<TableDiffRow> = rows.map((row) => {
    const beforeCell = row[beforeCol];
    const afterCell = row[afterCol];
    const beforeNull = !beforeCell || beforeCell.kind === "null";
    const afterNull = !afterCell || afterCell.kind === "null";
    const label = labelCol === -1 ? "" : (row[labelCol]?.text ?? "");
    const rowFamily = beforeCell?.unitFamily ?? afterCell?.unitFamily;
    const lowerIsBetter = rowFamily ? resolveRowLowerIsBetter(label, rowFamily) : null;

    if (beforeNull && afterNull) {
      return { deltaPct: null, changed: false, lowerIsBetter };
    }

    const beforeVal = beforeCell?.comparableValue;
    const afterVal = afterCell?.comparableValue;

    if (beforeVal !== undefined && afterVal !== undefined) {
      if (comparableEqual(beforeVal, afterVal, beforeCell?.unit === afterCell?.unit)) {
        return { deltaPct: 0, changed: false, lowerIsBetter };
      }
      if (beforeVal === 0) {
        return { deltaPct: null, changed: true, lowerIsBetter };
      }
      const absBefore = Math.abs(beforeVal);
      const rawDelta = (afterVal / absBefore - Math.sign(beforeVal)) * 100;
      const deltaPct = Number.isFinite(rawDelta) ? rawDelta : null;
      return { deltaPct, changed: true, lowerIsBetter };
    }

    return {
      deltaPct: null,
      changed: (beforeCell?.text ?? "") !== (afterCell?.text ?? ""),
      lowerIsBetter,
    };
  });

  return { beforeCol, afterCol, deltaCol, rows: diffRows };
}

export function analyzeTable(table: HastElement): TableModel {
  const { headerCells, bodyRows, rowNodes, rectangular } = extractTableRows(table);
  const colCount = Math.max(
    headerCells.length,
    bodyRows.reduce((max, row) => Math.max(max, row.length), 0),
  );
  const rowCount = bodyRows.length;

  const headers: Array<string> = [];
  for (let col = 0; col < colCount; col++) {
    const headerCell = headerCells[col];
    headers.push(headerCell ? hastTextContent(headerCell).trim() : "");
  }

  const colKind: Array<TableCellKind | "mixed" | null> = Array.from(
    { length: colCount },
    () => null,
  );
  const colUnitFamily: Array<UnitFamily | "mixed" | null> = Array.from(
    { length: colCount },
    () => null,
  );
  const colValues: Array<Array<number | null>> = Array.from({ length: colCount }, () =>
    Array.from({ length: rowCount }, () => null),
  );
  const colMin: Array<number | null> = Array.from({ length: colCount }, () => null);
  const colMax: Array<number | null> = Array.from({ length: colCount }, () => null);
  const colLowerIsBetter: Array<boolean> = headers.map((header) => LOWER_IS_BETTER_RE.test(header));
  const colIdentifierHeader: Array<boolean> = headers.map((header) =>
    IDENTIFIER_HEADER_RE.test(header.trim()),
  );
  const colBestRow: Array<number | null> = Array.from({ length: colCount }, () => null);
  const colBestVal: Array<number | null> = Array.from({ length: colCount }, () => null);
  const colBestUnit: Array<string | undefined> = Array.from({ length: colCount }, () => undefined);
  const colNonNullCount: Array<number> = Array.from({ length: colCount }, () => 0);
  const colDistinctText: Array<Set<string> | null> = Array.from(
    { length: colCount },
    () => new Set<string>(),
  );

  const cellByNode = new Map<HastElement, TableCellModel>();
  const rows: Array<Array<TableCellModel>> = [];

  for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
    const rawRow = bodyRows[rowIndex]!;
    const rowCells: Array<TableCellModel> = [];

    for (let colIndex = 0; colIndex < colCount; colIndex++) {
      const rawCell = rawRow[colIndex];
      const cell: TableCellModel = rawCell
        ? classifyCell(rawCell, rowIndex, colIndex, colIdentifierHeader[colIndex] === true)
        : { rowIndex, colIndex, text: "", kind: "null" };

      if (rawCell) {
        cellByNode.set(rawCell, cell);
      }
      rowCells.push(cell);

      if (cell.kind === "null") continue;

      colNonNullCount[colIndex]! += 1;

      const currentKind = colKind[colIndex];
      if (currentKind == null) {
        colKind[colIndex] = cell.kind;
      } else if (currentKind !== cell.kind) {
        colKind[colIndex] = "mixed";
      }

      const distinct = colDistinctText[colIndex];
      if (distinct != null) {
        if (cell.text.length > MAX_ENUM_VALUE_LENGTH) {
          colDistinctText[colIndex] = null;
        } else {
          distinct.add(cell.text);
          if (distinct.size > MAX_ENUM_DISTINCT) {
            colDistinctText[colIndex] = null;
          }
        }
      }

      if (cell.comparableValue !== undefined && cell.unitFamily !== undefined) {
        const currentFamily = colUnitFamily[colIndex];
        if (currentFamily == null) {
          colUnitFamily[colIndex] = cell.unitFamily;
        } else if (currentFamily !== cell.unitFamily) {
          colUnitFamily[colIndex] = "mixed";
        }

        colValues[colIndex]![rowIndex] = cell.comparableValue;
        const currentMin = colMin[colIndex];
        const currentMax = colMax[colIndex];
        if (currentMin == null || cell.comparableValue < currentMin) {
          colMin[colIndex] = cell.comparableValue;
        }
        if (currentMax == null || cell.comparableValue > currentMax) {
          colMax[colIndex] = cell.comparableValue;
        }

        const currentBest = colBestVal[colIndex];
        const isBetter =
          currentBest == null ||
          (!comparableEqual(
            cell.comparableValue,
            currentBest,
            cell.unit === colBestUnit[colIndex],
          ) &&
            (colLowerIsBetter[colIndex]
              ? cell.comparableValue < currentBest
              : cell.comparableValue > currentBest));
        if (isBetter) {
          colBestVal[colIndex] = cell.comparableValue;
          colBestUnit[colIndex] = cell.unit;
          colBestRow[colIndex] = rowIndex;
        }
      }
    }

    rows.push(rowCells);
  }

  const columns: Array<TableColumnModel> = [];
  const headerColumnByNode = new Map<HastElement, TableColumnModel>();

  for (let colIndex = 0; colIndex < colCount; colIndex++) {
    const rawKind = colKind[colIndex];
    const rawFamily = colUnitFamily[colIndex];
    let resolvedKind: TableColumnKind;
    if (rawKind == null) {
      resolvedKind = "null";
    } else if (rawKind === "mixed") {
      resolvedKind = "text";
    } else if (rawKind === "number" && colIdentifierHeader[colIndex] && rawFamily === "scalar") {
      resolvedKind = "text";
    } else {
      resolvedKind = rawKind;
    }

    if (rawKind === "text" && resolvedKind === "text") {
      const distinct = colDistinctText[colIndex];
      const nonNullCount = colNonNullCount[colIndex]!;
      if (
        distinct != null &&
        nonNullCount >= MIN_ENUM_ROWS &&
        distinct.size <= MAX_ENUM_DISTINCT &&
        distinct.size < nonNullCount
      ) {
        resolvedKind = "enum";
      }
    }

    const numeric = isNumericColumnKind(resolvedKind);
    const unitFamily = numeric && rawFamily != null && rawFamily !== "mixed" ? rawFamily : null;
    const comparable = numeric && unitFamily !== null;
    const column: TableColumnModel = {
      index: colIndex,
      header: headers[colIndex]!,
      kind: resolvedKind,
      lowerIsBetter: colLowerIsBetter[colIndex]!,
      comparable,
      unitFamily,
      values: comparable ? colValues[colIndex]! : [],
      min: comparable ? colMin[colIndex]! : null,
      max: comparable ? colMax[colIndex]! : null,
      bestRowIndex: comparable ? colBestRow[colIndex]! : null,
    };
    columns.push(column);

    const headerCell = headerCells[colIndex];
    if (headerCell) {
      headerColumnByNode.set(headerCell, column);
    }
  }

  const diff = rectangular ? detectDiffMeta(headers, rows) : undefined;
  let mode: TableMode = "grid";
  if (rectangular) {
    if (diff !== undefined) {
      mode = "diff";
    } else if (
      rowCount >= 3 &&
      colCount >= 3 &&
      columns.slice(1).every((column) => isNumericColumnKind(column.kind) && column.comparable)
    ) {
      mode = "heat";
    }
  }

  return {
    mode,
    rectangular,
    headers,
    columns,
    rows,
    rowNodes,
    rowCount,
    colCount,
    diff,
    headerColumnByNode,
    cellByNode,
  };
}
