# Steel Ball Pet – open issues before (re)signing

Review date: 2026-12-07. Version reviewed: 1.5.0 (submitted to AMO as unlisted).
All items below are done for 1.5.1, except the sound licence check in item 6.
The old AMO listing was deleted, so 1.5.1 is uploaded as a new unlisted add-on.

## Must fix

1. ~~**Missing data-collection declaration**~~ (done) – `data_collection_permissions: none`
   is set under `browser_specific_settings.gecko`.
2. ~~**Source file is packaged**~~ (done) – `source/` is excluded via `webExt.ignoreFiles`
   in `package.json`.
3. ~~**Unique add-on ID**~~ (done) – `steel-ball@bensyfancy` (`steel-ball-pet@bensyfancy` belonged to a deleted AMO add-on and can't be reused).
4. ~~**Bump `version`**~~ (done: 1.5.1) – raise it before every signing; a version can't be
   signed twice.
5. ~~**API secret exposed**~~ (done) – the key and secret were regenerated. Next time, use
   `read -s` or environment variables set outside the shell history.

## Check

6. **Copyright / trademarks** – "steel ball" and the golden-ratio theme reference an existing
   anime/manga franchise. The franchise name no longer appears in any packaged file. Confirm
   all sounds in `assets/sounds/` (especially the `golden-ratio-*` files) are self-made or
   licensed (see `CREDITS.md`); clips from the show risk rejection.
7. ~~**Three.js**~~ (done) – `vendor/three.module.js` is the official, unminified r160 build
   from npm (`three@0.160.0`, verified by SHA-256), so no source submission is needed.
   Keep it unmodified.
8. **3D model licence** – CC BY-NC 4.0: credited in `CREDITS.md` and the settings page. The
   extension must stay free (no ads, payments or donations tied to it). Adding the model's
   own Sketchfab page URL to the credits would make the attribution complete.

## Planned: make the extension noticeable

The badge only appears when the pet is **off**, so inexperienced users may not know what the ball is.

9. **Welcome tab on install** (`runtime.onInstalled`): explain what the extension is, how to turn
   it off, hide it per site, and uninstall it.
10. **Identify on the page**: tooltip or right-click menu on the pocket/ball saying
   "Steel Ball Pet – settings / turn off".

## Already fine

- No network requests besides the extension's own files; no tracking or remote code; no `eval`.
- The only `innerHTML` (`src/content/pet.js`, the shadow-root template) is a fixed template inside a closed shadow root.
- Minimal permissions (`storage`, `activeTab`). `<all_urls>` content script is justified.
- Background message handler validates and clamps its inputs; pages can't reach it.
- On/off switch, "Hide on this site" and per-site list already exist.
