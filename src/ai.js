// The computer opponent. At nightfall it looks at the field and issues the same commands a
// player can (dig, build, order sections, fire missions, barrages), so a human can take its
// seat later without any change to the game.
import { CELL, GW, GH, DEPTH, RANGE, NML_START, NML_END, fwdX } from './config.js';
import { random, rand, pick } from './util.js';

export class AIPlayer {
  constructor(team) {
    this.team = team;
    this.attackSquad = -1;
    this.built = { mg: 0, mortar: 0, dugout: 0 };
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

    // --- Engineering. The field starts empty: first a fire trench across the middle of the front
    // with the men sent up to dig it, then the rest of the line and a communication trench back
    // to the supply bunker, then guns and dugouts.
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
    if (g.turn >= 2 && posts('mortar').length < 1 + (g.turn > 4 ? 1 : 0)) {
      const cy = Math.round(GH * rand(0.35, 0.65));
      const cx = fx - d * Math.min(14, Math.round(GW * 0.1));
      if (cmd({ t: 'build', kind: 'mortar', cx, cy })) {
        cmd({ t: 'dig', pts: [{ x: (cx + d * 1) * CELL, y: cy * CELL }, { x: (cx + d * 6) * CELL, y: (cy + 3) * CELL }, { x: (fx - d * 2) * CELL, y: (cy + 1) * CELL }], r: 0.8, depth: DEPTH.trench });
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
    // Field guns well behind the line: one early, a second later on.
    const gunCount = w.structs.filter((p) => p.team === team && p.type === 'gun').length;
    if ((g.turn >= 2 && gunCount < 1) || (g.turn >= 6 && gunCount < 2)) {
      const [bx] = g.bunkerPos(team);
      const cx0 = Math.round(bx + (fx - bx) * 0.45) - d * gunCount * 3, cy0 = Math.round(GH * (gunCount ? 0.68 : 0.32));
      // Try nearby spots until one is clear of other works.
      for (const [ox, oy] of [[0, 0], [-d * 3, 0], [0, -4], [0, 4], [-d * 3, -4], [-d * 3, 4], [d * 2, 0]]) {
        if (cmd({ t: 'build', kind: 'gun', cx: cx0 + ox, cy: cy0 + oy })) {
          // A trench forward to the line, so the pit is dug in and the crew can come and go.
          const gx = cx0 + ox, gy = cy0 + oy;
          cmd({ t: 'dig', pts: [{ x: (gx + d * 2) * CELL, y: gy * CELL }, { x: (fx - d * 2) * CELL, y: (gy + 2) * CELL }], w: 1, depth: DEPTH.trench });
          break;
        }
      }
    }

    // An observation post just behind the front, and an ammunition store between the guns.
    if (g.turn >= 3 && !posts('obs').length) {
      const oy = Math.round(GH * rand(0.4, 0.6));
      for (const dy of [0, -4, 4, -8, 8]) {
        const ox = fx - d * 4;
        if (cmd({ t: 'build', kind: 'obs', cx: ox, cy: oy + dy })) {
          cmd({ t: 'dig', pts: [{ x: (ox + d * 1) * CELL, y: (oy + dy) * CELL }, { x: (fx - d * 1) * CELL, y: (oy + dy) * CELL }], w: 1, depth: DEPTH.trench });
          break;
        }
      }
    }
    if (g.turn >= 4 && !posts('ammo').length && posts('gun').length) {
      const [bx] = g.bunkerPos(team);
      const ax = Math.round(bx + (fx - bx) * 0.45);
      for (const dy of [0, -4, 4, -8, 8]) {
        if (cmd({ t: 'build', kind: 'ammo', cx: ax, cy: Math.round(GH * 0.5) + dy })) break;
      }
    }
    // Barbed wire out in front of the fire trench, in belts with gaps left for patrols and attacks.
    if (g.turn === 3) {
      const wx = fx + d * 5;
      for (const [a, b] of [[0.06, 0.3], [0.38, 0.62], [0.7, 0.94]]) {
        cmd({ t: 'wire', pts: [{ x: wx * CELL, y: GH * a * CELL }, { x: wx * CELL, y: GH * b * CELL }] });
      }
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

    // --- Fire support. Mortars hit whatever is most dangerous in range.
    const mortars = posts('mortar').filter((p) => p.complete);
    if (mortars.length) {
      const [mx, my] = g.postCenter(mortars[0]);
      const inRange = (x, y) => Math.hypot(x - mx, y - my) / CELL < RANGE.mortar;
      const theirMG = w.structs.filter((p) => p.team !== team && p.type === 'mg' && p.complete && inRange(...g.postCenter(p)));
      let target = null;
      if (inNML.length) target = cluster(inNML);
      else if (theirMG.length) { const [x, y] = g.postCenter(pick(theirMG)); target = { x, y }; }
      else {
        const near = enemies.filter((s) => inRange(s.x, s.y) && s.inDugout < 0);
        if (near.length) target = cluster(near);
      }
      if (target) cmd({ t: 'fire', x: target.x, y: target.y });
    }

    // --- Attack when stronger, softening the objective up with the guns first.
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
        ready.sort((a, b) => Math.abs(g.squadCentre(a).y / CELL - bestY) - Math.abs(g.squadCentre(b).y / CELL - bestY));
        // With men to spare, two sections form up and go over side by side; one always holds the line.
        const wave = ready.slice(0, ready.length >= 3 ? 2 : 1);
        for (const sq of wave) cmd({ t: 'order', squad: sq.id, kind: 'attack', x: (efx + 0.5) * CELL, y: bestY * CELL });
        const sq = wave[0];
        this.attackSquad = sq.id;
        if (g.gunsReady(team).length) cmd({ t: 'barrage', x: (efx + 0.5) * CELL, y: bestY * CELL });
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
      if (g.gunsReady(team).length > 0 && !g.barrages.some((b) => b.team === team)) cmd({ t: 'barrage', x: c.x, y: c.y });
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

    // Barrage the player's busiest spot if there is one to spare and nothing better to do with it.
    if (g.gunsReady(team).length && !g.barrages.some((b) => b.team === team)) {
      const front = enemies.filter((s) => Math.abs(s.x / CELL - efx) < 12);
      if (front.length >= 4 && random() < 0.6) { const c = cluster(front); cmd({ t: 'barrage', x: c.x, y: c.y }); }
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
