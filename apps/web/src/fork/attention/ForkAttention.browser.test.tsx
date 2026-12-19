import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { act, render } from "../../../test/render";
import {
  AttentionItemsProvider,
  ForkAttentionBadge,
  ForkMarkAllRead,
  ForkSeenMarker,
  ForkUnreadDot,
  useAttentionLabel,
} from "./ForkAttention";

const item = (id: string, needsYou: boolean, version = 2_000) => ({ id, version, needsYou });
const ITEMS = [item("one", true), item("two", false)];

function setup(focused = true) {
  localStorage.setItem("dern.fork.seen.v1", JSON.stringify({ since: 1_000, seen: {} }));
  const focus = vi.spyOn(Document.prototype, "hasFocus").mockReturnValue(focused);
  return {
    focus,
    [Symbol.dispose]: () => {
      focus.mockRestore();
      localStorage.removeItem("dern.fork.seen.v1");
    },
  };
}

function Nav({
  pullRequests = ITEMS,
  open,
  hidden = false,
}: {
  readonly pullRequests?: typeof ITEMS;
  readonly open?: (typeof ITEMS)[number];
  readonly hidden?: boolean;
}) {
  return (
    <AttentionItemsProvider items={{ pullRequests, issues: [], workflows: [] }}>
      <NavEntry />
      {pullRequests.map(({ id }) => (
        <p key={id} data-testid={id}>
          <ForkUnreadDot kind="pullRequests" ids={[id]} />
        </p>
      ))}
      <ForkMarkAllRead kind="pullRequests" />
      {open === undefined ? null : (
        <div className={hidden ? "hidden" : "flex flex-col"}>
          <ForkSeenMarker kind="pullRequests" id={open.id} version={open.version} />
        </div>
      )}
    </AttentionItemsProvider>
  );
}

function NavEntry() {
  return (
    <button
      type="button"
      className="relative size-8"
      aria-label={useAttentionLabel("pullRequests", "Pull requests")}
    >
      <ForkAttentionBadge kind="pullRequests" />
    </button>
  );
}

it("drops an opened item from unread but not from needs you, until it changes again", async () => {
  using _seen = setup();
  await using screen = await render(<Nav />);
  const entry = (name: string) =>
    expect.element(screen.getByRole("button", { name, exact: true })).toBeVisible();
  await entry("Pull requests (1 needs you, 2 unread)");
  await screen.rerender(<Nav open={ITEMS[0]!} />);
  await entry("Pull requests (1 needs you, 1 unread)");
  expect(screen.getByTestId("one").element().children).toHaveLength(0);
  expect(screen.getByTestId("two").element().children).toHaveLength(1);
  await screen.rerender(<Nav pullRequests={[item("one", true, 3_000), ITEMS[1]!]} />);
  await entry("Pull requests (1 needs you, 2 unread)");
});

it("waits for the window's focus before calling an open item seen", async () => {
  using seen = setup(false);
  await using screen = await render(<Nav open={ITEMS[0]!} />);
  await vi.waitFor(() => expect(seen.focus).toHaveBeenCalled());
  await expect
    .element(screen.getByRole("button", { name: "Pull requests (1 needs you, 2 unread)" }))
    .toBeVisible();
  seen.focus.mockReturnValue(true);
  await act(() => void window.dispatchEvent(new Event("focus")));
  await expect
    .element(screen.getByRole("button", { name: "Pull requests (1 needs you, 1 unread)" }))
    .toBeVisible();
});

it("keeps an item unread while its detail is mounted out of sight", async () => {
  using _seen = setup();
  await using screen = await render(<Nav open={ITEMS[0]!} hidden />);
  await act(() => void window.dispatchEvent(new Event("focus")));
  await expect
    .element(screen.getByRole("button", { name: "Pull requests (1 needs you, 2 unread)" }))
    .toBeVisible();
  await screen.rerender(<Nav open={ITEMS[0]!} />);
  await expect
    .element(screen.getByRole("button", { name: "Pull requests (1 needs you, 1 unread)" }))
    .toBeVisible();
});

it("marks all read and offers it only while something is unread", async () => {
  using _seen = setup();
  await using screen = await render(<Nav />);
  const all = screen.getByRole("button", { name: "Mark all 2 read" });
  await all.click();
  await expect
    .element(screen.getByRole("button", { name: "Pull requests (1 needs you)" }))
    .toBeVisible();
  await expect.element(all).not.toBeInTheDocument();
});
