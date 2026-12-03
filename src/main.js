import { Game } from './game.js';

const game = new Game(document.getElementById('view'));
window.__game = game;

const q = new URLSearchParams(location.search);
if (q.has('demo')) game.runDemo(q.get('demo'));
if (q.has('ff')) game.fastForward(parseFloat(q.get('ff')) || 0);
// Test hooks: ?bar=6 starts a barrage then runs 6 s of it; ?zoom=4 sets the camera zoom.
if (q.has('bar')) { game.startBarrage(); game.fastForward(parseFloat(q.get('bar')) || 0); }
if (q.has('zoom')) { game.cam.zoom = parseFloat(q.get('zoom')) || 2; game.clampCam(); }
// ?at=90,78 centres the camera on a grid cell.
if (q.has('at')) { const [cx, cy] = q.get('at').split(',').map(Number); game.cam.x = cx * 8; game.cam.y = cy * 8; game.clampCam(); }
if (q.has('debug')) {
  const pre = document.createElement('pre');
  pre.id = 'dbg';
  pre.textContent = JSON.stringify(game.soldiers.map((s) => ({
    x: Math.round(s.x), y: Math.round(s.y), alive: s.alive, downed: s.downed, action: s.action,
    fear: +s.fear.toFixed(2), dug: s.inDugout, hp: +s.health.toFixed(2),
    goal: s.goal >= 0 ? [s.goal % 180, (s.goal / 180) | 0] : null, path: s.path ? s.path.length - s.pathI : 0,
  }))) + '\nDUGOUTS ' + JSON.stringify(game.world.dugouts.map((d) => ({ x0: d.x0, y0: d.y0, complete: d.complete, hp: d.hp })));
  document.body.appendChild(pre);
}
if (q.has('demo') || q.has('ff')) document.getElementById('hint').hidden = true;

game.start();

if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !q.has('nosw')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
