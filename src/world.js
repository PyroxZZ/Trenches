// The ground: a grid of cells holding dig depth, blueprint target depth, spoil (dirt piles),
// craters and scorch marks. Everything the soldiers dig and the shells destroy lives here.
import { CELL, GW, GH, DEPTH, NO_MANS_LAND } from './config.js';
import { clamp, rand } from './util.js';

export const K_GROUND = 0, K_TRENCH = 1, K_DUGOUT = 2;
const EPS = 0.03;

export class World {
  constructor() {
    const n = GW * GH;
    this.depth = new Float32Array(n);   // how deep the cell is dug (1 = full fire trench)
    this.target = new Float32Array(n);  // blueprint depth the player asked for
    this.kind = new Uint8Array(n);
    this.spoil = new Float32Array(n);   // dirt thrown up (parapet)
    this.crater = new Float32Array(n);
    this.scorch = new Float32Array(n);
    this.claim = new Int32Array(n).fill(-1); // soldier id digging this cell
    this.dugoutId = new Int16Array(n).fill(-1);
    this.dugouts = [];
    this.nextDugout = 1;
    this.work = new Set();   // cells that still need digging
    this.dirty = new Set();  // cells whose terrain image needs redrawing
    this.trees = [];
    this.wire = [];
  }

  idx(x, y) { return y * GW + x; }
  inb(x, y) { return x >= 0 && y >= 0 && x < GW && y < GH; }
  cellOf(wx, wy) {
    const x = clamp(Math.floor(wx / CELL), 0, GW - 1);
    const y = clamp(Math.floor(wy / CELL), 0, GH - 1);
    return y * GW + x;
  }
  center(i) { return [((i % GW) + 0.5) * CELL, (((i / GW) | 0) + 0.5) * CELL]; }

