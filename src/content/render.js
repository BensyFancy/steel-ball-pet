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

// The ball mesh, built by scripts/build-ball-model.py (format documented there):
// "SBM1", vertex and index counts, int16 positions and normals, uint16 triangles.
async function loadGeometry() {
  const res = await fetch(new URL("../../assets/models/steel-ball.bin", import.meta.url));
  const buf = await res.arrayBuffer();
  const head = new DataView(buf);
  if (new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== "SBM1") throw new Error("bad ball model");
  const nv = head.getUint32(4, true), ni = head.getUint32(8, true);
  const ints = new Int16Array(buf, 12, nv * 6);
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3);
  for (let i = 0; i < nv * 3; i++) {
    pos[i] = ints[i] / 32767;
    nrm[i] = ints[nv * 3 + i] / 32767;
  }
  const idx = new Uint16Array(buf, 12 + nv * 12, ni);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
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
  // the last drawn frame stays on the canvas: only draw again when something changed
  const drawn = [NaN, NaN, NaN, NaN];
  let dirty = true;
  return {
    // quat: [x, y, z, w]
    render(quat) {
      if (!dirty && quat[0] === drawn[0] && quat[1] === drawn[1] && quat[2] === drawn[2] && quat[3] === drawn[3]) return;
      dirty = false;
      drawn[0] = quat[0]; drawn[1] = quat[1]; drawn[2] = quat[2]; drawn[3] = quat[3];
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
      dirty = true;
    },
    setSize(px) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
      renderer.setSize(px, px, false);
      dirty = true;
    },
    dispose() {
      renderer.dispose();
    },
  };
}
