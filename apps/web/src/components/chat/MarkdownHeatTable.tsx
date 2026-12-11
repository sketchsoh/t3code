import { T } from "gt-react";
import type { ReactNode } from "react";

import "../../fork/markdownTableModes.css";
import {
  HEAT_RAMP_STEPS,
  formatHeatBound,
  heatBucket,
  resolveHeatScale,
  type HeatLegend,
} from "./tableModeHelpers";
import { decorateRow, splitTableSections, type TableElement } from "./tableModeView";
import type { HeatTableViewProps } from "./tableModel";

const HEAT_STEPS = Array.from({ length: HEAT_RAMP_STEPS }, (_, step) => step);

function heatRangeLabel(legend: HeatLegend): string {
  const low = `${formatHeatBound(legend.min)}${legend.unit}`;
  const high = `${formatHeatBound(legend.max)}${legend.unit}`;
  return `${low} → ${high}`;
}

export function MarkdownHeatTable(props: HeatTableViewProps) {
  const { model, children, tableProps } = props;
  const sections = splitTableSections(children);
  const scale = resolveHeatScale(model);

  const tooltipFor = (rowIndex: number, columnIndex: number): string => {
    const parts = [
      model.rows[rowIndex]?.[0]?.text.trim() ?? "",
      model.columns[columnIndex]?.header.trim() ?? "",
      model.rows[rowIndex]?.[columnIndex]?.text.trim() ?? "",
    ];
    return parts.filter((part) => part.length > 0).join(" · ");
  };

  const renderRow = (rowIndex: number): ReactNode => {
    const row = sections.bodyRows[rowIndex];
    if (!row) return null;

    return decorateRow(row, {
      keyPrefix: "heat",
      rowIndex,
      decorateCell: (cell: TableElement, cellIndex: number) => {
        const column = model.columns[cellIndex];
        const value = model.rows[rowIndex]?.[cellIndex]?.comparableValue;
        const domain = scale.domains[cellIndex] ?? null;
        const step =
          value === undefined || domain === null
            ? null
            : heatBucket(value, domain, column?.lowerIsBetter ?? false);
        const isBest = column?.bestRowIndex === rowIndex;

        const attributes: Record<string, string> = {};
        if (step !== null) {
          attributes["data-heat-step"] = String(step);
          attributes.title = tooltipFor(rowIndex, cellIndex);
        }
        if (isBest && column !== undefined && value !== undefined) {
          attributes["data-heat-best"] = "";
        }
        return Object.keys(attributes).length === 0 ? null : attributes;
      },
    });
  };

  return (
    <>
      <table {...tableProps}>
        {sections.headerRow ? <thead>{sections.headerRow}</thead> : null}
        <tbody>{sections.bodyRows.map((_, rowIndex) => renderRow(rowIndex))}</tbody>
      </table>
      <div data-heat-legend="" data-copy-skip="" aria-hidden="true">
        <span data-heat-ramp="">
          {HEAT_STEPS.map((step) => (
            <span key={step} data-heat-swatch="" data-heat-step={String(step)} />
          ))}
        </span>
        {scale.legend ? <span data-heat-range="">{heatRangeLabel(scale.legend)}</span> : null}
        <span data-heat-best-key="">
          <span data-heat-best-dot="" />
          <T>column best</T>
        </span>
      </div>
    </>
  );
}
