import { createFileRoute } from "@tanstack/react-router";

import { ArtifactsPage } from "../fork/mission/artifacts/ArtifactsPage";

export const Route = createFileRoute("/_chat/mission/artifacts")({
  component: ArtifactsPage,
});
