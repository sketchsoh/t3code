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

/** Lives above the routes, so loaded pages and the overview's scroll survive opening a thread. */
export function OlderSettledProvider({ children }: { readonly children: ReactNode }) {
  const [limit, setLimit] = useState(0);
  const threads = useQuietThreadShells();
  const shelf = useOlderSettledShelf({
    scopes: resolveOlderSettledScopes({ environmentIds: [...useServerConfigs().keys()] }),
    expanded: limit > 0,
    visibleCount: limit,
  });
  const listed = threads.filter((thread) => thread.settledAt !== null && shelf.isListed(thread));
  const failed = useOlderSettledShelfGrowth(shelf, listed);
  return (
    <OlderSettled
      value={{
        unloaded: shelf.unloadedCount(threads),
        loading: shelf.loading,
        failed,
        more: () => {
          if (shelf.loading) return;
          shelf.retry();
          if (!failed) setLimit(listed.length + PAGE);
        },
      }}
    >
      {children}
    </OlderSettled>
  );
}
