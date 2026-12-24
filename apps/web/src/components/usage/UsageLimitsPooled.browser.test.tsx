import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type ServerProvider } from "@t3tools/contracts/server";
import { type ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  consumeResetCredit: vi.fn(),
}));

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: (() => true) as never,
  readEnvironmentScope: (() => true) as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.consumeResetCredit) as never,
}));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { UsageLimitsPooled } from "./UsageLimitsPooled";

const now = Date.parse("2026-12-16T12:00:00.000Z");
const checkedAt = new Date(now).toISOString();
const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();

const window = (
  id: string,
  kind: ServerProviderUsageWindow["kind"],
  label: string,
  usedPercent: number,
  windowDurationMins: number,
  resetsInMinutes: number,
): ServerProviderUsageWindow => ({
  id,
  kind,
  label,
  usedPercent,
  windowDurationMins,
  resetsAt: at(resetsInMinutes),
});

function provider(
  driver: string,
  windows: readonly ServerProviderUsageWindow[],
  {
    resetCredits,
    checkedAt: providerCheckedAt = checkedAt,
    email,
  }: {
    readonly resetCredits?: { readonly availableCount: number };
    readonly checkedAt?: string;
    readonly email?: string;
  } = {},
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated", ...(email ? { email } : {}) },
    checkedAt: providerCheckedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt: providerCheckedAt,
      windows,
      ...(resetCredits ? { resetCredits } : {}),
    },
  } as ServerProvider;
}

function defaultProviders() {
  return [
    provider("codex", [
      window("primary", "session", "Session", 5, 300, 150),
      window("secondary", "weekly", "Weekly", 1, 7 * 24 * 60, 4440),
    ]),
    provider(
      "claudeAgent",
      [
        window("five_hour", "session", "Session", 0, 300, 150),
        window("seven_day", "weekly", "Weekly", 87, 7 * 24 * 60, 90),
      ],
      { resetCredits: { availableCount: 2 } },
    ),
    provider("opencode", [
      window("go_rolling", "session", "Go session", 12, 300, 150),
      window("go_weekly", "weekly", "Go weekly", 58, 7 * 24 * 60, 4440),
      window("go_monthly", "monthly", "Go monthly", 27, 30 * 24 * 60, 42000),
    ]),
    provider("antigravity", [
      window("gemini-5h", "session", "Gemini Session", 36, 300, 150),
      window("gemini-wk", "weekly", "Gemini Weekly", 43, 7 * 24 * 60, 4440),
      window("3p-5h", "session", "Claude and GPT Session", 23, 300, 150),
      window("3p-wk", "weekly", "Claude and GPT Weekly", 19, 7 * 24 * 60, 4440),
    ]),
  ];
}

function presentations(providers: readonly ServerProvider[] = defaultProviders()) {
  return new Map([
    [
      EnvironmentId.make("env-1"),
      {
        entry: { target: { label: "Laptop" } },
        serverConfig: { providers, usageLimitSources: [] },
      },
    ],
  ]) as never;
}

function ui(providers: readonly ServerProvider[] = defaultProviders()) {
  return (
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsageLimitsPooled presentations={presentations(providers)} now={now} />
    </RegistryContext.Provider>
  );
}

