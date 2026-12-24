/* oxlint-disable t3code/no-untranslated-copy -- personal fork UI avoids touching upstream locale catalogs */
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { ChevronDownIcon, GlobeIcon } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { canOpenLinksInApp, resolveLinkTarget } from "../browser/browserLinkTarget";
import { useOpenLink } from "../browser/useOpenLink";
import { resolveExternalWebLinkHref } from "../components/chat/externalLinkContextMenu";
import { isElectron } from "../env";
import { useClientSettings } from "../hooks/useSettings";

export interface ForkWebSource {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly snippet?: string;
  readonly favicon?: string;
}

export interface ForkWebSearchData {
  readonly status: "searching" | "done";
  readonly query: string | null;
  readonly sources: readonly ForkWebSource[];
}

const COLUMNS = 4;
const STACK_LIMIT = 4;
const RING_RADIUS = 11;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const MONOGRAM_TONES = ["blue", "cyan", "green", "amber", "purple", "red"] as const;

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function siteName(url: string): string {
  const parts = hostOf(url).split(".");
  return parts.length > 1 ? (parts[parts.length - 2] ?? parts[0] ?? url) : (parts[0] ?? url);
}

const MD_LINK_RE = /\[([^\]\n]{1,160})\]\((https?:\/\/[^\s)]+)\)/g;
const URL_RE = /https?:\/\/[^\s"'<>)\]]+/g;

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    !host.includes(".") ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".ts.net") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  if (host.includes(":")) {
    if (
      host === "::1" ||
      host === "::" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:")
    ) {
      return true;
    }
  }
  return false;
}

