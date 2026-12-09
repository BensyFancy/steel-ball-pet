#!/bin/sh
# Submits the current version to addons.mozilla.org (listed: shown in the store, and
# Firefox updates installed copies from there), together with the store listing in
# amo-metadata.json. Once AMO has signed it, the .xpi is also published as a GitHub
# release and added to updates.json, so copies installed before the store listing
# (1.6.1 and older, which still check updates.json) move over to AMO updates.
#
# Usage:  npm run release
#           Signs the version in manifest.json, then publishes it.
#         npm run release -- path/to/signed.xpi
#           Publishes a .xpi that AMO already signed, e.g. one downloaded from the
#           Developer Hub after the version waited for review longer than web-ext
#           waits. Skips signing and needs no AMO credentials.
# Needs:  WEB_EXT_API_KEY and WEB_EXT_API_SECRET (AMO API credentials) in the
#         environment when signing, the GitHub CLI (gh) logged in, and a clean
#         main branch.
# Signing times are kept in .signing-times (one "version seconds kind" line per
# release, not committed). While AMO signs, a timer shows the time so far against the
# average of the last ten, e.g. "3:12 / 5:30".
set -eu
cd "$(dirname "$0")/.."

REPO="BensyFancy/steel-ball-pet"
ID="steel-ball@bensyfancy"
VERSION=$(node -p 'require("./manifest.json").version')
TAG="v$VERSION"

SIGNED="${1:-}"
TIMES=.signing-times      # "1.6.0 312 signed": seconds from upload to signed file
PENDING=.signing-pending  # "1.6.0 1765212000": an upload that web-ext gave up waiting for

# 312 -> "5:12"
dur() { printf "%d:%02d" $(($1 / 60)) $(($1 % 60)); }

# prints the average signing time of the last ten releases and what it's based on
estimate() {
  [ -s "$TIMES" ] || { echo "No signing times recorded yet."; return; }
  tail -n 10 "$TIMES" | awk '
    { n++; s += $2; if (n == 1 || $2 < lo) lo = $2; if ($2 > hi) hi = $2; if ($3 == "late") late++ }
    END {
      a = int(s / n + 0.5)
      printf "Signing usually takes %d:%02d (average of the last %d", int(a / 60), a % 60, n
      if (n > 1) printf "; %d:%02d to %d:%02d", int(lo / 60), lo % 60, int(hi / 60), hi % 60
      print ")."
      if (late) printf "%d of them timed out and count until the .xpi was published, so they may be high.\n", late
    }'
}
average() { [ -s "$TIMES" ] && tail -n 10 "$TIMES" | awk '{ s += $2; n++ } END { print int(s / n + 0.5) }'; }

# while signing: "  3:12 / 5:30" on the last line of the terminal, once a second
ticker() {
  avg=$(average || true)
  while :; do
    t=$(dur $(( $(date +%s) - START )))
    [ -n "$avg" ] && t="$t / $(dur "$avg")"
    printf '\r\033[K  %s' "$t" >&2
    sleep 1
  done
}

if [ -n "$SIGNED" ]; then
  [ -f "$SIGNED" ] || { echo "No such file: $SIGNED" >&2; exit 1; }
  # the version inside the .xpi must be the one in manifest.json
  XPI_VERSION=$(unzip -p "$SIGNED" manifest.json | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).version)')
  [ "$XPI_VERSION" = "$VERSION" ] \
    || { echo "$SIGNED is version $XPI_VERSION, but manifest.json says $VERSION." >&2; exit 1; }
  unzip -l "$SIGNED" | grep -q 'META-INF/mozilla.rsa' \
    || { echo "$SIGNED is not signed by AMO." >&2; exit 1; }
  # signing timed out earlier: count the time until now (at most what AMO took)
  if [ -s "$PENDING" ] && [ "$(cut -d' ' -f1 "$PENDING")" = "$VERSION" ]; then
    TOOK=$(( $(date +%s) - $(cut -d' ' -f2 "$PENDING") ))
    echo "$VERSION $TOOK late" >> "$TIMES"
    rm -f "$PENDING"
    echo "Recorded at most $(dur "$TOOK") for signing $VERSION (the time until now)."
  fi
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
  npx --yes web-ext lint

  echo "Submitting $VERSION to AMO (listed)..."
  estimate
  rm -rf web-ext-artifacts
  START=$(date +%s)
  echo "$VERSION $START" > "$PENDING"
  TICK=""
  if [ -t 2 ]; then ticker & TICK=$!; trap 'kill $TICK 2>/dev/null' EXIT; fi
  RC=$(mktemp)
  # web-ext's lines are printed above the timer line
  { npx --yes web-ext sign --channel=listed --amo-metadata=amo-metadata.json 2>&1; echo $? > "$RC"; } \
    | while IFS= read -r line; do printf '\r\033[K%s\n' "$line"; done
  if [ -n "$TICK" ]; then kill "$TICK" 2>/dev/null; wait "$TICK" 2>/dev/null || true; trap - EXIT; printf '\r\033[K' >&2; fi
  SIGN_OK=$(cat "$RC"); rm -f "$RC"
  if [ "$SIGN_OK" != 0 ]; then
    echo "Signing didn't finish. If the upload went through, the version is waiting for" >&2
    echo "review on AMO and goes live in the store by itself once it is approved." >&2
    echo "Then download the signed file from the Developer Hub and run" >&2
    echo "  npm run release -- path/to/downloaded.xpi" >&2
    echo "to publish it on GitHub and in updates.json for older installs." >&2
    exit 1
  fi
  XPI=$(ls web-ext-artifacts/*-"$VERSION".xpi)
  TOOK=$(( $(date +%s) - START ))
  echo "$VERSION $TOOK signed" >> "$TIMES"
  rm -f "$PENDING"
  echo "Signing took $(dur "$TOOK")."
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

echo "Done: $TAG is live on AMO and GitHub. Firefox offers it to installed copies at its next update check."
