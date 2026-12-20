import { Outlet, createFileRoute } from "@tanstack/react-router";

import { SidebarInset } from "../components/ui/sidebar";
import { OlderSettledProvider } from "../fork/mission/settled";

function MissionLayoutRoute() {
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <section className="mission-veil">
        <OlderSettledProvider>
          <Outlet />
        </OlderSettledProvider>
      </section>
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/mission")({
  component: MissionLayoutRoute,
});
