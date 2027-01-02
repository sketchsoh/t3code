#!/usr/bin/env bash
set -euo pipefail

# Syncs Dern's custom T3 Code frontend branch with the installed T3 Code nightly.
#
# On a new nightly it reuses a verified workflow build when available, replaying any fork commits made
# since the workflow started onto it and rebuilding. Otherwise it rebases the fork,
# typechecks, and builds in a temporary folder before updating apps/web/dist. If the rebase conflicts or the typecheck or
# build fails, dist gets the stock frontend from the installed app instead, so the UI always matches its
# server; the fork build comes back on the next run that succeeds (or with --force after a fix).
# It also republishes the One Dark Glass theme with `t3 theme set`, and with --sync-mac does the same on
# the MacBook Pro, where dern-frontend-guard.sh covers the Mac updating before this runs.
#
#   --force      rebuild even if this nightly was already built or already failed
#   --sync-mac   also update the MacBook Pro
#   --wait       wait up to 15 minutes for a sync already running instead of skipping (t3up uses this)

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRANCH="${DERN_FRONTEND_BRANCH:-dern-custom-frontend}"
MAC_HOST="${DERN_MAC_HOST:-100.113.244.8}"
MAC_REPO_DIR="${DERN_MAC_REPO_DIR:-/Users/dern/.t3/source/t3code-main}"
THEME_DIR="${DERN_THEME_DIR:-$HOME/.t3/themes-src/one-dark-glass}"
THEME_ID="${DERN_THEME_ID:-one-dark-glass}"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/dern-frontend"
DIST_DIR="$REPO_DIR/apps/web/dist"
GUARD="$REPO_DIR/scripts/dern-frontend-guard.sh"
STAMP_NAME=".dern-frontend-stamp"
FORCE=0
SYNC_MAC=0
WAIT=0

for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    --sync-mac) SYNC_MAC=1 ;;
    --wait) WAIT=1 ;;
    *) echo "usage: $0 [--force] [--sync-mac] [--wait]" >&2; exit 64 ;;
  esac
done

export PATH="$HOME/.local/share/vite-plus/bin:$HOME/.vite-plus/bin:/opt/homebrew/bin:$PATH"
T3_BIN="${T3_BIN:-$HOME/.t3/bin/t3}"
mkdir -p "$STATE_DIR"
exec 9>"$STATE_DIR/lock"
if (( WAIT )); then
  flock -n 9 || { echo "Waiting for the sync already running..."; flock -w 900 9; } \
    || { echo "Another sync held the lock for 15 minutes; giving up." >&2; exit 75; }
elif ! flock -n 9; then
  echo "Another sync is running; skipping."
  exit 0
fi

notify() {
  echo "$1"
  [[ -z "${DERN_FRONTEND_QUIET:-}" ]] || return 0
  if command -v notify-send >/dev/null 2>&1; then
    notify-send "T3 Custom Frontend" "$1" >/dev/null 2>&1 || true
  fi
}

stamp_field() {
  if [[ -f "$DIST_DIR/$STAMP_NAME" ]]; then
    sed -n "s/^$1=//p" "$DIST_DIR/$STAMP_NAME" | head -n 1
  elif [[ -f "$REPO_DIR/.dern-built-tag" ]]; then
    # Builds made before stamps existed: the old marker file names the tag of a fork build.
    case "$1" in
      tag) head -n 1 "$REPO_DIR/.dern-built-tag" ;;
      kind) echo fork ;;
    esac
  fi
}

TAG="$("$GUARD" --installed-tag)"
TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/dern-frontend-build.XXXXXX")"
trap 'rm -rf "$TMP_ROOT"' EXIT

publish_theme_local() {
  [[ -f "$THEME_DIR/build.py" ]] || return 0
  (cd "$THEME_DIR" && python3 -I build.py >/dev/null && "$T3_BIN" theme set ./"$THEME_ID".json --id "$THEME_ID" >/dev/null) \
    && echo "Theme $THEME_ID published locally." \
    || notify "Could not publish the $THEME_ID theme locally."
}

