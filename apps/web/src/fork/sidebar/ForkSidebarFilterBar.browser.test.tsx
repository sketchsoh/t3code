import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import "../../index.css";
import { makeThreadFixture } from "../../test-fixtures";
import { ForkSidebarFilterBar } from "./ForkSidebarFilterBar";
import type { SidebarForkFilter } from "./sidebarFork";

const environments = [
  { id: "mac", label: "MacBook Pro" },
  { id: "remote", label: "Build Server" },
];

const threads = [
  makeThreadFixture({
    hasPendingApprovals: true,
    remoteWorking: true,
    pullRequests: [
      {
        host: "github.com",
        repository: "example/repo",
        number: 7,
        url: "https://github.com/example/repo/pull/7",
        source: "manual",
        linkedAt: "2026-01-01T00:00:00Z",
        snapshot: null,
        stack: null,
      },
    ],
  }),
];

function FilterBar({ initialFilter = "all" }: { initialFilter?: SidebarForkFilter }) {
  const [filter, setFilter] = useState(initialFilter);
  return (
    <ForkSidebarFilterBar
      threads={threads}
      activeFilter={filter}
      onChangeFilter={setFilter}
      environments={environments}
    />
  );
}

function sidebar(width: number) {
  const container = document.createElement("div");
  container.style.width = `${width}px`;
  return container;
}

it("shows status filters inline and tucks inactive machine filters into the overflow menu", async () => {
  await using screen = await render(<FilterBar />, { container: sidebar(344) });

  for (const name of ["All", "Needs 1", "Live 1", "PRs 1"]) {
    await expect.element(screen.getByRole("tab", { name, exact: true })).toBeVisible();
  }
  await expect.element(screen.getByRole("tab", { name: "Mac" })).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "More filters (+2)" }))
    .toHaveTextContent("+2");
});

it("folds lower-priority filters on resize while keeping All, the active filter, and Needs", async () => {
  await using screen = await render(<FilterBar initialFilter="env:remote" />, {
    container: sidebar(360),
  });
  await expect.element(screen.getByRole("tab", { name: "PRs 1" })).toBeVisible();

  screen.container.style.width = "220px";
  const overflow = screen.getByRole("button", { name: /More filters/ });
  await expect.element(overflow).toBeVisible();
  await expect.element(screen.getByRole("tab", { name: "All" })).toBeVisible();
  await expect.element(screen.getByRole("tab", { name: "Needs 1" })).toBeVisible();
  await expect
    .element(screen.getByRole("tab", { name: "Build Srv", selected: true }))
    .toBeVisible();
  await expect.element(screen.getByRole("tab", { name: "PRs 1" })).not.toBeInTheDocument();
  const tabList = screen.getByRole("tablist").element();
  expect(tabList.scrollWidth).toBe(tabList.clientWidth);

  await overflow.click();
  await expect.element(page.getByRole("menuitem", { name: "PRs 1" })).toBeVisible();
  const mac = page.getByRole("menuitem", { name: "Mac" });
  await expect.element(mac).toBeVisible();
  expect(mac.element().querySelector("[data-env-hue-dot='mac']")).not.toBeNull();
});

it("promotes a selected overflow filter inline and lets one click clear it", async () => {
  await using screen = await render(<FilterBar initialFilter="prs" />, {
    container: sidebar(210),
  });

  await expect.element(screen.getByRole("tab", { name: "Build Srv" })).not.toBeInTheDocument();
  await screen.getByRole("button", { name: /More filters/ }).click();
  await page.getByRole("menuitem", { name: "Build Srv" }).click();

  const promoted = screen.getByRole("tab", { name: "Build Srv", selected: true });
  await expect.element(promoted).toBeVisible();
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await promoted.click();
  await expect.element(screen.getByRole("tab", { name: "All", selected: true })).toBeVisible();
});
