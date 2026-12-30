/** Vector icon library drawn straight to Canvas2D — no icon fonts, no external assets. */
export function drawIcon(ctx, kind, cx, cy, size, color, lw = 5) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const s = size;
  const P = (...v) => v.map((n) => n * s);
  switch (kind) {
    case 'mic': {
      const w = 0.22 * s, h = 0.55 * s, r = w;
      ctx.beginPath();
      ctx.moveTo(-w, -h * 0.38);
      ctx.arc(0, -h * 0.38, w, Math.PI, 0, false);
      ctx.lineTo(w, h * 0.14);
      ctx.arc(0, h * 0.14, w, 0, Math.PI, false);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -0.02 * s, 0.37 * s, 0.12 * Math.PI, 0.88 * Math.PI, false);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0.35 * s); ctx.lineTo(0, 0.5 * s);
      ctx.moveTo(-0.22 * s, 0.5 * s); ctx.lineTo(0.22 * s, 0.5 * s);
      ctx.stroke();
      break;
    }
    case 'camera': {
      const r = 0.12 * s;
      ctx.beginPath();
      ctx.moveTo(-0.48 * s + r, -0.27 * s);
      ctx.lineTo(0.12 * s - r, -0.27 * s);
      ctx.arcTo(0.12 * s, -0.27 * s, 0.12 * s, -0.27 * s + r, r);
      ctx.lineTo(0.12 * s, 0.27 * s - r);
      ctx.arcTo(0.12 * s, 0.27 * s, 0.12 * s - r, 0.27 * s, r);
      ctx.lineTo(-0.48 * s + r, 0.27 * s);
      ctx.arcTo(-0.48 * s, 0.27 * s, -0.48 * s, 0.27 * s - r, r);
      ctx.lineTo(-0.48 * s, -0.27 * s + r);
      ctx.arcTo(-0.48 * s, -0.27 * s, -0.48 * s + r, -0.27 * s, r);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0.17 * s, -0.05 * s);
      ctx.lineTo(0.47 * s, -0.24 * s);
      ctx.lineTo(0.47 * s, 0.24 * s);
      ctx.lineTo(0.17 * s, 0.05 * s);
      ctx.stroke();
      break;
    }
    case 'monitor': {
      ctx.beginPath();
      ctx.roundRect(-0.5 * s, -0.35 * s, s, 0.6 * s, 0.08 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0.25 * s); ctx.lineTo(0, 0.43 * s);
      ctx.moveTo(-0.23 * s, 0.43 * s); ctx.lineTo(0.23 * s, 0.43 * s);
      ctx.stroke();
      // tiny sparkle on screen
      drawIcon(ctx, 'sparkle', 0, -0.06 * s, 0.34 * s, color, lw * 0.8);
      break;
    }
    case 'doc': {
      ctx.beginPath();
      ctx.moveTo(-0.32 * s, -0.47 * s);
      ctx.lineTo(0.08 * s, -0.47 * s);
      ctx.lineTo(0.34 * s, -0.21 * s);
      ctx.lineTo(0.34 * s, 0.47 * s);
      ctx.lineTo(-0.32 * s, 0.47 * s);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0.08 * s, -0.47 * s); ctx.lineTo(0.08 * s, -0.21 * s); ctx.lineTo(0.34 * s, -0.21 * s);
      ctx.moveTo(-0.19 * s, 0.02 * s); ctx.lineTo(0.2 * s, 0.02 * s);
      ctx.moveTo(-0.19 * s, 0.18 * s); ctx.lineTo(0.2 * s, 0.18 * s);
      ctx.moveTo(-0.19 * s, 0.34 * s); ctx.lineTo(0.06 * s, 0.34 * s);
      ctx.stroke();
      break;
    }
    case 'mail': {
      ctx.beginPath();
      ctx.roundRect(-0.47 * s, -0.31 * s, 0.94 * s, 0.64 * s, 0.09 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-0.42 * s, -0.25 * s);
      ctx.lineTo(0, 0.04 * s);
      ctx.lineTo(0.42 * s, -0.25 * s);
      ctx.stroke();
      break;
    }
    case 'calendar': {
      ctx.beginPath();
      ctx.roundRect(-0.43 * s, -0.34 * s, 0.86 * s, 0.8 * s, 0.1 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-0.43 * s, -0.1 * s); ctx.lineTo(0.43 * s, -0.1 * s);
      ctx.moveTo(-0.2 * s, -0.47 * s); ctx.lineTo(-0.2 * s, -0.27 * s);
      ctx.moveTo(0.2 * s, -0.47 * s); ctx.lineTo(0.2 * s, -0.27 * s);
      ctx.stroke();
      for (const dx of [-0.2, 0.2]) for (const dy of [0.13, 0.31]) {
        ctx.beginPath(); ctx.arc(dx * s, dy * s, 0.045 * s, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'folder':
    case 'drive': {
      ctx.beginPath();
      ctx.moveTo(-0.46 * s, -0.3 * s);
      ctx.lineTo(-0.1 * s, -0.3 * s);
      ctx.lineTo(0.02 * s, -0.18 * s);
      ctx.lineTo(0.46 * s, -0.18 * s);
      ctx.lineTo(0.46 * s, 0.32 * s);
      ctx.lineTo(-0.46 * s, 0.32 * s);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-0.46 * s, -0.05 * s); ctx.lineTo(0.46 * s, -0.05 * s);
      ctx.stroke();
      break;
    }
    case 'chat': {
      ctx.beginPath();
      ctx.roundRect(-0.46 * s, -0.37 * s, 0.92 * s, 0.58 * s, 0.19 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-0.15 * s, 0.21 * s);
      ctx.lineTo(-0.22 * s, 0.43 * s);
      ctx.lineTo(0.08 * s, 0.21 * s);
      ctx.stroke();
      for (const dx of [-0.21, 0, 0.21]) {
        ctx.beginPath(); ctx.arc(dx * s, -0.08 * s, 0.052 * s, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'play': {
      ctx.beginPath();
      ctx.roundRect(-0.46 * s, -0.34 * s, 0.92 * s, 0.68 * s, 0.16 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-0.1 * s, -0.2 * s); ctx.lineTo(0.22 * s, 0); ctx.lineTo(-0.1 * s, 0.2 * s);
      ctx.closePath(); ctx.fill();
      break;
    }
    case 'music': {
      ctx.beginPath();
      ctx.ellipse(-0.2 * s, 0.31 * s, 0.14 * s, 0.1 * s, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0.25 * s, 0.21 * s, 0.14 * s, 0.1 * s, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-0.07 * s, 0.28 * s); ctx.lineTo(-0.07 * s, -0.3 * s);
      ctx.lineTo(0.38 * s, -0.4 * s); ctx.lineTo(0.38 * s, 0.18 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-0.07 * s, -0.16 * s); ctx.lineTo(0.38 * s, -0.26 * s);
      ctx.stroke();
      break;
    }
    case 'sparkle': {
      ctx.beginPath();
      const R = 0.5 * s;
      ctx.moveTo(0, -R);
      ctx.bezierCurveTo(0.07 * s, -0.2 * s, 0.2 * s, -0.07 * s, R, 0);
      ctx.bezierCurveTo(0.2 * s, 0.07 * s, 0.07 * s, 0.2 * s, 0, R);
      ctx.bezierCurveTo(-0.07 * s, 0.2 * s, -0.2 * s, 0.07 * s, -R, 0);
      ctx.bezierCurveTo(-0.2 * s, -0.07 * s, -0.07 * s, -0.2 * s, 0, -R);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'check': {
      ctx.beginPath();
      ctx.moveTo(-0.32 * s, 0.0);
      ctx.lineTo(-0.08 * s, 0.25 * s);
      ctx.lineTo(0.36 * s, -0.26 * s);
      ctx.stroke();
      break;
    }
    case 'arrowUp': {
      ctx.beginPath();
      ctx.moveTo(0, 0.38 * s); ctx.lineTo(0, -0.38 * s);
      ctx.moveTo(-0.27 * s, -0.11 * s); ctx.lineTo(0, -0.38 * s); ctx.lineTo(0.27 * s, -0.11 * s);
      ctx.stroke();
      break;
    }
    case 'code': {
      ctx.beginPath();
      ctx.moveTo(-0.2 * s, -0.3 * s); ctx.lineTo(-0.48 * s, 0); ctx.lineTo(-0.2 * s, 0.3 * s);
      ctx.moveTo(0.2 * s, -0.3 * s); ctx.lineTo(0.48 * s, 0); ctx.lineTo(0.2 * s, 0.3 * s);
      ctx.moveTo(0.08 * s, -0.38 * s); ctx.lineTo(-0.08 * s, 0.38 * s);
      ctx.stroke();
      break;
    }
    case 'globe': {
      ctx.beginPath(); ctx.arc(0, 0, 0.44 * s, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 0, 0.2 * s, 0.44 * s, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-0.42 * s, 0); ctx.lineTo(0.42 * s, 0);
      ctx.moveTo(-0.34 * s, -0.22 * s); ctx.lineTo(0.34 * s, -0.22 * s);
      ctx.moveTo(-0.34 * s, 0.22 * s); ctx.lineTo(0.34 * s, 0.22 * s);
      ctx.stroke();
      break;
    }
    default: {
      ctx.beginPath(); ctx.arc(0, 0, 0.35 * s, 0, Math.PI * 2); ctx.stroke();
    }
  }
  ctx.restore();
}

/** 4-point concave sparkle usable as vector path with fill. */
export function sparklePath(ctx, cx, cy, r, pinch = 2.7) {
  ctx.beginPath();
  const N = 72;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    const x = cx + r * Math.sign(c) * Math.pow(Math.abs(c), pinch);
    const y = cy + r * Math.sign(s) * Math.pow(Math.abs(s), pinch);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export function rr(ctx, x, y, w, h, r) {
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
