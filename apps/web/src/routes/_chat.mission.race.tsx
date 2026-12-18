import { createFileRoute } from "@tanstack/react-router";

import { MissionRace } from "../fork/mission/race/MissionRace";

export const Route = createFileRoute("/_chat/mission/race")({
  component: MissionRace,
});