  touch(i) {
    const x = i % GW, y = (i / GW) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < GW && yy < GH) this.dirty.add(yy * GW + xx);
    }
  }

  isWork(i) { return this.target[i] > this.depth[i] + EPS; }
  refreshWork(i) {
    if (this.isWork(i)) this.work.add(i);
    else this.work.delete(i);
  }

  // How much protection standing in this cell gives (0 = open ground, 1 = full trench).
  cover(i) { return Math.max(this.depth[i], this.crater[i] * 0.6); }

  dugoutById(id) {
    for (const d of this.dugouts) if (d.id === id) return d;
    return null;
  }
  shelterAt(i) {
    if (this.kind[i] !== K_DUGOUT) return null;
    const d = this.dugoutById(this.dugoutId[i]);
    return d && d.complete ? d : null;
  }

  addBlueprint(i, target, kind) {
    if (this.kind[i] === K_DUGOUT && kind !== K_DUGOUT) return;
    if (target > this.target[i]) this.target[i] = target;
    if (kind === K_DUGOUT || this.kind[i] === K_GROUND) this.kind[i] = kind;
    this.refreshWork(i);
  }

  eraseCell(i) {
    if (this.target[i] <= this.depth[i] + EPS) return; // nothing planned here
    if (this.kind[i] === K_DUGOUT && this.dugoutId[i] >= 0) {
      const d = this.dugoutById(this.dugoutId[i]);
      if (d) this.removeDugout(d);
      return;
    }
    this.target[i] = this.depth[i] > 0.05 ? this.depth[i] : 0;
    if (this.depth[i] <= 0.05) this.kind[i] = K_GROUND;
    this.refreshWork(i);
  }

  placeDugout(cx, cy) {
    const w = 4, h = 3, x0 = cx - 2, y0 = cy - 1;
    if (x0 < 1 || y0 < 1 || x0 + w >= GW - 1 || y0 + h >= GH - 1) return null;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      if (this.kind[this.idx(x, y)] === K_DUGOUT) return null;
    }
    const d = { id: this.nextDugout++, x0, y0, w, h, cells: [], complete: false, hp: 1 };
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = this.idx(x, y);
      d.cells.push(i);
      this.kind[i] = K_DUGOUT;
      this.dugoutId[i] = d.id;
      this.target[i] = Math.max(this.target[i], DEPTH.dugout);
      this.refreshWork(i);
      this.touch(i);
    }
    this.dugouts.push(d);
    this.checkDugout(d);
    return d;
  }

  removeDugout(d) {
    for (const i of d.cells) {
      this.dugoutId[i] = -1;
      const dug = this.depth[i] > 0.05;
      this.target[i] = dug ? this.depth[i] : 0;
      this.kind[i] = dug ? K_TRENCH : K_GROUND;
      this.refreshWork(i);
      this.touch(i);
    }
    this.dugouts.splice(this.dugouts.indexOf(d), 1);
  }

  checkDugout(d) {
    d.complete = d.cells.every((c) => this.depth[c] >= this.target[c] - EPS - 0.01);
  }

  collapseDugout(d) {
    for (const i of d.cells) {
      this.depth[i] *= 0.35;
      this.spoil[i] = Math.min(1, this.spoil[i] + 0.3);
      this.refreshWork(i);
      this.touch(i);
    }
    d.complete = false;
    d.hp = 1;
  }

  // Where the dirt from digging cell i goes: the nearest open cell to the north (towards the enemy),
  // which builds the parapet. Falls back to the south side.
  spoilCell(i) {
    const x = i % GW, y = (i / GW) | 0;
    for (let k = 1; k <= 4; k++) {
      const yy = y - k; if (yy < 0) break;
      const j = yy * GW + x;
      if (this.target[j] <= 0 && this.depth[j] < 0.1) return j;
    }
    for (let k = 1; k <= 4; k++) {
      const yy = y + k; if (yy >= GH) break;
      const j = yy * GW + x;
      if (this.target[j] <= 0 && this.depth[j] < 0.1) return j;
    }
    return -1;
  }

  dig(i, amt) {
    const room = this.target[i] - this.depth[i];
    if (room <= 0) return 0;
    const a = Math.min(room, amt);
    this.depth[i] += a;
    if (this.crater[i] > 0) this.crater[i] = Math.max(0, this.crater[i] - a);
    if (this.spoil[i] > 0) this.spoil[i] = Math.max(0, this.spoil[i] - a * 2);
    this.touch(i);
    this.refreshWork(i);
    const sp = this.spoilCell(i);
    if (sp >= 0) { this.spoil[sp] = Math.min(1.2, this.spoil[sp] + a * 0.5); this.touch(sp); }
    if (this.kind[i] === K_DUGOUT) {
      const d = this.dugoutById(this.dugoutId[i]);
      if (d) this.checkDugout(d);
    }
    return a;
  }

  // Is there open trench (no earth wall) along the straight line from cell a to cell b?
  lineOpen(a, b) {
    let x0 = a % GW, y0 = (a / GW) | 0;
    const x1 = b % GW, y1 = (b / GW) | 0;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 400; guard++) {
      if (x0 === x1 && y0 === y1) return true;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
      if (x0 === x1 && y0 === y1) return true;
      if (this.depth[y0 * GW + x0] < 0.35) return false;
    }
    return false;
  }

  // Shell impact: collapses trench walls, makes craters, throws dirt.
  blast(wx, wy, r) {
    const cx = wx / CELL, cy = wy / CELL;
    const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(GW - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(GH - 1, Math.ceil(cy + r + 1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * GW + x;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
      if (d > 1.35) continue;
      if (this.kind[i] === K_DUGOUT && this.shelterAt(i)) continue;
      if (d <= 1) {
        const f = 1 - d;
        if (this.depth[i] > 0.1) {
          this.depth[i] = Math.max(0, this.depth[i] - 0.5 * f * f - 0.1 * f);
        } else {
          this.crater[i] = Math.min(1, this.crater[i] + 0.6 * f * f + 0.15);
        }
        this.scorch[i] = Math.min(1, this.scorch[i] + 0.8 * f + 0.1);
        this.spoil[i] = Math.max(0, this.spoil[i] - 0.3 * f);
      } else {
        this.spoil[i] = Math.min(1.1, this.spoil[i] + 0.18);
      }
      this.refreshWork(i);
      this.touch(i);
    }
  }

  makeCrater(cx, cy, r, s) {
    for (let y = Math.floor(cy - r * 1.4); y <= Math.ceil(cy + r * 1.4); y++) {
      for (let x = Math.floor(cx - r * 1.4); x <= Math.ceil(cx + r * 1.4); x++) {
        if (!this.inb(x, y)) continue;
        const i = y * GW + x;
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
        if (d < 1) {
          this.crater[i] = Math.max(this.crater[i], s * (1 - d * 0.7));
          this.scorch[i] = Math.max(this.scorch[i], s * 0.25 * (1 - d));
        } else if (d < 1.4) {
          this.spoil[i] = Math.min(1, this.spoil[i] + 0.25 * s);
        }
      }
    }
  }

  stampPath(pts, r, depth, dug) {
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, ay] = pts[k], [bx, by] = pts[k + 1];
      const len = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.ceil(len / 0.4));
      for (let s = 0; s <= steps; s++) {
        const px = ax + (bx - ax) * (s / steps), py = ay + (by - ay) * (s / steps);
        for (let y = Math.floor(py - r); y <= Math.ceil(py + r); y++) {
          for (let x = Math.floor(px - r); x <= Math.ceil(px + r); x++) {
            if (!this.inb(x, y)) continue;
            if (Math.hypot(x + 0.5 - px, y + 0.5 - py) > r) continue;
            const i = y * GW + x;
            this.kind[i] = K_TRENCH;
            this.target[i] = Math.max(this.target[i], depth);
            if (dug) this.depth[i] = Math.max(this.depth[i], depth);
            this.refreshWork(i);
          }
        }
      }
    }
  }

  generate() {
    // Enemy trench line along the top, already dug, with its parapet facing us (south).
    const pts = [];
    for (let x = -3, k = 0; x < GW + 6; k++) {
      pts.push([x, 5 + (k % 2 ? 2.6 : -0.6) + rand(-0.4, 0.4)]);
      x += rand(5, 8);
    }
    this.stampPath(pts, 1.1, 1.0, true);
    for (let x = 0; x < GW; x++) {
      for (let y = 1; y < 16; y++) {
        const i = this.idx(x, y);
        if (this.depth[i] > 0.5) continue;
        const up = this.depth[this.idx(x, y - 1)] > 0.5 || (y > 1 && this.depth[this.idx(x, y - 2)] > 0.5);
        if (up) this.spoil[i] = Math.max(this.spoil[i], 0.9);
      }
    }

    // Barbed wire belt in front of the enemy trench.
    const wirePts = [];
    for (let x = -10; x < GW * CELL + 20; x += rand(30, 60)) wirePts.push([x, 15 * CELL + rand(-10, 10)]);
    this.wire.push(wirePts);

    // Old shell holes in no man's land, a few scattered behind the line.
    const nml = GH * NO_MANS_LAND;
    for (let i = 0; i < 75; i++) this.makeCrater(rand(2, GW - 2), rand(10, nml), rand(1.2, 2.8), rand(0.5, 1));
    for (let i = 0; i < 10; i++) this.makeCrater(rand(4, GW - 4), rand(nml, GH * 0.9), rand(1, 1.8), rand(0.3, 0.6));

    // Shattered stumps out front, living bushes and trees in the rear.
    for (let i = 0; i < 16; i++) this.trees.push({ type: 'stump', x: rand(10, GW * CELL - 10), y: rand(12 * CELL, nml * CELL), r: rand(2, 3.5) });
    for (let i = 0; i < 26; i++) this.trees.push({ type: 'bush', x: rand(10, GW * CELL - 10), y: rand(GH * CELL * 0.62, GH * CELL - 10), r: rand(5, 11) });
    for (let i = 0; i < 6; i++) this.trees.push({ type: 'tree', x: rand(10, GW * CELL - 10), y: rand(GH * CELL * 0.8, GH * CELL - 6), r: rand(12, 18) });
  }
}
