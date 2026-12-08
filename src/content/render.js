// Three.js renderer for the steel ball. Loaded with dynamic import() from pet.js.
import * as THREE from "../../vendor/three.module.js";

// A procedural equirectangular landscape (sky, sun, rocky hills, ground) used as
// the reflection map. High contrast so the green chrome has dark/bright detail
// like the reference (the .blend's own sky texture was not packed in the file).
function makeEnvTexture() {
  const w = 1024, h = 512;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // sky
  const sky = g.createLinearGradient(0, 0, 0, h * 0.5);
  sky.addColorStop(0, "#9fc4e8");
  sky.addColorStop(0.7, "#eef6ff");
  sky.addColorStop(1, "#ffffff");
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h * 0.5);
  // ground
  const gr = g.createLinearGradient(0, h * 0.5, 0, h);
  gr.addColorStop(0, "#9a947e");
  gr.addColorStop(0.4, "#5f594b");
  gr.addColorStop(1, "#2c2822");
  g.fillStyle = gr;
  g.fillRect(0, h * 0.5, w, h * 0.5);

  // rocky hills / cliffs on the horizon (wrap-around)
  for (let layer = 0; layer < 3; layer++) {
    const base = h * (0.5 - 0.02 * layer);
    const amp = h * (0.06 + 0.07 * layer);
    const shade = [86, 58, 34][layer];
    g.fillStyle = `rgb(${shade},${shade - 4},${shade - 12})`;
    g.beginPath();
    g.moveTo(0, h * 0.62);
    const ph = rnd() * 10;
    for (let x = 0; x <= w; x += 4) {
      const t = (x / w) * Math.PI * 2;
      const y = base - amp * (0.5 + 0.3 * Math.sin(t * 2 + ph) + 0.15 * Math.sin(t * 7 + ph * 2) + 0.08 * Math.sin(t * 19 + ph));
      g.lineTo(x, y);
    }
    g.lineTo(w, h * 0.62);
    g.closePath();
    g.fill();
  }
  // rock texture: lots of light/dark blotches below the horizon
  for (let i = 0; i < 3500; i++) {
    const x = rnd() * w, y = h * 0.36 + rnd() * h * 0.64, r = 1 + rnd() * 4;
    const l = rnd() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${l},${l},${l},${0.05 + rnd() * 0.12})`;
    g.beginPath(); g.ellipse(x, y, r * 3, r, (rnd() - 0.5) * 0.6, 0, Math.PI * 2); g.fill();
  }
  // clouds
  for (let i = 0; i < 40; i++) {
    const x = rnd() * w, y = 20 + rnd() * h * 0.28, r = 12 + rnd() * 40;
    const cg = g.createRadialGradient(x, y, 0, x, y, r);
    cg.addColorStop(0, "rgba(255,255,255,0.7)");
    cg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = cg;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // sun
  const sx = w * 0.3, sy = h * 0.18;
  const sg = g.createRadialGradient(sx, sy, 0, sx, sy, 70);
  sg.addColorStop(0, "rgba(255,255,255,1)");
  sg.addColorStop(0.25, "rgba(255,252,235,1)");
  sg.addColorStop(1, "rgba(255,250,230,0)");
  g.fillStyle = sg;
  g.fillRect(sx - 70, sy - 70, 140, 140);

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---- Blender modifier stack, re-done in JS: Mirror (X/Y/Z, merge) -> Subsurf ----

// Mirror the octant across the given axes and weld coincident vertices.
function mirrorAndWeld(positions, faces, axes, tol) {
  const verts = [];
  for (let i = 0; i < positions.length; i += 3) verts.push([positions[i], positions[i + 1], positions[i + 2]]);
  let V = verts, F = faces.map((f) => f.slice());
  for (const axis of axes) {
    const a = { x: 0, y: 1, z: 2 }[axis];
    const n = V.length;
    const mV = V.map((p) => { const q = p.slice(); q[a] = -q[a]; return q; });
    const mF = F.map((f) => f.map((i) => i + n).reverse()); // mirroring flips winding
    V = V.concat(mV);
    F = F.concat(mF);
  }
  // weld
  const q = 1 / tol, map = new Map(), out = [], remap = new Array(V.length);
  V.forEach((p, i) => {
    const key = Math.round(p[0] * q) + "," + Math.round(p[1] * q) + "," + Math.round(p[2] * q);
    let j = map.get(key);
    if (j === undefined) { j = out.length; out.push(p); map.set(key, j); }
    remap[i] = j;
  });
  const outF = [];
  for (const f of F) {
    const g = [];
    for (const i of f) { const j = remap[i]; if (g[g.length - 1] !== j) g.push(j); }
    if (g.length > 1 && g[0] === g[g.length - 1]) g.pop();
    if (g.length >= 3) outF.push(g);
  }
  return { V: out, F: outF };
}

// One level of Catmull-Clark subdivision on a polygon mesh.
function catmullClark(V, F) {
  const ek = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  const edges = new Map();
  const facePts = F.map((f) => {
    const c = [0, 0, 0];
    for (const i of f) { c[0] += V[i][0]; c[1] += V[i][1]; c[2] += V[i][2]; }
    return [c[0] / f.length, c[1] / f.length, c[2] / f.length];
  });
  F.forEach((f, fi) => {
    for (let k = 0; k < f.length; k++) {
      const a = f[k], b = f[(k + 1) % f.length], key = ek(a, b);
      let e = edges.get(key);
      if (!e) { e = { a, b, faces: [] }; edges.set(key, e); }
      e.faces.push(fi);
    }
  });

  const nV = V.length;
  const newV = new Array(nV);
  const edgeIdx = new Map();
  const vFaces = Array.from({ length: nV }, () => []);
  const vEdges = Array.from({ length: nV }, () => []);
  F.forEach((f, fi) => f.forEach((i) => vFaces[i].push(fi)));

  // edge points
  const edgePts = [];
  for (const [key, e] of edges) {
    const A = V[e.a], B = V[e.b];
    let p;
    if (e.faces.length === 2) {
      const f0 = facePts[e.faces[0]], f1 = facePts[e.faces[1]];
      p = [(A[0] + B[0] + f0[0] + f1[0]) / 4, (A[1] + B[1] + f0[1] + f1[1]) / 4, (A[2] + B[2] + f0[2] + f1[2]) / 4];
    } else {
      p = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
    }
    edgeIdx.set(key, nV + edgePts.length);
    edgePts.push(p);
    vEdges[e.a].push(e); vEdges[e.b].push(e);
  }

  // vertex points
  for (let i = 0; i < nV; i++) {
    const P = V[i], es = vEdges[i];
    const boundary = es.filter((e) => e.faces.length !== 2);
    if (boundary.length) {
      const s = [P[0] * 6, P[1] * 6, P[2] * 6];
      let cnt = 0;
      for (const e of boundary.slice(0, 2)) {
        const o = V[e.a === i ? e.b : e.a];
        s[0] += o[0]; s[1] += o[1]; s[2] += o[2]; cnt++;
      }
      const d = 6 + cnt;
      newV[i] = [s[0] / d, s[1] / d, s[2] / d];
      continue;
    }
    const n = es.length;
    const Fa = [0, 0, 0], Ra = [0, 0, 0];
    for (const fi of vFaces[i]) { const f = facePts[fi]; Fa[0] += f[0]; Fa[1] += f[1]; Fa[2] += f[2]; }
    const nf = vFaces[i].length;
    for (const e of es) {
      const A = V[e.a], B = V[e.b];
      Ra[0] += (A[0] + B[0]) / 2; Ra[1] += (A[1] + B[1]) / 2; Ra[2] += (A[2] + B[2]) / 2;
    }
    newV[i] = [0, 1, 2].map((c) => (Fa[c] / nf + 2 * (Ra[c] / n) + (n - 3) * P[c]) / n);
  }

  const outV = newV.concat(edgePts);
  const fBase = outV.length;
  for (const p of facePts) outV.push(p);
  const outF = [];
  F.forEach((f, fi) => {
    const fc = fBase + fi, m = f.length;
    for (let k = 0; k < m; k++) {
      const prev = f[(k + m - 1) % m], cur = f[k], next = f[(k + 1) % m];
      outF.push([cur, edgeIdx.get(ek(cur, next)), fc, edgeIdx.get(ek(prev, cur))]);
    }
  });
  return { V: outV, F: outF };
}

async function loadGeometry() {
  const res = await fetch(new URL("../../assets/models/model.json", import.meta.url));
  const data = await res.json();
  const mods = data.modifiers || {};
  let mesh = { V: [], F: data.faces };
  if (mods.mirror) {
    mesh = mirrorAndWeld(data.positions, data.faces, mods.mirror.axes, mods.mirror.mergeTolerance || 0.001);
  } else {
    for (let i = 0; i < data.positions.length; i += 3) mesh.V.push(data.positions.slice(i, i + 3));
  }
  const levels = mods.subsurf ? mods.subsurf.levels : 0;
  for (let l = 0; l < levels; l++) mesh = catmullClark(mesh.V, mesh.F);

  const pos = new Float32Array(mesh.V.length * 3);
  mesh.V.forEach((p, i) => pos.set(p, i * 3));
  const idx = [];
  for (const f of mesh.F) for (let k = 1; k < f.length - 1; k++) idx.push(f[0], f[k], f[k + 1]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  // Make sure normals point outward (Blender winding can be either way).
  const p = geo.attributes.position, n = geo.attributes.normal;
  let dot = 0;
  for (let i = 0; i < p.count; i++) dot += p.getX(i) * n.getX(i) + p.getY(i) * n.getY(i) + p.getZ(i) * n.getZ(i);
  if (dot < 0) {
    const idx = geo.index.array;
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    geo.index.needsUpdate = true;
    geo.computeVertexNormals();
  }

  // Center + normalise to radius 1.
  geo.computeBoundingSphere();
  const bs = geo.boundingSphere;
  geo.translate(-bs.center.x, -bs.center.y, -bs.center.z);
  geo.scale(1 / bs.radius, 1 / bs.radius, 1 / bs.radius);
  return geo;
}

export async function createRenderer(canvas, sizePx) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
  renderer.setSize(sizePx, sizePx, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  scene.environment = makeEnvTexture();

  const m = 1.04; // a little margin so the silhouette isn't clipped
  const camera = new THREE.OrthographicCamera(-m, m, m, -m, 0.1, 10);
  camera.position.set(0, 0, 5);

  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3028, 0.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(-2, 3, 4);
  scene.add(key);

  // Green chrome: mirror-like metal tinted green, shifting to cyan on the upper
  // rim and warm orange/yellow on the lower rim (like the reference render).
  const material = new THREE.MeshStandardMaterial({
    color: 0x6fe01c,
    metalness: 1.0,
    roughness: 0.07,
    envMapIntensity: 1.5,
  });
  // Tint uniforms: pet.js can recolour the ball (golden colour cycle) and make it
  // glow (power-shot charge). uTintMix 0 = the normal green chrome.
  const tint = {
    uTint: { value: new THREE.Color(0x6fe01c) },
    uRimA: { value: new THREE.Color(0x2ec7f2) },
    uRimB: { value: new THREE.Color(0xff9926) },
    uTintMix: { value: 0 },
    uGlow: { value: 0 },
    uGlowCol: { value: new THREE.Color(0xffffff) },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, tint);
    shader.fragmentShader =
      `uniform vec3 uTint;
      uniform vec3 uRimA;
      uniform vec3 uRimB;
      uniform float uTintMix;
      uniform float uGlow;
      uniform vec3 uGlowCol;
      ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "vec4 diffuseColor = vec4( diffuse, opacity );",
      `vec3 sbN = normalize( vNormal );
      float sbRim = pow( 1.0 - clamp( sbN.z, 0.0, 1.0 ), 1.0 );
      vec3 sbCol = diffuse;
      sbCol = mix( sbCol, vec3( 0.18, 0.78, 0.95 ), smoothstep( 0.05, 0.85, sbN.y ) * sbRim );
      sbCol = mix( sbCol, vec3( 1.0, 0.6, 0.15 ), smoothstep( -0.05, -0.85, sbN.y ) * sbRim );
      sbCol = mix( sbCol, vec3( 0.95, 0.85, 0.2 ), smoothstep( -0.2, -0.6, sbN.y ) * ( 1.0 - sbRim ) * 0.35 );
      vec3 sbTint = mix( uTint, uRimA, smoothstep( 0.05, 0.85, sbN.y ) * sbRim );
      sbTint = mix( sbTint, uRimB, smoothstep( -0.05, -0.85, sbN.y ) * sbRim );
      sbCol = mix( sbCol, sbTint, uTintMix );
      vec4 diffuseColor = vec4( sbCol, opacity );`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "vec3 totalEmissiveRadiance = emissive;",
      `vec3 totalEmissiveRadiance = emissive;
      float sbGlow = pow( sbRim, 2.5 );
      totalEmissiveRadiance += sbGlow * 0.45 * mix( vec3( 0.2, 0.75, 1.0 ), vec3( 1.0, 0.55, 0.1 ), smoothstep( 0.3, -0.3, sbN.y ) ) * ( 1.0 - 0.6 * uTintMix );
      totalEmissiveRadiance += sbGlow * 0.55 * uTintMix * mix( uRimA, uRimB, smoothstep( 0.3, -0.3, sbN.y ) );
      totalEmissiveRadiance += uGlow * uGlowCol * ( 0.25 + 0.9 * pow( sbRim, 1.6 ) );`
    );
  };
  const ball = new THREE.Mesh(await loadGeometry(), material);
  scene.add(ball);

  const q = new THREE.Quaternion();
  return {
    // quat: [x, y, z, w]
    render(quat) {
      q.set(quat[0], quat[1], quat[2], quat[3]);
      ball.quaternion.copy(q);
      renderer.render(scene, camera);
    },
    // Colours are [r, g, b] in 0..1. mix 0..1 blends from the green chrome to
    // the tint; glow adds an emissive halo of glowCol (0 = none).
    setTint(base, rimA, rimB, mix, glow = 0, glowCol = null) {
      tint.uTint.value.setRGB(base[0], base[1], base[2], THREE.SRGBColorSpace);
      tint.uRimA.value.setRGB(rimA[0], rimA[1], rimA[2], THREE.SRGBColorSpace);
      tint.uRimB.value.setRGB(rimB[0], rimB[1], rimB[2], THREE.SRGBColorSpace);
      tint.uTintMix.value = mix;
      tint.uGlow.value = glow;
      if (glowCol) tint.uGlowCol.value.setRGB(glowCol[0], glowCol[1], glowCol[2], THREE.SRGBColorSpace);
    },
    setSize(px) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
      renderer.setSize(px, px, false);
    },
    dispose() {
      renderer.dispose();
    },
  };
}
