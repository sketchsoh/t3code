/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { exitMs, prefersReducedMotion } from "../motion";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { useMissionStore } from "../stores";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useParams } from "@tanstack/react-router";
import { resolveThreadRouteRef } from "../../../threadRoutes";
import { useMissionActions } from "../source";
import { MissionIcon } from "../ui";
import { missionPage, missionZoom } from "../zoom";
import { useMissionFamilies } from "../source";
import "./sidebar.css";

const ARTIFACTS_PATH = "/mission/artifacts";

/** Files from every thread. Pressing it again goes back, like Mission Control. */
export function ArtifactsSidebarButton() {
  const current = useLocation({ select: (location) => location.pathname === ARTIFACTS_PATH });
  const navigate = useNavigate();
  const actions = useMissionActions();
  const ref = resolveThreadRouteRef(useParams({ strict: false }));
  return (
    <button
      type="button"
      className="mission-scope mission-mcb mission-mcb-next"
      aria-current={current ? "page" : undefined}
      onClick={() => {
        const store = useMissionStore.getState();
        if (current) {
          if (store.activeThreadKey) void actions.open(store.activeThreadKey);
          else void navigate({ to: "/", viewTransition: missionPage() });
          return;
        }
        if (ref) store.setActiveThreadKey(scopedThreadKey(ref));
        void navigate({ to: ARTIFACTS_PATH, viewTransition: missionPage() });
      }}
    >
      <MissionIcon name="images" />
      <span>Artifacts</span>
    </button>
  );
}

export function MissionSidebarButton({
  fixtureCurrent,
  onFixtureClick,
}: {
  fixtureCurrent?: boolean;
  onFixtureClick?: () => void;
}) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const navigate = useNavigate();
  const families = useMissionFamilies();
  const current =
    fixtureCurrent ?? (pathname.startsWith("/mission") && pathname !== ARTIFACTS_PATH);
  const ref = resolveThreadRouteRef(useParams({ strict: false }));
  const actions = useMissionActions();
  function toggle() {
    if (onFixtureClick) return onFixtureClick();
    const store = useMissionStore.getState();
    if (current) {
      if (store.activeThreadKey) void actions.open(store.activeThreadKey);
      else void navigate({ to: "/", viewTransition: missionPage() });
    } else {
      if (ref) {
        const key = scopedThreadKey(ref);
        store.setActiveThreadKey(key);
        store.setCursorKey(families.find((family) => family.members.includes(key))?.lead ?? key);
      }
      void navigate({
        to: "/mission",
        viewTransition: ref !== null ? missionZoom() : missionPage(),
      });
    }
  }
  const need = families.filter((family) => family.bucket === "you").length;
  const [badgeCount, setBadgeCount] = useState(need);
  const badgeRef = useRef<HTMLElement | null>(null);
  if (need > 0 && need !== badgeCount) setBadgeCount(need);
  else if (need === 0 && badgeCount > 0 && prefersReducedMotion()) setBadgeCount(0);
  const badgeLeaving = need === 0 && badgeCount > 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the badge once its exit opacity transition completes
  useEffect(() => {
    if (!badgeLeaving) return;
    const node = badgeRef.current;
    const done = () => setBadgeCount(0);
    const timer = window.setTimeout(done, exitMs(150));
    const onEnd = (event: TransitionEvent) => {
      if (event.target === node && event.propertyName === "opacity") done();
    };
    node?.addEventListener("transitionend", onEnd);
    return () => {
      window.clearTimeout(timer);
      node?.removeEventListener("transitionend", onEnd);
    };
  }, [badgeLeaving]);

  const shownCount = need > 0 ? need : badgeCount;
  return (
    <button
      type="button"
      className="mission-scope mission-mcb"
      aria-current={current ? "page" : undefined}
      onClick={toggle}
    >
      <MissionIcon name="layout-dashboard" />
      <span>Mission Control</span>
      {shownCount > 0 ? (
        <small
          ref={badgeRef}
          className="mission-mcb-badge"
          data-leaving={badgeLeaving ? "" : undefined}
          aria-hidden={badgeLeaving || undefined}
        >
          <span key={shownCount} className="mission-mcb-badge-val">
            {shownCount}
          </span>
        </small>
      ) : null}
    </button>
  );
}
