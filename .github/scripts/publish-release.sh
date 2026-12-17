#!/usr/bin/env bash
# Publishes the OPEN-VERSE desktop release assets and the electron-updater
# feeds, and refreshes the feeds of the releases whose clients baked a
# VERSION-PINNED feed URL.
#
# Why the mirror step exists:
#   An installed build asks electron-updater for <channel>.yml under the base
#   URL baked into its app-update.yml. v2.0.2 and later bake the
#   version-independent `releases/latest/download` base, so they always find
#   the newest feed. Builds before that baked their OWN release directory
#   (`.../releases/download/v2.0.1`), so their updater can only ever look
#   inside that directory: if the feed there still advertises v2.0.1, that
#   install is frozen on v2.0.1 forever and reports "You're running the
#   latest version" no matter what the newest release is. Refreshing the feed
#   files inside those release directories with the newest version (the asset
#   URLs inside them are absolute, so the download still lands in the release
#   that owns the bytes) is what unblocks them.
#
# Usage:
#   REPO=cn2-dev/open-verse-releases TAG=v2.0.3 DIST=dist .github/scripts/publish-release.sh
#
# Environment:
#   REPO        target repository (default cn2-dev/open-verse-releases)
#   TAG         release tag to publish, e.g. v2.0.3            (required)
#   DIST        directory holding the built binaries and feeds   (default dist)
#   NOTES       release notes body
#   PINNED_TAGS releases whose feed files are refreshed in place
#               (default: every release that predates the version-independent
#               feed base — see .github/scripts/generate-update-feeds.mjs)
set -euo pipefail

REPO="${REPO:-cn2-dev/open-verse-releases}"
TAG="${TAG:?TAG is required, e.g. v2.0.3}"
DIST="${DIST:-dist}"
# Releases whose clients baked a version-pinned feed URL. Each of them needs
# its own feed files refreshed, because a client pinned to release N can only
# ever read release N's directory. By default that is EVERY release: an
# install that predates the version-independent feed base can only be saved
# by refreshing the feeds inside its own release directory, and which
# releases those are changes with every release. Set PINNED_TAGS to narrow
# it down.
if [ -z "${PINNED_TAGS+set}" ]; then
  PINNED_TAGS="$(gh release list --repo "$REPO" --limit 100 --json tagName --jq '.[].tagName' \
    | grep -v "^${TAG}\$" | tr '\n' ' ')"
fi

# Where this script lives. Resolved BEFORE the staging directory is entered,
# so the completeness check is found next to this script and not inside the
# staging directory.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

cd "$DIST"

echo "== Publishing $TAG to $REPO from $(pwd) =="

if ! gh release view "$TAG" --repo "$REPO" > /dev/null 2>&1; then
  gh release create "$TAG" --repo "$REPO" --target main \
    --title "OPEN-VERSE $TAG" \
    --notes "${NOTES:-OPEN-VERSE $TAG}" \
    || echo "::warning::Release $TAG already exists (created by a parallel run)"
fi

shopt -s nullglob
# The binaries of THIS release only. The staging directory also holds the
# previous releases' binaries (they are the fallback artifacts for a platform
# this release does not rebuild), and uploading those would put a 2.0.0
# installer inside the 2.0.3 release — a release whose assets no longer
# match its name. A binary joins this release only when its filename carries
# this release's version.
#
# There is no APK for the desktop builds, but the Android companion ships one
# and it belongs to this release when its filename carries the version.
VERSION="${TAG#v}"
for f in *.exe *.dmg *.zip *.AppImage *.apk *.blockmap; do
  [ -f "$f" ] || continue
  case "$f" in
    OPEN-VERSE-*)
      case "$f" in
        *"$VERSION"*) ;;
        *) echo "Skipping $f (not a $VERSION artifact)"; continue ;;
      esac
      ;;
  esac
  echo "Uploading $f"
  gh release upload "$TAG" "$f" --clobber --repo "$REPO"
done

# SHA256SUMS.txt and latest.json describe the WHOLE release: the checksum
# file lists every artifact and the manifest carries one entry per platform.
# A build that only produced SOME of the platforms (the public Linux CI
# builds the AppImage alone) would generate a partial pair, and uploading
# that would erase the other platforms' entries from a manifest that was
# complete. So they are only uploaded when the generated files really do
# describe every platform; the per-platform feeds are uploaded either way,
# because each one only describes its own platform.
if node "$SCRIPT_DIR/check-release-complete.mjs" .; then
  for f in SHA256SUMS.txt latest.json; do
    [ -f "$f" ] || continue
    echo "Uploading $f"
    gh release upload "$TAG" "$f" --clobber --repo "$REPO"
  done
else
  echo "::warning::the generated manifest/checksums do not describe every platform - skipping SHA256SUMS.txt and latest.json (they would describe a partial release)"
fi
for f in stable.yml stable-mac.yml stable-linux.yml latest.yml latest-mac.yml latest-linux.yml; do
  [ -f "$f" ] || continue
  echo "Uploading $f"
  gh release upload "$TAG" "$f" --clobber --repo "$REPO"
done

# Refresh the feeds of the releases whose clients are pinned to their own
# release directory, so those installs can see $TAG.
for pinned in $PINNED_TAGS; do
  if ! gh release view "$pinned" --repo "$REPO" > /dev/null 2>&1; then
    echo "::warning::Pinned release $pinned does not exist - skipping"
    continue
  fi
  for f in stable.yml stable-mac.yml stable-linux.yml latest.yml latest-mac.yml latest-linux.yml; do
    [ -f "$f" ] || continue
    echo "Refreshing $pinned/$f"
    gh release upload "$pinned" "$f" --clobber --repo "$REPO"
  done
done

echo "== Published $TAG =="
gh release view "$TAG" --repo "$REPO" --json assets --jq '.assets[] | "\(.name) \(.size)"'
