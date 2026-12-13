import type { Element as HastElement, ElementContent } from "hast";
import { describe, expect, it } from "vite-plus/test";
import { analyzeTable, parseCellNumber } from "./tableModel";

function text(value: string): ElementContent {
  return { type: "text", value };
}

function el(
  tagName: string,
  children: Array<ElementContent> = [],
  properties: Record<string, string | number> = {},
): HastElement {
  return { type: "element", tagName, properties, children };
}

function codeCell(value: string): HastElement {
  return el("td", [el("code", [text(value)])]);
}

function makeTable(
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string | HastElement>>,
): HastElement {
  const thead = el("thead", [
    el(
      "tr",
      headers.map((header) => el("th", [text(header)])),
    ),
  ]);
  const tbody = el(
    "tbody",
    rows.map((row) =>
      el(
        "tr",
        row.map((cell) => (typeof cell === "string" ? el("td", [text(cell)]) : cell)),
      ),
    ),
  );
  return el("table", [thead, tbody]);
}

describe("parseCellNumber", () => {
  it("parses plain numbers, signs, thousands separators, currency, and supported units", () => {
    expect(parseCellNumber("42")).toEqual({
      value: 42,
      unit: "",
      comparableValue: 42,
      unitFamily: "scalar",
    });
    expect(parseCellNumber("1.8 s")).toEqual({
      value: 1.8,
      unit: "s",
      comparableValue: 1800,
      unitFamily: "time",
    });
    expect(parseCellNumber("38.0 KB")).toEqual({
      value: 38,
      unit: "KB",
      comparableValue: 38_000,
      unitFamily: "bytes",
    });
    expect(parseCellNumber("1 KiB")).toEqual({
      value: 1,
      unit: "KiB",
      comparableValue: 1024,
      unitFamily: "bytes",
    });
    expect(parseCellNumber("1 B")).toEqual({
      value: 1,
      unit: "B",
      comparableValue: 1,
      unitFamily: "bytes",
    });
    expect(parseCellNumber("$1B")).toEqual({
      value: 1,
      unit: "$B",
      comparableValue: 1e9,
      unitFamily: "currency:$",
    });
    expect(parseCellNumber("1 Mbps")).toEqual({
      value: 1,
      unit: "Mbps",
      comparableValue: 1e6,
      unitFamily: "rate:throughput",
    });
    expect(parseCellNumber("1 MB/s")).toEqual({
      value: 1,
      unit: "MB/s",
      comparableValue: 8e6,
      unitFamily: "rate:throughput",
    });
    expect(parseCellNumber("1 Mb/s")).toEqual({
      value: 1,
      unit: "Mb/s",
      comparableValue: 1e6,
      unitFamily: "rate:throughput",
    });
    expect(parseCellNumber("1 b/s")).toEqual({
      value: 1,
      unit: "b/s",
      comparableValue: 1,
      unitFamily: "rate:throughput",
    });
    expect(parseCellNumber("1 B/s")).toEqual({
      value: 1,
      unit: "B/s",
      comparableValue: 8,
      unitFamily: "rate:throughput",
    });
    expect(parseCellNumber("1 b")).toBeNull();
    expect(parseCellNumber("1 mb")).toBeNull();
    expect(parseCellNumber("2x")).toEqual({
      value: 2,
      unit: "x",
      comparableValue: 2,
      unitFamily: "ratio",
    });
    expect(parseCellNumber("$18.40")).toEqual({
      value: 18.4,
      unit: "$",
      comparableValue: 18.4,
      unitFamily: "currency:$",
    });
    expect(parseCellNumber("-$18.40")).toEqual({
      value: -18.4,
      unit: "$",
      comparableValue: -18.4,
      unitFamily: "currency:$",
    });
    expect(parseCellNumber("3.9 M")).toEqual({
      value: 3.9,
      unit: "M",
      comparableValue: 3_900_000,
      unitFamily: "scalar",
    });
    expect(parseCellNumber("1,234.56 ms")).toEqual({
      value: 1234.56,
      unit: "ms",
      comparableValue: 1234.56,
      unitFamily: "time",
    });
    expect(parseCellNumber("−12.5%")).toEqual({
      value: -12.5,
      unit: "%",
      comparableValue: -12.5,
      unitFamily: "percent",
    });
    expect(parseCellNumber("+70%")).toEqual({
      value: 70,
      unit: "%",
      comparableValue: 70,
      unitFamily: "percent",
    });
  });

  it("rejects arbitrary suffixes, scientific notation, dates, clock times, and versions", () => {
    expect(parseCellNumber("")).toBeNull();
    expect(parseCellNumber("hello")).toBeNull();
    expect(parseCellNumber("123ABC")).toBeNull();
    expect(parseCellNumber("1e3")).toBeNull();
    expect(parseCellNumber("3 Next")).toBeNull();
    expect(parseCellNumber("2026/04/12")).toBeNull();
    expect(parseCellNumber("12:30:00")).toBeNull();
    expect(parseCellNumber("v1.2.3")).toBeNull();
    expect(parseCellNumber("1.2.3")).toBeNull();
    expect(parseCellNumber("12 items left in queue")).toBeNull();
    expect(parseCellNumber(`${"9".repeat(310)} TB`)).toBeNull();
  });
});

