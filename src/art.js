// Detailed props: sandbags and dugouts. A dugout's artwork is rendered once into its own small
// canvas and cached until its entrance side or damage level changes.
import { CELL } from './config.js';

export const BAG_TONES = ['#a8936b', '#9c8761', '#b19d74', '#8f7b58', '#a38c63'];

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rrPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// One sandbag, centred at x,y. Has a shadow, a lit top, an outline and a tied end.
export function sandbag(ctx, x, y, w, h, rot, tone) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  rrPath(ctx, -w / 2 + 0.35, -h / 2 + 0.55, w, h, h * 0.45);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fill();
  rrPath(ctx, -w / 2, -h / 2, w, h, h * 0.45);
  ctx.fillStyle = tone;
  ctx.fill();
  ctx.fillStyle = 'rgba(40,28,16,0.18)';
  rrPath(ctx, -w / 2, 0, w, h / 2, h * 0.4);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,245,215,0.2)';
  ctx.beginPath(); ctx.ellipse(-w * 0.12, -h * 0.18, w * 0.3, h * 0.2, 0, 0, 6.2832); ctx.fill();
  rrPath(ctx, -w / 2, -h / 2, w, h, h * 0.45);
  ctx.strokeStyle = 'rgba(45,32,20,0.45)';
  ctx.lineWidth = 0.22;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w / 2 - h * 0.45, -h * 0.32); ctx.lineTo(w / 2 - h * 0.45, h * 0.32);
  ctx.strokeStyle = 'rgba(45,32,20,0.5)';
  ctx.lineWidth = 0.25;
  ctx.stroke();
  ctx.restore();
}

const S = 6;  // pixels per world unit in the cached art
const M = 7;  // margin around the footprint, world units

