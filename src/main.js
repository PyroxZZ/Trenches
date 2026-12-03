import { Game } from './game.js';

const q = new URLSearchParams(location.search);
const game = new Game(document.getElementById('view'), { seed: q.has('seed') ? +q.get('seed') : (Date.now() % 1e9), aiBoth: q.has('aiboth') });
window.__game = game;

if (q.has('demo')) game.runDemo(q.get('demo'));
// Test hooks: ?turns=3 plays three whole turns; ?ff=10 ends the night and plays 10 s of the day.
if (q.has('turns')) game.runTurns(parseInt(q.get('turns'), 10) || 1);
if (q.has('ff')) { game.endTurn(); for (let i = 0; i < (parseFloat(q.get('ff')) || 0) * 60 && game.phase === 'resolve'; i++) game.update(1 / 60); }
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
    '\nSTRUCTS ' + JSON.stringify(game.world.structs.map((d) => ({ type: d.type, team: d.team, x0: d.x0, y0: d.y0, complete: d.complete, hp: +d.hp.toFixed(2), crew: d.crew.length }))) +
    '\nSQUADS ' + JSON.stringify(game.squads.map((s) => ({ name: s.name, order: s.order && s.order.kind, able: s.members.filter((m) => m.alive && !m.downed).length }))) +
    '\nLOG ' + JSON.stringify(game.log.map((c) => c.turn + ':' + c.team + ':' + c.t + (c.kind ? '/' + c.kind : '')));
  document.body.appendChild(pre);
}
if (q.has('demo') || q.has('ff') || q.has('turns') || q.has('nohint')) document.getElementById('hint').hidden = true;

game.start();

if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !q.has('nosw')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
