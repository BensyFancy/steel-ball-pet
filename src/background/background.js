// Background script: plays every sound for the content scripts and keeps the
// toolbar button in step with the settings.
//
// Sounds are played here rather than in the page because pages can't load
// moz-extension:// media when their CSP forbids it (e.g. YouTube), and may block
// autoplay.
"use strict";

const SETTINGS_PAGE = "src/settings/settings.html";
const SOUND_DIR = "assets/sounds";

// ---------- toolbar button ----------
// The manifest already sets the settings page as the button's popup; set it again in
// case an older version of the add-on cleared it, and fall back to opening the
// options page if the popup is ever unavailable.
browser.browserAction.setPopup({ popup: browser.runtime.getURL(SETTINGS_PAGE) });
browser.browserAction.onClicked.addListener(() => {
  browser.runtime.openOptionsPage();
});

// Show an "off" badge on the button while the pet is disabled.
function updateBadge(enabled) {
  browser.browserAction.setBadgeText({ text: enabled ? "" : "off" });
  browser.browserAction.setBadgeBackgroundColor({ color: "#555" });
}

browser.storage.local.get({ enabled: true }).then(({ enabled }) => updateBadge(enabled));
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.enabled) updateBadge(changes.enabled.newValue);
});

// ---------- audio graph ----------
// The files are already loudness-normalised (about -16 LUFS each), so they all play
// at the same level; a limiter at the end keeps overlapping hits from clipping.
const ctx = new AudioContext();
const limiter = ctx.createDynamicsCompressor();
limiter.threshold.value = -3;
limiter.knee.value = 0;
limiter.ratio.value = 20;
limiter.attack.value = 0.002;
limiter.release.value = 0.1;
limiter.connect(ctx.destination);

/** Clamps a volume to 0..1. */
const clampVolume = (v) => Math.max(0, Math.min(1, Number(v) || 0));
/** Accepts a playback rate in 0.5..2, otherwise plays at normal speed. */
const clampRate = (r) => (r >= 0.5 && r <= 2 ? r : 1);

/** Accepts a lead time in 0..10 s, otherwise plays at once. */
const clampEndIn = (t) => (t > 0 && t <= 10 ? t : 0);

// The audio context is suspended a few seconds after the last sound ends, so the
// audio thread doesn't keep running while nothing plays. One housekeeping timer runs
// only while the context does: it suspends it and cuts rolls that went quiet.
const SUSPEND_AFTER = 3;   // s of silence
let busyUntil = 0;         // ctx time when the last started sound ends
let housekeeping = 0;
let suspending = false;    // a suspend() was asked for and hasn't been undone yet

function resumeAudio() {
  // also after a suspend that is still pending (state still reads "running" then)
  if (ctx.state === "suspended" || suspending) { suspending = false; ctx.resume().catch(() => {}); }
  if (!housekeeping) housekeeping = setInterval(tidyUp, 500);
}
/** Notes that a sound plays until `end` (ctx time). */
function busy(end) {
  busyUntil = Math.max(busyUntil, end);
}

// ---------- sound files ----------
// Each name maps to one or more files; with several, one is picked at random.
const SFX = {
  "power-shot-start": ["power-shot-start"],
  "power-shot-spin": ["power-shot-spin"],
  "golden-ratio-start": ["golden-ratio-start"],
  "golden-ratio-charge-up": ["golden-ratio-charge-up"],
  "golden-ratio-fling": ["golden-ratio-fling"],
  "wall-hit": ["wall-hit"],
  "element-hit-top": ["element-hit-top"],
  "element-hit-side": ["element-hit-side"],
  "element-hit-spin": ["element-hit-spin-1", "element-hit-spin-2", "element-hit-spin-3"],
  "throw": ["element-hit-spin-2"],
  "fling": ["fling"],
  // the floor-roll voice (see "rolling sound" below), not played through playSfx
  "rolling-start": ["rolling-start"],
  "rolling-mid": ["rolling-mid"],
  "rolling-end": ["rolling-end"],
};

// Long sounds that only the rare power shot / golden spin play are kept as MP3 and
// decoded on first use (a decoded second of stereo takes about 350 KB); they are
// dropped again after a while unused. When one is first asked for, the sounds that
// follow it in the same move are decoded too, so they're ready in time.
const LAZY = new Set(["power-shot-start", "golden-ratio-start", "golden-ratio-charge-up", "golden-ratio-fling"]);
const FOLLOWS = { "golden-ratio-start": ["golden-ratio-charge-up", "golden-ratio-fling"] };
const LAZY_KEEP = 60;   // s a decoded lazy sound is kept after it was last played

const buffers = {};   // name -> [AudioBuffer, ...] (empty while not decoded)
const encoded = {};   // lazy name -> Promise of [ArrayBuffer, ...]
const decoding = {};  // lazy name -> Promise while decoding
const lastUsed = {};  // lazy name -> performance.now() of its last play

