/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import type { UsageProviderKind, UsageSummaryInput } from "@t3tools/contracts/usage";
import { formatPercent } from "@t3tools/shared/usageFormat";
import type { ModelTotals } from "@t3tools/shared/usageMerge";
import { ChevronDownIcon } from "lucide-react";
import { useLocale } from "gt-react";

import { PROVIDER_ORDER, PROVIDER_PRESENTATION } from "../../../components/usage/usageProviders";
import { InlineButton } from "../../../components/ui/button";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "../../../components/ui/menu";
import { useOlderSettled } from "../settled";
import { useMissionHarnesses } from "../source";
import { ProviderMark } from "../ui";
import {
  computeAgentStats,
  isWorkKind,
  useHistory,
  WORK_KINDS,
  type AgentStats,
  type HistoryRow,
  type WorkKind,
} from "./history";
import "./usage.css";

function formatMedian(stats: AgentStats): string {
  if (stats.medianMs === null) return "Not reported";
  const seconds = Math.round(stats.medianMs / 1000);
  if (seconds < 3600)
    return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

function formatWins(stats: AgentStats): string {
  return stats.races === 0 ? "None yet" : `${stats.wins} of ${stats.races}`;
}

export function AgentsWorkFilter({
  value,
  onChange,
}: {
  readonly value: WorkKind;
  readonly onChange: (value: WorkKind) => void;
}) {
  return (
    <Menu>
      <MenuTrigger render={<InlineButton />} className="group/usage-work min-w-0 max-w-full">
        <span className="min-w-0 truncate">{value}</span>
        <ChevronDownIcon
          className="size-3.5 shrink-0 text-muted-foreground opacity-60 transition-opacity group-hover/usage-work:opacity-100 group-focus-visible/usage-work:opacity-100 group-data-popup-open/usage-work:opacity-100"
          aria-hidden
        />
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuRadioGroup
          value={value}
          onValueChange={(next) => {
            if (isWorkKind(next)) onChange(next);
          }}
        >
          {WORK_KINDS.map((kind) => (
            <MenuRadioItem key={kind} value={kind}>
              {kind}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

const PRESENTATIONS = PROVIDER_ORDER.map((kind) => ({ kind, ...PROVIDER_PRESENTATION[kind] }));

function cacheRatio(models: readonly ModelTotals[]): number | null {
  let cached = 0;
  let input = 0;
  for (const { tokens } of models) {
    cached += tokens.cachedInputTokens;
    input += tokens.cachedInputTokens + tokens.uncachedInputTokens + tokens.cacheCreationTokens;
  }
  return input > 0 ? cached / input : null;
}

export interface AgentsUsageProps {
  readonly range: UsageSummaryInput;
  readonly kind: WorkKind;
  readonly models: readonly ModelTotals[];
  readonly environments: readonly { readonly environmentId: string; readonly label: string }[];
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
}

export function AgentsUsage({
  range,
  kind,
  models,
  environments,
  hiddenProviders,
}: AgentsUsageProps) {
  const locale = useLocale();
  const harnesses = useMissionHarnesses();
  const settled = useOlderSettled();
  const history = useHistory(environments, range, kind);

  const driverByInstance = new Map<string, string>();
  const known = new Map<string, { label: string; enabled: boolean }>();
  for (const harness of harnesses) {
    if (!environments.some((entry) => entry.environmentId === harness.environmentId)) continue;
    driverByInstance.set(
      `${harness.environmentId}\0${harness.providerInstanceId}`,
      harness.driverKind,
    );
    const earlier = known.get(harness.driverKind);
    known.set(harness.driverKind, {
      label: earlier?.label ?? harness.label,
      enabled: (earlier?.enabled ?? false) || (harness.enabled && !harness.removed),
    });
  }
  const visible = [...known].flatMap(([driverKind, harness]) => {
    if (!harness.enabled) return [];
    const presentation = PRESENTATIONS.find((entry) => entry.driverKind === driverKind);
    if (presentation && hiddenProviders.has(presentation.kind)) return [];
    return [{ driverKind, harness, presentation }];
  });
  const visibleDrivers = new Set(visible.map(({ driverKind }) => driverKind));
  const rowsByDriver = new Map<string, HistoryRow[]>();
  const visibleRows: HistoryRow[] = [];
  for (const row of history.rows) {
    const driver =
      driverByInstance.get(`${row.thread.environmentId}\0${row.provider}`) ?? row.provider;
    let bucket = rowsByDriver.get(driver);
    if (bucket === undefined) {
      bucket = [];
      rowsByDriver.set(driver, bucket);
    }
    bucket.push(row);
    if (visibleDrivers.has(driver)) visibleRows.push(row);
  }
  const agents = visible
    .map((agent) => ({
      ...agent,
      stats: computeAgentStats(rowsByDriver.get(agent.driverKind) ?? [], history.judged),
      // Token totals are not split by thread, so they cannot follow the work filter.
      cache:
        kind === "All work" && agent.presentation
          ? cacheRatio(models.filter((model) => model.provider === agent.presentation?.kind))
          : null,
    }))
    .toSorted((left, right) => (right.stats?.runs ?? 0) - (left.stats?.runs ?? 0));
  const totalCache = kind === "All work" ? cacheRatio(models) : null;
  const total = computeAgentStats(visibleRows, history.judged);
  const mostRuns = agents[0]?.stats?.runs ?? 0;
  const reading = history.read < history.total;
  const pendingLabel = reading ? "Reading" : "Not reported";
  // A column nobody fills only adds noise.
  const showCache = totalCache !== null || agents.some((agent) => agent.cache !== null);
  const showRaces = (total?.races ?? 0) > 0;
  const statColumns = 3 + Number(showCache) + Number(showRaces);
  const percent = (value: number | null) =>
    value === null ? "Not reported" : formatPercent(value, undefined, locale);

  return (
    <>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-foreground">Totals</h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 py-1 md:grid-cols-5">
          {[
            [
              "Runs finished",
              total ? total.runs.toLocaleString(locale) : reading ? "Reading" : "0",
            ],
            ["Median time", total ? formatMedian(total) : pendingLabel],
            ["Tests run again", total?.reruns?.toLocaleString(locale) ?? pendingLabel],
            ...(showCache ? [["Cache reads", percent(totalCache)]] : []),
            ...(showRaces ? [["Races judged", String(total?.races)]] : []),
          ].map(([label, value]) => {
            const phase =
              value === "Reading" ? "loading" : value === "Not reported" ? "empty" : "ready";
            return (
              <div key={label} className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-base font-medium text-foreground tabular-nums">
                  <span key={phase} className="mission-usage-stat inline-block">
                    {value}
                  </span>
                </dd>
              </div>
            );
          })}
        </dl>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-foreground">Breakdown</h2>
          <span className="flex flex-wrap justify-end gap-x-3 text-xs text-muted-foreground tabular-nums">
            {reading ? (
              <span key="reading" className="mission-usage-status">
                {`Read ${history.read} of ${history.total} threads`}
              </span>
            ) : history.older > 0 ? (
              <span key="older" className="mission-usage-status">
                Newest {history.total} threads.{" "}
                <InlineButton onClick={history.readOlder}>
                  Read {history.older.toLocaleString(locale)} older
                </InlineButton>
              </span>
            ) : null}
            {history.failed > 0 ? (
              <span key="failed" className="mission-usage-status">
                {history.failed} could not be read.{" "}
                <InlineButton onClick={history.retryFailed}>Retry</InlineButton>
              </span>
            ) : null}
            {settled.unloaded > 0 ? (
              <span key="settled" className="mission-usage-status">
                {settled.unloaded.toLocaleString(locale)} settled threads not loaded.{" "}
                <InlineButton onClick={settled.more}>
                  <span
                    key={settled.loading ? "loading" : settled.failed ? "failed" : "idle"}
                    className="mission-usage-stat inline-block"
                  >
                    {settled.loading ? "Loading" : settled.failed ? "Retry" : "Load more"}
                  </span>
                </InlineButton>
              </span>
            ) : null}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-right text-xs whitespace-nowrap text-muted-foreground">
                <th className="py-2 pr-3 pl-2 text-left font-normal">#</th>
                <th className="w-full py-2 text-left font-normal">Agent</th>
                <th className="py-2 pl-6 font-normal">Runs finished</th>
                <th className="py-2 pl-6 font-normal">Median time</th>
                <th className="py-2 pl-6 font-normal">Tests run again</th>
                {showCache ? <th className="py-2 pl-6 font-normal">Cache reads</th> : null}
                {showRaces ? <th className="py-2 pr-2 pl-6 font-normal">Race wins</th> : null}
              </tr>
            </thead>
            <tbody>
              {agents.length === 0 ? (
                <tr>
                  <td colSpan={2 + statColumns} className="py-6 text-center text-muted-foreground">
                    No activity in this window.
                  </td>
                </tr>
              ) : (
                agents.map(({ driverKind, harness, presentation, stats, cache }, index) => {
                  const label = presentation?.label ?? harness.label;
                  return (
                    <tr
                      key={driverKind}
                      className="border-b border-border/50 text-right whitespace-nowrap text-muted-foreground tabular-nums transition-colors hover:bg-muted/50"
                    >
                      <td className="py-2.5 pr-3 pl-2 text-left text-xs">{index + 1}</td>
                      <td className="py-2.5 text-left">
                        <span className="flex min-w-0 items-center gap-2 text-foreground">
                          <ProviderMark driverKind={driverKind} label={label} size={16} />
                          {label}
                        </span>
                        {stats ? (
                          <span
                            className="mission-usage-bar mt-1.5 block h-0.5 rounded-full"
                            style={{
                              width: `${(stats.runs / mostRuns) * 13.5}rem`,
                              background: presentation?.color ?? "var(--muted-foreground)",
                            }}
                          />
                        ) : null}
                      </td>
                      {stats === null ? (
                        <td colSpan={statColumns} className="py-2.5 pr-2 pl-6">
                          <span
                            key={reading ? "loading" : "empty"}
                            className="mission-usage-cells inline-block"
                          >
                            {reading ? "Reading" : "No runs in this window"}
                          </span>
                        </td>
                      ) : (
                        <>
                          <td className="py-2.5 pl-6 text-foreground">
                            <span key="ready" className="mission-usage-cells inline-block">
                              {stats.runs.toLocaleString(locale)}
                            </span>
                          </td>
                          <td className="py-2.5 pl-6">
                            <span key="ready" className="mission-usage-cells inline-block">
                              {formatMedian(stats)}
                            </span>
                          </td>
                          <td className="py-2.5 pl-6">
                            <span key="ready" className="mission-usage-cells inline-block">
                              {stats.reruns?.toLocaleString(locale) ?? "Not reported"}
                            </span>
                          </td>
                          {showCache ? (
                            <td className="py-2.5 pl-6">
                              <span key="ready" className="mission-usage-cells inline-block">
                                {percent(cache)}
                              </span>
                            </td>
                          ) : null}
                          {showRaces ? (
                            <td className="py-2.5 pr-2 pl-6">
                              <span key="ready" className="mission-usage-cells inline-block">
                                {formatWins(stats)}
                              </span>
                            </td>
                          ) : null}
                        </>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          Counts come from your saved threads. Tests run again counts a test command repeated after
          it failed.{" "}
          {history.partial > 0
            ? `It leaves out ${history.partial} ${history.partial === 1 ? "thread" : "threads"} whose early commands are not loaded. `
            : ""}
          {kind === "All work" ? "" : "The work type is guessed from each thread title."}
        </p>
      </section>
    </>
  );
}
