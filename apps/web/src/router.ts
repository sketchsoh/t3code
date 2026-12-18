import { createRouter, RouterHistory } from "@tanstack/react-router";

import { observeNavigationBlockers } from "./lib/navigationBlockers";
import { missionRouteTransition } from "./fork/mission/zoom";
import { routeTree } from "./routeTree.gen";

export function getRouter(history: RouterHistory) {
  return createRouter({
    routeTree,
    history: observeNavigationBlockers(history),
    context: {},
    defaultPreload: "intent",
    defaultViewTransition: missionRouteTransition,
  });
}

export type AppRouter = ReturnType<typeof getRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}
