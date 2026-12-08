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
  const MAX_THROW = 3200;     // px/s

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
      .vfx {
        position: fixed; left: 0; top: 0;
        pointer-events: none;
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
    </style>
    <div class="wrap">
      <div class="shadow"></div>
      <svg class="pocket back" viewBox="0 0 100 200" aria-hidden="true">
        <defs>
          <linearGradient id="sbp-strap" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#a06c3e"/><stop offset="0.5" stop-color="#c48d5a"/><stop offset="1" stop-color="#b07a48"/>
          </linearGradient>
        </defs>
        <g class="hit">
          <!-- broad strap from the window edge, folding down into the pouch -->
          <path d="M 118 2 C 84 0, 48 10, 28 40 C 14 62, 4 96, 4 140 L 32 132 C 32 100, 40 70, 54 52 C 70 32, 92 26, 118 26 Z"
                fill="url(#sbp-strap)" stroke="#3a2312" stroke-width="2" stroke-linejoin="round"/>
          <!-- inside of the pouch, seen behind the ball -->
          <circle cx="50" cy="140" r="44" fill="#4a2a12"/>
        </g>
      </svg>
      <canvas class="golden"></canvas>
      <canvas class="rings back"></canvas>
      <div class="ball" title="Steel Ball"><canvas></canvas></div>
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
  const pocketEls = [root.querySelector(".pocket.back"), root.querySelector(".pocket.front")];

  // ---------- helpers ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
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

  import(browser.runtime.getURL("src/content/render.js"))
    .then((mod) => mod.createRenderer(canvas, SIZE))
    .then((r) => { renderer = r; renderer.setSize(SIZE); })
    .catch((err) => {
      console.warn("[Steel Ball Pet] 3D renderer unavailable, using 2D fallback:", err);
      renderer = null;
      useFallback = true;
    });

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

    // where the ball has flown burns white-gold, with a comet tail right behind it
    if (golden.travel > 0) {
      const d = golden.travel;
      g.beginPath(); figTrace(g, 0, d);
      g.strokeStyle = `rgba(255,236,170,${(0.5 * A).toFixed(3)})`;
      g.lineWidth = lw * 1.7;
      g.stroke();
      const tail = Math.min(d, f.total * 0.1 + R * 6), SEG = 14;
      g.lineCap = "butt";                          // round caps would bead where segments meet
      for (let s = 0; s < SEG; s++) {
        const k = (s + 1) / SEG;
        g.beginPath(); figTrace(g, d - tail * (1 - s / SEG), d - tail * (1 - k));
        g.strokeStyle = `rgba(255,200,60,${(0.22 * k * A).toFixed(3)})`;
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

  // ---------- impact force ----------
  // One 0..1 value per hit, from the ball's speed (px/s). Every hit effect
  // (sound volume + pitch, element wobble, image spin, sparks, hit stop) reads it,
  // so tuning happens here.
  const FORCE_SPEED = 2000;   // speed that counts as a full-force hit
  const FORCE_MIN = 0.04;     // below this a hit is silent and moves nothing
  function impactForce(speed) { return clamp(Math.abs(speed) / FORCE_SPEED, 0, 1); }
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
      if (Math.abs(rate - rollSentRate) > 0.01) {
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

  // ---------- yellow impact VFX (golden spin collisions) ----------
  // One full-window canvas, only drawn while bursts are alive.
  const fx = [];
  let vfxDirty = false, vfxW = 0, vfxH = 0, vfxDpr = 0, lastBurst = 0;
  const vfxCtx = vfxEl.getContext("2d");

  // small: a smaller, silver version for hard hits outside the golden spin
  function spawnBurst(px, py, power, nx, ny, small = false) {
    if (now - lastBurst < 0.06) return;
    lastBurst = now;
    const k = small ? clamp(power / 1800, 0.2, 0.6) : clamp(power / 1800, 0.5, 1.6);
    if (!small) {
      fx.push({ type: "flash", x: px, y: py, t0: now, life: 0.2, r: R * 1.8 * k });
      fx.push({ type: "ring", x: px, y: py, t0: now + 0.07, life: 0.65, r0: R * 0.2, r1: R * 3.8 * k, w: R * 0.08 });
    }
    fx.push({ type: "ring", x: px, y: py, t0: now, life: small ? 0.3 : 0.5, r0: R * 0.3, r1: R * 2.6 * k, w: R * (small ? 0.1 : 0.22), silver: small });
    const n = small ? Math.round(4 + 8 * k) : Math.round(12 + 8 * k);
    const base = Math.hypot(nx || 0, ny || 0) > 0 ? Math.atan2(ny, nx) : null;
    for (let i = 0; i < n; i++) {
      // sparks fly away from the surface that was hit (or all around)
      const a = base === null ? Math.random() * Math.PI * 2 : base + rand(-1.3, 1.3);
      const sp = rand(260, 820) * k;
      fx.push({ type: "spark", x: px, y: py, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t0: now, life: rand(0.3, 0.65) * (small ? 0.6 : 1), len: rand(0.25, 0.6) * R, w: rand(1.2, 2.6) * (small ? 0.7 : 1), silver: small });
    }
  }
  // sparks for a hard hit; the golden spin has its own bigger bursts
  function impactSparks(px, py, speed, nx, ny) {
    if (golden.active || impactForce(speed) < 0.7) return;
    spawnBurst(px, py, speed, nx, ny, true);
  }

  function drawVfx(dt) {
    if (!fx.length) {
      if (vfxDirty) { vfxCtx.setTransform(1, 0, 0, 1, 0, 0); vfxCtx.clearRect(0, 0, vfxEl.width, vfxEl.height); vfxDirty = false; }
      return;
    }
    const w = viewW(), h = viewH(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w !== vfxW || h !== vfxH || dpr !== vfxDpr) {
      vfxW = w; vfxH = h; vfxDpr = dpr;
      vfxEl.width = Math.round(w * dpr); vfxEl.height = Math.round(h * dpr);
      vfxEl.style.width = w + "px"; vfxEl.style.height = h + "px";
    }
    const g = vfxCtx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round";
    vfxDirty = true;
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      const age = now - f.t0;
      if (age > f.life) { fx.splice(i, 1); continue; }
      if (age < 0) continue;
      const q = age / f.life, a = 1 - q;
      if (f.type === "flash") {
        const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
        gr.addColorStop(0, `rgba(255,255,235,${(0.95 * a).toFixed(3)})`);
        gr.addColorStop(0.35, `rgba(255,220,70,${(0.7 * a).toFixed(3)})`);
        gr.addColorStop(1, "rgba(255,190,30,0)");
        g.fillStyle = gr;
        g.fillRect(f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      } else if (f.type === "ring") {
        const e = 1 - Math.pow(1 - q, 3);
        const r = f.r0 + (f.r1 - f.r0) * e;
        g.beginPath(); g.arc(f.x, f.y, r, 0, Math.PI * 2);
        g.strokeStyle = f.silver ? `rgba(170,190,215,${(0.25 * a).toFixed(3)})` : `rgba(255,190,40,${(0.25 * a).toFixed(3)})`;
        g.lineWidth = f.w * 3 * a + 1;
        g.stroke();
        g.strokeStyle = f.silver ? `rgba(240,246,255,${(0.9 * a).toFixed(3)})` : `rgba(255,236,120,${(0.9 * a).toFixed(3)})`;
        g.lineWidth = f.w * a + 0.8;
        g.stroke();
      } else {
        f.vx *= Math.exp(-dt * 3); f.vy *= Math.exp(-dt * 3);
        f.vy += 900 * dt;
        f.x += f.vx * dt; f.y += f.vy * dt;
        const sp = Math.hypot(f.vx, f.vy) || 1;
        const tx = f.x - (f.vx / sp) * f.len * a, ty = f.y - (f.vy / sp) * f.len * a;
        g.beginPath(); g.moveTo(tx, ty); g.lineTo(f.x, f.y);
        g.strokeStyle = f.silver ? `rgba(170,190,215,${(0.35 * a).toFixed(3)})` : `rgba(255,200,50,${(0.35 * a).toFixed(3)})`;
        g.lineWidth = f.w * 3;
        g.stroke();
        g.strokeStyle = f.silver ? `rgba(245,250,255,${a.toFixed(3)})` : `rgba(255,248,190,${a.toFixed(3)})`;
        g.lineWidth = f.w;
        g.stroke();
      }
    }
    g.globalCompositeOperation = "source-over";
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
    setFlap(true);
    const s = socket();
    ret = { x0: x, y0: y, t0: now, dur: clamp(0.45 + Math.hypot(s.x - x, s.y - y) / 2200, 0.45, 1.1) };
    pocketState = "returning";
    grounded = false; onEl = null; vx = vy = 0;
  }
  function store() {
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

  function scanPlatforms() {
    lastScan = now;
    backdropCache = new Map();
    if (!S.interact) { platforms = []; return; }
    const vw = viewW(), vh = viewH();
    const list = [];
    const els = document.querySelectorAll(PLATFORM_SEL);
    const max = Math.min(els.length, 15000);
    for (let i = 0; i < max; i++) {
      const el = els[i];
      if (el === host) continue;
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

  // golden spin: whatever it hits keeps spinning until the page is reloaded
  function spinForever(el, dir) {
    if (!el || !el.animate || spinsForever.has(el)) return;
    const rc = el.getBoundingClientRect();
    // yellow impact burst where the ball touches it, sparks flying back toward the ball
    const hx = clamp(x, rc.left, rc.right), hy = clamp(y, rc.top, rc.bottom);
    spawnBurst(hx, hy, Math.max(1200, Math.hypot(vx, vy)), x - hx, y - hy);
    if (!isImage(el) && rc.width * rc.height > viewW() * viewH() * 0.3) { bump(el, 1500, 0, -1, "side"); return; } // not whole layouts
    spinsForever.add(el);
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
    if (ghosting() || (golden.active && golden.flung)) spinImage(el, Math.max(power, 2600), dir);   // after the golden fling: a big spin, but it stops
    else if (golden.active) spinForever(el, dir);
    else if (S.spinImages) spinImage(el, power, dir);
    else bump(el, power, 0, -1, "side");
  }
  let scrollTimer = 0;
  window.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(scanPlatforms, 120);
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
    const push = 6 + 16 * f;                                                 // knockback distance (px)
    const mx = dx * push * a * scale, my = dy * push * a * scale, rot = (Math.random() - 0.5) * 8 * a * scale;
    const dur = 300 + 320 * f;
    try {
      el.animate([
        { transform: "translate(0px, 0px) rotate(0deg)" },
        { transform: `translate(${mx}px, ${my}px) rotate(${rot}deg)`, offset: 0.25 },
        { transform: `translate(${-mx * 0.45}px, ${-my * 0.45}px) rotate(${-rot * 0.5}deg)`, offset: 0.6 },
        { transform: "translate(0px, 0px) rotate(0deg)" },
      ], { duration: dur, easing: "ease-out", composite: "add" });
    } catch (_) { /* element can't be animated */ }
  }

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

  function pickBehavior() {
    const vw = viewW();
    const e = S.energy;
    const jumpTargets = S.interact ? platforms.filter((p) =>
      p.land && p.el !== onEl && p.right - p.left >= SIZE &&
      !spinsForever.has(p.el) && (spinningUntil.get(p.el) || 0) <= now &&
      Math.abs(p.top - (y + R)) > 30 && jumpPlan(p, (p.left + p.right) / 2)) : [];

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
    spawnBurst(f.cx, f.cy, 2200, 0, 0);                          // launch flash
    behavior = { name: "goldenSpiral", dir, start: now, d: 0, lastSq: -1, until: now + 1e9, tvx: 0 };
    playSfx("golden-ratio-charge-up");   // the ride along the spiral lasts exactly as long as this sound
  }

  // ---------- dragging (holding it spins it up) ----------
  let drag = null; // { id, ox, oy, samples: [{t,x,y}], startX, startY, startT }
  ballEl.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    ballEl.setPointerCapture(e.pointerId);
    ballEl.classList.add("dragging");
    const t = performance.now() / 1000;
    drag = { id: e.pointerId, ox: x - e.clientX, oy: y - e.clientY, samples: [{ t, x, y }], startX: e.clientX, startY: e.clientY, startT: t, fromPocket: pocketState === "stored" };
    if (pocketState !== "out") { pocketState = "out"; ret = null; setFlap(true, 600); } // pulled out of the pocket
    vx = vy = 0;
    grounded = false; onEl = null;
    if (golden.active) endGolden();       // grabbing it cancels a golden spin
    behavior = { name: "held", until: now + 1e9, tvx: 0 };
  });
  ballEl.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    x = e.clientX + drag.ox;
    y = e.clientY + drag.oy;
    clampToView(false);
    const t = performance.now() / 1000;
    drag.samples.push({ t, x, y });
    while (drag.samples.length > 2 && t - drag.samples[0].t > 0.1) drag.samples.shift();
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const t = performance.now() / 1000;
    const moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
    const s = drag.samples, a = s[0], b = s[s.length - 1];
    const dt = Math.max(b.t - a.t, 1 / 120);
    const heldFor = t - drag.startT;
    const fromPocket = drag.fromPocket;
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
    if (moved < 5 && heldFor < 0.35) {
      // a poke: little hop with a burst of spin
      vy = -520; vx = rand(-60, 60);
      spinY = (Math.random() < 0.5 ? -1 : 1) * 30;
    } else if (t - b.t > 0.08) {
      vx = 0; vy = 0;                      // held still, then let go: just drop
    } else {
      vx = clamp((b.x - a.x) / dt, -MAX_THROW, MAX_THROW);
      vy = clamp((b.y - a.y) / dt, -MAX_THROW, MAX_THROW);
      const speed = Math.hypot(vx, vy);
      if (speed > 600) playSfx("throw", 0.4 + 0.6 * clamp(speed / MAX_THROW, 0, 1));  // flung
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
        impactSparks(x + (dvx > 0 ? R : -R), y, dvx, -Math.sign(dvx), 0);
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
      rings.length = 0;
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

    // soft white aura behind the ball and a faint veil in front of it
    const ia = Math.min(I, 1);
    const aura = ringCtx[0].createRadialGradient(cx, cy, RS * 0.8, cx, cy, RS * 1.7);
    aura.addColorStop(0, `rgba(240,250,235,${0.45 * ia})`);
    aura.addColorStop(1, "rgba(240,250,235,0)");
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
      const glow = r.yellow ? "255,196,40" : "190,235,255";
      const core = r.yellow ? "255,232,90" : "255,255,255";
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
  }

  // ---------- main loop ----------
  let last = performance.now();
  let rafId = 0;
  function frame(ts) {
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(Math.max((ts - last) / 1000, 0), 1 / 20);
    last = ts;
    now = ts / 1000;
    if (S.interact && now - lastScan > 0.8) scanPlatforms();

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
      // being held: spins up faster and faster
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
        // shed a few golden sparks
        if (Math.random() < 0.7) {
          fx.push({ type: "spark", x, y, vx: rand(-170, 170) - fvx * 0.06, vy: rand(-170, 170) - fvy * 0.06, t0: now, life: rand(0.25, 0.5), len: rand(0.15, 0.35) * R, w: rand(1, 2) });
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
      if (p >= 1) {
        // fire off in a completely random direction, very hard
        x = b.x0;
        const a = Math.random() * Math.PI * 2, sp = rand(2800, 3600);
        vx = Math.cos(a) * sp;
        vy = Math.sin(a) * sp;
        behavior = { name: "shoot", until: now + 0.9, tvx: 0 };
        chargeSfx = false;                 // spin-up sound ends here on its own
        playSfx("fling");
      }
    } else if (now < hitStopUntil) {
      // hit stop: hold still for a moment after a very hard hit
    } else {
      // free flight / resting
      const prevBottom = y + R;
      const gScale = behavior.name === "shoot" && now < behavior.until ? 0.12 : 1;
      if (behavior.name === "shoot" && now >= behavior.until) behavior = { name: "airborne", until: now + 1e9, tvx: 0 };
      if (!grounded) vy += GRAVITY * gScale * dt;
      x += vx * dt;
      y += vy * dt;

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
          if (vy > 140) { playElementHit(vy, "top"); impactSparks(x, best.top, vy, 0, -1); kickSpin(vy); vy = -vy * restitution(); }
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
          if (vy > 140) { playWallHit(vy); kickSpin(vy); vy = -vy * restitution(); grounded = false; }
          else if (!grounded) land();
        } else if (grounded && y < fy - 0.5) {
          grounded = false;
        }
      }
      clampToView(true);

      passHits(Math.hypot(vx, vy), vx, vy, dt, true);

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
    drawRings(now, dt, wx, wy, wz);
    drawGolden();
    drawVfx(dt);

    // draw
    const pose = crouchPose();
    ballEl.style.transform = `translate(${(x - R + pose.dx).toFixed(2)}px, ${(y - R + R * pose.sq).toFixed(2)}px)` +
      (pose.sq ? ` scale(${(1 + pose.sq * 0.5).toFixed(3)}, ${(1 - pose.sq).toFixed(3)})` : "");
    // shadow on whatever surface is below the ball
    let surface = viewH();
    if (onEl && grounded) surface = y + R;
    else if (S.interact) for (const p of platforms) if (p.land && x >= p.left - FOOT && x <= p.right + FOOT && p.top >= y + R - 2 && p.top < surface) surface = p.top;
    const h = surface - (y + R);
    const sc = clamp(1 - h / 500, 0.35, 1);
    shadowEl.style.transform = `translate(${(x - R).toFixed(2)}px, ${(surface - R * 0.3).toFixed(2)}px) scale(${sc.toFixed(3)})`;
    shadowEl.style.opacity = pocketState === "out" ? sc.toFixed(3) : "0";
    const ringT = `translate(${(x - RC / 2).toFixed(2)}px, ${(y - RC / 2).toFixed(2)}px)`;
    ringsBack.style.transform = ringT;
    ringsFront.style.transform = ringT;

    if (renderer) renderer.render(quat);
    else if (useFallback) drawFallback();
  }

  // ---------- show / hide ----------
  let attached = false;
  function show() {
    if (attached) return;
    attached = true;
    (document.body || document.documentElement).appendChild(host);
    last = performance.now();
    scanPlatforms();
    rafId = requestAnimationFrame(frame);
  }
  function hide() {
    if (!attached) return;
    attached = false;
    cancelAnimationFrame(rafId);
    host.remove();
    if (golden.active) endGolden();
    stopChargeSfx();
    stopRollSfx(false);
    if (drag) { drag = null; ballEl.classList.remove("dragging"); }
    golden.fig = null; golden.fadeAt = 0; golden.alpha = 0;
    if (goldDirty) clearGoldenCanvas();
    fx.length = 0;
  }

  window.addEventListener("resize", () => { layoutPocket(); clampToView(false); scanPlatforms(); });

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
    (S.enabled && !siteDisabled() && !fullscreenHidden()) ? show() : hide();
  }

  applySize(R);
  browser.storage.local.get(DEFAULTS).then((stored) => { S = { ...DEFAULTS, ...stored }; applySettings(); });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const k of Object.keys(changes)) if (k in DEFAULTS) S[k] = changes[k].newValue ?? DEFAULTS[k];
    applySettings();
  });
})();
