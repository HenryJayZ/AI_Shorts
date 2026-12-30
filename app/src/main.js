import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import {
  clamp, lerp, smoothstep, easeOutCubic, easeOutBack, springStep, gauss, PoseTrack,
} from './utils.js';
import { createBackground } from './background.js';
import { createHeroStar } from './star.js';
import { createAct2Cards, CARD_CENTERS } from './cards.js';
import { createCreatorStack, CREATOR_CENTERS } from './creator.js';

const qs = (s) => document.querySelector(s);
const Q = new URLSearchParams(location.search);
const RENDER_SCALE = Math.max(0.5, Math.min(2, parseFloat(Q.get('scale') || '1')));
const W = 1080, H = 1920, FPS = 60, FOV = 33;
const RW = Math.round(W * RENDER_SCALE), RH = Math.round(H * RENDER_SCALE);
const BLOOM_ON = Q.get('bloom') !== '0';
const FINAL_ON = Q.get('final') !== '0';
const BG_ON = Q.get('bg') !== '0';
const MSAA_OVERRIDE = Q.get('msaa');
const FOCAL = (H / 2) / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;

const FinalShader = {
  name: 'FinalGradeDitherShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uChroma: { value: 0 },
    uGrain: { value: 0.024 },
    uVignette: { value: 0.72 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uChroma;
    uniform float uGrain;
    uniform float uVignette;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 uv = vUv;
      vec2 dir = uv - 0.5;
      float ca = uChroma * 0.0095;
      vec2 off = dir * (0.55 + 0.90 * length(dir)) * ca + vec2(ca * 0.22, 0.0);
      float cr = texture2D(tDiffuse, uv + off).r;
      float cg = texture2D(tDiffuse, uv).g;
      float cb = texture2D(tDiffuse, uv - off).b;
      vec3 col = vec3(cr, cg, cb);

      // display-space finishing: gentle contrast, saturation and split tone
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.065);
      col = (col - 0.5) * 1.032 + 0.5;
      col += vec3(-0.007, 0.002, 0.020) * (1.0 - smoothstep(0.0, 0.45, luma));
      col += vec3(0.012, 0.004, -0.009) * smoothstep(0.45, 1.0, luma);

      // filmic vignette
      vec2 vq = (uv - 0.5) * vec2(1.10, 1.0);
      float vig = smoothstep(0.88, 0.30, length(vq));
      col *= mix(1.0 - uVignette * 0.36, 1.0, vig);

      // quiet darkening behind HUD (top) and caption block (bottom)
      col *= 1.0 - 0.20 * smoothstep(0.46, 0.20, uv.y);
      col *= 1.0 - 0.13 * smoothstep(0.82, 0.965, uv.y);

      // animated grain + triangular dithering (kills 8-bit yuv banding in dark gradients)
      vec2 gp = gl_FragCoord.xy;
      float frame = floor(uTime * 60.0 + 0.5);
      float n1 = hash12(gp + vec2(frame * 17.31, frame * 9.73));
      float n2 = hash12(gp * 1.37 + vec2(frame * 5.17 + 31.7, frame * 13.37 + 7.9));
      float tri = n1 + n2 - 1.0;
      float grain = hash12(gp * 0.73 + vec2(frame * 3.13 + 11.0, frame * 7.71 + 23.0)) - 0.5;
      col += tri * (1.42 / 255.0);
      col += grain * uGrain * (0.42 + 0.58 * (1.0 - clamp(luma, 0.0, 1.0)));

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

const PALETTES = {
  hook: ['#2b6dff', '#5646ff', '#ff3fb4', '#ffb85c'],
  live: ['#249dff', '#455cff', '#ff4fc4', '#ffbf6a'],
  context: ['#5366ff', '#249dff', '#ff4fc8', '#ffc468'],
  workspace: ['#3587ff', '#5f55ff', '#ff62bd', '#ffc05c'],
  nano: ['#ff4f96', '#7048ff', '#ff3fb4', '#ffb347'],
  omni: ['#3f83ff', '#564dff', '#ff45a8', '#ffb86b'],
  lyria: ['#6f5cff', '#ff4fc8', '#ff3fb4', '#ffc56b'],
  hero: ['#2f76ff', '#5d3dff', '#ff3fb4', '#ffc062'],
};
for (const k of Object.keys(PALETTES)) {
  PALETTES[k] = PALETTES[k].map((hex) => new THREE.Color(hex));
}

async function loadFonts() {
  const specs = [
    '500 32px "Space Grotesk"', '600 32px "Space Grotesk"', '700 64px "Space Grotesk"',
    '500 24px "JetBrains Mono"', '600 24px "JetBrains Mono"', '700 24px "JetBrains Mono"',
  ];
  const loaded = await Promise.all(specs.map((s) => document.fonts.load(s, 'GEMINI 0123456789')));
  await document.fonts.ready;
  const checks = specs.map((spec, i) => ({
    spec, ok: document.fonts.check(spec) && loaded[i].length > 0,
  }));
  const faces = [...document.fonts].map((f) => ({ family: f.family.replace(/"/g, ''), weight: f.weight, status: f.status }));
  const ok = checks.every((c) => c.ok) && faces.filter((f) => f.status === 'loaded').length >= 6;
  if (!ok) throw new Error('Local fonts failed to load: ' + JSON.stringify({ checks, faces }));
  return { ok, checks, faces };
}

async function boot() {
  const diag = {
    startedAt: performance.now(), ready: false, errors: [], scale: RENDER_SCALE,
    canvasPx: [RW, RH], cssPx: [W, H],
  };
  window.__diag = diag;
  window.__ready = false;
  window.addEventListener('error', (e) => diag.errors.push(String(e.message || e.error)));

  const [timeline, envelope] = await Promise.all([
    fetch('/data/timeline.json', { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('timeline fetch failed'); return r.json(); }),
    fetch('/data/envelope.json', { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('envelope fetch failed'); return r.json(); }),
  ]);
  diag.fonts = await loadFonts();
  diag.timeline = { duration: timeline.duration, fps: timeline.fps, frameCount: timeline.frameCount, tts: timeline.tts };

  const B = timeline.beats;
  const acts = timeline.acts;
  const duration = timeline.duration;
  const frameCount = timeline.frameCount;
  const words = timeline.words;
  const envValues = envelope.values;
  const envSlow = envelope.slow;

  // ------------------------------------------------------------------ renderer
  const glCanvas = qs('#gl');
  const renderer = new THREE.WebGLRenderer({
    canvas: glCanvas, antialias: true, preserveDrawingBuffer: true,
    powerPreference: 'high-performance', alpha: false, stencil: false,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(RW, RH, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.035;
  renderer.setClearColor(0x02030a, 1);
  const gl = renderer.getContext();
  const dbgExt = gl.getExtension('WEBGL_debug_renderer_info');
  const maxSamples = Number(gl.getParameter(gl.MAX_SAMPLES)) || 0;
  const msaa = MSAA_OVERRIDE === null ? Math.min(4, maxSamples) : Math.min(4, Math.max(0, parseInt(MSAA_OVERRIDE, 10) || 0));
  diag.gpu = {
    vendor: dbgExt ? gl.getParameter(dbgExt.UNMASKED_VENDOR_WEBGL) : '',
    renderer: dbgExt ? gl.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) : '',
    maxSamples, msaa, maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
    webgl2: renderer.capabilities.isWebGL2 !== false,
  };
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // ------------------------------------------------------------------ scene + camera
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, W / H, 0.1, 90);
  const bg = createBackground(renderer, RW, RH);
  bg.quad.visible = BG_ON;
  scene.add(bg.quad);

  const star = createHeroStar(timeline, maxAniso);
  const cards = createAct2Cards(timeline, maxAniso);
  const creator = createCreatorStack(timeline, maxAniso);
  scene.add(star.group, cards.group, creator.group);

  // ------------------------------------------------------------------ composer
  const mainRT = new THREE.WebGLRenderTarget(RW, RH, {
    type: THREE.HalfFloatType, samples: msaa, depthBuffer: true, stencilBuffer: false,
  });
  mainRT.texture.name = 'GeminiShortComposerRT';
  mainRT.texture.colorSpace = THREE.NoColorSpace;
  const composer = new EffectComposer(renderer, mainRT);
  composer.setPixelRatio(1);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(RW, RH), 0.42, 0.48, 0.86);
  bloomPass.enabled = BLOOM_ON;
  composer.addPass(bloomPass);
  const outputPass = new OutputPass();
  composer.addPass(outputPass);
  const finalPass = new ShaderPass(FinalShader);
  finalPass.renderToScreen = true;
  finalPass.enabled = FINAL_ON;
  composer.addPass(finalPass);
  diag.composer = {
    width: mainRT.width, height: mainRT.height, samples: mainRT.samples, bloom: [bloomPass.strength, bloomPass.radius, bloomPass.threshold],
  };

  // ------------------------------------------------------------------ audio envelope helpers
  const envFps = envelope.fps || FPS;
  function sampleArr(arr, t) {
    const x = clamp(t * envFps, 0, arr.length - 1);
    const i = Math.floor(x), j = Math.min(arr.length - 1, i + 1), f = x - i;
    return arr[i] * (1 - f) + arr[j] * f;
  }
  function energyRaw(t) { return sampleArr(envValues, t); }
  function energySlow(t) { return sampleArr(envSlow, t); }
  function impactPulse(t) {
    let s = 0;
    for (const e of timeline.audioEvents.impacts) {
      const dt = t - e.t;
      if (dt >= -0.035) s += e.strength * Math.exp(-Math.max(dt, 0) * 5.2) * (dt < 0 ? 0.55 : 1.0);
    }
    return s;
  }
  function energyAt(t) {
    return clamp(0.10 + 0.86 * energyRaw(t) + 0.20 * energySlow(t) + 0.24 * impactPulse(t), 0, 1.25);
  }
  function chromaAt(t) {
    let c = 0.035 + 0.055 * energyAt(t);
    for (const e of timeline.audioEvents.impacts) {
      const dt = t - e.t;
      if (dt >= -0.02) c += e.strength * Math.exp(-Math.max(dt, 0) * 9.5) * 0.85;
    }
    for (const w of B.whipCuts) {
      const mid = (w.start + w.end) * 0.5, sig = Math.max(0.075, (w.end - w.start) * 0.42);
      c += 0.9 * gauss(t - mid, sig);
    }
    // card transitions + act1→act2 also get a subtle chromatic breath
    for (const sw of B.cardSwitches) {
      const mid = (sw.start + sw.end) * 0.5 + 0.06;
      c += 0.38 * gauss(t - mid, 0.14);
    }
    c += 0.42 * gauss(t - (acts[1].start + 0.2), 0.16);
    return clamp(c, 0, 1.35);
  }

  // ------------------------------------------------------------------ camera choreography
  const S = new THREE.Vector3(0, 0, 0);
  const C = CARD_CENTERS;
  const N = CREATOR_CENTERS;
  const D_STAR = { x: 476, y: 742 };
  const D_CARD = { x: 476, y: 768 };
  const D_CREATE = { x: 476, y: 750 };
  function makePose(t, center, offset, desired, roll = 0) {
    const pos = center.clone().add(new THREE.Vector3(offset[0], offset[1], offset[2]));
    const forward = center.clone().sub(pos).normalize();
    const right = new THREE.Vector3().crossVectors(forward, UP).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    const d = center.distanceTo(pos);
    const sx = (W / 2 - desired.x) / FOCAL * d;
    const sy = (H / 2 - desired.y) / FOCAL * d;
    const look = center.clone().addScaledVector(right, sx).addScaledVector(up, -sy);
    return { t, pos, look, roll };
  }
  const keys = [
    makePose(0.00, S, [0.56, 0.22, 8.55], D_STAR, -0.012),
    makePose(0.55, S, [-0.40, 0.12, 8.26], D_STAR, 0.012),
    makePose(B.hookBurst - 0.10, S, [0.10, 0.08, 8.12], D_STAR, 0.0),
    makePose(B.hookBurst + 0.07, S, [0.0, 0.10, 8.00], D_STAR, -0.008),
    makePose(1.42, S, [-0.30, 0.16, 8.16], D_STAR, 0.008),
    makePose(acts[1].start - 0.06, S, [0.08, 0.18, 8.38], D_STAR, 0.0),
    makePose(B.hero0, C[0], [-0.40, 0.12, 8.12], D_CARD, 0.010),
    makePose(B.hero0 + 0.85, C[0], [0.16, 0.16, 8.02], D_CARD, -0.008),
    makePose(B.hero1 - 0.65, C[0], [0.50, 0.20, 8.22], D_CARD, -0.015),
    makePose(B.hero1, C[1], [-0.44, 0.10, 8.10], D_CARD, 0.012),
    makePose(B.hero1 + 1.00, C[1], [0.18, 0.13, 8.00], D_CARD, -0.008),
    makePose(B.hero2 - 0.65, C[1], [0.52, 0.20, 8.24], D_CARD, -0.015),
    makePose(B.hero2, C[2], [-0.40, 0.12, 8.10], D_CARD, 0.010),
    makePose(B.hero2 + 0.75, C[2], [0.20, 0.14, 8.00], D_CARD, -0.008),
    makePose(acts[2].start + 0.10, C[2], [0.56, 0.22, 8.42], D_CARD, -0.012),
    makePose(B.nanoHero, N.nano, [-0.32, 0.13, 8.56], D_CREATE, 0.010),
    makePose(B.nanoHero + 0.55, N.nano, [0.30, 0.14, 8.42], D_CREATE, -0.008),
    makePose(B.omniHero - 0.15, N.nano, [0.52, 0.18, 8.58], D_CREATE, -0.015),
    makePose(B.omniHero + 0.01, N.omni, [-0.22, 0.10, 8.50], D_CREATE, 0.016),
    makePose(B.omniHero + 0.55, N.omni, [0.30, 0.12, 8.40], D_CREATE, -0.008),
    makePose(B.lyriaHero - 0.15, N.omni, [0.52, 0.18, 8.58], D_CREATE, -0.015),
    makePose(B.lyriaHero + 0.01, N.lyria, [-0.22, 0.11, 8.50], D_CREATE, 0.016),
    makePose(B.lyriaHero + 0.55, N.lyria, [0.30, 0.12, 8.40], D_CREATE, -0.008),
    makePose(acts[3].start + 0.04, N.lyria, [0.55, 0.20, 8.62], D_CREATE, -0.015),
    makePose(B.act4Hero, S, [-0.28, 0.12, 8.22], D_STAR, 0.0),
    makePose(B.act4Hero + 0.62, S, [0.20, 0.15, 8.02], D_STAR, -0.008),
    makePose(B.cta, S, [-0.10, 0.11, 8.00], D_STAR, 0.008),
    makePose(B.cta + 0.80, S, [0.12, 0.15, 8.10], D_STAR, 0.0),
    makePose(duration - 0.45, S, [-0.05, 0.13, 8.20], D_STAR, 0.0),
    makePose(duration, S, [0.0, 0.12, 8.24], D_STAR, 0.0),
  ];
  const camTrack = new PoseTrack(keys, 0.86);

  // background palette keys
  const palKeys = [
    { t: -1, pal: PALETTES.hook },
    { t: acts[1].start + 0.12, pal: PALETTES.live },
    { t: B.hero1 - 0.15, pal: PALETTES.context },
    { t: B.hero2 - 0.15, pal: PALETTES.workspace },
    { t: acts[2].start + 0.10, pal: PALETTES.nano },
    { t: B.omniHero - 0.08, pal: PALETTES.omni },
    { t: B.lyriaHero - 0.08, pal: PALETTES.lyria },
    { t: B.act4Hero - 0.28, pal: PALETTES.hero },
  ];
  const scratchPal = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  function paletteAt(t) {
    for (let c = 0; c < 4; c++) scratchPal[c].set(PALETTES.hook[c].r, PALETTES.hook[c].g, PALETTES.hook[c].b);
    for (let i = 1; i < palKeys.length; i++) {
      const w = smoothstep(palKeys[i].t - 0.38, palKeys[i].t + 0.38, t);
      const k = palKeys[i].pal;
      for (let c = 0; c < 4; c++) {
        scratchPal[c].x = lerp(scratchPal[c].x, k[c].r, w);
        scratchPal[c].y = lerp(scratchPal[c].y, k[c].g, w);
        scratchPal[c].z = lerp(scratchPal[c].z, k[c].b, w);
      }
    }
    return { a: [scratchPal[0].x, scratchPal[0].y, scratchPal[0].z], b: [scratchPal[1].x, scratchPal[1].y, scratchPal[1].z], c: [scratchPal[2].x, scratchPal[2].y, scratchPal[2].z], d: [scratchPal[3].x, scratchPal[3].y, scratchPal[3].z] };
  }

  // ------------------------------------------------------------------ DOM overlay
  const elActNum = qs('#act-num'), elActName = qs('#act-name');
  const elProgressFill = qs('#progress-fill'), elProgressTicks = qs('#progress-ticks');
  const elSubline = qs('#subline-text'), elHeroKicker = qs('#hero-kicker');
  const elCaptions = qs('#captions');
  const elFade = qs('#fade');
  elFade.style.opacity = '0';

  // progress ticks at act boundaries
  for (const a of acts.slice(1)) {
    const tick = document.createElement('i');
    tick.style.left = `${(a.start / duration) * 100}%`;
    elProgressTicks.appendChild(tick);
  }

  // subline phase script
  const SUBS = [
    { t: -1.0, text: 'ONE AI · ZERO APP SWITCHING' },
    { t: acts[1].start + 0.06, text: 'REAL-TIME VOICE · CAMERA · SCREEN' },
    { t: B.hero1 - 0.22, text: 'MASSIVE CONTEXT WINDOW' },
    { t: B.hero2 - 0.22, text: 'GOOGLE WORKSPACE, NATIVE' },
    { t: acts[2].start + 0.06, text: 'THE CREATOR STACK' },
    { t: B.nanoHero - 0.18, text: 'NANO BANANA · IMAGE GENERATION' },
    { t: B.omniHero - 0.10, text: 'OMNI · VIDEO WITH SYNCED AUDIO' },
    { t: B.lyriaHero - 0.10, text: 'LYRIA 3 · MUSIC GENERATION' },
    { t: acts[3].start + 0.06, text: 'WHY GEMINI HITS DIFFERENT' },
  ];
  let lastActId = -1, lastSubIdx = -1;

  // captions DOM
  const LINE_BREAKS = { 2: [6], 4: [14], 5: [19], 6: [23], 8: [29] };
  const chunks = [];
  const arrowSvg = `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 31V10M10.5 19.5 20 9.5l9.5 10" fill="none" stroke="currentColor" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  for (const c of timeline.captions) {
    const el = document.createElement('div');
    el.className = 'cap-chunk';
    el.dataset.style = c.style;
    el.dataset.idx = String(c.i);
    const inner = document.createElement('div');
    inner.className = 'cap-inner';
    const glow = document.createElement('div');
    glow.className = 'cap-glow-border';
    const card = document.createElement('div');
    card.className = 'cap-card';
    const wordsEl = document.createElement('div');
    wordsEl.className = 'cap-words';
    const breaks = new Set(LINE_BREAKS[c.i] || []);
    const wordEls = [];
    for (const wi of c.wordIndices) {
      const w = words[wi];
      const sp = document.createElement('span');
      sp.className = 'cap-word upcoming';
      sp.dataset.wi = String(wi);
      sp.textContent = w.display;
      wordsEl.appendChild(sp);
      wordEls.push({ el: sp, wi, state: 'upcoming', w });
      if (breaks.has(wi)) wordsEl.appendChild(document.createElement('br'));
    }
    card.appendChild(wordsEl);
    let iconEl = null;
    if (c.style === 'cta') {
      iconEl = document.createElement('span');
      iconEl.className = 'cap-cta-icon';
      iconEl.innerHTML = arrowSvg;
      card.appendChild(iconEl);
    }
    inner.appendChild(glow);
    inner.appendChild(card);
    el.appendChild(inner);
    elCaptions.appendChild(el);
    chunks.push({
      data: c, el, inner, card, wordsEl, wordEls, iconEl,
      end: c.i === timeline.captions.length - 1 ? duration : c.end,
      activeWord: null, activeStateSign: '',
    });
  }

  function updateCaptions(t) {
    let active = null;
    for (const c of chunks) {
      if (t >= c.data.start - 1e-6 && t < c.end - 1e-6) { active = c; break; }
    }
    for (const c of chunks) {
      if (c !== active) {
        if (c.el.style.display !== 'none') c.el.style.display = 'none';
      }
    }
    if (!active) return;
    if (active.el.style.display !== 'flex') active.el.style.display = 'flex';

    const dt = Math.max(0, t - active.data.start);
    const s = springStep(dt, 16.5, 9.2);
    const sc = 0.855 + 0.145 * clamp(s, 0, 1.08);
    const ty = 20 * (1 - clamp(springStep(dt, 15.0, 8.6), 0, 1.08));
    const opacity = clamp(0.44 + 0.56 * smoothstep(0, 0.13, dt), 0, 1);
    active.inner.style.opacity = opacity.toFixed(3);
    active.inner.style.transform = `translate3d(0, ${ty.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;

    // karaoke word states
    for (const w of active.wordEls) {
      const ws = w.w.start, we = w.w.end;
      const nextStart = w.wi + 1 < words.length ? words[w.wi + 1].start : Infinity;
      const activeEnd = Math.max(ws + 0.025, Math.min(we + 0.028, nextStart - 0.008));
      let state, pop = 0;
      if (t >= ws - 0.012 && t <= activeEnd) {
        state = 'active';
        pop = Math.exp(-Math.max(0, t - (ws - 0.012)) * 16.5);
      } else if (t > activeEnd) {
        state = 'spoken';
      } else {
        state = 'upcoming';
      }
      if (state !== w.state) {
        w.el.classList.remove(w.state);
        w.el.classList.add(state);
        w.state = state;
      }
      if (state === 'active') {
        const scale = 1 + 0.085 * pop;
        const lift = -2.5 * pop;
        w.el.style.transform = `translate3d(0, ${lift.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
      } else if (w.el.style.transform) {
        w.el.style.transform = '';
      }
    }
    if (active.iconEl) {
      const ip = clamp((dt - 0.05) / 0.38);
      const is = 0.78 + 0.22 * clamp(easeOutBack(ip, 1.9), 0, 1.12) + 0.025 * Math.sin(t * 5.0) * ip;
      active.iconEl.style.transform = `scale(${is.toFixed(4)})`;
      active.iconEl.style.opacity = clamp(ip * 1.6, 0, 1).toFixed(3);
    }
  }

  function actAt(t) {
    let a = acts[0];
    for (const x of acts) if (t >= x.start) a = x;
    return a;
  }
  function updateHud(t, energy) {
    const a = actAt(t);
    if (a.id !== lastActId) {
      lastActId = a.id;
      elActNum.textContent = String(a.id).padStart(2, '0');
      elActName.textContent = a.label;
    }
    elProgressFill.style.width = `${(clamp(t / duration) * 100).toFixed(3)}%`;

    let si = 0;
    for (let i = 0; i < SUBS.length; i++) if (t >= SUBS[i].t) si = i;
    if (si !== lastSubIdx) {
      lastSubIdx = si;
      elSubline.textContent = SUBS[si].text;
    }
    const subDt = t - SUBS[si].t;
    if (SUBS[si].t < 0) {
      elSubline.style.opacity = '1';
      elSubline.style.transform = 'translate3d(0,0,0)';
    } else {
      const p = clamp(subDt / 0.24);
      elSubline.style.opacity = (0.28 + 0.72 * smoothstep(0, 0.16, subDt)).toFixed(3);
      elSubline.style.transform = `translate3d(0, ${((1 - easeOutCubic(p)) * 11).toFixed(2)}px, 0)`;
    }

    // Act 4 closing kicker under the star
    const kin = smoothstep(B.act4Hero + 0.10, B.act4Hero + 0.55, t);
    const kp = clamp((t - (B.act4Hero + 0.10)) / 0.45);
    elHeroKicker.style.opacity = kin.toFixed(3);
    elHeroKicker.style.transform = `translate3d(0, ${((1 - easeOutCubic(kp)) * 14).toFixed(2)}px, 0) scale(${(1 + 0.018 * energy).toFixed(4)})`;
  }

  // ------------------------------------------------------------------ deterministic frame builder
  function renderFrame(t) {
    t = clamp(t, 0, duration);
    const energy = energyAt(t);
    const slow = energySlow(t);
    const pulse = impactPulse(t);

    // camera
    const pose = camTrack.sample(t);
    camera.position.copy(pose.pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(pose.look);
    if (pose.roll) camera.rotateZ(pose.roll);
    const shake = clamp(pulse * 0.9, 0, 1.25);
    if (shake > 0.002) {
      camera.translateX(Math.sin(t * 94.0 + 1.3) * 0.011 * shake);
      camera.translateY(Math.cos(t * 83.0 + 0.4) * 0.009 * shake);
      camera.rotateZ(Math.sin(t * 71.0 + 0.2) * 0.0022 * shake);
    }
    camera.fov = FOV - 0.55 * clamp(pulse, 0, 1.2);
    camera.updateProjectionMatrix();

    // visibility windows
    const starVisible = t < B.hero0 - 0.04 || t > acts[3].start - 0.06;
    star.group.visible = starVisible;
    if (starVisible) star.update(t, energy);

    cards.update(t, energy);
    creator.update(t, energy, slow);

    // nebula
    const pal = paletteAt(t);
    bg.update(t, energy, pal, clamp(t / duration * 3.0, 0, 3));
    if (BG_ON) bg.render();

    // overlay
    updateCaptions(t);
    updateHud(t, energy);

    // finishing pass
    finalPass.uniforms.uTime.value = t;
    finalPass.uniforms.uChroma.value = chromaAt(t);
    finalPass.uniforms.uGrain.value = 0.024;
    finalPass.uniforms.uVignette.value = 0.72;

    composer.render(1 / 60);
    diag.framesRendered = (diag.framesRendered || 0) + 1;
    diag.lastT = t;
    return { t, frame: Math.round(t * FPS), energy };
  }

  async function renderAtTime(t) {
    const res = renderFrame(Number(t) || 0);
    return res;
  }
  window.renderAtTime = renderAtTime;
  window.__renderAtTime = renderAtTime;

  // ------------------------------------------------------------------ preflight compile + frame 0
  const tCompile0 = performance.now();
  try {
    if (typeof renderer.compileAsync === 'function') {
      await renderer.compileAsync(scene, camera);
    } else {
      renderer.compile(scene, camera);
    }
  } catch (err) {
    diag.errors.push('compileAsync fallback: ' + String(err));
    try { renderer.compile(scene, camera); } catch (e2) { diag.errors.push('compile: ' + String(e2)); }
  }
  diag.compileMs = Math.round(performance.now() - tCompile0);

  // warm-up passes (upload procedural textures + compile post chain + bg pass)
  const tWarm = performance.now();
  renderFrame(0);
  diag.warmupMs = Math.round(performance.now() - tWarm);
  renderFrame(0);
  diag.frame0Ms = Math.round(performance.now() - tWarm);

  diag.totalBootMs = Math.round(performance.now() - diag.startedAt);
  diag.ready = true;
  diag.info = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, points: renderer.info.render.points, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries };
  window.__debug = { scene, camera, renderer, composer, star, cards, creator, bg, timeline, bloomPass, finalPass };
  window.__ready = true;
}

boot().catch((err) => {
  console.error('[boot] failed:', err);
  window.__error = String(err && err.stack ? err.stack : err);
  window.__ready = false;
  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:20px;top:20px;z-index:999;color:#ff8aa8;background:rgba(0,0,0,.85);padding:18px;font:18px/1.4 monospace;white-space:pre-wrap;max-width:1040px;';
  box.textContent = 'BOOT ERROR\n' + window.__error;
  document.body.appendChild(box);
});
