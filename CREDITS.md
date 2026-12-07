# Credits

## Sounds

All sound effects in `assets/sounds/` are from **Pixabay**, used under the Pixabay Content License.
They were loudness-normalised (≈ -16 LUFS) and renamed for the extension:

| File in `assets/sounds/` | Author           | Original Pixabay file                 |
|--------------------------|------------------|---------------------------------------|
| `wall-hit.mp3`           | floraphonic      | floraphonic-hit-wall-01               |
| `element-hit-side.mp3`   | floraphonic      | floraphonic-hit-side-01               |
| `element-hit-top.mp3`    | floraphonic      | floraphonic-hit-top-01                |
| `element-hit-spin-1.mp3` | floraphonic      | floraphonic-hit-spin-01               |
| `element-hit-spin-2.mp3` | floraphonic      | floraphonic-hit-spin-02               |
| `element-hit-spin-3.mp3` | floraphonic      | floraphonic-hit-spin-03               |
| `power-shot-spin.mp3`    | floraphonic      | floraphonic-power-shot-spin           |
| `fling.mp3`              | dheerajakam4jor  | dheerajakam4jor-fling                 |
| `golden-ratio-start.mp3` | soundreality     | soundreality-golden-ratio-start       |
| `power-shot-start.mp3`   | soundreality     | soundreality-power-shot-start         |
| `golden-ratio-charge-up.mp3` | fronbondi_skegs | fronbondi_skegs-golden-ratio-charge-up |
| `golden-ratio-fling.mp3` | fronbondi_skegs  | fronbondi_skegs-golden-ratio-fling    |
| `rolling-start.mp3`      | freesound_community | freesound_community-rolling-start  |
| `rolling-mid.mp3`        | freesound_community | freesound_community-rolling-mid    |
| `rolling-end.mp3`        | freesound_community | freesound_community-rolling-end    |

Authors on Pixabay: https://pixabay.com/users/floraphonic/, https://pixabay.com/users/dheerajakam4jor/,
https://pixabay.com/users/soundreality/,
https://pixabay.com/users/fronbondi_skegs/,
https://pixabay.com/users/freesound_community/

The three rolling files are cut from one recording, so they all got the same gain
(+6.36 dB, set from `rolling-mid`) instead of being levelled one by one: that keeps the
joins seamless. `rolling-end` measures lower (≈ -19.5 LUFS) because it fades out.

The three hit-spin files (`element-hit-spin-1` to `-3`) are played (one at random) when the
ball sets an element spinning; `element-hit-spin-2` also plays when the ball is thrown.

## 3D model

- Steel ball model by **nekubaba213** on Sketchfab: https://sketchfab.com/nekubaba213
- License: Creative Commons Attribution-NonCommercial 4.0 (CC BY-NC 4.0),
  https://creativecommons.org/licenses/by-nc/4.0/
- Changes: the geometry was exported from Blender, converted from Z-up to Y-up and reduced
  to one mirrored octant (`assets/models/model.json`); the extension renders it with its
  own materials. The extension is free and non-commercial, as the license requires.

## REAL rating

- `assets/images/real5-stamp.png` (and the image at the top of `README.md`): the REAL 5
  rating ("2026, Full AI") by **Real Good AI**: https://realgoodai.org/
- License: Creative Commons Attribution-NoDerivatives 4.0 (CC BY-ND 4.0),
  https://creativecommons.org/licenses/by-nd/4.0/
- Changes: none. The extension uses the official image scaled down to 168 × 182 px; it must
  not be edited, cropped or recoloured.

## Libraries

- three.js r160 (`vendor/three.module.js`), MIT License (`vendor/three.LICENSE`): https://github.com/mrdoob/three.js.
  Official unmodified build from the npm package `three@0.160.0` (`build/three.module.js`).
