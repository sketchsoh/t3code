import { createFileRoute, Navigate } from "@tanstack/react-router";

import { GOD_IDS, type GodId } from "../fork/cabins/cabins";
import { GodHelloView } from "../fork/cabins/GodHelloView";

function isGodId(value: string): value is GodId {
  return GOD_IDS.some((id) => id === value);
}

function GodChatRoute() {
  const { god } = Route.useParams();
  if (!isGodId(god)) {
    return <Navigate to="/" replace />;
  }
  return <GodHelloView god={god} />;
}

export const Route = createFileRoute("/_chat/god/$god")({
  component: GodChatRoute,
});
