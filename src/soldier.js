// Soldier AI. Each man has a personality (bravery, diligence, steadiness), needs (fear, fatigue)
// and picks what to do with utility scoring a few times a second: carry out his squad's order,
// fight, dig, crew a weapon, take cover, help the wounded, rest, or idle. Actions drive movement,
// posture and animation. Small behaviours (glancing around, flinching, ducking at a whistle,
// chatting, smoking) are what make them feel alive.
import { CELL, GW, GH, WORLD_W, WORLD_H, RANGE, TRENCH_DEPTH, fwd, fwdX } from './config.js';
import { clamp, rand, pick, random, angDiff, turnToward, damp } from './util.js';

const SURNAMES = ['Baker', 'Hughes', 'Miller', 'Novak', 'Dubois', 'Walsh', 'Carter', 'Fischer', 'Reid', 'Kowalski', 'Hart', 'Bell',
  'Moreau', 'Price', 'Doyle', 'Shaw', 'Ward', 'Lang', 'Ellis', 'Kerr', 'Brooks', 'Hale', 'Quinn', 'Rossi', 'Grant', 'Mason',
  'Pike', 'Lowe', 'Webb', 'Finch', 'Adler', 'Byrne', 'Nolan', 'Voss', 'Marsh', 'Cole'];
const FIRST = ['Tom', 'Harry', 'Jack', 'Bill', 'Arthur', 'Fred', 'Ned', 'Sam', 'Alf', 'George', 'Walt', 'Eddie', 'Joe', 'Frank', 'Stan', 'Len', 'Percy', 'Mick'];

export const BARK = {
  orderDig: ['Right lads, get digging!', 'Follow the chalk lines!', 'Shovels out, boys!', 'Put your backs into it!'],
  dig: ["Ground's like rock.", 'Another one…', 'My hands are raw.', 'Deeper, they said…', 'Heave!'],
  incoming: ['Incoming!', 'Get down!', 'Shell!', 'Down, down!'],
  ncoCover: ['Take cover!', 'Into the dugouts!', 'Heads down, lads!'],
  scared: ['Make it stop…', 'Oh God…', 'Too close!'],
  hit: ['Argh!', "I'm hit!"],
  wounded: ['Medic!', 'Help me!', 'Stretcher bearer!', 'My leg…'],
  help: ['Hold on, mate!', "I've got you.", 'Stay with me!'],
  helped: ['Thanks, mate…', "I'll be alright."],
  rest: ['Just a minute…', 'Smoke break.', 'Anyone got a light?', 'My back…'],
  chat: ['Heard from home?', 'Bloody mud.', "Tea's cold again.", "When's relief?", 'Ha! Good one.', 'Chin up.', 'Got a match?', 'Wish I was home.'],
  panic: ["I can't stay here!", "I'm getting out!", "We're done for!"],
  steady: ['Steady, lads!', 'Hold together!', 'Keep calm!'],
  allClear: ['All clear! Back to work.', 'Up you get, lads.', 'Check on each other!'],
  newNco: ["I'm in charge now! On me!", 'Right — follow me, lads!'],
  manDown: ['Man down!', 'No!', 'They got him!'],
  stopPanic: ['Get back here!', 'Hold your ground!'],
  move: ['Move out!', 'On me, lads!', 'This way!'],
  attack: ['Over the top!', 'Fix bayonets!', 'Go, go, go!', 'Follow me!'],
  spotted: ['Enemy!', 'Movement out front!', 'There they are!', 'Contact!'],
  fire: ['Fire!', 'Give them hell!', 'Pick your targets!'],
  pinned: ["We're pinned!", 'Keep down!', "Can't move!"],
  taken: ['Trench is ours!', 'Hold this line!', 'Dig in here!'],
  crew: ['On the gun!', 'Feed me belts!', 'Ranging…'],
};

const SPEED = { stroll: 1.2, walk: 2.0, jog: 3.0, run: 3.9, crawl: 0.6 }; // cells per second
let nextId = 1;
export function resetSoldierIds() { nextId = 1; }

export class Soldier {
  constructor(x, y, squad, isNCO) {
    this.id = nextId++;
    this.team = squad.team;
    this.x = x; this.y = y; this.vx = 0; this.vy = 0; this.kx = 0; this.ky = 0;
    this.angle = fwd(this.team) + rand(-0.4, 0.4);
    this.faceGoal = this.angle;
    this.headAng = this.angle;
    this.glanceOff = 0; this.glanceT = rand(0.5, 2);
    this.squad = squad; this.isNCO = isNCO;
    this.name = pick(FIRST) + ' ' + pick(SURNAMES);
    this.bravery = rand(0.3, 1);
    this.diligence = rand(0.5, 1);
    this.steadiness = rand(0.35, 1);
    this.marksman = rand(0.7, 1.3);
    // What sort of section he's in: assault troops fight close and hard, engineers dig fast.
    this.kind = squad.kind || 'rifle';
    this.range = RANGE.rifle; this.hitMul = 1; this.meleeB = 0; this.spMul = 1; this.digMul = 1;
    if (this.kind === 'assault') { this.range = RANGE.rifle * 0.6; this.hitMul = 1.5; this.meleeB = 0.2; this.spMul = 1.12; this.bravery = Math.min(1, this.bravery + 0.25); }
    if (this.kind === 'engineer') { this.digMul = 1.8; this.marksman *= 0.8; }
    this.stab = 1; // aim stability: full when settled, drained by moving, firing and near misses
    if (isNCO) { this.bravery = Math.max(this.bravery, 0.8); this.steadiness = Math.max(this.steadiness, 0.8); }
    this.smoker = random() < 0.45;
    this.health = 1; this.fatigue = rand(0, 0.15); this.fear = 0;
    this.alive = true; this.downed = false; this.bleed = 0;
    this.action = 'idle'; this.sub = null; this.thinkT = rand(0.1, 0.8);
    this.path = null; this.pathI = 0; this.goal = -1; this.moveMode = 'walk';
    this.stance = 0; this.stanceGoal = 0; this.walkPhase = rand(0, 4); this.moveAmt = 0;
    this.posture = 'stand'; this.digging = false; this.digT = rand(0, 1); this.digCell = -1; this.digStand = -1;
    this.flinch = 0; this.duckT = 0; this.pendingDuck = 0; this.duckDur = 1;
    this.lookAt = null; this.lookT = 0;
    this.bark = null; this.barkT = 0; this.barkCD = rand(1, 5);
    this.fallT = 1; this.fallSpin = 0; this.seed = random();
    this.helping = null; this.helper = null; this.bandageT = 0; this.limpT = 0;
    this.inDugout = -1; this.cell = 0; this.smoking = false; this.crawled = false;
    // Orders and combat
    this.slot = -1; this.slotReached = true; this.arrived = true; this.pinned = false; this.pauseT = 0;
    this.climbT = 0; this.climbFor = -1; this.sunk = 0;
    this.post = null; this.foe = null; this.foeD = 1e9; this.shootT = rand(0.5, 2); this.exposed = false;
  }

