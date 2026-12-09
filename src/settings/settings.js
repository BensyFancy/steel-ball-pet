// Settings UI (toolbar popup + add-on options page). Changes apply live in all tabs.
// DEFAULTS and the site-list helpers come from ../shared/config.js, loaded first.
"use strict";

const { DEFAULTS, parseSiteList, hostMatches, siteListKey, shownOnHost } = globalThis.SteelBallConfig;

const $ = (id) => document.getElementById(id);
const pct = (v) => `${Math.round(v * 100)}%`;
let S = { ...DEFAULTS };
let currentHost = null;

// ---------- derived (UI-only) values ----------
const derived = {
  spinPreset: (s) => (s.spinImages ? s.spinLength : 0),
  startMode: (s) => (!s.startInPocket ? "out" : s.autoLaunch ? "launch" : "pocket"),
};
const toStorage = {
  spinPreset: (v) => (Number(v) === 0 ? { spinImages: false } : { spinImages: true, spinLength: Number(v) }),
  startMode: (v) => ({ startInPocket: v !== "out", autoLaunch: v === "launch" }),
};

// ---------- rendering ----------
function setSeg(seg, value) {
  const btns = [...seg.querySelectorAll("button")];
  // pick the exact match, or the nearest preset for values set by older versions
  let best = btns.find((b) => b.dataset.v === String(value));
  if (!best && !isNaN(Number(value))) {
    best = btns.reduce((a, b) => (Math.abs(b.dataset.v - value) < Math.abs(a.dataset.v - value) ? b : a));
  }
  for (const b of btns) {
    const on = b === best;
    b.classList.toggle("on", on);
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", on);
  }
}

function render() {
  const s = S;
  document.body.classList.toggle("off", !s.enabled);
  $("enabled").checked = s.enabled;
  $("effect").checked = s.effect > 0;
  $("interact").checked = s.interact;
  $("hideFullscreen").checked = s.hideFullscreen;
  $("heavyMetal").checked = s.heavyMetal;
  $("goldenForever").checked = s.goldenForever;
  $("size").value = s.size;
  $("size-out").textContent = `${s.size * 2} px`;
  $("soundVolume").value = s.soundVolume;
  $("soundVolume-out").textContent = s.soundVolume > 0 ? pct(s.soundVolume) : "Muted";
  $("sound-desc").textContent = s.soundVolume > 0 ? `Volume ${pct(s.soundVolume)}` : "Muted";
  for (const seg of document.querySelectorAll(".seg")) {
    const k = seg.dataset.key;
    setSeg(seg, derived[k] ? derived[k](s) : s[k]);
  }
  const key = siteListKey(s);
  if (document.activeElement !== $("disabledSites")) $("disabledSites").value = s[key];
  $("sites-label").textContent = s.siteMode === "allow" ? "Shown only on these sites" : "Hidden on these sites";
  const n = parseSiteList(s[key]).length;
  $("sites-desc").textContent = s.siteMode === "allow"
    ? `Only on ${n} site${n === 1 ? "" : "s"}`
    : n ? `Hidden on ${n} site${n === 1 ? "" : "s"}` : "Everywhere";
  renderStatus();
}

function renderStatus() {
  const s = S;
  const bar = $("site-bar");
  if (currentHost) {
    bar.hidden = false;
    const on = shownOnHost(s, currentHost);
    $("site-name").textContent = currentHost;
    $("site-name").classList.toggle("muted", !on);
    $("site").textContent = on ? "Hide on this site" : "Show on this site";
  } else {
    bar.hidden = true;
  }
  let text;
  if (!s.enabled) text = "Turned off everywhere";
  else if (currentHost) text = shownOnHost(s, currentHost) ? "Active on this page" : "Hidden on this site";
  else text = "Active";
  $("status").textContent = text;
}

// ---------- saving ----------
async function save(patch) {
  Object.assign(S, patch);
  render();
  await browser.storage.local.set(patch);
}