function faviconUrlFor(url: string, explicit?: string): string | null {
  if (explicit) return explicit;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (isPrivateOrLocalHost(parsed.hostname)) return null;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(parsed.hostname)}&sz=32`;
  } catch {
    return null;
  }
}

function pushUniqueSource(
  list: ForkWebSource[],
  seen: Set<string>,
  rawUrl: string,
  rawTitle?: string | null,
  rawSnippet?: string | null,
) {
  const safeHref = resolveExternalWebLinkHref(rawUrl.trim());
  if (!safeHref) return;
  const key = safeHref.replace(/\/+$/, "").toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  const title = rawTitle?.trim() || hostOf(safeHref);
  const snippet = rawSnippet?.trim();
  list.push({
    id: `${list.length}-${key}`,
    title,
    url: safeHref,
    ...(snippet ? { snippet } : {}),
  });
}

function extractSourcesFromUnknown(
  value: unknown,
  list: ForkWebSource[],
  seen: Set<string>,
  depth = 0,
) {
  if (depth > 4 || value === null || value === undefined || list.length >= 24) return;
  if (typeof value === "string") {
    // Try JSON parse first
    const trimmed = value.trim();
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        extractSourcesFromUnknown(JSON.parse(trimmed), list, seen, depth + 1);
        if (list.length > 0) return;
      } catch {
        // Fall through to markdown/URL extraction
      }
    }
    // Extract markdown links [Title](https://...)
    for (const match of value.matchAll(MD_LINK_RE)) {
      const title = match[1];
      const url = match[2];
      if (url) pushUniqueSource(list, seen, url, title);
    }
    // Extract any remaining bare URLs if few markdown links were found
    if (list.length < 2) {
      for (const match of value.matchAll(URL_RE)) {
        const cleaned = match[0].replace(/[.,;:!?]+$/, "");
        pushUniqueSource(list, seen, cleaned);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      extractSourcesFromUnknown(entry, list, seen, depth + 1);
    }
    return;
  }
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (
      typeof rec.url === "string" ||
      typeof rec.href === "string" ||
      typeof rec.link === "string"
    ) {
      const url = (rec.url ?? rec.href ?? rec.link) as string;
      const title =
        typeof rec.title === "string"
          ? rec.title
          : typeof rec.name === "string"
            ? rec.name
            : undefined;
      const snippet =
        typeof rec.snippet === "string"
          ? rec.snippet
          : typeof rec.description === "string"
            ? rec.description
            : typeof rec.content === "string"
              ? rec.content.slice(0, 180)
              : undefined;
      pushUniqueSource(list, seen, url, title, snippet);
    }
    for (const key of ["results", "items", "sources", "citations", "data", "content", "text"]) {
      if (key in rec) {
        extractSourcesFromUnknown(rec[key], list, seen, depth + 1);
      }
    }
  }
}

export function extractWebSearchData(
  item: OrchestrationV2TurnItem | undefined,
): ForkWebSearchData | null {
  if (!item) return null;

  if (item.type === "web_search") {
    const sources: ForkWebSource[] = [];
    const seen = new Set<string>();
    for (const res of item.results ?? []) {
      if (res.url) {
        pushUniqueSource(sources, seen, res.url, res.title, res.snippet);
      }
    }
    return {
      status: item.status === "running" ? "searching" : "done",
      query: item.patterns?.[0]?.trim() || null,
      sources,
    };
  }

  if (item.type === "dynamic_tool") {
    const toolName = item.toolName ?? "";
    const isWebSearchTool = /(?:^|[_:/-])(web_?search|search_?web)(?:$|[_:/-])/i.test(toolName);
    if (!isWebSearchTool) return null;

    let query: string | null = null;
    if (item.input && typeof item.input === "object") {
      const rec = item.input as Record<string, unknown>;
      for (const k of ["query", "q", "search_query", "prompt"]) {
        const v = rec[k];
        if (typeof v === "string" && v.trim()) {
          query = v.trim();
          break;
        }
      }
    }

    const sources: ForkWebSource[] = [];
    const seen = new Set<string>();
    extractSourcesFromUnknown(item.output, sources, seen);

    return {
      status: item.status === "running" ? "searching" : "done",
      query,
      sources,
    };
  }

  return null;
}

function DomainFavicon({
  url,
  explicitFavicon,
  stacked = false,
}: {
  readonly url: string;
  readonly explicitFavicon?: string | undefined;
  readonly stacked?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = faviconUrlFor(url, explicitFavicon);
  const failed = src !== null && failedSrc === src;
  const host = hostOf(url);
  const letter = (siteName(url)[0] ?? host[0] ?? "?").toUpperCase();
  const tone = MONOGRAM_TONES[hashString(host) % MONOGRAM_TONES.length] ?? "blue";

  if (!src || failed) {
    return (
      <span
        data-fork-ws-monogram={tone}
        className={
          stacked
            ? "inline-flex size-4 shrink-0 items-center justify-center rounded-full font-mono text-3xs font-semibold"
            : "inline-flex size-4 shrink-0 items-center justify-center rounded-sm font-mono text-3xs font-semibold"
        }
      >
        {letter}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      width={16}
      height={16}
      loading="lazy"
      decoding="async"
      onError={() => setFailedSrc(src)}
      className={
        stacked
          ? "size-4 shrink-0 rounded-full object-cover"
          : "size-4 shrink-0 rounded-sm object-cover"
      }
    />
  );
}

export function ForkWebSearch({
  data,
  threadRef,
}: {
  readonly data: ForkWebSearchData;
  readonly threadRef: ScopedThreadRef | null;
}) {
  const searching = data.status === "searching";
  const [open, setOpen] = useState(searching);
  const [expandedAll, setExpandedAll] = useState(false);

  const openLink = useOpenLink(threadRef);
  const linkTargetPreference = useClientSettings((settings) => settings.browserLinkTarget);

  const count = data.sources.length;
  const ringProgress = searching ? Math.min(0.92, count === 0 ? 0.28 : 1 - 0.7 ** count) : 1;
  const ringOffset = RING_CIRCUMFERENCE * (1 - ringProgress);

  const label = searching
    ? data.query
      ? `Searching "${data.query}"`
      : "Searching the web"
    : count > 0
      ? `Searched ${count} ${count === 1 ? "site" : "sites"}`
      : data.query
        ? `Searched "${data.query}"`
        : "Searched the web";

  const hasOverflow = !expandedAll && count >= COLUMNS;
  const shown = hasOverflow ? data.sources.slice(0, COLUMNS - 1) : data.sources;
  const hidden = hasOverflow ? data.sources.slice(COLUMNS - 1) : [];
  const skeletonCount = searching && !hasOverflow ? Math.max(0, COLUMNS - count) : 0;
  const hasGridContent = count > 0 || skeletonCount > 0;

  const handleCardClick = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (!threadRef) return;
    if (
      resolveLinkTarget({
        url: href,
        event,
        preference: linkTargetPreference,
        canOpenInApp: canOpenLinksInApp(threadRef),
      }) !== "app" &&
      !(isElectron && event.altKey)
    ) {
      return;
    }
    event.preventDefault();
    void openLink(href, { event });
  };

  return (
    <div
      data-fork-web-search="true"
      data-status={data.status}
      data-open={open ? "true" : "false"}
      className="my-1 flex w-full flex-col"
    >
      {/* Compact Pill Trigger */}
      <button
        type="button"
        disabled={!hasGridContent}
        data-fork-ws-trigger="true"
        aria-expanded={open}
        onClick={() => hasGridContent && setOpen((prev) => !prev)}
        className="group/ws inline-flex h-9 w-fit max-w-full cursor-pointer items-center gap-2 rounded-full pl-1.5 pr-3 text-left text-xs transition-colors disabled:cursor-default"
      >
        {/* Globe Tile + Progress Ring */}
        <span
          data-fork-ws-globe="true"
          className="relative flex size-6 shrink-0 items-center justify-center rounded-full"
        >
          {searching ? (
            <svg
              viewBox="0 0 26 26"
              className="pointer-events-none absolute inset-0 size-6 -rotate-90"
              aria-hidden
            >
              <circle
                cx="13"
                cy="13"
                r={RING_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                className="opacity-20"
              />
              <circle
                cx="13"
                cy="13"
                r={RING_RADIUS}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={ringOffset}
                data-fork-ws-ring="true"
                className="transition-[stroke-dashoffset] duration-300"
              />
            </svg>
          ) : null}
          <GlobeIcon className="size-3.5" aria-hidden />
        </span>

        {/* Label + Query */}
        <span className="min-w-0 truncate font-medium text-foreground/95">{label}</span>

        {/* Overlapping Favicon Stack (spreads gently on hover via CSS) */}
        {count > 0 ? (
          <span data-fork-ws-stack="true" className="flex shrink-0 items-center pl-0.5">
            {data.sources.slice(0, STACK_LIMIT).map((src) => (
              <span
                key={src.id}
                data-fork-ws-stack-item="true"
                className="flex size-5 items-center justify-center rounded-full"
              >
                <DomainFavicon url={src.url} explicitFavicon={src.favicon} stacked />
              </span>
            ))}
          </span>
        ) : null}

        {hasGridContent ? (
          <ChevronDownIcon
            aria-hidden
            className={`size-3.5 shrink-0 text-muted-foreground [[data-panel-animations=true]_&]:motion-safe:transition-transform [[data-panel-animations=true]_&]:motion-safe:duration-(--panel-animation-duration) ${
              open ? "rotate-180" : ""
            }`}
          />
        ) : null}
      </button>

      {/* Collapsible 4-Column Source Card Grid */}
      {hasGridContent ? (
        <div
          data-fork-ws-body={open ? "open" : "closed"}
          inert={!open}
          className="grid [[data-panel-animations=true]_&]:motion-safe:transition-[grid-template-rows,opacity] [[data-panel-animations=true]_&]:motion-safe:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:motion-safe:ease-out"
          style={{
            gridTemplateRows: open ? "1fr" : "0fr",
            opacity: open ? 1 : 0,
          }}
        >
          <div className="min-h-0 overflow-hidden">
            {data.query && !searching ? (
              <div className="mt-1.5 px-1 text-2xs text-muted-foreground">
                Query: <span className="font-mono text-foreground/80">{data.query}</span>
              </div>
            ) : null}

            <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {shown.map((src) => (
                <li key={src.id} className="min-w-0">
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => handleCardClick(e, src.url)}
                    data-fork-ws-card="true"
                    className="flex h-full min-h-22 flex-col justify-between gap-1.5 rounded-lg p-2.5 text-left transition-colors"
                  >
                    <div className="flex items-center gap-1.5">
                      <DomainFavicon url={src.url} explicitFavicon={src.favicon} />
                      <span className="truncate text-2xs font-medium text-muted-foreground">
                        {siteName(src.url)}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="line-clamp-2 text-xs font-medium leading-snug text-foreground/95">
                        {src.title}
                      </span>
                      {src.snippet ? (
                        <span className="line-clamp-2 text-2xs leading-snug text-muted-foreground">
                          {src.snippet}
                        </span>
                      ) : null}
                    </div>
                  </a>
                </li>
              ))}

              {/* +N More Overflow Card */}
              {hasOverflow ? (
                <li className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setExpandedAll(true)}
                    data-fork-ws-card="more"
                    className="flex h-full min-h-22 w-full cursor-pointer flex-col justify-between gap-2 rounded-lg p-2.5 text-left transition-colors"
                  >
                    <span data-fork-ws-stack="true" className="flex items-center">
                      {hidden.slice(0, STACK_LIMIT).map((src) => (
                        <span
                          key={src.id}
                          data-fork-ws-stack-item="true"
                          className="flex size-5 items-center justify-center rounded-full"
                        >
                          <DomainFavicon url={src.url} explicitFavicon={src.favicon} stacked />
                        </span>
                      ))}
                    </span>
                    <div className="flex flex-col">
                      <span className="text-xs font-medium text-foreground">
                        +{hidden.length} more
                      </span>
                      <span className="text-2xs text-muted-foreground">Show all sources</span>
                    </div>
                  </button>
                </li>
              ) : null}

              {/* Searching Skeletons */}
              {Array.from({ length: skeletonCount }).map((_, idx) => (
                <li key={`skel-${String(idx)}`} className="min-w-0">
                  <div
                    data-fork-ws-card="skeleton"
                    className="flex h-full min-h-22 flex-col justify-between gap-2 rounded-lg p-2.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="size-4 rounded-sm bg-foreground/10" />
                      <span className="h-2.5 w-14 rounded-sm bg-foreground/10" />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <span className="h-2.5 w-full rounded-sm bg-foreground/10" />
                      <span className="h-2.5 w-2/3 rounded-sm bg-foreground/8" />
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {expandedAll && count >= COLUMNS ? (
              <div className="mt-1.5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setExpandedAll(false)}
                  className="cursor-pointer rounded-md px-2 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-foreground/6 hover:text-foreground"
                >
                  Show less
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