describe("analyzeTable", () => {
  it("detects each column kind and keeps mixed columns as text (never enum)", () => {
    const table = makeTable(
      ["Metric", "Value", "Share", "Status", "Enabled", "Symbol", "Tier", "Empty", "Mixed"],
      [
        ["A", "1.8 s", "70%", "pass", "true", codeCell("foo()"), "pro", "-", "1"],
        ["B", "38.0 KB", "20%", "warn", "no", codeCell("bar()"), "free", "n/a", "x"],
        ["C", "$18.40", "10%", "fail", "yes", codeCell("baz()"), "pro", "—", "x"],
        ["D", "3.9 M", "-", "running", "false", codeCell("qux()"), "free", "", "x"],
      ],
    );

    const model = analyzeTable(table);
    expect(model.rectangular).toBe(true);
    expect(model.columns.map((c) => c.kind)).toEqual([
      "text",
      "number",
      "percent",
      "status",
      "bool",
      "code",
      "enum",
      "null",
      "text",
    ]);
    expect(model.mode).toBe("grid");
  });

  it("keeps identifier/year/version headers and their cells as text while preserving leading zeros and numeric revenue", () => {
    const table = makeTable(
      ["ID", "Year", "Version", "Yearly Revenue"],
      [
        ["0042", "2024", "1", "$1.2M"],
        ["0102", "2025", "2", "$1.8M"],
        ["0103", "2026", "3", "$2.4M"],
      ],
    );

    const model = analyzeTable(table);
    expect(model.columns.map((c) => c.kind)).toEqual(["text", "text", "text", "number"]);
    expect(model.rows[0]![0]).toEqual({
      rowIndex: 0,
      colIndex: 0,
      text: "0042",
      kind: "text",
    });
    expect(model.mode).toBe("grid");
    expect(model.columns[3]!.comparable).toBe(true);
    expect(model.columns[3]!.bestRowIndex).toBe(2);
  });

  it("normalizes compatible units and withholds cross-unit comparisons", () => {
    const compatible = makeTable(
      ["Route", "Before", "After"],
      [
        ["/fast", "900 ms", "1 s"],
        ["/slow", "2 s", "1500 ms"],
      ],
    );
    const compatibleModel = analyzeTable(compatible);
    expect(compatibleModel.mode).toBe("diff");
    expect(compatibleModel.columns[1]!.min).toBe(900);
    expect(compatibleModel.columns[1]!.max).toBe(2000);
    expect(compatibleModel.diff?.rows[0]!.deltaPct).toBeCloseTo((100 / 900) * 100, 6);
    expect(compatibleModel.diff?.rows[1]!.deltaPct).toBeCloseTo(-25, 6);

    const bytesDiff = analyzeTable(
      makeTable(
        ["Artifact", "Before", "After"],
        [
          ["a", "1 B", "1 KB"],
          ["b", "1 KB", "1 KiB"],
        ],
      ),
    );
    expect(bytesDiff.mode).toBe("diff");
    expect(bytesDiff.diff?.rows[0]!.deltaPct).toBe(99_900);
    expect(bytesDiff.diff?.rows[1]!.deltaPct).toBeCloseTo(2.4, 6);

    const throughputDiff = analyzeTable(
      makeTable(
        ["Link", "Before", "After"],
        [
          ["wan", "1 Mbps", "1 MB/s"],
          ["lan", "1 Mb/s", "1 MB/s"],
          ["serial", "1 b/s", "1 B/s"],
        ],
      ),
    );
    expect(throughputDiff.mode).toBe("diff");
    expect(throughputDiff.diff?.rows[0]!.deltaPct).toBe(700);
    expect(throughputDiff.diff?.rows[1]!.deltaPct).toBe(700);
    expect(throughputDiff.diff?.rows[2]!.deltaPct).toBe(700);

    const timeEquiv = analyzeTable(
      makeTable(["Case", "Before", "After"], [["same-time", "1.001 s", "1001 ms"]]),
    );
    expect(timeEquiv.mode).toBe("diff");
    expect(timeEquiv.diff?.rows[0]).toEqual({ deltaPct: 0, changed: false, lowerIsBetter: true });

    const extremeDiff = analyzeTable(
      makeTable(
        ["Case", "Before", "After"],
        [
          ["extreme", `-${"1" + "0".repeat(308)}`, "1" + "0".repeat(308)],
          ["tiny-from-zero", "0", "0.0000000000001"],
          ["large-adjacent", "1000000000000", "1000000000001"],
        ],
      ),
    );
    expect(extremeDiff.mode).toBe("diff");
    expect(extremeDiff.diff?.rows[0]).toEqual({
      deltaPct: 200,
      changed: true,
      lowerIsBetter: null,
    });
    expect(extremeDiff.diff?.rows[1]).toEqual({
      deltaPct: null,
      changed: true,
      lowerIsBetter: null,
    });
    expect(extremeDiff.diff?.rows[2]?.changed).toBe(true);
    expect(extremeDiff.diff?.rows[2]?.deltaPct).toBeCloseTo(1e-10, 12);
    expect(extremeDiff.columns[2]!.bestRowIndex).toBe(0);

    const largeBest = analyzeTable(
      makeTable(
        ["Run", "Count"],
        [
          ["a", "1000000000000"],
          ["b", "1000000000001"],
        ],
      ),
    );
    expect(largeBest.columns[1]!.bestRowIndex).toBe(1);

    const floatTie = analyzeTable(
      makeTable(
        ["Run", "Latency"],
        [
          ["first", "1.001 s"],
          ["second", "1001 ms"],
        ],
      ),
    );
    expect(floatTie.columns[1]!.bestRowIndex).toBe(0);

    const crossUnit = makeTable(
      ["Item", "Before", "After"],
      [
        ["a", "12 KB", "$12"],
        ["b", "24 KB", "$24"],
      ],
    );
    const crossUnitModel = analyzeTable(crossUnit);
    expect(crossUnitModel.mode).toBe("grid");
    expect(crossUnitModel.diff).toBeUndefined();

    const mixedInColumn = makeTable(
      ["Item", "Amount"],
      [
        ["a", "12 KB"],
        ["b", "$12"],
      ],
    );
    const mixedCol = analyzeTable(mixedInColumn).columns[1]!;
    expect(mixedCol.kind).toBe("number");
    expect(mixedCol.comparable).toBe(false);
    expect(mixedCol.min).toBeNull();
    expect(mixedCol.max).toBeNull();
    expect(mixedCol.bestRowIndex).toBeNull();
  });

  it("handles zero/negative baselines, null deduplication in diff, and first-row best ties", () => {
    const table = makeTable(
      ["Metric", "Before", "After", "Δ"],
      [
        ["zero-same", "0", "0", "0%"],
        ["zero-grow", "0", "10", "n/a"],
        ["neg-up", "-100", "-50", "+50%"],
        ["neg-down", "-100", "-150", "-50%"],
        ["null-both", "-", "n/a", "-"],
        ["tie-first", "50", "50", "0%"],
        ["tie-second", "50", "50", "0%"],
      ],
    );

    const model = analyzeTable(table);
    expect(model.mode).toBe("diff");
    expect(model.diff?.rows).toEqual([
      { deltaPct: 0, changed: false, lowerIsBetter: null },
      { deltaPct: null, changed: true, lowerIsBetter: null },
      { deltaPct: 50, changed: true, lowerIsBetter: null },
      { deltaPct: -50, changed: true, lowerIsBetter: null },
      { deltaPct: null, changed: false, lowerIsBetter: null },
      { deltaPct: 0, changed: false, lowerIsBetter: null },
      { deltaPct: 0, changed: false, lowerIsBetter: null },
    ]);
    expect(model.columns[1]!.bestRowIndex).toBe(5);
  });

  it("reads each diff row's direction from its own label and unit family", () => {
    const directionOf = (label: string, before: string, after: string) =>
      analyzeTable(makeTable(["Metric", "Before", "After"], [[label, before, after]]))?.diff
        ?.rows[0]?.lowerIsBetter;

    expect(directionOf("First paint", "840 ms", "612 ms")).toBe(true);
    expect(directionOf("Throughput", "1 Mbps", "2 Mbps")).toBe(false);
    expect(directionOf("Error rate", "4%", "2%")).toBe(true);
    expect(directionOf("Customers", "10", "12")).toBeNull();
    expect(directionOf("Battery life", "8 h", "10 h")).toBe(false);
    expect(directionOf("Error budget remaining", "80%", "90%")).toBeNull();

    const mixedUnits = analyzeTable(
      makeTable(
        ["Metric", "Before", "After"],
        [
          ["First paint", "840 ms", "612 ms"],
          ["Bundle size", "412 KB", "438 KB"],
          ["Error budget remaining", "80%", "90%"],
        ],
      ),
    );
    expect(mixedUnits.mode).toBe("diff");
    expect(mixedUnits.diff?.rows.map((row) => row.lowerIsBetter)).toEqual([true, true, null]);

    const labelLast = analyzeTable(
      makeTable(["Before", "After", "Metric"], [["840 ms", "612 ms", "Throughput"]]),
    );
    expect(labelLast.diff?.rows[0]?.lowerIsBetter).toBe(false);
  });

  it("rejects ragged HTML tables whose body rows do not match the header width", () => {
    const ragged = el("table", [
      el("thead", [
        el("tr", [
          el("th", [text("Metric")]),
          el("th", [text("Before")]),
          el("th", [text("After")]),
        ]),
      ]),
      el("tbody", [
        el("tr", [
          el("td", [text("Latency")]),
          el("td", [text("840 ms")]),
          el("td", [text("612 ms")]),
        ]),
        el("tr", [el("td", [text("Size")]), el("td", [text("4 MB")])]),
        el("tr", [el("td", [text("Cost")]), el("td", [text("$12")]), el("td", [text("$9")])]),
      ]),
    ]);

    const model = analyzeTable(ragged);
    expect(model.rectangular).toBe(false);
    expect(model.mode).toBe("grid");
    expect(model.diff).toBeUndefined();
  });

  it("maps status words and emoji to tones", () => {
    const table = makeTable(
      ["Check", "State"],
      [
        ["1", "OK"],
        ["2", "✅"],
        ["3", "degraded"],
        ["4", "⚠️"],
        ["5", "In Progress"],
        ["6", "blocked"],
        ["7", "❌"],
        ["8", "idle"],
      ],
    );

    const model = analyzeTable(table);
    expect(model.columns[1]!.kind).toBe("status");
    expect(model.rows.map((r) => r[1]!.tone)).toEqual([
      "good",
      "good",
      "warn",
      "warn",
      "run",
      "bad",
      "bad",
      "idle",
    ]);
  });

  it("computes min, max, and bestRowIndex respecting lower-is-better headers", () => {
    const table = makeTable(
      ["Model", "Score", "Latency (ms)", "Cost ($)"],
      [
        ["Alpha", "82", "120 ms", "$12.50"],
        ["Beta", "95", "45 ms", "$18.40"],
        ["Gamma", "88", "80 ms", "$9.20"],
      ],
    );

    const model = analyzeTable(table);
    const scoreCol = model.columns[1]!;
    const latencyCol = model.columns[2]!;
    const costCol = model.columns[3]!;

    expect(scoreCol.lowerIsBetter).toBe(false);
    expect(scoreCol.min).toBe(82);
    expect(scoreCol.max).toBe(95);
    expect(scoreCol.bestRowIndex).toBe(1);

    expect(latencyCol.lowerIsBetter).toBe(true);
    expect(latencyCol.min).toBe(45);
    expect(latencyCol.max).toBe(120);
    expect(latencyCol.bestRowIndex).toBe(1);

    expect(costCol.lowerIsBetter).toBe(true);
    expect(costCol.min).toBe(9.2);
    expect(costCol.max).toBe(18.4);
    expect(costCol.bestRowIndex).toBe(2);
  });

  it("detects heat mode when >=3 rows, >=3 cols, and all columns after the first are comparable numeric", () => {
    const table = makeTable(
      ["Region", "Q1", "Q2", "Q3"],
      [
        ["US", "10", "20%", "30"],
        ["EU", "15", "25%", "35"],
        ["APAC", "20", "30%", "40"],
      ],
    );

    const model = analyzeTable(table);
    expect(model.mode).toBe("heat");
    expect(model.diff).toBeUndefined();
  });

  it("marks irregular HTML tables with spans, rowSpan=0, tfoot, or multiple tbodies as non-rectangular", () => {
    const spanned = el("table", [
      el("thead", [el("tr", [el("th", [text("Group")], { colSpan: 2 }), el("th", [text("Val")])])]),
      el("tbody", [
        el("tr", [el("td", [text("A")]), el("td", [text("1")]), el("td", [text("2")])]),
        el("tr", [el("td", [text("B")]), el("td", [text("3")]), el("td", [text("4")])]),
        el("tr", [el("td", [text("C")]), el("td", [text("5")]), el("td", [text("6")])]),
      ]),
    ]);
    expect(analyzeTable(spanned).rectangular).toBe(false);
    expect(analyzeTable(spanned).mode).toBe("grid");

    const zeroRowSpan = el("table", [
      el("thead", [el("tr", [el("th", [text("A")]), el("th", [text("B")])])]),
      el("tbody", [el("tr", [el("td", [text("x")], { rowSpan: 0 }), el("td", [text("1")])])]),
    ]);
    expect(analyzeTable(zeroRowSpan).rectangular).toBe(false);

    const withTfoot = el("table", [
      el("thead", [el("tr", [el("th", [text("A")]), el("th", [text("B")])])]),
      el("tbody", [el("tr", [el("td", [text("x")]), el("td", [text("1")])])]),
      el("tfoot", [el("tr", [el("td", [text("Total")]), el("td", [text("1")])])]),
    ]);
    expect(analyzeTable(withTfoot).rectangular).toBe(false);

    const multiTbody = el("table", [
      el("thead", [el("tr", [el("th", [text("A")]), el("th", [text("B")])])]),
      el("tbody", [el("tr", [el("td", [text("x")]), el("td", [text("1")])])]),
      el("tbody", [el("tr", [el("td", [text("y")]), el("td", [text("2")])])]),
    ]);
    expect(analyzeTable(multiTbody).rectangular).toBe(false);
  });

  it("analyzes a 200x10 table in one pass", () => {
    const headers = [
      "Row",
      "Latency",
      "Throughput",
      "CPU",
      "Memory",
      "Disk",
      "Errors",
      "Cost",
      "P95",
      "P99",
    ];
    const rows = Array.from({ length: 200 }, (_, rowIndex) => [
      `service-${rowIndex}`,
      `${10 + rowIndex} ms`,
      `${1000 - rowIndex}`,
      `${(rowIndex % 100) + 1}%`,
      `${32 + rowIndex * 0.5} MB`,
      `${rowIndex * 2} KB`,
      `${rowIndex % 5}`,
      `$${(rowIndex * 0.25).toFixed(2)}`,
      `${20 + rowIndex} ms`,
      `${40 + rowIndex} ms`,
    ]);

    const table = makeTable(headers, rows);
    const model = analyzeTable(table);

    expect(model.rowCount).toBe(200);
    expect(model.colCount).toBe(10);
    expect(model.mode).toBe("heat");
    expect(model.columns[1]!.bestRowIndex).toBe(0);
    expect(model.columns[2]!.bestRowIndex).toBe(0);
    expect(model.cellByNode.size).toBe(2000);
    expect(model.headerColumnByNode.size).toBe(10);
  });

  it("does not treat substring matches like Uptime, Lifetime, Items, Params, Number, or Fallback as lower-is-better", () => {
    const headers = ["Name", "Uptime", "Lifetime", "Items", "Params", "Number", "Fallback"];
    const table = makeTable(headers, [
      ["a", "99%", "10", "5", "12", "100", "2"],
      ["b", "95%", "20", "8", "16", "200", "4"],
    ]);
    const model = analyzeTable(table);
    for (let i = 1; i < headers.length; i++) {
      expect(model.columns[i]!.lowerIsBetter).toBe(false);
    }
  });
});