function toggleSite() {
  const key = siteListKey(S);
  let list = parseSiteList(S[key]);
  if (hostMatches(list, currentHost)) list = list.filter((d) => !hostMatches([d], currentHost));
  else list.push(currentHost);
  save({ [key]: list.join("\n") });
}

// ---------- remembering open sections ----------
function restorePanels() {
  let open;
  try { open = JSON.parse(localStorage.getItem("openPanels")); } catch (_) {}
  if (!Array.isArray(open)) return;
  for (const d of document.querySelectorAll("details[data-panel]")) d.open = open.includes(d.dataset.panel);
}
function rememberPanels() {
  const open = [...document.querySelectorAll("details[data-panel]")].filter((d) => d.open).map((d) => d.dataset.panel);
  try { localStorage.setItem("openPanels", JSON.stringify(open)); } catch (_) {}
}

// ---------- init ----------
async function init() {
  S = { ...DEFAULTS, ...(await browser.storage.local.get(DEFAULTS)) };
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    const u = tab && tab.url ? new URL(tab.url) : null;
    if (u && /^https?:$/.test(u.protocol)) currentHost = u.hostname.toLowerCase();
  } catch (_) { /* options page in its own tab / no access */ }
  $("version").textContent = `Version ${browser.runtime.getManifest().version}`;
  $("credits-open").addEventListener("click", () => $("credits").showModal());
  restorePanels();
  render();

  $("enabled").addEventListener("change", (e) => save({ enabled: e.target.checked }));
  $("effect").addEventListener("change", (e) => save({ effect: e.target.checked ? 1 : 0 }));
  $("interact").addEventListener("change", (e) => save({ interact: e.target.checked }));
  $("hideFullscreen").addEventListener("change", (e) => save({ hideFullscreen: e.target.checked }));
  $("goldenForever").addEventListener("change", (e) => save({ goldenForever: e.target.checked }));
  // Heavy Metal: turning it on needs the user to accept the warning first
  const warn = $("heavy-warning");
  $("heavyMetal").addEventListener("change", (e) => {
    if (!e.target.checked) { save({ heavyMetal: false }); return; }
    e.target.checked = false;
    warn.returnValue = "";
    warn.showModal();
  });
  warn.addEventListener("close", () => { if (warn.returnValue === "ok") save({ heavyMetal: true }); });
  $("size").addEventListener("input", (e) => save({ size: Number(e.target.value) }));
  $("soundVolume").addEventListener("input", (e) => save({ soundVolume: Number(e.target.value) }));
  $("test-sound").addEventListener("click", () => {
    browser.runtime.sendMessage({ type: "steelball-sfx", name: "wall-hit", volume: S.soundVolume }).catch(() => {});
  });

  for (const seg of document.querySelectorAll(".seg")) {
    const k = seg.dataset.key;
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const raw = b.dataset.v;
      const v = isNaN(Number(raw)) ? raw : Number(raw);
      save(toStorage[k] ? toStorage[k](v) : { [k]: v });
    });
  }

  let t = 0;
  $("disabledSites").addEventListener("input", (e) => {
    clearTimeout(t);
    const key = siteListKey(S);
    t = setTimeout(() => save({ [key]: e.target.value }), 300);
  });
  $("site").addEventListener("click", toggleSite);

  for (const d of document.querySelectorAll("details[data-panel]")) d.addEventListener("toggle", rememberPanels);

  $("reset").addEventListener("click", () => {
    if (!confirm("Reset all settings to their defaults? Your site lists are kept.")) return;
    save({ ...DEFAULTS, disabledSites: S.disabledSites, allowedSites: S.allowedSites, siteMode: S.siteMode });
  });

  // another popup / tab changed something
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const k of Object.keys(changes)) if (k in DEFAULTS) S[k] = changes[k].newValue ?? DEFAULTS[k];
    render();
  });
}

init();
