import { Game } from './game.js';

const q = new URLSearchParams(location.search);
const game = new Game(document.getElementById('view'), { seed: q.has('seed') ? +q.get('seed') : (Date.now() % 1e9), aiBoth: q.has('aiboth') });
window.__game = game;

if (q.has('demo')) game.runDemo(q.get('demo'));
// Test hooks: ?turns=3 plays three whole turns; ?ff=10 ends the night and plays 10 s of the day.
if (q.has('turns')) game.runTurns(parseInt(q.get('turns'), 10) || 1);
if (q.has('ff')) { game.endTurn(); for (let i = 0; i < (parseFloat(q.get('ff')) || 0) * 60 && game.phase === 'resolve'; i++) game.update(1 / 60); }
// ?pentest shows a half-drawn zigzag trench stroke, to check the snapped preview.
if (q.has('pentest')) {
  const C = 8, pts = [];
  for (let k = 0; k <= 30; k++) {
    const x = 20 + k * 0.9, seg = Math.floor(k / 6);
    pts.push({ x: x * C + Math.sin(k) * 2, y: (25 + (seg % 2 ? (k % 6) : 6 - (k % 6)) * 0.9) * C + Math.cos(k * 1.3) * 2, p: 0.5 });
  }
  game.input.stroke = { id: 1, src: 'pen', tool: 'trench', pts: pts.slice(0, 26), tip: pts[30], t0: 0, sx0: 0, sy0: 0, maxD: 99 };
  game.cam.x = 34 * C; game.cam.y = 28 * C; game.cam.zoom = 4; game.clampCam();
}
if (q.has('zoom')) { game.cam.zoom = parseFloat(q.get('zoom')) || 2; game.clampCam(); }
// ?at=90,78 centres the camera on a grid cell.
if (q.has('at')) { const [cx, cy] = q.get('at').split(',').map(Number); game.cam.x = cx * 8; game.cam.y = cy * 8; game.clampCam(); }
if (q.has('debug')) {
  const pre = document.createElement('pre');
  pre.id = 'dbg';
  const team = (t) => game.soldiers.filter((s) => s.team === t);
  const sum = (l) => ({ able: l.filter((s) => s.alive && !s.downed).length, down: l.filter((s) => s.alive && s.downed).length, dead: l.filter((s) => !s.alive).length,
    acts: l.filter((s) => s.alive).reduce((a, s) => ((a[s.action] = (a[s.action] || 0) + 1), a), {}) });
  pre.textContent = 'TURN ' + game.turn + ' ' + game.phase + ' winner ' + game.winner + '\nT0 ' + JSON.stringify(sum(team(0))) + '\nT1 ' + JSON.stringify(sum(team(1))) +
    '\nSTRUCTS ' + JSON.stringify(game.world.structs.map((d) => ({ type: d.type, team: d.team, x0: d.x0, y0: d.y0, complete: d.complete, hp: +d.hp.toFixed(2), crew: d.crew.length, done: d.cells.filter((c) => game.world.depth[c] >= game.world.target[c] - 0.04).length + '/' + d.cells.length, work: d.cells.filter((c) => game.world.work[d.team].has(c)).length }))) +
    '\nSAP ' + game.sapLine() +
    '\nSUPPLY ' + game.supply.map((v) => Math.floor(v)).join(' ') + ' income ' + game.income(0) + ' ' + game.income(1) + ' squads ' + game.squads.map((q) => q.team + q.kind[0] + q.members.filter((m) => m.alive && !m.downed).length).join(',') +
    '\nSQUADS ' + JSON.stringify(game.squads.map((s) => ({ name: s.name, order: s.order && s.order.kind, phase: s.order && s.order.phase, formed: s.members.filter((m) => m.formed).length, fd: s.members.filter((m) => m.alive && m.formSlot >= 0).map((m) => { const [x, y] = game.world.center(m.formSlot); return Math.round(Math.hypot(x - m.x, y - m.y) / 8 * 10) / 10 + (m.path ? 'p' : '') + m.action[0]; }).join(' '), xs: s.members.filter((m) => m.alive && !m.downed).map((m) => Math.round(m.x / 8)).sort((a, b) => a - b).join(','), men: s.members.filter((m) => m.alive && !m.downed).map((m) => Math.round(m.x / 8) + m.action.slice(0, 3) + (m.arrived ? '+' : '') + 'f' + m.fear.toFixed(1) + 's' + (m.slot % 100)).join(' '), able: s.members.filter((m) => m.alive && !m.downed).length }))) +
    '\nLOG ' + JSON.stringify(game.log.map((c) => c.turn + ':' + c.team + ':' + c.t + (c.kind ? '/' + c.kind : '')));
  document.body.appendChild(pre);
}
if (q.has('demo') || q.has('ff') || q.has('turns') || q.has('nohint')) document.getElementById('hint').hidden = true;

game.start();

if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !q.has('nosw')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
