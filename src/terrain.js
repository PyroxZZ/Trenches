// Renders the ground into a large offscreen canvas. Only cells that changed are redrawn.
// Each cell is drawn as overlapping soft discs, so trenches and craters get organic edges
// instead of grid squares.
import { CELL, GW, GH, TS, WORLD_W, WORLD_H, NML_START, NML_END } from './config.js';
import { clamp, lerp, vrand as rand, fbm, hash2 } from './util.js';
import { K_STRUCT } from './world.js';

// How muddy the ground is at a fraction across the map: churned in no man's land, grass behind the lines.
const mudAt = (fx) => clamp(Math.min(fx - (NML_START - 0.05), NML_END + 0.05 - fx) / 0.09, 0, 1) * 0.92;
import { sandbag, BAG_TONES } from './art.js';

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
                let r = lerp(84, 122, n), g = lerp(96, 112, n), bl = lerp(54, 66, n);
        const mud = mudAt(x / lw);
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
      const mud = mudAt(x / WORLD_W);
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

    // Soft blobs: each cell's contribution fades out smoothly, so neighbouring cells blend into
    // round craters and dirt piles instead of showing the grid.
    const soft = (x0, y0, r, rgb, a) => {
      const gr = ctx.createRadialGradient(x0, y0, 0, x0, y0, r);
      gr.addColorStop(0, `rgba(${rgb},${a.toFixed(3)})`);
      gr.addColorStop(0.55, `rgba(${rgb},${(a * 0.6).toFixed(3)})`);
      gr.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x0, y0, r, 0, 6.2832);
      ctx.fill();
    };
    for (const j of nb) {
      const s = w.scorch[j];
      if (s > 0.02) soft(cx(j), cy(j), CELL * 1.5, '28,22,16', s * 0.22);
    }
    for (const j of nb) {
      const c = w.crater[j];
      if (c > 0.03) soft(cx(j), cy(j), CELL * 1.45, '86,68,47', Math.min(0.6, c * 0.42));
    }
    for (const j of nb) {
      const c = w.crater[j];
      if (c > 0.15) soft(cx(j) + 0.6, cy(j) + 0.9, CELL * 1.2, '48,36,25', Math.min(0.55, (c - 0.1) * 0.45));
    }
    for (const j of nb) {
      const s = w.spoil[j];
      if (s > 0.03) soft(cx(j) - 0.3, cy(j) - 0.4, CELL * 1.35, '140,117,84', Math.min(0.85, s * 0.95));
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
    const dd = w.depth[i];
    const isTrench = w.kind[i] !== K_STRUCT;
    if (dd > 0.85 && isTrench) {
      this.drawDuckboards(ctx, i, x, y, px, py);
      // The odd muddy puddle on the trench floor.
      if (hash2(x * 5 + 1, y * 11) > 0.9) {
        const ox = px + 3 + hash2(x, y * 3) * 2, oy = py + 3.5 + hash2(x * 7, y) * 2;
        ctx.fillStyle = 'rgba(62,70,72,0.6)';
        ctx.beginPath(); ctx.ellipse(ox, oy, 2.3, 1.4, hash2(x, y) * 3, 0, 6.2832); ctx.fill();
        ctx.strokeStyle = 'rgba(205,215,220,0.25)';
        ctx.lineWidth = 0.3;
        ctx.beginPath(); ctx.ellipse(ox - 0.4, oy - 0.3, 1.4, 0.6, 0.2, 3.6, 5.4); ctx.stroke();
      }
    } else if (dd > 0.3 && hash2(x, y) > 0.6) {
      ctx.fillStyle = 'rgba(20,14,8,0.25)';
      ctx.fillRect(px + hash2(y, x) * 6, py + hash2(x + 7, y) * 6, 1.2, 1.2);
    }
    // Revetment stakes holding up the side and rear walls of deep trenches.
    if (dd > 0.7 && isTrench) {
      const open = (j) => w.depth[j] < 0.3 && w.kind[j] !== K_STRUCT;
      const stake = (sx, sy) => {
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(sx - 0.3, sy - 0.2, 1.2, 1.2);
        ctx.fillStyle = '#4a3420';
        ctx.fillRect(sx - 0.6, sy - 0.6, 1.1, 1.1);
        ctx.fillStyle = 'rgba(230,200,150,0.3)';
        ctx.fillRect(sx - 0.6, sy - 0.6, 1.1, 0.35);
      };
      // Stakes on every open side except the front, which gets sandbags.
      const front = w.owner[i] === 1 ? -1 : 1;
      const j1 = hash2(x * 13, y * 3) * 3 - 1.5;
      if (front !== -1 && x > 0 && open(i - 1) && hash2(x, y * 5) > 0.35) stake(px + 1.4, py + 4 + j1);
      if (front !== 1 && x < GW - 1 && open(i + 1) && hash2(x * 5, y) > 0.35) stake(px + 6.6, py + 4 - j1);
      if (y < GH - 1 && open(i + GW) && hash2(x * 9, y * 9) > 0.35) stake(px + 4 + j1, py + 6.6);
      if (y > 0 && open(i - GW) && hash2(x * 3, y * 11) > 0.35) stake(px + 4 - j1, py + 1.4);
    }
    // Sandbag parapet along the enemy-facing lip of finished fire trenches (east for the left
    // team, west for the right). Bags straddle the cell edge, so neighbours' bags are drawn too.
    for (const j of nb) {
      if (w.depth[j] < 0.85 || w.kind[j] === K_STRUCT || w.owner[j] < 0) continue;
      const jx = j % GW, jy = (j / GW) | 0;
      const dir = w.owner[j] === 1 ? -1 : 1;
      const fx = jx + dir;
      if (fx < 0 || fx >= GW) continue;
      const n = jy * GW + fx;
      if (w.depth[n] >= 0.35 || w.kind[n] === K_STRUCT) continue;
      const edge = (dir > 0 ? jx + 1 : jx) * CELL;
      for (let k = 0; k < 2; k++) {
        const h = hash2(jx * 31 + k, jy * 17);
        sandbag(ctx, edge + dir * 0.2 + (hash2(jx + k, jy) - 0.5) * 0.6, jy * CELL + 2 + k * 4 + (h - 0.5) * 0.8, 3.9, 2.1, Math.PI / 2 + (h - 0.5) * 0.25, BAG_TONES[(h * BAG_TONES.length) | 0]);
      }
      const h2 = hash2(jx * 7, jy * 29);
      if (h2 > 0.55) sandbag(ctx, edge + dir * 2.2, jy * CELL + 4 + (h2 - 0.75) * 3, 3.9, 2.1, Math.PI / 2 + (h2 - 0.75) * 0.4, BAG_TONES[((h2 * 7) | 0) % BAG_TONES.length]);
    }
    ctx.restore();
  }

  // Duckboards laid along the middle of straight runs of trench.
  drawDuckboards(ctx, i, x, y, px, py) {
    const w = this.world;
    const deep = (xx, yy) => xx >= 0 && yy >= 0 && xx < GW && yy < GH && w.depth[yy * GW + xx] > 0.7;
    const run = (dx, dy) => { let n = 0; for (let k = 1; k <= 3 && deep(x + dx * k, y + dy * k); k++) n++; return n; };
    const left = run(-1, 0), right = run(1, 0), up = run(0, -1), down = run(0, 1);
    const horiz = left + right >= 3 && left + right > up + down;
    const vert = up + down >= 3 && up + down > left + right;
    // Pick one line across the trench's width: the middle (or lower-middle) cell.
    if (horiz && !(up >= 1 && up >= down && up - down <= 1)) return;
    if (vert && !(left >= 1 && left >= right && left - right <= 1)) return;
    if (!horiz && !vert) return;
    ctx.save();
    if (vert) { ctx.translate(px + CELL / 2, py + CELL / 2); ctx.rotate(Math.PI / 2); ctx.translate(-px - CELL / 2, -py - CELL / 2); }
    const cy = py + CELL / 2 - (horiz ? 1 : 0);
    ctx.fillStyle = 'rgba(30,20,12,0.45)';
    ctx.fillRect(px, cy - 1.6, CELL, 0.5);
    ctx.fillRect(px, cy + 1.1, CELL, 0.5);
    for (let k = 0.6; k < CELL; k += 1.35) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(px + k + 0.25, cy - 1.75, 0.85, 3.8);
      ctx.fillStyle = hash2(x * 3 + k * 10, y) > 0.5 ? '#7d6141' : '#715638';
      ctx.fillRect(px + k, cy - 2, 0.85, 3.8);
    }
    ctx.restore();
  }
}
