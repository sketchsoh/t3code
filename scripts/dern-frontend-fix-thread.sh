#!/usr/bin/env bash
set -euo pipefail

# Opens one T3 Code thread per nightly tag that repairs the custom frontend and asks Dern before applying
# anything. sync-dern-frontend.sh calls it when the fork fails to rebase, typecheck or build.
#
#   dern-frontend-fix-thread.sh <tag> <reason> [base-ref]
#
# base-ref (default dern-custom-frontend) is the branch or commit the thread's worktree starts from.
#
# t3up runs the sync before it restarts T3 Code, so the new nightly's CLI can meet the old server still
# holding the database (ServerOwnsDatabaseError). Then this script hands off to a detached copy of itself
# that keeps retrying until the restarted server accepts the thread, and exits 0 as if it had started.

TAG="$1"
REASON="$2"
BASE_REF="${3:-dern-custom-frontend}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/dern-frontend"
T3_BIN="${T3_BIN:-$HOME/.t3/bin/t3}"
MARKER="$STATE_DIR/fix-thread-$TAG"
PENDING="$STATE_DIR/fix-thread-$TAG.pending"
RETRY_LOG="$STATE_DIR/fix-thread-$TAG.log"
RETRY_SECONDS="${DERN_FIX_THREAD_RETRY_SECONDS:-900}"
RETRY_INTERVAL=10
GROUP_ID="5af167d2-0633-43cd-a2ed-89c2cefee39e"
GROUP_NAME="Frontend updates"
FIX_BRANCH="dern-frontend-fix/$TAG"

if [[ -s "$MARKER" ]]; then
  echo "Fix thread for $TAG already started: $(cat "$MARKER")"
  exit 0
fi
if [[ "${DERN_FIX_THREAD_RETRYING:-}" != 1 && -e "$PENDING" ]] && ! flock -n "$PENDING" true; then
  echo "Fix thread for $TAG is waiting for T3 Code to restart."
  exit 0
fi

BASE_SHA="$(git -C "$REPO_DIR" rev-parse --verify "$BASE_REF^{commit}")"
prompt="$(sed \
  -e "s|{{TAG}}|$TAG|g" \
  -e "s|{{BASE_SHA}}|$BASE_SHA|g" \
  -e "s|{{REASON}}|${REASON//|/\\|}|g" \
  -e "s|{{FIX_BRANCH}}|$FIX_BRANCH|g" \
  -e "s|{{REPO_DIR}}|$REPO_DIR|g" \
  -e "s|{{GROUP_ID}}|$GROUP_ID|g" \
  -e "s|{{GROUP_NAME}}|$GROUP_NAME|g" \
  "$REPO_DIR/scripts/dern-frontend-fix.md")"

start_thread() {
  printf '%s' "$prompt" | "$T3_BIN" thread start \
    --title "Fix custom frontend for $TAG" \
    --provider claudeAgent --model claude-opus-5-5 --option effort=medium \
    --worktree "$BASE_REF" --branch "$FIX_BRANCH" \
    "$REPO_DIR" - 2>&1
}

mkdir -p "$STATE_DIR"

if [[ "${DERN_FIX_THREAD_RETRYING:-}" == 1 ]]; then
  exec 9>"$PENDING"
  flock -n 9 || exit 0
  deadline=$((SECONDS + RETRY_SECONDS))
  until [[ -s "$MARKER" ]] || thread_id="$(start_thread)"; do
    if [[ "$thread_id" != *ServerOwnsDatabaseError* && "$thread_id" != *ServerAlreadyRunning* ]] \
      || ((SECONDS >= deadline)); then
      echo "Could not start a fix thread: $thread_id" >&2
      rm -f "$PENDING"
      exit 1
    fi
    sleep "$RETRY_INTERVAL"
  done
  [[ -s "$MARKER" ]] || printf '%s\n' "$thread_id" > "$MARKER"
  rm -f "$PENDING"
  echo "Started fix thread $thread_id in T3 Code."
  exit 0
fi

if ! thread_id="$(start_thread)"; then
  if [[ "$thread_id" == *ServerOwnsDatabaseError* || "$thread_id" == *ServerAlreadyRunning* ]]; then
    DERN_FIX_THREAD_RETRYING=1 setsid -f "${BASH_SOURCE[0]}" "$TAG" "$REASON" "$BASE_REF" \
      </dev/null >>"$RETRY_LOG" 2>&1
    echo "T3 Code is mid-update; the fix thread will start once it restarts (log: $RETRY_LOG)."
    exit 0
  fi
  echo "Could not start a fix thread (is T3 Code running?): $thread_id" >&2
  exit 1
fi

printf '%s\n' "$thread_id" > "$MARKER"
echo "Started fix thread $thread_id in T3 Code."
