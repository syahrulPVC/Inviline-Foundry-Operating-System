/**
 * Adegan latar Hologram — Three.js / WebGL.
 *
 * Isi adegan dipilih dari dunia foundry, bukan bentuk sci-fi generik:
 * - "Kandang metrik" melayang: kotak em + garis panduan ascender, cap-height,
 *   x-height, baseline (lime Inviline) dan descender. Garis diukur langsung dari
 *   font Space Grotesk via canvas measureText, jadi proporsinya benar.
 * - Di dalam tiap kandang, glyph hologram (tekstur kanvas) dengan scanline dan
 *   pemisahan kanal warna tipis.
 * - Partikel "debu tinta" bercahaya yang melayang, bergeser mengikuti pointer & scroll.
 *
 * Dimuat dinamis (chunk terpisah) hanya saat mode hologram aktif dan WebGL tersedia.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';

const NEON = new Color('#d4d4d8');
const LIME = new Color('#ffffff');
const VOID = new Color('#050505');

// Glyph yang mewakili pekerjaan foundry: bowl, ampersand, tail, ligatur ekor.
// Diletakkan di tepi bingkai (sudut & sisi) agar tidak berdiri di belakang teks utama.
const GLYPHS = [
  { ch: 'a', pos: [-11.5, 4.6, -5], scale: 2.4, spin: 0.22 },
  { ch: '&', pos: [12.2, -4.8, -6], scale: 2.8, spin: -0.18 },
  { ch: 'g', pos: [14.5, 8.2, -14], scale: 2.6, spin: 0.15 },
  { ch: 'R', pos: [-12.5, -8.6, -12], scale: 2.4, spin: -0.2 },
  { ch: 'Q', pos: [-20, 12.5, -26], scale: 4.4, spin: 0.1 },
];

const TEX = 512; // resolusi tekstur glyph
const FONT_PX = 340;
const BASELINE_PX = 372;
const UNIT = 1 / FONT_PX; // 1 em = 1 unit dunia sebelum skala

function makeGlyphTexture(ch, family) {
  const c = document.createElement('canvas');
  c.width = TEX;
  c.height = TEX;
  const g = c.getContext('2d');
  g.font = `600 ${FONT_PX}px ${family}`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const m = {
    width: g.measureText(ch).width,
    x: g.measureText('x').actualBoundingBoxAscent,
    cap: g.measureText('H').actualBoundingBoxAscent,
    asc: g.measureText('d').actualBoundingBoxAscent,
    desc: g.measureText('p').actualBoundingBoxDescent,
  };
  // Isian sangat tipis + kontur tegas: terbaca sebagai proyeksi, bukan stiker.
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.fillText(ch, TEX / 2, BASELINE_PX);
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.strokeText(ch, TEX / 2, BASELINE_PX);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return { tex, m };
}

/** Kandang metrik: kotak em + garis panduan yang menjorok keluar kotak. */
function makeMetricCage(m) {
  const w = m.width * UNIT;
  const half = w / 2 + 0.06;
  const over = 0.22;
  const levels = [
    { y: m.asc * UNIT, a: 0.35 },
    { y: m.cap * UNIT, a: 0.5 },
    { y: m.x * UNIT, a: 0.5 },
    { y: -m.desc * UNIT, a: 0.35 },
  ];
  const top = Math.max(m.asc, m.cap) * UNIT + 0.08;
  const bottom = -m.desc * UNIT - 0.08;

  const guidePos = [];
  const guideAlpha = [];
  const push = (x1, y1, x2, y2, a) => {
    guidePos.push(x1, y1, 0, x2, y2, 0);
    guideAlpha.push(a, a);
  };
  for (const l of levels) push(-half - over, l.y, half + over, l.y, l.a);
  // Sisi kotak em
  push(-half, bottom, -half, top, 0.55);
  push(half, bottom, half, top, 0.55);
  // Tanda sudut (crop marks)
  const t = 0.12;
  for (const [x, y, dx, dy] of [
    [-half, top, -1, 1],
    [half, top, 1, 1],
    [-half, bottom, -1, -1],
    [half, bottom, 1, -1],
  ]) {
    push(x, y, x + dx * t, y, 0.8);
    push(x, y, x, y + dy * t, 0.8);
  }
  const guideGeo = new BufferGeometry();
  guideGeo.setAttribute('position', new Float32BufferAttribute(guidePos, 3));
  guideGeo.setAttribute('alpha', new Float32BufferAttribute(guideAlpha, 1));
  const guideMat = new ShaderMaterial({
    uniforms: { uColor: { value: NEON }, uFade: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float alpha; varying float vA;
      void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uFade; varying float vA;
      void main(){ gl_FragColor = vec4(uColor, vA * 0.55 * uFade); }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const guides = new LineSegments(guideGeo, guideMat);

  // Baseline: satu-satunya garis lime — titik pijak setiap glyph.
  const baseGeo = new BufferGeometry();
  baseGeo.setAttribute('position', new Float32BufferAttribute([-half - over * 1.6, 0, 0, half + over * 1.6, 0, 0], 3));
  const baseMat = new LineBasicMaterial({ color: LIME, transparent: true, opacity: 0.75, depthWrite: false, blending: AdditiveBlending });
  const baseline = new LineSegments(baseGeo, baseMat);

  return { guides, baseline, disposables: [guideGeo, guideMat, baseGeo, baseMat] };
}

const glyphVertex = /* glsl */ `
  varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

const glyphFragment = /* glsl */ `
  uniform sampler2D uTex; uniform float uTime; uniform float uSeed; uniform vec3 uColor; uniform float uFade;
  varying vec2 vUv;
  float hash(float n){ return fract(sin(n) * 43758.5453); }
  void main(){
    // Getaran horizontal kecil per baris scan — "sinyal" proyektor.
    float row = floor(vUv.y * 180.0);
    float jitter = (hash(row + floor(uTime * 12.0) + uSeed) - 0.5) * 0.004 * step(0.92, hash(floor(uTime * 3.0) + uSeed));
    vec2 uv = vUv + vec2(jitter, 0.0);
    float split = 0.0035;
    float r = texture2D(uTex, uv + vec2(split, 0.0)).a;
    float g = texture2D(uTex, uv).a;
    float b = texture2D(uTex, uv - vec2(split, 0.0)).a;
    float scan = 0.72 + 0.28 * sin(vUv.y * 520.0 - uTime * 6.0);
    float sweep = smoothstep(0.0, 0.08, 0.08 - abs(fract(vUv.y - uTime * 0.12) - 0.5)) * 0.9;
    float flicker = 0.9 + 0.1 * sin(uTime * 23.0 + uSeed * 7.0);
    vec3 col = uColor * g + vec3(0.25, 0.0, 0.0) * r + vec3(0.0, 0.05, 0.35) * b;
    float a = max(max(r, g), b) * (scan + sweep) * flicker * uFade;
    gl_FragColor = vec4(col * (1.0 + sweep), a * 0.85);
  }`;

const particleVertex = /* glsl */ `
  attribute float aSeed; attribute float aSize;
  uniform float uTime; uniform float uScroll; uniform float uPixel;
  varying float vTw; varying float vLime;
  void main(){
    vec3 p = position;
    p.x += sin(uTime * 0.15 + aSeed * 6.2831) * 0.6;
    p.y += cos(uTime * 0.11 + aSeed * 12.0) * 0.4;
    // Partikel naik perlahan + ikut scroll, dibungkus agar tak pernah habis.
    p.y = mod(p.y + uTime * 0.12 * (0.4 + aSeed) + uScroll * (0.6 + aSeed * 0.8) + 12.0, 24.0) - 12.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixel * (14.0 / -mv.z);
    vTw = 0.55 + 0.45 * sin(uTime * (0.8 + aSeed * 2.0) + aSeed * 40.0);
    vLime = step(0.93, fract(aSeed * 91.7));
  }`;

const particleFragment = /* glsl */ `
  uniform vec3 uNeon; uniform vec3 uLime; uniform float uFade;
  varying float vTw; varying float vLime;
  void main(){
    float d = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.5, 0.0, d);
    float a = core * core * vTw * uFade;
    gl_FragColor = vec4(mix(uNeon, uLime, vLime), a);
  }`;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ reduced?: boolean, onContextLost?: () => void }} opts
 */
export async function createHoloScene(canvas, { reduced = false, onContextLost } = {}) {
  const family = '"Space Grotesk Variable", "Inter Variable", system-ui, sans-serif';
  try {
    await document.fonts?.load(`600 ${FONT_PX}px "Space Grotesk Variable"`, 'aR&gQ');
  } catch {
    /* font gagal dimuat → fallback sistem, metrik tetap diukur dari font yang dipakai */
  }

  const cores = navigator.hardwareConcurrency || 4;
  const small = window.innerWidth < 768;
  const lowTier = cores <= 4 || small;
  const dprCap = lowTier ? 1.25 : 1.5;

  const renderer = new WebGLRenderer({ canvas, antialias: !lowTier, alpha: false, powerPreference: 'low-power', stencil: false });
  renderer.setClearColor(VOID, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));

  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.1, 80);
  camera.position.set(0, 0, 14);

  const disposables = [];
  const fadeUniforms = [];
  const timeUniforms = [];

  // ---- Partikel
  const count = small ? 520 : lowTier ? 900 : 1400;
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const size = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 40;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 24;
    pos[i * 3 + 2] = -Math.random() * 22 + 6;
    seed[i] = Math.random();
    size[i] = 0.6 + Math.random() ** 3 * 3.2;
  }
  const pGeo = new BufferGeometry();
  pGeo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  pGeo.setAttribute('aSeed', new Float32BufferAttribute(seed, 1));
  pGeo.setAttribute('aSize', new Float32BufferAttribute(size, 1));
  const pMat = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uScroll: { value: 0 },
      uPixel: { value: renderer.getPixelRatio() },
      uNeon: { value: NEON },
      uLime: { value: LIME },
      uFade: { value: 0 },
    },
    vertexShader: particleVertex,
    fragmentShader: particleFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const particles = new Points(pGeo, pMat);
  scene.add(particles);
  disposables.push(pGeo, pMat);
  fadeUniforms.push(pMat.uniforms.uFade);
  timeUniforms.push(pMat.uniforms.uTime);

  // ---- Kandang metrik + glyph
  const field = new Group();
  scene.add(field);
  const cages = GLYPHS.filter((_, i) => !small || i < 3).map((def, i) => {
    const { tex, m } = makeGlyphTexture(def.ch, family);
    const planeSize = TEX * UNIT;
    const geo = new PlaneGeometry(planeSize, planeSize);
    // Geser plane agar baseline tekstur jatuh tepat di y = 0 kandang.
    geo.translate(0, (BASELINE_PX - TEX / 2) * UNIT, 0);
    const mat = new ShaderMaterial({
      uniforms: { uTex: { value: tex }, uTime: { value: 0 }, uSeed: { value: i * 3.7 }, uColor: { value: NEON }, uFade: { value: 0 } },
      vertexShader: glyphVertex,
      fragmentShader: glyphFragment,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const glyph = new Mesh(geo, mat);
    const cage = makeMetricCage(m);
    const group = new Group();
    group.add(glyph, cage.guides, cage.baseline);
    group.position.set(...def.pos);
    group.scale.setScalar(def.scale);
    field.add(group);
    disposables.push(tex, geo, mat, ...cage.disposables);
    fadeUniforms.push(mat.uniforms.uFade, cage.guides.material.uniforms.uFade);
    timeUniforms.push(mat.uniforms.uTime);
    return { group, def, baseMat: cage.baseline.material, phase: Math.random() * Math.PI * 2 };
  });

  // ---- Input: pointer & scroll (di-lerp agar halus)
  const target = { x: 0, y: 0, scroll: 0, intensity: 1 };
  const cur = { x: 0, y: 0, scroll: 0, intensity: 1 };
  const setPointer = (nx, ny) => {
    target.x = nx;
    target.y = ny;
  };
  const setScroll = (px) => {
    target.scroll = px;
  };
  /** 1 = sampul/login (momen utama), lebih rendah = ambient di belakang workspace. */
  const setIntensity = (v) => {
    target.intensity = v;
    if (reduced) {
      cur.intensity = v;
      frame(performance.now(), true);
    }
  };

  const resize = () => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Layar sempit: mundurkan kamera agar kandang tidak menumpuk di tengah konten.
    camera.position.z = w < 768 ? 18 : 14;
    camera.updateProjectionMatrix();
    if (reduced) frame(performance.now(), true);
  };

  let raf = 0;
  let last = 0;
  let t0 = performance.now();
  let fade = reduced ? 1 : 0;
  const minDelta = lowTier ? 1000 / 32 : 0; // perangkat rendah: ±30 fps

  function frame(now, force = false) {
    if (!force && minDelta && now - last < minDelta) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const dt = Math.min((now - last) / 1000 || 0.016, 0.1);
    last = now;
    const time = reduced ? 4.2 : (now - t0) / 1000;
    const k = 1 - Math.pow(0.0025, dt); // lerp tak bergantung fps
    cur.x += (target.x - cur.x) * k;
    cur.y += (target.y - cur.y) * k;
    cur.scroll += (target.scroll - cur.scroll) * k;
    cur.intensity += (target.intensity - cur.intensity) * Math.min(1, dt * 2.5);
    fade = Math.min(1, fade + dt * 0.6);
    const level = fade * cur.intensity;

    for (const u of timeUniforms) u.value = time;
    for (const u of fadeUniforms) u.value = level;
    pMat.uniforms.uScroll.value = cur.scroll * 0.004;

    camera.position.x = cur.x * 1.4;
    camera.position.y = -cur.y * 0.9 - cur.scroll * 0.0016;
    camera.lookAt(0, -cur.scroll * 0.0016, -6);

    for (const c of cages) {
      const { group, def, phase } = c;
      group.position.y = def.pos[1] + Math.sin(time * 0.4 + phase) * 0.35;
      group.rotation.y = Math.sin(time * 0.25 + phase) * 0.45 * Math.sign(def.spin) + cur.x * 0.25;
      group.rotation.x = Math.cos(time * 0.2 + phase) * 0.08 + cur.y * 0.12;
      c.baseMat.opacity = (0.55 + 0.2 * Math.sin(time * 1.3 + phase)) * level;
    }
    field.rotation.y = cur.scroll * 0.00012;

    renderer.render(scene, camera);
    if (!reduced) raf = requestAnimationFrame(frame);
  }

  const onVisibility = () => {
    cancelAnimationFrame(raf);
    if (!document.hidden && !reduced) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  };
  const onLost = (e) => {
    e.preventDefault();
    cancelAnimationFrame(raf);
    onContextLost?.();
  };

  canvas.addEventListener('webglcontextlost', onLost);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('resize', resize);
  resize();
  if (reduced) frame(performance.now(), true);
  else {
    t0 = performance.now();
    raf = requestAnimationFrame(frame);
  }

  return {
    setPointer,
    setScroll,
    setIntensity,
    dispose() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextlost', onLost);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', resize);
      for (const d of disposables) d.dispose?.();
      renderer.dispose();
    },
  };
}
