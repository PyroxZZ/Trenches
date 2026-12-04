// The game: two sides facing each other left and right. Each turn has two phases:
//   NIGHT (plan)    — time is frozen; each side gives orders: dig, build posts, move or attack, fire.
//   DAY (resolve)   — TURN_TIME seconds where both sides' orders play out at once.
// Every player action is a command object passed to issue(). The AI opponent issues the same
// commands, and the simulation only uses seeded randomness, so a server can later run the same
// game for two human players.
import { CELL, GW, GH, TS, WORLD_W, WORLD_H, DEPTH, TRENCH_DEPTH, NML_START, NML_END, BUILD_LIMIT, TURN_TIME, START_SQUADS, MAX_SQUADS, REINFORCE_EVERY, RANGE, STRUCT, GUN_RELOAD, POST_TYPES, SPOT_RANGE, AMMO_RANGE, SUPPLY_START, SUPPLY_INCOME, SUPPLY_PER_FOB, COST, UNITS, FOB_R, FOB_TAKE, fwd, fwdX } from './config.js';
import { clamp, rand, pick, gauss, random, setSeed, angDiff, turnToward } from './util.js';
import { World, K_STRUCT } from './world.js';
import { TerrainRenderer } from './terrain.js';
import { Soldier, BARK, resetSoldierIds } from './soldier.js';
import { drawSoldier } from './drawSoldier.js';
import { FX } from './effects.js';
import { GameAudio } from './audio.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { AIPlayer } from './ai.js';
import { findPath } from './path.js';
import { renderDugout, renderBunker, renderPost, renderAmmo, dugoutPoints } from './art.js';

const STEP = 1 / 60;
const BODY_STAY = 12;  // seconds a body lies before it starts to fade
const BODY_FADE = 4;
const SEG_LEN = 3;     // trench piece length, in squares along the line
const SEG_STARTS = 5;  // on your own ground, every fifth piece of a long line can be started fresh
const DG = 4; // danger map bucket size in cells
const NAMES = [['1st Section', '2nd Section', '3rd Section', '4th Section', '5th Section', '6th Section'],
  ['Enemy 1st', 'Enemy 2nd', 'Enemy 3rd', 'Enemy 4th', 'Enemy 5th', 'Enemy 6th']];
export const TEAM_COL = ['#a9c8e6', '#e8907c'];
const STRUCT_NAME = { dugout: 'Dugout', mg: 'MG post', ammo: 'Ammo store', fob: 'Forward base' };
const ORDER_TOOLS = new Set(['order', 'fire', 'barrage']);
export const BUILD_TOOLS = { dugout: 'dugout', mg: 'mg', ammo: 'ammo', fob: 'fob' };

export class Game {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.seed = opts.seed || 20261204;
    setSeed(this.seed);
    resetSoldierIds();
    this.world = new World();
    this.world.generate();
    this.fx = new FX();
    this.audio = new GameAudio();
    this.soldiers = [];
    this.squads = [];
    this.live = [[], []];
    this.time = 0;
    this.speed = 1;
    this.paused = false;
    this.phase = 'plan';
    this.turn = 1;
    this.turnT = 0;
    this.team = 0; // the side this screen plays
    this.ai = [null, new AIPlayer(1)];
    if (opts.aiBoth) this.ai[0] = new AIPlayer(0);
    this.log = [];
    this.barrages = [];             // barrages ordered for this turn
    this.shells = [];
    this.capture = [0, 0];          // seconds the enemy has held each side's HQ
    this.supply = [SUPPLY_START, SUPPLY_START];
    this.terrKey = ''; this.terr = null; this.terrPath = null;
    this.winner = -1;
    this.cam = { x: WORLD_W * 0.18, y: WORLD_H * 0.5, zoom: 2 };
    this.minZoom = 0.5; this.maxZoom = 6;
    this.tool = 'trench';
    this.selected = null;
    this.hover = null;
    this.ghost = null;
    this.dw = Math.ceil(GW / DG); this.dh = Math.ceil(GH / DG);
    this.danger = new Float32Array(this.dw * this.dh);
    this.dangerT = 0;
    this.shake = 0;
    this.lastScrape = 0; this.lastCrack = 0;
    this.crewT = 0;
    this.costCalm = (i) => this.cellCost(i, false);
    this.costFear = (i) => this.cellCost(i, true);
    // Climbing out of or down into a trench costs as much as walking ~7 cells, so men follow the
    // trench lines and only go over the top when it is really the shorter way.
    this.edgeCost = (a, b) => ((this.world.depth[a] >= TRENCH_DEPTH) !== (this.world.depth[b] >= TRENCH_DEPTH) ? 7 : 0);

