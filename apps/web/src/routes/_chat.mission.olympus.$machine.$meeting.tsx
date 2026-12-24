import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { createFileRoute } from "@tanstack/react-router";

import { OlympusMeeting } from "../fork/olympus/OlympusMeeting";

function OlympusMeetingRoute() {
  const { machine, meeting } = Route.useParams();
  return <OlympusMeeting environmentId={machine as EnvironmentId} threadId={meeting as ThreadId} />;
}

export const Route = createFileRoute("/_chat/mission/olympus/$machine/$meeting")({
  component: OlympusMeetingRoute,
});
