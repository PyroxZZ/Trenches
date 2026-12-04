// The computer opponent. At nightfall it looks at the field and issues the same commands a
// player can (dig, build, order sections), so a human can take its
// seat later without any change to the game.
import { CELL, GW, GH, DEPTH, RANGE, NML_START, NML_END, COST, UNITS, FOB_R, fwdX } from './config.js';
import { random, rand, pick } from './util.js';

export class AIPlayer {
  constructor(team) {
    this.team = team;
    this.attackSquad = -1;
    this.built = { mg: 0, dugout: 0 };
  }

  plan(g) {
    const team = this.team, d = fwdX(team), w = g.world;
    const fx = g.frontX(team);
    const cmd = (c) => g.issue({ team, ...c });
    // A fire trench the classic way: straight bays joined by short 45-degree traverses.
    const zig = (x, y0, y1) => {
      const pts = [];
      let side = 0;
      for (let y = y0; y <= y1; y += 8) {
        pts.push({ x: (x - 1.5 + side * 3) * CELL, y: y * CELL });
        pts.push({ x: (x - 1.5 + side * 3) * CELL, y: Math.min(y1, y + 5) * CELL });
        side = 1 - side;
      }
      return pts;
    };
    const mine = g.squads.filter((s) => s.team === team);
    const able = (sq) => sq.members.filter((m) => m.alive && !m.downed && !m.post);
    const myMen = g.soldiers.filter((s) => s.team === team && s.alive && !s.downed).length;
    const theirMen = g.soldiers.filter((s) => s.team !== team && s.alive && !s.downed).length;
    const posts = (type) => w.structs.filter((p) => p.team === team && p.type === type);
    const buy = (kind, keep = 0) => g.supply[team] - keep >= UNITS[kind].cost && cmd({ t: 'buy', kind });

    // --- Men first when the line is thin.
    const alive = mine.filter((sq) => able(sq).length);
    if (g.turn >= 2 && (myMen < 14 || alive.length < 2)) buy('rifle');

    // --- Forward bases: one just behind the fire trench, then one pushed out into no man's land
    // with a shallow trench back to the line, to claim ground and bring the men up closer.
    const fobs = posts('fob');
    if (g.turn >= 3 && !fobs.length) {
      for (const dy of [0, -5, 5, -10, 10]) if (cmd({ t: 'build', kind: 'fob', cx: fx - d * 4, cy: Math.round(GH * 0.5) + dy })) break;
    } else if (g.turn >= 6 && fobs.length < 2 && fobs.every((p) => p.complete) && g.supply[team] >= COST.fob + 30) {
      const cy = Math.round(GH * (random() < 0.5 ? 0.35 : 0.65));
      for (const step of [FOB_R - 3, FOB_R - 6, 8]) {
        const cx = Math.round(fobs[0].x0 + 1 + d * step);
        if (cmd({ t: 'build', kind: 'fob', cx, cy })) {
          cmd({ t: 'dig', pts: [{ x: (fx + d) * CELL, y: cy * CELL }, { x: (cx - d * 2) * CELL, y: cy * CELL }], w: 1, depth: DEPTH.crawl });
          break;
        }
      }
    }
    // --- Engineering. The field starts empty: first a fire trench across the middle of the front
    // with the men sent up to dig it, then the rest of the line and a communication trench back
    // to the supply bunker, then MG posts and dugouts.
    if (g.turn === 1) {
      cmd({ t: 'dig', pts: zig(fx, Math.round(GH * 0.22), Math.round(GH * 0.78)), r: 1.05, depth: DEPTH.trench });
      mine.forEach((sq, k) => cmd({ t: 'order', squad: sq.id, kind: 'move', x: (fx - d * 3) * CELL, y: GH * (k % 2 ? 0.64 : 0.36) * CELL }));
    }
    if (g.turn === 2) {
      cmd({ t: 'dig', pts: zig(fx, 4, Math.round(GH * 0.22)), r: 1.05, depth: DEPTH.trench });
      cmd({ t: 'dig', pts: zig(fx, Math.round(GH * 0.78), GH - 4), r: 1.05, depth: DEPTH.trench });
      const [hx, hy] = g.bunkerPos(team);
      const comm = [];
      for (let k = 0; k <= 8; k++) comm.push({ x: (hx + d * 3 + ((fx - hx - d * 3) * k) / 8) * CELL, y: (hy + (k % 2 ? 3 : -1)) * CELL });
      cmd({ t: 'dig', pts: comm, r: 0.75, depth: DEPTH.crawl });
      for (const fy of [0.3, 0.7]) {
        const cy = Math.round(GH * fy), cx = fx - d * 6;
        if (cmd({ t: 'build', kind: 'dugout', cx, cy })) cmd({ t: 'dig', pts: [{ x: (cx + d * 2) * CELL, y: cy * CELL }, { x: (fx - d * 2) * CELL, y: (cy + 2) * CELL }], r: 0.8, depth: DEPTH.trench });
      }
    }
    if (posts('mg').length < 2 && g.turn >= 2 && g.turn <= 7) {
      const cy = Math.round(GH * (posts('mg').length ? rand(0.6, 0.75) : rand(0.25, 0.4)));
      const cx = fx + d * 1;
      if (cmd({ t: 'build', kind: 'mg', cx, cy })) {
        cmd({ t: 'dig', pts: [{ x: (cx - d * 1) * CELL, y: cy * CELL }, { x: (fx - d * 3) * CELL, y: (cy + 1) * CELL }], r: 0.8, depth: DEPTH.trench });
      }
    }
    if (g.turn === 4 || g.turn === 7) {
      // A support line behind the front, zigzagged.
      const x = fx - d * 9;
      const y0 = rand(10, 30), y1 = y0 + rand(40, 70);
      const pts = [];
      for (let y = y0, k = 0; y <= Math.min(GH - 6, y1); y += 7, k++) pts.push({ x: (x + (k % 2 ? 2 : -2)) * CELL, y: y * CELL });
      if (pts.length > 1) cmd({ t: 'dig', pts, r: 0.9, depth: DEPTH.trench });
    }
    if (g.turn === 3) cmd({ t: 'build', kind: 'dugout', cx: fx - d * 7, cy: Math.round(GH * 0.5) });
    // An ammunition store behind the middle of the line feeds the MG posts.
    if (g.turn >= 4 && !posts('ammo').length && posts('mg').length) {
      for (const dy of [0, -4, 4, -8, 8]) {
        if (cmd({ t: 'build', kind: 'ammo', cx: fx - d * 6, cy: Math.round(GH * 0.5) + dy })) {
          cmd({ t: 'dig', pts: [{ x: (fx - d * 4) * CELL, y: (Math.round(GH * 0.5) + dy) * CELL }, { x: (fx - d * 1) * CELL, y: (Math.round(GH * 0.5) + dy) * CELL }], w: 1, depth: DEPTH.trench });
          break;
        }
      }
    }
    // Barbed wire out in front of the fire trench, in belts with gaps left for patrols and attacks.
    if (g.turn === 3) {
      const wx = fx + d * 5;
      for (const [a, b] of [[0.06, 0.3], [0.38, 0.62], [0.7, 0.94]]) {
        cmd({ t: 'wire', pts: [{ x: wx * CELL, y: GH * a * CELL }, { x: wx * CELL, y: GH * b * CELL }] });
      }
    }

    // Spend what's left on men: assault troops for the attacks, engineers once, riflemen otherwise.
    if (g.turn >= 3) {
      const kinds = new Set(g.squads.filter((q) => q.team === team && able(q).length).map((q) => q.kind));
      if (!kinds.has('engineer') && g.turn >= 4) buy('engineer', 40);
      else if (g.turn >= 4 && !kinds.has('assault')) buy('assault', 30);
      else buy(random() < 0.4 ? 'assault' : 'rifle', 60);
    }

    // --- Where is the player? Men in no man's land are an attack coming in.
    const enemies = g.soldiers.filter((s) => s.team !== team && s.alive && !s.downed);
    // Their line is wherever their men actually are: the median of the forward half of them.
    const xs = enemies.map((s) => s.x / CELL).sort((a, b) => (team === 0 ? b - a : a - b));
    const efx = xs.length ? xs[Math.floor(xs.length / 4)] : g.frontX(1 - team);
    const inNML = enemies.filter((s) => {
      const cx = s.x / CELL;
      return cx > GW * NML_START && cx < GW * NML_END;
    });

    // --- Attack when stronger.
    const att = g.squads[this.attackSquad];
    if (att && att.team === team && att.order && att.order.kind === 'attack') {
      // Attack under way. If it has bled out, pull the survivors back.
      if (able(att).length < 3) cmd({ t: 'order', squad: att.id, kind: 'move', x: (fx + 0.5) * CELL, y: att.order.y });
    } else {
      this.attackSquad = -1;
      const ready = mine.filter((sq) => able(sq).length >= 6 && !sq.order);
      const keen = g.turn >= 3 && (myMen > theirMen * 1.15 || (g.turn >= 5 && random() < 0.35));
      if (keen && ready.length >= 2 && !inNML.length) {
        // Pick the weakest stretch of their front.
        let bestY = GH / 2, bestN = 1e9;
        for (let y = 12; y < GH - 12; y += 8) {
          let n = 0;
          for (const s of enemies) if (Math.abs(s.y / CELL - y) < 12 && Math.abs(s.x / CELL - efx) < 20) n++;
          n += random() * 2;
          if (n < bestN) { bestN = n; bestY = y; }
        }
        // An enemy forward base within reach is the prize: taking it wins back the ground.
        let ax = efx + 0.5;
        const theirFob = w.structs.filter((p) => p.type === 'fob' && p.team !== team && p.complete)
          .sort((a, b) => Math.abs(a.x0 - fx) - Math.abs(b.x0 - fx))[0];
        if (theirFob && Math.abs(theirFob.x0 - fx) < 40) { ax = theirFob.x0 + 1.5; bestY = theirFob.y0 + 1.5; }
        ready.sort((a, b) => Math.abs(g.squadCentre(a).y / CELL - bestY) - Math.abs(g.squadCentre(b).y / CELL - bestY));
        // With men to spare, two sections form up and go over side by side; one always holds the line.
        const wave = ready.slice(0, ready.length >= 3 ? 2 : 1);
        for (const sq of wave) cmd({ t: 'order', squad: sq.id, kind: 'attack', x: ax * CELL, y: bestY * CELL });
        const sq = wave[0];
        this.attackSquad = sq.id;
      }
    }

    // --- Defence: bring reserves to meet an attack, and hold the line with everyone else.
    if (inNML.length >= 3) {
      const c = cluster(inNML);
      for (const sq of mine) {
        if (sq.id === this.attackSquad || !able(sq).length) continue;
        const sc = g.squadCentre(sq);
        if (Math.abs(sc.x / CELL - fx) > 8) cmd({ t: 'order', squad: sq.id, kind: 'move', x: (fx + 0.5) * CELL, y: c.y });
      }
    } else {
      // Reinforcements and stragglers far from the front go up to it, spread along its length.
      const holders = mine.filter((sq) => sq.id !== this.attackSquad && able(sq).length);
      holders.forEach((sq, k) => {
        const sc = g.squadCentre(sq);
        if (!sc) return;
        const want = GH * ((k + 1) / (holders.length + 1));
        if (Math.abs(sc.x / CELL - fx) > 10 || (sq.order === null && Math.abs(sc.y / CELL - want) > 30)) {
          cmd({ t: 'order', squad: sq.id, kind: 'move', x: (fx + 0.5) * CELL, y: want * CELL });
        }
      });
    }
  }
}

// The point with the most men within 6 cells of it.
function cluster(men) {
  let best = men[0], bn = -1;
  for (const a of men) {
    let n = 0;
    for (const b of men) if (Math.hypot(a.x - b.x, a.y - b.y) < CELL * 6) n++;
    if (n > bn) { bn = n; best = a; }
  }
  return { x: best.x, y: best.y };
}
