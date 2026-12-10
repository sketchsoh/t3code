#!/usr/bin/env bash
set -euo pipefail

# Opens one T3 Code thread per nightly tag that repairs the custom frontend and asks Dern before applying
# anything. sync-dern-frontend.sh calls it when the fork fails to rebase, typecheck or build.
#
#   dern-frontend-fix-thread.sh <tag> <reason> [base-ref]
#
# base-ref (default dern-custom-frontend) is the branch or commit the thread's worktree starts from.

TAG="$1"
REASON="$2"
BASE_REF="${3:-dern-custom-frontend}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/dern-frontend"
T3_BIN="${T3_BIN:-$HOME/.t3/bin/t3}"
MARKER="$STATE_DIR/fix-thread-$TAG"
GROUP_ID="5af167d2-0633-43cd-a2ed-89c2cefee39e"
GROUP_NAME="Frontend updates"
FIX_BRANCH="dern-frontend-fix/$TAG"

if [[ -s "$MARKER" ]]; then
  echo "Fix thread for $TAG already started: $(cat "$MARKER")"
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

if ! thread_id="$(printf '%s' "$prompt" | "$T3_BIN" thread start \
  --title "Fix custom frontend for $TAG" \
  --provider claudeAgent --model claude-opus-5-5 --option effort=medium \
  --worktree "$BASE_REF" --branch "$FIX_BRANCH" \
  "$REPO_DIR" - 2>&1)"; then
  echo "Could not start a fix thread (is T3 Code running?): $thread_id" >&2
  exit 1
fi

mkdir -p "$STATE_DIR"
printf '%s\n' "$thread_id" > "$MARKER"
echo "Started fix thread $thread_id in T3 Code."
