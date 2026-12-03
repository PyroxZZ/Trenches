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
const M = 5;  // margin around the footprint, world units

// Simple dugout: a plank roof sunk into a low earth bank, one row of sandbags on the enemy (north)
// side matching the trench parapet, and a dark doorway with a timber lintel on the entrance side.
// side: entrance edge ('n','s','e','w'). dmg: 0 intact, 1 damaged, 2 badly damaged.
export function renderDugout(d, side, dmg) {
  const W = d.w * CELL, H = d.h * CELL;
  const c = document.createElement('canvas');
  c.width = Math.ceil((W + M * 2) * S);
  c.height = Math.ceil((H + M * 2) * S);
  const ctx = c.getContext('2d');
  const r = rng(d.id * 7919 + 13);
  ctx.setTransform(S, 0, 0, S, M * S, M * S);

  // Earth bank: same browns as the trench lips and spoil, soft edges so it sits in the ground.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = 2 * S;
  ctx.shadowOffsetX = 0.6 * S;
  ctx.shadowOffsetY = 1 * S;
  rrPath(ctx, -2.2, -2.2, W + 4.4, H + 4.4, 4.5);
  ctx.fillStyle = '#7a6345';
  ctx.fill();
  ctx.restore();
  rrPath(ctx, -2.2, -2.2, W + 4.4, H + 4.4, 4.5);
  ctx.strokeStyle = 'rgba(150,126,92,0.6)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Plank roof.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(0.9, 1.2, W - 1.2, H - 1.2);
  ctx.fillStyle = '#5e4a33';
  ctx.fillRect(0.5, 0.5, W - 1, H - 1);
  for (let y = 1, k = 0; y < H - 1; y += 2.6, k++) {
    ctx.fillStyle = k % 2 ? '#56432d' : '#6a5337';
    ctx.fillRect(1, y, W - 2, Math.min(2.2, H - 1 - y));
    ctx.fillStyle = 'rgba(255,235,190,0.07)';
    ctx.fillRect(1, y, W - 2, 0.4);
  }

  // Damage: cracks, then a broken patch.
  if (dmg >= 1) {
    ctx.strokeStyle = 'rgba(20,14,8,0.75)';
    ctx.lineWidth = 0.45;
    ctx.beginPath();
    ctx.moveTo(W * 0.3, 2); ctx.lineTo(W * 0.42, H * 0.5); ctx.lineTo(W * 0.34, H - 3);
    ctx.moveTo(W * 0.42, H * 0.5); ctx.lineTo(W * 0.55, H * 0.58);
    ctx.stroke();
  }
  if (dmg >= 2) {
    ctx.fillStyle = '#1e160f';
    ctx.beginPath(); ctx.ellipse(W * 0.62, H * 0.45, 3.2, 2.2, 0.3, 0, 6.2832); ctx.fill();
  }

  // Doorway with a timber lintel.
  const dw = 6, dd = 3;
  const door = {
    s: [W / 2 - dw / 2, H - dd, dw, dd], n: [W / 2 - dw / 2, 0, dw, dd],
    e: [W - dd, H / 2 - dw / 2, dd, dw], w: [0, H / 2 - dw / 2, dd, dw],
  }[side];
  ctx.fillStyle = '#1e160f';
  ctx.fillRect(door[0], door[1], door[2], door[3]);
  ctx.fillStyle = '#6e5232';
  if (side === 's') ctx.fillRect(door[0] - 1, door[1] - 0.8, dw + 2, 1.1);
  else if (side === 'n') ctx.fillRect(door[0] - 1, door[1] + dd - 0.3, dw + 2, 1.1);
  else if (side === 'e') ctx.fillRect(door[0] - 0.8, door[1] - 1, 1.1, dw + 2);
  else ctx.fillRect(door[0] + dd - 0.3, door[1] - 1, 1.1, dw + 2);

  // One row of sandbags along the enemy-facing edge, like the trench parapet.
  const frontSide = d.team === 1 ? 'w' : 'e';
  const fx = d.team === 1 ? -0.4 : W + 0.4;
  for (let y = 2; y < H - 0.5; y += 4) {
    if (side === frontSide && y > H / 2 - dw / 2 - 2 && y < H / 2 + dw / 2 + 2) continue;
    const t = r();
    sandbag(ctx, fx + (r() - 0.5) * 0.5, y + (t - 0.5) * 0.6, 3.9, 2.1, Math.PI / 2 + (t - 0.5) * 0.25, BAG_TONES[(t * BAG_TONES.length) | 0]);
  }
  if (dmg >= 2) sandbag(ctx, W * 0.7, H + 1.5, 3.9, 2.1, 1.1, BAG_TONES[1]);

  return { canvas: c, ox: -M, oy: -M, w: W + M * 2, h: H + M * 2 };
}

// MG or mortar emplacement: a ring of sandbags round the pit, open at the rear for the crew.
// The weapon itself is drawn live on top (it turns to aim).
export function renderPost(p) {
  const W = p.w * CELL, H = p.h * CELL;
  const m = 6;
  const c = document.createElement('canvas');
  c.width = Math.ceil((W + m * 2) * S);
  c.height = Math.ceil((H + m * 2) * S);
  const ctx = c.getContext('2d');
  const r = rng(p.id * 104729 + 7);
  ctx.setTransform(S, 0, 0, S, m * S, m * S);
  const cx = W / 2, cy = H / 2;
  const R = p.type === 'mg' ? 8.2 : 8.8;
  // Dark pit floor.
  ctx.fillStyle = 'rgba(30,22,14,0.55)';
  ctx.beginPath(); ctx.arc(cx, cy, R - 1.6, 0, 6.2832); ctx.fill();
  if (p.type === 'mortar') {
    // A couple of ammunition boxes in the pit.
    for (let k = 0; k < 2; k++) {
      const a = (p.team === 1 ? 0 : Math.PI) + (k ? 0.7 : -0.7);
      ctx.save();
      ctx.translate(cx + Math.cos(a) * 4.2, cy + Math.sin(a) * 4.2);
      ctx.rotate(a);
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-1.2, -0.8, 2.6, 1.9);
      ctx.fillStyle = '#5b5a3c'; ctx.fillRect(-1.4, -1.0, 2.6, 1.9);
      ctx.fillStyle = 'rgba(255,240,200,0.15)'; ctx.fillRect(-1.4, -1.0, 2.6, 0.4);
      ctx.restore();
    }
  }
  // Sandbag ring, with a gap facing the rear.
  const rear = p.team === 1 ? 0 : Math.PI;
  const n = 11;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    let d = a - rear;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) < 0.5) continue;
    const t = r();
    sandbag(ctx, cx + Math.cos(a) * R, cy + Math.sin(a) * R, 4.2, 2.3, a + Math.PI / 2 + (t - 0.5) * 0.2, BAG_TONES[(t * BAG_TONES.length) | 0]);
  }
  return { canvas: c, ox: -m, oy: -m, w: W + m * 2, h: H + m * 2 };
}

// World positions of the doorway (lantern light) and the stove vent (smoke).
export function dugoutPoints(d, side) {
  const W = d.w * CELL, H = d.h * CELL;
  const x = d.x0 * CELL, y = d.y0 * CELL;
  const door = { s: [W / 2, H - 1.5], n: [W / 2, 1.5], e: [W - 1.5, H / 2], w: [1.5, H / 2] }[side];
  return { door: [x + door[0], y + door[1]], pipe: [x + W * 0.75, y + H * 0.35] };
}
