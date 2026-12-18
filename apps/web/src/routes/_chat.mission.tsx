import { Outlet, createFileRoute } from "@tanstack/react-router";

import { SidebarInset } from "../components/ui/sidebar";

function MissionLayoutRoute() {
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <section className="mission-veil">
        <Outlet />
      </section>
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/mission")({
  component: MissionLayoutRoute,
});