    this.setupSides();
    this.terrain = new TerrainRenderer(this.world);
    this.hatch = this.makeHatch();
    this.firstResize = true;
    this.resize();
    addEventListener('resize', () => this.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 300));
    if (window.visualViewport) visualViewport.addEventListener('resize', () => this.resize());
    if (window.ResizeObserver) new ResizeObserver(() => this.resize()).observe(canvas);
    this.input = new Input(this, canvas);
    this.ui = new UI(this);
  }

  // ---------------------------------------------------------------- setup
  frontX(team) { return Math.round(GW * (team === 0 ? NML_START - 0.03 : NML_END + 0.03)); }

  // The field starts empty: each side has only a small supply bunker at its rear edge, where
  // the men and supplies come in. Everything else is dug during the game.
  bunkerPos(team) { return [team === 0 ? 16 : GW - 17, GH >> 1]; }

  setupSides() {
    const w = this.world;
    for (const team of [0, 1]) {
      const [hx, hy] = this.bunkerPos(team);
      w.placeStruct('hq', team, hx, hy, true);
      for (const s of w.structs) w.checkStruct(s);
      for (let k = 0; k < START_SQUADS; k++) {
        const x = (hx + fwdX(team) * 9) * CELL, y = (hy + (k === 0 ? -9 : 9)) * CELL;
        const sq = this.spawnSquad(team, x, y);
        this.assignSlots(sq, x, y, 'hold');
        for (const m of sq.members) { const [mx, my] = w.center(m.slot); m.x = mx + rand(-2, 2); m.y = my + rand(-2, 2); }
      }
    }
  }

  // Mark the cells of a trench for digging. The line is snapped to the grid (see snapPath), so
  // what the player sees in the preview is exactly what gets dug.
  stampLine(team, pts, width, depth) {
    const w = this.world;
    const nodes = snapPath(pts, width);
    const cells = [...gridCells(nodes, width)].filter((i) => this.canDigAt(team, i % GW));
    // Pay for the squares that are new work.
    const fresh = cells.filter((i) => w.kind[i] !== K_STRUCT && w.target[i] < depth - 0.01 && !(w.owner[i] >= 0 && w.owner[i] !== team && w.depth[i] > 0.05));
    const cost = fresh.length * (depth >= 0.9 ? COST.trench : COST.crawl);
    if (!this.pay(team, cost)) return false;
    for (const i of cells) w.addBlueprint(i, depth, team);
    // Cut the line into pieces about three squares long, by distance along the line.
    const along = (i) => {
      const px = (i % GW) + 0.5, py = ((i / GW) | 0) + 0.5;
      let best = 1e9, bt = 0, acc = 0;
      for (let k = 0; k < Math.max(1, nodes.length - 1); k++) {
        const a = nodes[k], b = nodes[k + 1] || a;
        const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
        const t = L ? clamp(((px - a.x) * dx + (py - a.y) * dy) / (L * L), 0, 1) : 0;
        const d = Math.hypot(px - a.x - dx * t, py - a.y - dy * t);
        if (d < best) { best = d; bt = acc + t * L; }
        acc += L;
      }
      return bt;
    };
    this.lastCost = cost;
    const groups = new Map();
    for (const i of cells) {
      const k = Math.floor(along(i) / SEG_LEN);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(i);
    }
    const keys = [...groups.keys()].sort((a, b) => a - b);
    if (!keys.length) return true;
    const fx = fwdX(team);
    const ownGround = (x) => (team === 0 ? x < GW * NML_START : x >= GW * NML_END);
    const segs = keys.map((k) => ({ k, sg: w.addSeg(groups.get(k), team, depth, false) })).filter((o) => o.sg);
    if (!segs.length) return true;
    // If the new line doesn't join any dug trench, someone has to break ground: at its rear end,
    // and (on your own side of no man's land) every few pieces so long lines go up in parallel.
    const joined = segs.some((o) => w.segJoined(o.sg));
    const midX = (sg) => sg.cells.reduce((a, c) => a + (c % GW), 0) / sg.cells.length;
    if (!joined) {
      const a = segs[0].sg, b = segs[segs.length - 1].sg;
      (midX(a) * fx <= midX(b) * fx ? a : b).start = true;
    }
    for (const o of segs) if (o.k % SEG_STARTS === 0 && ownGround(midX(o.sg))) o.sg.start = true;
    return true;
  }

  // ---- Territory. Each side holds its own ground behind no man's land. A finished forward base
  // claims everything within FOB_R squares of it, the nearest base winning where claims overlap.
  // Works (posts, dugouts, bases) can only be built on ground you hold; trenches go anywhere.
  terrOwner(x, y) {
    let best = -1, bd = FOB_R * FOB_R + 0.01;
    for (const p of this.fobs()) {
      const dx = x + 0.5 - (p.x0 + p.w / 2), dy = y + 0.5 - (p.y0 + p.h / 2), d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = p.team; }
    }
    if (best >= 0) return best;
    if (x < GW * NML_START) return 0;
    if (x >= GW * NML_END) return 1;
    return -1;
  }
  fobs() { return this.world.structs.filter((p) => p.type === 'fob' && p.complete); }
  canBuildAt(team, x, y = GH >> 1) { return this.terrOwner(x, y) === team; }
  // Every forward base adds to the supply a side gets each night.
  income(team) { return SUPPLY_INCOME + SUPPLY_PER_FOB * this.fobs().filter((p) => p.team === team).length; }
  pay(team, amt) {
    if (this.supply[team] + 1e-6 < amt) return false;
    this.supply[team] -= amt;
    return true;
  }

  // The territory map, rebuilt whenever a forward base is finished or lost.
  territory() {
    const key = this.fobs().map((p) => p.id + ':' + p.team).join(',');
    if (this.terr && key === this.terrKey) return this.terr;
    this.terrKey = key;
    const t = this.terr = new Int8Array(GW * GH);
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) t[y * GW + x] = this.terrOwner(x, y);
    // Outline of each side's ground, for drawing.
    this.terrPath = [new Path2D(), new Path2D()];
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const o = t[y * GW + x];
      if (o < 0) continue;
      const P = this.terrPath[o];
      if (x + 1 < GW && t[y * GW + x + 1] !== o) { P.moveTo((x + 1) * CELL, y * CELL); P.lineTo((x + 1) * CELL, (y + 1) * CELL); }
      if (x > 0 && t[y * GW + x - 1] !== o) { P.moveTo(x * CELL, y * CELL); P.lineTo(x * CELL, (y + 1) * CELL); }
      if (y + 1 < GH && t[(y + 1) * GW + x] !== o) { P.moveTo(x * CELL, (y + 1) * CELL); P.lineTo((x + 1) * CELL, (y + 1) * CELL); }
      if (y > 0 && t[(y - 1) * GW + x] !== o) { P.moveTo(x * CELL, y * CELL); P.lineTo((x + 1) * CELL, y * CELL); }
    }
    return t;
  }
  // Trenches and wire can be dug anywhere on the map.
  canDigAt() { return true; }

  resize() {
    // Use the canvas's real on-screen size. On iPad home-screen apps 100vh and innerHeight can differ,
    // which stretched the image and made drawing land below the Pencil.
    const r = this.canvas.getBoundingClientRect();
    this.vw = r.width || innerWidth; this.vh = r.height || innerHeight;
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.round(this.vw * this.dpr);
    this.canvas.height = Math.round(this.vh * this.dpr);
    this.minZoom = Math.max(this.vw / WORLD_W, this.vh / WORLD_H);
    if (this.firstResize) {
      this.firstResize = false;
      this.cam.zoom = clamp(this.vw / (70 * CELL), 1.2, 4);
    }
    this.clampCam();
  }

  makeHatch() {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const x = c.getContext('2d');
    x.strokeStyle = 'rgba(245,238,215,0.9)';
    x.lineWidth = 2;
    x.beginPath();
    for (let k = -16; k <= 32; k += 8) { x.moveTo(k, 16); x.lineTo(k + 16, 0); }
    x.stroke();
    const p = this.ctx.createPattern(c, 'repeat');
    if (p && p.setTransform && typeof DOMMatrix !== 'undefined') p.setTransform(new DOMMatrix().scale(0.5));
    return p;
  }

  spawnSquad(team, x, y, kind = 'rifle') {
    if (!this.canSpawn(team)) return null;
    const n = this.squads.filter((s) => s.team === team).length;
    const tag = kind === 'rifle' ? '' : ' ' + UNITS[kind].name;
    const name = NAMES[team][n % 6].replace(' Section', '') + (kind === 'rifle' && team === 0 ? ' Section' : tag);
    const sq = { id: this.squads.length, n, team, kind, name, nco: null, members: [], cd: 2, order: null, call: null, leaderless: 0 };
    for (let k = 0; k < UNITS[kind].men; k++) {
      const s = new Soldier(x + rand(-30, 30) * 0.3, y + rand(-24, 24), sq, k === 0);
      sq.members.push(s);
      this.soldiers.push(s);
    }
    sq.nco = sq.members[0];
    this.squads.push(sq);
    return sq;
  }

  canSpawn(team) {
    return this.squads.filter((s) => s.team === team && s.members.some((m) => m.alive && !m.downed)).length < MAX_SQUADS;
  }

  // Where bought sections come in: the forward base nearest the enemy, or else the supply bunker.
  entryPoint(team) {
    const d = fwdX(team);
    let best = null;
    for (const p of this.world.structs) {
      if (p.type !== 'fob' || p.team !== team || !p.complete || (p.cap || 0) > 0) continue;
      if (!best || p.x0 * d > best.x0 * d) best = p;
    }
    if (best) { const [x, y] = this.postCenter(best); return { x: x - d * CELL * 3, y, base: best }; }
    const [hx, hy] = this.bunkerPos(team);
    return { x: (hx + d * 3) * CELL, y: hy * CELL, base: null };
  }

  // New sections march in from the rear edge every few turns.
  reinforce(team) {
    // They come up through the supply bunker.
    const [hx, hy] = this.bunkerPos(team);
    const x = (hx + fwdX(team) * 3) * CELL, y = hy * CELL;
    const sq = this.spawnSquad(team, x, y);
    if (!sq) return null;
    this.assignSlots(sq, x + fwdX(team) * CELL * 8, y + rand(-12, 12) * CELL, 'hold');
    sq.nco.say(this, 'Reinforcements, reporting!', true);
    return sq;
  }

  // ---------------------------------------------------------------- commands
  // Everything a player can do goes through here, so a networked game only has to exchange these.
  issue(cmd) {
    if (this.phase !== 'plan' || cmd.team === undefined) return false;
    const ok = this.apply(cmd);
    if (ok) this.log.push({ turn: this.turn, ...cmd });
    return ok;
  }

  apply(c) {
    const w = this.world;
    switch (c.t) {
      case 'dig':
        return this.stampLine(c.team, c.pts, c.w || (c.r >= 0.9 ? 2 : 1), c.depth);
      case 'wire': {
        const cells = [...gridCells(snapPath(c.pts, 1), 1)].filter((i) => w.kind[i] === 0 && w.depth[i] <= 0.2 && w.wireOwn[i] < 0);
        if (!this.pay(c.team, cells.length * COST.wire)) return false;
        this.lastCost = cells.length * COST.wire;
        for (const i of cells) w.addWire(i, c.team);
        return true;
      }
      case 'build': {
        if (!BUILD_TOOLS[c.kind] || !this.canBuildAt(c.team, c.cx, c.cy) || !w.canPlace(c.kind, c.cx, c.cy)) return false;
        if (!this.pay(c.team, COST[c.kind])) return false;
        return !!w.placeStruct(c.kind, c.team, c.cx, c.cy);
      }
      case 'erase': {
        const r = 1.6, cx = c.x / CELL, cy = c.y / CELL;
        let back = 0;
        for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
          for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
            if (!w.inb(x, y) || Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r) continue;
            const got = w.eraseCell(y * GW + x, c.team);
            if (!got) continue;
            if (got.struct) back += COST[got.struct] || 0;
            else for (const k in got) back += COST[k] || 0;
          }
        }
        this.supply[c.team] += back;
        return true;
      }
      case 'buy': {
        const u = UNITS[c.kind];
        if (!u || !this.canSpawn(c.team) || !this.pay(c.team, u.cost)) return false;
        const e = this.entryPoint(c.team);
        const sq = this.spawnSquad(c.team, e.x, e.y, c.kind);
        if (!sq) { this.supply[c.team] += u.cost; return false; }
        this.assignSlots(sq, e.x - fwdX(c.team) * CELL * 3, e.y, 'hold');
        for (const m of sq.members) { const [mx, my] = w.center(m.slot); m.x = (m.x + mx) / 2; m.y = (m.y + my) / 2; }
        sq.nco.say(this, 'Reinforcements, reporting!', true);
        return true;
      }
      case 'order': {
        const sq = this.squads[c.squad];
        if (!sq || sq.team !== c.team) return false;
        if (c.kind === 'hold') { sq.order = null; return true; }
        this.assignSlots(sq, c.x, c.y, c.kind);
        return true;
      }
      case 'fire': {
        // Every mortar of this side that can reach the point fires on it this turn.
        let n = 0;
        for (const p of w.structs) {
          if (p.team !== c.team || p.type !== 'mortar') continue;
          const [px, py] = this.postCenter(p);
          if (Math.hypot(c.x - px, c.y - py) / CELL > this.mortarRange(c.team, c.x, c.y)) continue;
          p.mission = { x: c.x, y: c.y, shots: 0 };
          n++;
        }
        return n > 0;
      }
      case 'barrage': {
        // Every gun that is crewed and loaded joins in. Each then needs GUN_RELOAD turns.
        const guns = this.gunsReady(c.team);
        if (!guns.length || this.barrages.some((b) => b.team === c.team)) return false;
        guns.forEach((p, k) => {
          p.readyTurn = this.turn + (this.ammoNear(p) ? GUN_RELOAD - 1 : GUN_RELOAD);
          this.barrages.push({ team: c.team, gun: p, x: c.x, y: c.y, n: 9, next: 2 + k * 0.4 + rand(0, 1) });
        });
        return true;
      }
    }
    return false;
  }

  guns(team) { return this.world.structs.filter((p) => p.type === 'gun' && p.team === team && p.complete); }
  // A manned observation post near a point: mortars reach further and all fire falls tighter there.
  spotted(team, x, y) {
    for (const p of this.world.structs) {
      if (p.type !== 'obs' || p.team !== team || !p.complete || !p.manned) continue;
      const [cx, cy] = this.postCenter(p);
      if (Math.hypot(x - cx, y - cy) / CELL < SPOT_RANGE) return true;
    }
    return false;
  }
  mortarRange(team, x, y) { return RANGE.mortar * (this.spotted(team, x, y) ? 1.4 : 1); }
  // An intact ammunition store close by: the crew never waits on ammunition.
  ammoNear(p) {
    const [cx, cy] = this.postCenter(p);
    for (const a of this.world.structs) {
      if (a.type !== 'ammo' || a.team !== p.team || !a.complete) continue;
      const [ax, ay] = this.postCenter(a);
      if (Math.hypot(ax - cx, ay - cy) / CELL < AMMO_RANGE) return true;
    }
    return false;
  }

  gunsReady(team) { return this.guns(team).filter((p) => p.crew.length > 0 && (p.readyTurn || 0) <= this.turn); }

  // Where each man of a section should go. Holding or moving: the best covered cells round the
  // point, spaced out. Attacking: first a line abreast at a rally point in their own forward
  // trench (or where they stand), then a line abreast across the objective, in its trench if any.
  assignSlots(sq, x, y, kind) {
    const w = this.world;
    const men = sq.members.filter((m) => m.alive && !m.downed && !m.post);
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    const from = this.squadCentre(sq);
    sq.order = kind === 'hold' ? null : { kind, x, y, from, turn: this.turn };
    sq.saidTaken = false;
    const enemyTrench = (i) => w.owner[i] === 1 - sq.team && w.depth[i] > 0.4;
    const ownTrench = (i) => w.owner[i] === sq.team && w.depth[i] > 0.4;
    const line = (lx, ly, R, score) => {
      const taken = [];
      const freeOf = (i) => taken.every((j) => Math.hypot((i % GW) - (j % GW), ((i / GW) | 0) - ((j / GW) | 0)) >= 1.9);
      return men.map((m, k) => {
        const oy = kind === 'attack' ? (k - (men.length - 1) / 2) * 2.4 : 0;
        let best = -1, bs = -1e9;
        for (let yy = Math.round(ly + oy - R); yy <= ly + oy + R; yy++) {
          for (let xx = Math.round(lx - R); xx <= lx + R; xx++) {
            if (!w.inb(xx, yy)) continue;
            const i = yy * GW + xx;
            const d = Math.hypot(xx - lx, yy - ly - oy);
            if (d > R || !freeOf(i)) continue;
            const st = w.structAt(i);
            let s = score(i) - d * 0.35;
            if (st && st.type !== 'dugout') s -= 4; // keep out of posts and the HQ
            if (w.isWork(i)) s -= 0.5;
            if (s > bs) { bs = s; best = i; }
          }
        }
        if (best < 0) best = w.cellOf((lx + 0.5) * CELL, (ly + oy + 0.5) * CELL);
        taken.push(best);
        return best;
      });
    };
    if (kind !== 'attack') {
      const slots = line(cx, cy, 7, (i) => w.cover(i) * 3);
      men.forEach((m, k) => this.setSlot(m, slots[k], kind));
      return;
    }
    // Two sections sent at the same spot go side by side on a broader front, not on top of each other.
    const span = men.length * 1.2 + 2;
    let ccy = cy;
    for (let guard = 0; guard < 4; guard++) {
      const clash = this.squads.find((q) => q !== sq && q.team === sq.team && q.order && q.order.kind === 'attack' &&
        Math.abs(q.order.x / CELL - cx) < 12 && Math.abs(q.order.cy - ccy) < (q.order.span + span) * 0.45);
      if (!clash) break;
      const dir = ccy >= clash.order.cy ? 1 : -1;
      const gap = (clash.order.span + span) / 2;
      ccy = clash.order.cy + dir * gap;
      if (ccy < 3 || ccy > GH - 4) ccy = clash.order.cy - dir * gap;
    }
    ccy = clamp(Math.round(ccy), 3, GH - 4);
    // Charge line: strongly prefer the enemy's own trench, so the men jump in and take it.
    const slots = line(cx, ccy, 4, (i) => w.cover(i) * 3 + (enemyTrench(i) ? 3 : 0));
    // Rally point: the most forward friendly trench between the section and the objective,
    // near the line of attack. Failing that, they form up where they are.
    const d = fwdX(sq.team);
    const sx = from ? from.x / CELL : cx;
    const fy = clamp(ccy, 4, GH - 5);
    let rx = null;
    for (let xx = Math.round(sx); (cx - xx) * d > 0; xx += d) {
      for (let yy = fy - 8; yy <= fy + 8; yy++) {
        if (w.inb(xx, yy) && ownTrench(yy * GW + xx)) { rx = xx; break; }
      }
    }
    if (rx === null) rx = Math.round(sx);
    const o = sq.order;
    o.rx = rx; o.ry = fy; o.t = 0; o.lineP = 0; o.cy = ccy; o.span = span;
    o.phase = (cx - rx) * d >= 10 ? 'form' : 'charge';
    const form = o.phase === 'form' ? line(rx, fy, 3, (i) => w.cover(i) * 3 + (ownTrench(i) ? 1 : 0)) : null;
    men.forEach((m, k) => {
      this.setSlot(m, slots[k], kind);
      m.formSlot = form ? form[k] : -1;
      m.formed = !form;
    });
  }

  setSlot(m, i, kind) {
    m.slot = i;
    m.slotReached = kind === 'hold';
    m.arrived = kind !== 'attack';
    m.pinned = false;
    m.thinkT = Math.min(m.thinkT, rand(0.1, 0.6));
  }

  // Attacks: a section forms up at its rally point, waits for the others forming up near it,
  // then goes over together and keeps a ragged line on the way across.
  updateAttacks(dt) {
    const forming = this.squads.filter((sq) => sq.order && sq.order.kind === 'attack');
    for (const sq of forming) {
      const o = sq.order;
      o.t += dt;
      const men = sq.members.filter((m) => m.alive && !m.downed && !m.post);
      if (!men.length) continue;
      const d = fwdX(sq.team);
      if (o.phase === 'form') {
        const formed = men.filter((m) => m.formed).length;
        o.ready = formed >= men.length * 0.7 || o.t > 14;
        // Our own guns still firing on the objective: wait for the barrage to lift, then go at once,
        // while the defenders are still shaken.
        // They go over during the last few rounds, so they reach the trench just as it lifts.
        const shelling = this.barrages.some((b) => b.team === sq.team && b.n > 3 && Math.hypot(b.x - o.x, b.y - o.y) / CELL < 16);
        if (shelling && o.t < 34) {
          o.ready = false;
          if (!o.saidWait && formed >= men.length * 0.5 && sq.nco && sq.nco.alive && !sq.nco.downed) {
            o.saidWait = true;
            sq.nco.say(this, pick(['Wait for the guns to lift!', 'Not yet, lads…', 'Steady… let the guns work.']), true);
          }
        }
        if (!o.saidForm && formed >= 1 && sq.nco && sq.nco.alive && !sq.nco.downed) {
          o.saidForm = true;
          sq.nco.say(this, pick(['Form up on me!', 'Line up, lads!', 'Wait for the whistle!', 'Fix bayonets…']), true);
        }
        // Go together with any other section forming up nearby.
        const mates = forming.filter((q) => q !== sq && q.team === sq.team && q.order.phase === 'form' && Math.abs(q.order.ry - o.ry) < 30);
        const allReady = o.ready && mates.every((q) => q.order.ready || q.order.t > 22);
        if (allReady && o.t > 2.5) {
          for (const q of [sq, ...mates]) {
            if (!q.order.ready && q.order.t <= 22) continue;
            q.order.phase = 'charge';
            q.order.t = 0;
            const n = q.nco;
            if (n && n.alive && !n.downed) {
              n.say(this, BARK.attack, true);
              const { vol, pan } = this.audioPos(n.x, n.y);
              this.audio.blow(vol, pan);
            }
            for (const m of q.members) if (m.alive) { m.thinkT = rand(0, 0.5); m.fear = Math.max(0, m.fear - 0.1); }
          }
        }
        continue;
      }
      // Charging: where the line is, measured forward from the rally point.
      const ps = men.filter((m) => m.action === 'advance' && !m.pinned).map((m) => (m.x / CELL - o.rx) * d).sort((a, b) => a - b);
      if (ps.length) o.lineP = ps[Math.floor(ps.length / 2)];
    }
  }

  squadCentre(sq) {
    let x = 0, y = 0, n = 0;
    for (const m of sq.members) if (m.alive && !m.downed && !m.post) { x += m.x; y += m.y; n++; }
    return n ? { x: x / n, y: y / n } : null;
  }

  // ---------------------------------------------------------------- turns
  endTurn() {
    if (this.phase !== 'plan' || this.winner >= 0) return;
    this.audio.unlock();
    for (const ai of this.ai) if (ai) ai.plan(this);
    this.phase = 'resolve';
    this.turnT = TURN_TIME;
    for (const sq of this.squads) {
      const n = sq.nco;
      if (!sq.order || !n || !n.alive || n.downed) continue;
      n.say(this, sq.order.kind === 'attack' ? (sq.order.phase === 'form' ? 'Form up, lads!' : BARK.attack) : BARK.move, true);
    }
    this.selected = this.selected && this.selected.alive ? this.selected : null;
  }

  finishTurn() {
    this.phase = 'plan';
    this.turn++;
    this.barrages.length = 0;
    for (const p of this.world.structs) p.mission = null;
    // Sections that got where they were sent hold that ground.
    for (const sq of this.squads) {
      if (!sq.order) continue;
      const men = sq.members.filter((m) => m.alive && !m.downed && !m.post);
      if (!men.length || men.every((m) => (sq.order.kind === 'attack' ? m.arrived : m.slotReached))) sq.order = null;
    }
    this.mergeSquads();
    for (const m of this.soldiers) if (!m.alive) m.gone = true; // carried off in the night
    for (const team of [0, 1]) this.supply[team] += this.income(team);
    if (this.ui) this.ui.toast(`Supplies are in: +${this.income(this.team)}`);
    for (const team of [0, 1]) {
      const able = this.soldiers.some((s) => s.team === team && s.alive && !s.downed);
      if (!able && this.winner < 0) this.winner = 1 - team;
    }
    this.speed = Math.min(this.speed, 2);
  }

  // ---------------------------------------------------------------- loop
  start() {
    let last = performance.now(), acc = 0;
    const frame = (now) => {
      const dt = clamp((now - last) / 1000, 0, 0.1);
      last = now;
      if (!this.paused && this.phase === 'resolve') {
        acc += dt * this.speed;
        let steps = 0;
        while (acc >= STEP && steps < 24 && this.phase === 'resolve') { this.update(STEP); acc -= STEP; steps++; }
        if (steps >= 24) acc = 0;
      } else acc = 0;
      this.fx.update(this.phase === 'resolve' && !this.paused ? dt * this.speed : dt * 0.3);
      this.ui.update(dt);
      this.render(dt);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  // Test scene: both front trenches already dug and held; the player's two sections attack.
  // Test readout: the sap row from front to front. # full trench, + deep enough to stand in,
  // . started, _ planned.
  sapLine() {
    const w = this.world, y = Math.floor(GH * 0.5);
    let r = '';
    for (let x = Math.floor(this.frontX(0)) - 2; x < this.frontX(1); x++) {
      const i = y * GW + x, d = w.depth[i];
      r += d >= 0.95 ? '#' : d >= TRENCH_DEPTH ? '+' : d > 0.05 ? '.' : w.target[i] > 0 ? '_' : ' ';
    }
    return r;
  }

  runAssault(mode) {
    const support = mode === 'support';
    const w = this.world;
    for (const team of [0, 1]) {
      // 'close': our line has been sapped forward to within eight squares of theirs.
      const fx = mode === 'close' && team === 0 ? this.frontX(1) - 8 : this.frontX(team), pts = [];
      for (let y = 4, k = 0; y <= GH - 4; y += 7, k++) pts.push({ x: (fx + (k % 2 ? -2.5 : 2.5)) * CELL, y: y * CELL });
      this.issue({ t: 'dig', team, pts, r: 1.05, depth: DEPTH.trench });
      for (const i of [...w.work[team]]) while (w.dig(i, 1) > 0);
      const sqs = this.squads.filter((q) => q.team === team);
      sqs.forEach((sq, k) => {
        const y = GH * (k ? 0.62 : 0.38) * CELL;
        for (const m of sq.members) { m.x = (fx + 0.5) * CELL + rand(-2, 2) * CELL; m.y = y + rand(-6, 6) * CELL; }
        this.assignSlots(sq, (fx + 0.5) * CELL, y, 'move');
        for (const m of sq.members) { const [x, yy] = w.center(m.slot); m.x = x; m.y = yy; m.slotReached = true; }
        sq.order = null;
      });
    }
    const mine = this.squads.filter((q) => q.team === 0);
    if (mode === 'sap') {
      // A sap straight out across no man's land towards the enemy line.
      const y = GH * 0.5 * CELL;
      this.issue({ t: 'dig', team: 0, pts: [{ x: (this.frontX(0) + 2) * CELL, y }, { x: (this.frontX(1) - 4) * CELL, y }], w: 2, depth: DEPTH.trench });
      this.ai[1] = null;
      this.cam.x = GW * 0.5 * CELL; this.cam.y = GH * 0.5 * CELL;
      this.clampCam();
      return;
    }
    mine.forEach((sq) => this.issue({ t: 'order', team: 0, squad: sq.id, kind: 'attack', x: (this.frontX(1) + 0.5) * CELL, y: GH * 0.45 * CELL }));
    if (support) {
      // Two crewed MG posts in the front trench give covering fire as the men go over.
      for (const gy of [0.3, 0.6]) {
        const mg = w.placeStruct('mg', 0, Math.round(this.frontX(0)) + 2, Math.round(GH * gy), true);
        if (!mg) continue;
        const men = this.soldiers.filter((s) => s.team === 0 && !s.post).slice(-2);
        for (const m of men) { m.post = mg; mg.crew.push(m); const [x, y] = w.center(this.postCell(mg, mg.crew.length - 1)); m.x = x; m.y = y; }
      }
    }
    this.ai[1] = null;
    this.cam.x = GW * 0.5 * CELL; this.cam.y = GH * 0.5 * CELL;
    this.clampCam();
  }

  // A section down to one or two men joins the nearest other section, so it doesn't sit as a
  // useless scrap and new sections can still come up (the cap counts sections, not men).
  mergeSquads() {
    for (const sq of this.squads) {
      const free = sq.members.filter((m) => m.alive && !m.downed && !m.post);
      if (!free.length || free.length >= 3) continue;
      const c = this.squadCentre(sq);
      let best = null, bd = 1e9;
      for (const o of this.squads) {
        if (o === sq || o.team !== sq.team) continue;
        const oc = this.squadCentre(o);
        if (!oc) continue;
        const d = Math.hypot(oc.x - c.x, oc.y - c.y);
        if (d < bd) { bd = d; best = o; }
      }
      if (!best) continue;
      const moving = sq.members.filter((m) => m.alive);
      for (const m of moving) {
        m.squad = best;
        if (m.isNCO && best.nco && best.nco.alive && !best.nco.downed) m.isNCO = false;
        best.members.push(m);
      }
      sq.members = sq.members.filter((m) => !m.alive);
      sq.order = null;
      if (!best.nco || !best.nco.alive) best.nco = moving.find((m) => m.isNCO) || best.nco;
      // Everyone takes up position with the new section.
      const o = best.order, bc = this.squadCentre(best);
      if (o) this.assignSlots(best, o.x, o.y, o.kind);
      else if (bc) this.assignSlots(best, bc.x, bc.y, 'hold');
      if (best.nco && best.nco.alive) best.nco.say(this, `${sq.name}, fall in with us!`, true);
      if (sq.team === this.team) this.ui.toast(`${sq.name} (${free.length} left) joined ${best.name}`);
    }
  }

  // Test hook: play whole turns instantly.
  runTurns(n) {
    for (let k = 0; k < n && this.winner < 0; k++) {
      if (this.phase === 'plan') this.endTurn();
      let guard = 0;
      while (this.phase === 'resolve' && guard++ < 6000) this.update(STEP);
    }
  }

  update(dt) {
    this.time += dt;
    this.turnT -= dt;
    this.dangerT += dt;
    if (this.dangerT > 0.5) {
      const k = Math.exp(-this.dangerT / 30);
      for (let i = 0; i < this.danger.length; i++) this.danger[i] *= k;
      this.dangerT = 0;
    }
    this.live[0].length = 0; this.live[1].length = 0;
    for (const s of this.soldiers) if (s.alive && !s.downed) this.live[s.team].push(s);
    this.updateBarrages(dt);
    this.updateShells(dt);
    this.crewT -= dt;
    if (this.crewT <= 0) { this.crewT = 1; this.assignCrews(); }
    this.updatePosts(dt);
    for (const s of this.soldiers) s.update(dt, this);
    this.melee(dt);
    this.updateAttacks(dt);
    this.updateSquads(dt);
    this.updateCapture(dt);
    for (const d of this.world.structs) {
      // Between hits the men shore up damaged works again: about two minutes from badly hit to sound.
      if (d.complete && d.hp < 1 && this.dangerAtCell(d.cells[0]) < 0.3) {
        const was = d.hp >= 0.99 ? 0 : d.hp > 0.45 ? 1 : 2;
        d.hp = Math.min(1, d.hp + dt * 0.008);
        if ((d.hp >= 0.99 ? 0 : d.hp > 0.45 ? 1 : 2) !== was) d.art = null;
      }
      if ((d.type === 'dugout' || d.type === 'hq') && d.complete && d.art && Math.random() < dt * 1.2 && this.dugoutOccupants(d)) {
        const [px, py] = d.art.pts.pipe;
        this.fx.puff(px, py);
      }
    }
    if (this.turnT <= 0 && this.shells.length === 0) this.finishTurn();
  }

  // ---------------------------------------------------------------- queries used by the AI
  findPath(start, goal, fearful) {
    return findPath(start, goal, fearful ? this.costFear : this.costCalm, 12000, this.edgeCost);
  }

  cellCost(i, fearful) {
    const w = this.world;
    let c = 1;
    const cov = w.cover(i);
    if (cov < 0.3) c += 0.35;       // men prefer to walk in trenches
    c += w.spoil[i] * 0.8;          // climbing over dirt piles is slow
    c += w.wire[i] * 7;             // wire: go round it if at all possible
    if (w.crater[i] > 0.4 && w.depth[i] < 0.2) c += 0.3;
    if (w.kind[i] === K_STRUCT) { const st = w.structAt(i); if (st && st.type !== 'dugout' && st.type !== 'hq') c += 3; }
    if (fearful) {
      if (cov < 0.5) c += (0.5 - cov) * 5;
      c += this.dangerAtCell(i) * 4;
    }
    return c;
  }

  dangerAtCell(i) {
    const x = i % GW, y = (i / GW) | 0;
    return Math.min(1.5, this.danger[((y / DG) | 0) * this.dw + ((x / DG) | 0)]);
  }

  addDanger(x, y, amt) {
    const bx = ((x / CELL) / DG) | 0, by = ((y / CELL) / DG) | 0;
    for (let yy = by - 2; yy <= by + 2; yy++) for (let xx = bx - 2; xx <= bx + 2; xx++) {
      if (xx < 0 || yy < 0 || xx >= this.dw || yy >= this.dh) continue;
      const f = 1 - Math.hypot(xx - bx, yy - by) / 2.6;
      if (f > 0) this.danger[yy * this.dw + xx] += amt * f;
    }
  }

  allowBark() {
    let n = 0;
    for (const s of this.soldiers) if (s.barkT > 0) n++;
    return n < 6;
  }

  ncoNear(s) {
    const n = s.squad.nco;
    return n && n !== s && n.alive && !n.downed && Math.hypot(n.x - s.x, n.y - s.y) < CELL * 11;
  }

  crowd(i, except) {
    let n = 0;
    for (const s of this.soldiers) {
      if (s === except || !s.alive) continue;
      if (s.goal === i || (s.cell === i && !s.path)) n++;
    }
    return n;
  }

  dugoutLoad(d, except) {
    let n = 0;
    for (const s of this.soldiers) {
      if (s === except || !s.alive) continue;
      if (s.inDugout === d.id || (s.goal >= 0 && this.world.structId[s.goal] === d.id && s.action === 'cover')) n++;
    }
    return n;
  }

  // How easy a man is to hit with a bullet: 0 hidden, 1 standing in the open.
  // In a proper trench a man keeping his head down cannot be hit from outside it at all; standing
  // up to fire shows only head and shoulders. Shelling is handled separately (see impact).
  exposure(f) {
    if (!f.alive || f.inDugout >= 0) return 0;
    const w = this.world, d = w.depth[f.cell];
    if (f.climbT > 0) return 0.9;
    if (d >= 0.7) {
      if (f.exposed || f.posture === 'aim') return 0.28;
      if (f.digging) return f.digStand >= 0 ? 0.03 : 0.08;
      return f.stance < 0.45 && !f.path ? 0.1 : 0;
    }
    // Digging sideways from down in a trench: only the top of a shovel shows.
    if (f.digging && d >= TRENCH_DEPTH && f.digStand >= 0) return 0.03;
    if (d >= 0.35) {
      if (f.exposed) return 0.45;
      return f.stance > 1.5 ? 0.06 : f.stance > 0.6 ? 0.2 : 0.55;
    }
    let e = f.exposed || f.moveAmt > 0.4 ? 1 : 0.9;
    e *= 1 - Math.min(0.6, w.crater[f.cell] * 0.6);
    if (f.stance > 1.5) e *= 0.45; else if (f.stance > 0.6) e *= 0.75;
    return e;
  }

  onCasualty(s, dead) {
    let witness = null, wd = 1e9;
    for (const o of this.soldiers) {
      if (o === s || !o.alive || o.downed) continue;
      const d = Math.hypot(o.x - s.x, o.y - s.y) / CELL;
      if (d > 14) continue;
      const own = o.team === s.team;
      o.fear = clamp(o.fear + (1 - d / 14) * (dead ? 0.3 : 0.18) * (1.2 - o.bravery * 0.5) * (own ? 1 : 0.15), 0, 1);
      if (own) { o.lookAt = s; o.lookT = 1.5; }
      if (own && d < wd) { wd = d; witness = o; }
    }
    if (witness && dead) witness.say(this, BARK.manDown, true);
  }

  sfxDig(s) {
    if (this.time - this.lastScrape < 0.12) return;
    const { vol, pan, onScreen } = this.audioPos(s.x, s.y);
    if (!onScreen || this.cam.zoom < 1.2) return;
    this.lastScrape = this.time;
    this.audio.scrape(vol * 0.7, pan);
  }

  audioPos(x, y) {
    const vwW = this.vw / this.cam.zoom, vhW = this.vh / this.cam.zoom;
    const d = Math.hypot(x - this.cam.x, y - this.cam.y);
    const vol = clamp(1.15 - d / (vwW * 0.9), 0.12, 1) * clamp(this.cam.zoom / 2, 0.6, 1.2);
    const pan = clamp((x - this.cam.x) / (vwW / 2), -1, 1) * 0.8;
    const onScreen = Math.abs(x - this.cam.x) < vwW / 2 && Math.abs(y - this.cam.y) < vhW / 2;
    return { vol, pan, onScreen };
  }

  // ---------------------------------------------------------------- small-arms fire
  rifleShot(s, f) {
    const d = Math.hypot(f.x - s.x, f.y - s.y) / CELL;
    const e = this.exposure(f);
    // A settled man (full stability) shoots well; one firing on the run or under fire mostly misses.
    const st = 0.22 + 0.78 * s.stab;
    const p = 0.2 * s.marksman * s.hitMul * e * st * (1 - 0.6 * d / s.range) * (1 - 0.5 * s.fear) * (f.moveAmt > 0.8 ? 0.45 : 1);
    s.stab = Math.max(0, s.stab - 0.35); // the kick and working the bolt
    s.shotAt = this.time;
    const hit = random() < p;
    const a = Math.atan2(f.y - s.y, f.x - s.x);
    const mx = s.x + Math.cos(a) * 9, my = s.y + Math.sin(a) * 9;
    const miss = CELL * (0.8 + 1.4 * (1 - s.stab));
    const ix = f.x + (hit ? 0 : gauss() * miss), iy = f.y + (hit ? 0 : gauss() * miss);
    this.fx.shot(mx, my, ix, iy, false);
    if (hit) f.takeHit(this, rand(0.35, 1.0), s.x, s.y, 10);
    else {
      this.fx.kick(ix, iy);
      this.suppressNear(ix, iy, 1.6, 0.03, s);
      f.suppress(this, 0.04, s.x, s.y);
    }
    this.sfxCrack(s.x, s.y, false);
  }

  suppressNear(x, y, r, amt, from) {
    for (const o of this.live[1 - from.team]) {
      const d = Math.hypot(o.x - x, o.y - y) / CELL;
      if (d < r) o.suppress(this, amt * (1 - d / r), from.x, from.y);
    }
  }

  sfxCrack(x, y, mg) {
    if (this.time - this.lastCrack < (mg ? 0.05 : 0.04)) return;
    const { vol, pan } = this.audioPos(x, y);
    this.lastCrack = this.time;
    this.audio.crack(vol * (mg ? 0.8 : 0.6), pan, mg);
  }

  // Men of both sides in the same few feet of trench fight hand to hand.
  melee(dt) {
    const A = this.live[0], B = this.live[1];
    for (const a of A) {
      for (const b of B) {
        if (Math.abs(a.x - b.x) > CELL * 1.6 || Math.abs(a.y - b.y) > CELL * 1.6) continue;
        if (random() > dt * 0.9) continue;
        a.faceGoal = Math.atan2(b.y - a.y, b.x - a.x);
        b.faceGoal = a.faceGoal + Math.PI;
        // Men coming on with the bayonet have the edge over men caught in their trench.
        const push = (m) => (m.action === 'advance' || m.action === 'clear' ? 0.15 : 0) + m.meleeB;
        const pa = 0.5 + 0.3 * (a.bravery - b.bravery) - 0.3 * (a.fear - b.fear) + push(a) - push(b);
        const loser = random() < pa ? b : a, winner = loser === a ? b : a;
        loser.takeHit(this, rand(0.5, 1.2), winner.x, winner.y, 30);
        this.fx.dust(loser.x, loser.y, 3);
        this.sfxCrack(winner.x, winner.y, false);
      }
    }
  }

  // ---------------------------------------------------------------- MG and mortar posts
  postCenter(p) { return [(p.x0 + p.w / 2) * CELL, (p.y0 + p.h / 2) * CELL]; }

  // Gunner sits just behind the gun, the number two beside and behind him.
  postCell(p, k) {
    const [cx, cy] = this.postCenter(p);
    const f = fwdX(p.team);
    if (k === 0) return this.world.cellOf(cx - f * CELL * 0.6, cy);
    return this.world.cellOf(cx - f * CELL * 1.4, cy + (k % 2 ? 1 : -1) * CELL * 0.9);
  }

  assignCrews() {
    const w = this.world;
    for (const p of w.structs) {
      if (!POST_TYPES.has(p.type)) continue;
      p.dug = w.dugIn(p);
      p.crew = p.crew.filter((m) => m.alive && !m.downed && m.post === p);
      if (!p.complete || p.crew.length >= (p.type === 'obs' ? 1 : 2)) continue;
      const [cx, cy] = this.postCenter(p);
      let best = null, bd = CELL * 45;
      for (const s of this.live[p.team]) {
        if (s.post || s.isNCO || s.action === 'panic' || (s.squad.order && s.squad.order.kind === 'attack')) continue;
        // Don't strip a section bare: leave at least four men with it.
        if (s.squad.members.filter((m) => m.alive && !m.downed && !m.post).length <= 4) continue;
        const d = Math.hypot(s.x - cx, s.y - cy);
        if (d < bd) { bd = d; best = s; }
      }
      if (best) {
        best.post = p;
        p.crew.push(best);
        best.thinkT = 0;
        if (p.crew.length === 1) best.say(this, BARK.crew);
      }
    }
  }

  updatePosts(dt) {
    for (const p of this.world.structs) {
      if (!p.complete || !POST_TYPES.has(p.type)) continue;
      const g0 = p.crew[0];
      const ready = g0 && g0.alive && !g0.downed && g0.action === 'crew' && g0.near(this, this.postCell(p, 0), 0.9) && g0.duckT <= 0;
      p.manned = !!ready;
      if (!ready) { p.burst = 0; continue; }
      if (p.type === 'mg') this.updateMG(p, dt);
      else if (p.type === 'mortar') this.updateMortar(p, dt);
      else if (p.type === 'obs') {
        // The spotter sweeps the enemy line with his glasses.
        p.aim = fwd(p.team) + Math.sin(this.time * 0.4 + p.id) * 0.7;
      }
    }
  }

  updateMG(p, dt) {
    const [cx, cy] = this.postCenter(p);
    p.cd -= dt;
    p.scanT = (p.scanT || 0) - dt;
    if (p.scanT <= 0 || (p.target && (!p.target.alive || p.target.downed))) {
      p.scanT = 0.6;
      let best = null, bs = 1e9;
      const face = fwd(p.team);
      // Covering fire: while our men are going over, rake the trench they're heading for even
      // when nobody shows above the parapet, to keep heads down and spoil the defenders' aim.
      const objs = this.squads.filter((q) => q.team === p.team && q.order && q.order.kind === 'attack' && q.order.phase === 'charge').map((q) => q.order);
      p.covering = objs.length > 0;
      for (const f of this.live[1 - p.team]) {
        const d = Math.hypot(f.x - cx, f.y - cy) / CELL;
        if (d > RANGE.mg) continue;
        if (Math.abs(angDiff(face, Math.atan2(f.y - cy, f.x - cx))) > 1.25) continue;
        const e = this.exposure(f);
        const nearObj = objs.some((o) => Math.hypot(f.x - o.x, (f.y - (o.cy + 0.5) * CELL)) / CELL < 14);
        if (e < 0.06 && !nearObj) continue;
        const s = d / (0.2 + e) * (nearObj ? 0.5 : 1);
        if (s < bs) { bs = s; best = f; }
      }
      p.target = best;
    }
    const t = p.target;
    if (!t) return;
    const want = Math.atan2(t.y - cy, t.x - cx);
    p.aim = turnToward(p.aim, want, dt * (p.dug ? 2.8 : 1.6));
    // The gun settles between bursts; a long burst walks off target.
    p.stab = Math.min(1, (p.stab ?? 1) + dt * 0.6);
    if (p.burst > 0) {
      p.shotT -= dt;
      while (p.shotT <= 0 && p.burst > 0) {
        this.mgRound(p, t, cx, cy);
        p.burst--;
        p.shotT += 0.085;
      }
      if (p.burst === 0) p.cd = rand(1.0, 2.0) * (p.crew.length >= 2 ? 1 : 1.7) * (this.ammoNear(p) ? 0.65 : 1);
    } else if (p.cd <= 0 && Math.abs(angDiff(p.aim, want)) < 0.12) {
      p.burst = 8 + Math.floor(random() * 8);
      p.shotT = 0;
    }
  }

  mgRound(p, t, cx, cy) {
    const d = Math.hypot(t.x - cx, t.y - cy) / CELL;
    const spread = CELL * (0.6 + d * 0.035) * (1 + 1.6 * (1 - (p.stab ?? 1)));
    p.stab = Math.max(0, (p.stab ?? 1) - (p.dug ? 0.03 : 0.045));
    const ix = t.x + gauss() * spread, iy = t.y + gauss() * spread;
    const mx = cx + Math.cos(p.aim) * 8, my = cy + Math.sin(p.aim) * 8;
    this.fx.shot(mx, my, ix, iy, true);
    this.sfxCrack(cx, cy, true);
    // Everyone near the stream of fire gets their head down; anyone in its path may be hit.
    for (const o of this.live[1 - p.team]) {
      const dd = Math.hypot(o.x - ix, o.y - iy) / CELL;
      if (dd > 3) continue;
      o.suppress(this, (p.covering ? 0.08 : 0.05) * (1 - dd / 3), cx, cy);
      if (dd < 0.9 && random() < 0.16 * this.exposure(o) * (1 - 0.5 * d / RANGE.mg)) o.takeHit(this, rand(0.4, 1.1), cx, cy, 12);
    }
    if (random() < 0.5) this.fx.kick(ix, iy);
  }

  updateMortar(p, dt) {
    p.cd -= dt;
    if (p.cd > 0) return;
    const [cx, cy] = this.postCenter(p);
    let tx, ty, scatter;
    if (p.mission) {
      tx = p.mission.x; ty = p.mission.y;
      scatter = Math.max(1.2, 3.2 - p.mission.shots * 0.5); // the crew walks its rounds onto the target
      if (this.spotted(p.team, tx, ty)) scatter *= 0.6;
      p.mission.shots++;
    } else {
      // No fire mission: drop rounds on enemy infantry caught in the open within range.
      let best = null, bn = 2;
      for (const f of this.live[1 - p.team]) {
        if (this.world.cover(f.cell) > 0.4) continue;
        const d = Math.hypot(f.x - cx, f.y - cy) / CELL;
        if (d > this.mortarRange(p.team, f.x, f.y) || d < 12) continue;
        let n = 0;
        for (const o of this.live[1 - p.team]) if (Math.hypot(o.x - f.x, o.y - f.y) < CELL * 5) n++;
        if (n > bn) { bn = n; best = f; }
      }
      if (!best) { p.cd = 1; return; }
      tx = best.x; ty = best.y; scatter = 3;
    }
    p.aim = Math.atan2(ty - cy, tx - cx);
    p.cd = (p.crew.length >= 2 ? rand(5, 6.5) : rand(8, 10)) * (this.ammoNear(p) ? 0.7 : 1);
    this.launchShell(p.team, tx + gauss() * scatter * CELL, ty + gauss() * scatter * CELL, 'mortar');
    this.fx.puff(cx + Math.cos(p.aim) * 3, cy + Math.sin(p.aim) * 3);
    this.fx.puff(cx, cy);
    const { vol, pan } = this.audioPos(cx, cy);
    this.audio.thunk(vol, pan);
    if (p.crew[0]) p.crew[0].flinch = 0.6;
  }

  // ---------------------------------------------------------------- artillery and mortar shells
  // Each gun in a barrage works through its rounds, as long as its crew is on it.
  updateBarrages(dt) {
    for (const b of this.barrages) {
      const p = b.gun;
      if (p) p.recoil = Math.max(0, (p.recoil || 0) - dt * 2.5);
      if (b.n <= 0) continue;
      // The guns lift as soon as their own infantry closes on the target.
      if (this.live[b.team].some((m) => m.action === 'advance' && Math.hypot(m.x - b.x, m.y - b.y) / CELL < 10)) { b.n = 0; continue; }
      if (p && (!p.complete || !p.manned || !this.world.structs.includes(p))) continue;
      b.next -= dt;
      if (b.next > 0) continue;
      b.next = rand(2.2, 3.2) * (p && this.ammoNear(p) ? 0.8 : 1);
      b.n--;
      const sc = this.spotted(b.team, b.x, b.y) ? 3.5 : 6;
      const tx = b.x + gauss() * CELL * sc, ty = b.y + gauss() * CELL * sc;
      if (p) {
        const [cx, cy] = this.postCenter(p);
        p.aim = Math.atan2(ty - cy, tx - cx);
        p.recoil = 1;
        const mx = cx + Math.cos(p.aim) * 12, my = cy + Math.sin(p.aim) * 12;
        this.fx.add({ t: 'flash', x: mx, y: my, r: CELL * 2.2, life: 0.12, max: 0.12 });
        this.fx.dust(mx, my, 6, '#9a958a');
        const { vol, pan } = this.audioPos(cx, cy);
        this.audio.boom(vol * 0.55, pan);
        for (const m of p.crew) m.flinch = 0.5;
      }
      this.launchShell(b.team, tx, ty, 'arty', p);
    }
  }

  launchShell(team, x, y, kind, from) {
    x = clamp(x, CELL * 2, WORLD_W - CELL * 2);
    y = clamp(y, CELL * 2, WORLD_H - CELL * 2);
    let flight = kind === 'mortar' ? rand(2.4, 2.9) : rand(1.3, 1.9);
    if (from) { const [cx, cy] = this.postCenter(from); flight = 1.4 + Math.hypot(x - cx, y - cy) / WORLD_W * 3; }
    this.shells.push({ x, y, t: 0, flight, warned: false, team, kind });
    const { vol, pan } = this.audioPos(x, y);
    this.audio.whistle(Math.min(flight, 1.8), vol * (kind === 'mortar' ? 0.6 : 1), pan);
  }

  updateShells(dt) {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.t += dt;
      if (!sh.warned && sh.t > sh.flight - 0.9) {
        sh.warned = true;
        for (const s of this.soldiers) s.heardIncoming(this, sh.x, sh.y);
      }
      if (sh.t >= sh.flight) { this.shells.splice(i, 1); this.impact(sh.x, sh.y, sh.kind); }
    }
  }

  impact(x, y, kind) {
    const w = this.world;
    const big = kind !== 'mortar';
    const bi = w.cellOf(x, y);
    const blastInTrench = w.depth[bi] > 0.35 && !w.shelterAt(bi);

    let hitSt = null;
    for (const d of w.structs) {
      if (!d.complete) continue;
      const x0 = (d.x0 - 0.5) * CELL, y0 = (d.y0 - 0.5) * CELL;
      if (x > x0 && x < x0 + (d.w + 1) * CELL && y > y0 && y < y0 + (d.h + 1) * CELL) { hitSt = d; break; }
    }
    let wrecked = false;
    if (hitSt) {
      // Dugouts are built to take shelling: a heavy shell takes off about an eighth, a mortar round
      // a twentieth. Gun pits are only sandbags and suffer more.
      // Works joined to a trench (dug in) take far less: revetted, with somewhere for the blast to go.
      const shelter = hitSt.type === 'dugout' || hitSt.type === 'hq';
      const dug = w.dugIn(hitSt);
      const mult = hitSt.type === 'hq' ? 0.25 : shelter ? (dug ? 0.24 : 0.36) : hitSt.type === 'ammo' ? (dug ? 0.45 : 0.9) : (dug ? 0.3 : 0.8);
      hitSt.hp -= (big ? 0.35 : 0.22) * mult;
      hitSt.art = null;
      wrecked = hitSt.hp <= 0;
    }

    // Shrapnel. Within a straight open trench it carries much further; traverses and zigzags stop it.
    const k = big ? 1 : 0.75;
    const R = CELL * 3.3 * k, RT = CELL * 6.5 * k, RF = CELL * 22 * k;
    for (const s of this.soldiers) {
      if (!s.alive) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d > RF) continue;
      const sd = w.depth[s.cell];
      const inTrench = sd > 0.35;
      let p, reach = R;
      const inPost = hitSt && hitSt.type !== 'dugout' && hitSt.type !== 'hq' && w.structId[s.cell] === hitSt.id;
      if (s.inDugout >= 0) {
        p = wrecked && hitSt && s.inDugout === hitSt.id ? 0.8 : 0;
      } else if (inPost) {
        p = w.dugIn(hitSt) ? 0.4 : 0.7;
      } else if (inTrench) {
        const los = w.lineOpen(bi, s.cell);
        if (los && blastInTrench) { reach = RT; p = 1; }
        else if (los) p = 1 - 0.7 * Math.min(1, sd);
        else p = 0.1;
      } else {
        p = 1 - Math.min(0.6, w.crater[s.cell] * 0.5);
      }
      if (s.stance > 1.5) p *= 0.55;
      // Crouched down in a trench, only a burst in the trench itself really reaches him.
      if (inTrench && !blastInTrench && s.stance > 0.6) p *= 0.4;
      let dmg = 0, knock = 0;
      if (d < reach && p > 0) {
        const f = 1 - d / reach;
        dmg = f * f * 1.8 * p * rand(0.7, 1.3);
        knock = f * p * 110;
      }
      const shelter = s.inDugout >= 0 ? 0.65 : Math.min(1, w.cover(s.cell)) * 0.4;
      const fearAdd = Math.max(0, 1 - d / RF) * 0.5 * k * (1 - shelter) * (1.25 - 0.55 * s.bravery) + (dmg > 0 ? 0.2 : 0);
      s.hitByBlast(this, x, y, dmg, fearAdd, knock);
    }

    if (hitSt) {
      if (wrecked) {
        w.wreckStruct(hitSt);
        for (const m of [...hitSt.crew]) m.dropPost();
        hitSt.crew.length = 0;
        if (hitSt.type === 'ammo') {
          // The stored shells cook off in a string of secondary explosions.
          const [ax, ay] = this.postCenter(hitSt);
          for (let k = 0; k < 4; k++) {
            this.shells.push({ x: ax + gauss() * CELL * 2.5, y: ay + gauss() * CELL * 2, t: 0, flight: 0.4 + k * rand(0.3, 0.6), warned: true, team: hitSt.team, kind: k % 2 ? 'mortar' : 'arty' });
          }
          this.fx.add({ t: 'flash', x: ax, y: ay, r: CELL * 5, life: 0.25, max: 0.25 });
        }
      }
      this.fx.dust(x, y, 10, '#7d6a50');
    } else {
      w.blast(x, y, big ? 2.4 : 1.7);
    }
    this.fx.explosion(x, y, big ? 1 : 0.65);
    this.addDanger(x, y, big ? 0.7 : 0.45);

    const { vol, pan, onScreen } = this.audioPos(x, y);
    this.audio.boom(vol * (big ? 1 : 0.7), pan);
    if (onScreen) this.shake = Math.max(this.shake, (big ? 9 : 5) * vol);
  }

  // ---------------------------------------------------------------- squads and sergeants
  updateSquads(dt) {
    for (const sq of this.squads) {
      sq.cd -= dt;
      const members = sq.members.filter((m) => m.alive && !m.downed);
      if (!members.length) continue;
      const n = sq.nco;
      if (!n || !n.alive || n.downed) {
        sq.leaderless += dt;
        if (sq.leaderless > 5) {
          const cand = members.filter((m) => m.action !== 'panic' && !m.post).sort((a, b) => b.bravery - a.bravery)[0];
          if (cand) {
            if (n) n.isNCO = false;
            cand.isNCO = true;
            sq.nco = cand;
            cand.fear *= 0.5;
            cand.say(this, BARK.newNco, true);
            sq.leaderless = 0;
            sq.cd = 4;
          }
        }
        continue;
      }
      sq.leaderless = 0;
      if (sq.cd > 0) continue;
      const shelling = this.dangerAtCell(n.cell) > 0.5;
      if (shelling && (!sq.order || sq.order.kind !== 'attack')) {
        if (sq.call !== 'cover') {
          sq.call = 'cover';
          n.say(this, BARK.ncoCover, true);
          for (const m of members) m.fear = Math.min(1, m.fear + 0.12);
          sq.cd = rand(6, 10);
        } else sq.cd = 3;
        continue;
      }
      if (sq.call === 'cover') {
        sq.call = null;
        n.say(this, BARK.allClear, true);
        sq.cd = 6;
        continue;
      }
      const idle = members.filter((m) => m.action === 'idle').length;
      if (this.world.work[sq.team].size > 0 && idle >= 2 && n.action !== 'fight') {
        sq.call = 'dig';
        n.say(this, BARK.orderDig, true);
        sq.cd = rand(14, 22);
        for (const m of members) if (m.action === 'idle') m.thinkT = rand(0.2, 1.0);
        continue;
      }
      if (this.world.work[sq.team].size === 0 && sq.call === 'dig') sq.call = null;
      if (sq.order && sq.order.kind === 'attack' && members.some((m) => m.arrived && m.action !== 'advance')) {
        const reached = members.filter((m) => m.arrived).length;
        if (reached >= members.length / 2 && !sq.saidTaken) { sq.saidTaken = true; n.say(this, BARK.taken, true); sq.cd = 8; continue; }
      }
      const scared = members.filter((m) => m.fear > 0.55).length;
      if (scared >= 2) {
        n.say(this, BARK.steady, true);
        for (const m of members) if (Math.hypot(m.x - n.x, m.y - n.y) < CELL * 12) m.fear *= 0.8;
        sq.cd = 10;
        continue;
      }
      sq.cd = 2;
    }
  }

  // The enemy takes your HQ by holding it with nobody left to throw them out.
  updateCapture(dt) {
    for (const p of [...this.world.structs]) {
      if (p.type === 'fob' && p.complete) { this.updateFobCapture(p, dt); continue; }
      if (p.type !== 'hq') continue;
      const [cx, cy] = this.postCenter(p);
      let att = 0, def = 0;
      for (const s of this.live[1 - p.team]) if (Math.hypot(s.x - cx, s.y - cy) < CELL * 5) att++;
      for (const s of this.live[p.team]) if (Math.hypot(s.x - cx, s.y - cy) < CELL * 8) def++;
      if (att > 0 && def === 0) this.capture[p.team] += dt;
      else this.capture[p.team] = Math.max(0, this.capture[p.team] - dt * 0.5);
      if (this.capture[p.team] > 8 && this.winner < 0) this.winner = 1 - p.team;
    }
  }

  // A forward base falls when the enemy holds it with none of its own side close by. It is
  // wrecked, and the ground it claimed is lost.
  updateFobCapture(p, dt) {
    const [cx, cy] = this.postCenter(p);
    let att = 0, def = 0;
    for (const s of this.live[1 - p.team]) if (Math.hypot(s.x - cx, s.y - cy) < CELL * 5) att++;
    for (const s of this.live[p.team]) if (Math.hypot(s.x - cx, s.y - cy) < CELL * 7) def++;
    if (att > 0 && def === 0) p.cap = (p.cap || 0) + dt * Math.min(2, 0.6 + att * 0.2);
    else p.cap = Math.max(0, (p.cap || 0) - dt * 0.5);
    if (p.cap < FOB_TAKE) return;
    this.fx.explosion(cx, cy, 1);
    this.audio.boom && this.audio.boom(0.6, 0);
    this.world.removeStruct(p);
    this.ui.toast(p.team === this.team ? 'Your forward base has been overrun!' : 'Enemy forward base taken!');
  }

  // ---------------------------------------------------------------- player input → commands
  commitStroke(st) {
    const team = this.team;
    if (this.phase !== 'plan') { this.ui.toast('Wait for nightfall to give new orders'); return; }
    const end = st.pts[st.pts.length - 1];
    if (st.tool === 'erase' || st.tool === 'pan') return;
    if (BUILD_TOOLS[st.tool]) {
      const cx = Math.floor(end.x / CELL), cy = Math.floor(end.y / CELL);
      if (!this.canBuildAt(team, cx, cy)) { this.ui.toast('You can only build on ground you hold — put a forward base nearer'); return; }
      if (this.supply[team] < COST[st.tool]) { this.ui.toast(`Not enough supply (${COST[st.tool]} needed)`); return; }
      if (!this.issue({ t: 'build', team, kind: st.tool, cx, cy })) this.ui.toast("Can't build there");
      else this.ui.toast(`${STRUCT_NAME[st.tool]} planned: −${COST[st.tool]} supply`);
      return;
    }
    if (st.tool === 'order') {
      const sq = this.squadAt(st.pts[0].x, st.pts[0].y, team);
      if (!sq) { this.ui.toast('Start the arrow on one of your sections'); return; }
      const kind = this.orderKind(end.x, end.y, team);
      this.issue({ t: 'order', team, squad: sq.id, kind, x: end.x, y: end.y });
      this.ui.toast(`${sq.name}: ${kind === 'attack' ? 'attack!' : 'move here'}`);
      return;
    }
    if (st.tool === 'fire' || st.tool === 'barrage') { this.tapAt(end.x, end.y); return; }
    const said = (ok, what) => this.ui.toast(ok ? `${what}: −${Math.ceil(this.lastCost)} supply` : `Not enough supply for that ${what.toLowerCase()}`);
    if (st.tool === 'wire') { said(this.issue({ t: 'wire', team, pts: straighten(st.pts).map((p) => ({ x: p.x, y: p.y })) }), 'Wire'); return; }
    const depth = st.tool === 'crawl' ? DEPTH.crawl : DEPTH.trench;
    said(this.issue({ t: 'dig', team, pts: straighten(st.pts).map((p) => ({ x: p.x, y: p.y })), w: st.tool === 'crawl' ? 1 : 2, depth }), 'Trench');
  }

  buy(kind) {
    const u = UNITS[kind];
    if (this.phase !== 'plan') { this.ui.toast('New sections can only come up at night'); return; }
    if (!this.canSpawn(this.team)) { this.ui.toast(`You already have ${MAX_SQUADS} sections`); return; }
    if (this.supply[this.team] < u.cost) { this.ui.toast(`Not enough supply (${u.cost} needed)`); return; }
    if (this.issue({ t: 'buy', team: this.team, kind })) {
      const e = this.entryPoint(this.team);
      this.ui.toast(`${u.name} section on its way up ${e.base ? 'to your forward base' : 'from the bunker'}`);
    }
  }

  eraseAt(wx, wy) {
    if (this.phase !== 'plan') return;
    this.issue({ t: 'erase', team: this.team, x: wx, y: wy });
  }

  tapAt(wx, wy) {
    const team = this.team;
    if (this.tool === 'fire' && this.phase === 'plan') {
      if (this.issue({ t: 'fire', team, x: wx, y: wy })) this.ui.toast('Mortars will fire here at dawn');
      else this.ui.toast('No mortar post in range — build one first');
      return;
    }
    if (this.tool === 'barrage' && this.phase === 'plan') {
      const n = this.gunsReady(team).length;
      if (this.issue({ t: 'barrage', team, x: wx, y: wy })) this.ui.toast(`Barrage ordered: ${n} gun${n > 1 ? 's' : ''} will fire at dawn`);
      else if (!this.guns(team).length) this.ui.toast('Build an artillery gun first');
      else if (!n) this.ui.toast(this.guns(team).some((p) => !p.crew.length) ? 'Your guns have no crew yet' : 'Guns are reloading');
      else this.ui.toast('One barrage per night');
      return;
    }
    let best = null, bd = CELL * 1.8;
    for (const s of this.soldiers) {
      const d = Math.hypot(s.x - wx, s.y - wy);
      if (d < bd) { bd = d; best = s; }
    }
    this.selected = best;
    this.ui.t = 0;
  }

  squadAt(x, y, team) {
    let best = null, bd = CELL * 7;
    for (const s of this.soldiers) {
      if (s.team !== team || !s.alive || s.downed || s.post) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) { bd = d; best = s.squad; }
    }
    if (!best && this.selected && this.selected.team === team) {
      const c = this.squadCentre(this.selected.squad);
      if (c && Math.hypot(c.x - x, c.y - y) < CELL * 10) best = this.selected.squad;
    }
    return best;
  }

  // An arrow ending among the enemy is an attack; anything else is a move.
  orderKind(x, y, team) {
    const cx = x / CELL;
    if (team === 0 ? cx > GW * NML_END - 6 : cx < GW * NML_START + 6) return 'attack';
    for (const s of this.soldiers) if (s.team !== team && s.alive && Math.hypot(s.x - x, s.y - y) < CELL * 5) return 'attack';
    const i = this.world.cellOf(x, y);
    if (this.world.owner[i] === 1 - team && this.world.depth[i] > 0.3) return 'attack';
    return 'move';
  }

  // ---------------------------------------------------------------- camera
  screenToWorld(sx, sy) {
    return [(sx - this.vw / 2) / this.cam.zoom + this.cam.x, (sy - this.vh / 2) / this.cam.zoom + this.cam.y];
  }
  worldToScreen(wx, wy) {
    return [(wx - this.cam.x) * this.cam.zoom + this.vw / 2, (wy - this.cam.y) * this.cam.zoom + this.vh / 2];
  }
  panBy(dx, dy) {
    this.cam.x -= dx / this.cam.zoom;
    this.cam.y -= dy / this.cam.zoom;
    this.clampCam();
  }
  zoomAt(sx, sy, f) {
    const [wx, wy] = this.screenToWorld(sx, sy);
    this.cam.zoom = clamp(this.cam.zoom * f, this.minZoom, this.maxZoom);
    this.cam.x = wx - (sx - this.vw / 2) / this.cam.zoom;
    this.cam.y = wy - (sy - this.vh / 2) / this.cam.zoom;
    this.clampCam();
  }
  clampCam() {
    const hw = this.vw / 2 / this.cam.zoom, hh = this.vh / 2 / this.cam.zoom;
    this.cam.x = hw * 2 >= WORLD_W ? WORLD_W / 2 : clamp(this.cam.x, hw, WORLD_W - hw);
    this.cam.y = hh * 2 >= WORLD_H ? WORLD_H / 2 : clamp(this.cam.y, hh, WORLD_H - hh);
  }
  viewRect() {
    const hw = this.vw / 2 / this.cam.zoom, hh = this.vh / 2 / this.cam.zoom;
    return { x0: this.cam.x - hw, y0: this.cam.y - hh, x1: this.cam.x + hw, y1: this.cam.y + hh };
  }

  // ---------------------------------------------------------------- rendering
  render(rdt) {
    const ctx = this.ctx, dpr = this.dpr;
    this.terrain.flush(260);
    this.shake = Math.max(0, this.shake - rdt * 30);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#16130e';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const z = this.cam.zoom;
    const shx = (Math.random() - 0.5) * this.shake, shy = (Math.random() - 0.5) * this.shake;
    ctx.setTransform(z * dpr, 0, 0, z * dpr, (this.vw / 2 - this.cam.x * z + shx) * dpr, (this.vh / 2 - this.cam.y * z + shy) * dpr);
    const v = this.viewRect();

    const x0 = clamp(Math.floor(v.x0), 0, WORLD_W), y0 = clamp(Math.floor(v.y0), 0, WORLD_H);
    const x1 = clamp(Math.ceil(v.x1), 0, WORLD_W), y1 = clamp(Math.ceil(v.y1), 0, WORLD_H);
    if (x1 > x0 && y1 > y0) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.terrain.canvas, x0 * TS, y0 * TS, (x1 - x0) * TS, (y1 - y0) * TS, x0, y0, x1 - x0, y1 - y0);
    }

    this.drawLabels(ctx);
    this.drawTerritory(ctx);
    this.drawBlueprint(ctx, v);
    this.drawWireCells(ctx);
    this.drawStructs(ctx, false);
    this.fx.drawLow(ctx);

    const m = 20;
    const vis = (s) => s.x > v.x0 - m && s.x < v.x1 + m && s.y > v.y0 - m && s.y < v.y1 + m;
    const sel = (s) => s === this.selected || (this.selected && this.phase === 'plan' && s.squad === this.selected.squad && s.alive);
    // The dead lie where they fell for a while, then fade away so the field doesn't clutter up.
    for (const s of this.soldiers) {
      if (s.alive || s.gone || !vis(s)) continue;
      const fade = clamp(1 - (this.time - (s.deadAt ?? this.time) - BODY_STAY) / BODY_FADE, 0, 1);
      if (fade <= 0) { s.gone = true; continue; }
      ctx.globalAlpha = fade;
      drawSoldier(ctx, s, this.time, false);
      ctx.globalAlpha = 1;
    }
    for (const s of this.soldiers) if (s.alive && s.downed && vis(s)) drawSoldier(ctx, s, this.time, s === this.selected);
    for (const s of this.soldiers) if (s.alive && !s.downed && s.inDugout < 0 && vis(s)) drawSoldier(ctx, s, this.time, sel(s));

    this.drawStructs(ctx, true);
    this.drawShells(ctx);
    this.fx.drawHigh(ctx);
    if (this.phase === 'plan') {
      // Night: the field dims while orders are given.
      ctx.fillStyle = 'rgba(12,18,40,0.34)';
      ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
      this.drawLanterns(ctx);
    }
    this.drawOrders(ctx);
    this.drawStrokePreview(ctx);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.phase === 'plan') this.drawSquadTags(ctx);
    this.drawBarks(ctx);
  }

  drawLabels(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(235,215,170,0.3)';
    ctx.font = '700 10px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'center';
    const mx = WORLD_W * (NML_START + NML_END) / 2;
    for (let y = WORLD_H * 0.17; y < WORLD_H; y += WORLD_H * 0.33) {
      ctx.save();
      ctx.translate(mx, y);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText("NO MAN'S LAND", 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  // The edge of each side's ground: bold at night (where you may build), faint by day.
  drawTerritory(ctx) {
    this.territory();
    const plan = this.phase === 'plan';
    ctx.save();
    ctx.lineCap = 'round';
    for (const team of [0, 1]) {
      ctx.strokeStyle = TEAM_COL[team];
      ctx.globalAlpha = plan ? (team === this.team ? 0.75 : 0.45) : 0.18;
      ctx.lineWidth = plan ? 1.1 : 0.7;
      ctx.setLineDash(team === this.team ? [] : [3, 3]);
      ctx.stroke(this.terrPath[team]);
    }
    ctx.restore();
  }

  drawBlueprint(ctx, v) {
    const w = this.world;
    const work = w.work[this.team];
    if (!work.size) return;
    ctx.save();
    // Pieces that can be dug now pulse brightly; pieces still waiting to be joined up are faint.
    const cache = new Map();
    const open = new Path2D(), wait = new Path2D();
    for (const i of work) {
      if (w.kind[i] === K_STRUCT) continue;
      const x = (i % GW) * CELL, y = ((i / GW) | 0) * CELL;
      if (x < v.x0 - CELL || x > v.x1 || y < v.y0 - CELL || y > v.y1) continue;
      (w.canWork(i, cache) ? open : wait).rect(x, y, CELL, CELL);
    }
    ctx.globalAlpha = 0.5 + 0.15 * Math.sin(performance.now() / 330);
    ctx.fillStyle = this.hatch;
    ctx.fill(open);
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = '#f2ead2';
    ctx.fill(open);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = this.hatch;
    ctx.fill(wait);
    ctx.restore();
  }

  // Structures: dugouts and the HQ are drawn over the men (they are under the roof); posts are
  // drawn under the men (the crew stands in the pit) with the weapon on top.
  // Barbed wire: coils on pickets, faint where it has been cut. Planned wire is chalked at night.
  drawWireCells(ctx) {
    const w = this.world, plan = this.phase === 'plan';
    ctx.save();
    ctx.lineWidth = 0.35;
    for (const i of w.wireCells) {
      const own = w.wireOwn[i];
      const v = w.wire[i];
      const x = (i % GW) * CELL, y = ((i / GW) | 0) * CELL;
      if (v < 0.15) {
        if (plan && own === this.team) {
          ctx.strokeStyle = 'rgba(240,230,200,0.5)';
          ctx.beginPath(); ctx.moveTo(x + 1.5, y + 1.5); ctx.lineTo(x + 6.5, y + 6.5); ctx.moveTo(x + 6.5, y + 1.5); ctx.lineTo(x + 1.5, y + 6.5); ctx.stroke();
        }
        continue;
      }
      if (own !== this.team && v < 0.5) continue;
      // Tangled coils: several loose loops of varying size per cell, joined by strands to the
      // neighbouring wire so a belt reads as one continuous entanglement.
      let h = (i * 2654435761) >>> 0;
      const rnd = () => { h = (h * 1103515245 + 12345) >>> 0; return (h >>> 8) / 16777216; };
      const a = Math.min(1, 0.25 + 0.7 * v);
      const n = Math.round(2 + 3 * v);
      ctx.lineWidth = 0.28;
      for (let k = 0; k < n; k++) {
        ctx.strokeStyle = `rgba(${40 + (rnd() * 25) | 0},${36 + (rnd() * 20) | 0},30,${(a * (0.6 + 0.4 * rnd())).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(x + 1 + rnd() * 6, y + 1 + rnd() * 6, 1.2 + rnd() * 1.6, 1.8 + rnd() * 1.8, rnd() * 3.14, 0, 6.2832);
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(30,27,22,${(a * 0.7).toFixed(2)})`;
      ctx.lineWidth = 0.22;
      const gx = i % GW, gy = (i / GW) | 0;
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        const j = (gy + dy) * GW + gx + dx;
        if (gx + dx >= GW || gy + dy < 0 || gy + dy >= GH || w.wire[j] < 0.15) continue;
        ctx.beginPath();
        ctx.moveTo(x + 4 + (rnd() - 0.5) * 3, y + 4 + (rnd() - 0.5) * 3);
        ctx.quadraticCurveTo(x + 4 + dx * 4 + (rnd() - 0.5) * 4, y + 4 + dy * 4 + (rnd() - 0.5) * 4, x + 4 + dx * 8 + (rnd() - 0.5) * 3, y + 4 + dy * 8 + (rnd() - 0.5) * 3);
        ctx.stroke();
      }
      // A screw picket every other cell.
      if (v > 0.5 && (gx + gy) % 2 === 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 4.1, y + 4.3, 1, 1);
        ctx.fillStyle = '#4a3a28'; ctx.fillRect(x + 3.6, y + 3.6, 1, 1);
      }
    }
    ctx.restore();
  }

  drawStructs(ctx, top) {
    const w = this.world;
    for (const d of w.structs) {
      const x = d.x0 * CELL, y = d.y0 * CELL, W = d.w * CELL, H = d.h * CELL;
      const shelter = d.type === 'dugout' || d.type === 'hq' || d.type === 'fob';
      if (d.team !== this.team && !d.complete) {
        // You only see the enemy's works once they are well under way.
        let prog = 0;
        for (const c of d.cells) prog += Math.min(1, w.depth[c] / w.target[c]);
        if (prog / d.cells.length < 0.5) continue;
      }
      if (shelter !== top && d.complete) {
        if (!shelter && top) this.drawWeapon(ctx, d);
        continue;
      }
      if (!d.complete) { if (!top) this.drawFrame(ctx, d, x, y, W, H); continue; }
      if (shelter) {
        const bunker = d.type === 'hq' || d.type === 'fob';
        const side = bunker ? (d.team === 0 ? 'w' : 'e') : this.dugoutEntrance(d);
        const dmg = d.hp >= 0.99 ? 0 : d.hp > 0.45 ? 1 : 2;
        const key = side + dmg;
        if (!d.art || d.art.key !== key) d.art = { key, side, ...(bunker ? renderBunker(d, dmg) : renderDugout(d, side, dmg)), pts: dugoutPoints(d, side) };
        const a = d.art;
        ctx.drawImage(a.canvas, x + a.ox, y + a.oy, a.w, a.h);
        const occ = this.dugoutOccupants(d);
        if (bunker) this.drawFlag(ctx, d, x, y, W);
        if (occ && d.team === this.team) {
          const [bx, by] = [x + W - 2.5, y + 2.5];
          ctx.fillStyle = 'rgba(20,16,10,0.8)';
          ctx.beginPath(); ctx.arc(bx, by, 2.6, 0, 6.2832); ctx.fill();
          ctx.fillStyle = '#f0e4c0';
          ctx.font = '700 3.4px -apple-system, system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(occ), bx, by + 0.2);
        }
      } else {
        if (!d.art) d.art = d.type === 'ammo' ? renderAmmo(d) : renderPost(d);
        ctx.drawImage(d.art.canvas, x + d.art.ox, y + d.art.oy, d.art.w, d.art.h);
        // At night, mark your works that aren't joined to a trench: they are much easier to knock out.
        if (this.phase === 'plan' && d.team === this.team && d.type !== 'hq') {
          d.dug = this.world.dugIn(d);
          if (!d.dug) {
            ctx.fillStyle = 'rgba(255,200,120,0.85)';
            ctx.font = '700 3px -apple-system, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('NOT DUG IN', x + W / 2, y - 3);
          }
        }
      }
    }
  }

  drawFlag(ctx, d, x, y, W) {
    const px = x + (d.team === 0 ? 3 : W - 3), py = y + 2;
    const wave = Math.sin(performance.now() / 260 + d.id) * 0.8;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(px + 0.6, py - 0.2, 0.7, 1.2);
    ctx.strokeStyle = '#3b2b1b'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - 9); ctx.stroke();
    ctx.fillStyle = TEAM_COL[d.team];
    ctx.beginPath(); ctx.moveTo(px, py - 9); ctx.quadraticCurveTo(px + 3, py - 8.5 + wave, px + 6, py - 8 + wave * 0.5);
    ctx.lineTo(px + 6, py - 5.5 + wave * 0.5); ctx.quadraticCurveTo(px + 3, py - 6 + wave, px, py - 5.5); ctx.fill();
    const cap = d.type === 'hq' ? this.capture[d.team] / 8 : (d.cap || 0) / FOB_TAKE;
    if (cap > 0) {
      ctx.strokeStyle = 'rgba(255,90,60,0.9)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x + W / 2, y + d.h * CELL / 2, 14, -Math.PI / 2, -Math.PI / 2 + cap * Math.PI * 2); ctx.stroke();
    }
  }

  drawWeapon(ctx, p) {
    if (p.type === 'ammo') return;
    const [cx, cy] = this.postCenter(p);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(p.aim);
    ctx.lineCap = 'round';
    if (p.type === 'gun') {
      // Field gun: split trail behind, two wheels, a shield, and a long barrel that recoils.
      const rc = (p.recoil || 0) * 2.2;
      ctx.strokeStyle = '#3a3b33'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(-1, -1); ctx.lineTo(-9, -3.2); ctx.moveTo(-1, 1); ctx.lineTo(-9, 3.2); ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-1.2, -5.6, 3.2, 12);
      for (const sy of [-4.6, 4.6]) {
        ctx.fillStyle = '#2b241a'; ctx.fillRect(-1.6, sy - 1, 3.6, 2);
        ctx.fillStyle = '#5a4a32'; ctx.fillRect(-1.2, sy - 0.6, 2.8, 1.2);
      }
      ctx.fillStyle = '#4f5246'; ctx.fillRect(1.2, -4, 1.1, 8); // shield
      ctx.fillStyle = 'rgba(255,255,240,0.12)'; ctx.fillRect(1.2, -4, 0.4, 8);
      ctx.fillStyle = '#3d3f37'; ctx.fillRect(-2.5 - rc, -1.3, 5, 2.6); // breech
      ctx.fillStyle = '#474a40'; ctx.fillRect(2.3 - rc, -0.75, 10, 1.5); // barrel
      ctx.fillStyle = '#16140f'; ctx.beginPath(); ctx.arc(12.3 - rc, 0, 0.6, 0, 6.2832); ctx.fill();
      for (let k = 0; k < 3; k++) { ctx.fillStyle = '#8a7a50'; ctx.fillRect(-6 + k * 1.3, 5.6, 0.9, 2.6); } // shells by the trail
    } else if (p.type === 'mg') {
      // Tripod, receiver, water jacket and barrel; jumps a little while firing.
      const j = p.burst > 0 ? (Math.random() - 0.5) * 0.5 : 0;
      ctx.translate(j, j);
      ctx.strokeStyle = '#2a2a26'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(-2.5, -2.6); ctx.moveTo(1, 0); ctx.lineTo(-2.5, 2.6); ctx.moveTo(1, 0); ctx.lineTo(4, 0); ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-0.9, -0.6, 7, 2.2);
      ctx.fillStyle = '#3a3c36'; ctx.fillRect(-1.4, -1.2, 3.2, 2.4);
      ctx.fillStyle = '#4c4f46'; ctx.fillRect(1.8, -0.8, 4.6, 1.6);
      ctx.fillStyle = '#1e1f1c'; ctx.fillRect(6.4, -0.3, 1.6, 0.6);
      ctx.fillStyle = '#5b5a3c'; ctx.fillRect(-1.2, 1.4, 2.2, 1.6); // ammunition box
    } else if (p.type === 'obs') {
      // Tripod with big artillery field glasses peering over the parapet.
      ctx.strokeStyle = '#2a2a26'; ctx.lineWidth = 0.45;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-2, -1.8); ctx.moveTo(0, 0); ctx.lineTo(-2, 1.8); ctx.moveTo(0, 0); ctx.lineTo(1.5, 0); ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(1.1, -1.1, 2.8, 2.6);
      ctx.fillStyle = '#3a3c36'; ctx.fillRect(0.8, -1.4, 2.6, 1.1); ctx.fillRect(0.8, 0.3, 2.6, 1.1);
      ctx.fillStyle = 'rgba(190,220,255,0.6)'; ctx.fillRect(3.2, -1.2, 0.35, 0.7); ctx.fillRect(3.2, 0.5, 0.35, 0.7);
    } else {
      // Baseplate, bipod and tube pointing up-range.
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.arc(0.4, 0.5, 2.1, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#3a3c36'; ctx.beginPath(); ctx.arc(0, 0, 1.9, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = '#2a2a26'; ctx.lineWidth = 0.5;
      ctx.beginPath(); ctx.moveTo(3, -1.6); ctx.lineTo(2.2, 0); ctx.lineTo(3, 1.6); ctx.stroke();
      ctx.strokeStyle = '#4c4f46'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(4.2, 0); ctx.stroke();
      ctx.fillStyle = '#16140f'; ctx.beginPath(); ctx.arc(4.2, 0, 0.55, 0, 6.2832); ctx.fill();
    }
    ctx.restore();
    if (p.team === this.team && !p.manned && this.phase === 'plan') {
      ctx.fillStyle = 'rgba(255,220,150,0.8)';
      ctx.font = '700 3.2px -apple-system, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.crew.length ? '' : 'NO CREW', cx, cy + p.h * CELL / 2 + 5);
    }
  }

  dugoutOccupants(d) {
    let n = 0;
    for (const s of this.soldiers) if (s.alive && s.inDugout === d.id) n++;
    return n;
  }

  drawLanterns(ctx) {
    for (const d of this.world.structs) {
      if (!d.art || !d.art.pts || !this.dugoutOccupants(d)) continue;
      const [dx, dy] = d.art.pts.door;
      const fl = 0.85 + 0.15 * Math.sin(performance.now() / 77 + d.id) * Math.sin(performance.now() / 137);
      const gl = ctx.createRadialGradient(dx, dy, 0, dx, dy, 11 * fl);
      gl.addColorStop(0, 'rgba(255,190,90,0.6)');
      gl.addColorStop(1, 'rgba(255,150,60,0)');
      ctx.fillStyle = gl;
      ctx.beginPath(); ctx.arc(dx, dy, 11 * fl, 0, 6.2832); ctx.fill();
    }
  }

  // An unfinished structure: chalk outline, corner posts, and beams or bags going in as it is dug.
  drawFrame(ctx, d, x, y, W, H) {
    const w = this.world;
    let prog = 0;
    for (const c of d.cells) prog += Math.min(1, w.depth[c] / w.target[c]);
    prog /= d.cells.length;
    ctx.save();
    ctx.strokeStyle = d.team === this.team ? 'rgba(240,230,200,0.55)' : 'rgba(240,160,140,0.4)';
    ctx.lineWidth = 0.7;
    ctx.setLineDash([2.5, 2]);
    if (POST_TYPES.has(d.type)) {
      const R = d.type === 'gun' ? 12.5 : 8.5;
      ctx.beginPath(); ctx.arc(x + W / 2, y + H / 2, R, 0, 6.2832); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(240,230,200,0.7)';
      ctx.font = '700 4px -apple-system, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText({ mg: 'MG', mortar: 'MORTAR', gun: 'GUN', obs: 'OBS' }[d.type], x + W / 2, y + H / 2);
      ctx.strokeStyle = 'rgba(214,190,130,0.9)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(x + W / 2, y + H / 2, R, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2); ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.strokeRect(x + 0.5, y + 0.5, W - 1, H - 1);
    ctx.setLineDash([]);
    const beam = (bx, by, bw, bh) => {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(bx + 0.6, by + 0.9, bw, bh);
      ctx.fillStyle = '#6e5232';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = 'rgba(255,230,180,0.16)';
      ctx.fillRect(bx, by, bw, Math.min(bh, 0.45));
    };
    if (prog > 0.15) for (const [px, py] of [[x + 0.5, y + 0.5], [x + W - 2.5, y + 0.5], [x + 0.5, y + H - 2.5], [x + W - 2.5, y + H - 2.5]]) beam(px, py, 2, 2);
    if (prog > 0.45) { beam(x + 0.5, y + 1, W - 1, 1.3); beam(x + 0.5, y + H - 2.3, W - 1, 1.3); }
    const n = Math.floor(clamp((prog - 0.55) / 0.45, 0, 1) * 7);
    for (let k = 0; k < n; k++) beam(x + 2 + k * ((W - 5) / 6), y + 0.5, 1.4, H - 1);
    ctx.restore();
  }

  dugoutEntrance(d) {
    const w = this.world;
    const score = { n: 0, s: 0, e: 0, w: 0 };
    const dug = (x, y) => w.inb(x, y) && w.depth[w.idx(x, y)] > 0.3 && w.structId[w.idx(x, y)] !== d.id ? 1 : 0;
    for (let x = d.x0; x < d.x0 + d.w; x++) { score.n += dug(x, d.y0 - 1); score.s += dug(x, d.y0 + d.h); }
    for (let y = d.y0; y < d.y0 + d.h; y++) { score.w += dug(d.x0 - 1, y); score.e += dug(d.x0 + d.w, y); }
    let best = d.team === 0 ? 'e' : 'w';
    for (const k of ['n', 's', 'e', 'w']) if (score[k] > score[best]) best = k;
    return best;
  }

  drawShells(ctx) {
    for (const sh of this.shells) {
      const p = sh.t / sh.flight;
      if (p < 0.7) continue;
      const a = (p - 0.7) / 0.3;
      ctx.fillStyle = `rgba(0,0,0,${(0.22 * a).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(sh.x, sh.y, 1 + a * 4, 0.8 + a * 3, 0, 0, 6.2832); ctx.fill();
    }
  }

  // Your orders on the map: arrows for moves and attacks, crosshairs for fire missions.
  drawOrders(ctx) {
    const team = this.team;
    const plan = this.phase === 'plan';
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const sq of this.squads) {
      if (sq.team !== team || !sq.order) continue;
      const o = sq.order;
      const from = plan ? this.squadCentre(sq) || o.from : o.from;
      if (!from) continue;
      if (o.kind === 'attack' && o.phase === 'form') {
        // Walk to the form-up line (dashed), then the charge from there.
        const rx = (o.rx + 0.5) * CELL, ry = (o.ry + 0.5) * CELL, a = plan ? 0.9 : 0.4;
        ctx.setLineDash([4, 5]);
        ctx.strokeStyle = `rgba(245,238,215,${a * 0.7})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(rx, ry); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = `rgba(235,95,70,${a})`;
        ctx.lineWidth = 3;
        const h = o.span * 0.5 * CELL;
        ctx.beginPath(); ctx.moveTo(rx, ry - h); ctx.lineTo(rx, ry + h); ctx.stroke();
        drawArrow(ctx, rx, ry, o.x, (o.cy + 0.5) * CELL, 'rgba(235,95,70,', a);
      } else {
        const ty = o.kind === 'attack' && o.cy !== undefined ? (o.cy + 0.5) * CELL : o.y;
        drawArrow(ctx, from.x, from.y, o.x, ty, o.kind === 'attack' ? 'rgba(235,95,70,' : 'rgba(245,238,215,', plan ? 0.9 : 0.35);
      }
    }
    for (const p of this.world.structs) {
      if (p.team !== team || !p.mission) continue;
      const { x, y } = p.mission;
      const [cx, cy] = this.postCenter(p);
      ctx.strokeStyle = plan ? 'rgba(255,200,120,0.5)' : 'rgba(255,200,120,0.2)';
      ctx.setLineDash([2, 3]); ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.quadraticCurveTo((cx + x) / 2, Math.min(cy, y) - 30, x, y); ctx.stroke();
      ctx.setLineDash([]);
      crosshair(ctx, x, y, 3 * CELL, plan ? 0.9 : 0.4, 'rgba(255,200,120,');
    }
    for (const b of this.barrages) {
      if (b.team !== team) continue;
      crosshair(ctx, b.x, b.y, 8 * CELL, plan ? 0.9 : 0.35, 'rgba(255,110,80,');
      ctx.fillStyle = 'rgba(255,150,120,0.85)';
      ctx.font = '700 6px -apple-system, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BARRAGE', b.x, b.y - 8 * CELL - 4);
    }
    ctx.restore();
  }

  // Name tags over each of your sections at night, so you know where to start an order arrow.
  drawSquadTags(ctx) {
    ctx.font = '700 12px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const sq of this.squads) {
      if (sq.team !== this.team) continue;
      const c = this.squadCentre(sq);
      if (!c) continue;
      const n = sq.members.filter((m) => m.alive && !m.downed && !m.post).length;
      const [sx, sy] = this.worldToScreen(c.x, c.y);
      const label = `${sq.name} · ${n}`;
      const tw = ctx.measureText(label).width + 16;
      const y = sy - 12 * this.cam.zoom - 16;
      ctx.fillStyle = 'rgba(22,26,40,0.82)';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(sx - tw / 2, y - 11, tw, 22, 11) : ctx.rect(sx - tw / 2, y - 11, tw, 22);
      ctx.fill();
      ctx.fillStyle = TEAM_COL[0];
      ctx.fillText(label, sx, y + 0.5);
    }
  }

  drawStrokePreview(ctx) {
    const st = this.input.stroke;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const digTool = this.tool === 'trench' || this.tool === 'crawl' || this.tool === 'wire';
    const near = st && st.tip ? st.tip : this.hover;
    if (digTool && near && this.phase === 'plan') drawGrid(ctx, near.x, near.y);
    if (st && (st.tool === 'trench' || st.tool === 'crawl' || st.tool === 'wire')) {
      // Preview exactly what will be dug: the grid squares of the snapped line, including the
      // stretch still trailing behind the pen on the stabilizer string.
      const width = st.tool === 'trench' ? 2 : 1;
      const raw = st.tip ? [...st.pts, st.tip] : st.pts;
      const nodes = snapPath(straighten(raw), width);
      ctx.fillStyle = 'rgba(240,232,210,0.28)';
      ctx.strokeStyle = 'rgba(255,250,235,0.55)';
      ctx.lineWidth = 0.35;
      for (const i of gridCells(nodes, width)) {
        const x = (i % GW) * CELL, y = ((i / GW) | 0) * CELL;
        if (!this.canDigAt(this.team, i % GW)) { ctx.fillStyle = 'rgba(255,120,100,0.3)'; ctx.fillRect(x, y, CELL, CELL); ctx.fillStyle = 'rgba(240,232,210,0.28)'; continue; }
        ctx.fillRect(x, y, CELL, CELL);
        ctx.strokeRect(x + 0.2, y + 0.2, CELL - 0.4, CELL - 0.4);
      }
      // The centre line, with a dot at each bend.
      ctx.strokeStyle = 'rgba(255,250,235,0.9)';
      ctx.lineWidth = 0.7;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      nodes.forEach((n, k) => (k ? ctx.lineTo(n.x * CELL, n.y * CELL) : ctx.moveTo(n.x * CELL, n.y * CELL)));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,250,235,0.95)';
      for (const n of nodes) { ctx.beginPath(); ctx.arc(n.x * CELL, n.y * CELL, 1, 0, 6.2832); ctx.fill(); }
    }
    if (st && st.tool === 'order' && st.tip) {
      const a = st.pts[0];
      const kind = this.orderKind(st.tip.x, st.tip.y, this.team);
      const ok = !!this.squadAt(a.x, a.y, this.team);
      drawArrow(ctx, a.x, a.y, st.tip.x, st.tip.y, !ok ? 'rgba(150,150,150,' : kind === 'attack' ? 'rgba(235,95,70,' : 'rgba(245,238,215,', 0.9);
    }
    if (st && st.tool === 'erase') {
      const p = st.pts[st.pts.length - 1];
      ctx.strokeStyle = 'rgba(255,140,120,0.8)';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.6 * CELL, 0, 6.2832); ctx.stroke();
    }
    const kind = BUILD_TOOLS[this.tool];
    const gp = this.ghost || (kind && this.hover);
    if (gp && kind) {
      const { w: sw, h: sh } = STRUCT[kind];
      const cx = Math.floor(gp.x / CELL), cy = Math.floor(gp.y / CELL);
      const x0 = cx - (sw >> 1), y0 = cy - (sh >> 1);
      const ok = this.world.canPlace(kind, cx, cy) && this.canBuildAt(this.team, cx, cy) && this.supply[this.team] >= COST[kind];
      ctx.strokeStyle = ok ? 'rgba(255,250,235,0.85)' : 'rgba(255,120,100,0.85)';
      ctx.fillStyle = ok ? 'rgba(240,232,210,0.15)' : 'rgba(255,120,100,0.15)';
      ctx.lineWidth = 0.8;
      ctx.setLineDash([2.5, 2]);
      if (kind === 'fob') {
        ctx.beginPath(); ctx.arc((x0 + sw / 2) * CELL, (y0 + sh / 2) * CELL, FOB_R * CELL, 0, 6.2832); ctx.stroke();
      }
      if (kind === 'dugout' || kind === 'ammo' || kind === 'fob') {
        ctx.fillRect(x0 * CELL, y0 * CELL, sw * CELL, sh * CELL);
        ctx.strokeRect(x0 * CELL, y0 * CELL, sw * CELL, sh * CELL);
      } else {
        const gx = (x0 + sw / 2) * CELL, gy = (y0 + sh / 2) * CELL;
        ctx.beginPath(); ctx.arc(gx, gy, kind === 'gun' ? 12.5 : 8.5, 0, 6.2832); ctx.fill(); ctx.stroke();
        if (kind === 'mortar' || kind === 'mg') {
          ctx.setLineDash([1, 4]);
          ctx.strokeStyle = 'rgba(255,250,235,0.25)';
          ctx.beginPath(); ctx.arc(gx, gy, RANGE[kind] * CELL, kind === 'mg' ? -1.25 : 0, kind === 'mg' ? 1.25 : 6.2832); ctx.stroke();
        }
        if (kind === 'obs') {
          ctx.setLineDash([1, 4]);
          ctx.strokeStyle = 'rgba(160,210,255,0.35)';
          ctx.beginPath(); ctx.arc(gx, gy, SPOT_RANGE * CELL, 0, 6.2832); ctx.stroke();
        }
      }
    } else if (this.hover && !st && digTool) {
      // The brush: the squares a tap here would start.
      const width = this.tool === 'crawl' ? 1 : 2;
      ctx.strokeStyle = 'rgba(255,250,235,0.75)';
      ctx.lineWidth = 0.6;
      ctx.setLineDash([2, 1.5]);
      for (const i of gridCells(snapPath([this.hover], width), width)) ctx.strokeRect((i % GW) * CELL + 0.3, ((i / GW) | 0) * CELL + 0.3, CELL - 0.6, CELL - 0.6);
    } else if (this.hover && !st && this.tool === 'erase') {
      const r = 1.6;
      ctx.strokeStyle = 'rgba(255,250,235,0.6)';
      ctx.lineWidth = 0.6;
      ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.arc(this.hover.x, this.hover.y, r * CELL, 0, 6.2832); ctx.stroke();
    } else if (this.hover && !st && (this.tool === 'fire' || this.tool === 'barrage')) {
      crosshair(ctx, this.hover.x, this.hover.y, (this.tool === 'fire' ? 3 : 8) * CELL, 0.6, 'rgba(255,200,120,');
    }
    ctx.restore();
  }

  drawBarks(ctx) {
    ctx.font = '600 13px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placed = [];
    for (const s of this.soldiers) {
      if (s.barkT <= 0 || !s.bark) continue;
      if (s.inDugout >= 0 && s.alive) continue;
      const [sx, sy0] = this.worldToScreen(s.x, s.y);
      let sy = sy0 - 10 * this.cam.zoom - 14;
      if (sx < -100 || sx > this.vw + 100 || sy < -40 || sy > this.vh + 40) continue;
      const a = Math.min(1, s.barkT / 0.4) * Math.min(1, (2.6 - s.barkT) * 8);
      const tw = ctx.measureText(s.bark).width + 14;
      for (let guard = 0; guard < 6; guard++) {
        const hit = placed.find((r) => Math.abs(r.x - sx) < (r.w + tw) / 2 && Math.abs(r.y - sy) < 24);
        if (!hit) break;
        sy = hit.y - 25;
      }
      placed.push({ x: sx, y: sy, w: tw });
      ctx.globalAlpha = a;
      ctx.fillStyle = s.team === 1 ? 'rgba(236,206,196,0.92)' : s.isNCO ? 'rgba(250,236,190,0.95)' : 'rgba(244,239,226,0.92)';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(sx - tw / 2, sy - 11, tw, 22, 8) : ctx.rect(sx - tw / 2, sy - 11, tw, 22);
      ctx.moveTo(sx - 5, sy + 10); ctx.lineTo(sx, sy + 17); ctx.lineTo(sx + 5, sy + 10);
      ctx.fill();
      ctx.fillStyle = '#231d14';
      ctx.fillText(s.bark, sx, sy + 0.5);
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- demo / testing
  runDemo(mode) {
    this.supply = [9999, 9999];
    if (mode === 'assault' || mode === 'support' || mode === 'sap' || mode === 'close') return this.runAssault(mode);
    // A sample line: a zigzag fire trench, an MG post in it, a mortar behind, both sections sent up.
    const fx = this.frontX(0);
    const pts = [];
    for (let y = Math.round(GH * 0.2), k = 0; y <= GH * 0.8; y += 7, k++) pts.push({ x: (fx + (k % 2 ? -2.5 : 2.5)) * CELL, y: y * CELL });
    this.issue({ t: 'dig', team: 0, pts, r: 1.05, depth: DEPTH.trench });
    this.issue({ t: 'build', team: 0, kind: 'mg', cx: fx + 1, cy: Math.round(GH * 0.45) });
    this.issue({ t: 'dig', team: 0, pts: [{ x: (fx - 8) * CELL, y: GH * 0.65 * CELL }, { x: (fx - 2) * CELL, y: GH * 0.62 * CELL }], r: 0.9, depth: DEPTH.trench });
    const mine = this.squads.filter((s) => s.team === 0);
    mine.forEach((sq, k) => this.issue({ t: 'order', team: 0, squad: sq.id, kind: 'move', x: (fx - 2) * CELL, y: GH * (k ? 0.64 : 0.36) * CELL }));
    this.cam.x = (fx - 10) * CELL; this.cam.y = GH * 0.5 * CELL;
    this.clampCam();
    if (mode === 'attack') {
      this.issue({ t: 'order', team: 0, squad: mine[0].id, kind: 'attack', x: this.frontX(1) * CELL, y: GH * 0.4 * CELL });
    }
  }
}

function drawArrow(ctx, x0, y0, x1, y1, col, a) {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 4) return;
  ctx.strokeStyle = col + (a * 0.35) + ')';
  ctx.lineWidth = 3.2;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - Math.cos(ang) * 5, y1 - Math.sin(ang) * 5); ctx.stroke();
  ctx.strokeStyle = col + a + ')';
  ctx.lineWidth = 1.1;
  ctx.setLineDash([4, 3]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = col + a + ')';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - Math.cos(ang - 0.45) * 8, y1 - Math.sin(ang - 0.45) * 8);
  ctx.lineTo(x1 - Math.cos(ang + 0.45) * 8, y1 - Math.sin(ang + 0.45) * 8);
  ctx.closePath(); ctx.fill();
}

