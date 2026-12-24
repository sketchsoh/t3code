import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import "../../index.css";
import { makeThreadFixture } from "../../test-fixtures";
import { ForkMissionFocusView } from "./ForkMissionFocusView";
import {
  buildMissionBriefPrompt,
  enterMissionFocus,
  exitMissionFocus,
  getMissionFocusGroupId,
} from "./sidebarMissionState";

const blocked = makeThreadFixture({
  id: ThreadId.make("approval"),
  title: "Review deployment",
  hasPendingApprovals: true,
});
const running = makeThreadFixture({
  id: ThreadId.make("tests"),
  title: "Run integration tests",
  remoteWorking: true,
});
const completed = makeThreadFixture({
  id: ThreadId.make("notes"),
  title: "Write rollout notes",
  settledOverride: "settled",
});
const members = [completed, running, blocked];
const groupName = "Deployment";
const groupId = "mission-deployment";

function setup() {
  const props = {
    groupName,
    members,
    hiddenMembers: 0,
    environmentLabels: new Map([[running.environmentId, "Build Server"]]),
    onOpenThread: vi.fn(),
    onNewThreadInGroup: vi.fn(),
    onBriefGroup: vi.fn(),
    onSettleAll: vi.fn(),
    onBroadcast: vi.fn(),
  };
  return { props, view: <ForkMissionFocusView {...props} /> };
}

it("groups members by state and opens a member on click", async () => {
  const { props, view } = setup();
  await using screen = await render(view);
  for (const name of ["Blocked", "Running", "Completed"]) {
    await expect.element(screen.getByRole("heading", { name })).toBeVisible();
  }
  await screen.getByRole("button", { name: new RegExp(blocked.title) }).click();
  expect(props.onOpenThread).toHaveBeenCalledExactlyOnceWith(blocked);
});

it("exits Mission Focus when All threads is clicked", async () => {
  const { view } = setup();
  enterMissionFocus(groupId);
  using _resetFocus = { [Symbol.dispose]: exitMissionFocus };
  await using screen = await render(view);
  await screen.getByRole("button", { name: "All threads" }).click();
  expect(getMissionFocusGroupId()).toBeNull();
});

it("builds a brief from all members and broadcasts only to active threads", async () => {
  const { props, view } = setup();
  await using screen = await render(view);

  await screen.getByRole("button", { name: "Brief me" }).click();
  expect(props.onBriefGroup).toHaveBeenCalledExactlyOnceWith(
    buildMissionBriefPrompt(groupName, members),
  );

  const send = screen.getByRole("button", { name: "Send" });
  await expect.element(send).toBeDisabled();
  const message = screen.getByRole("textbox", { name: "Broadcast message" });
  await message.fill("  Check the release checklist  ");
  await send.click();
  expect(props.onBroadcast).toHaveBeenCalledExactlyOnceWith(
    [blocked, running],
    "Check the release checklist",
  );
  await expect.element(message).toHaveValue("");
});
