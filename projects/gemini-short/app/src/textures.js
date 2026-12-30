import * as THREE from 'three';
import { clamp, lerp, smoothstep, easeOutCubic, mod, mulberry32, roundRectPath, fitText, formatNumber } from './utils.js';
import { drawIcon, sparklePath, rr } from './canvas-icons.js';

export const CARD_W = 1024;
export const CARD_H = 1280;
export const OVERLAY_W = 512;
export const OVERLAY_H = 640;

export function canvasTexture(canvas, { srgb = true, mipmaps = true, anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = mipmaps;
  tex.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function rgba(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function setLS(ctx, px) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

function panelPath(ctx, x, y, w, h, r) {
  rr(ctx, x, y, w, h, r);
}

function drawGlassPanel(ctx, x, y, w, h, r, tint = '#5c8cff', alpha = 1) {
  ctx.save();
  panelPath(ctx, x, y, w, h, r);
  const g = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
  g.addColorStop(0, `rgba(16,26,62,${0.80 * alpha})`);
  g.addColorStop(0.55, `rgba(9,15,40,${0.82 * alpha})`);
  g.addColorStop(1, `rgba(5,9,26,${0.88 * alpha})`);
  ctx.fillStyle = g;
  ctx.fill();
  const hl = ctx.createLinearGradient(x, y, x + w, y);
  hl.addColorStop(0, rgba(tint, 0.0));
  hl.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  hl.addColorStop(1, rgba(tint, 0.0));
  ctx.strokeStyle = 'rgba(160,190,255,0.22)';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + 26, y + 1.5); ctx.lineTo(x + w - 26, y + 1.5);
  ctx.strokeStyle = hl; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.restore();
}

function drawGradientStrokeRR(ctx, x, y, w, h, r, colors, lineWidth = 2.4, alpha = 1) {
  ctx.save();
  panelPath(ctx, x, y, w, h, r);
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), rgba(c, alpha)));
  ctx.strokeStyle = g;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

/* ------------------------------------------------------------------------------------ */
/*  Five app tiles for the opening hook                                                 */
/* ------------------------------------------------------------------------------------ */
const TILE_META = [
  { kind: 'chat', label: 'CHAT', a: '#3bc7ff', b: '#3f6dff' },
  { kind: 'mail', label: 'MAIL', a: '#9b7bff', b: '#5a3cff' },
  { kind: 'doc', label: 'DOCS', a: '#5aa7ff', b: '#2d5bff' },
  { kind: 'play', label: 'VIDEO', a: '#ff79d8', b: '#c13cff' },
  { kind: 'music', label: 'MUSIC', a: '#ffc86b', b: '#ff7a59' },
];