function crosshair(ctx, x, y, r, a, col) {
  ctx.strokeStyle = col + a + ')';
  ctx.lineWidth = 0.9;
  ctx.setLineDash([3, 2]);
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x - r * 0.4, y); ctx.lineTo(x + r * 0.4, y);
  ctx.moveTo(x, y - r * 0.4); ctx.lineTo(x, y + r * 0.4);
  ctx.stroke();
}

// Straighten a stroke into a few straight segments (Ramer-Douglas-Peucker): wobble smaller than
// STRAIGHT_TOL disappears, real corners such as zigzag bends are kept sharp.
const STRAIGHT_TOL = CELL * 0.75;
export function straighten(pts) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const A = pts[a], B = pts[b];
    const dx = B.x - A.x, dy = B.y - A.y;
    const len = Math.hypot(dx, dy) || 1e-6;
    let best = -1, bd = 0;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i].x - A.x) * dy - (pts[i].y - A.y) * dx) / len;
      if (d > bd) { bd = d; best = i; }
    }
    if (best >= 0 && bd > STRAIGHT_TOL) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

// Snap a stroke to the grid. Points go to grid nodes (cell corners for 2-wide trenches, cell
// centres for 1-wide), and every segment runs straight, across or at 45 degrees, so trenches come
// out as clean runs of squares and crisp zigzags. Returns points in cell units.
export function snapPath(pts, width) {
  const off = width % 2 ? 0.5 : 0;
  const node = (p) => ({ x: Math.round(p.x / CELL - off) + off, y: Math.round(p.y / CELL - off) + off });
  const out = [node(pts[0])];
  let dir = null;
  for (let k = 1; k < pts.length; k++) {
    const prev = out[out.length - 1];
    const dx = pts[k].x / CELL - prev.x, dy = pts[k].y / CELL - prev.y;
    if (Math.hypot(dx, dy) < 0.7) continue;
    const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const ux = Math.round(Math.cos(a)), uy = Math.round(Math.sin(a));
    const steps = Math.round((dx * ux + dy * uy) / (ux * ux + uy * uy));
    if (steps <= 0) continue;
    const q = { x: prev.x + ux * steps, y: prev.y + uy * steps };
    // Carry straight on rather than adding a bend when the direction hasn't changed.
    if (dir && dir.x === ux && dir.y === uy && out.length > 1) out[out.length - 1] = q;
    else out.push(q);
    dir = { x: ux, y: uy };
  }
  return out;
}

