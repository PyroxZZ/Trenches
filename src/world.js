// The ground: a grid of cells holding dig depth, blueprint target depth, owner team, spoil
// (dirt piles), craters and scorch marks, plus structures (dugouts, HQs, MG and mortar posts).
import { CELL, GW, GH, NML_START, NML_END, STRUCT, TRENCH_DEPTH } from './config.js';
import { clamp, rand } from './util.js';

export const K_GROUND = 0, K_TRENCH = 1, K_STRUCT = 2;
const EPS = 0.03;

export class World {
  constructor() {
    const n = GW * GH;
    this.depth = new Float32Array(n);   // how deep the cell is dug (1 = full fire trench)
    this.target = new Float32Array(n);  // blueprint depth ordered
    this.kind = new Uint8Array(n);
    this.owner = new Int8Array(n).fill(-1); // team that ordered the works
    this.spoil = new Float32Array(n);   // dirt thrown up (parapet)
    this.crater = new Float32Array(n);
    this.scorch = new Float32Array(n);
    this.claim = new Int32Array(n).fill(-1); // soldier id digging this cell
    this.structId = new Int16Array(n).fill(-1);
    // Barbed wire: how much is up (0..1), and which side ordered it. Laid like digging, cut by shells.
    this.wire = new Float32Array(n);
    this.wireOwn = new Int8Array(n).fill(-1);
    this.wireCells = new Set();
    // Trench pieces: a planned trench is cut into short pieces that a crew digs together. A piece
    // can only be worked once it joins something already dug (or it is a starting piece).
    this.segId = new Int32Array(n).fill(-1);
    this.segs = new Map();
    this.nextSeg = 1;
    this.structs = [];
    this.nextStruct = 1;
    this.work = [new Set(), new Set()]; // cells still to dig, per team
    this.dirty = new Set();  // cells whose terrain image needs redrawing
    this.trees = [];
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

  isWork(i) { return this.target[i] > this.depth[i] + EPS || (this.wireOwn[i] >= 0 && this.wire[i] < 1 - EPS); }
  isWire(i) { return this.wireOwn[i] >= 0 && !(this.target[i] > this.depth[i] + EPS); }
  refreshWork(i) {
    this.work[0].delete(i);
    this.work[1].delete(i);
    const o = this.owner[i] >= 0 ? this.owner[i] : this.wireOwn[i];
    if (o >= 0 && this.isWork(i)) this.work[o].add(i);
  }

  // How much protection standing in this cell gives (0 = open ground, 1 = full trench).
  cover(i) { return Math.max(this.depth[i], this.crater[i] * 0.6); }

  structById(id) {
    for (const s of this.structs) if (s.id === id) return s;
    return null;
  }
  structAt(i) { return this.structId[i] >= 0 ? this.structById(this.structId[i]) : null; }
  // A finished dugout or HQ: men inside are protected and hidden.
  shelterAt(i) {
    const s = this.structAt(i);
    return s && s.complete && (s.type === 'dugout' || s.type === 'hq') ? s : null;
  }

  addBlueprint(i, target, team) {
    if (this.kind[i] === K_STRUCT) return;
    if (this.owner[i] >= 0 && this.owner[i] !== team && this.depth[i] > 0.05) return; // someone else's trench
    if (target > this.target[i]) this.target[i] = target;
    this.clearWire(i);
    this.kind[i] = K_TRENCH;
    this.owner[i] = team;
    this.refreshWork(i);
  }

  clearWire(i) {
    if (this.wireOwn[i] < 0 && !this.wire[i]) return;
    this.wireOwn[i] = -1; this.wire[i] = 0; this.wireCells.delete(i);
  }

  addWire(i, team) {
    if (this.kind[i] !== K_GROUND || this.depth[i] > 0.2) return; // wire goes on open ground
    if (this.wireOwn[i] >= 0 && this.wireOwn[i] !== team) return;
    this.wireOwn[i] = team;
    this.wireCells.add(i);
    this.refreshWork(i);
  }

  // Returns what was taken off the plan, so its supply can be refunded.
  eraseCell(i, team) {
    if (this.wireOwn[i] === team) {
      const unbuilt = this.wire[i] < 0.5;
      this.wireOwn[i] = -1; this.wire[i] = 0; this.wireCells.delete(i);
      this.refreshWork(i);
      return unbuilt ? { wire: 1 } : null;
    }
    if (this.owner[i] !== team || !this.isWork(i)) return null;
    if (this.kind[i] === K_STRUCT) {
      const s = this.structAt(i);
      if (s && s.type !== 'hq' && !s.complete) {
        const untouched = s.cells.every((c) => this.depth[c] < 0.1);
        this.removeStruct(s);
        return untouched ? { struct: s.type } : null;
      }
      return null;
    }
    const fresh = this.depth[i] <= 0.05 ? (this.target[i] >= 0.9 ? 'trench' : 'crawl') : null;
    this.target[i] = this.depth[i] > 0.05 ? this.depth[i] : 0;
    if (this.depth[i] <= 0.05) { this.kind[i] = K_GROUND; this.owner[i] = -1; }
    if (this.segId[i] >= 0) {
      const sg = this.segs.get(this.segId[i]);
      this.segId[i] = -1;
      if (sg) { sg.cells = sg.cells.filter((c) => c !== i); if (!sg.cells.length) this.segs.delete(sg.id); }
    }
    this.refreshWork(i);
    return fresh ? { [fresh]: 1 } : null;
  }

  canPlace(type, cx, cy) {
    const { w, h } = STRUCT[type];
    const x0 = cx - (w >> 1), y0 = cy - (h >> 1);
    if (x0 < 1 || y0 < 1 || x0 + w >= GW - 1 || y0 + h >= GH - 1) return false;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      if (this.kind[this.idx(x, y)] === K_STRUCT) return false;
    }
    return true;
  }