export function makeAppTileCanvas(index) {
  const meta = TILE_META[index % 5];
  const cv = makeCanvas(512, 512);
  const ctx = cv.getContext('2d');
  rr(ctx, 8, 8, 496, 496, 118); ctx.clip();
  // frosted body
  let g = ctx.createLinearGradient(0, 0, 512, 512);
  g.addColorStop(0, '#1a2758'); g.addColorStop(0.5, '#0c1334'); g.addColorStop(1, '#060a20');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
  let rg = ctx.createRadialGradient(120, 80, 10, 120, 80, 420);
  rg.addColorStop(0, rgba(meta.a, 0.42)); rg.addColorStop(0.55, rgba(meta.a, 0.06)); rg.addColorStop(1, rgba(meta.a, 0));
  ctx.fillStyle = rg; ctx.fillRect(0, 0, 512, 512);
  rg = ctx.createRadialGradient(440, 470, 10, 440, 470, 360);
  rg.addColorStop(0, rgba(meta.b, 0.34)); rg.addColorStop(0.6, rgba(meta.b, 0.04)); rg.addColorStop(1, rgba(meta.b, 0));
  ctx.fillStyle = rg; ctx.fillRect(0, 0, 512, 512);
  // diagonal glass sheen
  ctx.save();
  ctx.globalAlpha = 0.10; ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(-60, 300); ctx.lineTo(260, -60); ctx.lineTo(390, -60); ctx.lineTo(70, 300); ctx.closePath(); ctx.fill();
  ctx.restore();
  // border
  drawGradientStrokeRR(ctx, 10, 10, 492, 492, 116, [meta.a, '#ffffff', meta.b], 6, 0.85);
  // inner glow circle
  g = ctx.createRadialGradient(256, 210, 20, 256, 210, 148);
  g.addColorStop(0, rgba(meta.a, 0.40)); g.addColorStop(0.62, rgba(meta.b, 0.22)); g.addColorStop(1, 'rgba(8,12,32,0.1)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(256, 210, 146, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.26)'; ctx.lineWidth = 5.5; ctx.stroke();
  // icon
  ctx.save();
  ctx.shadowColor = meta.a; ctx.shadowBlur = 30;
  drawIcon(ctx, meta.kind, 256, 210, 198, '#ffffff', 20);
  ctx.restore();
  // label
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(244,248,255,0.98)';
  ctx.font = '700 58px "JetBrains Mono"'; setLS(ctx, 8);
  ctx.fillText(meta.label, 262, 414);
  ctx.restore();
  return cv;
}

/* ------------------------------------------------------------------------------------ */
/*  3D pill labels under Creator Stack objects                                          */
/* ------------------------------------------------------------------------------------ */
export function makePillLabelCanvas(text, accentA = '#7bc8ff', accentB = '#ff7bd5') {
  const W = 1280, H = 160;
  const cv = makeCanvas(W, H);
  const ctx = cv.getContext('2d');
  // frosted capsule
  panelPath(ctx, 26, 26, W - 52, H - 52, 54);
  let g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, 'rgba(16,26,62,0.88)'); g.addColorStop(1, 'rgba(6,10,28,0.92)');
  ctx.fillStyle = g; ctx.fill();
  drawGradientStrokeRR(ctx, 26, 26, W - 52, H - 52, 54, [accentA, '#9d8cff', accentB], 3.2, 0.9);
  // sparkle
  ctx.save();
  ctx.shadowColor = accentA; ctx.shadowBlur = 18;
  const sg = ctx.createLinearGradient(W / 2 - 300, 0, W / 2 + 300, 0);
  sg.addColorStop(0, accentA); sg.addColorStop(1, accentB);
  ctx.fillStyle = sg;
  sparklePath(ctx, 104, H / 2, 25, 2.75); ctx.fill();
  ctx.restore();
  // sparkle at right
  ctx.save(); ctx.fillStyle = rgba(accentB, 0.9); sparklePath(ctx, W - 104, H / 2, 16, 2.75); ctx.fill(); ctx.restore();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '600 42px "JetBrains Mono"'; setLS(ctx, 6);
  ctx.fillStyle = 'rgba(240,246,255,0.95)';
  ctx.fillText(text, W / 2, H / 2 + 3);
  return cv;
}

/* ------------------------------------------------------------------------------------ */
/*  Act 2 card front static art                                                         */
/* ------------------------------------------------------------------------------------ */
export const CARD_THEMES = [
  { a: '#39b9ff', b: '#6d5cff', c: '#ff62cf', chip: '01 / REALTIME', title: 'Gemini Live', sub: 'VOICE · CAMERA · SCREEN', footL: 'MULTIMODAL, NATURALLY', footR: 'CONNECTED' },
  { a: '#8a7bff', b: '#42b6ff', c: '#ff68cf', chip: '02 / LONGMEMORY', title: '1M+ context', sub: 'ENTIRE CODEBASES. ONE PROMPT.', footL: 'MASSIVE CONTEXT WINDOW', footR: 'NO TRUNCATION' },
  { a: '#ffc36a', b: '#4d9bff', c: '#ff6bcb', chip: '03 / WORKSPACE', title: 'Google Workspace', sub: 'NATIVE. CONNECTED. DONE.', footL: 'DOCS · GMAIL · CALENDAR · DRIVE', footR: 'BUILT IN' },
];

