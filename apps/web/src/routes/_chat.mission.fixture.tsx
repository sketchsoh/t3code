import { createFileRoute, redirect } from "@tanstack/react-router";
import { Suspense, lazy } from "react";

import { parseMissionFixtureSearch } from "../fork/mission/fixtureSearch";

const LazyFixturePage = import.meta.env.DEV
  ? lazy(async () => {
      const module = await import("../fork/mission/fixture/MissionFixturePage");
      return { default: module.MissionFixturePage };
    })
  : null;

function FixtureRoute() {
  const search = Route.useSearch();
  if (!import.meta.env.DEV || LazyFixturePage === null) return null;
  return (
    <Suspense fallback={null}>
      <LazyFixturePage search={search} />
    </Suspense>
  );
}

export const Route = createFileRoute("/_chat/mission/fixture")({
  validateSearch: parseMissionFixtureSearch,
  beforeLoad: () => {
    if (!import.meta.env.DEV) {
      throw redirect({ to: "/mission" });
    }
  },
  component: FixtureRoute,
});
