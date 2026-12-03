import { CELL, GW, GH, TS, WORLD_W, WORLD_H, DEPTH, NO_MANS_LAND } from './config.js';
import { clamp, rand, pick, gauss } from './util.js';
import { World } from './world.js';
import { TerrainRenderer } from './terrain.js';
import { Soldier, BARK } from './soldier.js';
import { drawSoldier } from './drawSoldier.js';
import { FX } from './effects.js';
import { GameAudio } from './audio.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { findPath } from './path.js';
import { renderDugout, dugoutPoints } from './art.js';

const STEP = 1 / 60;
const SQUAD_NAMES = ['1st Section', '2nd Section', '3rd Section', '4th Section', '5th Section'];
const MAX_SQUADS = 5;
const DG = 4; // danger map bucket size in cells

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = new World();
    this.world.generate();
    this.terrain = new TerrainRenderer(this.world);
    this.fx = new FX();
    this.audio = new GameAudio();
    this.soldiers = [];
    this.squads = [];
    this.time = 0;
    this.speed = 1;
    this.paused = false;
    this.cam = { x: WORLD_W / 2, y: WORLD_H * 0.6, zoom: 2 };
    this.minZoom = 0.5; this.maxZoom = 6;
    this.tool = 'trench';
    this.selected = null;
    this.hover = null;
    this.ghost = null;
    this.barrage = { active: false, t: 0, next: 0 };
    this.shells = [];
    this.dw = Math.ceil(GW / DG); this.dh = Math.ceil(GH / DG);
    this.danger = new Float32Array(this.dw * this.dh);
    this.dangerT = 0;
    this.shake = 0;
    this.lastScrape = 0;
    this.costCalm = (i) => this.cellCost(i, false);
    this.costFear = (i) => this.cellCost(i, true);
    this.hatch = this.makeHatch();
    this.firstResize = true;
    this.resize();
    addEventListener('resize', () => this.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 300));
    if (window.visualViewport) visualViewport.addEventListener('resize', () => this.resize());
    if (window.ResizeObserver) new ResizeObserver(() => this.resize()).observe(canvas);
    this.input = new Input(this, canvas);
    this.ui = new UI(this);
    this.spawnSquad(WORLD_W / 2, WORLD_H * 0.8);
  }

  // ---------------------------------------------------------------- setup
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
      this.cam.zoom = clamp(this.vw / (55 * CELL), 1.5, 5);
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

  spawnSquad(x, y) {
    if (this.squads.length >= MAX_SQUADS) return null;
    const sq = { id: this.squads.length, name: SQUAD_NAMES[this.squads.length], nco: null, members: [], cd: 2, order: null, leaderless: 0 };
    for (let k = 0; k < 9; k++) {
      const s = new Soldier(x + rand(-30, 30), y + rand(-18, 18), sq, k === 0);
      sq.members.push(s);
      this.soldiers.push(s);
    }
    sq.nco = sq.members[0];
    this.squads.push(sq);
    return sq;
  }

  reinforce() {
    const sq = this.spawnSquad(rand(WORLD_W * 0.25, WORLD_W * 0.75), WORLD_H - CELL * 4);
    if (sq) sq.nco.say(this, 'Reinforcements, reporting!', true);
  }

  // ---------------------------------------------------------------- loop
  start() {
    let last = performance.now(), acc = 0;
    const frame = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!this.paused) {
        acc += dt * this.speed;
        let steps = 0;
        while (acc >= STEP && steps < 16) { this.update(STEP); acc -= STEP; steps++; }
        if (steps >= 16) acc = 0;
      }
      this.ui.update(dt);
      this.render(dt);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  fastForward(seconds) {
    const n = Math.round(seconds / STEP);
    for (let i = 0; i < n; i++) this.update(STEP);
  }

  update(dt) {
    this.time += dt;
    this.dangerT += dt;
    if (this.dangerT > 0.5) {
      const k = Math.exp(-this.dangerT / 30);
      for (let i = 0; i < this.danger.length; i++) this.danger[i] *= k;
      this.dangerT = 0;
    }
    this.updateBarrage(dt);
    for (const s of this.soldiers) s.update(dt, this);
    this.updateSquads(dt);
    // Occupied dugouts have a stove going.
    for (const d of this.world.dugouts) {
      if (d.complete && d.art && Math.random() < dt * 1.2 && this.dugoutOccupants(d)) {
        const [px, py] = d.art.pts.pipe;
        this.fx.puff(px, py);
      }
    }
    this.fx.update(dt);
  }

  // ---------------------------------------------------------------- queries used by the AI
  findPath(start, goal, fearful) {
    return findPath(start, goal, fearful ? this.costFear : this.costCalm, 5000);
  }

  cellCost(i, fearful) {
    const w = this.world;
    let c = 1;
    const cov = w.cover(i);
    if (cov < 0.3) c += 0.35;       // men prefer to walk in trenches
    c += w.spoil[i] * 0.8;          // climbing over dirt piles is slow
    if (w.crater[i] > 0.4 && w.depth[i] < 0.2) c += 0.3;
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

  allowBark() {
    let n = 0;
    for (const s of this.soldiers) if (s.barkT > 0) n++;
    return n < 5;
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
      if (s.inDugout === d.id || (s.goal >= 0 && this.world.dugoutId[s.goal] === d.id && s.action === 'cover')) n++;
    }
    return n;
  }

  onCasualty(s, dead) {
    let witness = null, wd = 1e9;
    for (const o of this.soldiers) {
      if (o === s || !o.alive || o.downed) continue;
      const d = Math.hypot(o.x - s.x, o.y - s.y) / CELL;
      if (d > 14) continue;
      o.fear = clamp(o.fear + (1 - d / 14) * (dead ? 0.3 : 0.18) * (1.2 - o.bravery * 0.5), 0, 1);
      o.lookAt = s; o.lookT = 1.5;
      if (d < wd) { wd = d; witness = o; }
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
          const cand = members.filter((m) => m.action !== 'panic').sort((a, b) => b.bravery - a.bravery)[0];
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
      if (this.barrage.active) {
        if (sq.order !== 'cover') {
          sq.order = 'cover';
          n.say(this, BARK.ncoCover, true);
          sq.cd = rand(6, 10);
          for (const m of members) m.thinkT = Math.min(m.thinkT, rand(0.1, 0.6));
        } else sq.cd = 3;
        continue;
      }
      if (sq.order === 'cover') {
        sq.order = null;
        n.say(this, BARK.allClear, true);
        sq.cd = 6;
        continue;
      }
      const idle = members.filter((m) => m.action === 'idle').length;
      if (this.world.work.size > 0 && idle >= 2) {
        sq.order = 'dig';
        n.say(this, BARK.orderDig, true);
        sq.cd = rand(14, 22);
        for (const m of members) if (m.action === 'idle') m.thinkT = rand(0.2, 1.0);
        continue;
      }
      if (this.world.work.size === 0 && sq.order === 'dig') sq.order = null;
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

  // ---------------------------------------------------------------- artillery
  startBarrage() {
    this.audio.unlock();
    if (this.barrage.active) { this.barrage.t += 10; return; }
    this.barrage = { active: true, t: 22, next: 1.2 };
  }

  updateBarrage(dt) {
    const b = this.barrage;
    if (b.active) {
      b.t -= dt; b.next -= dt;
      if (b.next <= 0 && b.t > 0) { this.fireShell(); b.next = rand(0.25, 0.9); }
      if (b.t <= 0 && this.shells.length === 0) {
        b.active = false;
        for (const sq of this.squads) sq.cd = rand(1.5, 3);
      }
    }
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.t += dt;
      if (!sh.warned && sh.t > sh.flight - 0.9) {
        sh.warned = true;
        for (const s of this.soldiers) s.heardIncoming(this, sh.x, sh.y);
      }
      if (sh.t >= sh.flight) { this.shells.splice(i, 1); this.impact(sh.x, sh.y); }
    }
  }

  fireShell() {
    let tx, ty;
    const alive = this.soldiers.filter((s) => s.alive);
    // Enemy gunners range on your line roughly, not on individual men.
    if (alive.length && Math.random() < 0.45) {
      const s = pick(alive);
      tx = s.x + gauss() * CELL * 7.5; ty = s.y + gauss() * CELL * 7.5;
    } else {
      tx = rand(CELL * 6, WORLD_W - CELL * 6);
      ty = rand(WORLD_H * (NO_MANS_LAND - 0.04), WORLD_H * 0.95);
    }
    tx = clamp(tx, CELL * 2, WORLD_W - CELL * 2);
    ty = clamp(ty, WORLD_H * 0.15, WORLD_H - CELL * 2);
    const flight = rand(1.3, 1.9);
    this.shells.push({ x: tx, y: ty, t: 0, flight, warned: false });
    const { vol, pan } = this.audioPos(tx, ty);
    this.audio.whistle(flight, vol, pan);
  }

  impact(x, y) {
    const w = this.world;
    const bi = w.cellOf(x, y);
    const blastInTrench = w.depth[bi] > 0.35 && !w.shelterAt(bi);

    let hitDug = null;
    for (const d of w.dugouts) {
      if (!d.complete) continue;
      const x0 = (d.x0 - 0.5) * CELL, y0 = (d.y0 - 0.5) * CELL;
      if (x > x0 && x < x0 + (d.w + 1) * CELL && y > y0 && y < y0 + (d.h + 1) * CELL) { hitDug = d; break; }
    }
    let collapsed = false;
    if (hitDug) { hitDug.hp -= 0.35; collapsed = hitDug.hp <= 0; }

    // Shrapnel. Within a straight open trench it carries much further; traverses and zigzags stop it.
    const R = CELL * 3.3, RT = CELL * 6.5, RF = CELL * 22;
    for (const s of this.soldiers) {
      if (!s.alive) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d > RF) continue;
      const sd = w.depth[s.cell];
      const inTrench = sd > 0.35;
      let p, reach = R;
      if (s.inDugout >= 0) {
        p = collapsed && hitDug && s.inDugout === hitDug.id ? 0.8 : 0;
      } else if (inTrench) {
        const los = w.lineOpen(bi, s.cell);
        if (los && blastInTrench) { reach = RT; p = 1; }
        else if (los) p = 1 - 0.7 * Math.min(1, sd);
        else p = 0.1;
      } else {
        p = 1 - Math.min(0.6, w.crater[s.cell] * 0.5);
      }
      if (s.stance > 1.5) p *= 0.55;
      let dmg = 0, knock = 0;
      if (d < reach && p > 0) {
        const f = 1 - d / reach;
        dmg = f * f * 1.8 * p * rand(0.7, 1.3);
        knock = f * p * 110;
      }
      const shelter = s.inDugout >= 0 ? 0.65 : Math.min(1, w.cover(s.cell)) * 0.4;
      const fearAdd = Math.max(0, 1 - d / RF) * 0.5 * (1 - shelter) * (1.25 - 0.55 * s.bravery) + (dmg > 0 ? 0.2 : 0);
      s.hitByBlast(this, x, y, dmg, fearAdd, knock);
    }

    if (hitDug) {
      if (collapsed) w.collapseDugout(hitDug);
      this.fx.dust(x, y, 10, '#7d6a50');
    } else {
      w.blast(x, y, 2.4);
    }
    this.fx.explosion(x, y);

    const bx = ((x / CELL) / DG) | 0, by = ((y / CELL) / DG) | 0;
    for (let yy = by - 2; yy <= by + 2; yy++) for (let xx = bx - 2; xx <= bx + 2; xx++) {
      if (xx < 0 || yy < 0 || xx >= this.dw || yy >= this.dh) continue;
      const f = 1 - Math.hypot(xx - bx, yy - by) / 2.6;
      if (f > 0) this.danger[yy * this.dw + xx] += 0.7 * f;
    }

    const { vol, pan, onScreen } = this.audioPos(x, y);
    this.audio.boom(vol, pan);
    if (onScreen) this.shake = Math.max(this.shake, 9 * vol);
  }

  // ---------------------------------------------------------------- player actions
  commitStroke(st) {
    if (st.tool === 'erase' || st.tool === 'pan') return;
    const w = this.world;
    if (st.tool === 'dugout') {
      const p = st.pts[st.pts.length - 1];
      w.placeDugout(Math.floor(p.x / CELL), Math.floor(p.y / CELL));
    } else {
      const depth = st.tool === 'crawl' ? DEPTH.crawl : DEPTH.trench;
      const kind = 1;
      const r = strokeRadius(st);
      for (const p of resample(straighten(st.pts))) {
        const cx = p.x / CELL, cy = p.y / CELL;
        for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r); y++) {
          for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r); x++) {
            if (!w.inb(x, y)) continue;
            if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r) continue;
            w.addBlueprint(y * GW + x, depth, kind);
          }
        }
      }
    }
    for (const sq of this.squads) if (!this.barrage.active) sq.cd = Math.min(sq.cd, rand(0.3, 1.2));
  }

  eraseAt(wx, wy) {
    const w = this.world, r = 1.6;
    const cx = wx / CELL, cy = wy / CELL;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if (!w.inb(x, y)) continue;
        if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r) continue;
        w.eraseCell(y * GW + x);
      }
    }
  }

  tapAt(wx, wy) {
    let best = null, bd = CELL * 1.8;
    for (const s of this.soldiers) {
      const d = Math.hypot(s.x - wx, s.y - wy);
      if (d < bd) { bd = d; best = s; }
    }
    this.selected = best;
    this.ui.t = 0;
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
    this.drawBlueprint(ctx, v);
    this.fx.drawLow(ctx);

    const m = 20;
    const vis = (s) => s.x > v.x0 - m && s.x < v.x1 + m && s.y > v.y0 - m && s.y < v.y1 + m;
    for (const s of this.soldiers) if (!s.alive && vis(s)) drawSoldier(ctx, s, this.time, s === this.selected);
    for (const s of this.soldiers) if (s.alive && s.downed && vis(s)) drawSoldier(ctx, s, this.time, s === this.selected);
    for (const s of this.soldiers) if (s.alive && !s.downed && vis(s)) drawSoldier(ctx, s, this.time, s === this.selected);

    this.drawDugouts(ctx);
    this.drawShells(ctx);
    this.fx.drawHigh(ctx);
    this.drawStrokePreview(ctx);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawBarks(ctx);
  }

  drawLabels(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(235,215,170,0.35)';
    ctx.font = '700 9px -apple-system, system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let x = WORLD_W * 0.2; x < WORLD_W; x += WORLD_W * 0.3) {
      ctx.fillText('▲ ENEMY TRENCHES', x, CELL * 12);
      ctx.fillText("NO MAN'S LAND", x + WORLD_W * 0.12, WORLD_H * NO_MANS_LAND * 0.62);
    }
    ctx.restore();
  }

  drawBlueprint(ctx, v) {
    const w = this.world;
    if (!w.work.size) return;
    ctx.save();
    ctx.beginPath();
    for (const i of w.work) {
      const x = (i % GW) * CELL, y = ((i / GW) | 0) * CELL;
      if (x < v.x0 - CELL || x > v.x1 || y < v.y0 - CELL || y > v.y1) continue;
      ctx.rect(x, y, CELL, CELL);
    }
    ctx.globalAlpha = 0.5 + 0.15 * Math.sin(this.time * 3);
    ctx.fillStyle = this.hatch;
    ctx.fill();
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = '#f2ead2';
    ctx.fill();
    ctx.restore();
  }

  drawDugouts(ctx) {
    const w = this.world;
    for (const d of w.dugouts) {
      const x = d.x0 * CELL, y = d.y0 * CELL, W = d.w * CELL, H = d.h * CELL;
      if (!d.complete) { this.drawDugoutFrame(ctx, d, x, y, W, H); continue; }
      // Entrance faces whichever side has the most dug trench next to it.
      const side = this.dugoutEntrance(d);
      const dmg = d.hp >= 0.99 ? 0 : d.hp > 0.45 ? 1 : 2;
      const key = side + dmg;
      if (!d.art || d.art.key !== key) d.art = { key, side, ...renderDugout(d, side, dmg), pts: dugoutPoints(d, side) };
      const a = d.art;
      ctx.drawImage(a.canvas, x + a.ox, y + a.oy, a.w, a.h);
      const occ = this.dugoutOccupants(d);
      if (occ) {
        // Lantern light spilling out of the doorway, flickering.
        const [dx, dy] = a.pts.door;
        const fl = 0.85 + 0.15 * Math.sin(this.time * 13 + d.id) * Math.sin(this.time * 7.3);
        const gl = ctx.createRadialGradient(dx, dy, 0, dx, dy, 9 * fl);
        gl.addColorStop(0, 'rgba(255,190,90,0.55)');
        gl.addColorStop(1, 'rgba(255,150,60,0)');
        ctx.fillStyle = gl;
        ctx.beginPath(); ctx.arc(dx, dy, 9 * fl, 0, 6.2832); ctx.fill();
        const [bx, by] = [x + W - 2.5, y + 2.5];
        ctx.fillStyle = 'rgba(20,16,10,0.8)';
        ctx.beginPath(); ctx.arc(bx, by, 2.6, 0, 6.2832); ctx.fill();
        ctx.fillStyle = '#f0e4c0';
        ctx.font = '700 3.4px -apple-system, system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(occ), bx, by + 0.2);
      }
    }
  }

  dugoutOccupants(d) {
    let n = 0;
    for (const s of this.soldiers) if (s.alive && s.inDugout === d.id) n++;
    return n;
  }

  // An unfinished dugout: chalk outline, corner posts, and roof beams going in as the digging progresses.
  drawDugoutFrame(ctx, d, x, y, W, H) {
    const w = this.world;
    let prog = 0;
    for (const c of d.cells) prog += Math.min(1, w.depth[c] / w.target[c]);
    prog /= d.cells.length;
    ctx.save();
    ctx.strokeStyle = 'rgba(240,230,200,0.5)';
    ctx.lineWidth = 0.7;
    ctx.setLineDash([2.5, 2]);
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
    const dug = (x, y) => w.inb(x, y) && w.depth[w.idx(x, y)] > 0.3 && w.dugoutId[w.idx(x, y)] !== d.id ? 1 : 0;
    for (let x = d.x0; x < d.x0 + d.w; x++) { score.n += dug(x, d.y0 - 1); score.s += dug(x, d.y0 + d.h); }
    for (let y = d.y0; y < d.y0 + d.h; y++) { score.w += dug(d.x0 - 1, y); score.e += dug(d.x0 + d.w, y); }
    let best = 's';
    for (const k of ['n', 'e', 'w']) if (score[k] > score[best]) best = k;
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

  drawStrokePreview(ctx) {
    const st = this.input.stroke;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (st && (st.tool === 'trench' || st.tool === 'crawl')) {
      // Preview exactly what will be dug: the straightened line, plus the stabilizer string to the pen tip.
      const pts = st.pts.length > 1 ? straighten(st.pts) : st.pts;
      const end = pts[pts.length - 1];
      ctx.strokeStyle = 'rgba(240,232,210,0.3)';
      ctx.lineWidth = strokeRadius(st) * 2 * CELL;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,250,235,0.85)';
      ctx.lineWidth = 0.8;
      ctx.setLineDash([3, 2]);
      ctx.stroke();
      if (st.tip) {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(255,250,235,0.35)';
        ctx.lineWidth = 0.5;
        ctx.beginPath(); ctx.moveTo(end.x, end.y); ctx.lineTo(st.tip.x, st.tip.y); ctx.stroke();
        ctx.fillStyle = 'rgba(255,250,235,0.9)';
        ctx.beginPath(); ctx.arc(end.x, end.y, 1.2, 0, 6.2832); ctx.fill();
      }
      ctx.setLineDash([]);
    }
    if (st && st.tool === 'erase') {
      const p = st.pts[st.pts.length - 1];
      ctx.strokeStyle = 'rgba(255,140,120,0.8)';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.6 * CELL, 0, 6.2832); ctx.stroke();
    }
    const gp = this.ghost || (this.tool === 'dugout' && this.hover);
    if (gp) {
      const cx = Math.floor(gp.x / CELL), cy = Math.floor(gp.y / CELL);
      ctx.strokeStyle = 'rgba(255,250,235,0.85)';
      ctx.fillStyle = 'rgba(240,232,210,0.15)';
      ctx.lineWidth = 0.8;
      ctx.setLineDash([2.5, 2]);
      ctx.fillRect((cx - 2) * CELL, (cy - 1) * CELL, 4 * CELL, 3 * CELL);
      ctx.strokeRect((cx - 2) * CELL, (cy - 1) * CELL, 4 * CELL, 3 * CELL);
    } else if (this.hover && !st && (this.tool === 'trench' || this.tool === 'crawl' || this.tool === 'erase')) {
      const r = this.tool === 'crawl' ? 0.72 : this.tool === 'erase' ? 1.6 : 1.05;
      ctx.strokeStyle = 'rgba(255,250,235,0.6)';
      ctx.lineWidth = 0.6;
      ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.arc(this.hover.x, this.hover.y, r * CELL, 0, 6.2832); ctx.stroke();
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
      // Stack bubbles that would overlap.
      for (let guard = 0; guard < 6; guard++) {
        const hit = placed.find((r) => Math.abs(r.x - sx) < (r.w + tw) / 2 && Math.abs(r.y - sy) < 24);
        if (!hit) break;
        sy = hit.y - 25;
      }
      placed.push({ x: sx, y: sy, w: tw });
      ctx.globalAlpha = a;
      ctx.fillStyle = s.isNCO ? 'rgba(250,236,190,0.95)' : 'rgba(244,239,226,0.92)';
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
    const pts = [];
    for (let k = 0; k <= 10; k++) pts.push({ x: (50 + k * 8) * CELL, y: (64 + (k % 2 ? -3 : 3)) * CELL, p: 0.5 });
    this.commitStroke({ tool: 'trench', src: 'demo', pts });
    this.commitStroke({ tool: 'crawl', src: 'demo', pts: [{ x: 90 * CELL, y: 67 * CELL, p: 0.5 }, { x: 90 * CELL, y: 76 * CELL, p: 0.5 }] });
    this.commitStroke({ tool: 'dugout', src: 'demo', pts: [{ x: 90 * CELL, y: 78 * CELL, p: 0.5 }] });
    this.cam.x = 90 * CELL; this.cam.y = 70 * CELL;
    this.clampCam();
    if (mode === 'barrage') this.startBarrage();
  }
}

// One width for the whole stroke, set by the average pen pressure. Per-point width made lumpy edges.
function strokeRadius(st) {
  const base = st.tool === 'crawl' ? 0.72 : 1.05;
  if (st.src !== 'pen' || !st.pts.length) return base;
  let sum = 0;
  for (const p of st.pts) sum += p.p;
  return base * (0.8 + 0.5 * clamp(sum / st.pts.length, 0, 1));
}

// Straighten a stroke into a few straight segments (Ramer-Douglas-Peucker): wobble smaller than
// STRAIGHT_TOL disappears, real corners such as zigzag bends are kept sharp.
const STRAIGHT_TOL = CELL * 0.75;
function straighten(pts) {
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

// Points at even spacing along the polyline, for stamping the trench into the grid.
function resample(pts) {
  const step = CELL * 0.35;
  const res = [pts[0]];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let d = step - carry;
    while (d <= len) {
      const t = d / len;
      res.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, p: a.p + (b.p - a.p) * t });
      d += step;
    }
    carry = len - (d - step);
  }
  res.push(pts[pts.length - 1]);
  return res;
}
