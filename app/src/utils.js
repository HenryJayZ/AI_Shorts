import * as THREE from 'three';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => clamp((x - a) / (b - a));
export const mix = lerp;

export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const smootherstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
export const easeInCubic = (x) => Math.pow(clamp(x), 3);
export const easeOutCubic = (x) => 1 - Math.pow(1 - clamp(x), 3);
export const easeInOutCubic = (x) => {
  x = clamp(x);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
export const easeInOutQuint = (x) => {
  x = clamp(x);
  return x < 0.5 ? 16 * x ** 5 : 1 - Math.pow(-2 * x + 2, 5) / 2;
};
export const easeOutExpo = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(x)));
export const easeOutBack = (x, s = 1.70158) => {
  x = clamp(x);
  return 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2);
};
/** Under-damped step response: 0 -> 1 with overshoot. */
export const springStep = (dt, freq = 12, damp = 6.5) => {
  if (dt <= 0) return 0;
  return 1 - Math.exp(-damp * dt) * Math.cos(freq * dt);
};
export const gauss = (x, sigma) => Math.exp(-(x * x) / (2 * sigma * sigma));
export const mod = (x, m) => ((x % m) + m) % m;

/** Deterministic PRNG so every frame / run is identical. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function particleRand(seed) {
  const r = mulberry32(seed);
  return {
    next: r,
    range: (a, b) => a + (b - a) * r(),
    sym: (a = 1) => (r() * 2 - 1) * a,
  };
}

export function hexToLinear(hex) {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

/** Rounded rectangle THREE.Shape centered on (0,0). */
export function roundedRectShape(w, h, r, segments = 8) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  if (s.curves.length && s.curves[s.curves.length - 1].type === 'LineCurve') {
    // keep shape closed naturally
  }
  return s;
}

/** 4-point concave astroid Gemini sparkle shape. */
export function geminiStarShape(radius = 1, points = 180) {
  const s = new THREE.Shape();
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    // blend pure astroid (sharp cusps) with a slight superellipse shoulder
    let x = radius * Math.sign(c) * Math.pow(Math.abs(c), 2.72);
    let y = radius * Math.sign(sn) * Math.pow(Math.abs(sn), 2.72);
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

/**
 * Non-uniform Catmull-Rom camera key track.
 * keys: [{ t, pos: Vector3, look: Vector3, roll?: number }]
 */
export class PoseTrack {
  constructor(keys, tension = 0.9) {
    this.keys = keys;
    this.tension = tension;
    this.n = keys.length;
    this.mPos = keys.map((k, i) => this._tangent(i, 'pos'));
    this.mLook = keys.map((k, i) => this._tangent(i, 'look'));
    this.mRoll = keys.map((k, i) => this._tangentScalar(i, 'roll'));
  }

  _tangent(i, prop) {
    const k = this.keys;
    let v;
    if (i === 0) v = k[1][prop].clone().sub(k[0][prop]).divideScalar(k[1].t - k[0].t);
    else if (i === this.n - 1) v = k[i][prop].clone().sub(k[i - 1][prop]).divideScalar(k[i].t - k[i - 1].t);
    else v = k[i + 1][prop].clone().sub(k[i - 1][prop]).divideScalar(k[i + 1].t - k[i - 1].t);
    return v.multiplyScalar(this.tension);
  }

  _tangentScalar(i, prop) {
    const k = this.keys;
    const val = (j) => k[j][prop] || 0;
    if (i === 0) return ((val(1) - val(0)) / (k[1].t - k[0].t)) * this.tension;
    if (i === this.n - 1) return ((val(i) - val(i - 1)) / (k[i].t - k[i - 1].t)) * this.tension;
    return ((val(i + 1) - val(i - 1)) / (k[i + 1].t - k[i - 1].t)) * this.tension;
  }

  sample(t) {
    const k = this.keys;
    const n = this.n;
    if (t <= k[0].t) return { pos: k[0].pos.clone(), look: k[0].look.clone(), roll: k[0].roll || 0 };
    if (t >= k[n - 1].t) return { pos: k[n - 1].pos.clone(), look: k[n - 1].look.clone(), roll: k[n - 1].roll || 0 };
    let i = 0;
    while (i < n - 2 && t >= k[i + 1].t) i++;
    const a = k[i], b = k[i + 1];
    const h = b.t - a.t;
    const s = clamp((t - a.t) / h);
    const s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = s3 - s2;
    const pos = new THREE.Vector3()
      .addScaledVector(a.pos, h00).addScaledVector(this.mPos[i], h10 * h)
      .addScaledVector(b.pos, h01).addScaledVector(this.mPos[i + 1], h11 * h);
    const look = new THREE.Vector3()
      .addScaledVector(a.look, h00).addScaledVector(this.mLook[i], h10 * h)
      .addScaledVector(b.look, h01).addScaledVector(this.mLook[i + 1], h11 * h);
    const roll = (a.roll || 0) * h00 + this.mRoll[i] * h10 * h + (b.roll || 0) * h01 + this.mRoll[i + 1] * h11 * h;
    return { pos, look, roll };
  }
}

/** Canvas helpers shared by all procedural textures. */
export function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

export function fitText(ctx, text, weight, family, startSize, maxWidth, minSize = 20) {
  let size = startSize;
  ctx.font = `${weight} ${size}px "${family}"`;
  while (ctx.measureText(text).width > maxWidth && size > minSize) {
    size -= 1;
    ctx.font = `${weight} ${size}px "${family}"`;
  }
  return size;
}

export function formatNumber(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
