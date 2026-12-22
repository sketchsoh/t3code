import { createFileRoute } from "@tanstack/react-router";

import { OlympusHome } from "../fork/olympus/OlympusHome";

export const Route = createFileRoute("/_chat/mission/olympus/")({
  component: OlympusHome,
});
