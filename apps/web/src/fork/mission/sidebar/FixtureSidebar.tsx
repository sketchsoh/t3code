/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { PullRequestGlyph } from "../../../components/pullRequest/pullRequestIcons";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, Fragment } from "react";
import {
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Plus,
  History,
  Pin,
  Folder,
  CircleHelp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Settings,
  CircleDot,
  ChartNoAxesColumn,
  Check,
  Clock,
} from "lucide-react";
import { T3Wordmark } from "../../../components/T3Wordmark";
import { missionFixtureHref, type MissionFixtureSurface } from "../fixture";
import { agoLabel, type MissionFamily } from "../model";
import { isMistActive, maskMistText } from "../mist";
import {
  useMissionActions,
  useMissionFamilies,
  useMissionHarnesses,
  useMissionThreads,
  useMissionNow,
} from "../source";
import { useMissionStore } from "../stores";
import { MissionIcon, ProviderMark } from "../ui";
import { MissionSidebarButton } from "./MissionSidebarButton";
import { MissionMembers, familyProgress } from "./MissionFamilyRows";
import t3 from "./t3.webp";

export function FixtureSidebar({
  surface,
  threadKey,
}: {
  surface: MissionFixtureSurface;
  threadKey: string | null;
}) {
  const [space, setSpace] = useState("recent");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [hidden, setHidden] = useState(false);
  const [query, setQuery] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const lastOpenRef = useRef<string | null>(null);
  const navigate = useNavigate();
  const threads = useMissionThreads();
  const families = useMissionFamilies();
  const harnesses = useMissionHarnesses();
  const blindByRace = useMissionStore((s) => s.race.blindByRace);
  const actions = useMissionActions();
  const now = useMissionNow();
  const raceId = useMissionStore((s) => s.race.raceId);
  const openFamilyKey =
    surface === "race"
      ? (families.find((f) => f.kind === "race" && f.raceId === raceId)?.lead ?? null)
      : surface === "thread" && threadKey !== null
        ? (families.find((f) => f.members.includes(threadKey))?.lead ?? null)
        : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the open family row into view when the active family changes
  useEffect(() => {
    if (!openFamilyKey || openFamilyKey === lastOpenRef.current) {
      lastOpenRef.current = openFamilyKey;
      return;
    }
    lastOpenRef.current = openFamilyKey;
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !active) return;
    const row = active.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    if (row.top < box.top + 30 || row.bottom > box.bottom - 210) {
      list.scrollTop += row.top - box.top - box.height * 0.3;
    }
  }, [openFamilyKey]);
  const need = families.filter((f) => f.bucket === "you").length;
  const overview = () => void navigate({ href: missionFixtureHref({ surface: "overview" }) });
  const filter = (bucket: "you" | "set") => {
    useMissionStore.getState().setStatusFilter(bucket);
    overview();
  };
  const rows = families.filter(
    (f) => f.bucket !== "set" && f.title.toLowerCase().includes(query.toLowerCase()),
  );
  function group(label: string, icon: string, items: readonly MissionFamily[]) {
    if (!items.length) return null;
    const closed = collapsed.includes(label);
    return (
      <Fragment key={label}>
        <button
          type="button"
          className={`sb-group ${icon === "circle-help" ? "text-warning-foreground" : "text-sidebar-muted-foreground"}`}
          aria-expanded={!closed}
          onClick={() =>
            setCollapsed(closed ? collapsed.filter((c) => c !== label) : [...collapsed, label])
          }
        >
          <MissionIcon name={icon} />
          {label}
          <span className="text-sidebar-muted-foreground">{items.length}</span>
          <ChevronDown className="sb-chevron" data-closed={closed ? "" : undefined} />
        </button>
        <div
          className="sb-group-collapse"
          data-open={!closed ? "" : undefined}
          aria-hidden={closed || undefined}
          inert={closed || undefined}
        >
          <div className="sb-group-collapse-inner">
            {items.map((f) => {
              const t = threads.get(f.lead);
              if (!t) return null;
              const race = f.kind === "race";
              const raceRuns = race ? f.members.flatMap((key) => threads.get(key) ?? []) : [];
              const mist = race && isMistActive(f.raceId, raceRuns, blindByRace);
              const rowTitle = mist ? maskMistText(f.title, raceRuns, harnesses) : f.title;
              const open =
                surface === "race"
                  ? race && raceId === f.raceId
                  : surface === "thread" && threadKey !== null && f.members.includes(threadKey);
              const status = f.bucket === "you" || f.bucket === "run";
              const go = () =>
                race && f.raceId ? void actions.openRace(f.raceId) : void actions.open(f.lead);
              return (
                <Fragment key={f.lead}>
                  <div className="fork-sidebar-row sb-row">
                    <button
                      type="button"
                      aria-current={open && (race || threadKey === t.key) ? "true" : undefined}
                      onClick={go}
                    >
                      <span className="flex items-center gap-1.5 h-5">
                        <span className="grid size-5 shrink-0 place-items-center">
                          {t.project?.id === "t3code" ? (
                            <img src={t3} alt="" className="size-5 rounded-[25%]" />
                          ) : (
                            <span className="sb-project" data-project={t.project?.id}>
                              {t.project?.name[0]}
                            </span>
                          )}
                        </span>
                        <span className="truncate text-sm font-medium">{rowTitle}</span>
                        <span
                          className={`ms-auto shrink-0 text-xs tabular-nums ${status ? "font-medium mission-tone-" + f.statusTone : "text-muted-foreground"}`}
                        >
                          {status ? (
                            f.statusLabel
                          ) : (
                            <>
                              {t.unread && <i className="mission-dotn" />}
                              {agoLabel(t.since, now)}
                            </>
                          )}
                        </span>
                      </span>
                      <span className="mt-0.5 flex h-4 items-center gap-1.5 text-secondary-label text-xs">
                        <MissionIcon
                          name={
                            race
                              ? "trophy"
                              : f.members.length > 1
                                ? "network"
                                : (t.environmentIcon ?? "monitor")
                          }
                          className="text-icon-muted"
                        />
                        <span className="truncate">
                          {f.members.length > 1 ? familyProgress(f, threads) : t.branch}
                        </span>
                        <span className="ms-auto flex">
                          {mist ? null : (
                            <ProviderMark
                              driverKind={t.driverKind}
                              label={t.driverKind}
                              size={14}
                            />
                          )}
                        </span>
                      </span>
                    </button>
                    <span className="fork-sidebar-row-actions absolute right-2 top-1.5 flex rounded-full bg-sidebar">
                      <button
                        type="button"
                        aria-label="Snooze thread"
                        onClick={() => {
                          const date = new Date(now);
                          date.setHours(3, 0, 0, 0);
                          if (+date <= now) date.setDate(date.getDate() + 1);
                          void actions.snooze([t.key], date.toISOString());
                        }}
                      >
                        <Clock />
                      </button>
                      <button
                        type="button"
                        aria-label="Settle thread"
                        onClick={() => void actions.settle(f.members)}
                      >
                        <Check />
                      </button>
                    </span>
                  </div>
                  {f.members.length > 1 && (
                    <div
                      className="sb-kids-collapse"
                      data-open={open ? "" : undefined}
                      aria-hidden={!open || undefined}
                      inert={!open || undefined}
                    >
                      <div className="sb-kids-collapse-inner">
                        <MissionMembers
                          family={f}
                          activeKey={surface === "thread" ? threadKey : null}
                        />
                      </div>
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>
        </div>
      </Fragment>
    );
  }
  if (hidden)
    return (
      <button type="button" aria-label="Show sidebar" onClick={() => setHidden(false)}>
        <PanelLeftOpen />
      </button>
    );
  return (
    <aside className="sb-shell text-sidebar-foreground" data-slot="sidebar-wrapper">
      <div className="sb-glass bg-sidebar surface-grain" data-slot="sidebar-inner">
        <div className="sb-brand">
          <button type="button" aria-label="Hide sidebar" onClick={() => setHidden(true)}>
            <PanelLeftClose />
            <span className="sr-only">Toggle Sidebar</span>
          </button>
          <T3Wordmark aria-label="T3" className="h-[1cap] w-auto" />
          <span>Code</span>
        </div>
        <div className="sb-top">
          <div className="flex h-8 items-center text-sm font-medium">
            <div className="sb-search">
              <Search className="shrink-0 size-4 text-icon-muted" />
              <input
                aria-label="Search threads"
                placeholder="Search"
                className="min-w-0 flex-1"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="flex items-center gap-1 pr-2.5 leading-5"
              onClick={() => void navigate({ to: "/" })}
            >
              <Plus className="size-3.5 text-muted-foreground" />
              New
            </button>
          </div>
          <MissionSidebarButton
            fixtureCurrent={surface === "overview"}
            onFixtureClick={() =>
              surface === "overview" && threadKey ? void actions.open(threadKey) : overview()
            }
          />
          <div className="sb-tabs" role="tablist" aria-label="Sidebar views">
            {(
              [
                ["recent", History],
                ["pinned", Pin],
                ["projects", Folder],
              ] as const
            ).map(([id, Icon]) => (
              <button
                type="button"
                role="tab"
                key={id}
                aria-selected={space === id}
                onClick={() => setSpace(id)}
              >
                <Icon />
                {id}
              </button>
            ))}
          </div>
          <div className="sb-sort">
            <button type="button" className="text-warning-foreground" onClick={() => filter("you")}>
              <CircleHelp />
              Needs you <span className="tabular-nums">{need}</span>
            </button>
            <button type="button" className="text-sidebar-muted-foreground" onClick={overview}>
              <span>By status</span>
              <ArrowUpDown />
            </button>
          </div>
        </div>
        <div className="sb-list" ref={listRef}>
          <div key={space} className="sb-list-body">
            {space === "projects" ? (
              Array.from(new Set(rows.map((f) => threads.get(f.lead)?.project?.name))).map((name) =>
                group(
                  name ?? "Not reported",
                  "folder",
                  rows.filter((f) => threads.get(f.lead)?.project?.name === name),
                ),
              )
            ) : space === "pinned" ? (
              group(
                "Pinned",
                "pin",
                rows.filter((f) => threads.get(f.lead)?.pinned),
              )
            ) : (
              <>
                {group(
                  "Needs you",
                  "circle-help",
                  rows.filter((f) => f.bucket === "you"),
                )}
                {group(
                  "Recently finished",
                  "history",
                  rows.filter((f) => f.bucket === "res"),
                )}
                {group(
                  "Working",
                  "circle-dashed",
                  rows.filter((f) => f.bucket === "run"),
                )}
                {group(
                  "Waiting",
                  "hourglass",
                  rows.filter((f) => f.bucket === "wait" || f.bucket === "snooze"),
                )}
              </>
            )}
          </div>
          <div className="fork-settled-shelf sb-shelf">
            <button type="button" onClick={() => filter("set")}>
              <span>Settled</span>
              <span>{families.filter((f) => f.bucket === "set").length}</span>
              <ChevronRight />
            </button>
          </div>
        </div>
        <footer>
          <div className="sb-footer-icons">
            {(
              [
                ["Settings", Settings],
                ["Pull requests", PullRequestGlyph.pullRequest],
                ["Issues", CircleDot],
                ["Usage", ChartNoAxesColumn],
              ] as const
            ).map(([name, Icon]) => (
              <button
                type="button"
                key={name}
                aria-label={name}
                disabled={name !== "Usage"}
                onClick={() => void navigate({ to: "/usage" })}
              >
                <Icon />
              </button>
            ))}
          </div>
        </footer>
      </div>
    </aside>
  );
}
