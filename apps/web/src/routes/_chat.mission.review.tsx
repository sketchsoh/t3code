import { createFileRoute } from "@tanstack/react-router";

import { MissionReview } from "../fork/mission/review/MissionReview";

export const Route = createFileRoute("/_chat/mission/review")({
  component: MissionReview,
});