// The cells a snapped line covers: every cell whose centre is within half the trench width of
// the line, measured square to it. Diagonal runs come out as an even staircase the same width
// as straight runs.
export function gridCells(nodes, width) {
  const set = new Set();
  const lim = width === 1 ? 0.75 : 0.95;
  const segs = nodes.length > 1 ? nodes.slice(1).map((b, k) => [nodes[k], b]) : [[nodes[0], nodes[0]]];
  for (const [a, b] of segs) {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    for (let cy = Math.floor(Math.min(a.y, b.y) - 2); cy <= Math.ceil(Math.max(a.y, b.y) + 1); cy++) {
      for (let cx = Math.floor(Math.min(a.x, b.x) - 2); cx <= Math.ceil(Math.max(a.x, b.x) + 1); cx++) {
        if (cx < 0 || cy < 0 || cx >= GW || cy >= GH) continue;
        const px = cx + 0.5, py = cy + 0.5;
        const t = L2 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / L2)) : 0;
        if (Math.hypot(px - a.x - dx * t, py - a.y - dy * t) <= lim) set.add(cy * GW + cx);
      }
    }
  }
  return set;
}

// Faint grid lines round the pen while drawing trenches, fading out with distance.
function drawGrid(ctx, x, y) {
  const R = 10;
  const cx = Math.round(x / CELL), cy = Math.round(y / CELL);
  ctx.save();
  ctx.lineWidth = 0.3;
  for (let k = -R; k <= R; k++) {
    const a = 0.22 * (1 - Math.abs(k) / (R + 1));
    const span = Math.sqrt(Math.max(0, R * R - k * k));
    ctx.strokeStyle = `rgba(255,250,235,${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo((cx + k) * CELL, (cy - span) * CELL); ctx.lineTo((cx + k) * CELL, (cy + span) * CELL);
    ctx.moveTo((cx - span) * CELL, (cy + k) * CELL); ctx.lineTo((cx + span) * CELL, (cy + k) * CELL);
    ctx.stroke();
  }
  ctx.restore();
}