  placeStruct(type, team, cx, cy, built = false) {
    if (!this.canPlace(type, cx, cy)) return null;
    const { w, h, depth } = STRUCT[type];
    const x0 = cx - (w >> 1), y0 = cy - (h >> 1);
    const s = { id: this.nextStruct++, type, team, x0, y0, w, h, cells: [], complete: false, hp: 1, crew: [], target: null, cd: 0, aim: team === 0 ? 0 : Math.PI, burst: 0 };
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = this.idx(x, y);
      s.cells.push(i);
      this.kind[i] = K_STRUCT;
      this.structId[i] = s.id;
      this.owner[i] = team;
      this.clearWire(i);
      this.target[i] = Math.max(this.target[i], depth);
      if (built) this.depth[i] = this.target[i];
      this.refreshWork(i);
      this.touch(i);
    }
    this.structs.push(s);
    this.checkStruct(s);
    return s;
  }

  removeStruct(s) {
    for (const i of s.cells) {
      this.structId[i] = -1;
      const dug = this.depth[i] > 0.05;
      this.target[i] = dug ? this.depth[i] : 0;
      this.kind[i] = dug ? K_TRENCH : K_GROUND;
      if (!dug) this.owner[i] = -1;
      this.refreshWork(i);
      this.touch(i);
    }
    this.structs.splice(this.structs.indexOf(s), 1);
  }

  checkStruct(s) {
    s.complete = s.cells.every((c) => this.depth[c] >= this.target[c] - EPS - 0.01);
  }

  // A heavy hit wrecks the structure: it caves in and must be dug out again.
  wreckStruct(s) {
    for (const i of s.cells) {
      this.depth[i] *= 0.35;
      this.spoil[i] = Math.min(1, this.spoil[i] + 0.3);
      this.refreshWork(i);
      this.touch(i);
    }
    s.complete = false;
    s.hp = 1;
    s.art = null;
  }

  // Where the dirt from digging cell i goes: the nearest open cell towards the enemy,
  // which builds the parapet. Falls back to the rear.
  spoilCell(i) {
    const x = i % GW, y = (i / GW) | 0;
    const dir = this.owner[i] === 1 ? -1 : 1;
    for (const d of [dir, -dir]) {
      for (let k = 1; k <= 4; k++) {
        const xx = x + d * k;
        if (xx < 0 || xx >= GW) break;
        const j = y * GW + xx;
        if (this.target[j] <= 0 && this.depth[j] < 0.1) return j;
      }
    }
    return -1;
  }

  dig(i, amt) {
    if (this.isWire(i)) {
      // Knocking in pickets and stringing wire.
      const a = Math.min(1 - this.wire[i], amt * 0.9);
      this.wire[i] += a;
      this.refreshWork(i);
      return a;
    }
    const sg = this.segId[i] >= 0 ? this.segs.get(this.segId[i]) : null;
    if (!sg) return this.digOne(i, amt);
    // A trench piece deepens all along its length together: every man's work is shared out.
    const open = sg.cells.filter((c) => this.target[c] - this.depth[c] > 0);
    if (!open.length) { this.finishSeg(sg); return 0; }
    let got = 0;
    for (const c of open) got += this.digOne(c, amt / open.length);
    if (sg.cells.every((c) => this.depth[c] >= this.target[c] - EPS)) this.finishSeg(sg);
    return got;
  }

  digOne(i, amt) {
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
    if (this.kind[i] === K_STRUCT) {
      const s = this.structAt(i);
      if (s) this.checkStruct(s);
    }
    return a;
  }

  // ---- trench pieces
  addSeg(cells, team, target, start) {
    const own = cells.filter((c) => this.segId[c] < 0 && this.owner[c] === team && this.kind[c] === 1 && this.target[c] > this.depth[c] + EPS);
    if (!own.length) return null;
    const sg = { id: this.nextSeg++, team, cells: own, target, start };
    for (const c of own) this.segId[c] = sg.id;
    this.segs.set(sg.id, sg);
    return sg;
  }

  finishSeg(sg) {
    for (const c of sg.cells) if (this.segId[c] === sg.id) this.segId[c] = -1;
    this.segs.delete(sg.id);
  }

  // Does this piece join dug trench (or a dugout or pit) at any of its edges?
  segJoined(sg) {
    const need = Math.min(TRENCH_DEPTH, sg.target) - 0.05;
    for (const c of sg.cells) {
      if (this.depth[c] >= need) return true;
      const x = c % GW, y = (c / GW) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= GW || yy >= GH) continue;
        const j = yy * GW + xx;
        if (this.segId[j] === sg.id) continue;
        if (this.depth[j] >= need) return true;
      }
    }
    return false;
  }

  segOpen(sg) { return sg.start || this.segJoined(sg); }

  // May this work square be dug yet? Squares of a trench piece wait until the piece is joined up.
  canWork(i, cache) {
    const id = this.segId[i];
    if (id < 0) return true;
    if (cache && cache.has(id)) return cache.get(id);
    const sg = this.segs.get(id);
    const ok = !sg || this.segOpen(sg);
    if (cache) cache.set(id, ok);
    return ok;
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

  // Shell impact: collapses trench walls, makes craters, throws dirt. Finished structures are
  // handled by the caller (they take hit points instead).
  blast(wx, wy, r) {
    const cx = wx / CELL, cy = wy / CELL;
    const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(GW - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(GH - 1, Math.ceil(cy + r + 1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * GW + x;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
      if (d > 1.35) continue;
      const st = this.structAt(i);
      if (st && st.complete) continue;
      if (d <= 1) {
        const f = 1 - d;
        if (this.depth[i] > 0.1) {
          // Trenches shrug off most of a blast: a direct hit only caves in part of the wall.
          const fall = 0.28 * f * f + 0.04 * f;
          this.depth[i] = Math.max(0, this.depth[i] - fall);
          this.spoil[i] = Math.min(1.1, this.spoil[i] + fall * 1.5);
        }
        else this.crater[i] = Math.min(1, this.crater[i] + 0.6 * f * f + 0.15);
        this.scorch[i] = Math.min(1, this.scorch[i] + 0.8 * f + 0.1);
        if (this.depth[i] <= 0.1) this.spoil[i] = Math.max(0, this.spoil[i] - 0.3 * f);
        if (this.wire[i] > 0) this.wire[i] = Math.max(0, this.wire[i] - (1.4 * f + 0.2));
      } else {
        this.spoil[i] = Math.min(1.1, this.spoil[i] + 0.18);
      }
      this.refreshWork(i);
      this.touch(i);
    }
  }

  // Is this structure joined to its side's trench system? Dug-in works are far tougher.
  dugIn(st) {
    for (let y = st.y0 - 1; y <= st.y0 + st.h; y++) {
      for (let x = st.x0 - 1; x <= st.x0 + st.w; x++) {
        if (!this.inb(x, y)) continue;
        if (x >= st.x0 && x < st.x0 + st.w && y >= st.y0 && y < st.y0 + st.h) continue;
        const i = y * GW + x;
        if (this.kind[i] === K_TRENCH && this.owner[i] === st.team && this.depth[i] > 0.5) return true;
        const o = this.structAt(i);
        if (o && o !== st && o.team === st.team && o.complete && o.type !== 'hq') return true;
      }
    }
    return false;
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

  generate() {
    const a = GW * NML_START, b = GW * NML_END;
    const k = (GW * GH) / (240 * 120); // fewer features on a smaller map
    // Old shell holes in no man's land, a few scattered behind each line.
    for (let i = 0; i < 90 * k; i++) this.makeCrater(rand(a - 4, b + 4), rand(3, GH - 3), rand(1.2, 2.8), rand(0.5, 1));
    for (let i = 0; i < 14 * k; i++) this.makeCrater(rand(6, GW - 6), rand(4, GH - 4), rand(1, 1.8), rand(0.3, 0.6));
    // Shattered stumps out front, living bushes and trees in the rear areas.
    for (let i = 0; i < 18 * k; i++) this.trees.push({ type: 'stump', x: rand(a, b) * CELL, y: rand(4, GH - 4) * CELL, r: rand(2, 3.5) });
    for (let i = 0; i < 36 * k; i++) {
      const left = i % 2 === 0;
      const x = left ? rand(2, a - 12) : rand(b + 12, GW - 2);
      this.trees.push({ type: 'bush', x: x * CELL, y: rand(3, GH - 3) * CELL, r: rand(5, 11) });
    }
    for (let i = 0; i < 8; i++) {
      const x = i % 2 === 0 ? rand(2, 14) : rand(GW - 14, GW - 2);
      this.trees.push({ type: 'tree', x: x * CELL, y: rand(4, GH - 4) * CELL, r: rand(12, 18) });
    }
  }
}