const fetchSound = (file) => fetch(browser.runtime.getURL(`${SOUND_DIR}/${file}.mp3`)).then((r) => r.arrayBuffer());
const loadFailed = (file) => (err) => console.warn("Steel Ball: couldn't load sound", file, err);

for (const [name, files] of Object.entries(SFX)) {
  buffers[name] = [];
  if (LAZY.has(name)) {
    encoded[name] = Promise.all(files.map(fetchSound));
    encoded[name].catch(loadFailed(files.join(", ")));
    continue;
  }
  for (const file of files) {
    fetchSound(file)
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => buffers[name].push(buffer))
      .catch(loadFailed(file));
  }
}

/** Decodes a lazy sound (once); resolves when it can be played. */
function decodeLazy(name) {
  lastUsed[name] = performance.now();
  if (buffers[name].length) return Promise.resolve();
  if (!decoding[name]) {
    // decodeAudioData detaches the data it's given, so decode a copy and keep the MP3
    decoding[name] = encoded[name]
      .then((list) => Promise.all(list.map((data) => ctx.decodeAudioData(data.slice(0)))))
      .then((decoded) => { buffers[name] = decoded; })
      .catch(loadFailed(name))
      .finally(() => { delete decoding[name]; });
  }
  return decoding[name];
}
function dropUnusedLazy() {
  const t = performance.now();
  for (const name of LAZY) {
    if (buffers[name].length && t - (lastUsed[name] || 0) > LAZY_KEEP * 1000 && !isPlaying(name)) buffers[name] = [];
  }
}

// ---------- one-shot effects ----------
const MAX_VOICES = 12;
const playing = new Map();   // live source -> sound name (several can overlap)
const stops = {};            // name -> how often it was stopped (cancels plays still decoding)
const isPlaying = (name) => { for (const n of playing.values()) if (n === name) return true; return false; };

/**
 * Plays a sound once.
 * endIn (seconds): line the sound up so it ENDS that far from now. Used by the
 * power shot so the spin-up sound finishes exactly when the ball launches.
 */
function playSfx(name, volume, endIn = 0, rate = 1, skip = 0) {
  const list = buffers[name];
  if (!list || !(volume > 0) || playing.size >= MAX_VOICES) return;
  if (LAZY.has(name)) {
    for (const next of FOLLOWS[name] || []) decodeLazy(next);
    if (!list.length) {
      // not decoded yet: play it once it is, as if it had started on time
      const asked = performance.now(), stopped = stops[name] || 0;
      decodeLazy(name).then(() => {
        if ((stops[name] || 0) !== stopped || !buffers[name].length) return;
        const late = (performance.now() - asked) / 1000;
        if (endIn > late) playSfx(name, volume, endIn - late, rate);
        else playSfx(name, volume, 0, rate, late * rate);
      });
      return;
    }
    lastUsed[name] = performance.now();
  }
  if (!list.length) return;
  const buffer = list[Math.floor(Math.random() * list.length)];
  resumeAudio();

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  const gain = ctx.createGain();
  gain.gain.value = volume;
  src.connect(gain).connect(limiter);

  const duration = buffer.duration / rate;
  let delay = 0, offset = Math.min(skip, buffer.duration);
  if (endIn > 0) {
    if (duration > endIn) offset = Math.max(offset, (duration - endIn) * rate);   // too long: skip its start (offset is in buffer time)
    else delay = endIn - duration;                               // too short: start it later
  }
  playing.set(src, name);
  src.onended = () => { playing.delete(src); gain.disconnect(); };
  src.start(ctx.currentTime + delay, offset);
  busy(ctx.currentTime + delay + (buffer.duration - offset) / rate);
}

function stopSfx(name) {
  stops[name] = (stops[name] || 0) + 1;
  for (const [src, n] of playing) {
    if (n !== name) continue;
    try { src.stop(); } catch (_) {}
    playing.delete(src);
  }
}

// ---------- rolling sound ----------
// One voice: rolling-start, then rolling-mid looped (gapless) for as long as the
// ball rolls, then rolling-mid is cut and rolling-end follows at once. The three
// files are cut from one recording, so the switch is hardly audible. The pitch
// (playback rate) follows the ball's speed. Each tab has its own voice, so one
// page's messages can never stop or bend another page's roll.
const rolls = new Map();   // "tab:frame" -> { gain, start, mid, midAt, rate, heardAt }
const ROLL_TIMEOUT = 1.5;  // s without a message from the page: it's gone, cut its loop
const RAMP = 0.006;        // tiny fades at the cuts so they don't click

function rollSource(name, rate) {
  const list = buffers[name];
  if (!list || !list.length) return null;
  const src = ctx.createBufferSource();
  src.buffer = list[0];
  src.playbackRate.value = rate;
  return src;
}

