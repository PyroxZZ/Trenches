// Renders the ground into a large offscreen canvas. Only cells that changed are redrawn.
// Each cell is drawn as overlapping soft discs, so trenches and craters get organic edges
// instead of grid squares.
import { CELL, GW, GH, TS, WORLD_W, WORLD_H, NO_MANS_LAND } from './config.js';
import { clamp, lerp, rand, fbm, hash2 } from './util.js';
import { K_DUGOUT } from './world.js';

function mk(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export class TerrainRenderer {
  constructor(world) {
    this.world = world;
    const W = GW * CELL * TS, H = GH * CELL * TS;
    this.base = mk(W, H);
    this.canvas = mk(W, H);
    this.ctx = this.canvas.getContext('2d');
    this.nb = [];
    this.buildBase();
    this.ctx.drawImage(this.base, 0, 0);
    this.ctx.setTransform(TS, 0, 0, TS, 0, 0);
    const w = world;
    for (let i = 0; i < GW * GH; i++) {
      if (w.depth[i] > 0.01 || w.crater[i] > 0.01 || w.spoil[i] > 0.01 || w.scorch[i] > 0.01) w.touch(i);
    }
    this.flush(1e9);
  }

  buildBase() {
    const W = this.base.width, H = this.base.height;
    const b = this.base.getContext('2d');

    // Soft colour field: olive grass at the back, churned mud towards the enemy.
    const lw = GW * 2, lh = GH * 2;
    const low = mk(lw, lh);
    const lc = low.getContext('2d');
    const img = lc.createImageData(lw, lh);
    const d = img.data;
    for (let y = 0; y < lh; y++) {
      for (let x = 0; x < lw; x++) {
        const n = fbm(x / 18, y / 18, 1), m = fbm(x / 6, y / 6, 7);
        const ny = y / lh;
        let r = lerp(84, 122, n), g = lerp(96, 112, n), bl = lerp(54, 66, n);
        const mud = clamp((NO_MANS_LAND + 0.06 - ny) / 0.18, 0, 1) * 0.92;
        r = lerp(r, 102, mud); g = lerp(g, 85, mud); bl = lerp(bl, 63, mud);
        const sh = 0.9 + m * 0.2;
        const k = (y * lw + x) * 4;
        d[k] = r * sh; d[k + 1] = g * sh; d[k + 2] = bl * sh; d[k + 3] = 255;
      }
    }
    lc.putImageData(img, 0, 0);
    b.imageSmoothingEnabled = true;
    b.imageSmoothingQuality = 'high';
    b.drawImage(low, 0, 0, W, H);

    // Fine grain.
    const tile = mk(128, 128);
    const tc = tile.getContext('2d');
    const ti = tc.createImageData(128, 128);
    for (let k = 0; k < ti.data.length; k += 4) {
      const v = Math.random() < 0.5 ? 0 : 255;
      ti.data[k] = v; ti.data[k + 1] = v; ti.data[k + 2] = v;
      ti.data[k + 3] = Math.random() * 20;
    }
    tc.putImageData(ti, 0, 0);
    b.fillStyle = b.createPattern(tile, 'repeat');
    b.fillRect(0, 0, W, H);

    b.setTransform(TS, 0, 0, TS, 0, 0);
    b.lineCap = 'round';

    // Grass tufts, thinning out into the mud.
    for (let i = 0; i < 15000; i++) {
      const x = rand(0, WORLD_W), y = rand(0, WORLD_H);
      const mud = clamp((NO_MANS_LAND + 0.06 - y / WORLD_H) / 0.18, 0, 1);
      if (Math.random() < mud * 0.9) continue;
      const a = rand(-0.7, 0.7) - Math.PI / 2, L = rand(1, 2.8);
      b.strokeStyle = Math.random() < 0.55 ? 'rgba(58,70,34,0.5)' : 'rgba(150,156,96,0.32)';
      b.lineWidth = 0.45;
      b.beginPath();
      b.moveTo(x, y);
      b.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L);
      b.stroke();
    }

    for (const t of this.world.trees) this.drawDecor(b, t);
    for (const wire of this.world.wire) this.drawWire(b, wire);
  }

  drawDecor(b, t) {
    if (t.type === 'stump') {
      b.fillStyle = 'rgba(0,0,0,0.25)';
      b.beginPath(); b.ellipse(t.x + 1.5, t.y + 2, t.r * 1.1, t.r * 0.9, 0, 0, 7); b.fill();
      b.strokeStyle = '#3e3022'; b.lineWidth = 0.9;
      for (let k = 0; k < 3; k++) {
        const a = rand(0, 6.28), L = rand(4, 9);
        b.beginPath(); b.moveTo(t.x, t.y); b.lineTo(t.x + Math.cos(a) * L, t.y + Math.sin(a) * L); b.stroke();
      }
      b.fillStyle = '#4a3a29'; b.beginPath(); b.arc(t.x, t.y, t.r, 0, 7); b.fill();
      b.fillStyle = '#6b563d'; b.beginPath(); b.arc(t.x - 0.3, t.y - 0.3, t.r * 0.6, 0, 7); b.fill();
      return;
    }
    const n = t.type === 'tree' ? 9 : 6;
    b.fillStyle = 'rgba(10,14,6,0.28)';
    b.beginPath(); b.ellipse(t.x + t.r * 0.35, t.y + t.r * 0.45, t.r * 1.15, t.r, 0, 0, 7); b.fill();
    const blobs = [];
    for (let k = 0; k < n; k++) {
      const a = rand(0, 6.28), dd = rand(0, t.r * 0.55);
      blobs.push([t.x + Math.cos(a) * dd, t.y + Math.sin(a) * dd, t.r * rand(0.45, 0.7)]);
    }
    for (const [x, y, r] of blobs) { b.fillStyle = t.type === 'tree' ? '#34401f' : '#3d4a24'; b.beginPath(); b.arc(x, y, r, 0, 7); b.fill(); }
    for (const [x, y, r] of blobs) { b.fillStyle = 'rgba(120,140,70,0.35)'; b.beginPath(); b.arc(x - r * 0.25, y - r * 0.3, r * 0.6, 0, 7); b.fill(); }
  }

  drawWire(b, pts) {
    b.lineWidth = 0.35;
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, ay] = pts[k], [bx, by] = pts[k + 1];
      const len = Math.hypot(bx - ax, by - ay);
      for (let s = 0; s < len; s += 1.6) {
        const t = s / len, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
        b.strokeStyle = 'rgba(35,32,28,0.55)';
        b.beginPath(); b.ellipse(x, y + Math.sin(s * 0.7) * 0.6, 1.6, 2.4, 0.4, 0, 7); b.stroke();
      }
      for (let s = 0; s < len; s += 13) {
        const t = s / len, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
        b.fillStyle = 'rgba(0,0,0,0.3)'; b.fillRect(x + 0.5, y + 0.6, 1.4, 1.4);
        b.fillStyle = '#3a2c1e'; b.fillRect(x - 0.7, y - 0.7, 1.4, 1.4);
      }
    }
  }

  flush(max) {
    const d = this.world.dirty;
    if (!d.size) return;
    let n = 0;
    for (const i of d) {
      d.delete(i);
      this.redrawCell(i);
      if (++n >= max) break;
    }
  }

  redrawCell(i) {
    const w = this.world, ctx = this.ctx;
    const x = i % GW, y = (i / GW) | 0;
    const px = x * CELL, py = y * CELL;
    const nb = this.nb;
    nb.length = 0;
    let any = false;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= GH) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= GW) continue;
        const j = yy * GW + xx;
        nb.push(j);
        if (w.depth[j] > 0.01 || w.crater[j] > 0.01 || w.spoil[j] > 0.01 || w.scorch[j] > 0.01) any = true;
      }
    }
    ctx.drawImage(this.base, px * TS, py * TS, CELL * TS, CELL * TS, px, py, CELL, CELL);
    if (!any) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, CELL, CELL);
    ctx.clip();
    const disc = (cx, cy, r, style) => {
      ctx.fillStyle = style;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, 6.2832);
      ctx.fill();
    };
    const cx = (j) => ((j % GW) + 0.5) * CELL;
    const cy = (j) => (((j / GW) | 0) + 0.5) * CELL;

    for (const j of nb) {
      const s = w.scorch[j];
      if (s > 0.02) disc(cx(j), cy(j), CELL * (0.7 + 0.4 * s), `rgba(28,22,16,${(s * 0.26).toFixed(3)})`);
    }
    for (const j of nb) {
      const c = w.crater[j];
      if (c > 0.03) disc(cx(j), cy(j), CELL * (0.85 + 0.25 * c), `rgba(86,68,47,${(c * 0.5).toFixed(3)})`);
    }
    for (const j of nb) {
      const c = w.crater[j];
      if (c > 0.15) disc(cx(j) + 0.6, cy(j) + 0.9, CELL * (0.45 + 0.25 * c), `rgba(50,38,27,${(c * 0.5).toFixed(3)})`);
    }
    for (const j of nb) {
      const s = w.spoil[j];
      if (s > 0.03) {
        const r = CELL * (0.6 + 0.32 * Math.min(s, 1.2));
        const a = Math.min(0.95, s * 1.3);
        disc(cx(j) - 0.3, cy(j) - 0.4, r, `rgba(140,117,84,${a.toFixed(3)})`);
      }
    }
    for (const j of nb) {
      const s = w.spoil[j];
      if (s > 0.15) disc(cx(j) - 1.0, cy(j) - 1.2, CELL * 0.4, `rgba(176,152,112,${Math.min(0.4, s * 0.35).toFixed(3)})`);
    }
    for (const j of nb) {
      const dd = w.depth[j];
      if (dd > 0.02) disc(cx(j), cy(j), CELL * 0.88, `rgba(100,77,52,${Math.min(1, dd * 4).toFixed(3)})`);
    }
    for (const j of nb) {
      const dd = w.depth[j];
      if (dd > 0.06) {
        const k = clamp(dd / 1.3, 0, 1);
        const r = lerp(84, 34, k) | 0, g = lerp(64, 25, k) | 0, b = lerp(44, 17, k) | 0;
        disc(cx(j) + 0.5, cy(j) + 0.9, CELL * 0.74, `rgba(${r},${g},${b},${Math.min(1, dd * 2.2).toFixed(3)})`);
      }
    }
    // Duckboards: only down the middle of finished fire trenches (cells with dug ground on both sides).
    const dd = w.depth[i];
    const deep = (j) => j >= 0 && j < GW * GH && w.depth[j] > 0.7;
    const ew = x > 0 && x < GW - 1 && deep(i - 1) && deep(i + 1);
    const ns = deep(i - GW) && deep(i + GW);
    if (dd > 0.85 && w.kind[i] !== K_DUGOUT && (ew || ns) && hash2(x * 3, y * 7) > 0.25) {
      ctx.fillStyle = 'rgba(118,92,60,0.32)';
      for (const k of [1.3, 3.8, 6.3]) {
        if (ew && !ns) ctx.fillRect(px + k - 0.4, py + 2.8, 0.8, 3.2);
        else if (ns && !ew) ctx.fillRect(px + 2.8, py + k - 0.4, 3.2, 0.8);
      }
    } else if (dd > 0.3 && hash2(x, y) > 0.6) {
      ctx.fillStyle = 'rgba(20,14,8,0.25)';
      ctx.fillRect(px + hash2(y, x) * 6, py + hash2(x + 7, y) * 6, 1.2, 1.2);
    }
    ctx.restore();
  }
}