// side: which edge the entrance is on ('n','s','e','w'). dmg: 0 intact, 1 damaged, 2 badly damaged.
export function renderDugout(d, side, dmg) {
  const W = d.w * CELL, H = d.h * CELL;
  const c = document.createElement('canvas');
  c.width = Math.ceil((W + M * 2) * S);
  c.height = Math.ceil((H + M * 2) * S);
  const ctx = c.getContext('2d');
  const r = rng(d.id * 7919 + 13);
  ctx.setTransform(S, 0, 0, S, M * S, M * S);
  ctx.lineCap = 'round';

  // Earth mound piled over the roof, with a soft shadow.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 3 * S;
  ctx.shadowOffsetX = 1.2 * S;
  ctx.shadowOffsetY = 1.8 * S;
  rrPath(ctx, -4, -4, W + 8, H + 8, 7);
  const g = ctx.createRadialGradient(W * 0.4, H * 0.35, 2, W / 2, H / 2, W * 0.75);
  g.addColorStop(0, '#8a7150');
  g.addColorStop(1, '#5d4a33');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
  for (let i = 0; i < 140; i++) {
    const a = r() * 6.2832, rad = r();
    const x = W / 2 + Math.cos(a) * (W / 2 + 3) * rad, y = H / 2 + Math.sin(a) * (H / 2 + 3) * rad;
    ctx.fillStyle = r() < 0.5 ? 'rgba(40,28,16,0.25)' : 'rgba(190,165,120,0.18)';
    ctx.fillRect(x, y, 0.5 + r() * 0.7, 0.5 + r() * 0.7);
  }

  // Everything else is drawn in a frame rotated so the entrance is at the bottom.
  const rot = { s: 0, n: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 }[side] || 0;
  const vertical = side === 'e' || side === 'w';
  const LW = vertical ? H : W, LH = vertical ? W : H;
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(rot);
  ctx.translate(-LW / 2, -LH / 2);

  // Corrugated iron roof sheets.
  const sheets = [[3.2, 3.6, LW / 2 - 3.4, LH - 9.5, -0.03], [LW / 2 + 0.2, 3.2, LW / 2 - 3.4, LH - 9, 0.04]];
  for (const [sx, sy, sw, sh, sr] of sheets) {
    ctx.save();
    ctx.translate(sx + sw / 2, sy + sh / 2);
    ctx.rotate(sr);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-sw / 2 + 0.4, -sh / 2 + 0.6, sw, sh);
    ctx.fillStyle = '#6e6a5f';
    ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
    for (let x = -sw / 2; x < sw / 2; x += 1.1) {
      ctx.fillStyle = 'rgba(255,250,230,0.13)';
      ctx.fillRect(x, -sh / 2, 0.45, sh);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(x + 0.55, -sh / 2, 0.35, sh);
    }
    for (let k = 0; k < 4; k++) {
      ctx.fillStyle = `rgba(${120 + r() * 30 | 0},${60 + r() * 20 | 0},30,${0.25 + r() * 0.2})`;
      ctx.beginPath();
      ctx.ellipse((r() - 0.5) * sw * 0.8, (r() - 0.5) * sh * 0.8, 1 + r() * 2.2, 0.8 + r() * 1.6, r() * 3, 0, 6.2832);
      ctx.fill();
    }
    ctx.restore();
  }
  // Earth spilling over the sheet edges.
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = r() < 0.5 ? '#6f5a3e' : '#7c6646';
    ctx.beginPath();
    ctx.ellipse(3 + r() * (LW - 6), r() < 0.5 ? 3.5 + r() * 1.5 : LH - 7 - r() * 1.5, 1.5 + r() * 2.5, 0.9 + r() * 1.2, r() * 3, 0, 6.2832);
    ctx.fill();
  }
  if (dmg >= 1) {
    // A torn hole in the roof.
    const hx = LW * (0.3 + r() * 0.4), hy = LH * (0.3 + r() * 0.3);
    ctx.fillStyle = '#1c140d';
    ctx.beginPath(); ctx.ellipse(hx, hy, 2.2 + dmg * 1.3, 1.6 + dmg, r() * 3, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = '#8c877a';
    ctx.lineWidth = 0.35;
    for (let k = 0; k < 6; k++) {
      const a = r() * 6.2832;
      ctx.beginPath();
      ctx.moveTo(hx + Math.cos(a) * 2, hy + Math.sin(a) * 1.6);
      ctx.lineTo(hx + Math.cos(a) * (3.5 + dmg), hy + Math.sin(a) * (2.6 + dmg));
      ctx.stroke();
    }
  }

  // Stovepipe.
  const px = LW * 0.74, py = LH * 0.3;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.arc(px + 0.6, py + 0.8, 1.3, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#4a4740';
  ctx.beginPath(); ctx.arc(px, py, 1.3, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#121010';
  ctx.beginPath(); ctx.arc(px, py, 0.75, 0, 6.2832); ctx.fill();

  // Entrance: a stairwell cut down into the dugout, framed in timber.
  const ew = 7, eh = 7.5, ex = LW / 2 - ew / 2, ey = LH - eh;
  const sg = ctx.createLinearGradient(0, LH, 0, ey);
  sg.addColorStop(0, '#3e2e1f');
  sg.addColorStop(1, '#0c0806');
  ctx.fillStyle = sg;
  ctx.fillRect(ex, ey, ew, eh + 1);
  for (let k = 1; k < 5; k++) {
    ctx.fillStyle = `rgba(150,115,75,${0.32 - k * 0.05})`;
    ctx.fillRect(ex + 0.4, LH - k * 1.5, ew - 0.8, 0.45);
  }
  ctx.fillStyle = '#5b4229';
  ctx.fillRect(ex - 1.1, ey - 0.4, 1.3, eh + 1);
  ctx.fillRect(ex + ew - 0.2, ey - 0.4, 1.3, eh + 1);
  ctx.fillStyle = '#6e5232';
  ctx.fillRect(ex - 1.6, ey - 1.4, ew + 3.2, 1.7);
  ctx.fillStyle = 'rgba(255,230,180,0.18)';
  ctx.fillRect(ex - 1.6, ey - 1.4, ew + 3.2, 0.5);
  ctx.strokeStyle = 'rgba(40,26,14,0.5)';
  ctx.lineWidth = 0.2;
  ctx.beginPath(); ctx.moveTo(ex - 1, ey - 0.6); ctx.lineTo(ex + ew + 1, ey - 0.5); ctx.stroke();

  // Sandbag walls round the edge, doubled on the back wall. Gap left for the entrance.
  const bw = 4.2, bh = 2.3;
  const tone = () => BAG_TONES[(r() * BAG_TONES.length) | 0];
  const jit = () => (r() - 0.5) * 0.5;
  for (let row = 0; row < 2; row++) {
    const y = row === 0 ? 0.8 : -1.4;
    for (let x = row ? 1.3 : -0.8; x < LW + 1; x += bw + 0.05) sandbag(ctx, x + jit(), y + jit(), bw, bh, jit() * 0.3, tone());
  }
  for (let y = 3.5; y < LH - 1; y += bw + 0.05) {
    sandbag(ctx, 0.5 + jit(), y + jit(), bw, bh, Math.PI / 2 + jit() * 0.3, tone());
    sandbag(ctx, LW - 0.5 + jit(), y + jit(), bw, bh, Math.PI / 2 + jit() * 0.3, tone());
  }
  for (let x = 1.5; x < LW; x += bw + 0.05) {
    if (x > ex - 2.5 && x < ex + ew + 2.5) continue;
    sandbag(ctx, x + jit(), LH - 0.6 + jit(), bw, bh, jit() * 0.3, tone());
  }
  // A few bags weighing the iron down.
  for (let k = 0; k < 3; k++) sandbag(ctx, 6 + r() * (LW - 12), 6 + r() * (LH - 16), bw, bh, (r() - 0.5) * 1.2, tone());
  if (dmg >= 1) {
    // Knocked-off bags scattered outside.
    for (let k = 0; k < 2 + dmg * 2; k++) sandbag(ctx, -3 + r() * (LW + 6), -3 + r() * 3, bw, bh, r() * 3, tone());
  }
  ctx.restore();
  return { canvas: c, ox: -M, oy: -M, w: W + M * 2, h: H + M * 2 };
}

// Where the stovepipe and entrance end up in world space, for smoke and lantern light.
export function dugoutPoints(d, side) {
  const W = d.w * CELL, H = d.h * CELL;
  const x = d.x0 * CELL, y = d.y0 * CELL;
  const vertical = side === 'e' || side === 'w';
  const LW = vertical ? H : W, LH = vertical ? W : H;
  const rot = { s: 0, n: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 }[side] || 0;
  const tf = (lx, ly) => {
    const ux = lx - LW / 2, uy = ly - LH / 2;
    return [x + W / 2 + ux * Math.cos(rot) - uy * Math.sin(rot), y + H / 2 + ux * Math.sin(rot) + uy * Math.cos(rot)];
  };
  return { pipe: tf(LW * 0.74, LH * 0.3), door: tf(LW / 2, LH - 3.5) };
}
