import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type ServerProvider } from "@t3tools/contracts/server";
import {
  type ServerProviderUsageWindow,
  type UsageLimitSourceSnapshots,
} from "@t3tools/contracts/providerUsageLimits";
import {
  type LimitPace,
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import {
  normalizeProviderAccentColor,
  resolveProviderInstanceDisplayName,
} from "@t3tools/client-runtime/state/provider-instance-display";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { Link } from "@tanstack/react-router";
import { msg, part, plural, useGT, useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { minuteTick } from "@t3tools/client-runtime/clock";
import { localEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { commandCodeQuota } from "../../fork/magpieQuota";
import { useProjectFileQuery } from "../files/projectFilesQueryState";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { barColor } from "../usage/UsageLimits";
import { AccountChip } from "../usage/UsageLimitsPooled";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { readUsagePagePreferences, saveUsagePagePreferences } from "../usage/usagePagePreferences";
import { formatContextWindowCompactionMessage } from "./compaction.logic";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  nextPoolReset,
  poolSources,
  resolveThreadDetailsLimits,
  resolveThreadHttpQuotas,
} from "./ThreadDetailsUsage.logic";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

export interface ThreadDetailsUsageInput {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
}

export type UsageTone = "error" | "warning" | null;

function limitTone(left: number): UsageTone {
  if (left <= 10) return "error";
  if (left <= 20) return "warning";
  return null;
}

const limitGrid = "grid grid-cols-[minmax(0,0.85fr)_repeat(2,minmax(0,1fr))] items-center gap-x-2";

export function ThreadDetailsUsage({
  environmentId,
  providerInstanceId,
  model,
  sources,
  cwd,
}: Omit<ThreadDetailsUsageInput, "contextWindow"> & {
  readonly environmentId: EnvironmentId;
  readonly cwd: string | null;
}) {
  const gt = useGT();
  const providers = resolveProvidersForCwd(
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS,
    cwd,
  );
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const defaultUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const [override, setOverride] = useState<boolean | null>(null);
  const showUsed = override ?? defaultUsed;
  const m = useMessages();
  const entries = providers
    .filter(
      (p) => p.instanceId === providerInstanceId || (p.enabled && (p.installed || p.usageLimits)),
    )
    .sort(
      (a, b) =>
        Number(b.instanceId === providerInstanceId) - Number(a.instanceId === providerInstanceId),
    );
  if (!entries.length) return null;
  return (
    <ThreadDetailsSection
      headingId="thread-details-usage-heading"
      title={gt`Usage limits`}
      showHeading={false}
    >
      <div className="flex flex-col gap-2.5 px-2.5 py-1 text-2xs tabular-nums">
        <div className="flex items-center justify-between text-muted-foreground">
          <span className="font-semibold tracking-wider uppercase">{gt`Usage limits`}</span>
          <button
            type="button"
            onClick={() => setOverride(!showUsed)}
            className="rounded px-1 hover:bg-foreground/5 hover:text-foreground"
          >
            {showUsed ? gt`Used` : gt`Remaining`} ⇅
          </button>
        </div>
        <div className={cn(limitGrid, "text-muted-foreground")}>
          <span>{gt`Resets in`}</span>
          <span>{gt`Session`}</span>
          <span>{gt`Weekly`}</span>
        </div>
        {entries.map((provider) => {
          const id = provider.instanceId;
          const active = id === providerInstanceId;
          const name = resolveProviderInstanceDisplayName(provider);
          const color =
            normalizeProviderAccentColor(provider.accentColor) ?? barColor(provider.driver);
          const resolved = resolveThreadDetailsLimits(
            id,
            active ? model : null,
            providers,
            sources,
            now,
          );
          const quotas = resolveThreadHttpQuotas(id, sources);
          const own = resolved?.kind === "instance" ? resolved.limits : null;
          const notice = own ? limitsNotice(own, m) : null;
          const available =
            resolved?.kind === "pool" ||
            own?.needsUsageAccess ||
            (own && !notice && own.windows.length > 0) ||
            quotas.length > 0;
          return (
            <div key={id} className={limitGrid}>
              <div className="flex min-w-0 items-center gap-1 self-start" aria-label={name}>
                <ProviderInstanceIcon
                  driverKind={provider.driver}
                  displayName={name}
                  acpRegistryIconUrl={provider.iconUrl}
                  size="compact"
                  showBadge={false}
                />
                <span className="truncate">{name}</span>
                {active && (
                  <span
                    aria-label={gt`Active provider`}
                    className="size-1 shrink-0 rounded-full bg-info"
                  />
                )}
              </div>
              <div className="col-span-2 grid grid-cols-2 items-center gap-x-2 gap-y-2">
                {resolved?.kind === "pool" ? (
                  resolved.windows.map((window) => (
                    <PoolRow
                      color={color}
                      key={window.id}
                      window={window}
                      now={now}
                      showUsed={showUsed}
                    />
                  ))
                ) : own?.needsUsageAccess ? (
                  <div className="col-span-2 grid grid-cols-3">
                    <UsageAccessRow
                      environmentId={environmentId}
                      instanceId={id}
                      providers={providers}
                    />
                  </div>
                ) : (
                  !notice &&
                  own?.windows.map((window) => (
                    <LimitRow
                      color={color}
                      key={window.id}
                      window={window}
                      now={now}
                      showUsed={showUsed}
                    />
                  ))
                )}
                {quotas.map(({ key, accountLabel, window }) => (
                  <LimitRow
                    color={color}
                    key={key}
                    window={window}
                    now={now}
                    showUsed={showUsed}
                    accountLabel={accountLabel}
                  />
                ))}
                {!available &&
                  (provider.driver === "pi" && id === "pi" ? (
                    <PiLimits
                      color={color}
                      environmentId={environmentId}
                      now={now}
                      showUsed={showUsed}
                    />
                  ) : (
                    <Link
                      to="/usage"
                      aria-description={notice ?? undefined}
                      className="col-span-2 text-end text-muted-foreground hover:text-foreground"
                    >{gt`Unavailable`}</Link>
                  ))}
              </div>
            </div>
          );
        })}
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <span className="h-2 w-px bg-foreground/75" />
          {gt`Even pace`}
          <span className="ml-auto size-1 rounded-full bg-info" />
          {gt`Active provider`}
        </div>
      </div>
    </ThreadDetailsSection>
  );
}

function PiLimits({
  color,
  environmentId,
  now,
  showUsed,
}: {
  color: string;
  environmentId: EnvironmentId;
  now: number;
  showUsed: boolean;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const local = useAtomValue(localEnvironmentIdAtom) === environmentId;
  const file = useProjectFileQuery(
    environmentId,
    "~/.config/magpie",
    "~/.config/magpie/quotas.json",
    local,
  );
  const missingFile =
    file.isNotFile ||
    (file.error != null &&
      /enoent|not found|no such file|does not exist/i.test(String(file.error)));
  const refresh = useEffectEvent(() => {
    if (!document.hidden && !file.isPending && !missingFile) file.refresh();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Magpie refreshes its local quota cache outside T3.
  useEffect(
    () => (local && !missingFile ? minuteTick.subscribe(() => refresh()) : undefined),
    [local, missingFile],
  );
  const quota =
    local && file.data && !file.error ? commandCodeQuota(file.data.contents, now) : null;
  if (!quota)
    return (
      <Link
        to="/usage"
        className="col-span-2 text-end text-muted-foreground"
      >{gt`Unavailable`}</Link>
    );
  return (
    <>
      {quota.windows.map((window) => (
        <LimitRow
          color={color}
          key={window.id}
          window={window}
          now={now}
          showUsed={showUsed}
          accountLabel={[
            gt`Command Code · Magpie`,
            window.id === "Credits" ? quota.credits : null,
            new Date(quota.at).toLocaleString(locale),
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      ))}
    </>
  );
}

/** Limits that need T3 to read the agent's sign-in, which the user has not allowed yet. */
function UsageAccessRow({
  environmentId,
  instanceId,
  providers,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly providers: readonly ServerProvider[];
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  if (provider === undefined) return null;
  return (
    <>
      <div className="col-span-3 grid h-6 grid-cols-subgrid items-center px-2.5">
        <span className="text-muted-foreground">
          {gt({ context: "usage limits row label" })`Limits`}
        </span>
        <span className="col-span-2 text-end">
          {canAnswer ? (
            <Button size="micro" variant="outline" onClick={() => setOpen(true)}>
              {gt({ context: "allow reading an agent's usage limits" })`Set up`}
            </Button>
          ) : (
            <span className="text-muted-foreground">{gt`Unavailable`}</span>
          )}
        </span>
      </div>
      {open ? (
        <UsageAccessDialog
          prompts={[
            {
              environmentId,
              environmentLabel: "",
              instanceId,
              driver: provider.driver,
            },
          ]}
          onOpenChange={setOpen}
        />
      ) : null}
    </>
  );
}

export function useContextWindowLabel({ usage }: { readonly usage: ContextWindowSnapshot }) {
  const maxTokens = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const used =
    maxTokens !== null && usage.usedPercentage !== null
      ? Math.round(Math.max(0, Math.min(100, usage.usedPercentage)))
      : null;
  const threshold = usage.autoCompactThreshold ?? null;
  const { inputTokens = null, cachedInputTokens = null, outputTokens = null } = usage;
  const gt = useGT();
  const locale = useFormattingLocale();
  const usedTokens = formatContextWindowTokens(usage.usedTokens, locale);
  // NVDA splits browse mode lines at 100 characters, so the spoken details stay shorter than the tooltip.
  const description = [
    maxTokens !== null
      ? gt`${{ used: usedTokens }} of ${{ max: formatContextWindowTokens(maxTokens, locale) }} tokens`
      : null,
    inputTokens !== null
      ? gt`Input: ${{ tokens: formatContextWindowTokens(inputTokens, locale) }}`
      : null,
    inputTokens !== null && cachedInputTokens !== null && cachedInputTokens > 0
      ? gt({
          context: "input tokens read from the cache",
        })`Cached: ${{ tokens: formatContextWindowTokens(cachedInputTokens, locale) }}`
      : null,
    outputTokens !== null
      ? gt`Output: ${{ tokens: formatContextWindowTokens(outputTokens, locale) }}`
      : null,
    threshold !== null && threshold > 0
      ? gt({
          context: "token count at which the context is compacted automatically",
        })`Compacts at ${{ tokens: formatContextWindowTokens(threshold, locale) }}`
      : null,
  ].filter((detail) => detail !== null);
  const title =
    used !== null ? gt`Context: ${{ used }}% used` : gt`Context: ${{ usedTokens }} tokens used`;
  return [gt`Context window`, title, ...description].join(". ");
}

export function ContextWindowTooltip({ usage }: { readonly usage: ContextWindowSnapshot }) {
  const maxTokens = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const used =
    maxTokens !== null && usage.usedPercentage !== null
      ? Math.round(Math.max(0, Math.min(100, usage.usedPercentage)))
      : null;
  const threshold = usage.autoCompactThreshold ?? null;
  const { inputTokens = null, cachedInputTokens = null, outputTokens = null } = usage;
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const usedTokens = formatContextWindowTokens(usage.usedTokens, locale);
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-foreground">
        {used !== null
          ? gt`Context: ${{ used }}% used`
          : gt`Context: ${{ usedTokens }} tokens used`}
      </span>
      {maxTokens !== null ? (
        <span className="text-muted-foreground">
          {gt`${{ used: usage.usedTokens.toLocaleString(locale) }} of ${{ max: maxTokens.toLocaleString(locale) }} tokens`}
        </span>
      ) : null}
      {inputTokens !== null ? (
        <span className="text-muted-foreground">
          {cachedInputTokens !== null && cachedInputTokens > 0
            ? gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}, ${{ cached: cachedInputTokens.toLocaleString(locale) }} cached`
            : gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}`}
        </span>
      ) : null}
      {outputTokens !== null ? (
        <span className="text-muted-foreground">
          {gt`Output: ${{ tokens: outputTokens.toLocaleString(locale) }}`}
        </span>
      ) : null}
      {threshold !== null && threshold > 0 ? (
        <span className="text-muted-foreground">
          {formatContextWindowCompactionMessage(threshold, m, locale)}
        </span>
      ) : null}
    </div>
  );
}

function LimitRow({
  color,
  window,
  now,
  accountLabel,
  showUsed,
}: {
  readonly color: string;
  readonly showUsed: boolean;
  readonly window: ServerProviderUsageWindow;
  readonly now: number;
  readonly accountLabel?: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const left = remainingPercent(window);
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const pace = paceOf(window, now);
  const timeLeft = paceRemainingPercent(window, now);
  const resetsAt = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
  const details = [
    accountLabel || null,
    pace && timeLeft !== null
      ? `${m(PACE_LABEL[pace])} · ${gt`${{ timeLeft }}% of the window left`}`
      : null,
    window.resetsAt && resetsAt > now
      ? gt`Resets in ${{ duration: formatDuration(resetsAt - now, m) }} · ${{ time: formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m) }}`
      : null,
  ].filter((detail) => detail !== null);
  return (
    <UsageRow
      reset={resetsAt > now ? formatDuration(resetsAt - now, m) : null}
      label={window.label}
      windowKind={window.kind}
      barFillColor={color}
      fill={displayed}
      tone={limitTone(left)}
      tick={timeLeft === null ? null : usageLimitDisplayPercent(timeLeft, showUsed)}
      value={`${displayed}%`}
      ariaValue={showUsed ? gt`${{ used: displayed }}% used` : gt`${{ left }}% left`}
      description={details}
      opensUsage
      tooltip={
        <>
          <span className="text-foreground">
            {showUsed
              ? gt`${{ label: window.label }}: ${{ used: displayed }}% used`
              : gt`${{ label: window.label }}: ${{ left }}% left`}
          </span>
          {details.map((detail) => (
            <span key={detail} className="text-muted-foreground">
              {detail}
            </span>
          ))}
        </>
      }
    />
  );
}

function PoolRow({
  color,
  window,
  now,
  showUsed,
}: {
  readonly color: string;
  readonly showUsed: boolean;
  readonly window: LimitPoolWindow;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const left = window.remainingPercent;
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const accounts = window.columns.length;
  const reporting =
    window.kind === "weekly" && accounts > 1
      ? window.columns.filter((column) => column.window !== null)
      : [];
  const average = reporting.length
    ? Math.round(
        100 -
          reporting.reduce((sum, member) => sum + member.window.usedPercent, 0) / reporting.length,
      )
    : null;
  const from = poolSources(window);
  const sourceLabels = [...from.hubs, ...(from.signedIn ? [gt`Signed-in accounts`] : [])];
  const next = nextPoolReset(window, now);
  const resetsAt = next?.member.window.resetsAt;
  const reset =
    next && resetsAt
      ? {
          duration: formatDuration(next.at - now, m),
          time: formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m),
        }
      : null;
  const details = [
    window.pace ? m(PACE_LABEL[window.pace]) : null,
    next && reset
      ? accounts > 1
        ? gt`+${{ percent: next.restoresPercent }}% in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
        : gt`Resets in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
      : null,
    sourceLabels.length > 0 ? gt`From ${{ sources: sourceLabels.join(", ") }}` : null,
  ].filter((detail) => detail !== null);
  return (
    <>
      <UsageRow
        reset={reset?.duration ?? null}
        label={window.label}
        windowKind={window.kind}
        barFillColor={color}
        fill={displayed}
        tone={limitTone(left)}
        tick={
          window.paceRemainingPercent === null
            ? null
            : usageLimitDisplayPercent(window.paceRemainingPercent, showUsed)
        }
        value={`${displayed}%`}
        ariaValue={showUsed ? gt`${{ used: displayed }}% used` : gt`${{ left }}% left`}
        description={details}
        opensUsage
        tooltip={
          <>
            <span className="text-foreground">
              {showUsed
                ? accounts > 1
                  ? gt`${{ label: window.label }}: ${{ used: displayed }}% used across ${{ accounts }} accounts`
                  : gt`${{ label: window.label }}: ${{ used: displayed }}% used`
                : accounts > 1
                  ? gt`${{ label: window.label }}: ${{ left }}% left across ${{ accounts }} accounts`
                  : gt`${{ label: window.label }}: ${{ left }}% left`}
            </span>
            {details.map((detail) => (
              <span key={detail} className="text-muted-foreground">
                {detail}
              </span>
            ))}
          </>
        }
      />
      {average !== null ? (
        <details className="col-span-2 min-w-0">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            {gt`${plural({ count: accounts }, { one: part`${{ count: accounts }} account`, other: part`${{ count: accounts }} accounts` })}`}
          </summary>
          <div className="mt-1 grid grid-cols-2 items-center gap-2">
            <span>{gt`Average`}</span>
            <span className="text-end">{usageLimitDisplayPercent(average, showUsed)}%</span>
            {reporting.map(({ account, window: reading }) => (
              <div key={account.key} className="col-span-2 grid grid-cols-subgrid items-center">
                <span className="flex min-w-0 items-center gap-1">
                  {account.email ? <AccountChip email={account.email} /> : null}
                  <span className="truncate">
                    {account.displayName ?? account.sourceLabel ?? account.driver}
                  </span>
                </span>
                <LimitRow
                  color={normalizeProviderAccentColor(account.accentColor) ?? color}
                  window={reading}
                  now={now}
                  showUsed={showUsed}
                  accountLabel={account.displayName ?? account.sourceLabel ?? account.driver}
                />
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
}

/** One label, hairline, and value row; the whole row opens the details tooltip. With `opensUsage` it links to the usage page. */
export function UsageRow({
  label,
  fill,
  barFillColor,
  tone,
  tick = null,
  value,
  ariaValue = value,
  description = [],
  tooltip,
  muted = false,
  opensUsage = false,
  reset,
  windowKind,
}: {
  readonly label: string;
  /** Bar fill from 0 to 100. Null hides the bar. */
  readonly barFillColor?: string;
  readonly fill: number | null;
  readonly tone: UsageTone;
  /** A marker on the bar, from 0 to 100. */
  readonly tick?: number | null;
  readonly value: string;
  readonly ariaValue?: string;
  /** Tooltip details a screen reader reads after the value, as part of the row's name. */
  readonly description?: readonly string[];
  readonly tooltip: ReactNode;
  readonly muted?: boolean;
  readonly opensUsage?: boolean;
  readonly reset?: string | null;
  readonly windowKind?: ServerProviderUsageWindow["kind"];
}) {
  const gt = useGT();
  const paired = windowKind === "weekly" || windowKind === "session";
  const family = !paired ? label : label.includes(" · ") ? label.split(" · ")[0] : null;
  const rowProps = {
    "aria-label": [gt`${{ label }}: ${{ value: ariaValue }}`, ...description].join(". "),
    className: cn(
      reset !== undefined
        ? "grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1.5 gap-y-0.5 rounded hover:bg-foreground/5"
        : "col-span-3 grid h-6 grid-cols-subgrid items-center rounded-lg px-2.5 outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]",
      windowKind === "session" && "col-start-1",
      windowKind === "weekly" && "col-start-2",
      windowKind && !paired && "col-span-2",
      opensUsage
        ? "group cursor-pointer active:bg-black/[0.06] dark:active:bg-white/[0.12]"
        : "cursor-default",
    ),
  };
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          opensUsage ? (
            <Link
              to="/usage"
              onClick={() =>
                saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" })
              }
              {...rowProps}
            />
          ) : (
            // Without a role, NVDA browse mode ignores the label and reads the visible text.
            <div role="img" tabIndex={0} {...rowProps} />
          )
        }
      >
        {reset === undefined && (
          <span className="max-w-28 truncate text-muted-foreground group-hover:text-foreground">
            {label}
          </span>
        )}
        {fill !== null ? (
          <span
            className={cn(
              "relative h-[3px] rounded-full forced-colors:outline",
              barFillColor ? "bg-muted" : "bg-muted-foreground/30 dark:bg-muted-foreground/20",
            )}
          >
            {fill > 0 ? (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  "forced-colors:bg-[Highlight]",
                  barFillColor
                    ? "bg-(--limit-color) opacity-35 forced-colors:opacity-100"
                    : tone === "error"
                      ? "bg-error"
                      : tone === "warning"
                        ? "bg-warning"
                        : muted
                          ? "bg-muted-foreground"
                          : reset !== undefined
                            ? "bg-info"
                            : "bg-foreground/80",
                )}
                style={
                  {
                    width: `max(${fill}%, 6px)`,
                    "--limit-color": barFillColor,
                  } as React.CSSProperties
                }
              />
            ) : null}
            {tick !== null ? (
              <span
                aria-hidden
                className="absolute -top-[3px] h-[9px] w-px -translate-x-1/2 bg-foreground/75"
                style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
              />
            ) : null}
          </span>
        ) : null}
        <span
          className={cn(
            // Text-only rows span the bar column so they never widen the shared value column.
            "text-end font-medium whitespace-nowrap tabular-nums",
            fill === null && "col-span-2",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : fill === null
                  ? "text-muted-foreground"
                  : "text-foreground/80",
          )}
        >
          {value}
        </span>
        {reset !== undefined && (
          <span className="col-span-2 flex min-w-0 justify-end gap-1 text-muted-foreground">
            {family && <span className="mr-auto truncate">{family}</span>}
            <span className="shrink-0">{reset ?? " "}</span>
          </span>
        )}
      </TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup side="left" sideOffset={16} describesTrigger={description.length === 0}>
        <div className="flex flex-col gap-0.5">
          {tooltip}
          {opensUsage ? <span className="text-muted-foreground">{gt`Open usage`}</span> : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