it("renders limits as a compact provider table with extra windows on sub-rows", async () => {
  await using screen = await render(ui());

  for (const heading of ["Provider", "Session", "Weekly"]) {
    await expect.element(screen.getByText(heading, { exact: true })).toBeVisible();
  }
  for (const name of ["Codex", "Claude", "OpenCode", "Antigravity"]) {
    await expect.element(screen.getByText(name, { exact: true })).toBeVisible();
  }

  await expect.element(screen.getByText("95%", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("13%", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("73%", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("↻ 29d 4h", { exact: true })).toBeVisible();

  const warning = screen.getByText("13%", { exact: true }).element();
  expect(warning.className).toContain("text-warning-foreground");
  expect(screen.getByText("95%", { exact: true }).element().className).not.toContain(
    "text-warning-foreground",
  );

  const extra = screen.getByText("Go monthly left", { exact: true }).element();
  expect(extra.closest("div")?.textContent).toContain("73%");
  await expect.element(screen.getByText("Go session left", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("Go weekly left", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("Gemini Session left", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("Gemini Weekly left", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByText("Claude and GPT Session left", { exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByText("Claude and GPT Weekly left", { exact: true }))
    .toBeVisible();

  await expect
    .element(
      screen
        .getByRole("img", { name: "Under pace: headroom left for the rest of the window" })
        .first(),
    )
    .toBeVisible();

  await expect
    .element(screen.getByText("Laptop · just now", { exact: true }).first())
    .toBeVisible();
  const bar = screen.getByRole("button", { name: /codex: 95% left/ });
  await expect.element(bar).toBeVisible();
  expect(bar.element().className).toContain("focus-visible:ring-2");
  expect(bar.element().style.gridColumn).toBe("1");
});

it("keeps a weekly-only window in the Weekly column with a Session placeholder", async () => {
  const weeklyOnly = provider("codex", [
    window("secondary", "weekly", "Weekly", 25, 7 * 24 * 60, 4440),
  ]);
  await using screen = await render(ui([weeklyOnly]));

  const section = screen.getByText("Codex", { exact: true }).element().closest("section")!;
  const rows = [...section.children].filter((child) => child.classList.contains("grid"));
  expect(rows).toHaveLength(1);
  const cells = [...rows[0]!.children];
  expect(cells).toHaveLength(3);
  expect(cells[0]?.textContent).toContain("Codex");
  expect(cells[1]?.textContent).toBe("");
  expect(cells[2]?.textContent).toContain("75%");
  expect(cells[2]?.textContent).toContain("left");
  expect(cells[2]?.textContent).not.toContain("Session");
  await expect.element(screen.getByRole("button", { name: /codex: 75% left/ })).toBeVisible();
});

it("puts a monthly-only window on a labelled sub-row instead of the Weekly column", async () => {
  const monthlyOnly = provider("cursor", [
    window("totalPercentUsed", "monthly", "Overall", 30, 30 * 24 * 60, 21600),
  ]);
  await using screen = await render(ui([monthlyOnly]));

  const section = screen.getByText("Grok Build", { exact: true }).element().closest("section")!;
  const rows = [...section.children].filter((child) => child.classList.contains("grid"));
  expect(rows).toHaveLength(2);
  const mainCells = [...rows[0]!.children];
  expect(mainCells).toHaveLength(3);
  expect(mainCells[1]?.textContent).toBe("");
  expect(mainCells[2]?.textContent).toBe("");
  const subCells = [...rows[1]!.children];
  expect(subCells).toHaveLength(2);
  expect(subCells[0]?.textContent).toBe("");
  expect(subCells[1]?.classList.contains("col-span-2")).toBe(true);
  expect(subCells[1]?.textContent).toContain("70%");
  expect(subCells[1]?.textContent).toContain("Overall left");
  await expect.element(screen.getByText("Overall left", { exact: true })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /cursor: 70% left/ })).toBeVisible();
});

it("opens the account popover and confirms resetting a credit from the new cell", async () => {
  state.consumeResetCredit.mockReset().mockResolvedValue(AsyncResult.success({ outcome: "reset" }));
  await using screen = await render(ui());

  const segment = screen.getByRole("button", { name: /claudeAgent: 13% left/ });
  await userEvent.click(segment);
  const useReset = page.getByRole("button", { name: "Use reset" });
  await expect.element(useReset).toBeVisible();

  await userEvent.click(useReset);
  await expect.element(page.getByText("Use a reset credit?")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Use credit" }));

  await vi.waitFor(() => expect(state.consumeResetCredit).toHaveBeenCalledOnce());
  expect(state.consumeResetCredit.mock.calls[0]?.[0]).toMatchObject({
    environmentId: "env-1",
    input: { instanceId: "claudeAgent" },
  });
  expect(screen.getByRole("status").element().textContent).toContain(
    "Reset applied. Your windows have cleared.",
  );
});

it("shows the latest synced environment and relative sync time across multiple environments", async () => {
  const older = new Date(now - 10 * 60_000).toISOString();
  const newer = new Date(now - 2 * 60_000).toISOString();
  const multiPresentations = new Map([
    [
      EnvironmentId.make("env-a"),
      {
        entry: { target: { label: "Laptop" } },
        serverConfig: {
          providers: [
            provider("codex", [window("primary", "session", "Session", 40, 300, 150)], {
              checkedAt: older,
              email: "dev@example.com",
            }),
          ],
          usageLimitSources: [],
        },
      },
    ],
    [
      EnvironmentId.make("env-b"),
      {
        entry: { target: { label: "Desktop" } },
        serverConfig: {
          providers: [
            provider("codex", [window("primary", "session", "Session", 15, 300, 150)], {
              checkedAt: newer,
              email: "dev@example.com",
            }),
          ],
          usageLimitSources: [],
        },
      },
    ],
  ]) as never;

  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsageLimitsPooled presentations={multiPresentations} now={now} />
    </RegistryContext.Provider>,
  );

  await expect.element(screen.getByText("85%", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("Desktop · 2m ago", { exact: true })).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: /85% left/ }));
  await expect.element(page.getByText("Laptop, Desktop", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Desktop", { exact: true })).toBeVisible();
  await expect.element(page.getByText(/2m ago/).nth(1)).toBeVisible();
});