export function makeStaticCardCanvas(index) {
  const th = CARD_THEMES[index];
  const W = CARD_W, H = CARD_H;
  const cv = makeCanvas(W, H);
  const ctx = cv.getContext('2d');
  const rnd = mulberry32(9001 + index * 37);

  ctx.save();
  panelPath(ctx, 0, 0, W, H, 74); ctx.clip();

  // frosted deep-glass base
  let g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#101b42'); g.addColorStop(0.42, '#0a1232'); g.addColorStop(1, '#040714');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  let rg = ctx.createRadialGradient(60, 40, 10, 60, 40, 760);
  rg.addColorStop(0, rgba(th.a, 0.34)); rg.addColorStop(0.45, rgba(th.a, 0.09)); rg.addColorStop(1, rgba(th.a, 0));
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  rg = ctx.createRadialGradient(1010, 1230, 10, 1010, 1230, 760);
  rg.addColorStop(0, rgba(th.c, 0.26)); rg.addColorStop(0.5, rgba(th.c, 0.07)); rg.addColorStop(1, rgba(th.c, 0));
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  rg = ctx.createRadialGradient(820, 140, 10, 820, 140, 420);
  rg.addColorStop(0, rgba(th.b, 0.18)); rg.addColorStop(1, rgba(th.b, 0));
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);

  // glass sheen diagonals
  ctx.save();
  const sg = ctx.createLinearGradient(0, 0, 900, 500);
  sg.addColorStop(0, 'rgba(255,255,255,0.10)'); sg.addColorStop(0.45, 'rgba(255,255,255,0.02)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sg;
  ctx.beginPath(); ctx.moveTo(-80, 380); ctx.lineTo(520, -60); ctx.lineTo(760, -60); ctx.lineTo(160, 380); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 0.45; ctx.fillStyle = 'rgba(255,255,255,0.055)';
  ctx.beginPath(); ctx.moveTo(640, 420); ctx.lineTo(1120, -40); ctx.lineTo(1180, -40); ctx.lineTo(700, 420); ctx.closePath(); ctx.fill();
  ctx.restore();

  // brushed micro-grain
  for (let i = 0; i < 6500; i++) {
    const x = rnd() * W, y = rnd() * H;
    const a = rnd() * 0.035;
    ctx.fillStyle = rnd() > 0.45 ? `rgba(255,255,255,${a})` : `rgba(140,170,255,${a * 0.8})`;
    ctx.fillRect(x, y, 1 + (rnd() > 0.9 ? 1 : 0), 1);
  }
  // horizontal brushed streaks
  for (let i = 0; i < 34; i++) {
    const y = rnd() * H;
    ctx.strokeStyle = `rgba(255,255,255,${0.012 + rnd() * 0.022})`;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  // giant faint watermark sparkle
  ctx.save();
  ctx.translate(790, 610); ctx.rotate(-0.22);
  ctx.strokeStyle = rgba(th.a, 0.085); ctx.lineWidth = 5;
  sparklePath(ctx, 0, 0, 330, 2.7); ctx.stroke();
  ctx.restore();

  // outer + inner border light
  drawGradientStrokeRR(ctx, 5, 5, W - 10, H - 10, 70, [th.a, '#b7c8ff', th.c], 6, 0.78);
  drawGradientStrokeRR(ctx, 22, 22, W - 44, H - 44, 56, ['#ffffff', th.a, '#ffffff'], 1.4, 0.20);
  ctx.restore();

  // header chip
  ctx.font = '600 23px "JetBrains Mono"'; setLS(ctx, 2.4);
  const chipLabel = th.chip;
  const chipW = ctx.measureText(chipLabel).width + 82;
  rr(ctx, 64, 64, chipW, 48, 24);
  ctx.fillStyle = 'rgba(7,12,32,0.62)'; ctx.fill();
  drawGradientStrokeRR(ctx, 64, 64, chipW, 48, 24, [th.a, '#ffffff', th.c], 1.6, 0.55);
  ctx.beginPath(); ctx.arc(88, 88, 6, 0, Math.PI * 2);
  ctx.fillStyle = th.a; ctx.shadowColor = th.a; ctx.shadowBlur = 14; ctx.fill(); ctx.shadowBlur = 0;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(220,233,255,0.9)';
  ctx.fillText(chipLabel, 106, 90);
  // right GEMINI spark + wordmark
  ctx.font = '600 22px "JetBrains Mono"'; setLS(ctx, 3);
  ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(226,236,255,0.78)';
  ctx.fillText('GEMINI', 960, 90);
  ctx.save();
  ctx.shadowColor = th.a; ctx.shadowBlur = 16;
  g = ctx.createLinearGradient(880, 60, 950, 116); g.addColorStop(0, th.a); g.addColorStop(1, th.c);
  ctx.fillStyle = g; sparklePath(ctx, 908, 88, 26, 2.7); ctx.fill();
  ctx.restore();

  // title + subtitle
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; setLS(ctx, 0);
  const titleSize = fitText(ctx, th.title, 700, 'Space Grotesk', 104, 892, 68);
  ctx.font = `700 ${titleSize}px "Space Grotesk"`;
  ctx.shadowColor = rgba(th.a, 0.55); ctx.shadowBlur = 9;
  g = ctx.createLinearGradient(64, 150, 760, 290);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.62, '#eef4ff'); g.addColorStop(1, '#c5d6ff');
  ctx.fillStyle = g;
  ctx.fillText(th.title, 62, 250);
  ctx.shadowBlur = 0;

  ctx.font = '600 25px "JetBrains Mono"'; setLS(ctx, 3.4);
  ctx.fillStyle = 'rgba(188,210,255,0.80)';
  ctx.fillText(th.sub, 66, 308);

  // divider
  g = ctx.createLinearGradient(64, 0, 960, 0);
  g.addColorStop(0, rgba(th.a, 0.65)); g.addColorStop(0.45, 'rgba(185,205,255,0.20)'); g.addColorStop(1, rgba(th.c, 0.35));
  ctx.fillStyle = g; ctx.fillRect(64, 338, 896, 2);

  // footer
  ctx.font = '600 20px "JetBrains Mono"'; setLS(ctx, 2.4);
  ctx.fillStyle = 'rgba(168,190,236,0.58)';
  ctx.textAlign = 'left'; ctx.fillText(th.footL, 64, 1206);
  ctx.textAlign = 'right'; ctx.fillStyle = rgba(th.a, 0.85);
  ctx.fillText(th.footR, 960, 1206);

  setLS(ctx, 0);
  return cv;
}

