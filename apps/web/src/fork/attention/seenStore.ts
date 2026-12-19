import * as Schema from "effect/Schema";

import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import {
  withSeen,
  type AttentionItem,
  type AttentionKind,
  type SeenState,
} from "./attention.logic";

const SEEN_KEY = "dern.fork.seen.v1";
const Seen = Schema.Struct({
  since: Schema.Number,
  seen: Schema.Record(Schema.String, Schema.Number),
});
/** Until tracking has begun nothing is unread. */
const NOT_STARTED: SeenState = { since: Number.MAX_SAFE_INTEGER, seen: {} };

const update = (change: (state: SeenState) => SeenState) =>
  writeLocalStorageValue<SeenState, typeof Seen.Encoded>(
    SEEN_KEY,
    (state) => change(state.since === NOT_STARTED.since ? { since: Date.now(), seen: {} } : state),
    NOT_STARTED,
    Seen,
    { keepRejected: true },
  );

export const startSeenTracking = () => update((state) => state);

export const markSeen = (
  kind: AttentionKind,
  items: ReadonlyArray<Pick<AttentionItem, "id" | "version">>,
) => update((state) => withSeen(state, kind, items));

export const useSeenState = (): SeenState => useLocalStorage(SEEN_KEY, NOT_STARTED, Seen)[0];