  get rank() { return this.isNCO ? 'Sgt.' : 'Pte.'; }

  traitsText() {
    const t = [];
    if (this.bravery > 0.8) t.push('Brave'); else if (this.bravery < 0.45) t.push('Nervous');
    if (this.diligence > 0.88) t.push('Hard worker'); else if (this.diligence < 0.6) t.push('Idler');
    if (this.steadiness > 0.85) t.push('Steady'); else if (this.steadiness < 0.5) t.push('Jumpy');
    if (this.marksman > 1.15) t.push('Good shot');
    if (this.smoker) t.push('Smoker');
    return t.join(', ') || 'Ordinary';
  }

  activityText() {
    if (!this.alive) return 'Killed';
    if (this.downed) return this.helper ? 'Wounded — being patched up' : 'Wounded';
    switch (this.action) {
      case 'dig': return this.digging ? 'Digging' : 'Heading to dig';
      case 'rest': return this.smoking ? 'Resting, smoking' : 'Resting';
      case 'cover': return this.inDugout >= 0 ? 'Sheltering in dugout' : 'Taking cover';
      case 'help': return this.bandageT > 0 ? 'Bandaging a mate' : 'Running to a wounded mate';
      case 'panic': return 'Panicking!';
      case 'fight': return 'Firing at the enemy';
      case 'advance': return this.pinned ? 'Pinned down' : this.squad.order && this.squad.order.phase === 'form' ? 'Forming up for the attack' : 'Charging';
      case 'clear': return 'Clearing the enemy trench';
      case 'move': return 'Moving to position';
      case 'crew': return this.post ? (this.post.type === 'mg' ? 'Manning the machine gun' : 'Crewing the mortar') : 'Crewing';
      case 'idle': {
        const k = this.sub && this.sub.kind;
        return { chat: 'Chatting', smoke: 'Having a smoke', check: 'Checking his rifle', wander: 'Moving about', back: 'Returning to position' }[k] || 'Holding position';
      }
    }
    return this.action;
  }

  say(g, list, force) {
    if (!force && (this.barkCD > 0 || !g.allowBark())) return false;
    this.bark = Array.isArray(list) ? pick(list) : list;
    this.barkT = 2.6;
    this.barkCD = rand(4, 9);
    return true;
  }

  // ---------------------------------------------------------------- main update
  update(dt, g) {
    const w = g.world;
    this.barkT -= dt;
    this.barkCD -= dt;
    this.flinch = damp(this.flinch, 0, 3.5, dt);

    if (!this.alive) {
      this.fallT = Math.min(1, this.fallT + dt / 0.7);
      this.x = clamp(this.x + this.kx * dt, 2, WORLD_W - 2);
      this.y = clamp(this.y + this.ky * dt, 2, WORLD_H - 2);
      this.kx = damp(this.kx, 0, 5, dt);
      this.ky = damp(this.ky, 0, 5, dt);
      return;
    }

    this.cell = w.cellOf(this.x, this.y);
    const sh = w.shelterAt(this.cell);
    this.inDugout = sh && sh.team === this.team ? sh.id : -1;
    const cov = w.cover(this.cell);

    // Fear wears off: faster for steady men, near the sergeant, under cover, and when it's quiet.
    let calm = 0.035 * this.steadiness;
    if (g.ncoNear(this)) calm *= 1.8;
    if (cov > 0.6) calm *= 1.5;
    if (this.inDugout >= 0) calm *= 2.2;
    calm *= 1 - Math.min(0.7, g.dangerAtCell(this.cell) * 0.6);
    this.fear = Math.max(0, this.fear - calm * dt);
    if (this.limpT > 0) this.limpT -= dt;

    if (this.downed) { this.updateDowned(dt, g); return; }

    if (this.pendingDuck > 0) {
      this.pendingDuck -= dt;
      if (this.pendingDuck <= 0) {
        this.duckT = this.duckDur;
        if (random() < 0.35) this.say(g, BARK.incoming);
      }
    }

    this.thinkT -= dt;
    if (this.thinkT <= 0) { this.think(g); this.thinkT = rand(0.35, 0.7); }

    this.posture = 'stand'; this.stanceGoal = 0; this.digging = false; this.smoking = false; this.exposed = false;
    switch (this.action) {
      case 'dig': this.doDig(dt, g); break;
      case 'rest': this.doRest(dt, g); break;
      case 'cover': this.doCover(dt, g); break;
      case 'help': this.doHelp(dt, g); break;
      case 'panic': this.doPanic(dt, g); break;
      case 'fight': this.doFight(dt, g); break;
      case 'advance': this.doAdvance(dt, g); break;
      case 'clear': this.doClear(dt, g); break;
      case 'move': this.doMove(dt, g); break;
      case 'crew': this.doCrew(dt, g); break;
      default: this.doIdle(dt, g); break;
    }

    let sg = this.stanceGoal;
    if (this.path && this.moveMode === 'run' && this.fear > 0.35 && sg < 0.85) sg = 0.85;
    // Moving along a deep trench, men stoop to keep their heads below the parapet.
    const dep = w.depth[this.cell];
    if (dep >= 0.7 && this.path && this.inDugout < 0 && sg < 0.7) sg = 0.7;
    if (this.climbT > 0) sg = Math.max(sg, 0.9);
    // How far down in the ground he is, for drawing: deep in a trench unless up on the fire step.
    let sunkGoal = clamp((dep - 0.25) / 0.75, 0, 1);
    if (this.posture === 'aim' || this.posture === 'mg') sunkGoal *= 0.45;
    else if (sg < 0.4 && !this.path) sunkGoal *= 0.7;
    if (this.climbT > 0) sunkGoal *= 0.5;
    this.sunk = damp(this.sunk, sunkGoal, 7, dt);
    if (this.duckT > 0) { this.duckT -= dt; sg = Math.max(sg, this.action === 'crew' ? 1.2 : 2); }
    this.stance = damp(this.stance, sg, 6, dt);

    this.updateMove(dt, g);
    this.updateLook(dt);
    if (this.moveAmt > 0.6) this.fatigue = Math.min(1, this.fatigue + dt * 0.002);
    // Stability: running throws the aim off; lying, kneeling, or bracing on a trench's fire step settles it.
    if (this.moveAmt > 0.8) this.stab -= dt * 0.45;
    else if (this.moveAmt > 0.25) this.stab -= dt * 0.12;
    else {
      const braced = g.world.depth[this.cell] > 0.6 && this.inDugout < 0;
      const rate = this.stance > 1.5 ? 0.75 : braced ? 0.65 : this.stance > 0.4 ? 0.5 : 0.32;
      this.stab += dt * rate * (1 - 0.6 * this.fear) * (1 - 0.3 * this.fatigue);
    }
    this.stab = clamp(this.stab, 0, 1);
  }

