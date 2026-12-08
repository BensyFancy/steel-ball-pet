#!/bin/sh
# Releases a new version in one go: raises the version in manifest.json, commits
# everything, then signs and publishes it with scripts/release.sh.
#
# Usage:  sh scripts/new-release.sh            (patch bump, e.g. 1.5.2 -> 1.5.3)
#         sh scripts/new-release.sh 1.6.0      (set an exact version)
#         sh scripts/new-release.sh --current  (release the version already in manifest.json)
# Asks for the AMO API key and secret if WEB_EXT_API_KEY / WEB_EXT_API_SECRET aren't set.
set -eu
cd "$(dirname "$0")/.."

[ "$(git branch --show-current)" = "main" ] || { echo "Switch to main first." >&2; exit 1; }

CURRENT=$(node -p 'require("./manifest.json").version')
case "${1:-}" in
  --current) NEW="$CURRENT" ;;
  "")        NEW=$(echo "$CURRENT" | awk -F. '{ printf "%d.%d.%d", $1, $2, $3 + 1 }') ;;
  *)         NEW="$1" ;;
esac

if git rev-parse -q --verify "refs/tags/v$NEW" >/dev/null; then
  echo "v$NEW is already released. Pass a newer version." >&2; exit 1
fi

if [ -z "${WEB_EXT_API_KEY:-}" ]; then
  printf "AMO API key (JWT issuer): "; read -r WEB_EXT_API_KEY
fi
if [ -z "${WEB_EXT_API_SECRET:-}" ]; then
  printf "AMO API secret: "; stty -echo; read -r WEB_EXT_API_SECRET; stty echo; echo
fi
export WEB_EXT_API_KEY WEB_EXT_API_SECRET

echo "Releasing $NEW (manifest.json says $CURRENT)."
git status --short
printf "Commit all of the above and release? [y/N] "; read -r OK
[ "$OK" = "y" ] || [ "$OK" = "Y" ] || { echo "Cancelled."; exit 1; }

if [ "$NEW" != "$CURRENT" ]; then
  sed -i '' "s/\"version\": \"$CURRENT\"/\"version\": \"$NEW\"/" manifest.json
fi
git add -A
git diff --cached --quiet || git commit -m "Steel Ball Pet $NEW"
git push origin main

sh scripts/release.sh
