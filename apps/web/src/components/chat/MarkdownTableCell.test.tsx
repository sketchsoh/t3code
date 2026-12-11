import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { CellDecoration, resolveCellToken } from "./MarkdownTableCell";
import type { TableCellModel, TableColumnModel } from "./tableModel";

function makeColumn(overrides: Partial<TableColumnModel> = {}): TableColumnModel {
  return {
    index: 0,
    header: "Col",
    kind: "text",
    lowerIsBetter: false,
    comparable: false,
    unitFamily: null,
    values: [],
    min: null,
    max: null,
    bestRowIndex: null,
    ...overrides,
  };
}

function makeCell(overrides: Partial<TableCellModel> = {}): TableCellModel {
  return {
    rowIndex: 0,
    colIndex: 0,
    text: "value",
    kind: "text",
    ...overrides,
  };
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, "");
}

describe("CellDecoration", () => {
  it("preserves original text content for decorated percent and status cells", () => {
    const percentColumn = makeColumn({ index: 2, kind: "percent", unitFamily: "percent" });
    const percentCell = makeCell({
      colIndex: 2,
      text: "70%",
      kind: "percent",
      value: 70,
      comparableValue: 70,
    });
    const percentHtml = renderToStaticMarkup(
      <CellDecoration cell={percentCell} column={percentColumn} mode="grid">
        70%
      </CellDecoration>,
    );
    expect(stripTags(percentHtml)).toBe("70%");
    expect(percentHtml).toContain('data-copy-skip=""');
    expect(percentHtml).toContain('aria-hidden="true"');
    expect(percentHtml).toContain('data-percent-meter="mid"');
    expect(percentHtml).toContain("--pct:70%");

    const statusColumn = makeColumn({ index: 3, kind: "status" });
    const statusCell = makeCell({
      colIndex: 3,
      text: "done",
      kind: "status",
      tone: "good",
    });
    const statusHtml = renderToStaticMarkup(
      <CellDecoration cell={statusCell} column={statusColumn} mode="grid">
        done
      </CellDecoration>,
    );
    expect(stripTags(statusHtml)).toBe("done");
    expect(statusHtml).toBe("done");
  });

  it("leaves diff and heat cells alone so no percent meter leaks into them", () => {
    const column = makeColumn({ index: 1, kind: "percent", unitFamily: "percent" });
    const cell = makeCell({ colIndex: 1, text: "70%", kind: "percent", value: 70 });

    for (const mode of ["diff", "heat"] as const) {
      const html = renderToStaticMarkup(
        <CellDecoration cell={cell} column={column} mode={mode}>
          70%
        </CellDecoration>,
      );
      expect(html).toBe("70%");
      expect(html).not.toContain("data-percent-meter");
    }
  });

  it("maps percent meter ranges for low, mid, and full values", () => {
    const column = makeColumn({ index: 1, kind: "percent", unitFamily: "percent" });
    const lowHtml = renderToStaticMarkup(
      <CellDecoration
        cell={makeCell({ colIndex: 1, text: "25%", kind: "percent", value: 25 })}
        column={column}
        mode="grid"
      >
        25%
      </CellDecoration>,
    );
    const fullHtml = renderToStaticMarkup(
      <CellDecoration
        cell={makeCell({ colIndex: 1, text: "100%", kind: "percent", value: 100 })}
        column={column}
        mode="grid"
      >
        100%
      </CellDecoration>,
    );
    expect(lowHtml).toContain('data-percent-meter="low"');
    expect(fullHtml).toContain('data-percent-meter="full"');
  });
});

describe("resolveCellToken", () => {
  it("classifies first-column keys, quoted strings, and enum cells", () => {
    expect(
      resolveCellToken(
        makeCell({ colIndex: 0, text: "glass.blur", kind: "text" }),
        makeColumn({ index: 0, kind: "text" }),
      ),
    ).toBe("key");
    expect(
      resolveCellToken(
        makeCell({ colIndex: 2, text: '"comfortable"', kind: "text" }),
        makeColumn({ index: 2, kind: "text" }),
      ),
    ).toBe("string");
    expect(
      resolveCellToken(
        makeCell({ colIndex: 1, text: "px", kind: "text" }),
        makeColumn({ index: 1, kind: "enum" }),
      ),
    ).toBe("enum");
    expect(
      resolveCellToken(
        makeCell({ colIndex: 4, text: "plain note", kind: "text" }),
        makeColumn({ index: 4, kind: "text" }),
      ),
    ).toBeUndefined();
  });
});