sync_mac() {
  [[ "$SYNC_MAC" -eq 1 ]] || return 0
  local mac_tag kind
  if ! ssh -o ConnectTimeout=10 -o BatchMode=yes "$MAC_HOST" true 2>/dev/null; then
    echo "MacBook Pro unreachable; its guard keeps it on a matching frontend."
    return 0
  fi
  # Update the Mac checkout first so its copy of the guard is current.
  ssh -o ConnectTimeout=10 "$MAC_HOST" "cd '$MAC_REPO_DIR' && git fetch -q origin '+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH' && git switch -q '$BRANCH' && git merge -q --ff-only 'origin/$BRANCH'" \
    || echo "warning: could not update the Mac checkout" >&2
  if ! mac_tag="$(ssh -o ConnectTimeout=10 "$MAC_HOST" "bash '$MAC_REPO_DIR/scripts/dern-frontend-guard.sh' --installed-tag")" || [[ -z "$mac_tag" ]]; then
    echo "Could not read the MacBook Pro nightly version; frontend sync failed." >&2
    return 1
  fi
  kind="$(stamp_field kind)"
  if [[ "$FORCE" -eq 0 && "$mac_tag" == "$TAG" && -f "$DIST_DIR/$STAMP_NAME" ]] \
    && ssh -o ConnectTimeout=10 "$MAC_HOST" "cat '$MAC_REPO_DIR/apps/web/dist/$STAMP_NAME'" 2>/dev/null | cmp -s - "$DIST_DIR/$STAMP_NAME"; then
    echo "MacBook Pro already has this $kind frontend for $TAG."
    return 0
  fi
  if [[ "$mac_tag" == "$TAG" ]]; then
    echo "Syncing $kind frontend for $TAG to MacBook Pro..."
    ssh -o ConnectTimeout=10 "$MAC_HOST" "mkdir -p '$MAC_REPO_DIR/apps/web/dist'"
    rsync -az --delete-after "$DIST_DIR/" "$MAC_HOST:$MAC_REPO_DIR/apps/web/dist/"
  else
    echo "MacBook Pro runs ${mac_tag:-unknown}, not $TAG; its guard picks a matching frontend."
    ssh -o ConnectTimeout=10 "$MAC_HOST" "bash '$MAC_REPO_DIR/scripts/dern-frontend-guard.sh'" || true
  fi
  if [[ -f "$THEME_DIR/$THEME_ID-mac.json" ]]; then
    scp -q "$THEME_DIR/$THEME_ID-mac.json" "$MAC_HOST:/tmp/$THEME_ID.json" \
      && ssh -o ConnectTimeout=10 "$MAC_HOST" "~/.t3/bin/t3 theme set /tmp/$THEME_ID.json --id $THEME_ID >/dev/null" \
      && echo "Theme $THEME_ID published on MacBook Pro." \
      || notify "Could not publish the $THEME_ID theme on the MacBook Pro."
  fi
}

# Puts the installed app's stock frontend in dist and remembers that this tag failed, so the timer does not
# retry (and re-notify) every 30 minutes; --force retries. Where the dern-frontend workflow is installed,
# its run for the newest nightly does the repair (a new run when fork commits conflict with a prepared
# build); otherwise this opens a fix thread, once per tag.
fall_back() {
  local reason="$1" fixer="Fix, then run sync-dern-frontend.sh --force."
  "$GUARD" --install-stock "$reason"
  printf '%s\n' "$TAG" > "$STATE_DIR/failed-tag"
  if [[ -f "${T3CODE_WORKFLOWS:-$HOME/.t3/workflows}/dern-frontend.ts" ]]; then
    fixer="The dern-frontend workflow prepares the newest nightly; answer it under Open workflows > Needs you, then run t3up."
  elif [[ "${2:-}" != "--no-fix-thread" ]] && "$REPO_DIR/scripts/dern-frontend-fix-thread.sh" "$TAG" "$reason"; then
    fixer="A T3 Code thread in the Frontend updates group is preparing a fix for your approval."
  fi
  notify "Custom frontend for $TAG failed ($reason); using the stock frontend. $fixer"
  sync_mac
  exit 2
}

if [[ "$FORCE" -eq 0 && -f "$DIST_DIR/index.html" && "$(stamp_field tag)" == "$TAG" ]]; then
  if [[ "$(stamp_field kind)" == "fork" ]]; then
    echo "Custom frontend already built for $TAG."
    sync_mac
    exit 0
  fi
fi

cd "$REPO_DIR"
echo "Updating custom frontend for $TAG..."

if [[ -n "$(git status --porcelain)" ]]; then
  # Never touch uncommitted work; just make sure the running UI matches the installed nightly.
  echo "Working tree has uncommitted changes; not rebasing." >&2
  if [[ "$(stamp_field tag)" != "$TAG" ]]; then
    "$GUARD" --install-stock "uncommitted changes in $REPO_DIR"
    notify "T3 is on $TAG but $REPO_DIR has uncommitted changes, so the fork was not rebuilt; using the stock frontend."
  fi
  exit 1
fi

# A lease protects changes after fetch only. Never replace history already missing locally.
git fetch -q --no-tags origin "refs/heads/$BRANCH"
REMOTE_SHA="$(git rev-parse --verify 'FETCH_HEAD^{commit}')"
git checkout -q "$BRANCH"
if ! git merge-base --is-ancestor "$REMOTE_SHA" HEAD; then
  echo "origin/$BRANCH has commits missing locally. Reconcile them before syncing." >&2
  exit 1
fi

lock_hash() {
  sha256sum pnpm-lock.yaml 2>/dev/null | awk '{print $1}' || true
}

