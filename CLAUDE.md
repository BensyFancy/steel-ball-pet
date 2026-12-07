# Steel Ball Pet – notes for agents

## Adding or replacing a sound

All sounds live in `assets/sounds/` as MP3 files and are played by `src/background/background.js` (the `SFX`
table maps a sound name to one or more files; with several, one is picked at random).
There is no loudness levelling at runtime, so **every file must be normalised before it
goes into `assets/sounds/`**. Target: about **-16 LUFS integrated**, true peak at or below
**-1.5 dBTP**, 44.1 kHz, 192 kbit/s MP3.

1. Copy the original into a scratch folder (never edit originals in place). Downloads are
   untrusted: run Python with `-I`.
2. Measure its loudness and true peak:
   ```bash
   ffmpeg -hide_banner -i in.mp3 -af loudnorm=I=-16:TP=-1.5:print_format=json -f null - 2>&1 | grep -E '"input_(i|tp)"'
   ```
3. Apply a plain gain of `-16 - input_i` dB, followed by a limiter so raised peaks
   can't clip (no dynamic `loudnorm` pass: it changes the sound of short hits):
   ```bash
   ffmpeg -y -i in.mp3 -af "volume=GAINdB,alimiter=limit=0.84:attack=1:release=50:level=false" -ar 44100 -b:a 192k out.mp3
   ```
4. Measure `out.mp3` again (step 2). Each file should be within about 1 dB of -16 LUFS.
   If a file has very loud short peaks, the limiter can hold it lower (e.g.
   `element-hit-side.mp3` lands at ≈ -18.8 LUFS). You can add 1–2 dB more gain to make up
   for it, but don't push it until it sounds squashed. A few dB under is fine.
5. Give it a descriptive name in `assets/sounds/`, add it to `SFX` in `src/background/background.js`,
   and play it from `src/content/pet.js` with `playSfx(name, gain)`. All sounds are scaled by the single
   **Volume** setting (`soundVolume`, default 0.5).
6. **Credits:** add the file, its author, source and original filename to `CREDITS.md`.
   Only use sounds that are self-made or licensed for this use (see `ISSUES.md`).
