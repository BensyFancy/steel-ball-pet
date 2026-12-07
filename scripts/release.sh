#!/bin/sh
# Signs the current version on AMO (unlisted), publishes the signed .xpi as a GitHub
# release and adds it to updates.json, from which installed copies update themselves.
#
# Usage:  npm run release
#           Signs the version in manifest.json, then publishes it.
#         npm run release -- path/to/signed.xpi
#           Publishes a .xpi that AMO already signed, e.g. one downloaded from the
#           Developer Hub after signing took longer than web-ext waits. Skips signing
#           and needs no AMO credentials.
# Needs:  WEB_EXT_API_KEY and WEB_EXT_API_SECRET (AMO API credentials) in the
#         environment when signing, the GitHub CLI (gh) logged in, and a clean
#         main branch.
set -eu
cd "$(dirname "$0")/.."

REPO="BensyFancy/steel-ball-pet"
ID="steel-ball@bensyfancy"
VERSION=$(node -p 'require("./manifest.json").version')
TAG="v$VERSION"

SIGNED="${1:-}"

if [ -n "$SIGNED" ]; then
  [ -f "$SIGNED" ] || { echo "No such file: $SIGNED" >&2; exit 1; }
  # the version inside the .xpi must be the one in manifest.json
  XPI_VERSION=$(unzip -p "$SIGNED" manifest.json | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).version)')
  [ "$XPI_VERSION" = "$VERSION" ] \
    || { echo "$SIGNED is version $XPI_VERSION, but manifest.json says $VERSION." >&2; exit 1; }
  unzip -l "$SIGNED" | grep -q 'META-INF/mozilla.rsa' \
    || { echo "$SIGNED is not signed by AMO." >&2; exit 1; }
else
  [ -n "${WEB_EXT_API_KEY:-}" ] && [ -n "${WEB_EXT_API_SECRET:-}" ] \
    || { echo "Set WEB_EXT_API_KEY and WEB_EXT_API_SECRET first." >&2; exit 1; }
fi
[ "$(git branch --show-current)" = "main" ] || { echo "Switch to main first." >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Commit or stash your changes first." >&2; exit 1; }
git rev-parse -q --verify "refs/tags/$TAG" >/dev/null \
  && { echo "$TAG already exists: raise \"version\" in manifest.json." >&2; exit 1; }

if [ -n "$SIGNED" ]; then
  XPI="$SIGNED"
  mkdir -p web-ext-artifacts
else
  echo "Linting..."
  npx --yes web-ext lint --self-hosted

  echo "Signing $VERSION on AMO (unlisted)..."
  rm -rf web-ext-artifacts
  if ! npx --yes web-ext sign --channel=unlisted; then
    echo "Signing didn't finish. If the upload went through, it stays queued on AMO:" >&2
    echo "download the signed file from the Developer Hub once it's ready and run" >&2
    echo "  npm run release -- path/to/downloaded.xpi" >&2
    exit 1
  fi
  XPI=$(ls web-ext-artifacts/*-"$VERSION".xpi)
fi
HASH=$(shasum -a 256 "$XPI" | cut -d' ' -f1)
ASSET="steel-ball-pet-$VERSION.xpi"
cp "$XPI" "web-ext-artifacts/$ASSET"

echo "Publishing GitHub release $TAG..."
git tag "$TAG"
git push origin "$TAG"
gh release create "$TAG" "web-ext-artifacts/$ASSET" --repo "$REPO" --title "$TAG" --generate-notes

echo "Updating updates.json..."
LINK="https://github.com/$REPO/releases/download/$TAG/$ASSET" HASH="$HASH" VERSION="$VERSION" ID="$ID" node -e '
  const fs = require("fs");
  const file = "updates.json";
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const list = data.addons[process.env.ID].updates;
  list.push({ version: process.env.VERSION, update_link: process.env.LINK, update_hash: "sha256:" + process.env.HASH });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
'
git add updates.json
git commit -m "Release $TAG"
git push origin main

echo "Done: $TAG is live. Installed copies pick it up at their next update check."