/* ------------------------------------------------------------------------------------ */
/*  Act 2 dynamic overlay drawers (drawn at 1024x1280 logical coords on a 512x640 canvas) */
/* ------------------------------------------------------------------------------------ */
export function createCardOverlay(index, timeline) {
  const cv = makeCanvas(OVERLAY_W, OVERLAY_H);
  const ctx = cv.getContext('2d');
  const texture = canvasTexture(cv, { mipmaps: false });
  const th = CARD_THEMES[index];
  const words = timeline.words;
  const heroTimes = [timeline.beats.hero0, timeline.beats.hero1, timeline.beats.hero2];

  function drawHeaderOfPanel(t, extra = '') {
    // tiny scan shimmer at the top of the inner panel
    const sw = mod(t * 0.34, 1);
    const x = 84 + sw * 760;
    const g = ctx.createLinearGradient(x - 80, 0, x + 80, 0);
    g.addColorStop(0, rgba(th.a, 0)); g.addColorStop(0.5, rgba(th.a, 0.35)); g.addColorStop(1, rgba(th.a, 0));
    ctx.fillStyle = g; ctx.fillRect(x - 80, 386, 160, 2.2);
    if (extra) {
      ctx.font = '600 20px "JetBrains Mono"'; setLS(ctx, 2.2);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(192,214,255,0.62)';
      ctx.fillText(extra, 938, 414);
      setLS(ctx, 0);
    }
  }

  function drawLive(t, energy) {
    drawGlassPanel(ctx, 64, 384, 896, 728, 38, th.a, 1);
    drawHeaderOfPanel(t, '● LIVE');
    const cx = 512, cy = 652;
    // soft core glow
    let g = ctx.createRadialGradient(cx, cy, 34, cx, cy, 300);
    g.addColorStop(0, rgba(th.a, 0.34)); g.addColorStop(0.42, 'rgba(100,110,255,0.14)'); g.addColorStop(1, 'rgba(10,16,50,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 300, 0, Math.PI * 2); ctx.fill();

    // concentric breathing rings
    for (let k = 0; k < 3; k++) {
      const rr0 = 126 + k * 23 + 9 * Math.sin(t * 2.6 - k * 0.9);
      ctx.beginPath(); ctx.arc(cx, cy, rr0, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(k % 2 === 0 ? th.a : th.c, 0.26 - k * 0.055 + 0.08 * energy);
      ctx.lineWidth = 2.4; ctx.stroke();
    }

    // radial waveform around the orb
    const N = 54;
    ctx.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const ang = (i / N) * Math.PI * 2 - Math.PI / 2;
      const wob = 0.5 + 0.5 * Math.sin(ang * 3 + t * 2.2 + i * 0.45);
      const wob2 = Math.abs(Math.sin(ang * 7 - t * 3.1 + i * 0.17));
      const amp = clamp(0.20 + 0.62 * energy + 0.28 * wob * wob2, 0.08, 1.0);
      const r0 = 148;
      const r1 = r0 + 14 + amp * 62;
      const x0 = cx + Math.cos(ang) * r0, y0 = cy + Math.sin(ang) * r0;
      const x1 = cx + Math.cos(ang) * r1, y1 = cy + Math.sin(ang) * r1;
      const mixv = 0.5 + 0.5 * Math.sin(ang * 1.0 + 0.6 + t * 0.25);
      const c1 = mixv < 0.5 ? [88, 196, 255] : [150, 122, 255];
      const c2 = mixv < 0.5 ? [150, 122, 255] : [255, 105, 214];
      const cc = c1.map((v, j) => Math.round(lerp(v, c2[j], mixv * 2 % 1)));
      ctx.strokeStyle = `rgba(${cc[0]},${cc[1]},${cc[2]},${0.62 + 0.3 * amp})`;
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }

    // orb with radial gradient + inner ring
    g = ctx.createRadialGradient(cx - 34, cy - 42, 6, cx, cy, 116);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.16, '#c8efff'); g.addColorStop(0.46, '#4f95ff');
    g.addColorStop(0.78, '#4235d8'); g.addColorStop(1, '#150c4e');
    ctx.beginPath(); ctx.arc(cx, cy, 114, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.48)'; ctx.lineWidth = 4; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 95, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2; ctx.stroke();
    // mic glyph
    ctx.save(); ctx.shadowColor = 'rgba(10,20,80,0.6)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
    drawIcon(ctx, 'mic', cx, cy, 102, '#ffffff', 10.5);
    ctx.restore();

    // three live feature chips
    const fWords = [13, 14, 15];
    const labels = ['VOICE', 'CAMERA', 'SCREEN'];
    const icons = ['mic', 'camera', 'monitor'];
    const y = 950, h = 100, w = 268, gap = 22, x0 = 88;
    for (let k = 0; k < 3; k++) {
      const x = x0 + k * (w + gap);
      const ts = words[fWords[k]].start - 0.06;
      const on = smoothstep(ts, ts + 0.24, t);
      rr(ctx, x, y, w, h, 28);
      const cg = ctx.createLinearGradient(x, y, x + w, y + h);
      cg.addColorStop(0, `rgba(${k === 1 ? '150,120,255' : '50,120,255'},${0.10 + 0.25 * on})`);
      cg.addColorStop(1, `rgba(${k === 2 ? '255,105,214' : '90,190,255'},${0.07 + 0.20 * on})`);
      ctx.fillStyle = cg; ctx.fill();
      drawGradientStrokeRR(ctx, x, y, w, h, 28, [th.a, k === 1 ? '#ff6bcf' : '#b4c8ff'], 1.8, 0.22 + 0.58 * on);
      // icon disc
      ctx.beginPath(); ctx.arc(x + 54, y + h / 2, 30, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(110,150,255,${0.14 + 0.28 * on})`; ctx.fill();
      drawIcon(ctx, icons[k], x + 54, y + h / 2, 38, `rgba(${Math.round(190 + 55 * on)},${Math.round(215 + 30 * on)},255,${0.55 + 0.45 * on})`, 4.4);
      // label
      ctx.font = '600 26px "JetBrains Mono"'; setLS(ctx, 1.6);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const lx = x + 96;
      const lw = ctx.measureText(labels[k]).width;
      ctx.fillStyle = `rgba(${Math.round(205 + 45 * on)},${Math.round(220 + 25 * on)},255,${0.52 + 0.46 * on})`;
      ctx.fillText(labels[k], lx, y + h / 2 + 2);
      if (lw > 120) { /* no-op, keeps glyph metrics warm */ }
      // small lit pip
      ctx.beginPath(); ctx.arc(x + w - 28, y + 26, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = on > 0.2 ? th.a : 'rgba(180,200,255,0.20)';
      if (on > 0.2) { ctx.shadowColor = th.a; ctx.shadowBlur = 12 * on; ctx.fill(); ctx.shadowBlur = 0; } else ctx.fill();
      // underline progress
      ctx.fillStyle = rgba(th.a, 0.70 * on);
      ctx.fillRect(lx, y + h - 16, Math.min(lw, 128) * on, 3.5);
    }
    setLS(ctx, 0);
  }

  function drawContext(t, energy) {
    drawGlassPanel(ctx, 64, 384, 896, 728, 38, th.a, 1);
    drawHeaderOfPanel(t, 'LIVE INDEX');
    const local = t - heroTimes[1];
    const k = clamp((local - 0.02) / 1.25);
    const ek = easeOutCubic(k);
    const tokens = k >= 0.999 ? 1000000 : Math.floor(1000000 * ek);
    const counter = formatNumber(tokens) + (k >= 0.985 ? '+' : '');

    // label + counter
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = '600 21px "JetBrains Mono"'; setLS(ctx, 2.8);
    ctx.fillStyle = 'rgba(180,204,250,0.68)';
    ctx.fillText('TOKENS IN CONTEXT', 90, 442);
    ctx.font = '700 78px "JetBrains Mono"'; setLS(ctx, -2);
    const cg = ctx.createLinearGradient(88, 466, 620, 534);
    cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.48, '#a4e2ff'); cg.addColorStop(1, '#c9a2ff');
    ctx.fillStyle = cg;
    ctx.shadowColor = rgba(th.a, 0.75); ctx.shadowBlur = 22;
    ctx.fillText(counter, 86, 528);
    ctx.shadowBlur = 0;

    // right badge
    rr(ctx, 740, 424, 198, 50, 25);
    ctx.fillStyle = 'rgba(8,13,34,0.7)'; ctx.fill();
    drawGradientStrokeRR(ctx, 740, 424, 198, 50, 25, [th.a, '#ff6bcf'], 1.6, 0.62);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '600 21px "JetBrains Mono"'; setLS(ctx, 2.2);
    ctx.fillStyle = '#dceaff'; ctx.fillText('1M+ WINDOW', 839, 450);

    // progress bar with moving highlight
    const bx = 88, by = 552, bw = 848, bh = 14;
    rr(ctx, bx, by, bw, bh, 7); ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fill();
    if (ek > 0.005) {
      rr(ctx, bx, by, Math.max(16, bw * ek), bh, 7);
      const bg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      bg.addColorStop(0, '#4bc0ff'); bg.addColorStop(0.52, '#8b7bff'); bg.addColorStop(1, '#ff6ad3');
      ctx.fillStyle = bg; ctx.shadowColor = th.a; ctx.shadowBlur = 16; ctx.fill(); ctx.shadowBlur = 0;
      // leading spark
      const lx = bx + Math.max(16, bw * ek);
      ctx.beginPath(); ctx.arc(lx, by + bh / 2, 7, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.shadowColor = '#bfe6ff'; ctx.shadowBlur = 18; ctx.fill(); ctx.shadowBlur = 0;
      ctx.beginPath(); ctx.arc(lx, by + bh / 2, 14, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fill();
    }

    // file rows
    const files = [
      ['code', 'monorepo/', '412k'],
      ['doc', 'spec-v3.pdf', '208k'],
      ['code', 'server.ts', '156k'],
      ['folder', 'design-system/', '124k'],
      ['doc', 'research-notes.md', '100k'],
    ];
    const thresholds = [0.04, 0.21, 0.39, 0.58, 0.78];
    const ry0 = 596, rh = 64, rgap = 12, rx = 88, rw = 848;
    for (let i = 0; i < files.length; i++) {
      const y = ry0 + i * (rh + rgap);
      const lit = smoothstep(thresholds[i] - 0.05, thresholds[i] + 0.14, ek);
      rr(ctx, rx, y, rw, rh, 20);
      ctx.fillStyle = `rgba(14,24,58,${0.50 + 0.30 * lit})`; ctx.fill();
      drawGradientStrokeRR(ctx, rx, y, rw, rh, 20, [th.a, '#a7b8ff'], 1.6, 0.10 + 0.30 * lit);
      // icon disc
      ctx.beginPath(); ctx.arc(rx + 36, y + rh / 2, 20, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(100,140,255,${0.12 + 0.24 * lit})`; ctx.fill();
      const [kind, name, count] = files[i];
      drawIcon(ctx, kind, rx + 36, y + rh / 2, 28, `rgba(${Math.round(170 + 70 * lit)},${Math.round(205 + 40 * lit)},255,${0.55 + 0.42 * lit})`, 3.4);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.font = '500 25px "JetBrains Mono"'; setLS(ctx, 0.5);
      ctx.fillStyle = `rgba(232,240,255,${0.52 + 0.45 * lit})`;
      ctx.fillText(name, rx + 72, y + rh / 2 + 2);
      ctx.textAlign = 'right'; ctx.font = '600 21px "JetBrains Mono"';
      ctx.fillStyle = `rgba(176,204,255,${0.36 + 0.5 * lit})`;
      ctx.fillText(count, rx + rw - 74, y + rh / 2 + 2);
      // status ring/check
      const sx = rx + rw - 34, sy = y + rh / 2;
      if (lit > 0.6) {
        const a = smoothstep(0.6, 0.95, lit);
        ctx.beginPath(); ctx.arc(sx, sy, 13, 0, Math.PI * 2); ctx.fillStyle = rgba(th.a, 0.92 * a); ctx.fill();
        drawIcon(ctx, 'check', sx, sy, 22, '#071027', 4.4);
      } else {
        ctx.beginPath(); ctx.arc(sx, sy, 12, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(170,195,255,0.26)'; ctx.lineWidth = 2.2; ctx.stroke();
      }
      // loading micro-bar
      const mbw = 108 * lit;
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; rr(ctx, rx + rw - 198, y + rh - 14, 108, 3.5, 2); ctx.fill();
      if (lit > 0.01) { ctx.fillStyle = rgba(th.a, 0.65); rr(ctx, rx + rw - 198, y + rh - 14, mbw, 3.5, 2); ctx.fill(); }
    }
    // scanning line over file stack
    const scan = mod(t * 0.42 + 0.18, 1);
    const sy = ry0 + scan * (5 * (rh + rgap) - rgap);
    const sg = ctx.createLinearGradient(rx, sy - 18, rx, sy + 18);
    sg.addColorStop(0, 'rgba(110,190,255,0)'); sg.addColorStop(0.5, 'rgba(130,205,255,0.22)'); sg.addColorStop(1, 'rgba(110,190,255,0)');
    ctx.fillStyle = sg; ctx.fillRect(rx + 8, sy - 18, rw - 16, 36);

    // bottom type chips
    const chips = ['CODEBASE', 'PDF', 'DOCS', 'CHATS'];
    const cy = 1002, ch = 66, cw = 200, cgap = 16, cx0 = 88;
    for (let i = 0; i < 4; i++) {
      const x = cx0 + i * (cw + cgap);
      const on = smoothstep(0.12 + i * 0.17, 0.28 + i * 0.17, ek);
      rr(ctx, x, cy, cw, ch, 24);
      ctx.fillStyle = `rgba(52,72,150,${0.10 + 0.24 * on})`; ctx.fill();
      drawGradientStrokeRR(ctx, x, cy, cw, ch, 24, i % 2 === 0 ? [th.a, '#b9ccff'] : ['#9a8cff', th.c], 1.5, 0.20 + 0.5 * on);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '600 23px "JetBrains Mono"'; setLS(ctx, 1.8);
      ctx.fillStyle = `rgba(224,236,255,${0.45 + 0.52 * on})`;
      ctx.fillText(chips[i], x + cw / 2, cy + ch / 2 + 2);
    }
    setLS(ctx, 0);
  }

  function drawWorkspace(t, energy) {
    drawGlassPanel(ctx, 64, 384, 896, 728, 38, th.a, 1);
    drawHeaderOfPanel(t, '4 APPS CONNECTED');
    const local = t - heroTimes[2];
    const tiles = [
      { icon: 'doc', name: 'Docs', sub: 'Draft & edit', col: '#58b8ff' },
      { icon: 'mail', name: 'Gmail', sub: 'Summarize & reply', col: '#ff80d8' },
      { icon: 'calendar', name: 'Calendar', sub: 'Schedule instantly', col: '#ffc66c' },
      { icon: 'folder', name: 'Drive', sub: 'Find any file', col: '#8c8cff' },
    ];
    const tw = 412, tht = 226, gap = 24, x0 = 88, y0 = 440;
    for (let i = 0; i < 4; i++) {
      const x = x0 + (i % 2) * (tw + gap);
      const y = y0 + Math.floor(i / 2) * (tht + 22);
      const ti = tiles[i];
      const phase = mod(t * 0.82 - i * 0.15, 1.0);
      const pulse = Math.exp(-Math.pow((phase - 0.18) / 0.12, 2));
      const lit = 0.40 + 0.60 * pulse;
      rr(ctx, x, y, tw, tht, 28);
      let g = ctx.createLinearGradient(x, y, x + tw, y + tht);
      g.addColorStop(0, `rgba(22,36,82,${0.72 + 0.10 * lit})`); g.addColorStop(1, 'rgba(8,14,38,0.86)');
      ctx.fillStyle = g; ctx.fill();
      g = ctx.createRadialGradient(x + 62, y + 64, 4, x + 62, y + 64, 190);
      g.addColorStop(0, rgba(ti.col, 0.26 + 0.14 * lit)); g.addColorStop(1, rgba(ti.col, 0));
      ctx.fillStyle = g; ctx.fill();
      drawGradientStrokeRR(ctx, x, y, tw, tht, 28, [ti.col, '#b9c8ff'], 1.8, 0.26 + 0.50 * lit);
      // icon disc
      ctx.beginPath(); ctx.arc(x + 70, y + 76, 42, 0, Math.PI * 2);
      ctx.fillStyle = rgba(ti.col, 0.16 + 0.16 * lit); ctx.fill();
      ctx.strokeStyle = rgba(ti.col, 0.45 + 0.35 * lit); ctx.lineWidth = 2.2; ctx.stroke();
      drawIcon(ctx, ti.icon, x + 70, y + 76, 52, '#f3f8ff', 5.2);
      // title + sub
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.font = '700 42px "Space Grotesk"'; setLS(ctx, -0.6);
      ctx.fillStyle = '#f8fbff';
      ctx.fillText(ti.name, x + 132, y + 76);
      ctx.font = '500 21px "JetBrains Mono"'; setLS(ctx, 0.4);
      ctx.fillStyle = 'rgba(184,206,250,0.66)';
      ctx.fillText(ti.sub, x + 132, y + 114);
      // bottom status row
      ctx.font = '600 20px "JetBrains Mono"'; setLS(ctx, 2.2);
      ctx.fillStyle = rgba(ti.col, 0.70 + 0.28 * lit);
      ctx.fillText(pulse > 0.35 ? 'GEMINI ACTIVE' : 'CONNECTED', x + 34, y + tht - 34);
      // sparkline/progress bars
      const bw2 = 120, bx2 = x + tw - 34 - bw2, by2 = y + tht - 44;
      ctx.fillStyle = 'rgba(255,255,255,0.10)'; rr(ctx, bx2, by2, bw2, 6, 3); ctx.fill();
      ctx.fillStyle = rgba(ti.col, 0.72 + 0.2 * lit); rr(ctx, bx2, by2, bw2 * (0.35 + 0.65 * pulse), 6, 3); ctx.fill();
      // check badge
      const bcx = x + tw - 42, bcy = y + 42;
      const chk = smoothstep(0.25, 0.8, pulse);
      ctx.beginPath(); ctx.arc(bcx, bcy, 15, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(12,20,48,0.80)`; ctx.fill();
      ctx.strokeStyle = rgba(ti.col, 0.45 + 0.45 * chk); ctx.lineWidth = 2; ctx.stroke();
      if (chk > 0.1) drawIcon(ctx, 'check', bcx, bcy, 25, rgba(ti.col, 0.5 + 0.5 * chk), 4.2);
    }

    // "Ask Gemini" prompt bar
    const px = 88, py = 932, pw = 848, ph = 148;
    rr(ctx, px, py, pw, ph, 40);
    let pg = ctx.createLinearGradient(px, py, px + pw, py + ph);
    pg.addColorStop(0, 'rgba(24,38,92,0.92)'); pg.addColorStop(0.6, 'rgba(12,20,54,0.94)'); pg.addColorStop(1, 'rgba(8,12,34,0.95)');
    ctx.fillStyle = pg; ctx.fill();
    drawGradientStrokeRR(ctx, px, py, pw, ph, 40, [th.a, '#a18cff', th.c], 2.6, 0.86);
    // sparkle orb
    const ox = px + 66, oy = py + ph / 2;
    let og = ctx.createLinearGradient(ox - 36, oy - 36, ox + 36, oy + 36);
    og.addColorStop(0, '#64c7ff'); og.addColorStop(0.5, '#8d80ff'); og.addColorStop(1, '#ff72d5');
    ctx.beginPath(); ctx.arc(ox, oy, 38, 0, Math.PI * 2); ctx.fillStyle = og; ctx.shadowColor = '#8c9cff'; ctx.shadowBlur = 22; ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff'; sparklePath(ctx, ox, oy, 21, 2.7); ctx.fill();
    // two text lines
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = '700 35px "Space Grotesk"'; setLS(ctx, -0.4);
    ctx.fillStyle = '#f8fbff';
    ctx.fillText('Ask Gemini', px + 126, py + 62);
    const prompt = 'summarize Docs + draft reply in Gmail';
    const typed = Math.floor(clamp(mod(t * 0.34 + 0.15, 1.0) * 1.15) * prompt.length);
    ctx.font = '500 23px "JetBrains Mono"'; setLS(ctx, 0);
    ctx.fillStyle = 'rgba(195,217,255,0.82)';
    const shown = prompt.slice(0, Math.min(prompt.length, typed));
    ctx.fillText(shown + (Math.floor(t * 2.2) % 2 === 0 ? '▍' : ''), px + 126, py + 100);
    // send button
    const sx = px + pw - 62, sy = py + ph / 2;
    let sgr = ctx.createLinearGradient(sx - 38, sy - 38, sx + 38, sy + 38);
    sgr.addColorStop(0, th.a); sgr.addColorStop(1, th.c);
    ctx.beginPath(); ctx.arc(sx, sy, 38, 0, Math.PI * 2); ctx.fillStyle = sgr; ctx.shadowColor = th.a; ctx.shadowBlur = 20; ctx.fill(); ctx.shadowBlur = 0;
    drawIcon(ctx, 'arrowUp', sx, sy, 36, '#071027', 5.2);
    setLS(ctx, 0);
  }

  const drawers = [drawLive, drawContext, drawWorkspace];
  let lastQ = -1;

  function draw(t, energy) {
    const q = Math.round(t * 30);
    if (q === lastQ) return;
    lastQ = q;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, OVERLAY_W, OVERLAY_H);
    ctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    drawers[index](t, energy);
    texture.needsUpdate = true;
  }

  return { canvas: cv, ctx, texture, draw, reset() { lastQ = -1; } };
}

// silence unused import warning while keeping helper available for future cards
void roundRectPath;
