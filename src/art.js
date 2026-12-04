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

// The supply bunker: a small squat concrete block with a firing slit facing the enemy, a door at
// the back where supplies come in, and a few sandbags banked against it.
export function renderBunker(d, dmg) {
  const W = d.w * CELL, H = d.h * CELL;
  const c = document.createElement('canvas');
  c.width = Math.ceil((W + M * 2) * S);
  c.height = Math.ceil((H + M * 2) * S);
  const ctx = c.getContext('2d');
  const r = rng(d.id * 6271 + 3);
  ctx.setTransform(S, 0, 0, S, M * S, M * S);
  const f = d.team === 1 ? -1 : 1;
  // Earth banked up round the walls.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 2 * S; ctx.shadowOffsetX = 0.6 * S; ctx.shadowOffsetY = 1 * S;
  rrPath(ctx, -2, -2, W + 4, H + 4, 5);
  ctx.fillStyle = '#7a6345';
  ctx.fill();
  ctx.restore();
  // Concrete roof slab.
  rrPath(ctx, 0.6, 0.9, W - 0.8, H - 0.8, 2);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fill();
  rrPath(ctx, 0.2, 0.2, W - 0.8, H - 0.8, 2);
  ctx.fillStyle = '#8b887d'; ctx.fill();
  ctx.strokeStyle = 'rgba(40,38,34,0.5)'; ctx.lineWidth = 0.4; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,245,0.12)';
  rrPath(ctx, 1.2, 1.2, W - 2.8, 2.2, 1); ctx.fill();
  // Shuttering marks and weathering.
  ctx.strokeStyle = 'rgba(60,58,52,0.25)'; ctx.lineWidth = 0.25;
  for (let x = 4; x < W - 1; x += 4) { ctx.beginPath(); ctx.moveTo(x, 0.8); ctx.lineTo(x, H - 1.2); ctx.stroke(); }
  for (let k = 0; k < 6; k++) {
    ctx.fillStyle = `rgba(70,66,56,${(0.1 + r() * 0.15).toFixed(2)})`;
    ctx.beginPath(); ctx.arc(1.5 + r() * (W - 3), 1.5 + r() * (H - 3), 0.6 + r() * 1.4, 0, 6.2832); ctx.fill();
  }
  // Firing slit on the enemy side, door on the rear.
  const fx = f > 0 ? W - 1.4 : 0.2;
  ctx.fillStyle = '#16120d'; ctx.fillRect(fx, H / 2 - 3.2, 1.2, 6.4);
  const dx = f > 0 ? -2.4 : W - 0.2;
  ctx.fillStyle = '#2a221a'; ctx.fillRect(dx, H / 2 - 2.4, 2.6, 4.8);
  ctx.fillStyle = '#6e5232'; ctx.fillRect(dx + (f > 0 ? 0 : 2), H / 2 - 2.8, 0.6, 5.6);
  // Supply crates stacked by the door.
  for (let k = 0; k < 2; k++) {
    const bx = f > 0 ? -5.6 : W + 2.2, by = H / 2 + 3.4 + k * 2.6;
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(bx + 0.4, by + 0.5, 3.2, 2.2);
    ctx.fillStyle = '#6b5a3a'; ctx.fillRect(bx, by, 3.2, 2.2);
    ctx.strokeStyle = 'rgba(30,22,14,0.5)'; ctx.lineWidth = 0.25; ctx.strokeRect(bx, by, 3.2, 2.2);
  }
  // Sandbags banked on the enemy-facing corners.
  for (const y of [1.5, H - 1.5]) {
    const t = r();
    sandbag(ctx, f > 0 ? W + 0.8 : -0.8, y, 3.9, 2.1, Math.PI / 2 + (t - 0.5) * 0.3, BAG_TONES[(t * BAG_TONES.length) | 0]);
  }
  if (dmg >= 1) {
    ctx.strokeStyle = 'rgba(30,28,24,0.7)'; ctx.lineWidth = 0.4;
    ctx.beginPath(); ctx.moveTo(W * 0.3, 1); ctx.lineTo(W * 0.45, H * 0.5); ctx.lineTo(W * 0.38, H - 1.5); ctx.stroke();
  }
  if (dmg >= 2) { ctx.fillStyle = '#1e1a14'; ctx.beginPath(); ctx.ellipse(W * 0.6, H * 0.45, 2.4, 1.8, 0.3, 0, 6.2832); ctx.fill(); }
  return { canvas: c, ox: -M, oy: -M, w: W + M * 2, h: H + M * 2 };
}

