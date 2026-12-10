#!/usr/bin/env bash
set -euo pipefail

# Syncs Dern's custom T3 Code frontend branch with the installed T3 Code nightly,
# rebuilds apps/web/dist, pushes to GitHub, and optionally syncs the built dist to MacBook Pro.

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRANCH="${DERN_FRONTEND_BRANCH:-dern-custom-frontend}"
MAC_HOST="${DERN_MAC_HOST:-100.113.244.8}"
MAC_REPO_DIR="${DERN_MAC_REPO_DIR:-/Users/dern/.t3/source/t3code-main}"
FORCE=0
SYNC_MAC=0

for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    --sync-mac) SYNC_MAC=1 ;;
  esac
done

export PATH="$HOME/.local/share/vite-plus/bin:$HOME/.vite-plus/bin:/opt/homebrew/bin:$PATH"

T3_BIN="${T3_BIN:-$HOME/.t3/bin/t3}"
if [[ ! -x "$T3_BIN" ]]; then
  echo "error: t3 CLI not found at $T3_BIN" >&2
  exit 1
fi

RAW_VER="$("$T3_BIN" --version 2>/dev/null | head -n 1 | awk '{print $NF}')"
if [[ -z "$RAW_VER" ]]; then
  echo "error: could not detect installed t3 version" >&2
  exit 1
fi
TAG="${RAW_VER#v}"
TAG="v${TAG}"

STAMP_FILE="$REPO_DIR/.dern-built-tag"
if [[ "$FORCE" -eq 0 && -f "$STAMP_FILE" && -f "$REPO_DIR/apps/web/dist/index.html" ]]; then
  if [[ "$(cat "$STAMP_FILE")" == "$TAG" ]]; then
    echo "Custom frontend already built for $TAG."
    exit 0
  fi
fi

cd "$REPO_DIR"
echo "Updating custom frontend for $TAG..."

git fetch upstream "tag" "$TAG" --no-tags

if [[ -n "$(git status --porcelain)" ]]; then
  echo "error: working tree in $REPO_DIR has uncommitted changes; skipping rebase." >&2
  exit 1
fi

git checkout "$BRANCH"
OLD_LOCK_HASH="$(sha256sum pnpm-lock.yaml 2>/dev/null | awk '{print $1}' || true)"

if ! git rebase "$TAG"; then
  git rebase --abort || true
  echo "error: rebase onto $TAG had conflicts (aborted safely; existing dist preserved)." >&2
  if command -v notify-send >/dev/null 2>&1; then
    notify-send "T3 Custom Frontend" "Rebase onto $TAG hit conflicts; existing build kept." || true
  fi
  exit 2
fi

NEW_LOCK_HASH="$(sha256sum pnpm-lock.yaml 2>/dev/null | awk '{print $1}' || true)"
if [[ ! -d node_modules || "$OLD_LOCK_HASH" != "$NEW_LOCK_HASH" ]]; then
  vp i
fi

(cd apps/web && vp build)
printf '%s\n' "$TAG" > "$STAMP_FILE"

git push --force-with-lease origin "$BRANCH" || true

if [[ "$SYNC_MAC" -eq 1 ]]; then
  echo "Syncing built dist to MacBook Pro ($MAC_HOST)..."
  ssh -o ConnectTimeout=10 "$MAC_HOST" "mkdir -p '$MAC_REPO_DIR/apps/web/dist'"
  rsync -az --delete "$REPO_DIR/apps/web/dist/" "$MAC_HOST:$MAC_REPO_DIR/apps/web/dist/"
  ssh -o ConnectTimeout=10 "$MAC_HOST" "cd '$MAC_REPO_DIR' && git fetch origin '$BRANCH' 2>/dev/null && git checkout -B '$BRANCH' 'origin/$BRANCH' 2>/dev/null || true"
fi

echo "Done: custom frontend ready for $TAG at $REPO_DIR/apps/web/dist"
