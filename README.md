# Steel Ball Pet

A Firefox extension that puts a spinning green steel ball in a leather pocket on the
edge of your pages. Release it to roll around, hop onto page elements, spin images,
charge up power shots, and be held, spun and thrown.

## Features

- 3D ball (three.js) with a 2D fallback when WebGL isn't available
- Lands on and bumps into page elements; images it hits spin around
- Power shots and a rare golden spin
- Sound effects with one volume setting
- Settings in the toolbar popup: size, energy, bounciness, effects, pocket side,
  start mode, hide in fullscreen, and a per-site block or allow list

## Project layout

```
manifest.json            extension manifest (MV2)
src/
  background/            background script: plays all sounds, toolbar badge
  content/               content script (pet.js) and the 3D renderer (render.js)
  settings/              toolbar popup / options page
  shared/config.js       default settings and site-list helpers used by both
assets/
  icons/  images/  models/  sounds/
vendor/                  third-party code (three.js r160, unmodified)
source/                  Blender source of the model (not packaged)
scripts/release.sh       signs and publishes a release
updates.json             update manifest Firefox reads (see Releasing)
```

## Development

You need [Node.js](https://nodejs.org/). `web-ext` runs through `npx`, so nothing has to
be installed globally.

```bash
npx web-ext run       # start Firefox with the extension loaded and auto-reloading
npx web-ext lint --self-hosted   # check the manifest and code
npx web-ext build     # build the .zip into web-ext-artifacts/
```

The same commands are available as `npm start`, `npm run lint` and `npm run build`.
Files listed under `webExt.ignoreFiles` in `package.json` (sources, docs, tooling) are
left out of the package.

To try it without web-ext, open `about:debugging#/runtime/this-firefox`, click
**Load Temporary Add-on…** and choose `manifest.json`.

## Installing

Download the latest `.xpi` from
[Releases](https://github.com/BensyFancy/steel-ball-pet/releases) and open it in Firefox.
It updates itself from then on: Firefox checks `updates.json` in this repo about once a day.

## Releasing

The extension is signed through AMO as an unlisted add-on, so it can be installed
permanently without being listed on addons.mozilla.org. Only the owner of the AMO
account can sign it.

1. Raise `version` in `manifest.json` (a version can only be signed once) and commit.
2. Put your AMO API credentials in the environment, outside your shell history:
   ```bash
   read -s WEB_EXT_API_KEY && read -s WEB_EXT_API_SECRET && export WEB_EXT_API_KEY WEB_EXT_API_SECRET
   ```
3. Run `npm run release`.

[scripts/release.sh](scripts/release.sh) lints and signs the add-on, publishes the signed
`.xpi` as a GitHub release, and adds it to `updates.json`. Installed copies then update
themselves.

## Sounds

Every sound must be loudness-normalised before it is added. See `CLAUDE.md` for the
steps and `CREDITS.md` for the source and license of each file.

## Credits

See [CREDITS.md](CREDITS.md).
