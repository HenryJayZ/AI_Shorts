import { canvasTexture } from './textures.js';
import { mulberry32, mod } from './utils.js';
import { sparklePath, rr, drawIcon } from './canvas-icons.js';

export const NANO_SPARKS = [
  [262, 258, 22], [812, 472, 28], [666, 574, 18], [336, 560, 16],
  [758, 812, 24], [196, 792, 18], [866, 204, 16], [128, 378, 14],
];

export function makeNanoImageCanvas() {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const ctx = cv.getContext('2d');
  const rnd = mulberry32(777);
  const HORIZON = 676;

  // ----- sky -----
  let g = ctx.createLinearGradient(0, 0, 0, HORIZON);
  g.addColorStop(0.0, '#050818');
  g.addColorStop(0.28, '#111750');
  g.addColorStop(0.52, '#452a8f');
  g.addColorStop(0.74, '#c64c95');
  g.addColorStop(0.90, '#ff7b83');
  g.addColorStop(1.0, '#ffbd6b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, HORIZON);

  // stars
  for (let i = 0; i < 170; i++) {
    const x = rnd() * S, y = rnd() * (HORIZON - 200);
    const a = (0.25 + rnd() * 0.55) * (1 - y / HORIZON);
    const r = 0.7 + rnd() * 1.6;
    ctx.fillStyle = `rgba(220,235,255,${a})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  // giant soft sun halo
  let rg = ctx.createRadialGradient(520, 640, 20, 520, 640, 470);
  rg.addColorStop(0, 'rgba(255,214,160,0.85)');
  rg.addColorStop(0.24, 'rgba(255,148,140,0.42)');
  rg.addColorStop(0.58, 'rgba(190,86,190,0.16)');
  rg.addColorStop(1, 'rgba(60,40,150,0)');
  ctx.fillStyle = rg; ctx.fillRect(0, 100, S, HORIZON + 200);

  // sun disc
  g = ctx.createLinearGradient(0, 560, 0, 690);
  g.addColorStop(0, '#fff2cc'); g.addColorStop(0.5, '#ffbd7a'); g.addColorStop(1, '#ff6f85');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(520, 646, 142, 0, Math.PI * 2); ctx.fill();
  // retro sun bands
  ctx.fillStyle = 'rgba(255,125,130,0.85)';
  for (let i = 0; i < 4; i++) ctx.fillRect(390, 606 + i * 18, 260, 4 + i * 1.5);

  // distant mountain silhouettes
  ctx.fillStyle = '#1b1450';
  ctx.beginPath();
  ctx.moveTo(0, HORIZON);
  ctx.lineTo(0, 596); ctx.lineTo(92, 540); ctx.lineTo(168, 588); ctx.lineTo(250, 536);
  ctx.lineTo(320, 602); ctx.lineTo(382, 636); ctx.lineTo(420, HORIZON); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#23155a';
  ctx.beginPath();
  ctx.moveTo(S, HORIZON);
  ctx.lineTo(S, 578); ctx.lineTo(934, 520); ctx.lineTo(858, 588); ctx.lineTo(782, 554);
  ctx.lineTo(704, 618); ctx.lineTo(640, 646); ctx.lineTo(606, HORIZON); ctx.closePath(); ctx.fill();
  // rim light on mountains
  ctx.strokeStyle = 'rgba(255,160,160,0.30)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, 596); ctx.lineTo(92, 540); ctx.lineTo(168, 588); ctx.lineTo(250, 536); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(S, 578); ctx.lineTo(934, 520); ctx.lineTo(858, 588); ctx.stroke();

  // ----- ocean -----
  g = ctx.createLinearGradient(0, HORIZON, 0, S);
  g.addColorStop(0, '#4a2b82'); g.addColorStop(0.22, '#241d63'); g.addColorStop(0.62, '#0b0f36'); g.addColorStop(1, '#04071a');
  ctx.fillStyle = g; ctx.fillRect(0, HORIZON, S, S - HORIZON);
  // horizon glow line
  g = ctx.createLinearGradient(0, HORIZON - 10, 0, HORIZON + 14);
  g.addColorStop(0, 'rgba(255,190,140,0)'); g.addColorStop(0.5, 'rgba(255,220,180,0.75)'); g.addColorStop(1, 'rgba(255,140,150,0)');
  ctx.fillStyle = g; ctx.fillRect(0, HORIZON - 10, S, 24);

  // sun reflection streaks
  for (let i = 0; i < 26; i++) {
    const p = i / 25;
    const y = HORIZON + 14 + p * p * 310;
    const w = 220 * (1 - p * 0.55) * (0.7 + rnd() * 0.6);
    const h = 5 + p * 11;
    const x = 520 + (rnd() - 0.5) * 70 * (1 + p * 2);
    const col = i % 3 === 0 ? '112,220,255' : (i % 3 === 1 ? '255,150,210' : '255,200,120');
    const grd = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    grd.addColorStop(0, `rgba(${col},0)`); grd.addColorStop(0.5, `rgba(${col},${0.50 - p * 0.28})`); grd.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = grd;
    rr(ctx, x - w / 2, y, w, h, h / 2); ctx.fill();
  }
  // cyan water ripples
  for (let i = 0; i < 40; i++) {
    const y = HORIZON + 24 + rnd() * 300;
    const x = rnd() * S;
    const w = 40 + rnd() * 180;
    ctx.strokeStyle = `rgba(100,200,255,${0.05 + rnd() * 0.10})`;
    ctx.lineWidth = 1.5 + rnd() * 1.6;
    ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.quadraticCurveTo(x, y - 2, x + w / 2, y); ctx.stroke();
  }

  // ----- hero banana (procedural vector art) -----
  ctx.save();
  ctx.translate(512, 318);
  ctx.rotate(-0.24);
  ctx.shadowColor = 'rgba(255,205,80,0.72)'; ctx.shadowBlur = 52; ctx.shadowOffsetY = 14;

  const banana = () => {
    ctx.beginPath();
    ctx.moveTo(-302, 68);
    ctx.bezierCurveTo(-188, -132, 132, -172, 316, -38);
    ctx.bezierCurveTo(146, -88, -98, -42, -268, 120);
    ctx.quadraticCurveTo(-308, 112, -302, 68);
    ctx.closePath();
  };
  banana();
  g = ctx.createLinearGradient(-260, -110, 260, 130);
  g.addColorStop(0.0, '#fff39a'); g.addColorStop(0.30, '#ffe05a'); g.addColorStop(0.65, '#ffc233'); g.addColorStop(1.0, '#ff9220');
  ctx.fillStyle = g; ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(110,58,10,0.42)'; ctx.stroke();

  // inner shading along lower curve
  ctx.save();
  banana(); ctx.clip();
  ctx.strokeStyle = 'rgba(150,72,12,0.30)'; ctx.lineWidth = 52; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-262, 114); ctx.bezierCurveTo(-86, -36, 148, -84, 300, -42); ctx.stroke();
  // bright highlight ridge
  ctx.strokeStyle = 'rgba(255,255,255,0.72)'; ctx.lineWidth = 18; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-226, 20); ctx.bezierCurveTo(-86, -102, 108, -120, 226, -68); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.90)'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(-196, 2); ctx.bezierCurveTo(-70, -96, 100, -112, 200, -72); ctx.stroke();
  // warm bounce near bottom edge
  ctx.strokeStyle = 'rgba(255,140,40,0.36)'; ctx.lineWidth = 22;
  ctx.beginPath(); ctx.moveTo(-238, 98); ctx.bezierCurveTo(-82, -14, 132, -56, 286, -38); ctx.stroke();
  // tiny speckles
  ctx.fillStyle = 'rgba(120,64,14,0.22)';
  for (let i = 0; i < 22; i++) {
    const sx = -220 + rnd() * 440, sy = -90 + rnd() * 170;
    ctx.beginPath(); ctx.ellipse(sx, sy, 2 + rnd() * 3, 1.2 + rnd() * 1.6, rnd() * 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  // brown stem tips
  ctx.save();
  ctx.translate(-301, 94); ctx.rotate(0.45);
  ctx.fillStyle = '#5a3115'; ctx.beginPath(); ctx.ellipse(0, 0, 21, 12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,190,110,0.35)'; ctx.beginPath(); ctx.ellipse(-4, -3, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(319, -38); ctx.rotate(-0.65);
  ctx.fillStyle = '#5a3115'; ctx.beginPath(); ctx.ellipse(0, 0, 19, 11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,190,110,0.35)'; ctx.beginPath(); ctx.ellipse(-3, -3, 8, 3.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.restore();

  // ----- floating prism triangles -----
  const prisms = [
    { x: 838, y: 308, s: 60, rot: 0.25, cols: ['#63c9ff', '#a383ff', '#ff79d2'] },
    { x: 186, y: 480, s: 52, rot: -0.32, cols: ['#ffd27a', '#ff7fae', '#8b8cff'] },
    { x: 710, y: 808, s: 48, rot: 0.62, cols: ['#70d7ff', '#8d8cff', '#ffd37e'] },
  ];
  for (const pr of prisms) {
    ctx.save(); ctx.translate(pr.x, pr.y); ctx.rotate(pr.rot);
    const pg = ctx.createLinearGradient(-pr.s, -pr.s, pr.s, pr.s);
    pg.addColorStop(0, pr.cols[0]); pg.addColorStop(0.5, pr.cols[1]); pg.addColorStop(1, pr.cols[2]);
    ctx.fillStyle = pg; ctx.globalAlpha = 0.30;
    ctx.beginPath(); ctx.moveTo(0, -pr.s); ctx.lineTo(pr.s * 0.9, pr.s * 0.72); ctx.lineTo(-pr.s * 0.9, pr.s * 0.72); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.90;
    ctx.strokeStyle = pg; ctx.lineWidth = 3.5; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.restore();
  }

  // ----- static sparkles -----
  ctx.save();
  for (const [x, y, r] of NANO_SPARKS) {
    ctx.shadowColor = '#ffe6a8'; ctx.shadowBlur = 18;
    ctx.fillStyle = 'rgba(255,248,224,0.70)';
    sparklePath(ctx, x, y, r * 0.85, 2.8); ctx.fill();
  }
  ctx.restore();

  // ----- baked UI chips -----
  rr(ctx, 44, 44, 336, 54, 27);
  ctx.fillStyle = 'rgba(5,9,26,0.66)'; ctx.fill();
  ctx.strokeStyle = 'rgba(180,205,255,0.34)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#8fd4ff'; sparklePath(ctx, 74, 71, 13, 2.7); ctx.fill();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.font = '600 22px "JetBrains Mono"';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2.2px';
  ctx.fillStyle = 'rgba(235,244,255,0.94)';
  ctx.fillText('NANO BANANA · 1024²', 98, 73);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  // top-right round spark badge
  rr(ctx, 926, 44, 54, 54, 27); ctx.fillStyle = 'rgba(5,9,26,0.62)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,160,0.42)'; ctx.stroke();
  ctx.fillStyle = '#ffd98d'; sparklePath(ctx, 953, 71, 15, 2.7); ctx.fill();

  // bottom prompt bar
  rr(ctx, 44, 916, 936, 68, 34);
  ctx.fillStyle = 'rgba(4,7,22,0.76)'; ctx.fill();
  ctx.strokeStyle = 'rgba(170,200,255,0.26)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#b49aff'; sparklePath(ctx, 82, 950, 13, 2.7); ctx.fill();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.font = '500 25px "JetBrains Mono"';
  if ('letterSpacing' in ctx) ctx.letterSpacing = '-0.3px';
  ctx.fillStyle = 'rgba(226,238,255,0.92)';
  ctx.fillText('"a neon banana at golden hour, cinematic"', 110, 952);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

  // gentle vignette
  rg = ctx.createRadialGradient(512, 512, 300, 512, 512, 760);
  rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, 'rgba(2,3,14,0.55)');
  ctx.fillStyle = rg; ctx.fillRect(0, 0, S, S);

  return cv;
}

export function createNanoOverlay() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 512;
  const ctx = cv.getContext('2d');
  const texture = canvasTexture(cv, { mipmaps: false });
  let lastQ = -1;

  function draw(t) {
    const q = Math.round(t * 30);
    if (q === lastQ) return;
    lastQ = q;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, 512, 512);
    ctx.setTransform(0.5, 0, 0, 0.5, 0, 0);

    // diagonal light sweep across the generated image
    const sweep = mod(t * 0.48 + 0.12, 1.0);
    const x = -320 + sweep * 1660;
    ctx.save();
    ctx.transform(1, 0, -0.35, 1, 0, 0);
    let g = ctx.createLinearGradient(x - 190, 0, x + 190, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.42, 'rgba(190,225,255,0.045)');
    g.addColorStop(0.50, 'rgba(255,255,255,0.105)');
    g.addColorStop(0.58, 'rgba(255,220,190,0.05)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 190, -100, 380, 1300);
    ctx.restore();

    // twinkling prism sparkles
    ctx.save();
    for (let i = 0; i < NANO_SPARKS.length; i++) {
      const [sx, sy, sr] = NANO_SPARKS[i];
      const tw = Math.pow(0.5 + 0.5 * Math.sin(t * 3.2 + i * 1.37), 5);
      const r = sr * (0.5 + 0.95 * tw);
      const alpha = 0.12 + 0.88 * tw;
      ctx.shadowColor = i % 2 === 0 ? '#fff1c4' : '#8fdcff';
      ctx.shadowBlur = 22 * tw + 4;
      ctx.fillStyle = i % 2 === 0 ? `rgba(255,250,232,${alpha})` : `rgba(204,236,255,${alpha})`;
      sparklePath(ctx, sx, sy, r, 2.75); ctx.fill();
    }
    ctx.restore();

    // tiny floating bokeh orbs to make the image feel alive
    for (let i = 0; i < 7; i++) {
      const px = 160 + ((i * 173) % 720);
      const py = 230 + ((i * 127) % 620) - mod(t * (10 + i * 2), 80);
      const a = 0.10 + 0.16 * (0.5 + 0.5 * Math.sin(t * 1.7 + i));
      ctx.beginPath(); ctx.arc(px, py, 4 + (i % 3) * 3, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,230,180,${a})`; ctx.fill();
    }
    texture.needsUpdate = true;
  }

  return { canvas: cv, ctx, texture, draw };
}
