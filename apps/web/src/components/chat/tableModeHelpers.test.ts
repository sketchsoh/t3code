import type { Element as HastElement, ElementContent } from "hast";
import { describe, expect, it } from "vite-plus/test";
import { analyzeTable, type TableModel } from "./tableModel";
import {
  HEAT_RAMP_STEPS,
  diffRowState,
  formatDeltaPct,
  groupDiffRows,
  heatBucket,
  resolveHeatScale,
} from "./tableModeHelpers";

function text(value: string): ElementContent {
  return { type: "text", value };
}

function el(tagName: string, children: Array<ElementContent> = []): HastElement {
  return { type: "element", tagName, properties: {}, children };
}

function analyze(
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
): TableModel {
  return analyzeTable(
    el("table", [
      el("thead", [
        el(
          "tr",
          headers.map((header) => el("th", [text(header)])),
        ),
      ]),
      el(
        "tbody",
        rows.map((row) =>
          el(
            "tr",
            row.map((cell) => el("td", [text(cell)])),
          ),
        ),
      ),
    ]),
  );
}

const changed = { changed: true };
const unchanged = { changed: false };

describe("groupDiffRows", () => {
  it("folds runs of unchanged rows and keeps changed rows on their own", () => {
    expect(groupDiffRows([changed, unchanged, unchanged, changed, unchanged])).toEqual([
      { kind: "row", firstRowIndex: 0, rowIndexes: [0] },
      { kind: "fold", firstRowIndex: 1, rowIndexes: [1, 2] },
      { kind: "row", firstRowIndex: 3, rowIndexes: [3] },
      { kind: "row", firstRowIndex: 4, rowIndexes: [4] },
    ]);
  });

  it("folds a whole table of unchanged rows and folds trailing runs", () => {
    expect(groupDiffRows([unchanged, unchanged, unchanged])).toEqual([
      { kind: "fold", firstRowIndex: 0, rowIndexes: [0, 1, 2] },
    ]);
    expect(groupDiffRows([changed, unchanged, unchanged])).toEqual([
      { kind: "row", firstRowIndex: 0, rowIndexes: [0] },
      { kind: "fold", firstRowIndex: 1, rowIndexes: [1, 2] },
    ]);
    expect(groupDiffRows([])).toEqual([]);
  });
});

describe("heatBucket", () => {
  const domain = { min: 0, max: 100 };

  it("maps a value onto the ramp ends and the middle", () => {
    expect(heatBucket(0, domain, false)).toBe(0);
    expect(heatBucket(25, domain, false)).toBe(1);
    expect(heatBucket(50, domain, false)).toBe(2);
    expect(heatBucket(100, domain, false)).toBe(HEAT_RAMP_STEPS - 1);
  });

  it("reverses when lower is better and clamps values outside the domain", () => {
    expect(heatBucket(0, domain, true)).toBe(HEAT_RAMP_STEPS - 1);
    expect(heatBucket(100, domain, true)).toBe(0);
    expect(heatBucket(-40, domain, false)).toBe(0);
    expect(heatBucket(1000, domain, false)).toBe(HEAT_RAMP_STEPS - 1);
  });

  it("has no tint when the column has no spread", () => {
    expect(heatBucket(7, { min: 7, max: 7 }, false)).toBeNull();
    expect(heatBucket(Number.NaN, domain, false)).toBeNull();
  });
});

describe("resolveHeatScale", () => {
  it("shares one domain across columns with the same unit family", () => {
    const model = analyze(
      ["model", "ui", "tests"],
      [
        ["a", "90%", "80%"],
        ["b", "70%", "60%"],
        ["c", "50%", "40%"],
      ],
    );
    const scale = resolveHeatScale(model);
    expect(scale.domains[1]).toEqual({ min: 40, max: 90 });
    expect(scale.domains[2]).toEqual({ min: 40, max: 90 });
    expect(scale.legend).toEqual({ min: 40, max: 90, unit: "%" });
  });

  it("falls back to per-column domains when families differ", () => {
    const model = analyze(
      ["model", "latency", "size"],
      [
        ["a", "120 ms", "4 MB"],
        ["b", "80 ms", "2 MB"],
        ["c", "40 ms", "1 MB"],
      ],
    );
    const scale = resolveHeatScale(model);
    expect(scale.domains[1]).toEqual({ min: 40, max: 120 });
    expect(scale.domains[2]).toEqual({ min: 1e6, max: 4e6 });
    expect(scale.legend).toBeNull();
  });
});

describe("diffRowState", () => {
  const cell = (value: number) => ({
    rowIndex: 0,
    colIndex: 0,
    text: String(value),
    kind: "number" as const,
    comparableValue: value,
  });

  it("reads direction from the delta, then from the values", () => {
    const lower = { deltaPct: -12.5, changed: true, lowerIsBetter: true };
    const higher = { deltaPct: 12.5, changed: true, lowerIsBetter: false };
    expect(diffRowState(lower, undefined, undefined)).toBe("improved");
    expect(diffRowState(higher, undefined, undefined)).toBe("improved");
    expect(diffRowState({ ...lower, deltaPct: 12.5 }, undefined, undefined)).toBe("regressed");
    expect(
      diffRowState({ deltaPct: null, changed: true, lowerIsBetter: true }, cell(4), cell(2)),
    ).toBe("improved");
    expect(
      diffRowState({ deltaPct: null, changed: true, lowerIsBetter: true }, cell(2), cell(4)),
    ).toBe("regressed");
    expect(
      diffRowState({ deltaPct: 0, changed: false, lowerIsBetter: false }, cell(4), cell(4)),
    ).toBe("unchanged");
    expect(
      diffRowState({ deltaPct: null, changed: true, lowerIsBetter: true }, undefined, cell(4)),
    ).toBe("neutral");
  });

  it("stays neutral when the row gives no direction and improves the mockup latency row", () => {
    const mockup = analyze(["Metric", "Before", "After"], [["First paint", "840 ms", "612 ms"]]);
    expect(diffRowState(mockup.diff!.rows[0]!, mockup.rows[0]![1], mockup.rows[0]![2])).toBe(
      "improved",
    );

    const unknown = analyze(["Metric", "Before", "After"], [["Rendering", "10", "12"]]);
    expect(diffRowState(unknown.diff!.rows[0]!, unknown.rows[0]![1], unknown.rows[0]![2])).toBe(
      "neutral",
    );
  });
});

describe("formatDeltaPct", () => {
  it("signs and rounds to one decimal", () => {
    expect(formatDeltaPct(-72.84)).toBe("−72.8%");
    expect(formatDeltaPct(7.94)).toBe("+7.9%");
    expect(formatDeltaPct(0.01)).toBe("0.0%");
  });
});
