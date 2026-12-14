#!/usr/bin/env bash
set -euo pipefail

# Keeps Dern's custom frontend build matched to the installed T3 Code nightly.
#
#   dern-frontend-guard.sh                  If apps/web/dist was built for a different nightly than the
#                                           one installed, replace it with the stock frontend bundled in
#                                           the installed app, so the UI always matches its server.
#   dern-frontend-guard.sh --stock-into DIR Copy the installed app's stock frontend into DIR.
#   dern-frontend-guard.sh --installed-tag  Print the installed nightly tag (vX.Y.Z-nightly...).
#
# Runs on Linux and macOS with only the T3 Code app installed (no Node toolchain needed):
# the app's own Electron binary copies the stock files out of app.asar.

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="${DERN_FRONTEND_DIST:-$REPO_DIR/apps/web/dist}"
T3_WRAPPER="${T3_BIN:-$HOME/.t3/bin/t3}"
STAMP_NAME=".dern-frontend-stamp"

notify() {
  echo "$1"
  [[ -z "${DERN_FRONTEND_QUIET:-}" ]] || return 0
  if command -v notify-send >/dev/null 2>&1; then
    notify-send "T3 Custom Frontend" "$1" >/dev/null 2>&1 || true
  elif command -v osascript >/dev/null 2>&1; then
    osascript -e "display notification \"${1//\"/\\\"}\" with title \"T3 Custom Frontend\"" >/dev/null 2>&1 || true
  fi
}

# A running Mac app can rewrite its CLI wrapper with the backup bundle path during an update.
MAC_CONTENTS="/Applications/T3 Code (Nightly).app/Contents"
MAC_APP="$MAC_CONTENTS/MacOS/T3 Code (Nightly)"
MAC_BIN="$MAC_CONTENTS/Resources/app.asar/apps/server/dist/bin.mjs"

wrapper_field() {
  if [[ -z "${T3_BIN:-}" && -x "$MAC_APP" ]]; then
    case "$1" in
      app) echo "$MAC_APP" ;;
      bin) echo "$MAC_BIN" ;;
    esac
    return
  fi
  [[ -r "$T3_WRAPPER" ]] || { echo "error: t3 CLI wrapper not found at $T3_WRAPPER" >&2; return 1; }
  case "$1" in
    app) sed -n "s/^app='\(.*\)'$/\1/p" "$T3_WRAPPER" | head -n 1 ;;
    bin) sed -n "s/^exec \"\$app\" '\(.*\)' \"\$@\"$/\1/p" "$T3_WRAPPER" | head -n 1 ;;
  esac
}

installed_tag() {
  local raw
  local cli=("$T3_WRAPPER")
  if [[ -z "${T3_BIN:-}" && -x "$MAC_APP" ]]; then
    cli=(env ELECTRON_RUN_AS_NODE=1 "$MAC_APP" "$MAC_BIN")
  fi
  raw="$("${cli[@]}" --version 2>/dev/null | head -n 1 | awk '{print $NF}')"
  [[ -n "$raw" ]] || { echo "error: could not detect installed t3 version" >&2; return 1; }
  echo "v${raw#v}"
}

stock_into() {
  local out="$1" app bin client
  app="$(wrapper_field app)"
  bin="$(wrapper_field bin)"
  [[ -x "$app" && -n "$bin" ]] || { echo "error: could not locate the T3 Code app from $T3_WRAPPER" >&2; return 1; }
  client="$(dirname "$bin")/client"
  mkdir -p "$out"
  ELECTRON_RUN_AS_NODE=1 "$app" -e '
    const fs = require("fs");
    const path = require("path");
    const [src, dst] = process.argv.slice(-2);
    const copy = (from, to) => {
      fs.mkdirSync(to, { recursive: true });
      for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        const a = path.join(from, entry.name);
        const b = path.join(to, entry.name);
        if (entry.isDirectory()) copy(a, b);
        else fs.writeFileSync(b, fs.readFileSync(a));
      }
    };
    if (!fs.existsSync(path.join(src, "index.html"))) throw new Error("no stock index.html in " + src);
    copy(src, dst);
  ' "$client" "$out"
  [[ -f "$out/index.html" ]]
}

# Replace DIST_DIR with SRC. Assets land before index.html and old files go last, so a reload mid-copy
# never sees an index pointing at missing chunks.
install_into_dist() {
  mkdir -p "$DIST_DIR"
  rsync -a --delete-after "$1/" "$DIST_DIR/"
}

dist_stamp_field() {
  local stamp="$DIST_DIR/$STAMP_NAME"
  [[ -f "$stamp" ]] || return 0
  sed -n "s/^$1=//p" "$stamp" | head -n 1
}

install_stock() {
  local tag="$1" reason="$2" tmp
  tmp="$(mktemp -d "${TMPDIR:-/tmp}/dern-frontend-stock.XXXXXX")"
  if stock_into "$tmp"; then
    printf 'tag=%s\nkind=stock\nreason=%s\n' "$tag" "$reason" > "$tmp/$STAMP_NAME"
    install_into_dist "$tmp"
    rm -rf "$tmp"
  else
    rm -rf "$tmp"
    return 1
  fi
}

guard() {
  local tag built kind
  tag="$(installed_tag)"
  built="$(dist_stamp_field tag)"
  kind="$(dist_stamp_field kind)"
  if [[ -f "$DIST_DIR/index.html" && "$built" == "$tag" ]]; then
    echo "Custom frontend matches $tag ($kind)."
    return 0
  fi
  install_stock "$tag" "built for ${built:-unknown}, app is $tag"
  notify "T3 updated to $tag before the custom frontend was rebuilt; using the stock frontend until it is."
}

case "${1:-}" in
  --stock-into) stock_into "${2:?usage: --stock-into DIR}" ;;
  --installed-tag) installed_tag ;;
  --install-stock) install_stock "$(installed_tag)" "${2:-manual}" ;;
  "") guard ;;
  *) echo "usage: $0 [--stock-into DIR | --installed-tag | --install-stock [reason]]" >&2; exit 64 ;;
esac
