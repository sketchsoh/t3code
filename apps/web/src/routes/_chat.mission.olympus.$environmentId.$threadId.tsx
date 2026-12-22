import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { createFileRoute } from "@tanstack/react-router";

import { OlympusMeeting } from "../fork/olympus/OlympusMeeting";

function OlympusMeetingRoute() {
  const { environmentId, threadId } = Route.useParams();
  return (
    <OlympusMeeting
      environmentId={environmentId as EnvironmentId}
      threadId={threadId as ThreadId}
    />
  );
}

export const Route = createFileRoute("/_chat/mission/olympus/$environmentId/$threadId")({
  component: OlympusMeetingRoute,
});