function rollStart(key, volume, rate) {
  rollStop(key, false);
  if (!(volume > 0)) return;
  resumeAudio();
  const t = ctx.currentTime;
  const gain = ctx.createGain();
  gain.gain.value = volume;
  gain.connect(limiter);
  const start = rollSource("rolling-start", rate);
  const mid = rollSource("rolling-mid", rate);
  if (!mid) { gain.disconnect(); return; }
  mid.loop = true;
  mid.connect(gain);
  let midAt = t;
  if (start) {
    start.connect(gain);
    start.start(t);
    midAt = t + start.buffer.duration / rate;   // start keeps its rate, so this stays exact
  }
  mid.start(midAt);
  busy(midAt);
  rolls.set(key, { gain, start, mid, midAt, rate, heardAt: performance.now() });
}

function rollRate(key, rate) {
  const roll = rolls.get(key);
  if (!roll) return;
  roll.rate = rate;
  roll.heardAt = performance.now();
  // only once mid runs: changing start's rate would move mid's start time
  if (ctx.currentTime >= roll.midAt) roll.mid.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.05);
}

function rollStop(key, withEnd = true) {
  const roll = rolls.get(key);
  if (!roll) return;
  const { gain, start, mid } = roll;
  const t = ctx.currentTime;
  const rate = mid.playbackRate.value || roll.rate;
  rolls.delete(key);

  // cut the start/mid layer with a few-ms fade, and bring in the end straight away
  const cut = ctx.createGain();
  gain.disconnect();
  gain.connect(cut).connect(limiter);
  cut.gain.setValueAtTime(1, t);
  cut.gain.linearRampToValueAtTime(0, t + RAMP);
  try { mid.stop(t + RAMP); } catch (_) {}
  if (start) try { start.stop(t + RAMP); } catch (_) {}
  mid.onended = () => { gain.disconnect(); cut.disconnect(); };
  if (!withEnd) return;

  const end = rollSource("rolling-end", rate);
  if (!end) return;
  const endGain = ctx.createGain();
  endGain.gain.setValueAtTime(0, t);
  endGain.gain.linearRampToValueAtTime(gain.gain.value, t + RAMP);
  end.connect(endGain).connect(limiter);
  end.onended = () => endGain.disconnect();
  end.start(t);
  busy(t + end.buffer.duration / rate);
}

// ---------- messages from the content script ----------
browser.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg.type !== "string") return;
  const key = senderKey(sender);
  switch (msg.type) {
    case "steelball-sfx":
      playSfx(String(msg.name), clampVolume(msg.volume), clampEndIn(Number(msg.endIn)), clampRate(Number(msg.rate)));
      break;
    case "steelball-sfx-stop":
      stopSfx(String(msg.name));
      break;
    case "steelball-roll-start":
      rollStart(key, clampVolume(msg.volume), clampRate(Number(msg.rate)));
      break;
    case "steelball-roll-rate":
      rollRate(key, clampRate(Number(msg.rate)));
      break;
    case "steelball-roll-stop":
      rollStop(key, msg.end !== false);
      break;
  }
});

function senderKey(sender) {
  return sender && sender.tab ? `${sender.tab.id}:${sender.frameId || 0}` : "-1:0";
}

// Each page keeps a port open; when it disconnects (tab closed, navigated, reloaded,
// content script unloaded) its loop is cut, even if its stop message was lost.
browser.runtime.onConnect.addListener((port) => {
  if (port.name !== "steelball-page") return;
  const key = senderKey(port.sender);
  port.onDisconnect.addListener(() => rollStop(key, false));
});

// A tab closed mid-roll: cut the loops of all its frames.
browser.tabs.onRemoved.addListener((id) => {
  for (const key of [...rolls.keys()]) if (key.startsWith(`${id}:`)) rollStop(key, false);
});

function tidyUp() {
  // Watchdog: the page re-sends the roll rate as a keep-alive, so a roll that has gone
  // quiet belongs to a page that can no longer stop it.
  const t = performance.now();
  for (const [key, roll] of [...rolls]) if (t - roll.heardAt > ROLL_TIMEOUT * 1000) rollStop(key, false);
  dropUnusedLazy();
  // all quiet for a while: suspend the context and stop this timer until the next sound
  if (!rolls.size && !playing.size && (ctx.state !== "running" || ctx.currentTime > busyUntil + SUSPEND_AFTER)) {
    if (ctx.state === "running") { suspending = true; ctx.suspend().catch(() => {}); }
    clearInterval(housekeeping);
    housekeeping = 0;
  }
}
// the context may start running on its own; check it once so it gets suspended too
resumeAudio();

// Extension disabled, removed or reloaded: silence everything at once.
function silenceAll() {
  for (const key of [...rolls.keys()]) rollStop(key, false);
  for (const src of playing.keys()) try { src.stop(); } catch (_) {}
  playing.clear();
  clearInterval(housekeeping);
  ctx.close().catch(() => {});
}
window.addEventListener("pagehide", silenceAll);
window.addEventListener("unload", silenceAll);
if (browser.runtime.onSuspend) browser.runtime.onSuspend.addListener(silenceAll);
