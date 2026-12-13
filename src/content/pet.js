// Steel Ball Pet - content script.
// Puts a little 3D steel ball on the page that idles, rolls, spins, hops onto
// page elements, charges up power shots, and can be held, spun and thrown.
(() => {
  if (window.top !== window || window.__steelBallPet) return;
  window.__steelBallPet = true;

  // DEFAULTS and the site-list helpers come from src/shared/config.js, which the
  // manifest loads just before this script.
  const { DEFAULTS, shownOnHost } = globalThis.SteelBallConfig;
  let S = { ...DEFAULTS };

  const GRAVITY = 2600;       // px/s^2
  const MAX_THROW = 9000;     // px/s (overall speed, not per axis)
  const HOLD_PULL = 32;       // rad/s: how hard the hand pulls a held ball along (lower = heavier, lags more)
  const HOLD_DAMP = 0.7;     // how fast its swinging dies down (1 = no overshoot at all)

  let R = DEFAULTS.size, SIZE = R * 2, RS = R / 1.04, RC = Math.round(SIZE * 2.4);
  // how far past an element's edge the ball's centre may be and still rest on it (part of
  // the sphere still overlaps the edge), so it can't drop through gaps narrower than itself
  let FOOT = R * 0.6;

  // ---------- DOM ----------
  const host = document.createElement("steel-ball-pet");
  host.setAttribute("style", "all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important; width: 0 !important; height: 0 !important; z-index: 2147483647 !important; pointer-events: none !important;");
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      .wrap { --size: 60px; --rc: 144px; --sh: 15px; }
      .shadow {
        position: fixed; left: 0; top: 0;
        width: var(--size); height: var(--sh);
        border-radius: 50%;
        background: radial-gradient(closest-side, rgba(0,0,0,0.35), rgba(0,0,0,0));
        pointer-events: none;
        will-change: transform, opacity;
      }
      .ball {
        position: fixed; left: 0; top: 0;
        width: var(--size); height: var(--size);
        border-radius: 50%;
        pointer-events: auto;
        cursor: grab;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
        will-change: transform;
      }
      .ball.dragging { cursor: grabbing; }
      .ball canvas { width: var(--size); height: var(--size); display: block; }
      .rings {
        position: fixed; left: 0; top: 0;
        width: var(--rc); height: var(--rc);
        pointer-events: none;
        will-change: transform;
      }
      .vfx, .trail, .decal {
        position: fixed; left: 0; top: 0;
        pointer-events: none;
      }
      .impact {
        position: fixed; left: 0; top: 0;
        width: 100vw; height: 100vh;
        pointer-events: none;
        visibility: hidden;
      }
      .golden {
        position: fixed; left: 0; top: 0;
        width: 0; height: 0;
        pointer-events: none;
        opacity: 0;
      }
      .pocket {
        position: fixed; left: 0; top: 0;
        width: var(--pw); height: calc(var(--pw) * 2);
        pointer-events: none;
        overflow: visible;
        filter: drop-shadow(0 2px 3px rgba(0,0,0,0.35));
      }
      .pocket.left { scale: -1 1; }
      .pocket .hit { pointer-events: visiblePainted; cursor: pointer; }
      .pocket .flap {
        transform-origin: 12px 116px;
        transition: transform 0.22s cubic-bezier(.3,1.4,.6,1);
      }
      .pocket.open .flap { transform: rotate(-75deg); }
      .scars {
        position: fixed; left: 0; top: 0;
        pointer-events: none;
      }
      .debris {
        position: fixed; left: 0; top: 0;
        width: 100vw; height: 100vh;
        overflow: hidden;
        pointer-events: none;
        contain: strict;
      }
      .hm {
        position: fixed; left: 12px; bottom: 12px;
        display: flex; gap: 8px;
        pointer-events: auto;
      }
      .hm[hidden] { display: none; }
      .hm button {
        all: unset;
        box-sizing: border-box;
        width: 34px; height: 34px;
        border-radius: 50%;
        display: grid; place-items: center;
        cursor: pointer;
        color: #eceef2;
        background: rgba(24,25,30,0.82);
        box-shadow: 0 2px 8px rgba(0,0,0,0.35), inset 0 0 0 1px rgba(255,255,255,0.16);
        transition: transform 0.12s, background 0.12s, color 0.12s;
      }
      .hm button:hover { background: rgba(44,45,52,0.94); transform: scale(1.08); }
      .hm button:active { transform: scale(0.94); }
      .hm button:focus-visible { outline: 2px solid #ff9a3c; outline-offset: 2px; }
      .hm .hm-power:hover { color: #ff6b5e; }
      .hm svg {
        width: 18px; height: 18px;
        fill: none; stroke: currentColor; stroke-width: 2.2;
        stroke-linecap: round; stroke-linejoin: round;
      }
    </style>
    <div class="wrap">
      <canvas class="scars"></canvas>
      <canvas class="decal"></canvas>
      <div class="debris"></div>
      <div class="shadow"></div>
      <svg class="pocket back" viewBox="0 0 100 200" aria-hidden="true">
        <defs>
          <linearGradient id="sbp-strap" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#a06c3e"/><stop offset="0.5" stop-color="#c48d5a"/><stop offset="1" stop-color="#b07a48"/>
          </linearGradient>
        </defs>
        <g class="hit">
          <title>Steel Ball Pet: click to take the ball out or put it back</title>
          <!-- broad strap from the window edge, folding down into the pouch -->
          <path d="M 118 2 C 84 0, 48 10, 28 40 C 14 62, 4 96, 4 140 L 32 132 C 32 100, 40 70, 54 52 C 70 32, 92 26, 118 26 Z"
                fill="url(#sbp-strap)" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/>
          <!-- inside of the pouch, seen behind the ball -->
          <circle cx="50" cy="140" r="44" fill="#4a2a12"/>
        </g>
      </svg>
      <canvas class="golden"></canvas>
      <canvas class="trail"></canvas>
      <canvas class="rings back"></canvas>
      <div class="ball" title="Steel Ball Pet"><canvas></canvas></div>
      <canvas class="rings front"></canvas>
      <canvas class="vfx"></canvas>
      <svg class="pocket front" viewBox="0 0 100 200" aria-hidden="true">
        <defs>
          <radialGradient id="sbp-pouch" cx="0.3" cy="0.3" r="0.85">
            <stop offset="0" stop-color="#d49c66"/><stop offset="0.55" stop-color="#b9824f"/><stop offset="1" stop-color="#8a5a32"/>
          </radialGradient>
          <linearGradient id="sbp-tongue" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#d8a26c"/><stop offset="1" stop-color="#a87444"/>
          </linearGradient>
        </defs>
        <g class="hit">
          <title>Steel Ball Pet: click to take the ball out or put it back</title>
          <!-- pouch: leather wrapped round the ball, open at the front -->
          <path fill-rule="evenodd" fill="url(#sbp-pouch)" stroke="#3a2312" stroke-width="2"
                d="M 4 140 A 46 46 0 1 0 96 140 A 46 46 0 1 0 4 140 Z M 25 132 A 33 33 0 1 1 91 132 A 33 33 0 1 1 25 132 Z"/>
          <!-- strap end folded over the front, snapped shut on the right -->
          <g class="flap">
            <path d="M 6 110 C 32 97, 66 101, 98 121 L 94 137 C 66 119, 36 115, 9 126 Z"
                  fill="url(#sbp-tongue)" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/>
            <circle cx="89" cy="126" r="4.4" fill="#c9a35a" stroke="#3a2312" stroke-width="1.5"/>
            <circle cx="88" cy="125" r="1.4" fill="#fff1c4" opacity="0.85"/>
          </g>
        </g>
      </svg>
      <div class="impact"></div>
      <div class="hm" hidden>
        <button class="hm-reset" type="button" title="Repair the page" aria-label="Repair the page">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 12a8.5 8.5 0 1 1-2.5-6l2.5 2.5"/><path d="M20.5 3.5v5h-5"/></svg>
        </button>
        <button class="hm-power" type="button" title="Turn off Heavy Metal" aria-label="Turn off Heavy Metal">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8.5"/><path d="M6.6 6.4a8 8 0 1 0 10.8 0"/></svg>
        </button>
      </div>
    </div>
  `;
  const wrapEl = root.querySelector(".wrap");
  const shadowEl = root.querySelector(".shadow");
  const ballEl = root.querySelector(".ball");
  const canvas = root.querySelector(".ball canvas");
  const ringsBack = root.querySelector(".rings.back");
  const ringsFront = root.querySelector(".rings.front");
  const goldenEl = root.querySelector(".golden");
  const vfxEl = root.querySelector(".vfx");
  // cracks are drawn behind everything else and are not shaken, so they stay on the page
  const decalEl = root.querySelector(".decal");
  // full-screen overlay whose backdrop filter turns the whole screen into an impact frame
  const impactEl = root.querySelector(".impact");
  const trailEl = root.querySelector(".trail");
  // Heavy Metal debris (pieces of broken page elements)
  const debrisEl = root.querySelector(".debris");
  const pocketEls = [root.querySelector(".pocket.back"), root.querySelector(".pocket.front")];

  // ---------- helpers ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const lerp = (a, b, t) => a + (b - a) * t;
  const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${clamp(a, 0, 1).toFixed(3)})`;
  // hue (0..1, wraps), saturation and lightness (0..1) -> [r, g, b] in 0..255
  function hsl(h, s, l) {
    h = ((h % 1) + 1) % 1;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => { const k = (n + h * 12) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    return [f(0), f(8), f(4)];
  }
  const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  // quaternions ([x, y, z, w])
  function qMul(a, b) {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
  }
  function qNorm(q) {
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  }
  // rotate q by angular velocity w (rad/s, world axes) over dt
  function qIntegrate(q, wx, wy, wz, dt) {
    const speed = Math.hypot(wx, wy, wz);
    if (speed < 1e-6) return q;
    const ang = speed * dt, s = Math.sin(ang / 2) / speed;
    return qNorm(qMul([wx * s, wy * s, wz * s, Math.cos(ang / 2)], q));
  }

  // ---------- renderer ----------
  let renderer = null;
  let useFallback = false;
  let fallbackCanvas = null;
  let fallbackSized = 0;
  let fallbackAngle = 0;
  function drawFallback() {
    // 2D stand-in used only if WebGL / module loading fails.
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (!fallbackCanvas) {
      // the original canvas may already hold a WebGL context, so use a fresh one
      fallbackCanvas = document.createElement("canvas");
      canvas.replaceWith(fallbackCanvas);
    }
    if (fallbackSized !== SIZE * dpr) {
      fallbackSized = SIZE * dpr;
      fallbackCanvas.width = SIZE * dpr; fallbackCanvas.height = SIZE * dpr;
    }
    const g = fallbackCanvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, SIZE, SIZE);
    const grad = g.createRadialGradient(R * 0.7, R * 0.6, 2, R, R, R);
    grad.addColorStop(0, "#eaffd0"); grad.addColorStop(0.3, "#8fe04a");
    grad.addColorStop(0.75, "#2f7a12"); grad.addColorStop(1, "#10300a");
    g.fillStyle = grad;
    g.beginPath(); g.arc(R, R, R - 1, 0, Math.PI * 2); g.fill();
    g.save();
    g.translate(R, R); g.rotate(fallbackAngle);
    g.strokeStyle = "rgba(10,40,5,0.8)"; g.lineWidth = Math.max(1, R * 0.05);
    for (const off of [-0.35, 0.35]) {
      g.beginPath(); g.ellipse(0, off * R, R * 0.92, R * 0.3, 0, 0, Math.PI); g.stroke();
    }
    g.restore();
  }

  // three.js and the model are only loaded once the pet is first shown, so a page
  // where it is turned off (or hidden) never pays for them
  let rendererLoading = false;
  function loadRenderer() {
    if (rendererLoading) return;
    rendererLoading = true;
    import(browser.runtime.getURL("src/content/render.js"))
      .then((mod) => mod.createRenderer(canvas, SIZE))
      .then((r) => { renderer = r; renderer.setSize(SIZE); wake(); })
      .catch((err) => {
        console.warn("[Steel Ball Pet] 3D renderer unavailable, using 2D fallback:", err);
        renderer = null;
        useFallback = true;
        wake();
      });
  }

  // ---------- state ----------
  const viewW = () => document.documentElement.clientWidth || window.innerWidth;
  const viewH = () => window.innerHeight;
  const floorY = () => viewH() - R;

  let x = viewW() * (0.65 + Math.random() * 0.2);
  let y = floorY();
  let vx = 0, vy = 0;
  let grounded = true;
  let onEl = null;          // page element the ball is resting on (null = window floor)
  let quat = [0, 0, 0, 1];
  let spinY = 0;            // extra spin around the vertical axis (rad/s)
  let groundTime = 0;       // how long it has been resting/rolling on a surface (s)
  let mouseX = null;

  let now = performance.now() / 1000;
  let behavior = { name: "idle", until: now + rand(2.5, 4.5), tvx: 0 };
  let extraW = [0, 0, 0];   // extra angular velocity (rad/s) used by the golden spin

  // playground bridge (see "playground bridge" near the end): off on every normal page
  const dbg = { on: false, paused: false, timeScale: 1, steps: 0, ignore: null, tick() {} };

  // ---------- golden spin (rare event) ----------
  // The ball floats to the centre of the screen and winds up spinning like a
  // gyroscope while a golden-ratio figure (the golden rectangle, its nested squares
  // and the golden spiral) draws itself live around it at screen resolution. Then
  // the ball flies out along that exact spiral, setting it alight, and shoots off
  // the end. Anything it hits keeps spinning forever.
  const PHI = (1 + Math.sqrt(5)) / 2;
  const FIB = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987];
  const golden = {
    active: false,   // golden mode: everything the ball hits spins forever
    fig: null,       // { squares, pts, total, cx, cy, lw, size } in screen px
    alpha: 0,        // overall opacity of the figure
    grid: 0,         // 0..1 how much of the square grid has drawn in
    reveal: 0,       // 0..1 how much of the spiral has drawn in (from the eye out)
    travel: -1,      // how far along the spiral (px) the ball has flown, -1 = not yet
    flung: false,    // the ball has left the spiral: hits still spin things, but not forever
    fadeAt: 0, fadeFrom: 0,
  };
  const goldCtx = goldenEl.getContext("2d");
  let goldW = 0, goldH = 0, goldDpr = 0, goldDirty = false;

  // Lay out the classic construction (squares carved left, top, right, bottom, ...
  // with a quarter arc in each) as large as it fits with its eye on the screen centre.
  function buildGoldenFigure() {
    const vw = viewW(), vh = viewH(), cx = vw / 2, cy = vh / 2;
    const carve = (W, H) => {
      const squares = [], arcs = [];
      let rx = 0, ry = 0, rw = W, rh = H;
      for (let i = 0; i < 16; i++) {
        const d = i % 4, s = Math.min(rw, rh);   // never larger than what is left
        if (!(s > W * 0.002)) break;
        let ax, ay, a0;
        if (d === 0) { squares.push([rx, ry, s]); ax = rx + s; ay = ry + s; a0 = Math.PI; rx += s; rw -= s; }
        else if (d === 1) { squares.push([rx, ry, s]); ax = rx; ay = ry + s; a0 = Math.PI * 1.5; ry += s; rh -= s; }
        else if (d === 2) { squares.push([rx + rw - s, ry, s]); ax = rx + rw - s; ay = ry; a0 = 0; rw -= s; }
        else { squares.push([rx, ry + rh - s, s]); ax = rx + rw; ay = ry + rh - s; a0 = Math.PI * 0.5; rh -= s; }
        arcs.push([ax, ay, s, a0]);
      }
      return { squares, arcs, eu: rx + Math.max(0, rw) / 2, ev: ry + Math.max(0, rh) / 2 };
    };
    // the golden rectangle fills as much of the screen as it can, centred on it
    const m = R * 1.4, aw = Math.max(R * 6, vw - 2 * m), ah = Math.max(R * 6, vh - 2 * m);
    const Wl = Math.min(aw, ah * PHI);               // long side horizontal
    const Wp = Math.min(ah, aw * PHI);               // long side vertical (portrait windows)
    const tr = Wp > Wl, W = Math.max(Wl, Wp), H = W / PHI;
    const c = carve(W, H);
    const fx = Math.random() < 0.5, fy = Math.random() < 0.5;   // random mirroring: turns either way
    const loc = (u, v) => { const a = fx ? W - u : u, b = fy ? H - v : v; return tr ? [b, a] : [a, b]; };
    const ox = cx - (tr ? H : W) / 2, oy = cy - (tr ? W : H) / 2;
    const map = (u, v) => { const p = loc(u, v); return [ox + p[0], oy + p[1]]; };
    const eye = map(c.eu, c.ev);                      // where the ball winds up

    const n = c.squares.length;
    const squares = c.squares.map(([u, v, s], i) => {
      const [x0, y0] = map(u, v), [x1, y1] = map(u + s, v + s);
      return { x: Math.min(x0, x1), y: Math.min(y0, y1), s, fib: FIB[n - 1 - i] || 1, flash: -9 };
    });
    // the spiral as a polyline (sampled outside-in, then reversed to run from the eye out)
    const pts = [];
    c.arcs.forEach(([ax, ay, s, a0], i) => {
      if (s < R * 0.12) return;
      const steps = Math.max(6, Math.ceil(s / 5));
      for (let k = pts.length ? 1 : 0; k <= steps; k++) {
        const a = a0 + (Math.PI / 2) * (k / steps);
        const [px, py] = map(ax + Math.cos(a) * s, ay + Math.sin(a) * s);
        pts.push({ x: px, y: py, sq: i, len: 0 });
      }
    });
    pts.reverse();
    let L = 0;
    for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); pts[i].len = L; }
    golden.fig = { squares, pts, total: L, cx: eye[0], cy: eye[1], lw: clamp(Math.min(W, H) * 0.0035, 1.4, 3.5), size: W };
  }

  // point at distance d along the spiral (i = index of the next polyline vertex)
  function figPointAt(d) {
    const p = golden.fig.pts, last = p.length - 1;
    if (d <= 0) return { x: p[0].x, y: p[0].y, i: 0 };
    if (d >= p[last].len) return { x: p[last].x, y: p[last].y, i: last };
    let lo = 0, hi = last;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (p[mid].len < d) lo = mid; else hi = mid; }
    const a = p[lo], b = p[hi], f = (d - a.len) / Math.max(b.len - a.len, 1e-6);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, i: hi };
  }
  // add the stretch of spiral between distances d0..d1 to the current path
  function figTrace(g, d0, d1) {
    if (d1 <= d0) return;
    const p = golden.fig.pts, s = figPointAt(d0), e = figPointAt(d1);
    g.moveTo(s.x, s.y);
    for (let i = s.i; i < e.i; i++) g.lineTo(p[i].x, p[i].y);
    g.lineTo(e.x, e.y);
  }
  function glowDot(g, px, py, r, a) {
    const gr = g.createRadialGradient(px, py, 0, px, py, r);
    gr.addColorStop(0, `rgba(255,255,240,${(0.95 * a).toFixed(3)})`);
    gr.addColorStop(0.3, `rgba(255,214,90,${(0.6 * a).toFixed(3)})`);
    gr.addColorStop(1, "rgba(255,180,40,0)");
    g.fillStyle = gr;
    g.fillRect(px - r, py - r, r * 2, r * 2);
  }

  // Redrawn every frame while visible, straight in screen pixels (crisp at any size).
  function drawGolden() {
    if (golden.fadeAt) {
      golden.alpha = golden.fadeFrom * clamp(1 - (now - golden.fadeAt) / 0.9, 0, 1);
      if (golden.alpha <= 0) { golden.fadeAt = 0; golden.fig = null; }
    }
    const f = golden.fig;
    if (!f || golden.alpha <= 0.003) {
      if (goldDirty) clearGoldenCanvas();
      return;
    }
    const w = viewW(), h = viewH(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w !== goldW || h !== goldH || dpr !== goldDpr) {
      goldW = w; goldH = h; goldDpr = dpr;
      goldenEl.width = Math.round(w * dpr); goldenEl.height = Math.round(h * dpr);
      goldenEl.style.width = w + "px"; goldenEl.style.height = h + "px";
    }
    goldenEl.style.opacity = "1";
    goldDirty = true;
    const g = goldCtx, A = golden.alpha, lw = f.lw, n = f.squares.length;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round"; g.lineJoin = "round";
    g.textAlign = "center"; g.textBaseline = "middle";

    // warm glow around the eye
    const gr0 = f.size * 0.32;
    const eg = g.createRadialGradient(f.cx, f.cy, 0, f.cx, f.cy, gr0);
    eg.addColorStop(0, `rgba(255,200,80,${(0.14 * A).toFixed(3)})`);
    eg.addColorStop(1, "rgba(255,170,40,0)");
    g.fillStyle = eg;
    g.fillRect(f.cx - gr0, f.cy - gr0, gr0 * 2, gr0 * 2);

    // nested squares trace themselves in, innermost first; each flashes as the ball passes
    for (let i = 0; i < n; i++) {
      const q = f.squares[i];
      const ap = clamp(golden.grid * (n + 1) - (n - 1 - i), 0, 1);
      if (ap <= 0) continue;
      const fl = clamp(1 - (now - q.flash) / 0.7, 0, 1);
      if (fl > 0) {
        g.fillStyle = `rgba(255,190,60,${(0.09 * fl * A).toFixed(3)})`;
        g.fillRect(q.x, q.y, q.s, q.s);
      }
      const per = q.s * 4;
      g.setLineDash([per * ap, per + 1]);
      g.strokeStyle = `rgba(255,190,70,${(0.1 * (1 + 2 * fl) * A).toFixed(3)})`;
      g.lineWidth = lw * 3;
      g.strokeRect(q.x, q.y, q.s, q.s);
      g.strokeStyle = `rgba(255,228,160,${((0.3 + 0.55 * fl) * A).toFixed(3)})`;
      g.lineWidth = lw * 0.55;
      g.strokeRect(q.x, q.y, q.s, q.s);
      if (q.s > 24) {
        g.font = `italic 600 ${Math.round(Math.min(q.s * 0.3, 60))}px Georgia, "Times New Roman", serif`;
        g.fillStyle = `rgba(255,226,150,${((0.14 + 0.45 * fl) * A * ap).toFixed(3)})`;
        g.fillText(String(q.fib), q.x + q.s / 2, q.y + q.s / 2);
      }
    }
    g.setLineDash([]);

    // the spiral draws itself out from the eye, a bright spark at its tip
    const rev = golden.reveal * f.total;
    if (rev > 0) {
      g.beginPath(); figTrace(g, 0, rev);
      for (const [k, a] of [[5.5, 0.045], [2.8, 0.11]]) {
        g.strokeStyle = `rgba(255,180,40,${(a * A).toFixed(3)})`;
        g.lineWidth = lw * k;
        g.stroke();
      }
      g.strokeStyle = `rgba(255,212,90,${(0.85 * A).toFixed(3)})`;
      g.lineWidth = lw * 1.1;
      g.stroke();
      if (golden.reveal < 1) { const t = figPointAt(rev); glowDot(g, t.x, t.y, lw * 7, A); }
    }

    // where the ball has flown burns in, in the colour it had right there (a rainbow
    // trail that bunches up where the colours raced), with a comet tail right behind it
    if (golden.travel > 0) {
      const d = golden.travel, hs = golden.hues;
      if (hs && hs.length > 1) {
        g.lineCap = "butt";
        let c0 = 0;
        for (let i = 1; i <= hs.length; i++) {
          const end = i === hs.length ? d : hs[i].d;
          if (i < hs.length && Math.abs(hs[i].hue - hs[c0].hue) < 0.025) continue;
          const col = hsl(hs[c0].hue, 1, 0.74);
          g.beginPath(); figTrace(g, hs[c0].d, Math.min(end + 0.5, d));
          g.strokeStyle = rgba(col, 0.16 * A);
          g.lineWidth = lw * 4.5;
          g.stroke();
          g.strokeStyle = rgba(mixRgb(col, [255, 255, 255], 0.35), 0.62 * A);
          g.lineWidth = lw * 1.7;
          g.stroke();
          c0 = Math.min(i, hs.length - 1);
        }
        g.lineCap = "round";
      } else {
        g.beginPath(); figTrace(g, 0, d);
        g.strokeStyle = `rgba(255,236,170,${(0.5 * A).toFixed(3)})`;
        g.lineWidth = lw * 1.7;
        g.stroke();
      }
      const hue = chromaHue(), tc = hue !== null ? hsl(hue, 1, 0.6) : [255, 200, 60];
      const tail = Math.min(d, f.total * 0.1 + R * 6), SEG = 14;
      g.lineCap = "butt";                          // round caps would bead where segments meet
      for (let s = 0; s < SEG; s++) {
        const k = (s + 1) / SEG;
        g.beginPath(); figTrace(g, d - tail * (1 - s / SEG), d - tail * (1 - k));
        g.strokeStyle = rgba(tc, 0.22 * k * A);
        g.lineWidth = lw * (3 + 7 * k);
        g.stroke();
        g.strokeStyle = `rgba(255,255,235,${(0.9 * k * A).toFixed(3)})`;
        g.lineWidth = lw * (0.8 + 1.8 * k);
        g.stroke();
      }
    }
    g.globalCompositeOperation = "source-over";
  }

  function clearGoldenCanvas() {
    goldCtx.setTransform(1, 0, 0, 1, 0, 0);
    goldCtx.clearRect(0, 0, goldenEl.width, goldenEl.height);
    goldenEl.style.opacity = "0";
    goldDirty = false;
  }
  // fade the figure out (optionally after a short hold)
  function fadeGolden(delay) {
    if (golden.fig && !golden.fadeAt) { golden.fadeAt = now + (delay || 0); golden.fadeFrom = golden.alpha; }
  }
  function endGolden() {
    golden.active = false;
    extraW = [0, 0, 0];
    fadeGolden(0);
  }

  // ---------- golden colour cycle ----------
  // While the ball rides the golden spiral (the stretch where everything it touches
  // spins forever) it cycles smoothly through the rainbow, and so does everything it
  // throws off: sparks, bursts, spin rings, its trail and the path it burns into the
  // spiral. The cycle keeps pace with the charge-up sound. That sound is a run of
  // whooshes that speed up from about 2.5 to 14 a second: slowly for the first five
  // seconds, then sharply (measured from golden-ratio-charge-up.mp3). One full
  // rainbow takes HUE_PULSES whooshes, so the colours start out slow and gentle and
  // end up racing. After the fling (hits no longer spin forever) the ball keeps that
  // top speed while its colour fades back to green chrome.
  const CHARGE_PULSE = [2.5, 2.6, 2.7, 2.8, 2.9, 3.0, 3.3, 3.5, 3.6, 3.8, 4.1, 5.0, 5.6, 6.3, 8.0, 11, 14];   // whooshes/s, every 0.5 s
  const HUE_PULSES = 7;
  function chargePulse(t) {
    const i = clamp(t * 2, 0, CHARGE_PULSE.length - 1), i0 = Math.floor(i), i1 = Math.min(i0 + 1, CHARGE_PULSE.length - 1);
    return lerp(CHARGE_PULSE[i0], CHARGE_PULSE[i1], i - i0);
  }
  const GOLD_HUE = 0.12;
  const chroma = {
    mix: 0,          // 0..1 how far the ball has turned from green chrome to the cycling colour
    hue: GOLD_HUE,   // current hue (0..1, keeps counting up)
    rate: 0,         // hue turns per second
    beat: 0,         // whoosh phase (turns) for a soft brightness throb
    t0: -1,          // when the ride along the spiral started
  };
  let tintSet = false;
  // the cycling colour shifted by off (hue turns), or null when the cycle is off
  function chromaHue() { return chroma.mix > 0.25 ? chroma.hue : null; }
  function updateChroma(dt) {
    let want = 0, k = 1.4, glow = 0, glowCol = [255, 236, 170];
    const b = behavior;
    if (golden.active && b.name === "golden") {
      // wind-up: warms toward gold as it spins up
      const p = clamp((now - b.start) / b.dur, 0, 1);
      want = 0.55 * p * p; k = 3;
      chroma.hue = GOLD_HUE; chroma.rate = 0;
      glow = 0.35 * p * p;
    } else if (golden.active && !golden.flung && golden.travel >= 0) {
      const pulse = chargePulse(now - chroma.t0);
      chroma.rate = pulse / HUE_PULSES;
      chroma.beat += pulse * dt;
      want = 1; k = 4;
    } else {
      if (chroma.rate > 0 && chroma.mix < 0.02) chroma.rate = 0;
      k = golden.active ? 1.1 : 1.6;
    }
    if (b.name === "charge") {
      // power shot: the ball heats up to a white-gold glow
      const p = clamp((now - b.start) / b.dur, 0, 1);
      glow = Math.max(glow, 0.9 * Math.pow(p, 1.8));
      glowCol = mixRgb([150, 225, 255], [255, 214, 110], clamp((p - 0.3) / 0.6, 0, 1));
    }
    chroma.mix += (want - chroma.mix) * Math.min(1, dt * k);
    chroma.hue += chroma.rate * dt;
    if (chroma.mix > 0.004) {
      // throb gently with the whooshes (smaller as they speed up, so it never strobes)
      const throb = chroma.rate > 0 ? 0.5 + 0.5 * Math.sin(chroma.beat * Math.PI * 2) : 0;
      glow = Math.max(glow, chroma.mix * (0.32 + 0.22 * throb / (1 + chroma.rate)));
      if (chroma.rate > 0) glowCol = hsl(chroma.hue, 1, 0.72);
    }
    if (!renderer) return;
    if (chroma.mix > 0.004 || glow > 0.004) {
      const h = chroma.hue;
      const c = (o, l) => hsl(h + o, 1, l).map((v) => v / 255);
      renderer.setTint(c(0, 0.5), c(0.3, 0.6), c(-0.22, 0.58), chroma.mix, glow, glowCol.map((v) => v / 255));
      tintSet = true;
    } else if (tintSet) {
      renderer.setTint([0, 0, 0], [0, 0, 0], [0, 0, 0], 0, 0);
      tintSet = false;
    }
  }

  // ---------- impact force ----------
  // One 0..1 value per hit, from the ball's speed (px/s). Every hit effect
  // (sound volume + pitch, element wobble, image spin, sparks, hit stop) reads it,
  // so tuning happens here.
  const FORCE_SPEED = 2000;   // speed that counts as a full-force hit
  const FORCE_MIN = 0.04;     // below this a hit is silent and moves nothing
  function impactForce(speed) { return clamp(Math.abs(speed) / FORCE_SPEED, 0, 1); }
  // Past full force there is a second scale for really heavy hits (a hard throw, a
  // power shot slamming into a wall): 0 at HEAVY_SPEED, 1 at HEAVY_FULL. It drives the
  // cinematic extras (impact frame, shockwave, cracks, debris, shake, longer hit stop).
  const HEAVY_SPEED = 2300, HEAVY_FULL = 6000;
  function heavyForce(speed) { return clamp((Math.abs(speed) - HEAVY_SPEED) / (HEAVY_FULL - HEAVY_SPEED), 0, 1); }
  // very hard hits freeze the ball for a few frames so they feel heavy
  let hitStopUntil = 0;
  function hitStop(f) {
    if (f < 0.75 || golden.active || behavior.zigzag) return;
    hitStopUntil = Math.max(hitStopUntil, now + 0.03 + 0.03 * (f - 0.75) / 0.25);
  }

  // ---------- sound effects ----------
  // Played by the background script; the names are the keys of its SFX table (files
  // in assets/sounds/, see CREDITS.md).
  // gain scales the volume (harder hits are louder); endIn makes the sound end that
  // many seconds from now; minGap (s) drops repeats that come too quickly; rate is the
  // playback speed (1 = normal; harder hits play slightly higher).
  const sfxLast = {};
  function playSfx(name, gain = 1, endIn = 0, minGap = 0, rate = 1) {
    const v = S.soundVolume * clamp(gain, 0, 1);
    if (!(v > 0.01)) return;
    if (minGap && now - (sfxLast[name] || -9) < minGap) return;   // don't machine-gun
    sfxLast[name] = now;
    browser.runtime.sendMessage({ type: "steelball-sfx", name, volume: v, endIn, rate }).catch(() => {});
  }
  function stopSfx(name) {
    browser.runtime.sendMessage({ type: "steelball-sfx-stop", name }).catch(() => {});
  }
  // floor-roll sound: start, looped mid, end (played by the background script).
  // Pitch follows the ball's speed: about 200 px/s plays at normal pitch.
  // (sliding after a throw can be faster than any roll: rate is capped at 1.6)
  let rollSfx = false, rollSentRate = 1, rollSentAt = 0;
  let rollPeak = 0, rollPrev = 0, rollEndedAt = -9;
  // Called every frame with whether the ball is on a surface and free to roll.
  // It's "rolling" whenever it actually moves along that surface, whatever the
  // behaviour (roll, chase, sliding after a throw or hop...). The end sound is
  // started once it clearly slows down, so its fade-out matches the ball stopping.
  function rollState(onSurface) {
    const sp = Math.abs(vx), slowing = sp < rollPrev - 0.5;
    rollPrev = sp;
    if (!onSurface) return false;
    if (!rollSfx) return sp > 40 && !slowing && now - rollEndedAt > 0.3;
    rollPeak = Math.max(rollPeak, sp);
    return !(sp < 30 || (slowing && sp < 0.6 * rollPeak));
  }
  const rollRate = (speed) => clamp(0.75 + Math.abs(speed) / 800, 0.75, 1.6);
  function updateRollSfx(rolling) {
    if (rolling && !rollSfx) {
      const v = S.soundVolume * 0.6 * clamp(0.55 + Math.max(Math.abs(behavior.tvx), Math.abs(vx)) / 600, 0, 1);   // 0.6: rolling sits under the hits
      if (!(v > 0.01)) return;
      rollSfx = true; rollPeak = Math.abs(vx); rollSentRate = rollRate(vx); rollSentAt = now;
      browser.runtime.sendMessage({ type: "steelball-roll-start", volume: v, rate: rollSentRate }).catch(() => {});
    } else if (!rolling && rollSfx) {
      stopRollSfx(true);
    } else if (rollSfx && now - rollSentAt > 0.08) {
      const rate = rollRate(vx);
      // also re-sent every 0.4 s as a keep-alive: the background cuts a roll it stops hearing about
      if (Math.abs(rate - rollSentRate) > 0.01 || now - rollSentAt > 0.4) {
        rollSentRate = rate; rollSentAt = now;
        browser.runtime.sendMessage({ type: "steelball-roll-rate", rate }).catch(() => {});
      }
    }
  }
  function stopRollSfx(end) {
    if (!rollSfx) return;
    rollSfx = false; rollEndedAt = now;
    browser.runtime.sendMessage({ type: "steelball-roll-stop", end }).catch(() => {});
  }
  // a hidden page stops animating, so it would never send the roll's end: cut it now
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopRollSfx(false); });
  window.addEventListener("pagehide", () => stopRollSfx(false));
  // An open port to the background: it disconnects however this page goes away
  // (closed, navigated, reloaded, frozen, script unloaded), and the background then
  // cuts any loop this page started, even if the stop message never got out.
  try { browser.runtime.connect({ name: "steelball-page" }); } catch (_) {}
  // side: "top" (landed on it), "side" (passed in from left/right) or "spin" (hit
  // from below and set spinning)
  function playElementHit(power, side) {
    const f = impactForce(power);
    if (f < FORCE_MIN) return;                       // too soft to hear
    playSfx("element-hit-" + side, 0.35 + 0.65 * f, 0, 0.06, hitRate(f));
    hitStop(f);
  }
  function playWallHit(speed) {
    const f = impactForce(speed);
    if (f < FORCE_MIN) return;
    playSfx("wall-hit", 0.3 + 0.7 * f, 0, 0.05, hitRate(f));
    hitStop(f);
  }
  // pitch follows force in a narrow range, plus a little random variation so
  // repeated hits don't sound identical
  function hitRate(f) { return 0.88 + 0.3 * f + rand(-0.03, 0.03); }
  let chargeSfx = false;   // power-shot spin-up sound is playing (stop it if the shot is cancelled)
  function stopChargeSfx() {
    if (!chargeSfx) return;
    chargeSfx = false;
    stopSfx("power-shot-spin");
  }

  // ---------- impact VFX ----------
  // One full-window canvas above the ball, only drawn while particles are alive.
  // Particle types:
  //   flash  - radial glow            ring   - expanding shockwave ring
  //   spark  - streak with gravity    streak - anime speed line shooting outward
  //   star   - sharp impact star      dust   - soft puff (normal blending)
  //   mote   - energy drawn in to the ball (follows it)
  //   rect   - ripple round an element that now spins forever
  //   glint  - four-point twinkle on the ball's highlight (follows it)
  // c1 = glow colour, c2 = core colour ([r, g, b]); follow: drawn relative to the ball.
  // The golden-spin bursts were always there; everything else is decoration and
  // scales with the effects setting (S.effect, 0 = off).
  const fx = [];
  let vfxDirty = false, vfxW = 0, vfxH = 0, vfxDpr = 0, lastBurst = 0;
  const vfxCtx = vfxEl.getContext("2d"), decalCtx = decalEl.getContext("2d");
  const FX_MAX = 700;
  const GOLD = [[255, 190, 40], [255, 236, 120]], SPARK_GOLD = [[255, 200, 50], [255, 248, 190]];
  const SILVER = [[170, 190, 215], [240, 246, 255]], SPARK_SILVER = [[170, 190, 215], [245, 250, 255]];
  const CYAN = [[110, 210, 255], [235, 250, 255]];
  // the golden cycle's colours (glow, core) at hue h
  const hueCols = (h) => [hsl(h, 1, 0.55), hsl(h, 1, 0.86)];
  const fxScale = () => Math.min(S.effect, 1.5);
  function pushFx(f) { if (fx.length < FX_MAX) fx.push(f); wake(); }

  // small: a smaller, silver version for hard hits outside the golden spin
  function spawnBurst(px, py, power, nx, ny, small = false) {
    if (now - lastBurst < 0.06) return;
    lastBurst = now;
    const hue = small ? null : chromaHue();
    const pal = hue !== null ? hueCols(hue) : small ? SILVER : GOLD;
    const k = small ? clamp(power / 1800, 0.2, 0.6) : clamp(power / 1800, 0.5, 1.6);
    if (!small) {
      pushFx({ type: "flash", x: px, y: py, t0: now, life: 0.2, r: R * 1.8 * k, c1: pal[0], c2: pal[1] });
      pushFx({ type: "ring", x: px, y: py, t0: now + 0.07, life: 0.65, r0: R * 0.2, r1: R * 3.8 * k, w: R * 0.08, c1: pal[0], c2: pal[1] });
    }
    pushFx({ type: "ring", x: px, y: py, t0: now, life: small ? 0.3 : 0.5, r0: R * 0.3, r1: R * 2.6 * k, w: R * (small ? 0.1 : 0.22), c1: pal[0], c2: pal[1] });
    const n = small ? Math.round(4 + 8 * k) : Math.round(12 + 8 * k);
    const base = Math.hypot(nx || 0, ny || 0) > 0 ? Math.atan2(ny, nx) : null;
    for (let i = 0; i < n; i++) {
      // sparks fly away from the surface that was hit (or all around)
      const a = base === null ? Math.random() * Math.PI * 2 : base + rand(-1.3, 1.3);
      const sp = rand(260, 820) * k;
      const sc = hue !== null ? hueCols(hue + rand(-0.18, 0.18)) : small ? SPARK_SILVER : SPARK_GOLD;
      pushFx({ type: "spark", x: px, y: py, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t0: now, life: rand(0.3, 0.65) * (small ? 0.6 : 1), len: rand(0.25, 0.6) * R, w: rand(1.2, 2.6) * (small ? 0.7 : 1), c1: sc[0], c2: sc[1] });
    }
    if (!small && hue !== null && S.effect > 0) {
      // golden cycle: a second, rainbow shockwave half a turn round the colour wheel
      const c = hueCols(hue + 0.5);
      pushFx({ type: "ring", x: px, y: py, t0: now + 0.12, life: 0.55, r0: R * 0.5, r1: R * 3 * k, w: R * 0.12, c1: c[0], c2: c[1] });
    }
  }

  // anime "impact frame": a sharp white star and a ring of speed lines
  function spawnImpactStar(px, py, f, nx, ny) {
    if (!(S.effect > 0)) return;
    const s = fxScale();
    pushFx({ type: "star", x: px, y: py, t0: now, life: 0.14, r: R * (1.4 + 1.6 * f) * Math.min(1, 0.6 + 0.4 * s), rot: Math.random() * Math.PI, spikes: 5 + Math.floor(Math.random() * 3) });
    const base = Math.hypot(nx || 0, ny || 0) > 0 ? Math.atan2(ny, nx) : null;
    const n = Math.round((6 + 6 * f) * s);
    for (let i = 0; i < n; i++) {
      const a = base === null ? Math.random() * Math.PI * 2 : base + rand(-1.4, 1.4);
      pushFx({ type: "streak", x: px, y: py, a, t0: now, life: rand(0.12, 0.22), r0: R * rand(0.4, 0.8), r1: R * rand(2.2, 3.6) * (0.6 + 0.4 * f), w: rand(1, 2.2), c1: CYAN[0], c2: CYAN[1] });
    }
  }

  // a full ring of speed lines plus a shockwave, for launches (power shot, golden fling)
  // amt (0..1) scales it down, e.g. for a hard throw
  function spawnLaunch(px, py, ang, big, amt = 1) {
    if (!(S.effect > 0)) return;
    const s = fxScale() * amt, hue = chromaHue();
    const pal = hue !== null ? hueCols(hue) : big ? GOLD : [[255, 214, 110], [255, 250, 225]];
    pushFx({ type: "flash", x: px, y: py, t0: now, life: 0.25, r: R * (big ? 3.4 : 2.4), c1: pal[0], c2: pal[1] });
    for (let i = 0; i < (big ? 3 : 2); i++) {
      const c = hue !== null ? hueCols(hue + i * 0.33) : pal;
      pushFx({ type: "ring", x: px, y: py, t0: now + i * 0.06, life: 0.5 + i * 0.12, r0: R * 0.6, r1: R * (big ? 6 : 4.2) * (1 - i * 0.2), w: R * (0.18 - i * 0.04), c1: c[0], c2: c[1] });
    }
    const n = Math.round((big ? 26 : 18) * s);
    for (let i = 0; i < n; i++) {
      // the lines mostly trail behind the shot, like it tore free
      const back = ang === null ? Math.random() * Math.PI * 2 : ang + Math.PI + rand(-1.1, 1.1);
      const a = Math.random() < 0.7 ? back : Math.random() * Math.PI * 2;
      const c = hue !== null ? hueCols(hue + rand(-0.2, 0.2)) : CYAN;
      pushFx({ type: "streak", x: px, y: py, a, t0: now + rand(0, 0.05), life: rand(0.18, 0.34), r0: R * rand(0.6, 1.2), r1: R * rand(3, big ? 7 : 5), w: rand(1.2, 2.8), c1: c[0], c2: c[1] });
    }
  }

  // dust kicked up where the ball slams into the floor or lands hard on an element
  function spawnDust(px, py, speed) {
    if (!(S.effect > 0) || speed < 520) return;
    const f = clamp((speed - 520) / 1500, 0, 1), n = Math.round((4 + 8 * f) * fxScale());
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1, sp = rand(60, 220) * (0.6 + f);
      pushFx({ type: "dust", x: px + side * rand(0, R * 0.5), y: py - rand(0, R * 0.25), vx: side * sp, vy: -rand(10, 70) * (0.5 + f), t0: now, life: rand(0.45, 0.8), r0: R * rand(0.18, 0.3), r1: R * rand(0.5, 0.85) * (0.7 + 0.5 * f) });
    }
  }

  // sparks and an impact frame for a hard hit; the golden spin has its own bigger bursts
  // onElement: it hit a page element (not a window edge)
  function impactSparks(px, py, speed, nx, ny, onElement = false) {
    const f = impactForce(speed);
    if (golden.active || f < 0.7) return;
    spawnBurst(px, py, speed, nx, ny, true);
    if (f >= 0.85) spawnImpactStar(px, py, f, nx, ny);
    if (Math.abs(speed) > HEAVY_SPEED) heavyImpact(px, py, Math.abs(speed), nx, ny, onElement);
  }

  // ---------- heavy impacts ----------
  // A really hard hit gets the full cinematic treatment, all scaled by hv (heavyForce):
  //   hit stop     the ball freezes longer (up to ~0.15 s) while the impact frame shows
  //   impact frame the page darkens toward the edges and black manga focus lines rush
  //                in on the point of impact, with a short white flash
  //   shockwave    a chromatic (red/cyan split) ring, plus a flat ring along the surface
  //   cracks       jagged cracks with branches: on the screen glass for the window edges,
  //                into the element for elements; they linger and fade
  //   debris       spinning shards and hot embers, a big dust cloud on floors and tops
  //   shake        the ball's layers shake and nearby page elements are knocked away
  //   boom         a low, slowed-down copy of the hit sound under the normal one
  // surface: true when it hit an element (cracks go into it), false for the window edges.
  // Anime impact frames: for a few frames the whole screen (page, ball and effects)
  // snaps to a stark black-and-white negative, then (on harder hits) to a hard
  // black-and-white positive, then back. It runs while the hit stop holds the ball.
  // At most one a second, so repeated hits can't make the screen strobe.
  let lastNegative = -9;
  function negativeFlash(hv) {
    if (now - lastNegative < 1) return;
    lastNegative = now;
    const t1 = 50 + 30 * hv, t2 = hv > 0.55 ? 40 + 30 * hv : 0, dur = t1 + t2;
    const second = "grayscale(1) contrast(3.4) brightness(1.1)";
    const kf = [{ visibility: "visible", backdropFilter: "invert(1) grayscale(1) contrast(2.8)", offset: 0, easing: "step-end" }];
    if (t2) kf.push({ visibility: "visible", backdropFilter: second, offset: t1 / dur, easing: "step-end" });
    kf.push({ visibility: "visible", backdropFilter: t2 ? second : kf[0].backdropFilter, offset: 1 });
    try { impactEl.animate(kf, { duration: dur }); } catch (_) { /* no Web Animations */ }
  }

  const reducedMotion = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) { return false; } };
  let lastHeavy = 0;
  function heavyImpact(px, py, speed, nx, ny, onElement = false) {
    const hv = heavyForce(speed);
    if (now - lastHeavy < 0.12) return;
    lastHeavy = now;
    if (!behavior.zigzag) hitStopUntil = Math.max(hitStopUntil, now + 0.06 + 0.09 * hv);
    playSfx("wall-hit", 0.55 + 0.45 * hv, 0, 0, 0.5 + 0.08 * Math.random());   // the boom under the crack
    knockAround(px, py, speed, hv);
    if (!(S.effect > 0)) return;
    const s = fxScale(), calm = reducedMotion();
    const tang = Math.atan2(ny, nx) + Math.PI / 2;                 // along the surface
    // white-hot core flash
    pushFx({ type: "flash", x: px, y: py, t0: now, life: 0.16 + 0.1 * hv, r: R * (3 + 3.5 * hv), c1: [255, 170, 80], c2: [255, 255, 245] });
    // impact frame
    if (!calm) {
      const lines = [];
      const n = Math.round((50 + 50 * hv) * Math.min(1, s));
      for (let i = 0; i < n; i++) lines.push({ a: Math.random() * Math.PI * 2, w: rand(0.004, 0.018), in: rand(2.6, 6) });
      pushFx({ type: "frame", x: px, y: py, t0: now, life: 0.13 + 0.12 * hv, hv, lines });
      shakeLayers(4 + 14 * hv, 0.22 + 0.25 * hv);
      if (hv > 0.3) negativeFlash(hv);
    }
    // shockwaves: a round chromatic one, then a flat one hugging the surface
    pushFx({ type: "shock", x: px, y: py, t0: now, life: 0.45 + 0.2 * hv, r0: R * 0.5, r1: R * (5 + 6 * hv), w: R * (0.12 + 0.1 * hv), sq: 1, rot: 0 });
    pushFx({ type: "shock", x: px, y: py, t0: now + 0.04, life: 0.6 + 0.25 * hv, r0: R * 0.8, r1: R * (7 + 9 * hv), w: R * (0.18 + 0.12 * hv), sq: 0.22, rot: tang });
    // cracks
    if (hv > 0.15) spawnCracks(px, py, nx, ny, hv, onElement);
    // shards and embers fly off the surface
    const base = Math.atan2(ny, nx);
    const nShard = Math.round((5 + 14 * hv) * s);
    for (let i = 0; i < nShard; i++) {
      const a = base + rand(-1.2, 1.2), sp = rand(350, 1100) * (0.6 + 0.6 * hv);
      pushFx({ type: "shard", x: px, y: py, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t0: now, life: rand(0.6, 1.2), size: R * rand(0.08, 0.2), rot: Math.random() * 6.3, spin: rand(-18, 18), glass: !onElement, bounced: false });
    }
    const nEmber = Math.round((10 + 26 * hv) * s);
    for (let i = 0; i < nEmber; i++) {
      const a = base + rand(-1.35, 1.35), sp = rand(600, 1700) * (0.6 + 0.5 * hv);
      const hot = Math.random() < 0.5 ? [[255, 130, 40], [255, 236, 190]] : [[255, 200, 80], [255, 255, 235]];
      pushFx({ type: "spark", x: px, y: py, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t0: now, life: rand(0.5, 1.1), len: rand(0.3, 0.8) * R, w: rand(1.2, 2.4), c1: hot[0], c2: hot[1] });
    }
    // a big low dust cloud rolling out along floors and element tops
    if (ny < -0.5) {
      const nd = Math.round((6 + 12 * hv) * s);
      for (let i = 0; i < nd; i++) {
        const side = i % 2 ? 1 : -1, sp = rand(200, 700) * (0.5 + hv);
        pushFx({ type: "dust", x: px + side * rand(0, R * 0.4), y: py - rand(0, R * 0.3), vx: side * sp, vy: -rand(20, 140) * (0.5 + hv), t0: now, life: rand(0.7, 1.3), r0: R * rand(0.3, 0.5), r1: R * rand(0.9, 1.6) * (0.7 + 0.6 * hv) });
      }
    }
  }

  // Jagged cracks from the point of impact. On a window edge the "screen glass" cracks
  // (they spread over the page, with a few web strands between them); on an element
  // they run into it, away from the ball.
  function spawnCracks(px, py, nx, ny, hv, onElement) {
    const into = onElement ? Math.atan2(-ny, -nx) : Math.atan2(ny, nx);
    const n = Math.round(4 + 5 * hv);
    const paths = [];
    const grow = (x0, y0, a, len, depth) => {
      const pts = [[x0, y0]];
      const segs = 4 + Math.floor(Math.random() * 4);
      let cx = x0, cy = y0;
      for (let i = 0; i < segs; i++) {
        a += rand(-0.45, 0.45);
        const l = len / segs * rand(0.6, 1.4);
        cx += Math.cos(a) * l; cy += Math.sin(a) * l;
        pts.push([cx, cy]);
        if (depth < 2 && Math.random() < 0.3) grow(cx, cy, a + (Math.random() < 0.5 ? -1 : 1) * rand(0.4, 0.9), len * rand(0.25, 0.5), depth + 1);
      }
      paths.push({ pts, w: depth ? 0.9 : 1.6 + hv });
    };
    const ends = [];
    for (let i = 0; i < n; i++) {
      const a = into + (i / (n - 1 || 1) - 0.5) * Math.PI * 1.15 + rand(-0.15, 0.15);
      const len = R * rand(1.6, 3.4) * (0.6 + 0.9 * hv);
      grow(px, py, a, len, 0);
      ends.push(paths[paths.length - 1].pts);
    }
    if (!onElement) {
      // web strands across neighbouring cracks
      for (let i = 0; i + 1 < ends.length; i++) {
        const a = ends[i], b = ends[i + 1], k = Math.min(a.length, b.length) - 1;
        const j = Math.max(1, Math.floor(k * rand(0.3, 0.7)));
        if (a[j] && b[j]) paths.push({ pts: [a[j], [(a[j][0] + b[j][0]) / 2 + rand(-4, 4), (a[j][1] + b[j][1]) / 2 + rand(-4, 4)], b[j]], w: 0.8 });
      }
    }
    // Heavy Metal: the crack stays (it moves onto the scars canvas when its time is up)
    pushFx({ type: "crack", x: px, y: py, t0: now, life: 1.6 + 1.2 * hv, paths, scar: !!S.heavyMetal });
  }

  // knock the page elements around the impact outward (silently: the hit has its own sound)
  function knockAround(px, py, speed, hv) {
    if (!S.interact) return;
    const reach = R * (4 + 8 * hv), big = viewW() * viewH() * 0.25;
    for (const p of platforms) {
      if (p.area > big) continue;
      const cx = clamp(px, p.left, p.right), cy = clamp(py, p.top, p.bottom);
      const d = Math.hypot(cx - px, cy - py);
      if (d > reach) continue;
      const k = 1 - d / reach, l = Math.hypot((p.left + p.right) / 2 - px, (p.top + p.bottom) / 2 - py) || 1;
      bump(p.el, speed * (0.35 + 0.65 * k), ((p.left + p.right) / 2 - px) / l, ((p.top + p.bottom) / 2 - py) / l);
    }
  }

  // camera shake for the ball's own layers (the page itself is never moved: shaking
  // <html> would break fixed headers on many sites)
  function shakeLayers(amp, dur) {
    const n = Math.max(4, Math.round(dur / 0.028)), kf = [];
    for (let i = 0; i < n; i++) {
      const d = Math.pow(1 - i / n, 2) * amp;
      kf.push({ translate: `${(rand(-1, 1) * d).toFixed(1)}px ${(rand(-1, 1) * d).toFixed(1)}px` });
    }
    kf.push({ translate: "0px 0px" });
    for (const el of [shadowEl, ballEl, ringsBack, ringsFront, trailEl, vfxEl]) {
      try { el.animate(kf, { duration: dur * 1000, easing: "linear" }); } catch (_) { /* no Web Animations */ }
    }
  }

  // an element that now spins forever: a coloured ripple traces its outline
  function spawnRectRipple(rc) {
    if (!(S.effect > 0) || rc.width * rc.height > viewW() * viewH() * 0.3) return;
    const hue = chromaHue(), pal = hue !== null ? hueCols(hue) : GOLD;
    for (let i = 0; i < 2; i++) {
      pushFx({ type: "rect", x: rc.left, y: rc.top, w: rc.width, h: rc.height, t0: now + i * 0.12, life: 0.6, pad: R * (1.1 + i * 0.6), c1: pal[0], c2: pal[1] });
    }
  }

  // particle types drawn with normal blending (all others are additive)
  const SOLID_FX = new Set(["dust", "crack", "shard", "frame"]);
  // Anime impact frame: the page darkens toward the edges and black focus lines rush
  // in on the point of impact; a short white flash at the very start.
  function drawImpactFrame(g, f, q, w, h) {
    const a = 1 - q, diag = Math.hypot(w, h);
    if (q < 0.25) {
      g.fillStyle = `rgba(255,255,255,${(0.22 * f.hv * (1 - q / 0.25)).toFixed(3)})`;
      g.fillRect(0, 0, w, h);
    }
    const vg = g.createRadialGradient(f.x, f.y, R * 2.5, f.x, f.y, diag);
    vg.addColorStop(0, "rgba(8,6,18,0)");
    vg.addColorStop(1, `rgba(8,6,18,${((0.25 + 0.3 * f.hv) * a).toFixed(3)})`);
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
    // the lines close in a little over the frame, and jitter each frame like hand-drawn ones
    g.fillStyle = `rgba(10,10,18,${(0.7 * Math.min(1, a * 1.6)).toFixed(3)})`;
    g.beginPath();
    for (const l of f.lines) {
      const ang = l.a + rand(-0.006, 0.006), rin = R * l.in * (1.15 - 0.3 * q);
      const ca = Math.cos(ang), sa = Math.sin(ang), wd = l.w;
      g.moveTo(f.x + ca * rin, f.y + sa * rin);
      g.lineTo(f.x + Math.cos(ang - wd) * diag, f.y + Math.sin(ang - wd) * diag);
      g.lineTo(f.x + Math.cos(ang + wd) * diag, f.y + Math.sin(ang + wd) * diag);
      g.closePath();
    }
    g.fill();
  }

  function drawVfx(dt) {
    if (!fx.length) {
      if (vfxDirty) {
        for (const [c, el] of [[vfxCtx, vfxEl], [decalCtx, decalEl]]) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, el.width, el.height); }
        vfxDirty = false;
      }
      return;
    }
    const w = viewW(), h = viewH(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w !== vfxW || h !== vfxH || dpr !== vfxDpr) {
      vfxW = w; vfxH = h; vfxDpr = dpr;
      for (const el of [vfxEl, decalEl]) {
        el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
        el.style.width = w + "px"; el.style.height = h + "px";
      }
    }
    const g = vfxCtx, dg = decalCtx;
    for (const c of [g, dg]) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      c.lineCap = "round"; c.lineJoin = "round";
    }
    vfxDirty = true;
    // dust, cracks, debris and the impact frame first, with normal blending (they
    // have to show on light pages too)
    g.globalCompositeOperation = "source-over";
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      if (!SOLID_FX.has(f.type)) continue;
      const age = now - f.t0;
      if (age > f.life) {
        if (f.scar) addScar(f.paths);
        fx.splice(i, 1); continue;
      }
      if (age < 0) continue;
      const q = age / f.life, a = 1 - q;
      if (f.type === "frame") { drawImpactFrame(g, f, q, w, h); continue; }
      if (f.type === "crack") {
        // grows out in the first ~70 ms, holds, then fades
        const grow = clamp(age / 0.07, 0, 1), fade = f.scar ? 1 : clamp((1 - q) / 0.45, 0, 1);
        for (const pth of f.paths) {
          const m = Math.max(2, Math.ceil(pth.pts.length * grow));
          dg.beginPath();
          for (let j = 0; j < m; j++) j ? dg.lineTo(pth.pts[j][0], pth.pts[j][1]) : dg.moveTo(pth.pts[j][0], pth.pts[j][1]);
          dg.strokeStyle = `rgba(18,20,28,${(0.62 * fade).toFixed(3)})`;
          dg.lineWidth = pth.w;
          dg.stroke();
          dg.save(); dg.translate(0.8, 0.8);
          dg.strokeStyle = `rgba(255,255,255,${(0.55 * fade).toFixed(3)})`;
          dg.lineWidth = Math.max(0.6, pth.w * 0.5);
          dg.stroke();
          dg.restore();
        }
        if (age < 0.25) {
          // white-hot for a moment right where it hit
          const hq = 1 - age / 0.25, gr = dg.createRadialGradient(f.x, f.y, 0, f.x, f.y, R * 1.4);
          gr.addColorStop(0, `rgba(255,240,210,${(0.6 * hq).toFixed(3)})`);
          gr.addColorStop(1, "rgba(255,200,120,0)");
          dg.fillStyle = gr; dg.fillRect(f.x - R * 1.4, f.y - R * 1.4, R * 2.8, R * 2.8);
        }
        continue;
      }
      if (f.type === "shard") {
        f.vy += GRAVITY * dt; f.vx *= Math.exp(-dt * 0.8);
        f.x += f.vx * dt; f.y += f.vy * dt; f.rot += f.spin * dt;
        const fl = floorY() + R;
        if (f.y > fl && f.vy > 0 && !f.bounced) { f.y = fl; f.vy *= -0.3; f.vx *= 0.5; f.spin *= 0.4; f.bounced = true; }
        const al = Math.min(1, a * 2.5), sz = f.size;
        g.save(); g.translate(f.x, f.y); g.rotate(f.rot);
        g.beginPath(); g.moveTo(sz, 0); g.lineTo(-sz * 0.6, sz * 0.7); g.lineTo(-sz * 0.4, -sz * 0.8); g.closePath();
        g.fillStyle = f.glass ? `rgba(200,225,245,${(0.55 * al).toFixed(3)})` : `rgba(70,74,86,${(0.85 * al).toFixed(3)})`;
        g.fill();
        g.strokeStyle = f.glass ? `rgba(255,255,255,${(0.9 * al).toFixed(3)})` : `rgba(210,215,225,${(0.6 * al).toFixed(3)})`;
        g.lineWidth = 0.8; g.stroke();
        g.restore();
        continue;
      }
      f.vx *= Math.exp(-dt * 4); f.vy = f.vy * Math.exp(-dt * 3) - 30 * dt;
      f.x += f.vx * dt; f.y += f.vy * dt;
      const r = lerp(f.r0, f.r1, 1 - Math.pow(1 - q, 2));
      const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      gr.addColorStop(0, `rgba(200,192,180,${(0.32 * a * a).toFixed(3)})`);
      gr.addColorStop(1, "rgba(200,192,180,0)");
      g.fillStyle = gr;
      g.fillRect(f.x - r, f.y - r, r * 2, r * 2);
    }
    g.globalCompositeOperation = "lighter";
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      if (SOLID_FX.has(f.type)) continue;
      const age = now - f.t0;
      if (age > f.life) { fx.splice(i, 1); continue; }
      if (age < 0) continue;
      const q = age / f.life, a = 1 - q;
      const c1 = f.c1 || GOLD[0], c2 = f.c2 || GOLD[1];
      if (f.type === "shock") {
        // chromatic shockwave: red and cyan copies split apart around a white core
        const e = 1 - Math.pow(1 - q, 3), r = f.r0 + (f.r1 - f.r0) * e, sp = 2 + R * 0.12 * e;
        g.save(); g.translate(f.x, f.y); g.rotate(f.rot); g.scale(1, f.sq);
        const ring = (rr, col, lw) => { g.beginPath(); g.arc(0, 0, Math.max(0.1, rr), 0, Math.PI * 2); g.strokeStyle = col; g.lineWidth = lw; g.stroke(); };
        const lw = (f.w * a + 1) / Math.max(f.sq, 0.35);
        ring(r + sp, `rgba(255,60,70,${(0.55 * a).toFixed(3)})`, lw);
        ring(r - sp, `rgba(60,200,255,${(0.55 * a).toFixed(3)})`, lw);
        ring(r, `rgba(255,255,255,${(0.85 * a).toFixed(3)})`, lw * 0.55);
        g.restore();
        continue;
      }
      if (f.type === "flash") {
        const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
        gr.addColorStop(0, `rgba(255,255,235,${(0.95 * a).toFixed(3)})`);
        gr.addColorStop(0.35, rgba(c2, 0.7 * a));
        gr.addColorStop(1, rgba(c1, 0));
        g.fillStyle = gr;
        g.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      } else if (f.type === "ring") {
        const e = 1 - Math.pow(1 - q, 3);
        const r = f.r0 + (f.r1 - f.r0) * e;
        const fxp = f.follow ? x : f.x, fyp = f.follow ? y : f.y;
        g.beginPath(); g.arc(fxp, fyp, r, 0, Math.PI * 2);
        g.strokeStyle = rgba(c1, 0.25 * a * (f.alpha || 1));
        g.lineWidth = f.w * 3 * a + 1;
        g.stroke();
        g.strokeStyle = rgba(c2, 0.9 * a * (f.alpha || 1));
        g.lineWidth = f.w * a + 0.8;
        g.stroke();
      } else if (f.type === "spark") {
        f.vx *= Math.exp(-dt * 3); f.vy *= Math.exp(-dt * 3);
        f.vy += 900 * dt;
        f.x += f.vx * dt; f.y += f.vy * dt;
        const sp = Math.hypot(f.vx, f.vy) || 1;
        const tx = f.x - (f.vx / sp) * f.len * a, ty = f.y - (f.vy / sp) * f.len * a;
        g.beginPath(); g.moveTo(tx, ty); g.lineTo(f.x, f.y);
        g.strokeStyle = rgba(c1, 0.35 * a);
        g.lineWidth = f.w * 3;
        g.stroke();
        g.strokeStyle = rgba(c2, a);
        g.lineWidth = f.w;
        g.stroke();
      } else if (f.type === "streak") {
        // both ends rush outward; the line stretches, then thins away
        const e = 1 - Math.pow(1 - q, 2.2);
        const r0 = lerp(f.r0, f.r1 * 0.85, Math.pow(q, 0.8)), r1 = lerp(f.r0 * 1.2, f.r1, e);
        const ca = Math.cos(f.a), sa = Math.sin(f.a);
        g.beginPath(); g.moveTo(f.x + ca * r0, f.y + sa * r0); g.lineTo(f.x + ca * r1, f.y + sa * r1);
        g.strokeStyle = rgba(c1, 0.3 * a);
        g.lineWidth = f.w * 3.2 * a + 0.5;
        g.stroke();
        g.strokeStyle = rgba(c2, 0.95 * a);
        g.lineWidth = f.w * a + 0.4;
        g.stroke();
      } else if (f.type === "star") {
        const r = f.r * (0.55 + 0.45 * Math.sqrt(q)), n = f.spikes;
        g.beginPath();
        for (let j = 0; j < n * 2; j++) {
          const ang = f.rot + (j / (n * 2)) * Math.PI * 2;
          const rr = j % 2 ? r * 0.16 : r * (j % 4 ? 0.7 : 1);
          g.lineTo(f.x + Math.cos(ang) * rr, f.y + Math.sin(ang) * rr);
        }
        g.closePath();
        g.fillStyle = `rgba(255,255,255,${(0.85 * a).toFixed(3)})`;
        g.fill();
        g.strokeStyle = `rgba(140,215,255,${(0.6 * a).toFixed(3)})`;
        g.lineWidth = 2;
        g.stroke();
      } else if (f.type === "mote") {
        // spirals in to the ball from where it was born
        const e = q * q;
        const r = f.r * (1 - e), ang = f.a + f.spin * e;
        const r2 = f.r * (1 - Math.max(0, q - 0.08) ** 2), ang2 = f.a + f.spin * Math.max(0, q - 0.08) ** 2;
        const mx = x + Math.cos(ang) * r, my = y + Math.sin(ang) * r;
        const tx = x + Math.cos(ang2) * r2, ty = y + Math.sin(ang2) * r2;
        const al = Math.min(1, q * 4) * (r > RS ? 1 : r / RS);
        g.beginPath(); g.moveTo(tx, ty); g.lineTo(mx, my);
        g.strokeStyle = rgba(c1, 0.35 * al);
        g.lineWidth = f.w * 3;
        g.stroke();
        g.strokeStyle = rgba(c2, 0.95 * al);
        g.lineWidth = f.w;
        g.stroke();
      } else if (f.type === "rect") {
        const e = 1 - Math.pow(1 - q, 3), pad = f.pad * e;
        const rx = f.x - pad, ry = f.y - pad, rw = f.w + pad * 2, rh = f.h + pad * 2, rr = Math.min(R * 0.4 + pad, rw / 2, rh / 2);
        g.beginPath();
        if (g.roundRect) g.roundRect(rx, ry, rw, rh, rr); else g.rect(rx, ry, rw, rh);
        g.strokeStyle = rgba(c1, 0.3 * a);
        g.lineWidth = R * 0.25 * a + 1;
        g.stroke();
        g.strokeStyle = rgba(c2, 0.85 * a);
        g.lineWidth = R * 0.06 * a + 0.8;
        g.stroke();
      } else if (f.type === "glint") {
        const s = Math.sin(Math.PI * q), gx = x + f.ox * R, gy = y + f.oy * R, L = R * 0.55 * s;
        const gr = g.createRadialGradient(gx, gy, 0, gx, gy, R * 0.3 * s + 0.1);
        gr.addColorStop(0, `rgba(255,255,255,${(0.7 * s).toFixed(3)})`);
        gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr;
        g.fillRect(gx - R * 0.3, gy - R * 0.3, R * 0.6, R * 0.6);
        g.save();
        g.translate(gx, gy); g.rotate(f.rot + q * 0.6);
        g.strokeStyle = `rgba(255,255,255,${(0.9 * s).toFixed(3)})`;
        g.lineWidth = Math.max(1, R * 0.035);
        g.beginPath();
        g.moveTo(-L, 0); g.lineTo(L, 0); g.moveTo(0, -L * 0.7); g.lineTo(0, L * 0.7);
        g.stroke();
        g.restore();
      }
    }
    g.globalCompositeOperation = "source-over";
  }

  // ---------- speed trail (behind the ball) ----------
  // A glowing ribbon that streams off the ball when it flies fast, with faint
  // afterimages of the ball at full speed. Rainbow during the golden cycle.
  const trailCtx = trailEl.getContext("2d");
  const trail = [];   // { x, y, t, a, c }  a = strength 0..1, c = colour
  let trailDirty = false, trailW = 0, trailH = 0, trailDpr = 0;
  function clearTrail(keep) {
    if (!keep) trail.length = 0;
    if (trailDirty) { trailCtx.setTransform(1, 0, 0, 1, 0, 0); trailCtx.clearRect(0, 0, trailEl.width, trailEl.height); trailDirty = false; }
  }
  function drawTrail(mvx, mvy) {
    const sp = Math.hypot(mvx, mvy);
    const b = behavior.name, spiral = b === "goldenSpiral", shot = b === "shoot" && now < behavior.until;
    let a = clamp((sp - 1000) / 1400, 0, 1);
    if (spiral) a = clamp(0.35 + sp / 2500, 0, 1);
    if (shot) a = Math.max(a, clamp(sp / 2400, 0, 1));
    if (drag || pocketState !== "out" || !(S.effect > 0)) a = 0;
    a *= Math.min(1, S.effect);
    const last = trail[trail.length - 1];
    if (last && Math.hypot(x - last.x, y - last.y) > Math.max(400, sp * 0.1)) trail.length = 0;   // teleported: don't draw a line across the screen
    const hue = chromaHue();
    const c = hue !== null ? hsl(hue, 1, 0.6) : (golden.active ? [255, 200, 70] : shot ? [255, 205, 110] : [130, 215, 255]);
    if (a > 0 || trail.length) trail.push({ x, y, t: now, a, c });
    const keep = spiral || golden.active ? 0.34 : 0.2;
    while (trail.length && now - trail[0].t > keep) trail.shift();
    if (trail.length < 2 || !trail.some((p) => p.a > 0.01)) { clearTrail(true); return; }

    const w = viewW(), h = viewH(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w !== trailW || h !== trailH || dpr !== trailDpr) {
      trailW = w; trailH = h; trailDpr = dpr;
      trailEl.width = Math.round(w * dpr); trailEl.height = Math.round(h * dpr);
      trailEl.style.width = w + "px"; trailEl.style.height = h + "px";
    }
    const g = trailCtx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round"; g.lineJoin = "round";
    trailDirty = true;

    // afterimages: soft copies of the ball every few hundredths of a second
    for (let i = 0; i < trail.length - 1; i += 3) {
      const p = trail[i], k = 1 - (now - p.t) / keep;
      if (p.a < 0.55 || k <= 0) continue;
      const gr = g.createRadialGradient(p.x, p.y, R * 0.2, p.x, p.y, R);
      gr.addColorStop(0, rgba(p.c, 0.1 * k * p.a));
      gr.addColorStop(0.8, rgba(p.c, 0.16 * k * p.a));
      gr.addColorStop(1, rgba(p.c, 0));
      g.fillStyle = gr;
      g.fillRect(p.x - R, p.y - R, R * 2, R * 2);
    }
    // the ribbon: wide soft glow, then a bright core, tapering toward the tail
    for (const pass of [0, 1]) {
      for (let i = 1; i < trail.length; i++) {
        const p0 = trail[i - 1], p1 = trail[i];
        const k = 1 - (now - p1.t) / keep, s = p1.a * k;
        if (s < 0.01) continue;
        g.beginPath(); g.moveTo(p0.x, p0.y); g.lineTo(p1.x, p1.y);
        if (pass === 0) {
          g.strokeStyle = rgba(p1.c, 0.22 * s);
          g.lineWidth = R * (0.4 + 1.3 * k) * Math.min(1, p1.a + 0.3);
        } else {
          g.strokeStyle = rgba(mixRgb(p1.c, [255, 255, 255], 0.65), 0.75 * s);
          g.lineWidth = R * (0.08 + 0.42 * k) * Math.min(1, p1.a + 0.3);
        }
        g.stroke();
      }
    }
    g.globalCompositeOperation = "source-over";
  }

  // ---------- power-shot charge VFX ----------
  // Energy streams in to the ball from all round it, pressure rings pulse off it
  // faster and faster, and the ball itself heats to a white-gold glow (updateChroma).
  let chargeMoteAcc = 0, chargePulseAt = 0, nextGlint = 0;
  function chargeVfx(p, dt) {
    if (!(S.effect > 0)) return;
    const s = fxScale();
    chargeMoteAcc += (8 + 70 * p * p) * s * dt;
    const pal = [mixRgb([110, 210, 255], [255, 196, 60], clamp((p - 0.35) / 0.5, 0, 1)), mixRgb([235, 250, 255], [255, 246, 200], p)];
    while (chargeMoteAcc >= 1) {
      chargeMoteAcc -= 1;
      pushFx({ type: "mote", follow: true, t0: now, life: rand(0.35, 0.6) * (1.2 - 0.5 * p), r: R * rand(2.2, 4.5), a: Math.random() * Math.PI * 2, spin: rand(1.2, 2.6) * (Math.random() < 0.5 ? -1 : 1), w: rand(1, 2.2), c1: pal[0], c2: pal[1] });
    }
    const gap = 0.5 - 0.38 * p;
    if (p > 0.15 && now - chargePulseAt > gap) {
      chargePulseAt = now;
      pushFx({ type: "ring", follow: true, t0: now, life: 0.45, r0: RS * 1.05, r1: RS * (2.2 + 1.6 * p), w: R * (0.04 + 0.08 * p), alpha: 0.35 + 0.5 * p, c1: pal[0], c2: pal[1] });
    }
  }

  function applySize(r) {
    R = r; SIZE = R * 2; RS = R / 1.04; RC = Math.round(SIZE * 2.4); FOOT = R * 0.6;
    wrapEl.style.setProperty("--size", SIZE + "px");
    wrapEl.style.setProperty("--rc", RC + "px");
    wrapEl.style.setProperty("--sh", Math.round(R * 0.5) + "px");
    if (renderer) renderer.setSize(SIZE);
    ringDpr = 0;
    rings.length = 0;
    layoutPocket();
    if (grounded && !onEl) y = floorY();
    if (onEl) { const rc = onEl.getBoundingClientRect(); y = rc.top - R; }
    clampToView(false);
  }

  // ---------- leather pocket (where the ball is kept) ----------
  // Hangs on the window edge. Click it to release the ball; click it again while
  // the ball is out to call it back. Dropping the ball onto it stores it too.
  let pocketState = "stored";   // "stored" | "out" | "returning"
  let pocketInit = false;
  let pocketBox = { left: 0, top: 0, w: 0 };
  let ret = null;               // return-flight tween
  let flapTimer = 0;

  function layoutPocket() {
    const w = R * 2.6, vw = viewW(), vh = viewH();
    const left = S.pocketSide === "left" ? 0 : vw - w;
    const top = clamp(vh * 0.3, 0, Math.max(0, vh - w * 2));
    pocketBox = { left, top, w };
    wrapEl.style.setProperty("--pw", w + "px");
    for (const el of pocketEls) {
      el.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
      el.classList.toggle("left", S.pocketSide === "left");
    }
  }
  // centre of the ball when it sits in the pocket (svg 50,140 of 100x200)
  const socket = () => ({ x: pocketBox.left + pocketBox.w * 0.5, y: pocketBox.top + pocketBox.w * 1.4 });

  function setFlap(open, closeAfterMs) {
    for (const el of pocketEls) el.classList.toggle("open", open);
    clearTimeout(flapTimer);
    if (closeAfterMs) flapTimer = setTimeout(() => setFlap(false), closeAfterMs);
  }
  function release() {
    if (pocketState !== "stored") return;
    wake();
    setFlap(true, 800);
    pocketState = "out";
    const s = socket(); x = s.x; y = s.y;
    const dir = S.pocketSide === "left" ? 1 : -1;
    vx = dir * rand(450, 750); vy = -rand(550, 800);
    spinY = rand(18, 30) * (Math.random() < 0.5 ? -1 : 1);
    grounded = false; onEl = null;
    behavior = { name: "airborne", until: now + 1e9, tvx: 0 };
  }
  function recall() {
    if (pocketState !== "out" || drag) return;
    wake();
    setFlap(true);
    const s = socket();
    ret = { x0: x, y0: y, t0: now, dur: clamp(0.45 + Math.hypot(s.x - x, s.y - y) / 2200, 0.45, 1.1) };
    pocketState = "returning";
    grounded = false; onEl = null; vx = vy = 0;
  }
  function store() {
    wake();
    pocketState = "stored";
    ret = null; vx = vy = 0; grounded = false; onEl = null;
    const s = socket(); x = s.x; y = s.y;
    behavior = { name: "stored", until: now + 1e9, tvx: 0 };
    if (golden.active) endGolden();
    setFlap(true, 220); // snap shut
  }
  for (const el of pocketEls) {
    el.querySelector(".hit").addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (pocketState === "stored") release();
      else if (pocketState === "out") recall();
    });
  }

  // ---------- page elements as platforms ----------
  // The ball can land on the top edge of visible page elements, ride them while
  // scrolling, hop up onto them, and knock them about when it hits them hard.
  const PLATFORM_SEL = "img,picture,video,canvas,svg,button,input,textarea,select,iframe,h1,h2,h3,h4,h5,h6,p,li,pre,table,blockquote,figure,hr,nav,header,footer,aside,article,section,form,div,[role=button],[role=img],a,span,i,b,strong,em,small,label";
  const TEXT_TAGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6", "P", "LI", "PRE", "BLOCKQUOTE"]);
  // inline elements (links, ratings, prices, labels...): count if they show text of
  // their own or an icon (background image / box), like block elements
  const INLINE_TAGS = new Set(["A", "SPAN", "I", "B", "STRONG", "EM", "SMALL", "LABEL"]);
  function hasOwnText(el) {
    for (const n of el.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) return true;
    return false;
  }
  const visCache = new WeakMap();
  let platforms = [];
  let lastScan = 0;

  // Only elements you can actually see count. Images, video, canvas and frames show
  // their own content. Everything else needs a visible box: a fill that differs from
  // what's behind it, a background image, a shadow, or a border whose colour differs
  // from what's behind it. A box that is transparent, or the same colour as the page
  // behind it with no visible border, is ignored (so are invisible borders).
  // Text blocks also count if their text is visible.
  const MEDIA_TAGS = new Set(["IMG", "VIDEO", "CANVAS", "svg", "SVG", "IFRAME", "PICTURE"]);
  function parseColor(str) {
    const m = /rgba?\(([^)]+)\)/.exec(str || "");
    if (!m) return null;
    const n = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
    return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
  }
  // the solid colour behind an element: first ancestor with an opaque-ish background
  let backdropCache = new Map();   // element -> colour behind its children (reset every scan)
  function backdropOf(el) {
    const e = el.parentElement;
    if (!e) return [255, 255, 255, 1];
    if (backdropCache.has(e)) return backdropCache.get(e);
    const cs = getComputedStyle(e);
    const c = parseColor(cs.backgroundColor);
    const r = c && c[3] > 0.5 ? c
      : cs.backgroundImage !== "none" ? null      // unknown (image behind)
      : backdropOf(e);
    backdropCache.set(e, r);
    return r;
  }
  // does colour c stand out against backdrop bd?
  function standsOut(c, bd) {
    if (!c || c[3] < 0.1) return false;
    if (!bd) return true;
    const a = c[3], d = [0, 1, 2].map((i) => Math.abs(c[i] * a + bd[i] * (1 - a) - bd[i]));
    return d[0] + d[1] + d[2] > 24;
  }
  function looksSolid(el) {
    const c = visCache.get(el);
    if (c && now - c.t < 5) return c.v;
    let v = false;
    const cs = getComputedStyle(el);
    if (cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0.1 && cs.display !== "contents") {
      if (MEDIA_TAGS.has(el.tagName)) v = true;
      else {
        const bd = backdropOf(el);
        const border = ["Top", "Right", "Bottom", "Left"].some((side) =>
          parseFloat(cs["border" + side + "Width"]) > 0 && cs["border" + side + "Style"] !== "none" &&
          cs["border" + side + "Style"] !== "hidden" && standsOut(parseColor(cs["border" + side + "Color"]), bd));
        v = standsOut(parseColor(cs.backgroundColor), bd) || cs.backgroundImage !== "none" ||
          cs.boxShadow !== "none" || border;
        const textual = TEXT_TAGS.has(el.tagName) ? el.textContent.trim() : INLINE_TAGS.has(el.tagName) && hasOwnText(el);
        if (!v && textual) {
          const own = parseColor(cs.backgroundColor);
          v = standsOut(parseColor(cs.color), own && own[3] > 0.5 ? own : bd);
        }
      }
    }
    visCache.set(el, { t: now, v });
    return v;
  }

  // The page is only scanned again when it changed: a DOM change (seen by a
  // MutationObserver that switches itself off after the first change, so a busy page
  // costs one callback per scan), a scroll or a resize. CSS-only movement is caught by
  // a slow catch-up scan every few seconds. Nothing is scanned while the ball is put away.
  let pageChanged = true;
  const pageObserver = new MutationObserver(() => { pageChanged = true; pageObserver.disconnect(); });
  const scanWanted = () => attached && pocketState !== "stored";
  function scanPlatforms() {
    lastScan = now;
    pageChanged = false;
    pageObserver.disconnect();
    pageObserver.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    backdropCache = new Map();
    if (!S.interact) { platforms = []; return; }
    const vw = viewW(), vh = viewH();
    const list = [];
    const els = document.querySelectorAll(PLATFORM_SEL);
    const max = Math.min(els.length, 15000);
    for (let i = 0; i < max; i++) {
      const el = els[i];
      if (el === host || (dbg.ignore && dbg.ignore.contains(el))) continue;
      if (broken.length && el.closest("[" + BROKEN_ATTR + "]")) continue;
      const r = el.getBoundingClientRect();
      if (r.right < 0 || r.left > vw || r.bottom < 0 || r.top > vh) continue;
      const img = isImage(el);
      // can it be stood on? (wide enough, room above, above the floor, not a page wrapper)
      const land = r.width >= Math.max(36, R * 1.2) && r.height >= 10 &&
        r.top >= SIZE + 4 && r.top <= vh - 12 &&
        !(r.width >= vw * 0.97 && r.height >= vh * 0.9);
      // small images can't be stood on but can still be hit
      const hitImg = img && r.width >= 12 && r.height >= 12;
      if (!land && !hitImg) continue;
      if (!looksSolid(el)) continue;
      list.push({ el, left: r.left, right: r.right, top: r.top, bottom: r.bottom, area: r.width * r.height, land, img });
    }
    platforms = list;
  }

  const IMAGE_TAGS = new Set(["IMG", "svg", "SVG", "PICTURE"]);
  function isImage(el) {
    return IMAGE_TAGS.has(el.tagName) || el.getAttribute("role") === "img";
  }

  // spin an image the ball hit (Web Animations, on top of its own transform)
  const spinningUntil = new WeakMap();
  const spinsForever = new WeakSet();
  function spinImage(el, power, dir) {
    if (!el || !el.animate || spinsForever.has(el)) return;
    if ((spinningUntil.get(el) || 0) > now) return;
    if (heavyBreak(el, power, dir)) return;
    const f = impactForce(power);
    if (f < FORCE_MIN) return;
    const sgn = Math.abs(dir) > 1 ? Math.sign(dir) : (Math.random() < 0.5 ? -1 : 1);
    playElementHit(power, "spin");
    if (f < 0.3) {
      // a light tap only rocks it instead of spinning it all the way round
      const deg = sgn * (12 + 60 * f);
      spinningUntil.set(el, now + 0.7);
      try {
        el.animate([
          { transform: "rotate(0deg)" },
          { transform: `rotate(${deg}deg)`, offset: 0.3 },
          { transform: `rotate(${-deg * 0.4}deg)`, offset: 0.65 },
          { transform: "rotate(0deg)" },
        ], { duration: 700, easing: "ease-out", composite: "add" });
      } catch (_) { /* element can't be animated */ }
      return;
    }
    // harder hits spin longer (up to the configured time) and faster (more turns)
    const secs = S.spinLength * (0.35 + 0.65 * f);
    const turns = Math.max(1, Math.round(secs * (0.6 + 1.6 * f)));
    spinningUntil.set(el, now + secs);
    try {
      el.animate([
        { transform: "rotate(0deg)" },
        { transform: `rotate(${sgn * 360 * turns}deg)` },
      ], { duration: secs * 1000, easing: "cubic-bezier(.12,.8,.3,1)", composite: "add" });
    } catch (_) { /* element can't be animated */ }
  }

  // golden spin: whatever it hits keeps spinning until the page is reloaded (with the
  // "Spin forever" setting off it gets a big spin that stops again)
  function spinForever(el, dir) {
    if (!el || !el.animate || spinsForever.has(el)) return;
    if (!S.goldenForever && (spinningUntil.get(el) || 0) > now) return;   // already spinning: no repeat burst
    const rc = el.getBoundingClientRect();
    // yellow impact burst where the ball touches it, sparks flying back toward the ball
    const hx = clamp(x, rc.left, rc.right), hy = clamp(y, rc.top, rc.bottom);
    spawnBurst(hx, hy, Math.max(1200, Math.hypot(vx, vy)), x - hx, y - hy);
    if (!isImage(el) && rc.width * rc.height > viewW() * viewH() * 0.3) { bump(el, 1500, 0, -1, "side"); return; } // not whole layouts
    if (heavyBreak(el, 2600, dir, true)) return;
    if (!S.goldenForever) { spawnRectRipple(rc); spinImage(el, 2600, dir); return; }
    spinsForever.add(el);
    spawnRectRipple(rc);
    playElementHit(2000, "spin");
    const sgn = Math.abs(dir) > 1 ? Math.sign(dir) : (Math.random() < 0.5 ? -1 : 1);
    try {
      // a quick golden wind-up, then constant spinning forever
      el.animate([
        { transform: "rotate(0deg)" },
        { transform: `rotate(${sgn * 720}deg)` },
      ], { duration: 900, easing: "ease-in", composite: "add" }).onfinish = () => {
        el.animate([
          { transform: "rotate(0deg)" },
          { transform: `rotate(${sgn * 360}deg)` },
        ], { duration: 618, iterations: Infinity, easing: "linear", composite: "add" });
      };
    } catch (_) { /* element can't be animated */ }
  }

  // ball hit an element from below: it spins (if enabled; during a golden spin it
  // spins forever). Hits from the top or the sides never spin anything, they only
  // knock it about.
  function hitFromBelow(el, power, dir) {
    if (heavyBreak(el, golden.active ? Math.max(power, 2600) : power, dir, golden.active)) return;
    if (ghosting() || (golden.active && golden.flung)) spinImage(el, Math.max(power, 2600), dir);   // after the golden fling: a big spin, but it stops
    else if (golden.active) spinForever(el, dir);
    else if (S.spinImages) spinImage(el, power, dir);
    else bump(el, power, 0, -1, "side");
  }
  let scrollTimer = 0;
  window.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    pageChanged = true;
    if (scanWanted()) scrollTimer = setTimeout(() => { if (scanWanted()) scanPlatforms(); }, 120);
  }, { passive: true, capture: true });

  // knock an element about (Web Animations, composited on top of its own transform)
  const bumped = new WeakMap();
  // side: which hit sound to play ("top" / "side"); leave it out for a silent bump
  function bump(el, power, dx, dy, side) {
    if (!el || !el.animate) return;
    if (now - (bumped.get(el) || -9) < 0.45) return;
    bumped.set(el, now);
    const f = impactForce(power);
    if (f < FORCE_MIN) return;
    if (side) playElementHit(power, side);
    // squared so soft taps stay subtle and only hard hits really knock it about
    const a = 0.12 + 0.88 * f * f;
    const big = el.getBoundingClientRect();
    const scale = clamp(160 / Math.max(big.width, big.height, 1), 0.25, 1); // big things move less
    const hv = heavyForce(power);
    const push = 6 + 16 * f + 34 * hv;                                       // knockback distance (px)
    const mx = dx * push * a * scale, my = dy * push * a * scale, rot = (Math.random() - 0.5) * (8 + 14 * hv) * a * scale;
    const dur = 300 + 320 * f + 260 * hv;
    try {
      el.animate([
        { transform: "translate(0px, 0px) rotate(0deg)" },
        { transform: `translate(${mx}px, ${my}px) rotate(${rot}deg)`, offset: 0.25 },
        { transform: `translate(${-mx * 0.45}px, ${-my * 0.45}px) rotate(${-rot * 0.5}deg)`, offset: 0.6 },
        { transform: "translate(0px, 0px) rotate(0deg)" },
      ], { duration: dur, easing: "ease-out", composite: "add" });
    } catch (_) { /* element can't be animated */ }
  }

  // ---------- Heavy Metal: hits break page elements apart ----------
  // Only visual. The element that was hit is hidden (visibility + opacity, so the page
  // layout doesn't move) and copies of its visible parts fly off as debris in the pet's
  // own layer: boxes, images and other solid bodies split in half along a jagged line,
  // text bursts into its words (now and then a letter breaks off), and transparent or
  // tiny parts are simply dropped. Debris only bounces off the window edges: never off
  // the ball, the page or other debris. The overlay's repair button undoes all of it.
  const HM_FORCE = 0.3;                 // hits at least this hard break things (what spins fully)
  const DEBRIS_PER_HIT = 360, DEBRIS_MAX = 1100, CANDIDATES_MAX = 2500;
  const BROKEN_ATTR = "data-steelball-broken";
  const debris = [];                    // flying / resting pieces
  const broken = [];                    // hidden originals with their old inline styles
  // these show content of their own and are never looked into (frames and plugins vanish)
  const OPAQUE_TAGS = new Set(["IMG", "VIDEO", "CANVAS", "svg", "SVG", "IFRAME", "EMBED", "OBJECT"]);
  const BOX_CSS = ["background-color", "background-image", "background-size", "background-position", "background-repeat",
    "background-origin", "background-clip", "box-shadow",
    "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
    ...["top", "right", "bottom", "left"].flatMap((s) => [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`])];
  const TEXT_CSS = ["font-family", "font-size", "font-weight", "font-style", "font-variant", "font-stretch",
    "font-feature-settings", "font-variation-settings", "letter-spacing", "text-transform", "text-shadow", "color",
    "text-decoration-line", "text-decoration-style", "text-decoration-color", "text-decoration-thickness",
    "-webkit-text-stroke-width", "-webkit-text-stroke-color", "-webkit-text-fill-color"];
  const SVG_CSS = ["fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap",
    "stroke-linejoin", "opacity", "color", "stop-color", "stop-opacity"];
  const BASE_CSS = "position:absolute;left:0;top:0;margin:0;padding:0;box-sizing:border-box;pointer-events:none;max-width:none;max-height:none;";
  function copyCss(node, cs, props) {
    for (const p of props) {
      const v = cs.getPropertyValue(p);
      if (v) node.style.setProperty(p, v);
    }
  }

  // does this element draw a box of its own (fill, image, shadow or border you can see)?
  function boxVisible(el, cs) {
    if (cs.backgroundImage !== "none" || cs.boxShadow !== "none") return true;
    const bd = backdropOf(el);
    if (standsOut(parseColor(cs.backgroundColor), bd)) return true;
    return ["Top", "Right", "Bottom", "Left"].some((side) =>
      parseFloat(cs["border" + side + "Width"]) > 0 && cs["border" + side + "Style"] !== "none" &&
      cs["border" + side + "Style"] !== "hidden" && standsOut(parseColor(cs["border" + side + "Color"]), bd));
  }
  const overlaps = (r, c) => r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < c.bottom;

  // a copy of an image, video frame, canvas or svg, sized w x h (null: can't be copied)
  function mediaNode(el, cs, w, h) {
    let n;
    if (el.tagName === "IMG") {
      const src = el.currentSrc || el.src;
      if (!src || !el.complete || !el.naturalWidth) return null;
      n = document.createElement("img");
      n.alt = ""; n.draggable = false;
      n.referrerPolicy = el.referrerPolicy || "";
      if (el.crossOrigin) n.crossOrigin = el.crossOrigin;
      n.src = src;
      n.style.cssText = BASE_CSS;
      n.style.objectFit = cs.objectFit; n.style.objectPosition = cs.objectPosition;
    } else if (el.tagName === "VIDEO" || el.tagName === "CANVAS") {
      const k = Math.min(1, 1400 / Math.max(w, h));
      n = document.createElement("canvas");
      n.width = Math.max(1, Math.round(w * k)); n.height = Math.max(1, Math.round(h * k));
      n.style.cssText = BASE_CSS;
      try {
        const g = n.getContext("2d");
        if (el.tagName === "VIDEO") {
          g.fillStyle = "#000"; g.fillRect(0, 0, n.width, n.height);
          const vw = el.videoWidth, vh = el.videoHeight;
          if (vw && vh) {
            const s = (cs.objectFit === "cover" ? Math.max : Math.min)(n.width / vw, n.height / vh);
            g.drawImage(el, (n.width - vw * s) / 2, (n.height - vh * s) / 2, vw * s, vh * s);
          }
        } else g.drawImage(el, 0, 0, n.width, n.height);
      } catch (_) { /* nothing to draw */ }
    } else if (el.tagName.toLowerCase() === "svg") {
      n = el.cloneNode(true);
      // page styles don't reach into the pet's layer: bake the colours in
      const src = el.querySelectorAll("*"), dst = n.querySelectorAll("*");
      for (let i = 0; i < src.length && i < 400; i++) copyCss(dst[i], getComputedStyle(src[i]), SVG_CSS);
      copyCss(n, cs, SVG_CSS);
      n.removeAttribute("class");
      n.setAttribute("width", w); n.setAttribute("height", h);
      n.style.cssText += ";" + BASE_CSS + "display:block;overflow:visible;";
    } else return null;
    n.style.width = w + "px"; n.style.height = h + "px";
    for (const p of BOX_CSS.slice(8, 12)) n.style.setProperty(p, cs.getPropertyValue(p));   // rounded corners
    return n;
  }
  function boxNode(cs, w, h) {
    const n = document.createElement("div");
    n.style.cssText = BASE_CSS;
    copyCss(n, cs, BOX_CSS);
    n.style.width = w + "px"; n.style.height = h + "px";
    return n;
  }
  function wordNode(c) {
    const n = document.createElement("span");
    n.style.cssText = BASE_CSS + "white-space:pre;display:block;";
    copyCss(n, c.cs, TEXT_CSS);
    if (c.mid && c.cs.textTransform === "capitalize") n.style.textTransform = "none";
    n.style.lineHeight = c.r.height + "px";
    n.style.height = c.r.height + "px";
    n.textContent = c.text;
    return n;
  }
  // a second copy for the other half (a canvas copy needs its pixels drawn again)
  function dupe(n) {
    if (n.tagName !== "CANVAS") return n.cloneNode(true);
    const c = n.cloneNode(false);
    try { c.getContext("2d").drawImage(n, 0, 0); } catch (_) { /* tainted or empty */ }
    return c;
  }

  // Everything visible inside el, as a list of pieces to make. Parts that are clipped
  // away by a scrolling / overflow-hidden parent, off screen, see-through or tiny are left out.
  function collectPieces(root) {
    const out = [], range = document.createRange();
    const visit = (el, clip, depth) => {
      if (out.length >= CANDIDATES_MAX || depth > 60 || el === host) return;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || parseFloat(cs.opacity) < 0.1) return;
      const r = el.getBoundingClientRect();
      const shown = cs.visibility !== "hidden" && overlaps(r, clip);
      const solid = r.width >= 8 && r.height >= 8;
      if (OPAQUE_TAGS.has(el.tagName)) {
        if (shown && solid) out.push({ kind: "media", el, cs, r });
        return;
      }
      if (shown && solid && boxVisible(el, cs)) out.push({ kind: "box", cs, r });
      if (shown) {
        const col = parseColor(cs.webkitTextFillColor || cs.color);
        if (col && col[3] >= 0.1) for (const n of el.childNodes) if (n.nodeType === 3) collectWords(out, n, cs, range, clip);
      }
      if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
        clip = { left: Math.max(clip.left, r.left), top: Math.max(clip.top, r.top), right: Math.min(clip.right, r.right), bottom: Math.min(clip.bottom, r.bottom) };
        if (clip.right <= clip.left || clip.bottom <= clip.top) return;
      }
      for (const c of el.children) visit(c, clip, depth + 1);
    };
    visit(root, { left: 0, top: 0, right: viewW(), bottom: viewH() }, 0);
    return out;
  }
  const lowSurrogate = (s, i) => { const c = s.charCodeAt(i); return c >= 0xdc00 && c <= 0xdfff; };
  function collectWords(out, tn, cs, range, clip) {
    const text = tn.nodeValue, re = /\S+/g;
    const add = (a, b, mid) => {
      range.setStart(tn, a); range.setEnd(tn, b);
      const rr = range.getClientRects()[0];
      if (!rr || rr.width < 2 || rr.height < 2 || !overlaps(rr, clip)) return;
      out.push({ kind: "word", text: text.slice(a, b), cs, r: rr, mid });
    };
    let m;
    while ((m = re.exec(text)) && out.length < CANDIDATES_MAX) {
      const a = m.index, len = m[0].length;
      // sometimes a letter breaks off the front or the back
      if (len >= 3 && Math.random() < 0.2) {
        const cut = Math.random() < 0.5 ? 1 : len - 1;
        if (!lowSurrogate(m[0], cut)) { add(a, a + cut, false); add(a + cut, a + len, true); continue; }
      }
      add(a, a + len, false);
    }
  }

  // a jagged line across a w x h box: [x, y] points from one edge to the other.
  // vertical: top to bottom at about x = at, else left to right at about y = at
  function jaggedLine(w, h, at, vertical) {
    const pts = [], n = 5 + Math.floor(Math.random() * 4), len = vertical ? h : w, amp = (vertical ? w : h) * 0.09;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * len, off = at + (i === 0 || i === n ? rand(-amp, amp) * 0.5 : rand(-amp, amp));
      pts.push(vertical ? [off, t] : [t, off]);
    }
    return pts;
  }

  // set one piece flying: node is laid out at r (viewport), cx/cy = its centre in its own box
  function launchPiece(node, r, cx, cy, hw, hh, v) {
    node.style.transformOrigin = `${cx}px ${cy}px`;
    node.style.willChange = "transform";
    debrisEl.appendChild(node);
    const p = { el: node, x: r.left + cx, y: r.top + cy, cx, cy, hw, hh, vx: v.vx, vy: v.vy, a: 0, w: v.w, sleep: false, rest: 0,
      ax: r.left + cx, ay: r.top + cy, aa: 0, still: 0, ground: 0 };
    debris.push(p);
    renderPiece(p);
  }
  function renderPiece(p) {
    p.el.style.transform = `translate(${(p.x - p.cx).toFixed(1)}px, ${(p.y - p.cy).toFixed(1)}px) rotate(${p.a.toFixed(3)}rad)`;
  }

  // Break el apart. hx/hy: where it was hit; f: hit force 0..1.
  function shatter(el, hx, hy, f, hard) {
    const cands = collectPieces(el);
    // keep the pieces nearest the hit; the rest just disappear (too many to fly)
    const dist = (c) => Math.hypot(clamp(hx, c.r.left, c.r.right) - hx, clamp(hy, c.r.top, c.r.bottom) - hy);
    if (cands.length > DEBRIS_PER_HIT) {
      for (const c of cands) c.d = dist(c);
      cands.sort((a, b) => a.d - b.d).length = DEBRIS_PER_HIT;
    }
    // make room: drop the oldest resting pieces first, then the oldest flying ones
    let over = debris.length + cands.length * 1.3 - DEBRIS_MAX;
    for (let i = 0; i < debris.length && over > 0; i++) if (debris[i].sleep) { debris[i].el.remove(); debris[i] = null; over--; }
    for (let i = 0; i < debris.length && over > 0; i++) if (debris[i]) { debris[i].el.remove(); debris[i] = null; over--; }
    for (let i = debris.length - 1; i >= 0; i--) if (!debris[i]) debris.splice(i, 1);

    // Only the hit itself pushes pieces: along the ball's motion and away from the point of
    // impact, fading with distance. Pieces further away just lose their support and fall.
    const bs = Math.hypot(vx, vy);
    const ux = bs > 200 ? vx / bs : 0, uy = bs > 200 ? vy / bs : -1;
    const imp = (350 + 1300 * f) * (hard ? 1.4 : 1), R0 = 40 + 140 * f;
    // velocity and spin for a piece centred at px/py with half sizes hw/hh
    function kick(px, py, hw, hh) {
      const dx = px - hx, dy = py - hy, dl = Math.hypot(dx, dy) || 1;
      const gap = Math.hypot(Math.max(0, Math.abs(dx) - hw), Math.max(0, Math.abs(dy) - hh));   // 0 if the hit is on it
      const light = clamp(Math.sqrt(1600 / Math.max(4 * hw * hh, 1)), 0.3, 1.6);               // small things fly further
      const sp = imp * light / (1 + (gap / R0) ** 2);
      const jx = (ux * 0.65 + (dx / dl) * 0.35) * sp, jy = (uy * 0.65 + (dy / dl) * 0.35) * sp;
      // pushed at the point of impact, off its centre, so it starts turning
      const rx = clamp(hx - px, -hw, hw), ry = clamp(hy - py, -hh, hh);
      const w = clamp(((rx * jy - ry * jx) / pieceInertia(hw, hh)) * 0.5, -18, 18);
      return { vx: jx + rand(-20, 20), vy: jy + rand(-20, 20), w: w + rand(-0.4, 0.4) };
    }
    for (const c of cands) {
      const w = c.r.width, h = c.r.height;
      if (c.kind === "word") {
        launchPiece(wordNode(c), c.r, w / 2, h / 2, w / 2, h / 2, kick(c.r.left + w / 2, c.r.top + h / 2, w / 2, h / 2));
        continue;
      }
      const node = c.kind === "media" ? mediaNode(c.el, c.cs, w, h) : boxNode(c.cs, w, h);
      if (!node) continue;
      if (w * h < 34 * 34 || w < 14 || h < 14) {
        // too small to split: comes off whole
        launchPiece(node, c.r, w / 2, h / 2, w / 2, h / 2, kick(c.r.left + w / 2, c.r.top + h / 2, w / 2, h / 2));
        continue;
      }
      // break in half, through the point of impact (tall things break across)
      const vertical = h < w * 1.5;
      const at = vertical ? clamp(hx - c.r.left, w * 0.3, w * 0.7) + rand(-w, w) * 0.06
                          : clamp(hy - c.r.top, h * 0.3, h * 0.7) + rand(-h, h) * 0.06;
      const line = jaggedLine(w, h, at, vertical);
      const poly = (pts) => `polygon(${pts.map((q) => `${q[0].toFixed(1)}px ${q[1].toFixed(1)}px`).join(",")})`;
      const halves = vertical
        ? [[[0, 0], ...line, [0, h]], [[w, 0], ...line, [w, h]]]
        : [[[0, 0], ...line, [w, 0]], [[0, h], ...line, [w, h]]];
      const mean = line.reduce((s, q) => s + (vertical ? q[0] : q[1]), 0) / line.length;
      halves.forEach((pts, i) => {
        const n = i ? dupe(node) : node;
        n.style.clipPath = poly(pts);
        let cx, cy, hw, hh;
        if (vertical) { cx = i ? (mean + w) / 2 : mean / 2; cy = h / 2; hw = i ? (w - mean) / 2 : mean / 2; hh = h / 2; }
        else { cx = w / 2; cy = i ? (mean + h) / 2 : mean / 2; hw = w / 2; hh = i ? (h - mean) / 2 : mean / 2; }
        const v = kick(c.r.left + cx, c.r.top + cy, hw, hh);
        // the crack pushes the halves a little apart
        const side = i ? 1 : -1;
        if (vertical) v.vx += side * 25 * f; else v.vy += side * 25 * f;
        launchPiece(n, c.r, cx, cy, hw, hh, v);
      });
    }
    // hide the original (its place in the layout stays, so nothing else jumps)
    broken.push({
      el, vis: el.style.getPropertyValue("visibility"), visP: el.style.getPropertyPriority("visibility"),
      op: el.style.getPropertyValue("opacity"), opP: el.style.getPropertyPriority("opacity"),
    });
    el.style.setProperty("visibility", "hidden", "important");
    el.style.setProperty("opacity", "0", "important");
    el.setAttribute(BROKEN_ATTR, "");
    try { for (const a of el.getAnimations()) a.cancel(); } catch (_) { /* no Web Animations */ }
    // the ball was resting on it (or on something inside it): it falls
    if (onEl && (onEl === el || el.contains(onEl))) { onEl = null; grounded = false; }
    platforms = platforms.filter((p) => p.el !== el && !el.contains(p.el));
  }

  // try to break el instead of spinning it; true if it broke
  function heavyBreak(el, power, dir, hard = false) {
    if (!S.heavyMetal || !el || !el.isConnected || el === document.body || el === document.documentElement) return false;
    const f = impactForce(power);
    if (f < HM_FORCE || el.closest("[" + BROKEN_ATTR + "]")) return false;
    const rc = el.getBoundingClientRect();
    if (!isImage(el) && rc.width * rc.height > viewW() * viewH() * 0.3) return false;   // not whole layouts
    const hx = clamp(x, rc.left, rc.right), hy = clamp(y, rc.top, rc.bottom);
    shatter(el, hx, hy, f, hard);
    playElementHit(power, "spin");
    playSfx("wall-hit", 0.3 + 0.4 * f, 0, 0.05, rand(0.75, 0.95));   // the crunch
    if (S.effect > 0) spawnBurst(hx, hy, Math.max(power, 1200), x - hx, y - hy, !hard);
    return true;
  }

  // debris physics: each piece is a rigid box (its half sizes hw/hh) with gravity. Only its
  // corners touch the window edges, so it lands on a corner, tips and settles by itself.
  // Pieces never touch each other or the ball.
  const pieceInertia = (hw, hh) => Math.max((hw * hw + hh * hh) / 3, 1);   // per unit mass
  const MU = 0.5;   // friction against the edges
  function stepDebris(dt) {
    if (!debris.length || dt <= 0) return;
    const vw = viewW(), vh = viewH();
    const n = dt > 1 / 70 ? 2 : 1, h = dt / n;   // substeps keep fast pieces stable
    for (const p of debris) {
      if (p.sleep) continue;
      const I = pieceInertia(p.hw, p.hh);
      let floor = false;
      for (let k = 0; k < n; k++) {
        p.vy += GRAVITY * h;
        p.x += p.vx * h; p.y += p.vy * h; p.a += p.w * h;
        const co = Math.cos(p.a), si = Math.sin(p.a);
        // the four corners, relative to the centre
        const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
          const lx = sx * p.hw, ly = sy * p.hh;
          return [lx * co - ly * si, lx * si + ly * co];
        });
        const ex = Math.max(...cs.map((q) => Math.abs(q[0]))), ey = Math.max(...cs.map((q) => Math.abs(q[1])));
        // [normal x, normal y, limit] for each window edge it can hit
        const walls = [[0, -1, vh]];
        if (ey * 2 < vh) walls.push([0, 1, 0]);
        if (ex * 2 < vw) walls.push([1, 0, 0], [-1, 0, vw]);
        else p.x = clamp(p.x, 0, vw);
        for (const [nx, ny, lim] of walls) {
          // how far a corner is through this edge
          const depth = (q) => (nx ? (nx > 0 ? lim - (p.x + q[0]) : p.x + q[0] - lim) : (ny > 0 ? lim - (p.y + q[1]) : p.y + q[1] - lim));
          let pen = 0;
          for (const q of cs) pen = Math.max(pen, depth(q));
          if (pen <= 0) continue;
          p.x += nx * pen; p.y += ny * pen;
          if (ny < 0) floor = true;
          for (const q of cs) {
            if (depth(q) < -pen - 0.5) continue;   // this corner isn't touching
            const [rx, ry] = q;
            const pvx = p.vx - p.w * ry, pvy = p.vy + p.w * rx;   // velocity of the corner
            const vn = pvx * nx + pvy * ny;
            if (vn >= 0) continue;
            const e = vn < -260 ? 0.3 : 0;
            const rn = rx * ny - ry * nx;
            const j = (-(1 + e) * vn) / (1 + (rn * rn) / I);
            p.vx += j * nx; p.vy += j * ny; p.w += (rn * j) / I;
            // friction along the edge
            const tx = -ny, ty = nx;
            const vt = (p.vx - p.w * ry) * tx + (p.vy + p.w * rx) * ty;
            const rt = rx * ty - ry * tx;
            const jt = clamp(-vt / (1 + (rt * rt) / I), -MU * j, MU * j);
            p.vx += jt * tx; p.vy += jt * ty; p.w += (rt * jt) / I;
          }
        }
      }
      // Freeze a piece once it's down: it gets no more physics or collisions and is
      // never moved again (until the window is resized). Two ways in:
      //   - it really is at rest on the floor for a few frames, or
      //   - it touched the floor lately and has stayed within DEBRIS_STILL_PX /
      //     DEBRIS_STILL_ROT of one spot for DEBRIS_STILL_T seconds (corner contacts
      //     can keep a piece jittering in place without ever coming fully to rest).
      p.ground = floor ? 0.3 : Math.max(0, p.ground - dt);
      if (floor && Math.abs(p.vx) < 8 && Math.abs(p.vy) < 25 && Math.abs(p.w) < 0.15) p.rest++;
      else p.rest = 0;
      if (p.ground <= 0 || Math.hypot(p.x - p.ax, p.y - p.ay) > DEBRIS_STILL_PX || Math.abs(p.a - p.aa) > DEBRIS_STILL_ROT) {
        p.ax = p.x; p.ay = p.y; p.aa = p.a; p.still = 0;
      } else p.still += dt;
      if (p.rest > 12 || p.still > DEBRIS_STILL_T) sleepPiece(p);
      renderPiece(p);
    }
  }
  const DEBRIS_STILL_PX = 8, DEBRIS_STILL_ROT = 0.05, DEBRIS_STILL_T = 1;
  function sleepPiece(p) {
    p.vx = p.vy = p.w = 0; p.sleep = true; p.el.style.willChange = "auto";
  }
  function wakeDebris() {
    if (debris.length) wake();
    for (const p of debris) if (p.sleep) {
      p.sleep = false; p.rest = 0; p.still = 0; p.ground = 0; p.ax = p.x; p.ay = p.y; p.aa = p.a;
      p.el.style.willChange = "transform";
    }
  }

  // permanent cracks (in window coordinates, like a cracked screen)
  const scarsEl = root.querySelector(".scars"), scarsCtx = scarsEl.getContext("2d");
  const scars = [];
  function addScar(paths) {
    scars.push(paths);
    if (scars.length > 80) scars.shift();
    drawScars();
  }
  function drawScars() {
    const w = viewW(), h = viewH(), dpr = Math.min(window.devicePixelRatio || 1, 2), g = scarsCtx;
    if (scarsEl.width !== Math.round(w * dpr) || scarsEl.height !== Math.round(h * dpr)) {
      scarsEl.width = Math.round(w * dpr); scarsEl.height = Math.round(h * dpr);
      scarsEl.style.width = w + "px"; scarsEl.style.height = h + "px";
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, scarsEl.width, scarsEl.height);
    if (!scars.length) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = "round"; g.lineJoin = "round";
    for (const paths of scars) {
      for (const pth of paths) {
        g.beginPath();
        pth.pts.forEach((q, j) => (j ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
        g.strokeStyle = "rgba(18,20,28,0.62)"; g.lineWidth = pth.w; g.stroke();
        g.save(); g.translate(0.8, 0.8);
        g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = Math.max(0.6, pth.w * 0.5); g.stroke();
        g.restore();
      }
    }
  }

  // undo all damage: debris gone, originals back, cracks gone
  function resetDamage() {
    for (const f of fx) if (f.scar) f.scar = false;
    if (!debris.length && !broken.length && !scars.length) return;
    debrisEl.replaceChildren();
    debris.length = 0;
    for (const b of broken) {
      const st = b.el.style;
      b.vis ? st.setProperty("visibility", b.vis, b.visP) : st.removeProperty("visibility");
      b.op ? st.setProperty("opacity", b.op, b.opP) : st.removeProperty("opacity");
      b.el.removeAttribute(BROKEN_ATTR);
    }
    broken.length = 0;
    scars.length = 0;
    drawScars();
    pageChanged = true;
    if (scanWanted()) scanPlatforms();
  }

  // the overlay in the bottom-left corner: repair the page / turn Heavy Metal off
  const hmEl = root.querySelector(".hm");
  const hmButton = (sel, fn) => root.querySelector(sel).addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation(); fn();
  });
  hmButton(".hm-reset", resetDamage);
  hmButton(".hm-power", () => {
    S.heavyMetal = false;
    applySettings();
    browser.storage.local.set({ heavyMetal: false }).catch(() => {});
  });
  for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup"]) hmEl.addEventListener(t, (e) => e.stopPropagation());

  // ---------- behaviours ----------
  // Arc for a jump from the ball's spot onto the top of platform p at x = tx: rises
  // a bit above the higher of start/target, then falls onto it. Returns null if the
  // apex wouldn't fit below the top of the window or it would need to be too fast.
  function jumpPlan(p, tx) {
    const bottom = y + R;
    const lift = R * 0.6 + 30 + Math.min(120, Math.abs(tx - x) * 0.12);
    const apex = Math.min(bottom, p.top) - lift;     // ball bottom at the top of the arc
    if (apex - SIZE < 4) return null;                // would poke out of the top of the page
    const v0 = Math.sqrt(2 * GRAVITY * (bottom - apex));
    const T = v0 / GRAVITY + Math.sqrt(2 * (p.top - apex) / GRAVITY);
    const vxj = (tx - x) / T;
    if (Math.abs(vxj) > 1500) return null;
    return { vx: vxj, vy: -v0 };
  }

  // cat-style wiggle offset/squash while crouching (drawn only, physics x stays put)
  function crouchPose() {
    if (behavior.name !== "crouch" || !grounded) return { dx: 0, sq: 0 };
    const p = clamp((now - behavior.start) / behavior.dur, 0, 1);
    const amp = R * 0.09 * Math.sin(Math.PI * Math.min(1, p * 1.25));   // fades out right before take-off
    const t = now - behavior.start;
    const dx = Math.sin(t * (14 + 22 * p)) * amp;                      // butt wiggle, speeding up
    const sq = 0.1 * Math.min(1, p * 1.6);                              // sinks down, ready to pounce
    return { dx, sq };
  }

  function pounce() {
    const b = behavior;
    const rc = b.el && b.el.isConnected ? b.el.getBoundingClientRect() : null;
    const plan = rc && rc.width > 0 && jumpPlan(rc, clamp(rc.left + b.fx * rc.width, R, viewW() - R));
    if (!plan) { behavior = { name: "idle", until: now + rand(0.8, 2) / S.energy, tvx: 0 }; return; }
    vx = plan.vx; vy = plan.vy;
    spinY += rand(-6, 6);
    grounded = false; onEl = null;
    behavior = { name: "jump", target: b.el, until: now + 1e9, tvx: 0 };   // passes through everything but its target
  }
  function jumpTarget() { return behavior.name === "jump" ? behavior.target || null : null; }

  // elements the ball could pounce onto from where it is now
  function findJumpTargets() {
    return S.interact ? platforms.filter((p) =>
      p.land && p.el !== onEl && p.right - p.left >= SIZE &&
      !spinsForever.has(p.el) && (spinningUntil.get(p.el) || 0) <= now &&
      Math.abs(p.top - (y + R)) > 30 && jumpPlan(p, (p.left + p.right) / 2)) : [];
  }

  function pickBehavior() {
    const jumpTargets = findJumpTargets();

    const options = [
      ["idle", behavior.name === "idle" ? 0 : 0.3],
      ["roll", 0.26],
      ["spin", 0.12],
      ["hop", 0.08],
      ["chase", mouseX !== null ? 0.07 : 0],
      ["jump", jumpTargets.length ? 0.3 : 0],
      ["charge", 0.06 * S.shotFreq],
      ["golden", 0.012 * S.goldenFreq],
    ];
    let total = options.reduce((s, o) => s + o[1], 0), r = Math.random() * total, name = "idle";
    for (const [n, w] of options) { if ((r -= w) <= 0) { name = n; break; } }
    startBehavior(name, jumpTargets);
  }

  // starts one of the behaviours pickBehavior chooses from (also used by the playground bridge)
  function startBehavior(name, jumpTargets) {
    const vw = viewW();
    const e = S.energy;
    switch (name) {
      case "idle":
        behavior = { name, until: now + rand(2, 5.5) / e, tvx: 0 };
        break;
      case "roll": {
        const target = rand(R, vw - R);
        // speed skewed toward slow rolls: u^3 makes fast ones ever rarer the faster they are
        const speed = 80 + 520 * Math.random() ** 3;
        behavior = { name, target, until: now + 8, tvx: Math.sign(target - x) * speed * e };
        break;
      }
      case "spin":
        behavior = { name, until: now + rand(1.5, 3), tvx: 0 };
        break;
      case "hop":
        behavior = { name, until: now + 1e9, tvx: 0 };
        // launch speed skewed toward small hops: u^3 makes big ones ever rarer the bigger they are
        vy = -(360 + 540 * Math.random() ** 3); vx += rand(-120, 120);
        grounded = false; onEl = null;
        break;
      case "chase":
        behavior = { name, until: now + rand(3, 6), tvx: 0 };
        break;
      case "jump": {
        // ballistic jump that lands on top of another element
        // pick a spot, then wiggle like a cat before pouncing (see "crouch" in frame)
        const p = jumpTargets[Math.floor(Math.random() * jumpTargets.length)];
        const tx = clamp(rand(p.left + R * 0.8, p.right - R * 0.8), R, vw - R);
        const dur = rand(0.7, 1.1);
        behavior = { name: "crouch", el: p.el, fx: (tx - p.left) / Math.max(1, p.right - p.left), start: now, dur, until: now + dur, tvx: 0 };
        break;
      }
      case "charge": {
        // spin faster and faster while rising, then shoot across the page
        const lift = Math.max(0, Math.min(rand(150, 280), y - R - 10));
        behavior = { name, start: now, dur: rand(2.4, 3.2), y0: y, x0: x, vx0: vx, lift, until: now + 1e9, tvx: 0 };
        grounded = false; onEl = null; vx = 0; vy = 0;
        playSfx("power-shot-start");     // gong; the spin-up sound joins once it spins fast enough
        break;
      }
      case "golden": {
        // rare: float to the centre of the screen, wind up a golden spin, then shoot off
        behavior = { name, start: now, dur: 3.4, y0: y, x0: x, a0: Math.random() * Math.PI * 2, until: now + 1e9, tvx: 0 };
        golden.active = true;
        buildGoldenFigure();
        Object.assign(golden, { alpha: 0, grid: 0, reveal: 0, travel: -1, fadeAt: 0, flung: false });
        grounded = false; onEl = null; vx = 0; vy = 0;
        playSfx("golden-ratio-start");
        break;
      }
    }
  }

  // end of the golden wind-up: fly out from the eye along the drawn golden spiral,
  // then break off along its tangent like a power shot, only harder.
  // golden.active stays on until it lands, so everything it hits spins forever.
  const GOLDEN_SPIRAL_SECS = 7.93;   // length of sounds/golden-ratio-charge-up.mp3
  function startGoldenSpiral() {
    const f = golden.fig;
    x = f.pts[0].x; y = f.pts[0].y;
    vx = vy = 0;
    extraW = [0, 0, 0];
    const dir = Math.random() < 0.5 ? -1 : 1;
    spinY = 85 * dir;
    golden.grid = 1; golden.reveal = 1; golden.travel = 0; golden.alpha = 1;
    insideEls.clear(); ignoreEls.clear();                       // so whatever sits at the eye counts as passed through too
    chroma.t0 = now; chroma.beat = 0;                            // the colour cycle starts with the charge-up sound
    golden.hues = [{ d: 0, hue: chroma.hue }];                   // colour of the burnt-in path, by distance
    spawnBurst(f.cx, f.cy, 2200, 0, 0);                          // launch flash
    spawnLaunch(f.cx, f.cy, null, true);
    behavior = { name: "goldenSpiral", dir, start: now, d: 0, lastSq: -1, until: now + 1e9, tvx: 0 };
    playSfx("golden-ratio-charge-up");   // the ride along the spiral lasts exactly as long as this sound
  }

  // ---------- dragging (holding it spins it up) ----------
  // The ball hangs on the hand by a springy pull instead of sticking to it: it lags
  // behind, overshoots and can be swung round. tx/ty is where the hand wants it,
  // vx/vy its own speed while held; the samples are the hand's path.
  let drag = null; // { id, ox, oy, tx, ty, vx, vy, samples: [{t,x,y}], startX, startY, startT }
  function swingHeld(dt) {
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (let i = 0; i < n; i++) {
      drag.vx += ((drag.tx - x) * HOLD_PULL - 2 * HOLD_DAMP * drag.vx) * HOLD_PULL * h;
      drag.vy += ((drag.ty - y) * HOLD_PULL - 2 * HOLD_DAMP * drag.vy) * HOLD_PULL * h;
      x += drag.vx * h; y += drag.vy * h;
      // swung against the edge of the window: it stops there
      const ux = x, uy = y;
      clampToView(false);
      if (x !== ux) drag.vx = 0;
      if (y !== uy) drag.vy = 0;
    }
  }
  ballEl.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    wake();
    e.preventDefault();
    ballEl.setPointerCapture(e.pointerId);
    ballEl.classList.add("dragging");
    const t = performance.now() / 1000;
    drag = { id: e.pointerId, ox: x - e.clientX, oy: y - e.clientY, tx: x, ty: y, vx: 0, vy: 0, samples: [{ t, x, y }], startX: e.clientX, startY: e.clientY, startT: t, fromPocket: pocketState === "stored" };
    if (pocketState !== "out") { pocketState = "out"; ret = null; setFlap(true, 600); } // pulled out of the pocket
    vx = vy = 0;
    grounded = false; onEl = null;
    if (golden.active) endGolden();       // grabbing it cancels a golden spin
    behavior = { name: "held", until: now + 1e9, tvx: 0 };
  });
  ballEl.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    // every pointer position since the last event (Firefox batches fast moves into
    // one event), each with its own time stamp, so a quick flick is measured properly
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
    const tNow = performance.now(), sh = (e.timeStamp || tNow) - tNow;
    for (const ce of evs) {
      const cx = ce.clientX + drag.ox, cy = ce.clientY + drag.oy;
      drag.samples.push({ t: ((ce.timeStamp || tNow) - sh) / 1000, x: cx, y: cy });
    }
    drag.tx = clamp(e.clientX + drag.ox, R, viewW() - R);
    drag.ty = clamp(e.clientY + drag.oy, R, floorY());
    const t = tNow / 1000;
    while (drag.samples.length > 2 && t - drag.samples[0].t > 0.12) drag.samples.shift();
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const t = performance.now() / 1000;
    const moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    const s = drag.samples, b = s[s.length - 1];
    // the speed at the moment of letting go: only the last ~45 ms of the drag (a longer
    // window averages in the slower start of the flick and makes every throw feel capped)
    let a = s[0];
    for (let i = s.length - 2; i >= 0; i--) { a = s[i]; if (b.t - s[i].t >= 0.045) break; }
    const dt = Math.max(b.t - a.t, 1 / 240);
    const heldFor = t - drag.startT;
    const { fromPocket, tx, ty, vx: swingX, vy: swingY } = drag;
    drag = null;
    ballEl.classList.remove("dragging");
    const sk = socket();
    if (moved < 5 && heldFor < 0.35 && fromPocket) {
      pocketState = "stored";              // clicked the ball in the pocket: release it
      release();
      return;
    }
    if (Math.hypot(x - sk.x, y - sk.y) < R * 1.3 && !(moved < 5 && heldFor < 0.35)) {
      store();                             // dropped onto the pocket: put it away
      return;
    }
    if (Math.hypot(tx - sk.x, ty - sk.y) < R * 1.3 && !(moved < 5 && heldFor < 0.35)) {
      recall();                            // let go over the pocket while the ball still lags behind: it flies in
      return;
    }
    if (moved < 5 && heldFor < 0.35) {
      // a poke: little hop with a burst of spin
      vy = -520; vx = rand(-60, 60);
      spinY = (Math.random() < 0.5 ? -1 : 1) * 30;
    } else {
      // it leaves with the speed of its swing (next to none if it was held still), but a
      // quick flick counts in full even though the ball hasn't caught up with the hand yet
      const still = t - b.t > 0.08;
      const handX = still ? 0 : (b.x - a.x) / dt, handY = still ? 0 : (b.y - a.y) / dt;
      const flick = Math.hypot(handX, handY) > Math.hypot(swingX, swingY);
      vx = flick ? handX : swingX;
      vy = flick ? handY : swingY;
      const raw = Math.hypot(vx, vy), k = raw > MAX_THROW ? MAX_THROW / raw : 1;
      vx *= k; vy *= k;
      const speed = raw * k;
      if (speed > 600) playSfx("throw", 0.4 + 0.6 * clamp(speed / 3200, 0, 1));  // flung
      if (speed > HEAVY_SPEED) spawnLaunch(x, y, Math.atan2(vy, vx), false, 0.6 * heavyForce(speed));   // a real fastball tears off
    }
    behavior = { name: "airborne", until: now + 1e9, tvx: 0 };
  }
  ballEl.addEventListener("pointerup", endDrag);
  ballEl.addEventListener("pointercancel", endDrag);

  document.addEventListener("mousemove", (e) => { mouseX = e.clientX; }, { passive: true });

  function clampToView(bounce) {
    const w = viewW(), fy = floorY();
    if (x < R) {
      x = R;
      if (bounce) {
        if (vx < -150) playWallHit(-vx);
        if (golden.active && vx < -500) spawnBurst(0, y, -vx, 1, 0);
        impactSparks(0, y, vx, 1, 0);
        if (vx < -900) bumpWall();
        if (vx < -150) kickSpin(vx);
        vx = Math.abs(vx) * restitution();
      }
    }
    if (x > w - R) {
      x = w - R;
      if (bounce) {
        if (vx > 150) playWallHit(vx);
        if (golden.active && vx > 500) spawnBurst(w, y, vx, -1, 0);
        impactSparks(w, y, vx, -1, 0);
        if (vx > 900) bumpWall();
        if (vx > 150) kickSpin(vx);
        vx = -Math.abs(vx) * restitution();
      }
    }
    if (y < R) {
      y = R;
      if (bounce) {
        if (vy < -150) {
          playWallHit(-vy);
          impactSparks(x, 0, vy, 0, 1);
          kickSpin(vy);
        }
        vy = Math.abs(vy) * restitution();
      }
    }
    if (y > fy) y = fy;
  }
  // how much speed a bounce keeps: the bounciness setting, except right after the
  // golden spiral, when it ricochets around the page almost without losing speed
  function restitution() {
    return behavior.zigzag && now < behavior.until ? 0.97 : S.bounce;
  }
  // every bounce whips up more spin on the Y axis (same direction it already spins)
  function kickSpin(impact) {
    const s = Math.sign(spinY) || (Math.random() < 0.5 ? -1 : 1);
    spinY = clamp(spinY + s * Math.min(24, Math.abs(impact) / 80), -90, 90);
  }
  function bumpWall() {
    // hitting the window edge hard nudges whatever is next to it
    if (!S.interact) return;
    for (const p of platforms) {
      if (y > p.top - R && y < p.bottom + R && (x < p.left + R * 2 || x > p.right - R * 2) && x > p.left - R * 2 && x < p.right + R * 2) bump(p.el, 900, x < viewW() / 2 ? -1 : 1, 0);
    }
  }

  // A moving ball passes through elements. What happens depends on the edge it
  // came in through (judged once, when it enters):
  //   bottom -> the element spins (see hitFromBelow) and hit-spin plays
  //   side   -> in free flight the ball bounces off it (hit-side plays); otherwise
  //             (rolling, or flying the golden spiral) it passes through silently
  //   top    -> passes through silently (landing/bouncing on platforms, with
  //             hit-top, is handled in step)
  //   ghost  -> right after the golden fling the ball has no collisions at all: it
  //             flies through everything, spinning whatever it passes (from any edge)
  // If the ball finds itself overlapping an element it didn't enter cleanly (wedged
  // in, the page moved under it, ...), it ignores that element until it's out again
  // instead of being snapped to a free spot.
  let insideEls = new Set();
  const ignoreEls = new Set();
  function ghosting() { return !!behavior.ghost && now < behavior.until; }
  function passHits(speed, dvx, dvy, dt, canBounce) {
    if (!S.interact) { insideEls.clear(); ignoreEls.clear(); return; }
    for (const el of ignoreEls) {
      const p = platforms.find((q) => q.el === el);
      if (!p || !(x > p.left - R && x < p.right + R && y > p.top - R && y < p.bottom + R)) ignoreEls.delete(el);
    }
    const ghost = ghosting();
    const jt = jumpTarget();
    const big = viewW() * viewH() * 0.25;
    const px = x - dvx * dt, py = y - dvy * dt;     // where the ball was last frame
    const nowInside = new Set();
    for (const p of platforms) {
      if (!(x > p.left - R && x < p.right + R && y > p.top - R && y < p.bottom + R)) continue;
      nowInside.add(p.el);
      if (jt) {
        // pouncing: no collisions, but what it passes through gets a spin
        // never the target, nor anything inside it or around it (spinning those turns the target too)
        if (!p.el.contains(jt) && !jt.contains(p.el) && !insideEls.has(p.el) && (p.img || p.area <= big)) spinImage(p.el, Math.max(speed, 900), dvx || 1);
        continue;
      }
      if (ignoreEls.has(p.el) || insideEls.has(p.el) || speed <= 300) continue;
      if (behavior.name === "goldenSpiral") {
        spinForever(p.el, dvx || dvy);              // following the golden spiral: everything it passes through spins forever
        continue;
      }
      if (ghost) {
        if (p.img || p.area <= big) hitFromBelow(p.el, speed, dvx || dvy);
        continue;
      }
      const wasOut = px + R <= p.left + 2 || px - R >= p.right - 2;   // came in through a side this frame
      if (py - R >= p.bottom - 2 && dvy < 0) {
        if (p.img || golden.active || p.area <= big) hitFromBelow(p.el, speed, dvx);
      } else if (py + R <= p.top + 2 && dvy > 0) {
        if (speed > 420 && p.area <= big) bump(p.el, speed, 0, 1);
      } else if (canBounce && !grounded && Math.abs(dvx) > 150 && p.area <= big && !wasOut) {
        ignoreEls.add(p.el);                         // already inside it: let it move out on its own
      } else if (canBounce && !grounded && Math.abs(dvx) > 150 && p.area <= big) {
        // bounce off its side
        x = dvx > 0 ? p.left - R : p.right + R;
        vx = -dvx * restitution();
        kickSpin(dvx);
        playElementHit(Math.abs(dvx), "side");
        impactSparks(x + (dvx > 0 ? R : -R), y, dvx, -Math.sign(dvx), 0, true);
        bump(p.el, speed, Math.sign(dvx), 0);
        nowInside.delete(p.el);
      } else if (speed > 900 && p.area <= big) {
        bump(p.el, speed, Math.sign(dvx) || 1, 0);
      }
    }
    insideEls = nowInside;
  }

  function land() {
    grounded = true;
    vy = 0;
    if (golden.active) endGolden();      // golden spin ends when it comes to rest
    if (["airborne", "hop", "jump", "shoot", "crouch"].includes(behavior.name)) {
      behavior = { name: "idle", until: now + rand(0.8, 2) / S.energy, tvx: 0 };
    }
  }

  // ---------- spin rings (white + yellow anime-style swirl lines) ----------
  // Rings are coiled 3D curves around the ball in planes perpendicular to its
  // rotation axis. Parts in front of the ball go on the front canvas, parts
  // behind it on the back canvas, so they wrap around the ball.
  const ringCtx = [ringsBack.getContext("2d"), ringsFront.getContext("2d")];
  let ringDpr = 0;
  let ringIntensity = 0;
  let ringAxis = [0, 1, 0];
  let ringPhase = 0;
  let ringsDirty = false;
  const rings = [];

  function sizeRingCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (dpr === ringDpr) return;
    ringDpr = dpr;
    for (const c of [ringsBack, ringsFront]) { c.width = Math.round(RC * dpr); c.height = Math.round(RC * dpr); }
  }

  function newRing(t) {
    return {
      born: t,
      life: 0.22 + Math.random() * 0.4,
      tiltA: (Math.random() - 0.5) * 1.3,
      tiltB: (Math.random() - 0.5) * 1.3,
      rad: RS * (1.06 + Math.random() * 0.38),
      loopR: RS * (0.07 + Math.random() * 0.17),
      loops: 3 + Math.floor(Math.random() * 7),
      start: Math.random() * Math.PI * 2,
      span: Math.PI * (0.7 + Math.random() * 1.3),
      width: Math.max(1.2, RS * (0.04 + Math.random() * 0.05)),
      twist: Math.random() < 0.5 ? 1 : -1,
      yellow: Math.random() < (golden.active ? 0.8 : 0.35),
      hueOff: rand(-0.25, 0.25),   // its place in the rainbow during the golden colour cycle
    };
  }

  // Crescents: the thick, tapered moon-shaped arcs of the anime spin (see the
  // reference art): bright white cores in a cyan glow, sweeping round the ball on
  // tilted orbits a little outside it.
  const crescents = [];
  function newCrescent(t) {
    return {
      born: t,
      life: 0.35 + Math.random() * 0.45,
      tiltA: (Math.random() - 0.5) * 1.6,
      tiltB: (Math.random() - 0.5) * 1.6,
      rad: RS * (1.04 + Math.random() * 0.3),
      start: Math.random() * Math.PI * 2,
      span: Math.PI * (0.45 + Math.random() * 0.6),
      thick: RS * (0.07 + Math.random() * 0.13),
      speed: 1.1 + Math.random() * 0.8,
      hueOff: rand(-0.3, 0.3),
    };
  }
  // Surface streaks: faint white swirl lines on the ball's front, like motion blur
  // on the spinning chrome.
  const streaks = [];
  function newStreak(t) {
    return {
      born: t,
      life: 0.18 + Math.random() * 0.3,
      lat: rand(-1.1, 1.1),
      start: Math.random() * Math.PI * 2,
      span: 0.7 + Math.random() * 1.2,
      width: Math.max(1, RS * (0.015 + Math.random() * 0.03)),
    };
  }

  function clearRings() {
    for (const g of ringCtx) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, ringsBack.width, ringsBack.height); }
    ringsDirty = false;
  }

  function drawRings(t, dt, wx, wy, wz) {
    const w = Math.hypot(wx, wy, wz);
    const target = clamp((w - 5) / 13, 0, 1) * S.effect;   // starts at ~5 rad/s, full at ~18
    const k = target > ringIntensity ? 10 : 3;            // fast fade-in, slower fade-out
    ringIntensity += (target - ringIntensity) * Math.min(1, dt * k);

    if (w > 0.5) {
      let n = [wx / w, wy / w, wz / w], sign = 1;
      if (n[0] * ringAxis[0] + n[1] * ringAxis[1] + n[2] * ringAxis[2] < 0) { n = [-n[0], -n[1], -n[2]]; sign = -1; }
      const a = Math.min(1, dt * 8);
      ringAxis = norm3([ringAxis[0] + (n[0] - ringAxis[0]) * a, ringAxis[1] + (n[1] - ringAxis[1]) * a, ringAxis[2] + (n[2] - ringAxis[2]) * a]);
      ringPhase += sign * w * dt * 0.9;
    }

    if (ringIntensity < 0.01) {
      if (ringsDirty) clearRings();
      rings.length = 0; crescents.length = 0; streaks.length = 0;
      return;
    }
    sizeRingCanvases();
    ringsDirty = true;
    const I = ringIntensity;

    // keep a flickering population of short-lived rings
    for (let i = rings.length - 1; i >= 0; i--) if (t - rings[i].born > rings[i].life) rings.splice(i, 1);
    const want = Math.round(2 + 6 * Math.min(I, 1.5));
    while (rings.length < want) {
      const r = newRing(t);
      r.born -= Math.random() * r.life * 0.5;
      rings.push(r);
    }

    const cx = RC / 2, cy = RC / 2;
    const ref = Math.abs(ringAxis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u0 = norm3(cross(ringAxis, ref)), v0 = cross(ringAxis, u0);

    for (const g of ringCtx) {
      g.setTransform(ringDpr, 0, 0, ringDpr, 0, 0);
      g.clearRect(0, 0, RC, RC);
      g.lineCap = "round";
      g.lineJoin = "round";
    }

    // during the golden colour cycle everything here takes on the cycling colour
    const cm = chroma.mix, ch = chroma.hue;
    const tintC = (base, off, l) => cm > 0.004 ? mixRgb(base, hsl(ch + off, 1, l), cm) : base;

    // soft white aura behind the ball and a faint veil in front of it
    const ia = Math.min(I, 1);
    const auraC = tintC([240, 250, 235], 0, 0.62);
    const aura = ringCtx[0].createRadialGradient(cx, cy, RS * 0.8, cx, cy, RS * (1.7 + 0.25 * cm));
    aura.addColorStop(0, rgba(auraC, (0.45 + 0.15 * cm) * ia));
    aura.addColorStop(1, rgba(auraC, 0));
    ringCtx[0].fillStyle = aura;
    ringCtx[0].fillRect(0, 0, RC, RC);
    const veil = ringCtx[1].createRadialGradient(cx, cy, RS * 0.2, cx, cy, RS * 1.05);
    veil.addColorStop(0, `rgba(240,252,255,${0.06 * ia})`);
    veil.addColorStop(0.8, `rgba(240,252,255,${0.2 * ia})`);
    veil.addColorStop(1, "rgba(240,252,255,0)");
    ringCtx[1].fillStyle = veil;
    ringCtx[1].fillRect(0, 0, RC, RC);

    const STEPS = 90;
    for (const r of rings) {
      const life = clamp((t - r.born) / r.life, 0, 1);
      const env = Math.sin(Math.PI * life) * I;
      if (env <= 0.01) continue;
      // tilt this ring's plane a little away from the main axis
      const n = norm3([ringAxis[0] + r.tiltA * u0[0] + r.tiltB * v0[0], ringAxis[1] + r.tiltA * u0[1] + r.tiltB * v0[1], ringAxis[2] + r.tiltA * u0[2] + r.tiltB * v0[2]]);
      const rf = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = norm3(cross(n, rf)), v = cross(n, u);

      const pts = [];
      const s0 = r.start + ringPhase;
      for (let i = 0; i <= STEPS; i++) {
        const f = i / STEPS, s = s0 + r.span * f;
        const cs = Math.cos(s), sn = Math.sin(s);
        const radial = [cs * u[0] + sn * v[0], cs * u[1] + sn * v[1], cs * u[2] + sn * v[2]];
        const tang = [-sn * u[0] + cs * v[0], -sn * u[1] + cs * v[1], -sn * u[2] + cs * v[2]];
        const ks = r.loops * s * r.twist;
        const lc = Math.cos(ks) * r.loopR, ls = Math.sin(ks) * r.loopR;
        const p = [0, 1, 2].map((j) => radial[j] * (r.rad + lc) + (n[j] * 0.6 + tang[j] * 0.5) * ls);
        pts.push([cx + p[0], cy - p[1], p[2], Math.sin(Math.PI * f)]);
      }
      const glow = tintC(r.yellow ? [255, 196, 40] : [190, 235, 255], r.hueOff, 0.6).join(",");
      const core = tintC(r.yellow ? [255, 232, 90] : [255, 255, 255], r.hueOff, 0.86).join(",");
      // glow pass, then bright core pass
      for (const pass of [0, 1]) {
        for (let i = 0; i < STEPS; i++) {
          const a = pts[i], b = pts[i + 1];
          const g = ringCtx[(a[2] + b[2]) >= 0 ? 1 : 0];
          const alpha = Math.min(1, env * a[3]);
          if (alpha < 0.02) continue;
          g.beginPath();
          g.moveTo(a[0], a[1]);
          g.lineTo(b[0], b[1]);
          if (pass === 0) {
            g.strokeStyle = `rgba(${glow},${(alpha * (r.yellow ? 0.38 : 0.28)).toFixed(3)})`;
            g.lineWidth = r.width * 3.2;
          } else {
            g.strokeStyle = `rgba(${core},${Math.min(1, alpha * 1.1).toFixed(3)})`;
            g.lineWidth = r.width;
          }
          g.stroke();
        }
      }
    }
    drawCrescents(t, I, u0, v0, cx, cy, tintC);
    drawSurfaceStreaks(t, I, u0, v0, cx, cy);
  }

  function drawCrescents(t, I, u0, v0, cx, cy, tintC) {
    for (let i = crescents.length - 1; i >= 0; i--) if (t - crescents[i].born > crescents[i].life) crescents.splice(i, 1);
    const want = Math.round(1 + 2.5 * Math.min(I, 1.2));
    while (crescents.length < want) {
      const c = newCrescent(t);
      c.born -= Math.random() * c.life * 0.4;
      crescents.push(c);
    }
    const N = 40;
    for (const c of crescents) {
      const life = clamp((t - c.born) / c.life, 0, 1);
      const env = Math.sin(Math.PI * life) * Math.min(I, 1.2);
      if (env <= 0.02) continue;
      const n = norm3([ringAxis[0] + c.tiltA * u0[0] + c.tiltB * v0[0], ringAxis[1] + c.tiltA * u0[1] + c.tiltB * v0[1], ringAxis[2] + c.tiltA * u0[2] + c.tiltB * v0[2]]);
      const rf = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = norm3(cross(n, rf)), v = cross(n, u);
      // centre line in screen space (x, y, z)
      const s0 = c.start + ringPhase * c.speed;
      const P = [];
      for (let i = 0; i <= N; i++) {
        const s = s0 + c.span * (i / N), cs = Math.cos(s), sn = Math.sin(s);
        P.push([cx + (cs * u[0] + sn * v[0]) * c.rad, cy - (cs * u[1] + sn * v[1]) * c.rad, cs * u[2] + sn * v[2]]);
      }
      // the crescent's edges: offset along the curve's screen normal, away from the ball;
      // thick in the middle, sharp at both tips, and swept forward a little (a leading bulge)
      const outer = [], inner = [];
      for (let i = 0; i <= N; i++) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(N, i + 1)];
        let nx = -(b[1] - a[1]), ny = b[0] - a[0];
        const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
        if (nx * (P[i][0] - cx) + ny * (P[i][1] - cy) < 0) { nx = -nx; ny = -ny; }
        const f = i / N, wdt = c.thick * Math.pow(Math.sin(Math.PI * Math.pow(f, 0.8)), 0.9);
        outer.push([P[i][0] + nx * wdt, P[i][1] + ny * wdt]);
        inner.push([P[i][0] - nx * wdt * 0.15, P[i][1] - ny * wdt * 0.15]);
      }
      const glow = tintC([90, 210, 255], c.hueOff, 0.58), core = tintC([250, 254, 255], c.hueOff, 0.9);
      // split into runs in front of / behind the ball
      let i0 = 0;
      while (i0 < N) {
        const front = P[i0][2] + P[i0 + 1][2] >= 0;
        let i1 = i0 + 1;
        while (i1 < N && (P[i1][2] + P[i1 + 1][2] >= 0) === front) i1++;
        const g = ringCtx[front ? 1 : 0];
        g.beginPath();
        for (let i = i0; i <= i1; i++) g.lineTo(outer[i][0], outer[i][1]);
        for (let i = i1; i >= i0; i--) g.lineTo(inner[i][0], inner[i][1]);
        g.closePath();
        g.strokeStyle = rgba(glow, 0.35 * env);
        g.lineWidth = c.thick * 1.1;
        g.stroke();
        g.fillStyle = rgba(glow, 0.5 * env);
        g.fill();
        g.lineWidth = c.thick * 0.25;
        g.strokeStyle = rgba(core, 0.8 * env);
        g.stroke();
        g.fillStyle = rgba(core, 0.85 * env);
        g.fill();
        i0 = i1;
      }
    }
  }

  function drawSurfaceStreaks(t, I, u0, v0, cx, cy) {
    for (let i = streaks.length - 1; i >= 0; i--) if (t - streaks[i].born > streaks[i].life) streaks.splice(i, 1);
    const want = Math.round(3 + 5 * Math.min(I, 1.2));
    while (streaks.length < want) {
      const s = newStreak(t);
      s.born -= Math.random() * s.life * 0.5;
      streaks.push(s);
    }
    const g = ringCtx[1], N = 18, rr = RS * 0.97, ax = ringAxis;
    for (const st of streaks) {
      const life = clamp((t - st.born) / st.life, 0, 1);
      const env = Math.sin(Math.PI * life) * Math.min(I, 1);
      if (env <= 0.02) continue;
      const cl = Math.cos(st.lat), sl = Math.sin(st.lat), s0 = st.start + ringPhase * 1.6;
      let prev = null;
      for (let i = 0; i <= N; i++) {
        const f = i / N, s = s0 + st.span * f, cs = Math.cos(s), sn = Math.sin(s);
        const p = [0, 1, 2].map((j) => ((cs * u0[j] + sn * v0[j]) * cl + ax[j] * sl) * rr);
        const pt = [cx + p[0], cy - p[1], p[2] / rr];
        if (prev && prev[2] > 0 && pt[2] > 0) {
          // fades out toward the rim, where the sphere turns away
          const a = env * Math.sin(Math.PI * f) * Math.min(1, pt[2] * 2.5) * 0.4;
          if (a > 0.02) {
            g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(pt[0], pt[1]);
            g.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`;
            g.lineWidth = st.width;
            g.stroke();
          }
        }
        prev = pt;
      }
    }
  }

  // ---------- main loop ----------
  let last = performance.now();
  let rafId = 0;
  // the playground can slow time down or pause it: `now` then runs behind the real clock
  let clockLag = 0;
  // While the ball rests in the pocket and nothing is left to animate, the loop stops
  // (no frames, no drawing) until something wakes it: a click, a drag, a setting, a resize...
  let sleeping = false, quietFor = 0;
  function wake() {
    if (!attached || !sleeping) return;
    sleeping = false; quietFor = 0;
    last = performance.now();
    rafId = requestAnimationFrame(frame);
  }
  const debrisMoving = () => { for (const p of debris) if (!p.sleep) return true; return false; };
  function quiet() {
    return pocketState === "stored" && !drag && !golden.active && !golden.fig && !goldDirty &&
      !fx.length && !vfxDirty && !trailDirty && ringIntensity < 0.01 && !ringsDirty &&
      chroma.mix <= 0.004 && !tintSet && Math.abs(spinY) < 0.05 && !dbg.steps && !debrisMoving();
  }
  // style writes only when the value changed (each write makes the browser restyle)
  const styleCache = new WeakMap();
  function setStyle(el, prop, v) {
    let c = styleCache.get(el);
    if (!c) styleCache.set(el, c = {});
    if (c[prop] === v) return;
    c[prop] = v;
    el.style[prop] = v;
  }
  function frame(ts) {
    rafId = requestAnimationFrame(frame);
    const realDt = Math.max((ts - last) / 1000, 0);
    last = ts;
    let scale = dbg.paused ? 0 : dbg.timeScale;
    if (dbg.paused && dbg.steps > 0) { dbg.steps--; scale = (1 / 60) / Math.max(realDt, 1e-3); }
    const dt = Math.min(realDt * scale, 1 / 20);
    clockLag += realDt - dt;
    now = ts / 1000 - clockLag;
    if (dbg.on) dbg.tick(realDt);
    if (scale === 0) return;
    if (S.interact && pocketState !== "stored" && now - lastScan > (pageChanged ? 0.8 : 4)) scanPlatforms();

    const px = x, py = y;
    // power shot cancelled (grabbed, put away, ...) before it launched: cut its sound
    if (behavior.name !== "charge") stopChargeSfx();

    if (pocketState === "stored" && !drag) {
      // resting in the pocket
      const s = socket(); x = s.x; y = s.y; vx = vy = 0;
    } else if (pocketState === "returning" && ret) {
      // flying back into the pocket along an arc, spinning hard
      const s = socket();
      const p = clamp((now - ret.t0) / ret.dur, 0, 1);
      const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const dist = Math.hypot(s.x - ret.x0, s.y - ret.y0);
      x = ret.x0 + (s.x - ret.x0) * e;
      y = ret.y0 + (s.y - ret.y0) * e - Math.sin(Math.PI * p) * Math.min(220, dist * 0.35);
      spinY += (40 - spinY) * Math.min(1, dt * 5);
      if (p >= 1) store();
    } else if (drag) {
      // being held: swings after the hand and spins up faster and faster
      swingHeld(dt);
      spinY += (48 - spinY) * Math.min(1, dt * 0.9);
    } else if (behavior.name === "golden") {
      // golden wind-up: float to the centre of the screen, spinning ever faster on its Y axis
      const b = behavior;
      const t = now - b.start;
      const p = clamp(t / b.dur, 0, 1);
      const mag = 4 + 110 * p * p;
      extraW = [0, mag, 0];                             // gyroscope: spins only on its Y axis
      spinY *= Math.exp(-dt * 3);                       // hand over smoothly from any previous spin
      if (!golden.fig) buildGoldenFigure();
      const f = golden.fig;
      // glide from where it started to the eye of the figure, the middle of the
      // screen (arrives at ~45%), circling it on a tightening spiral that closes at the end
      const m = 1 - Math.pow(1 - Math.min(1, p / 0.45), 3);
      const cx = b.x0 + (f.cx - b.x0) * m;
      const cy = b.y0 + (f.cy - b.y0) * m;
      const orbit = R * 0.9 * Math.min(1, p / 0.12) * Math.pow(1 - p, 1.3);
      const ang = b.a0 + t * (5 + 22 * p);
      const shake = p * p * R * 0.04;
      x = cx + orbit * Math.cos(ang) + rand(-shake, shake);
      y = cy + orbit * Math.sin(ang) * 0.6 + rand(-shake, shake) * 0.5;
      clampToView(false);
      // the figure fades in, its squares trace in from the eye outward, then the
      // spiral draws itself out from the eye, ready for the ball to follow
      golden.alpha = clamp(p / 0.12, 0, 1);
      golden.grid = clamp((p - 0.06) / 0.55, 0, 1);
      const rp = clamp((p - 0.25) / 0.65, 0, 1);
      golden.reveal = rp * rp * (3 - 2 * rp);
      if (p >= 1) startGoldenSpiral();
    } else if (behavior.name === "goldenSpiral") {
      // fly along the drawn spiral from the eye out to its outer end
      const b = behavior, f = golden.fig;
      if (!f) {
        behavior = { name: "airborne", until: now + 1e9, tvx: 0 };
      } else {
        // timed to the charge-up sound: reach the outer end just as it finishes.
        // The spiral's length grows exponentially outward, so an exponential ease
        // keeps it circling the tiny loops at the eye for a long time (it looks like
        // it's winding up on the spot) before it whips out along the big arcs.
        const u = clamp((now - b.start) / GOLDEN_SPIRAL_SECS, 0, 1);
        const K = 7;
        b.d = f.total * (Math.exp(K * Math.pow(u, 1.3)) - 1) / (Math.exp(K) - 1);
        // spin on its Y axis faster and faster: a wind-up that ends REALLY fast
        spinY = b.dir * (85 + 315 * u * u * u);
        golden.travel = b.d;
        const pt = figPointAt(b.d);
        const fvx = (pt.x - x) / Math.max(dt, 1e-3), fvy = (pt.y - y) / Math.max(dt, 1e-3);
        x = pt.x; y = pt.y;
        // light up each square as the ball sweeps through it
        const sq = f.pts[pt.i].sq;
        if (sq !== b.lastSq) { b.lastSq = sq; f.squares[sq].flash = now; }
        // remember the colour of each stretch of the path it burns in
        const hs = golden.hues || (golden.hues = []);
        if (!hs.length || b.d - hs[hs.length - 1].d > 2) hs.push({ d: b.d, hue: chroma.hue });
        // shed a few sparks in the cycling colour (more as it speeds up)
        const shed = 0.7 + 1.8 * u * u * Math.min(1, S.effect);
        for (let n = shed; n > 0; n--) {
          if (n < 1 && Math.random() > n) break;
          const hue = chromaHue(), c = hue !== null ? hueCols(hue + rand(-0.08, 0.08)) : SPARK_GOLD;
          pushFx({ type: "spark", x, y, vx: rand(-170, 170) - fvx * 0.06, vy: rand(-170, 170) - fvy * 0.06, t0: now, life: rand(0.25, 0.5), len: rand(0.15, 0.35) * R, w: rand(1, 2), c1: c[0], c2: c[1] });
        }
        clampToView(false);
        passHits(Math.max(1200, Math.hypot(fvx, fvy)), fvx, fvy, dt);
        if (b.d >= f.total) {
          // shoot off in a random diagonal direction, very hard, and zig-zag around
          // the page: walls barely slow it and gravity is weak for a while.
          // (diagonals only: a near-straight shot would just bounce back and forth on one line)
          const a = Math.floor(Math.random() * 4) * (Math.PI / 2) + rand(0.35, 1.22);
          const out = rand(3400, 4200);
          vx = Math.cos(a) * out; vy = Math.sin(a) * out;
          spawnBurst(x, y, 2600, -Math.cos(a), -Math.sin(a));
          spawnLaunch(x, y, a, true);
          playSfx("golden-ratio-fling");
          golden.flung = true;                                // from here on hits spin things, but not forever
          fadeGolden(0.5);                                    // the lit spiral lingers, then fades
          behavior = { name: "shoot", zigzag: true, ghost: true, until: now + 2.5, tvx: 0 };
        }
      }
    } else if (behavior.name === "charge") {
      const b = behavior;
      const p = clamp((now - b.start) / b.dur, 0, 1);
      spinY = 3 + 72 * p * p;
      if (!b.spinSfx && p >= 0.45) {
        // rising spin sound, only once it's really spinning; it ends right at the launch
        b.spinSfx = true;
        playSfx("power-shot-spin", 1, b.dur * (1 - p));
        chargeSfx = true;
      }
      b.x0 = clamp(b.x0 + b.vx0 * dt, R, viewW() - R);   // glide to a stop instead of halting dead
      b.vx0 *= Math.exp(-dt * 4);
      const shake = p * p * R * 0.07;
      x = b.x0 + rand(-shake, shake);
      y = b.y0 - b.lift * Math.pow(p, 1.6) + rand(-shake, shake) * 0.5;
      clampToView(false);
      chargeVfx(p, dt);
      if (p >= 1) {
        // fire off in a completely random direction, very hard
        x = b.x0;
        const a = Math.random() * Math.PI * 2, sp = rand(2800, 3600);
        vx = Math.cos(a) * sp;
        vy = Math.sin(a) * sp;
        behavior = { name: "shoot", until: now + 0.9, tvx: 0 };
        spawnLaunch(x, y, a, false);
        chargeSfx = false;                 // spin-up sound ends here on its own
        playSfx("fling");
      }
    } else if (now < hitStopUntil) {
      // hit stop: hold still for a moment after a very hard hit
    } else {
      // free flight / resting
      // fast throws move in sub-steps (at most ~0.6 R each), so the ball can't skip
      // through an element or past a bounce in one frame; a hard hit (hit stop) ends the frame
      const nSub = grounded ? 1 : clamp(Math.ceil(Math.hypot(vx, vy) * dt / (R * 0.6)), 1, 12);
      const sdt = dt / nSub;
      for (let sub = 0; sub < nSub && now >= hitStopUntil; sub++) {
        const prevBottom = y + R;
        const gScale = behavior.name === "shoot" && now < behavior.until ? 0.12 : 1;
        if (behavior.name === "shoot" && now >= behavior.until) behavior = { name: "airborne", until: now + 1e9, tvx: 0 };
        if (!grounded) vy += GRAVITY * gScale * sdt;
        x += vx * sdt;
        y += vy * sdt;

        if (grounded && onEl) {
          // ride the element (follows it when the page scrolls)
          const rc = onEl.isConnected ? onEl.getBoundingClientRect() : null;
          const off = rc && (x < rc.left - FOOT || x > rc.right + FOOT);
          // rolled past the edge: hop onto a neighbour at about the same height if the gap is narrower than the ball
          const next = off && S.interact ? platforms.find((p) => p.land && p.el !== onEl &&
            Math.abs(p.top - rc.top) <= R * 0.25 && x >= p.left - FOOT && x <= p.right + FOOT) : null;
          if (next) { onEl = next.el; y = next.top - R; }
          else if (!rc || rc.width === 0 || off || rc.top - SIZE < 0) {
            grounded = false; onEl = null;           // rolled off the edge or it went away
          } else if (rc.top - R > floorY()) {
            onEl = null; y = floorY();               // scrolled below the floor
          } else {
            y = rc.top - R;
          }
        }

        // landing on page elements (one-way platforms: only from above)
        const jt = jumpTarget();
        if (jt && !grounded && vy > 0) {
          // pouncing: only its chosen element counts, and it lands softly without bouncing
          const rc = jt.isConnected ? jt.getBoundingClientRect() : null;
          if (rc && rc.width > 0 && x >= rc.left - FOOT && x <= rc.right + FOOT && prevBottom <= rc.top + 2 && y + R >= rc.top) {
            y = rc.top - R; vx *= 0.3; onEl = jt; land();
          }
        } else if (S.interact && !grounded && vy > 0 && !ghosting()) {
          let best = null;
          for (const p of platforms) {
            if (!p.land || ignoreEls.has(p.el) || x < p.left - FOOT || x > p.right + FOOT) continue;   // ball footprint, not just its centre
            if (prevBottom <= p.top + 2 && y + R >= p.top && (!best || p.top < best.top)) best = p;
          }
          if (best) {
            y = best.top - R;
            if (vy > 420) bump(best.el, vy, 0, 1);
            if (vy > 140) { playElementHit(vy, "top"); impactSparks(x, best.top, vy, 0, -1, true); spawnDust(x, best.top, vy); kickSpin(vy); vy = -vy * restitution(); }
            else { onEl = best.el; land(); }
          }
        }

        // window floor
        const fy = floorY();
        if (!onEl) {
          if (y >= fy) {
            y = fy;
            if (golden.active && vy > 400) spawnBurst(x, fy + R, vy, 0, -1);
            impactSparks(x, fy + R, vy, 0, -1);
            spawnDust(x, fy + R, vy);
            if (vy > 140) { playWallHit(vy); kickSpin(vy); vy = -vy * restitution(); grounded = false; }
            else if (!grounded) land();
          } else if (grounded && y < fy - 0.5) {
            grounded = false;
          }
        }
        clampToView(true);

        passHits(Math.hypot(vx, vy), vx, vy, sdt, true);
      }

      // ground behaviour
      if (grounded) {
        if (behavior.name === "crouch" && now >= behavior.until) pounce();
        else if (now > behavior.until) pickBehavior();
        let tvx = behavior.tvx;
        if (behavior.name === "roll") {
          const d = behavior.target - x;
          if (Math.abs(d) < 6 || Math.sign(d) !== Math.sign(behavior.tvx)) {
            behavior = { name: "idle", until: now + rand(1.5, 4) / S.energy, tvx: 0 };
            tvx = 0;
          } else if (Math.abs(d) < 80) {
            tvx = behavior.tvx * Math.max(0.25, Math.abs(d) / 80); // ease in
          }
        } else if (behavior.name === "chase" && mouseX !== null) {
          const d = mouseX - x;
          tvx = Math.abs(d) < R ? 0 : clamp(d * 2.5, -320, 320) * S.energy;
        }
        if (behavior.name === "spin") {
          const left = behavior.until - now;
          const targetSpin = left > 0.6 ? 28 : 28 * (left / 0.6);
          spinY += (targetSpin - spinY) * Math.min(1, dt * 4);
        }
        // rolling friction / acceleration
        const k = tvx === 0 ? 3.5 : 2.5;
        vx += (tvx - vx) * Math.min(1, dt * k);
        if (Math.abs(vx) < 1 && tvx === 0) vx = 0;
      }
    }

    // floor-roll sound, checked every frame whatever branch ran above: the roll ends
    // (target reached, picked up, launched, pocketed...) → rolling-end, which fades
    // out over about the time the ball takes to come to rest
    updateRollSfx(rollState(pocketState === "out" && grounded && !drag && !["crouch", "charge", "shoot"].includes(behavior.name)));

    // spin from movement (rolling), plus any free spin
    const mvx = dt > 0 ? (x - px) / dt : 0;
    const mvy = dt > 0 ? (y - py) / dt : 0;
    const windUp = behavior.name === "charge" || behavior.name === "golden" || behavior.name === "goldenSpiral";
    // Gyroscope rule: the ball only ever spins on its Y axis. The one exception is
    // actually rolling along a surface, which turns it the way it travels. Bouncing,
    // flying, being held and wind-ups never tip it. Only real contact counts: a bounce
    // never sets `grounded`, and rolling fades in over the first moment on the ground
    // so a touch-and-go (landing, then straight off an edge) doesn't tip it either.
    const onGround = grounded && !drag && !windUp && pocketState === "out";
    groundTime = onGround ? groundTime + dt : 0;
    const contact = clamp(groundTime / 0.12, 0, 1);
    const rollX = mvx * contact, rollY = 0;
    const rolling = Math.abs(rollX) > 20;
    if (!drag && behavior.name !== "spin" && !windUp) {
      // rolling on the ground rubs off leftover Y spin quickly, so the roll shows
      // instead of the bounce spin drowning it out
      spinY *= Math.exp(-dt * (rolling ? 4 : behavior.name === "shoot" ? 0.5 : 1.2));
    }
    const wx = rollY / R + extraW[0], wy = spinY + extraW[1], wz = -rollX / R + extraW[2];
    // Cap the *drawn* rotation per frame: past ~0.5 rad/frame the grooves alias
    // (strobe) and a very fast spin looks frozen or backwards. Rings use the real speed.
    const wMag = Math.hypot(wx, wy, wz), maxW = 0.5 / Math.max(dt, 1 / 240);
    const ws = wMag > maxW ? maxW / wMag : 1;
    quat = qIntegrate(quat, wx * ws, wy * ws, wz * ws, dt);
    // Gyroscope: when it isn't travelling, the ball rights itself so its own Y axis
    // points straight up and any spin is purely around that axis. Only real movement
    // (rolling / flying) can tip it over onto other axes.
    // (it only rights itself once it has nearly stopped, so it never fights a slow roll)
    const travel = Math.hypot(rollX, rollY);
    const upRate = 6 * clamp(1 - travel / 20, 0, 1);
    if (upRate > 0) {
      // the ball's local Y axis in world space: q * (0,1,0)
      const [qx, qy, qz, qw] = quat;
      const ay = [2 * (qx * qy - qw * qz), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz + qw * qx)];
      // rotation axis that tilts it back toward world up (yaw is left alone)
      const ax = [-ay[2], 0, ay[0]];           // ay x up, normalised below
      const s = Math.hypot(ax[0], ax[2]);
      if (s > 1e-5) {
        const tilt = Math.atan2(s, ay[1]);
        const step = tilt * (1 - Math.exp(-dt * upRate));
        const h = Math.sin(step / 2) / s;
        quat = qNorm(qMul([ax[0] * h, 0, ax[2] * h, Math.cos(step / 2)], quat));
      }
    }
    fallbackAngle += (rollX / R + spinY * 0.3 + extraW[1] * 0.3) * dt;
    updateChroma(dt);
    drawTrail(mvx, mvy);
    // now and then a glint twinkles on the chrome while it sits still
    if (S.effect > 0 && pocketState === "out" && !drag && grounded && Math.abs(mvx) < 30 && wMag < 3 && now > nextGlint) {
      if (nextGlint > 0) pushFx({ type: "glint", follow: true, t0: now, life: 0.55, ox: rand(-0.5, -0.32), oy: rand(-0.52, -0.36), rot: rand(-0.3, 0.3) });
      nextGlint = now + rand(2.5, 7);
    }
    drawRings(now, dt, wx, wy, wz);
    drawGolden();
    drawVfx(dt);
    stepDebris(dt);

    // draw
    const pose = crouchPose();
    setStyle(ballEl, "transform", `translate(${(x - R + pose.dx).toFixed(2)}px, ${(y - R + R * pose.sq).toFixed(2)}px)` +
      (pose.sq ? ` scale(${(1 + pose.sq * 0.5).toFixed(3)}, ${(1 - pose.sq).toFixed(3)})` : ""));
    // shadow on whatever surface is below the ball
    let surface = viewH();
    if (onEl && grounded) surface = y + R;
    else if (S.interact) for (const p of platforms) if (p.land && x >= p.left - FOOT && x <= p.right + FOOT && p.top >= y + R - 2 && p.top < surface) surface = p.top;
    const h = surface - (y + R);
    const sc = clamp(1 - h / 500, 0.35, 1);
    setStyle(shadowEl, "transform", `translate(${(x - R).toFixed(2)}px, ${(surface - R * 0.3).toFixed(2)}px) scale(${sc.toFixed(3)})`);
    setStyle(shadowEl, "opacity", pocketState === "out" ? sc.toFixed(3) : "0");
    const ringT = `translate(${(x - RC / 2).toFixed(2)}px, ${(y - RC / 2).toFixed(2)}px)`;
    setStyle(ringsBack, "transform", ringT);
    setStyle(ringsFront, "transform", ringT);

    if (renderer) renderer.render(quat);
    else if (useFallback) drawFallback();

    // nothing has moved for a while (and the renderer is ready): stop the loop
    quietFor = quiet() && (renderer || useFallback) ? quietFor + realDt : 0;
    if (quietFor > 1.5) {
      sleeping = true;
      cancelAnimationFrame(rafId);
    }
  }

  // ---------- show / hide ----------
  let attached = false;
  function show() {
    if (attached) return;
    attached = true;
    loadRenderer();
    (document.body || document.documentElement).appendChild(host);
    last = performance.now();
    sleeping = false; quietFor = 0;
    pageChanged = true;
    if (scanWanted()) scanPlatforms();
    rafId = requestAnimationFrame(frame);
  }
  function hide() {
    if (!attached) return;
    attached = false;
    cancelAnimationFrame(rafId);
    sleeping = false;
    pageObserver.disconnect();
    host.remove();
    if (golden.active) endGolden();
    stopChargeSfx();
    stopRollSfx(false);
    if (drag) { drag = null; ballEl.classList.remove("dragging"); }
    golden.fig = null; golden.fadeAt = 0; golden.alpha = 0;
    if (goldDirty) clearGoldenCanvas();
    fx.length = 0;
    clearTrail();
    chroma.mix = 0; chroma.rate = 0; chroma.hue = GOLD_HUE;
    if (tintSet && renderer) { renderer.setTint([0, 0, 0], [0, 0, 0], [0, 0, 0], 0, 0); tintSet = false; }
  }

  window.addEventListener("resize", () => {
    wake();
    layoutPocket(); clampToView(false);
    pageChanged = true;
    if (scanWanted()) scanPlatforms();
    wakeDebris();
    if (scars.length) drawScars();
  });

  // ---------- settings ----------
  const siteDisabled = () => !shownOnHost(S, location.hostname.toLowerCase());
  const fullscreenHidden = () => S.hideFullscreen && !!document.fullscreenElement;
  document.addEventListener("fullscreenchange", () => { if (pocketInit) applySettings(); });
  function applySettings() {
    S.size = clamp(Number(S.size) || DEFAULTS.size, 12, 120);
    S.energy = clamp(Number(S.energy) || 0, 0.25, 3);
    S.effect = clamp(Number(S.effect) || 0, 0, 2);
    S.shotFreq = clamp(Number(S.shotFreq) || 0, 0, 5);
    S.spinLength = clamp(Number(S.spinLength) || DEFAULTS.spinLength, 0.5, 30);
    S.goldenFreq = clamp(Number(S.goldenFreq) || 0, 0, 10);
    S.soundVolume = clamp(Number(S.soundVolume) || 0, 0, 1);
    if (S.soundVolume === 0) { stopChargeSfx(); stopRollSfx(false); }
    S.bounce = clamp(Number.isFinite(Number(S.bounce)) ? Number(S.bounce) : DEFAULTS.bounce, 0, 0.95);
    if (S.size !== R) applySize(S.size);
    S.pocketSide = S.pocketSide === "left" ? "left" : "right";
    layoutPocket();
    if (!pocketInit) {
      // first load: spawn in the pocket (or straight onto the floor if that is turned off)
      pocketInit = true;
      if (S.startInPocket) {
        store();
        if (S.autoLaunch) setTimeout(() => { if (attached && pocketState === "stored") release(); }, 700);
      } else { pocketState = "out"; x = viewW() * rand(0.4, 0.8); y = floorY(); grounded = true; }
    }
    if (!S.interact) { platforms = []; if (onEl) { onEl = null; grounded = false; } }
    if (S.effect === 0 && ringsDirty) clearRings();
    S.goldenForever = !!S.goldenForever;
    S.heavyMetal = !!S.heavyMetal;
    if (!S.heavyMetal || !S.enabled || siteDisabled()) resetDamage();
    hmEl.hidden = !S.heavyMetal;
    (S.enabled && !siteDisabled() && !fullscreenHidden()) ? show() : hide();
    wake();
  }

  // ---------- playground bridge ----------
  // playground/index.html drives the pet through window.postMessage: it can force any
  // behaviour, throw or move the ball, play sounds, change settings for this tab only,
  // and slow time down. Only a page served from this computer (localhost) that opts in with
  // <meta name="steel-ball-playground"> gets it, so ordinary sites can't steer the pet or
  // read anything from it. It never exposes the site lists or other stored settings.
  (() => {
    const local = location.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    if (!local || !document.querySelector('meta[name="steel-ball-playground"]')) return;
    dbg.on = true;
    dbg.ignore = document.querySelector("[data-steelball-ignore]");
    const BEHAVIORS = ["idle", "roll", "spin", "hop", "chase", "jump", "charge", "golden"];
    const SOUNDS = ["power-shot-start", "power-shot-spin", "golden-ratio-start", "golden-ratio-charge-up", "golden-ratio-fling",
      "wall-hit", "element-hit-top", "element-hit-side", "element-hit-spin", "throw", "fling"];
    const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
    const post = (data) => window.postMessage(data, location.origin);
    const reply = (data) => post({ steelball: "reply", ...data });
    // the settings the playground may read and change, with their allowed values
    const TUNABLE = {
      size: [12, 120], energy: [0.25, 3], bounce: [0, 0.95], effect: [0, 2], shotFreq: [0, 5],
      goldenFreq: [0, 10], spinLength: [0.5, 30], soundVolume: [0, 1],
      enabled: "boolean", interact: "boolean", spinImages: "boolean", hideFullscreen: "boolean", heavyMetal: "boolean",
      goldenForever: "boolean",
      pocketSide: ["right", "left"],
    };
    const tunables = () => Object.fromEntries(Object.keys(TUNABLE).map((k) => [k, S[k]]));

    // take the ball out of the pocket (or back from a return flight) and set it on the floor
    function takeOut() {
      if (pocketState === "out") return;
      ret = null; pocketState = "out";
      x = clamp(viewW() * 0.5, R, viewW() - R); y = floorY();
      vx = vy = 0; grounded = true; onEl = null;
      behavior = { name: "idle", until: now + 1e9, tvx: 0 };
      setFlap(true, 500);
    }
    function interrupt() {
      if (drag) { drag = null; ballEl.classList.remove("dragging"); }
      if (golden.active) endGolden();
      hitStopUntil = 0;
    }

    const commands = {
      hello() {},
      release() { if (pocketState === "stored") release(); },
      recall() { recall(); },
      store() { interrupt(); store(); },
      behavior({ name }) {
        if (!BEHAVIORS.includes(name)) return `unknown behaviour "${name}"`;
        interrupt(); takeOut();
        if (name === "jump") {
          if (!grounded) return "jump needs the ball resting on something";
          const t = findJumpTargets();
          if (!t.length) return "nothing in reach to jump onto";
          startBehavior("jump", t);
        } else if (["roll", "spin", "chase", "idle"].includes(name) && !grounded) {
          return `${name} needs the ball resting on something`;
        } else {
          startBehavior(name, []);
        }
      },
      throw({ vx: tx, vy: ty }) {
        interrupt(); takeOut();
        vx = clamp(num(tx), -MAX_THROW, MAX_THROW); vy = clamp(num(ty), -MAX_THROW, MAX_THROW);
        grounded = false; onEl = null;
        const sp = Math.hypot(vx, vy);
        if (sp > 600) playSfx("throw", 0.4 + 0.6 * clamp(sp / 3200, 0, 1));
        if (sp > HEAVY_SPEED) spawnLaunch(x, y, Math.atan2(vy, vx), false, 0.6 * heavyForce(sp));
        behavior = { name: "airborne", until: now + 1e9, tvx: 0 };
      },
      place({ x: px, y: py }) {
        interrupt(); takeOut();
        x = clamp(num(px, x), R, viewW() - R); y = clamp(num(py, y), R, floorY());
        vx = vy = 0; grounded = false; onEl = null;
        behavior = { name: "airborne", until: now + 1e9, tvx: 0 };
      },
      poke() {
        interrupt(); takeOut();
        vy = -520; vx = rand(-60, 60); spinY = (Math.random() < 0.5 ? -1 : 1) * 30;
        grounded = false; onEl = null;
        behavior = { name: "airborne", until: now + 1e9, tvx: 0 };
      },
      spin({ amount }) { spinY += num(amount, 40); },
      stop() {
        interrupt();
        if (pocketState !== "out") return;
        vx = vy = 0; spinY = 0;
        behavior = { name: "idle", until: now + 1e9, tvx: 0 };
      },
      impact({ speed }) { heavyImpact(x, y + R, num(speed, 6000), 0, -1, false); },
      sfx({ name }) {
        if (!SOUNDS.includes(name)) return `unknown sound "${name}"`;
        playSfx(name, 1);
      },
      stopSounds() { stopChargeSfx(); stopRollSfx(false); for (const n of SOUNDS) stopSfx(n); },
      set({ key, value }) {
        const rule = TUNABLE[key];
        if (!Object.hasOwn(TUNABLE, key)) return `unknown setting "${key}"`;
        if (rule === "boolean") S[key] = !!value;
        else if (typeof rule[0] === "number") {
          if (!Number.isFinite(Number(value))) return `${key} needs a number`;
          S[key] = clamp(Number(value), rule[0], rule[1]);
        } else if (rule.includes(value)) S[key] = value;
        else return `${key} must be one of ${rule.join(", ")}`;
        applySettings();
      },
      resetSettings() {
        return browser.storage.local.get(DEFAULTS).then((stored) => { S = { ...DEFAULTS, ...stored }; applySettings(); });
      },
      rescan() { scanPlatforms(); },
      clearFx() { fx.length = 0; clearTrail(); },
      repair() { resetDamage(); },
      time({ scale, paused }) {
        if (scale !== undefined) dbg.timeScale = clamp(num(scale, 1), 0.05, 2);
        if (paused !== undefined) dbg.paused = !!paused;
      },
      step({ frames }) { dbg.steps += clamp(Math.round(num(frames, 1)), 1, 120); },
    };

    window.addEventListener("message", (e) => {
      if (e.source !== window || !e.data || e.data.steelball !== "cmd") return;
      const cmd = String(e.data.cmd), id = e.data.id, run = Object.hasOwn(commands, cmd) ? commands[cmd] : null;
      let args = {};
      try { args = JSON.parse(JSON.stringify(e.data.args || {})); } catch (_) {}
      if (!run) { reply({ id, cmd, error: `unknown command "${cmd}"` }); return; }
      wake();
      Promise.resolve()
        .then(() => run(args))
        .then((err) => reply(err ? { id, cmd, error: String(err) } : { id, cmd, ok: true }),
              (err) => reply({ id, cmd, error: String(err && err.message || err) }));
    });

    // report the pet's state to the page about ten times a second
    let acc = 0, frames = 0, fpsAcc = 0, fps = 0;
    dbg.tick = (realDt) => {
      frames++; fpsAcc += realDt; acc += realDt;
      if (fpsAcc >= 0.5) { fps = frames / fpsAcc; frames = 0; fpsAcc = 0; }
      if (acc < 0.1) return;
      acc = 0;
      const el = onEl && onEl.isConnected ? onEl : null;
      post({
        steelball: "state",
        pocket: pocketState, behavior: behavior.name, grounded, held: !!drag,
        x, y, vx, vy, spinY, size: R,
        onEl: el ? el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") : null,
        golden: golden.active ? (golden.flung ? "flung" : "active") : null,
        renderer: renderer ? "3d" : useFallback ? "2d" : "loading",
        visible: attached, platforms: platforms.length, fx: fx.length,
        fps, timeScale: dbg.timeScale, paused: dbg.paused,
        settings: tunables(),
      });
    };
    // tick only runs inside frame(), so report from here while the pet is hidden or asleep
    setInterval(() => { if (!attached || sleeping) dbg.tick(0.1); }, 250);
    reply({ cmd: "ready", ok: true });
  })();

  applySize(R);
  browser.storage.local.get(DEFAULTS).then((stored) => { S = { ...DEFAULTS, ...stored }; applySettings(); });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const k of Object.keys(changes)) if (k in DEFAULTS) S[k] = changes[k].newValue ?? DEFAULTS[k];
    applySettings();
  });
})();
