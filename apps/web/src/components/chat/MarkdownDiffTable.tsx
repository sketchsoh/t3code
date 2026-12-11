import { useGT, plural, part } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import "../../fork/markdownTableModes.css";
import { diffRowState, formatDeltaPct, groupDiffRows, type DiffRowGroup } from "./tableModeHelpers";
import { decorateRow, splitTableSections } from "./tableModeView";
import type { DiffTableViewProps } from "./tableModel";

export function MarkdownDiffTable(props: DiffTableViewProps) {
  const { model, children, diff, tableProps } = props;
  const gt = useGT();
  const sections = splitTableSections(children);
  const groups = groupDiffRows(diff.rows);
  const [expandedFolds, setExpandedFolds] = useState<ReadonlySet<number>>(() => new Set());

  const hasDeltaColumn = diff.deltaCol !== undefined;
  const foldSpan = model.colCount + (hasDeltaColumn ? 1 : 2);

  const toggleFold = (firstRowIndex: number) => {
    setExpandedFolds((current) => {
      const next = new Set(current);
      if (next.has(firstRowIndex)) next.delete(firstRowIndex);
      else next.add(firstRowIndex);
      return next;
    });
  };

  const renderRow = (rowIndex: number, folded: boolean): ReactNode => {
    const row = sections.bodyRows[rowIndex];
    if (!row) return null;

    const diffRow = diff.rows[rowIndex];
    const changed = diffRow?.changed ?? false;
    const state = diffRowState(
      diffRow ?? { deltaPct: null, changed: false, lowerIsBetter: null },
      model.rows[rowIndex]?.[diff.beforeCol],
      model.rows[rowIndex]?.[diff.afterCol],
    );
    const deltaPct = diffRow?.deltaPct ?? null;

    return decorateRow(row, {
      keyPrefix: "diff",
      rowIndex,
      attributes: {
        "data-diff-state": state,
        ...(folded ? { "data-diff-folded": "true" } : {}),
      },
      prepend: <td key="diff-gutter" data-diff-gutter="" data-copy-skip="" aria-hidden="true" />,
      append: hasDeltaColumn ? undefined : (
        <td
          key="diff-delta"
          data-diff-delta=""
          data-diff-tone={state}
          data-copy-skip=""
          aria-hidden="true"
        >
          {changed && deltaPct !== null ? (
            <span data-diff-chip="" data-diff-tone={state}>
              {formatDeltaPct(deltaPct)}
            </span>
          ) : null}
        </td>
      ),
      decorateCell: (cell, cellIndex) => {
        if (changed && cellIndex === diff.beforeCol) return { "data-diff-role": "before" };
        if (changed && cellIndex === diff.afterCol) return { "data-diff-role": "after" };
        if (diff.deltaCol === cellIndex) {
          return { "data-diff-delta": "", "data-diff-tone": state };
        }
        return null;
      },
    });
  };

  const renderFold = (group: DiffRowGroup): ReactNode => {
    const open = expandedFolds.has(group.firstRowIndex);
    const count = group.rowIndexes.length;
    const label = gt`${plural(
      { count },
      {
        one: part`${{ count }} unchanged row`,
        other: part`${{ count }} unchanged rows`,
      },
    )}`;

    return (
      <tr
        key={`diff-fold-${group.firstRowIndex}`}
        data-diff-fold=""
        data-expanded={open ? "true" : "false"}
        data-copy-skip=""
      >
        <td colSpan={foldSpan} data-copy-skip="">
          <button
            type="button"
            aria-expanded={open}
            data-diff-fold-toggle=""
            onClick={() => toggleFold(group.firstRowIndex)}
          >
            <ChevronRightIcon data-diff-fold-chevron="" aria-hidden="true" />
            <span>{label}</span>
          </button>
        </td>
      </tr>
    );
  };

  return (
    <table {...tableProps}>
      {sections.headerRow ? (
        <thead>
          {decorateRow(sections.headerRow, {
            keyPrefix: "diff-head",
            rowIndex: 0,
            prepend: (
              <th key="diff-gutter" data-diff-gutter="" data-copy-skip="" aria-hidden="true" />
            ),
            append: hasDeltaColumn ? undefined : (
              <th key="diff-delta" data-diff-delta-head="" data-copy-skip="" aria-hidden="true">
                Δ
              </th>
            ),
          })}
        </thead>
      ) : null}
      <tbody>
        {groups.flatMap((group) => {
          if (group.kind === "row") return [renderRow(group.firstRowIndex, false)];
          const open = expandedFolds.has(group.firstRowIndex);
          return [renderFold(group), ...group.rowIndexes.map((index) => renderRow(index, !open))];
        })}
      </tbody>
    </table>
  );
}