  // ---------------------------------------------------------------- decision making
  scanFoe(g) {
    const foes = g.live[1 - this.team];
    let best = null, bs = 1e9;
    for (const f of foes) {
      if (f.inDugout >= 0) continue;
      const d = Math.hypot(f.x - this.x, f.y - this.y) / CELL;
      if (d > this.range) continue;
      const e = g.exposure(f);
      if (e <= 0.02) continue;
      const s = d / (0.25 + e);
      if (s < bs) { bs = s; best = f; }
    }
    const had = this.foe;
    this.foe = best;
    this.foeD = best ? Math.hypot(best.x - this.x, best.y - this.y) / CELL : 1e9;
    if (best && !had && random() < 0.4) this.say(g, BARK.spotted);
  }

  think(g) {
    const w = g.world;
    const sq = this.squad, ord = sq.order;
    this.scanFoe(g);
    const o = {};
    const threat = !!this.foe;
    const attacking = ord && ord.kind === 'attack' && !this.arrived && !this.post;
    const moving = ord && ord.kind === 'move' && this.slot >= 0 && !this.slotReached;
    o.advance = attacking ? 1.05 + 0.3 * this.bravery - 1.1 * Math.max(0, this.fear - 0.45) : -1;
    // Once in the enemy trench, go along it after anyone still holding it.
    const inTrench = w.depth[this.cell] > 0.4;
    this.clearFoe = ord && ord.kind === 'attack' && this.arrived && inTrench ? this.trenchFoe(g) : null;
    o.clear = this.clearFoe ? 1.0 + 0.3 * this.bravery - 1.0 * Math.max(0, this.fear - 0.4) : -1;
    o.move = moving ? 0.95 - 0.6 * Math.max(0, this.fear - 0.3) : -1;
    o.crew = this.post ? 1.15 - 0.6 * this.fear : -1;
    o.fight = threat && !attacking ? 0.72 + 0.25 * this.bravery - 0.8 * this.fear : -1;
    const enemyNear = this.foe && this.foeD < this.range * 0.85;
    o.dig = w.work[this.team].size && !enemyNear && !attacking
      ? 0.55 * this.diligence * (1 - 0.8 * this.fatigue) * (1 - 1.25 * this.fear) * (this.isNCO ? 0.45 : 1) + (sq.call === 'dig' ? 0.12 : 0)
      : -1;
    o.rest = this.fatigue > 0.4 && !threat ? (this.fatigue - 0.32) * 1.4 : 0;
    o.idle = 0.2;
    o.cover = this.fear > 0.18 ? (this.fear * 1.35 + g.dangerAtCell(this.cell) * 0.4) * (attacking ? 0.8 : 1) : 0;
    const wnd = this.findWounded(g);
    o.help = wnd ? 0.85 * this.bravery * (1 - 0.55 * this.fear) - (threat ? 0.15 : 0) : -1;
    o.panic = this.fear > 0.8 ? (this.fear - 0.78) * 6 * (1 - this.bravery) : 0;
    if (o[this.action] !== undefined) o[this.action] += 0.12; // stick with the current job a little

    let best = 'idle', bs = -1;
    for (const k in o) if (o[k] > bs) { bs = o[k]; best = k; }
    if (best !== this.action) this.setAction(best, g, wnd);
  }

  setAction(a, g, wnd) {
    this.leaveAction(g);
    this.action = a; this.sub = null; this.path = null; this.goal = -1;
    if (a === 'help') { this.helping = wnd; wnd.helper = this; this.bandageT = 0; this.say(g, BARK.help); }
    else if (a === 'cover') { if (this.fear > 0.45 && !this.isNCO) this.say(g, BARK.incoming); }
    else if (a === 'panic') this.say(g, BARK.panic, true);
    else if (a === 'fight' && this.isNCO) this.say(g, BARK.fire);
  }

  leaveAction(g) {
    this.release(g);
    if (this.helping) {
      if (this.helping.helper === this) this.helping.helper = null;
      this.helping = null;
    }
    this.bandageT = 0;
  }

  release(g) {
    if (this.digCell >= 0 && g.world.claim[this.digCell] === this.id) g.world.claim[this.digCell] = -1;
    this.digCell = -1;
  }

  // Centre of the area this man is meant to be in.
  anchor(g) {
    if (this.slot >= 0) return g.world.center(this.slot);
    return [this.x, this.y];
  }

  // ---------------------------------------------------------------- movement helpers
  goTo(g, i, mode, direct) {
    if (mode) this.moveMode = mode;
    if (i === this.goal && (this.path || this.near(g, i, 0.6))) return;
    this.goal = i;
    const start = g.world.cellOf(this.x, this.y);
    this.path = g.findPath(start, i, !direct && this.fear > 0.35);
    this.pathI = 0;
  }

  near(g, i, r) {
    const [x, y] = g.world.center(i);
    return Math.hypot(x - this.x, y - this.y) < r * CELL;
  }