// MG or mortar emplacement: a ring of sandbags round the pit, open at the rear for the crew.
// The weapon itself is drawn live on top (it turns to aim).
export function renderPost(p) {
  const W = p.w * CELL, H = p.h * CELL;
  const m = p.type === 'gun' ? 8 : 6;
  const c = document.createElement('canvas');
  c.width = Math.ceil((W + m * 2) * S);
  c.height = Math.ceil((H + m * 2) * S);
  const ctx = c.getContext('2d');
  const r = rng(p.id * 104729 + 7);
  ctx.setTransform(S, 0, 0, S, m * S, m * S);
  const cx = W / 2, cy = H / 2;
  const R = p.type === 'gun' ? 12.5 : p.type === 'mg' || p.type === 'obs' ? 8.2 : 8.8;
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
  const n = p.type === 'gun' ? 16 : p.type === 'obs' ? 12 : 11;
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

// Ammunition store: a revetted pit stacked with shell crates and belt boxes under a tarpaulin.
export function renderAmmo(p) {
  const W = p.w * CELL, H = p.h * CELL, m = 5;
  const c = document.createElement('canvas');
  c.width = Math.ceil((W + m * 2) * S);
  c.height = Math.ceil((H + m * 2) * S);
  const ctx = c.getContext('2d');
  const r = rng(p.id * 7919 + 3);
  ctx.setTransform(S, 0, 0, S, m * S, m * S);
  ctx.fillStyle = 'rgba(30,22,14,0.6)';
  ctx.fillRect(0.5, 0.5, W - 1, H - 1);
  // Crates in rows.
  for (let yy = 2; yy < H - 4; yy += 4.2) {
    for (let xx = 2; xx < W - 5; xx += 5.4) {
      const t = r();
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(xx + 0.6, yy + 0.7, 4.6, 3.4);
      ctx.fillStyle = t < 0.5 ? '#5b5a3c' : '#6a5a3a'; ctx.fillRect(xx, yy, 4.6, 3.4);
      ctx.fillStyle = 'rgba(255,240,200,0.16)'; ctx.fillRect(xx, yy, 4.6, 0.6);
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(xx + 2.2, yy, 0.3, 3.4);
    }
  }
  // A tarpaulin pulled over half of the stack.
  ctx.fillStyle = 'rgba(70,74,52,0.92)';
  ctx.beginPath(); ctx.moveTo(W * 0.45, 1); ctx.lineTo(W - 1, 1.5); ctx.lineTo(W - 1.5, H - 1); ctx.lineTo(W * 0.5, H - 1.5); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 0.4;
  for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(W * 0.47 + k * 3, 1.3); ctx.lineTo(W * 0.52 + k * 3, H - 1.3); ctx.stroke(); }
  // Sandbags round the edge, except the rear entrance.
  const rear = p.team === 1 ? 'e' : 'w';
  const bag = (x, y, a) => { const t = r(); sandbag(ctx, x, y, 4.2, 2.3, a + (t - 0.5) * 0.2, BAG_TONES[(t * BAG_TONES.length) | 0]); };
  for (let x = 1; x <= W - 1; x += 4) { bag(x, -1, 0); bag(x, H + 1, 0); }
  for (let y = 2; y <= H - 2; y += 4) { if (rear !== 'w') bag(-1, y, Math.PI / 2); if (rear !== 'e') bag(W + 1, y, Math.PI / 2); }
  return { canvas: c, ox: -m, oy: -m, w: W + m * 2, h: H + m * 2 };
}

// World positions of the doorway (lantern light) and the stove vent (smoke).
export function dugoutPoints(d, side) {
  const W = d.w * CELL, H = d.h * CELL;
  const x = d.x0 * CELL, y = d.y0 * CELL;
  const door = { s: [W / 2, H - 1.5], n: [W / 2, 1.5], e: [W - 1.5, H / 2], w: [1.5, H / 2] }[side];
  return { door: [x + door[0], y + door[1]], pipe: [x + W * 0.75, y + H * 0.35] };
}
