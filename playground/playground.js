// Playground controls: talks to the pet's content script through window.postMessage
// (see "playground bridge" in src/content/pet.js).
"use strict";

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

// ---------- bridge ----------
let nextId = 1;
let connected = false;
let lastState = null;
let lastStateAt = 0;

function send(cmd, args = {}) {
  const id = nextId++;
  window.postMessage({ steelball: "cmd", id, cmd, args }, "*");
  return id;
}

window.addEventListener("message", (e) => {
  if (e.source !== window || !e.data) return;
  if (e.data.steelball === "state") onState(e.data);
  else if (e.data.steelball === "reply") onReply(e.data);
});

function onReply(r) {
  if (r.cmd === "ready") { setConnected(true); return; }
  if (r.cmd === "hello") return;
  if (r.error) log(`${r.cmd}: ${r.error}`, true);
  else log(r.cmd);
}

function setConnected(on) {
  if (on === connected) return;
  connected = on;
  const c = $("#conn");
  c.classList.toggle("on", on);
  c.classList.toggle("off", !on);
  c.textContent = on ? "connected" : "not connected";
  $("#notConnected").hidden = on;
}
// the content script may already be running (it loads at document_idle); say hello,
// and keep checking that state reports still arrive
send("hello");
setInterval(() => {
  if (performance.now() - lastStateAt > 1500) { setConnected(false); send("hello"); }
}, 1000);

function log(text, err = false) {
  const li = document.createElement("li");
  li.textContent = `${new Date().toLocaleTimeString()}  ${text}`;
  if (err) li.className = "err";
  const list = $("#log");
  list.prepend(li);
  while (list.children.length > 60) list.lastChild.remove();
}

// ---------- state readout ----------
const fmt = (v, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : "–");
function onState(s) {
  lastState = s;
  lastStateAt = performance.now();
  setConnected(true);
  const vals = {
    pocket: s.pocket + (s.held ? " (held)" : "") + (s.visible ? "" : " (hidden)"),
    behavior: s.behavior,
    grounded: s.grounded ? "yes" : "no",
    onEl: s.onEl || (s.grounded ? "floor" : "–"),
    golden: s.golden || "–",
    pos: `${fmt(s.x)}, ${fmt(s.y)}`,
    vel: `${fmt(s.vx)}, ${fmt(s.vy)}  (${fmt(Math.hypot(s.vx, s.vy))})`,
    spinY: `${fmt(s.spinY, 1)} rad/s`,
    renderer: s.renderer,
    fps: fmt(s.fps),
    platforms: String(s.platforms),
    fx: String(s.fx),
  };
  for (const [k, v] of Object.entries(vals)) {
    const dd = $(`#state [data-k="${k}"]`);
    if (dd.textContent !== v) {
      dd.textContent = v;
      if (k === "behavior" || k === "pocket" || k === "golden") flash(dd);
    }
  }
  $("#pauseBtn").classList.toggle("active", s.paused);
  $("#pauseBtn").textContent = s.paused ? "Resume" : "Pause";
  syncTime(s.timeScale);
  syncSettings(s.settings);
}
function flash(el) {
  el.classList.add("flash");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("flash"), 500);
}

// ---------- simple buttons ----------
document.addEventListener("click", (e) => {
  const b = e.target.closest("#panel button");
  if (!b) return;
  if (b.dataset.cmd) send(b.dataset.cmd, b.dataset.args ? JSON.parse(b.dataset.args) : {});
  if (b.dataset.behavior) send("behavior", { name: b.dataset.behavior });
  if (b.dataset.dir) {
    const [dx, dy] = b.dataset.dir.split(",").map(Number), sp = Number($("#speed").value), l = Math.hypot(dx, dy);
    send("throw", { vx: (dx / l) * sp, vy: (dy / l) * sp });
  }
  if (b.dataset.preset) {
    $("#speed").value = { soft: 800, hard: 3200, max: 9000 }[b.dataset.preset];
    $("#speed").dispatchEvent(new Event("input"));
  }
  if (b.dataset.time) { $("#timeScale").value = b.dataset.time; sendTime(); }
});

// ---------- sliders with readouts ----------
function bindOut(input, out, f = (v) => v) {
  const upd = () => { out.textContent = f(input.value); };
  input.addEventListener("input", upd);
  upd();
}
bindOut($("#speed"), $("#speedOut"), (v) => `${v} px/s`);
bindOut($("#impact"), $("#impactOut"), (v) => `${v} px/s`);
bindOut($("#timeScale"), $("#timeOut"), (v) => `${Number(v).toFixed(2)}×`);
$("#impactBtn").addEventListener("click", () => send("impact", { speed: Number($("#impact").value) }));

