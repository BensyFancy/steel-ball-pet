# Steel Ball Pet

<a href="https://realgoodai.org/"><img src="https://images.squarespace-cdn.com/content/v1/677c1269fe60517a0976d6fc/fbf2122d-5b3f-474d-8466-bc18298c15e2/5+REAL+rating%404x.png" width="110" align="right" alt="REAL 5 rating, 2026: Full AI"></a>

> [!WARNING]
> Steel Ball Pet was made with the help of **Claude Opus 5.5** from Anthropic. Every change
> is reviewed by a human, and no code is generated in autonomous workflows, to protect your
> security. Using this code for research is not advised.

<sub>REAL rating by [Real Good AI](https://realgoodai.org/), licensed under
[CC BY-ND 4.0](https://creativecommons.org/licenses/by-nd/4.0/).</sub>

A Firefox extension that puts a spinning green steel ball in a leather pocket on the
edge of your pages. Release it to roll around, hop onto page elements, spin images,
charge up power shots, and be held, spun and thrown.

## Features

- 3D ball (three.js) with a 2D fallback when WebGL isn't available
- Lands on and bumps into page elements; things it hits spin around
- Power shots and a rare golden spin
- Heavy Metal mode (off by default, asks first): hits smash page elements into falling
  pieces and impact cracks stay; only visual, with a corner button to repair the page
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
source/                  Blender file of the ball model (not packaged)
playground/              local test page that drives the pet (not packaged)
scripts/release.sh       signs and publishes a release
scripts/build-ball-model.py  builds the ball model in Blender (see the script)
scripts/render-logo.py   renders the icons from the ball model in Blender
amo-metadata.json        store listing and reviewer notes sent to AMO (see Releasing)
updates.json             update manifest for copies installed before the store listing
```

## Development

You need [Node.js](https://nodejs.org/). `web-ext` runs through `npx`, so nothing has to
be installed globally.

```bash
npx web-ext run       # start Firefox with the extension loaded and auto-reloading
npx web-ext lint      # check the manifest and code the way AMO does
npx web-ext build     # build the .zip into web-ext-artifacts/
```

The same commands are available as `npm start`, `npm run lint` and `npm run build`.
Files listed under `webExt.ignoreFiles` in `package.json` (sources, docs, tooling) are
left out of the package.

To try it without web-ext, open `about:debugging#/runtime/this-firefox`, click
**Load Temporary Add-on…** and choose `manifest.json`.

### Playground

`npm run playground` starts Firefox with the extension and opens `playground/index.html`.
It is a test page with stairs, images, text, moving and vanishing blocks. Its side panel
shows the pet's live state and can:

- force any behaviour (power shot, golden spin and so on)
- throw, drop or poke the ball (or drag on the page to throw it)
- fire impacts and play each sound
- slow time down, pause, and step single frames
- change settings for that tab only

Keyboard shortcuts are listed at the bottom of the panel. The page talks to the pet
through `window.postMessage`. That link (see "playground bridge" in `src/content/pet.js`)
only works on pages served from `localhost` that contain `<meta name="steel-ball-playground">`, and it never exposes the site lists.

## Installing

Install it from [addons.mozilla.org](https://addons.mozilla.org/firefox/search/?q=Steel%20Ball%20Pet).
Firefox keeps it up to date from there. Signed `.xpi` files of every version are also on
[Releases](https://github.com/BensyFancy/steel-ball-pet/releases).

Copies installed from GitHub before the store listing (1.6.1 and older) still check
`updates.json` in this repo. It points them to the AMO-signed release, which has no
`update_url`, so from then on they get updates from AMO like everyone else.

## Releasing

The extension is listed on addons.mozilla.org (AMO), in the Games & Entertainment
category. Only the owner of the AMO account can submit versions.

1. Raise `version` in `manifest.json` (a version can only be signed once) and commit.
2. Put your AMO API credentials in the environment, outside your shell history:
   ```bash
   read -s WEB_EXT_API_KEY && read -s WEB_EXT_API_SECRET && export WEB_EXT_API_KEY WEB_EXT_API_SECRET
   ```
3. Run `npm run release`.

[scripts/release.sh](scripts/release.sh) lints the add-on and submits it to AMO's listed
channel. Once AMO has signed it, the script publishes the signed `.xpi` as a GitHub release
and adds it to `updates.json` for the old self-hosted installs. Firefox then offers the
update to everyone.

Each submission also sends [amo-metadata.json](amo-metadata.json): the store summary,
description, category, links, license and notes for the reviewers. Edit the listing there,
not only in the Developer Hub, or the next release overwrites your changes. Screenshots
can only be added in the Developer Hub.

Listed versions are reviewed. Most are approved automatically within minutes, but a
version can also wait for a human reviewer.

While AMO signs, the script shows a timer with the time so far and the average of the last
ten releases, e.g. `3:12 / 5:30`. The times are kept in `.signing-times`, which stays on your
computer and isn't committed.

Signing usually takes a few minutes. If AMO takes longer than `web-ext` waits, the script
stops without publishing anything on GitHub, and the version stays in AMO's review queue.
It goes live in the store by itself once it is approved, so you can close the terminal.
Once the version is signed, download the `.xpi` from the
[Developer Hub](https://addons.mozilla.org/developers/addons) and publish it with
`npm run release -- path/to/downloaded.xpi` (no AMO credentials needed). That release's time
is then counted up to the moment you publish it, so it may be too high.

## Sounds

Every sound must be loudness-normalised before it is added. See `CLAUDE.md` for the
steps and `CREDITS.md` for the source and license of each file.

## License

The code is released under the [MIT License](LICENSE). The sounds and the
REAL rating image are third-party works under their own licenses; see
[CREDITS.md](CREDITS.md).

## Credits

See [CREDITS.md](CREDITS.md).
