import { resolveOlderSettledScopes } from "@t3tools/client-runtime/state/thread-list";
import { createContext, useContext, useState, type ReactNode } from "react";

import { useQuietThreadShells, useServerConfigs } from "../../state/entities";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../../state/olderSettledShelf";

const PAGE = 100;

const OlderSettled = createContext({
  unloaded: 0,
  loading: false,
  failed: false,
  more: () => {},
});

export const useOlderSettled = () => useContext(OlderSettled);

/** Lives above the mission routes, so loaded pages and the overview's scroll survive switching tabs. */
export function OlderSettledProvider({ children }: { readonly children: ReactNode }) {
  const [limit, setLimit] = useState(0);
  const threads = useQuietThreadShells();
  const serverConfigs = useServerConfigs();
  const scopes = resolveOlderSettledScopes({ environmentIds: [...serverConfigs.keys()] });
  const shelf = useOlderSettledShelf({
    scopes,
    expanded: limit > 0,
    visibleCount: limit,
  });
  const listed = threads.filter((thread) => thread.settledAt !== null && shelf.isListed(thread));
  const failed = useOlderSettledShelfGrowth(shelf, listed);
  const unloaded = shelf.unloadedCount(threads);
  const more = () => {
    if (shelf.loading) return;
    shelf.retry();
    if (!failed) setLimit(listed.length + PAGE);
  };
  const value = {
    unloaded,
    loading: shelf.loading,
    failed,
    more,
  };
  return <OlderSettled value={value}>{children}</OlderSettled>;
}