// ---------- time ----------
function sendTime() {
  $("#timeScale").dispatchEvent(new Event("input"));
  send("time", { scale: Number($("#timeScale").value) });
}
$("#timeScale").addEventListener("change", sendTime);
$("#timeScale").addEventListener("input", () => send("time", { scale: Number($("#timeScale").value) }));
function togglePause() { send("time", { paused: !(lastState && lastState.paused) }); }
$("#pauseBtn").addEventListener("click", togglePause);
$("#stepBtn").addEventListener("click", () => send("step", { frames: 1 }));
function syncTime(scale) {
  const el = $("#timeScale");
  if (document.activeElement === el || Math.abs(Number(el.value) - scale) < 1e-3) return;
  el.value = scale;
  el.dispatchEvent(new Event("input"));
}

// ---------- sounds ----------
const SOUNDS = ["power-shot-start", "power-shot-spin", "golden-ratio-start", "golden-ratio-charge-up", "golden-ratio-fling",
  "wall-hit", "element-hit-top", "element-hit-side", "element-hit-spin", "throw", "fling"];
for (const name of SOUNDS) {
  const b = document.createElement("button");
  b.textContent = name;
  b.dataset.cmd = "sfx";
  b.dataset.args = JSON.stringify({ name });
  $("#sounds").append(b);
}

// ---------- settings (this tab only) ----------
const SETTINGS = [
  { key: "size", label: "Size", min: 12, max: 120, step: 1 },
  { key: "energy", label: "Energy", min: 0.25, max: 3, step: 0.05 },
  { key: "bounce", label: "Bounce", min: 0, max: 0.95, step: 0.05 },
  { key: "effect", label: "Effects", min: 0, max: 2, step: 0.1 },
  { key: "shotFreq", label: "Power shot frequency", min: 0, max: 5, step: 0.1 },
  { key: "goldenFreq", label: "Golden spin frequency", min: 0, max: 10, step: 0.1 },
  { key: "spinLength", label: "Spin length (s)", min: 0.5, max: 30, step: 0.5 },
  { key: "soundVolume", label: "Volume", min: 0, max: 1, step: 0.05 },
  { key: "enabled", label: "Enabled", type: "bool" },
  { key: "interact", label: "Interact with page", type: "bool" },
  { key: "spinImages", label: "Spin images", type: "bool" },
  { key: "hideFullscreen", label: "Hide in fullscreen", type: "bool" },
  { key: "heavyMetal", label: "Heavy Metal", type: "bool" },
  { key: "goldenForever", label: "Golden spin forever", type: "bool" },
  { key: "pocketSide", label: "Pocket side", type: "select", options: ["right", "left"] },
];
const settingInputs = {};
for (const s of SETTINGS) {
  const label = document.createElement("label");
  let input;
  if (s.type === "bool") {
    label.className = "check";
    input = document.createElement("input");
    input.type = "checkbox";
    input.addEventListener("change", () => send("set", { key: s.key, value: input.checked }));
    label.append(input, " " + s.label);
  } else if (s.type === "select") {
    input = document.createElement("select");
    for (const o of s.options) input.append(new Option(o, o));
    input.addEventListener("change", () => send("set", { key: s.key, value: input.value }));
    label.append(s.label, input);
  } else {
    input = document.createElement("input");
    Object.assign(input, { type: "range", min: s.min, max: s.max, step: s.step });
    const out = document.createElement("output");
    input.addEventListener("input", () => { out.textContent = input.value; });
    input.addEventListener("change", () => send("set", { key: s.key, value: Number(input.value) }));
    label.append(s.label, out, input);
    input._out = out;
  }
  settingInputs[s.key] = input;
  $("#settings").append(label);
}
function syncSettings(S) {
  if (!S) return;
  for (const [key, input] of Object.entries(settingInputs)) {
    if (document.activeElement === input || !(key in S)) continue;
    if (input.type === "checkbox") input.checked = !!S[key];
    else if (String(input.value) !== String(S[key])) {
      input.value = S[key];
      if (input._out) input._out.textContent = S[key];
    }
  }
}

// ---------- drop / drag-throw on the page ----------
let placing = false;
function setPlacing(on) {
  placing = on;
  document.body.classList.toggle("placing", on);
  $("#placeMode").classList.toggle("active", on);
}
$("#placeMode").addEventListener("click", () => setPlacing(!placing));