# Installs dependencies if the lockfile changed since $1, then typechecks and builds into $TMP_ROOT/dist.
build_checkout() {
  if [[ ! -d node_modules || "$1" != "$(lock_hash)" ]]; then
    vp i || fall_back "dependency install failed"
  fi

  (cd apps/web && npx effect-tsgo tsrs --noEmit -p tsconfig.json) >"$TMP_ROOT/typecheck.log" 2>&1 \
    || { tail -n 30 "$TMP_ROOT/typecheck.log" >&2; fall_back "typecheck failed"; }

  (cd apps/web && vp build --outDir "$TMP_ROOT/dist" --emptyOutDir) >"$TMP_ROOT/build.log" 2>&1 \
    || { tail -n 30 "$TMP_ROOT/build.log" >&2; fall_back "build failed"; }
  [[ -f "$TMP_ROOT/dist/index.html" ]] || fall_back "build produced no index.html"
}

build_frontend() {
  git fetch -q upstream tag "$TAG" --no-tags || fall_back "could not fetch upstream tag $TAG" --no-fix-thread
  local old_lock
  old_lock="$(lock_hash)"

  if ! git rebase -q "$TAG"; then
    git rebase --abort || true
    fall_back "rebase onto $TAG had conflicts"
  fi
  build_checkout "$old_lock"
}

use_prepared() {
  local entry tree receipt tag base commit digest actual head old_lock
  head="$(git rev-parse HEAD)"
  while IFS= read -r -d '' entry; do
    [[ "$entry" == "worktree "* ]] || continue
    tree=${entry#worktree }
    [[ -f "$tree/.git" ]] || continue
    receipt="$(git -C "$tree" rev-parse --absolute-git-dir)/dern-frontend-ready" || continue
    [[ -f "$receipt" ]] || continue
    read -r tag base commit digest < "$receipt" || continue
    [[ "$tag" == "$TAG" && "$commit" =~ ^[0-9a-f]{40}$ ]] || continue
    [[ "$base" == "$head" ]] || git merge-base --is-ancestor "$base" "$head" || continue
    [[ "$(git -C "$tree" rev-parse HEAD)" == "$commit" ]] || continue
    git merge-base --is-ancestor "refs/tags/$TAG" "$commit" || continue
    if [[ "$base" != "$head" ]]; then
      # Fork commits made while the workflow prepared: replay them onto its resolved rebase and rebuild.
      old_lock="$(lock_hash)"
      if ! git rebase -q --onto "$commit" "$base"; then
        git rebase --abort || true
        # The dern-frontend workflow reads this and prepares again from this fork commit.
        printf '%s %s %s\n' "$TAG" "$head" "$commit" > "$STATE_DIR/stale-prepared"
        fall_back "fork commits after the prepared build conflict with $TAG"
      fi
      echo "Replayed $(git rev-list --count "$commit..HEAD") fork commit(s) onto the prepared frontend for $TAG."
      build_checkout "$old_lock"
      return 0
    fi
    [[ -f "$tree/apps/web/dist/index.html" ]] || continue
    rsync -a --delete "$tree/apps/web/dist/" "$TMP_ROOT/dist/" || continue
    actual=$(tar -C "$TMP_ROOT/dist" --sort=name --mtime=@0 --owner=0 --group=0 -cf - . | sha256sum) || continue
    [[ "${actual%% *}" == "$digest" ]] || continue
    if [[ "$(git branch --show-current)" != "$BRANCH" || "$(git rev-parse HEAD)" != "$base" || -n "$(git status --porcelain)" ]]; then
      echo "Checkout changed during frontend preparation; stopping." >&2
      exit 1
    fi
    git reset --keep "$commit" || { echo "Could not adopt prepared frontend." >&2; exit 1; }
    rm -f "$TMP_ROOT/dist/.dern-prepared"
    echo "Using prepared frontend for $TAG at $commit."
    return 0
  done < <(git worktree list --porcelain -z)
  return 1
}

if [[ "$FORCE" -eq 1 ]] || ! use_prepared; then
  if [[ "$FORCE" -eq 0 && -f "$DIST_DIR/index.html" && "$(stamp_field tag)" == "$TAG" &&
        "$(cat "$STATE_DIR/failed-tag" 2>/dev/null)" == "$TAG" ]]; then
    echo "Stock frontend in use for $TAG after a failed build; run with --force to retry."
    sync_mac
    exit 0
  fi
  build_frontend
fi

printf 'tag=%s\nkind=fork\ncommit=%s\n' "$TAG" "$(git rev-parse --short HEAD)" > "$TMP_ROOT/dist/$STAMP_NAME"
rsync -a --delete-after "$TMP_ROOT/dist/" "$DIST_DIR/"
rm -f "$STATE_DIR/failed-tag" "$STATE_DIR/stale-prepared"
printf '%s\n' "$TAG" > "$REPO_DIR/.dern-built-tag"

git push -q --force-with-lease="$BRANCH:$REMOTE_SHA" origin "$BRANCH" || echo "warning: push to origin failed" >&2
publish_theme_local
sync_mac

echo "Done: custom frontend ready for $TAG at $DIST_DIR"
