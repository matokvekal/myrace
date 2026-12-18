#!/usr/bin/env bash
# Installs a VISION model archive (made by plugins/vision/tools/pack-vision-assets.mjs) on the Linux server.
# The models are NOT part of the web or API release and never in Git; the API serves them only to a platform administrator.
#
#   install-vision-assets.sh <vision-assets-VERSION.tar.gz> <SHA256SUMS file> <base dir>
#
# Layout:  <base>/releases/<version>/   one directory per version (kept: this is the rollback)
#          <base>/current -> releases/<version>      set VISION_ASSETS_DIR=<base>/current in the API's environment
# Same version already installed and every file's checksum matches = nothing is copied (reused). Rollback:
#   ln -sfn releases/<previous version> <base>/current
set -euo pipefail

archive=${1:-}; sums=${2:-}; base=${3:-}
[[ -f "$archive" && -f "$sums" && -n "$base" ]] || { echo "usage: install-vision-assets.sh <archive> <SHA256SUMS> <base dir>" >&2; exit 1; }

want=$(awk -v n="$(basename "$archive")" '$2 == n { print $1 }' "$sums" | head -1)
got=$(sha256sum < "$archive" | cut -d' ' -f1)
[[ -n "$want" && "$want" == "$got" ]] || { echo "checksum of $(basename "$archive") does not match $sums" >&2; exit 1; }

tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
# Refuse anything but plain files and directories BEFORE extracting (a link could redirect a later entry).
if tar -tvzf - < "$archive" | grep -qv '^[-d]'; then echo "archive contains links or special files" >&2; exit 1; fi
if tar -tzf - < "$archive" | grep -qE '(^/|(^|/)\.\.(/|$))'; then echo "archive has unsafe paths" >&2; exit 1; fi
tar -C "$tmp" --no-same-owner -xzf - < "$archive"
dir="$tmp/vision-assets"
[[ -f "$dir/manifest.json" ]] || { echo "no manifest.json in the archive" >&2; exit 1; }
if [[ -n "$(find "$tmp" ! -type f ! -type d -print -quit)" ]]; then echo "archive contains links or special files" >&2; exit 1; fi
version=$(sed -n 's/.*"version": *"\([0-9a-f]*\)".*/\1/p' "$dir/manifest.json" | head -1)
[[ "$version" =~ ^[0-9a-f]{12}$ ]] || { echo "bad version in manifest" >&2; exit 1; }

# Every listed file must exist and match its checksum (also for an installed copy that is being reused).
if grep -o '"[^"]*": "[0-9a-f]\{64\}"' "$dir/manifest.json" | grep -qE '"(/|[^"]*\.\.)'; then echo "unsafe path in manifest" >&2; exit 1; fi
verify() { (cd "$1" && grep -o '"[^"]*": "[0-9a-f]\{64\}"' manifest.json | sed 's/"\(.*\)": "\(.*\)"/\2  \1/' | sha256sum -c --quiet -); }
verify "$dir"

mkdir -p "$base/releases"
target="$base/releases/$version"
if [[ -d "$target" ]] && verify "$target" 2>/dev/null; then
  echo "VISION assets $version already installed and verified: reused"
else
  rm -rf "$target.partial" && mkdir -p "$target.partial" && cp -R "$dir/." "$target.partial/"
  rm -rf "$target" && mv "$target.partial" "$target"
  echo "VISION assets $version installed"
fi
prev=$(readlink "$base/current" 2>/dev/null || true)
ln -sfn "releases/$version" "$base/current.new" && mv -T "$base/current.new" "$base/current"
echo "current -> releases/$version (previous: ${prev:-none})"
