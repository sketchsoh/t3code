import type { Element as HastElement, ElementContent } from "hast";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render, type Screen } from "../../../test/render";
import "../../index.css";

import { MarkdownTable } from "./MarkdownTable";

// ChatMarkdown renders a header cell through its own component, so the element handed to
// MarkdownTable has a function type rather than the host "th". This stands in for it.
function HeaderCell({ children, ...props }: ComponentProps<"th">) {
  return <th {...props}>{children}</th>;
}

function text(value: string): ElementContent {
  return { type: "text", value };
}

function el(tagName: string, children: Array<ElementContent> = []): HastElement {
  return { type: "element", tagName, properties: {}, children };
}

function hastRow(cells: ReadonlyArray<string>): HastElement {
  return el(
    "tr",
    cells.map((cell) => el("td", [text(cell)])),
  );
}

const REGIONS = [
  "Paris",
  "Tokyo",
  "Lima",
  "Oslo",
  "Quito",
  "Rome",
  "Cairo",
  "Berlin",
  "Dublin",
  "Madrid",
] as const;
const COSTS = ["900", "300", "1200", "700", "500", "1100", "400", "800", "600", "1000"] as const;

const TABLE_NODE = el("table", [
  el("thead", [el("tr", [el("th", [text("Region")]), el("th", [text("Cost")])])]),
  el(
    "tbody",
    REGIONS.map((region, index) => hastRow([region, COSTS[index] ?? ""])),
  ),
]);

const headerRow = (extra: { readonly link?: boolean } = {}) => (
  <thead>
    <tr>
      <HeaderCell>Region</HeaderCell>
      <HeaderCell>
        Cost
        {extra.link ? (
          <a href="#cost" data-test-link="">
            definition
          </a>
        ) : null}
      </HeaderCell>
    </tr>
  </thead>
);

const bodyRows = (
  <tbody>
    {REGIONS.map((region, index) => (
      <tr key={region}>
        <td>{region}</td>
        <td>{COSTS[index]}</td>
      </tr>
    ))}
  </tbody>
);

const richTable = (extra: { readonly link?: boolean } = {}) => (
  <MarkdownTable node={TABLE_NODE} settled>
    {headerRow(extra)}
    {bodyRows}
  </MarkdownTable>
);

const costHeader = (screen: Screen): HTMLTableCellElement => {
  const cell = screen.container.querySelector<HTMLTableCellElement>("thead th:nth-child(2)");
  if (!cell) throw new Error("the Cost header did not render");
  return cell;
};

const renderedRegions = (screen: Screen): ReadonlyArray<string> =>
  Array.from(
    screen.container.querySelectorAll("tbody tr td:first-child"),
    (cell) => cell.textContent ?? "",
  );

it("reorders rows when a header rendered by a component is clicked", async () => {
  await using screen = await render(richTable(), { router: false });

  // The sort affordance reaches a component header's DOM node, not just a host <th>.
  const cost = screen.getByRole("cell", { name: /Cost/ });
  await expect.element(cost).toHaveAttribute("aria-sort", "none");
  await expect.element(cost).toHaveAttribute("tabindex", "0");
  expect(renderedRegions(screen)[0]).toBe("Paris");

  costHeader(screen).click();
  await expect.element(cost).toHaveAttribute("aria-sort", "ascending");
  await vi.waitFor(() => expect(renderedRegions(screen)[0]).toBe("Tokyo"));

  costHeader(screen).click();
  await expect.element(cost).toHaveAttribute("aria-sort", "descending");
  await vi.waitFor(() => expect(renderedRegions(screen)[0]).toBe("Lima"));
});

it("sorts from the keyboard and leaves controls inside a header alone", async () => {
  await using screen = await render(richTable({ link: true }), { router: false });

  const link = screen.getByRole("link", { name: "definition" });
  await link.click();
  await userEvent.keyboard("{Enter}");
  expect(costHeader(screen).getAttribute("aria-sort")).toBe("none");
  expect(renderedRegions(screen)[0]).toBe("Paris");

  costHeader(screen).focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(costHeader(screen).getAttribute("aria-sort")).toBe("ascending"));
  await vi.waitFor(() => expect(renderedRegions(screen)[0]).toBe("Tokyo"));
});

it("moves the source tablist with the arrow keys", async () => {
  await using screen = await render(richTable(), { router: false });

  await userEvent.click(screen.getByRole("tab", { name: "Table" }));
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(screen.getByRole("tab", { name: "Markdown" })).toHaveFocus();
  await expect
    .element(screen.getByRole("tabpanel", { name: "Markdown" }))
    .toMatchTextContent(/Paris/);

  await userEvent.keyboard("{End}");
  await expect.element(screen.getByRole("tab", { name: "JSON" })).toHaveFocus();
  await userEvent.keyboard("{Home}");
  await expect.element(screen.getByRole("tab", { name: "Table" })).toHaveFocus();
});

it("reports the fold state of a long grid", async () => {
  await using screen = await render(richTable(), { router: false });

  const foldButton = screen.getByRole("button", { name: "Show 2 more" });
  await expect.element(foldButton).toHaveAttribute("aria-expanded", "false");
  await foldButton.click();
  await expect
    .element(screen.getByRole("button", { name: "Show less" }))
    .toHaveAttribute("aria-expanded", "true");
});
