#!/usr/bin/env bash
# Run in Git Bash from a clean, dedicated checkout of the reviewed snapshot.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
tag=v0.1.19-nightly.20270102.7157
t3="${T3_BIN:-$HOME/.t3/bin/t3.cmd}"
theme="${1:?Pass the dern-code themes/one-dark-glass directory}"
head=$(git rev-parse HEAD)
check_version() {
  local version
  version=$("$t3" --version | tr -d '\r')
  if [[ "$version" != "t3 $tag" && "$version" != "$tag" ]]; then
    echo "Expected $tag, got $version. Use the bundled frontend." >&2
    exit 1
  fi
}
check_source() {
  local status
  status=$(git status --porcelain --untracked-files=normal)
  if [[ -n "$status" || "$(git rev-parse HEAD)" != "$head" || "$(git branch --show-current)" != chore/windows-frontend-sync ]]; then
    echo "Use a clean chore/windows-frontend-sync checkout. Preserve local work." >&2
    exit 1
  fi
}
check_version
check_source
(
  cd "$theme"
  sha256sum -c - <<'HASHES'
2be4d0aed93c68a5ca4bf91e4ecb6485620e0c9012a0464656dfe8d811644741  one-dark-glass.json
3133771b7cd258c630bfb6c1e39d5549361c650844f42bb6d3989bdf01f29488  one-dark-glass.webp
HASHES
)
unset VITE_HTTP_URL VITE_WS_URL
vp i --frozen-lockfile
cd apps/web
npx --no-install effect-tsgo tsrs --noEmit -p tsconfig.json
mkdir -p "$HOME/.t3/frontends"
out=$(mktemp -d "$HOME/.t3/frontends/$tag.XXXXXXXX")
vp build --outDir "$out"
test -s "$out/index.html"
cd ../..
check_version
check_source
printf 'tag=%s\nkind=fork\ncommit=%s\n' "$tag" "$head" > "$out/.dern-frontend-stamp"
printf 'Ready for View > Use Custom Frontend: '
if command -v cygpath >/dev/null; then cygpath -w "$out"; else echo "$out"; fi