  // Best cell within radius by score(i) minus distance and crowding.
  findSpot(g, radius, score) {
    const cx = this.cell % GW, cy = (this.cell / GW) | 0;
    let best = -1, bs = -1e9;
    for (let y = Math.max(0, cy - radius); y <= Math.min(GH - 1, cy + radius); y++) {
      for (let x = Math.max(0, cx - radius); x <= Math.min(GW - 1, cx + radius); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > radius) continue;
        const i = y * GW + x;
        const s = score(i) - d * 0.25 - g.crowd(i, this) * 2;
        if (s > bs) { bs = s; best = i; }
      }
    }
    this.lastSpotScore = bs;
    return best;
  }

  // ---------------------------------------------------------------- order actions
  doMove(dt, g) {
    if (this.slot < 0 || this.near(g, this.slot, 0.7)) {
      this.slotReached = true; this.path = null; this.thinkT = 0;
      return;
    }
    this.goTo(g, this.slot, this.fear > 0.3 ? 'run' : 'walk');
    if (this.fear > 0.3) this.posture = 'ready';
  }

  doAdvance(dt, g) {
    const ord = this.squad.order;
    if (!ord || ord.kind !== 'attack' || this.slot < 0) { this.arrived = true; this.thinkT = 0; return; }
    // Forming up: get to your place in the line at the rally point, keep low and wait.
    if (ord.phase === 'form' && this.formSlot >= 0) {
      if (!this.near(g, this.formSlot, 0.7)) {
        this.goTo(g, this.formSlot, this.fear > 0.3 || !this.near(g, this.formSlot, 5) ? 'run' : 'jog');
        this.posture = 'ready';
        return;
      }
      this.formed = true;
      this.path = null; this.goal = -1;
      this.posture = 'ready';
      this.faceGoal = fwd(this.team) === 1 ? 0 : Math.PI;
      this.stanceGoal = g.world.cover(this.cell) > 0.6 ? 0.95 : 1.1;
      if (this.foe && this.foeD < this.range) this.shootAt(dt, g, 1.4);
      return;
    }
    this.posture = 'ready';
    if (this.fear > 0.72) {
      if (!this.pinned) this.say(g, BARK.pinned);
      this.pinned = true;
    }
    if (this.fear < 0.45) this.pinned = false;
    if (this.pinned) {
      this.path = null; this.goal = -1;
      this.stanceGoal = 2;
      this.shootAt(dt, g, 1.6);
      return;
    }
    if (this.pauseT > 0) {
      // Stop, take a knee, fire a round, move on.
      this.pauseT -= dt;
      this.path = null; this.goal = -1;
      this.stanceGoal = 0.6;
      this.shootAt(dt, g, 1);
      return;
    }
    if (this.foe && this.foeD < this.range * 0.9 && random() < dt * 0.1) { this.pauseT = rand(0.9, 1.4); this.shootT = Math.min(this.shootT, 0.8); return; }
    if (this.near(g, this.slot, 1.0)) {
      this.arrived = true; this.path = null; this.thinkT = 0;
      if (g.world.depth[this.cell] > 0.4 && random() < 0.3) this.say(g, ['In the trench!', 'Clear it out!', 'Get in there!']);
      return;
    }
    // Keep the line: men ahead ease off to a jog or walk, men behind run to catch up.
    let mode = 'run';
    if (ord.rx !== undefined) {
      const p = (this.x / CELL - ord.rx) * fwd(this.team);
      const ahead = p - ord.lineP;
      mode = ahead > 2 ? 'jog' : 'run';
      // The last stretch is a sprint for the trench.
      const [sx] = g.world.center(this.slot);
      if (Math.abs(sx - this.x) < CELL * 7) mode = 'run';
    }
    this.goTo(g, this.slot, mode, true);
  }

  // Nearest enemy within reach who is in a trench: the men clear it bay by bay.
  trenchFoe(g) {
    const w = g.world;
    let best = null, bd = 12;
    for (const e of g.live[1 - this.team]) {
      if (e.downed) continue;
      const d = Math.hypot(e.x - this.x, e.y - this.y) / CELL;
      if (d >= bd || w.depth[e.cell] < 0.4) continue;
      const [ax, ay] = this.anchor(g);
      if (Math.hypot(e.x - ax, e.y - ay) / CELL > 16) continue;
      bd = d; best = e;
    }
    return best;
  }

  doClear(dt, g) {
    const f = this.clearFoe;
    if (!f || !f.alive || f.downed) { this.thinkT = 0; return; }
    this.foe = f;
    this.foeD = Math.hypot(f.x - this.x, f.y - this.y) / CELL;
    this.posture = 'ready';
    if (this.pauseT > 0) {
      this.pauseT -= dt;
      this.path = null; this.goal = -1;
      this.stanceGoal = 0.3;
      this.shootAt(dt, g, 0.8);
      return;
    }
    // Snap shots round the traverses, then rush in with the bayonet.
    if (this.foeD > 2.5 && this.foeD < 9 && g.world.lineOpen(this.cell, f.cell) && random() < dt * 0.35) {
      this.pauseT = rand(0.6, 1.1); this.shootT = Math.min(this.shootT, 0.5); return;
    }
    if (random() < dt * 0.08) this.say(g, ['Bomb that bay!', 'Keep going!', 'Round the corner!', 'Clear!']);
    this.goal = -1;
    this.goTo(g, f.cell, 'run', true);
    this.stanceGoal = 0.4;
  }

  // Face the foe, come up to aim, fire, duck to work the bolt.
  shootAt(dt, g, slow) {
    const f = this.foe;
    if (!f || !f.alive || f.downed) return;
    this.faceGoal = Math.atan2(f.y - this.y, f.x - this.x);
    this.lookAt = f; this.lookT = 0.3;
    this.shootT -= dt;
    const aiming = this.shootT < 0.9;
    this.posture = aiming ? 'aim' : 'ready';
    this.exposed = aiming;
    if (this.shootT <= 0) {
      g.rifleShot(this, f);
      this.shootT = rand(1.8, 3.0) * (1 + this.fear * 0.8) * slow;
    }
  }

  doFight(dt, g) {
    const w = g.world;
    const f = this.foe;
    if (!f || !f.alive || f.downed) { this.thinkT = 0; return; }
    if (!this.sub) {
      this.sub = { spot: -1 };
      const cov = w.cover(this.cell);
      if (cov < 0.6) {
        const c = this.findSpot(g, 4, (i) => w.cover(i) * 4 - (w.structAt(i) ? 3 : 0));
        if (c >= 0 && w.cover(c) > cov + 0.3) this.sub.spot = c;
      }
    }
    if (this.sub.spot >= 0 && !this.near(g, this.sub.spot, 0.6)) {
      this.goTo(g, this.sub.spot, 'run');
      this.posture = 'ready';
      return;
    }
    this.path = null;
    const cov = w.cover(this.cell);
    const aiming = this.shootT < 0.9;
    // Deep trench: up on the fire step to shoot, down to reload. Shallow: kneel. Open: prone.
    if (cov > 0.7) this.stanceGoal = aiming ? 0 : 0.95;
    else if (cov > 0.35) this.stanceGoal = aiming ? 0.5 : 1;
    else this.stanceGoal = 2;
    this.shootAt(dt, g, 1);
  }

  doCrew(dt, g) {
    const p = this.post;
    if (!p || !p.complete || !g.world.structs.includes(p)) { this.post = null; this.thinkT = 0; return; }
    const k = p.crew.indexOf(this);
    if (k < 0) { this.post = null; this.thinkT = 0; return; }
    const cell = g.postCell(p, k);
    if (!this.near(g, cell, 0.5)) { this.goTo(g, cell, this.fear > 0.3 ? 'run' : 'walk'); this.posture = 'ready'; return; }
    this.path = null;
    this.faceGoal = p.aim;
    if (p.type === 'mg' && k === 0) { this.posture = 'mg'; this.stanceGoal = 1.05; this.exposed = p.burst > 0; }
    else if (p.type === 'mortar' && k === 0) { this.posture = 'mortar'; this.stanceGoal = 0.9; }
    else { this.posture = 'ready'; this.stanceGoal = 1; }
  }

  // ---------------------------------------------------------------- work and rest
  doDig(dt, g) {
    const w = g.world;
    if (this.digCell < 0 || !w.isWork(this.digCell) || w.claim[this.digCell] !== this.id || !w.canWork(this.digCell)) {
      this.release(g);
      const c = this.pickWork(g);
      if (c < 0) { this.action = 'idle'; this.sub = null; this.thinkT = 0; return; }
      w.claim[c] = this.id;
      this.digCell = c;
      this.digStand = this.standFor(w, c);
      this.goal = -1;
    }
    // Sapping: where trench is already dug alongside, stand down in it and cut sideways into the
    // next square, staying under cover. Only a fresh start out in the open means digging down
    // from the surface.
    if (this.digStand >= 0 && w.depth[this.digStand] < TRENCH_DEPTH) this.digStand = this.standFor(w, this.digCell);
    const stand = this.digStand >= 0 ? this.digStand : this.digCell;
    if (!this.near(g, stand, 0.6)) { this.goTo(g, stand, this.fear > 0.3 ? 'run' : 'walk'); return; }
    this.path = null;

    const sp = w.spoilCell(this.digCell);
    if (this.digStand >= 0) {
      const [dx, dy] = w.center(this.digCell);
      this.faceGoal = Math.atan2(dy - this.y, dx - this.x);
    } else if (sp >= 0) {
      const [sx, sy] = w.center(sp);
      this.faceGoal = Math.atan2(sy - this.y, sx - this.x);
    } else this.faceGoal = fwd(this.team);

    if (this.duckT > 0) return;
    this.digging = true;
    this.posture = 'dig';
    this.stanceGoal = this.digStand >= 0 || w.depth[this.digCell] > 0.4 ? 0.25 : 0;
    const rate = 1.25 * (0.8 + 0.35 * this.diligence) * (1 - 0.4 * this.fatigue) * (this.limpT > 0 ? 0.6 : 1);
    const prev = this.digT;
    const t = prev + dt * rate;
    if (prev < 0.62 && t >= 0.62) {
      const wiring = w.isWire(this.digCell);
      const got = w.dig(this.digCell, 0.3 * this.digMul * (0.85 + 0.3 * this.diligence)) * (wiring ? 0 : 1);
      const a = this.angle;
      const bx = this.x + Math.cos(a) * 8, by = this.y + Math.sin(a) * 8;
      let tx, ty;
      if (sp >= 0) { [tx, ty] = w.center(sp); } else { tx = bx + Math.cos(a) * 10; ty = by + Math.sin(a) * 10; }
      g.fx.dirtThrow(bx, by, tx, ty, got > 0.05 ? 6 : 3);
      this.fatigue = Math.min(1, this.fatigue + 0.007 * (1.25 - 0.4 * this.steadiness));
      g.sfxDig(this);
      if (random() < 0.025) this.say(g, BARK.dig);
    }
    this.digT = t % 1;
  }

  // A dug neighbour square to stand in while digging square i, or -1. Prefers the deepest one,
  // straight neighbours before diagonals.
  standFor(w, i) {
    const x = i % GW, y = (i / GW) | 0;
    let best = -1, bd = TRENCH_DEPTH;
    for (const [dx, dy, pen] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [1, 1, 0.15], [1, -1, 0.15], [-1, 1, 0.15], [-1, -1, 0.15]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= GW || yy >= GH) continue;
      const j = yy * GW + xx;
      const st = w.structAt(j);
      if (st && st.type !== 'dugout' && st.type !== 'hq' && st.complete) continue; // not in a gun pit
      const d = w.depth[j] - pen;
      if (d >= bd) { bd = d; best = j; }
    }
    return best;
  }

  pickWork(g) {
    // Each man simply takes the nearest job that nobody else has claimed: trench, post or wire
    // alike. Only crowding (one man per square, elbow room) and shellfire nudge the choice.
    const w = g.world;
    const cx = this.x / CELL, cy = this.y / CELL;
    let best = -1, bs = 1e9;
    const cache = new Map();
    for (const i of w.work[this.team]) {
      const cl = w.claim[i];
      if (cl >= 0 && cl !== this.id) continue;
      const x = i % GW, y = (i / GW) | 0;
      let s = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (s > bs) continue;
      if (!w.canWork(i, cache)) continue; // that piece isn't joined up yet
      // Extend the trench from inside it: squares next to deep trench come before new ground.
      const covered = (x > 0 && w.depth[i - 1] >= TRENCH_DEPTH) || (x < GW - 1 && w.depth[i + 1] >= TRENCH_DEPTH) ||
        (y > 0 && w.depth[i - GW] >= TRENCH_DEPTH) || (y < GH - 1 && w.depth[i + GW] >= TRENCH_DEPTH);
      if (!covered && w.depth[i] < 0.3) s += 8;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= GW || yy >= GH) continue;
        const c = w.claim[yy * GW + xx];
        if (c >= 0 && c !== this.id) s += 1.2;
      }
      s += g.dangerAtCell(i) * 20;
      if (s < bs) { bs = s; best = i; }
    }
    return best;
  }

  doRest(dt, g) {
    const w = g.world;
    if (!this.sub) {
      let spot = this.cell;
      if (w.cover(spot) < 0.3) {
        const c = this.findSpot(g, 6, (i) => w.cover(i) * 2 - (w.isWork(i) ? 3 : 0));
        if (c >= 0) spot = c;
      }
      this.sub = { spot };
      if (random() < 0.4) this.say(g, BARK.rest);
    }
    if (!this.near(g, this.sub.spot, 0.7)) { this.goTo(g, this.sub.spot, 'stroll'); return; }
    this.path = null;
    this.posture = 'sit';
    this.stanceGoal = 0.3;
    this.smoking = this.smoker;
    this.fatigue = Math.max(0, this.fatigue - dt * 0.045);
    if (this.smoking) this.smokeFx(dt, g);
  }

  doIdle(dt, g) {
    if (!this.sub || (this.sub.t -= dt) <= 0) this.chooseIdle(g);
    const s = this.sub;
    switch (s.kind) {
      case 'wander':
      case 'back':
        if (s.spot >= 0 && !this.near(g, s.spot, 0.7)) this.goTo(g, s.spot, 'stroll');
        else { this.path = null; s.kind = 'look'; s.t = rand(2, 5); }
        break;
      case 'chat': {
        const p = s.who;
        if (!p.alive || p.downed || p.action !== 'idle' && p.action !== 'rest') { s.t = 0; break; }
        const d = Math.hypot(p.x - this.x, p.y - this.y);
        if (d > CELL * 1.7) this.goTo(g, g.world.cellOf(p.x, p.y), 'stroll');
        else {
          this.path = null;
          this.faceGoal = Math.atan2(p.y - this.y, p.x - this.x);
          this.lookAt = p; this.lookT = 0.5;
          if (!p.path) p.faceGoal = Math.atan2(this.y - p.y, this.x - p.x);
          p.lookAt = this; p.lookT = 0.5;
          if (random() < dt * 0.22) this.say(g, BARK.chat);
        }
        break;
      }
      case 'smoke': this.smoking = true; this.smokeFx(dt, g); break;
      case 'check': this.posture = 'check'; break;
      default:
        // Holding position: face the enemy most of the time.
        if (!this.path && random() < dt * 0.3) this.faceGoal = fwd(this.team) + rand(-0.6, 0.6);
        break;
    }
  }

  chooseIdle(g) {
    const w = g.world;
    const [ax, ay] = this.anchor(g);
    const far = Math.hypot(ax - this.x, ay - this.y) > CELL * 5;
    this.sub = { kind: 'look', t: rand(3, 7), spot: -1 };
    if (far && this.slot >= 0) { this.sub = { kind: 'back', t: 15, spot: this.slot }; return; }
    const opts = [['look', 3], ['wander', 1.6], ['check', 0.8]];
    if (this.smoker) opts.push(['smoke', 1.8]);
    const mate = this.findChatMate(g);
    if (mate) opts.push(['chat', 2.5]);
    let tot = 0;
    for (const o of opts) tot += o[1];
    let r = random() * tot, kind = 'look';
    for (const o of opts) { r -= o[1]; if (r <= 0) { kind = o[0]; break; } }
    this.sub.kind = kind;
    if (kind === 'wander') {
      const acx = ax / CELL, acy = ay / CELL;
      this.sub.spot = this.findSpot(g, 6, (i) => w.cover(i) * 1.5 + random() - (w.isWork(i) ? 2 : 0) - Math.hypot((i % GW) - acx, ((i / GW) | 0) - acy) * 0.4);
      this.sub.t = 12;
    } else if (kind === 'chat') {
      this.sub.who = mate;
      this.sub.t = rand(6, 12);
      if (mate.action === 'idle') mate.sub = { kind: 'chat', who: this, t: this.sub.t, spot: -1 };
    } else if (kind === 'check') this.sub.t = rand(2.5, 4);
  }

  findChatMate(g) {
    const c = [];
    for (const s of g.live[this.team]) {
      if (s === this) continue;
      if (s.action !== 'idle' && s.action !== 'rest') continue;
      if (Math.hypot(s.x - this.x, s.y - this.y) < CELL * 10) c.push(s);
    }
    return c.length ? pick(c) : null;
  }

  smokeFx(dt, g) {
    const c = (g.time + this.seed * 7) % 5;
    if (c > 1.3 && c < 2.6 && random() < dt * 3) {
      g.fx.puff(this.x + Math.cos(this.headAng) * 2.5, this.y + Math.sin(this.headAng) * 2.5);
    }
  }

  // ---------------------------------------------------------------- shelter
  doCover(dt, g) {
    const w = g.world;
    if (!this.sub) this.sub = { spot: this.findCover(g), re: rand(3, 5) };
    this.sub.re -= dt;
    if (this.sub.re <= 0) {
      this.sub.re = rand(3, 5);
      if (this.inDugout < 0) this.sub.spot = this.findCover(g);
    }
    const spot = this.sub.spot;
    if (spot >= 0 && !this.near(g, spot, 0.6)) {
      this.goTo(g, spot, 'run');
      this.posture = 'ready';
      return;
    }
    this.path = null;
    const cov = w.cover(this.cell);
    this.posture = 'ready';
    if (this.inDugout >= 0) { this.stanceGoal = 0.9; this.posture = 'sit'; }
    else if (cov > 0.75) this.stanceGoal = 0.95;
    else if (cov > 0.35) this.stanceGoal = 1.1;
    else this.stanceGoal = 2;
    if (this.inDugout < 0) this.faceGoal = fwd(this.team) + (this.seed - 0.5) * 0.8;
  }

  findCover(g) {
    const w = g.world;
    let best = -1, bs = -1e9;
    // Men in an attack go to ground where they are (a shell hole, the enemy's trench), they don't
    // run all the way back to their own dugouts. Only panic sends them back.
    const ord = this.squad.order;
    const onAttack = ord && ord.kind === 'attack' && !this.post;
    for (const d of w.structs) {
      if (onAttack) break;
      if (!d.complete || d.team !== this.team || (d.type !== 'dugout' && d.type !== 'hq')) continue;
      const load = g.dugoutLoad(d, this);
      if (load >= d.cells.length) continue;
      const [cx, cy] = w.center(d.cells[(d.cells.length / 2) | 0]);
      const dist = Math.hypot(cx - this.x, cy - this.y) / CELL;
      if (dist > 60) continue;
      let cell = -1, cc = 1e9;
      for (const c of d.cells) { const k = g.crowd(c, this); if (k < cc) { cc = k; cell = c; } }
      // The more frightened, the further a man will run for a dugout.
      const s = 7 + this.fear * 4 - dist * (0.16 - this.fear * 0.07);
      if (s > bs) { bs = s; best = cell; }
    }
    const fwdBias = onAttack ? fwdX(this.team) : 0;
    const local = this.findSpot(g, onAttack ? 6 : 9, (i) => w.cover(i) * 5 - g.dangerAtCell(i) * 3 - (w.isWork(i) ? 0.3 : 0) + fwdBias * ((i % GW) - this.x / CELL) * 0.15);
    if (local >= 0 && this.lastSpotScore > bs) { bs = this.lastSpotScore; best = local; }
    if (best >= 0 && best !== local) return best;
    if (local >= 0 && w.cover(local) < 0.2) return -1; // nothing better: drop flat where you are
    return best;
  }

  doHelp(dt, g) {
    const p = this.helping;
    if (!p || !p.alive || !p.downed || (p.helper && p.helper !== this)) {
      this.leaveAction(g);
      this.action = 'idle'; this.sub = null; this.thinkT = 0;
      return;
    }
    const d = Math.hypot(p.x - this.x, p.y - this.y);
    if (d > CELL * 1.3) {
      this.goTo(g, g.world.cellOf(p.x, p.y), this.fear > 0.25 ? 'run' : 'walk');
      this.bandageT = 0;
      return;
    }
    this.path = null;
    this.posture = 'bandage';
    this.stanceGoal = 1;
    this.faceGoal = Math.atan2(p.y - this.y, p.x - this.x);
    this.lookAt = p; this.lookT = 0.3;
    this.bandageT += dt;
    if (this.bandageT > 4.5) {
      p.downed = false;
      p.health = Math.max(p.health, 0.45);
      p.limpT = 45;
      p.fear *= 0.6;
      p.helper = null;
      p.action = 'idle'; p.sub = null; p.thinkT = 0.6;
      p.stance = 1.4; p.fallT = 1;
      p.say(g, BARK.helped, true);
      this.helping = null; this.bandageT = 0;
      this.action = 'idle'; this.sub = null; this.thinkT = 0.3;
    }
  }

  doPanic(dt, g) {
    if (!this.sub) {
      const tx = this.team === 0 ? CELL * 6 : WORLD_W - CELL * 6;
      this.sub = { spot: g.world.cellOf(tx, clamp(this.y + rand(-80, 80), 20, WORLD_H - 20)) };
    }
    this.goTo(g, this.sub.spot, 'run', true);
    const nco = this.squad.nco;
    if (nco && nco !== this && nco.alive && !nco.downed && Math.hypot(nco.x - this.x, nco.y - this.y) < CELL * 10 && random() < dt * 0.5) {
      nco.say(g, BARK.stopPanic);
      this.fear *= 0.7;
    }
  }

  findWounded(g) {
    let best = null, bd = CELL * 30;
    for (const s of g.soldiers) {
      if (s === this || s.team !== this.team || !s.alive || !s.downed) continue;
      if (s.helper && s.helper !== this) continue;
      const d = Math.hypot(s.x - this.x, s.y - this.y);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  // ---------------------------------------------------------------- injury
  updateDowned(dt, g) {
    const helped = this.helper && this.helper.alive && this.helper.bandageT > 0;
    this.health -= dt * (helped ? 0.0008 : 0.005);
    this.bleed = Math.min(1, this.bleed + dt * (helped ? 0.002 : 0.015));
    this.fallT = Math.min(1, this.fallT + dt / 0.7);
    if (this.health <= 0) { this.die(g); return; }
    this.fear = Math.max(this.fear, 0.5);
    if (!this.helper && random() < dt * 0.16) this.say(g, BARK.wounded);
    if (!this.helper && !this.crawled && this.fallT >= 1) {
      this.crawled = true;
      if (g.world.cover(this.cell) < 0.35) {
        const c = this.findSpot(g, 3, (i) => g.world.cover(i) * 4);
        if (c >= 0 && g.world.cover(c) > 0.4) this.goTo(g, c, 'crawl', true);
      }
    }
    if (this.helper) this.path = null;
    this.stance = 2;
    this.updateMove(dt, g);
    this.updateLook(dt);
  }

  goDown(g) {
    this.leaveAction(g);
    this.dropPost();
    this.downed = true;
    this.action = 'downed';
    this.path = null; this.goal = -1;
    this.fallT = 0; this.fallSpin = rand(-1.2, 1.2);
    this.crawled = false;
    this.say(g, BARK.wounded, true);
    g.onCasualty(this, false);
  }

  die(g) {
    const wasDown = this.downed;
    this.leaveAction(g);
    this.dropPost();
    this.alive = false; this.downed = false;
    if (this.helper) { this.helper.helping = null; this.helper.thinkT = 0; this.helper = null; }
    this.fallT = wasDown ? 1 : 0;
    if (!wasDown) this.fallSpin = rand(-1.4, 1.4);
    this.helmetOff = random() < 0.4;
    this.deadAt = g.time;
    g.onCasualty(this, true);
  }

  dropPost() {
    if (this.post) {
      const k = this.post.crew.indexOf(this);
      if (k >= 0) this.post.crew.splice(k, 1);
      this.post = null;
    }
  }

  takeHit(g, dmg, fromX, fromY, knock = 0) {
    if (!this.alive) return;
    if (knock) {
      const dir = Math.atan2(this.y - fromY, this.x - fromX);
      this.kx += Math.cos(dir) * knock; this.ky += Math.sin(dir) * knock;
    }
    this.health -= dmg;
    this.flinch = 1;
    if (this.health <= 0) { this.die(g); return; }
    if (this.health < 0.5 && !this.downed) { this.goDown(g); return; }
    this.say(g, BARK.hit, true);
    this.fear = Math.min(1, this.fear + 0.2);
  }

  // A round cracked past or struck nearby.
  suppress(g, amt, fromX, fromY) {
    if (!this.alive || this.downed) return;
    const shelter = this.inDugout >= 0 ? 0.9 : Math.min(1, g.world.cover(this.cell)) * 0.5;
    this.fear = clamp(this.fear + amt * (1 - shelter) * (1.25 - this.bravery * 0.55), 0, 1);
    this.flinch = Math.min(1, this.flinch + amt * 4);
    this.stab = Math.max(0, this.stab - amt * 3 * (1 - shelter * 0.5)); // rounds cracking past spoil the aim
    if (fromX !== undefined && !this.lookAt) { this.lookAt = { x: fromX, y: fromY }; this.lookT = 1; }
    if (this.fear > 0.55 && random() < amt * 6 && this.action !== 'advance') this.duckT = Math.max(this.duckT, rand(0.5, 1.2));
  }

  hitByBlast(g, bx, by, dmg, fearAdd, knock) {
    if (!this.alive) return;
    this.fear = clamp(this.fear + fearAdd, 0, 1);
    this.stab = Math.max(0, this.stab - fearAdd * 2.5); // shaken: hands not steady for a while
    const d = Math.hypot(bx - this.x, by - this.y);
    if (d < CELL * 16) {
      this.flinch = Math.min(1, this.flinch + (1 - d / (CELL * 16)) * 1.3);
      this.lookAt = { x: bx, y: by }; this.lookT = rand(1.5, 3);
    }
    if (dmg > 0) { this.takeHit(g, dmg, bx, by, knock); return; }
    if (fearAdd > 0.12 && !this.downed && this.inDugout < 0 && random() < 0.5) this.duckT = Math.max(this.duckT, rand(0.8, 1.6));
    if (this.inDugout < 0 && fearAdd > 0.15 && random() < 0.25) this.say(g, this.fear > 0.7 ? BARK.scared : BARK.incoming);
  }

  // Hears a shell whistling in. Men close to where it lands throw themselves down.
  heardIncoming(g, tx, ty) {
    if (!this.alive || this.downed || this.inDugout >= 0) return;
    const d = Math.hypot(tx - this.x, ty - this.y) / CELL;
    if (d > 10) return;
    if (random() < 0.3 + 0.55 * (1 - d / 10) * (1.2 - this.steadiness * 0.4)) {
      this.pendingDuck = rand(0.12, 0.45) * (1.4 - this.steadiness * 0.6);
      this.duckDur = rand(1, 1.9);
    }
    if (d < 6) { this.lookAt = { x: tx, y: ty }; this.lookT = 1.2; }
  }

  // ---------------------------------------------------------------- locomotion
  updateMove(dt, g) {
    let dx = 0, dy = 0;
    const sp = SPEED[this.moveMode] * CELL * this.spMul;
    const stanceF = this.stance > 1.4 ? 0.32 : this.stance > 0.5 ? 0.72 : 1;
    const fat = 1 - 0.35 * this.fatigue;
    const limp = this.limpT > 0 ? 0.55 : 1;
    // Barbed wire: picking a way through it is slow work, standing up in the open.
    const crawlF = (this.downed ? 0.5 : 1) * (1 - 0.72 * g.world.wire[this.cell]);
    if (this.path) {
      let i = this.path[this.pathI];
      let [tx, ty] = g.world.center(i);
      let d = Math.hypot(tx - this.x, ty - this.y);
      let last = this.pathI >= this.path.length - 1;
      if (!last && d < CELL * 0.6) {
        this.pathI++;
        i = this.path[this.pathI];
        [tx, ty] = g.world.center(i);
        d = Math.hypot(tx - this.x, ty - this.y);
        last = this.pathI >= this.path.length - 1;
      }
      // Stepping between trench and open ground means climbing out or dropping in: it takes a moment.
      const w = g.world;
      if (this.climbFor !== i && (w.depth[i] >= TRENCH_DEPTH) !== (w.depth[this.cell] >= TRENCH_DEPTH) && w.shelterAt(i) === null) {
        this.climbFor = i;
        this.climbT = rand(0.7, 1.1) * (this.downed ? 1.6 : 1) * (this.limpT > 0 ? 1.4 : 1);
        this.climbIn = w.depth[i] >= TRENCH_DEPTH;
      }
      if (last && d < CELL * 0.12) this.path = null;
      else if (d > 0.001) {
        let v = sp * stanceF * fat * limp * crawlF;
        if (this.climbT > 0) {
          this.climbT -= dt;
          v *= 0.18;
          if (this.climbT <= 0 && this.climbIn) g.fx.dust(this.x + dx * 0.1, this.y + dy * 0.1, 2);
        }
        if (last) v *= clamp(d / (CELL * 0.9), 0.25, 1);
        dx = ((tx - this.x) / d) * v;
        dy = ((ty - this.y) / d) * v;
      }
    }
    // Personal space. Men who are digging, sitting or crewing hold their ground.
    const R = CELL * 0.85;
    const mass = this.digging || this.posture === 'sit' || this.posture === 'bandage' || this.posture === 'mg' || this.posture === 'mortar' || this.downed ? 0.15 : 1;
    for (const o of g.soldiers) {
      if (o === this || !o.alive) continue;
      const ox = this.x - o.x, oy = this.y - o.y;
      if (ox > R || ox < -R || oy > R || oy < -R) continue;
      const d2 = ox * ox + oy * oy;
      if (d2 > R * R) continue;
      if (d2 < 1e-4) { dx += rand(-5, 5); dy += rand(-5, 5); continue; }
      const d = Math.sqrt(d2);
      const push = ((R - d) / R) * CELL * 3 * mass;
      dx += (ox / d) * push; dy += (oy / d) * push;
    }
    const k = 1 - Math.exp(-dt * 7);
    this.vx += (dx - this.vx) * k;
    this.vy += (dy - this.vy) * k;
    const nx = clamp(this.x + (this.vx + this.kx) * dt, 2, WORLD_W - 2);
    const ny = clamp(this.y + (this.vy + this.ky) * dt, 2, WORLD_H - 2);
    // Jostling never pops a man out of a trench (or into one): only a path he is following,
    // or a blast, can take him over the edge.
    const w = g.world;
    const inT = w.depth[this.cell] >= TRENCH_DEPTH;
    const ok = (x, y) => (w.depth[w.cellOf(x, y)] >= TRENCH_DEPTH) === inT;
    const free = !!this.path || Math.hypot(this.kx, this.ky) > 40;
    if (free || ok(nx, ny)) { this.x = nx; this.y = ny; }
    else if (ok(nx, this.y)) { this.x = nx; this.vy = 0; }
    else if (ok(this.x, ny)) { this.y = ny; this.vx = 0; }
    else { this.vx = 0; this.vy = 0; }
    this.kx = damp(this.kx, 0, 6, dt);
    this.ky = damp(this.ky, 0, 6, dt);
    const spd = Math.hypot(this.vx, this.vy);
    this.moveAmt = damp(this.moveAmt, clamp(spd / (CELL * 2), 0, 1.6), 10, dt);
    if (spd > CELL * 0.4 && this.path) this.faceGoal = Math.atan2(this.vy, this.vx);
    this.angle = turnToward(this.angle, this.faceGoal, dt * (this.moveMode === 'run' ? 10 : 6));
    this.walkPhase += (dt * spd) / CELL * 1.6;
  }

  updateLook(dt) {
    let goal;
    if (this.lookAt && this.lookT > 0) {
      this.lookT -= dt;
      goal = Math.atan2(this.lookAt.y - this.y, this.lookAt.x - this.x);
    } else {
      this.lookAt = null;
      this.glanceT -= dt;
      if (this.glanceT <= 0) {
        this.glanceT = rand(1, 3.5) * (this.fear > 0.4 ? 0.5 : 1);
        this.glanceOff = this.digging ? rand(-0.3, 0.3) : rand(-1.3, 1.3);
        if (random() < 0.35) this.glanceOff = 0;
      }
      goal = this.angle + this.glanceOff;
    }
    const rel = clamp(angDiff(this.angle, goal), -1.6, 1.6);
    this.headAng = turnToward(this.headAng, this.angle + rel, dt * (this.fear > 0.4 ? 11 : 5));
  }
}
