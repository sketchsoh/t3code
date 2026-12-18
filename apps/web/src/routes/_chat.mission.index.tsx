import { createFileRoute } from "@tanstack/react-router";

import { MissionOverview } from "../fork/mission/overview/MissionOverview";

export const Route = createFileRoute("/_chat/mission/")({
  component: MissionOverview,
});
