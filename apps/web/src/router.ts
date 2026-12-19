import { createRouter, RouterHistory } from "@tanstack/react-router";

import { observeNavigationBlockers } from "./lib/navigationBlockers";
import { missionBeforeNavigate, missionGuardExit, missionRendered } from "./fork/mission/zoom";
import { routeTree } from "./routeTree.gen";

export function getRouter(history: RouterHistory) {
  const router = createRouter({
    routeTree,
    history: observeNavigationBlockers(history),
    context: {},
    defaultPreload: "intent",
  });
  router.subscribe("onBeforeNavigate", missionBeforeNavigate);
  router.subscribe("onRendered", (change) => {
    missionRendered(change);
    missionGuardExit(router.history, change.toLocation.pathname);
  });
  return router;
}

export type AppRouter = ReturnType<typeof getRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}