// a line from where the drag started to the pointer shows the throw
const aim = document.createElementNS("http://www.w3.org/2000/svg", "svg");
aim.setAttribute("style", "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9;display:none");
aim.innerHTML = '<line stroke="#2f7a12" stroke-width="3" stroke-dasharray="6 5" stroke-linecap="round"/><circle r="6" fill="#2f7a12"/>';
document.body.append(aim);

const INTERACTIVE = "a,button,input,select,textarea,label,iframe,summary";
let dragStart = null;
$("#arena").addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || e.target.closest(INTERACTIVE)) return;
  if (placing) {
    send("place", { x: e.clientX, y: e.clientY });
    setPlacing(false);
    e.preventDefault();
    return;
  }
  if (!$("#dragThrow").checked) return;
  dragStart = { x: e.clientX, y: e.clientY };
  e.preventDefault();   // no text selection while aiming
});
window.addEventListener("pointermove", (e) => {
  if (!dragStart) return;
  aim.style.display = "block";
  const [line, dot] = aim.children;
  line.setAttribute("x1", dragStart.x); line.setAttribute("y1", dragStart.y);
  line.setAttribute("x2", e.clientX); line.setAttribute("y2", e.clientY);
  dot.setAttribute("cx", dragStart.x); dot.setAttribute("cy", dragStart.y);
});
window.addEventListener("pointerup", (e) => {
  if (!dragStart) return;
  const dx = e.clientX - dragStart.x, dy = e.clientY - dragStart.y;
  aim.style.display = "none";
  if (Math.hypot(dx, dy) > 12) {
    // the longer the line, the harder the throw (about 6 px/s per px dragged)
    send("place", { x: dragStart.x, y: dragStart.y });
    send("throw", { vx: dx * 6, vy: dy * 6 });
  }
  dragStart = null;
});

// ---------- page test helpers ----------
$("#toggleBlock").addEventListener("click", () => {
  const v = $("#vanisher");
  v.style.visibility = v.style.visibility === "hidden" ? "" : "hidden";
});
$("#moveBlock").addEventListener("click", () => $("#slider").classList.toggle("paused"));
$("#addImages").addEventListener("click", () => {
  for (let i = 0; i < 3; i++) {
    const img = document.createElement("img");
    img.src = "../assets/icons/icon-128.png";
    img.width = img.height = 40 + Math.round(Math.random() * 60);
    img.alt = "Added image";
    $("#gallery").append(img);
  }
  send("rescan");
});
$("#fullscreen").addEventListener("click", () => $("#fsBox").requestFullscreen().catch((err) => log(`fullscreen: ${err.message}`, true)));
$("#fsExit").addEventListener("click", () => document.exitFullscreen());

function setCollapsed(on) {
  document.body.classList.toggle("collapsed", on);
  $("#expand").hidden = !on;
  // the arena moved: let the pet find its platforms again
  setTimeout(() => send("rescan"), 50);
}
$("#collapse").addEventListener("click", () => setCollapsed(true));
$("#expand").addEventListener("click", () => setCollapsed(false));

// a bit of canvas art, so there is a <canvas> to bump
{
  const g = $("#canvasArt").getContext("2d");
  const grad = g.createLinearGradient(0, 0, 120, 90);
  grad.addColorStop(0, "#ff7a59"); grad.addColorStop(1, "#7a5cff");
  g.fillStyle = grad; g.fillRect(0, 0, 120, 90);
  g.fillStyle = "rgba(255,255,255,.85)"; g.font = "bold 18px system-ui"; g.fillText("canvas", 28, 52);
}

// ---------- keyboard ----------
const BEHAVIOR_KEYS = ["idle", "roll", "spin", "hop", "chase", "jump", "charge", "golden"];
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest("input[type=text],textarea,select")) return;
  const k = e.key.toLowerCase();
  if (k >= "1" && k <= "8") send("behavior", { name: BEHAVIOR_KEYS[Number(k) - 1] });
  else if (k === "r") send("release");
  else if (k === "c") send("recall");
  else if (k === "o") send("poke");
  else if (k === "s") send("stop");
  else if (k === "i") send("impact", { speed: Number($("#impact").value) });
  else if (k === "d") setPlacing(!placing);
  else if (k === "h") setCollapsed(!document.body.classList.contains("collapsed"));
  else if (k === ".") send("step", { frames: 1 });
  else if (k === " ") togglePause();
  else if (k === "escape") setPlacing(false);
  else return;
  e.preventDefault();
});
