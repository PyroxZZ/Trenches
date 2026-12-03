// Procedural top-down soldier animation. Each soldier is built from parts (boots, legs, pack,
// torso, arms, kit, head and helmet) placed from his state every frame: walk cycle, stance
// (standing, crouched, prone), digging keyframes, flinching, looking around, falling.
// Local frame: +x is the way he faces, +y is his right. Units are world units (8 = one cell).
import { clamp, lerp, easeOut } from './util.js';

const COL0 = {
  uniform: '#5d5b3b', uniformHi: 'rgba(255,250,210,0.08)', trousers: '#4a4930', sleeve: '#55533a',
  helmet: '#4b4e37', rim: '#33352a', skin: '#c99d78', hair: '#3b2a1c', boot: '#221a12',
  pack: '#4a452c', strap: '#38341f', wood: '#6e4b2c', metal: '#2b2b2b', blade: '#8f949a', handle: '#8a6a40',
};
// The enemy wears a cooler grey-green and a darker helmet so the sides read apart at a glance.
const COL1 = {
  ...COL0, uniform: '#5f655a', uniformHi: 'rgba(230,240,255,0.07)', trousers: '#4b5049', sleeve: '#596056',
  helmet: '#3f4440', rim: '#2a2e2b', pack: '#55503e', strap: '#3a3a30',
};
// Darker versions of each palette for men down in a trench, in the wall's shadow.
function shade(pal, k) {
  const out = {};
  for (const key in pal) {
    const v = pal[key];
    if (v[0] !== '#') { out[key] = v; continue; }
    const n = parseInt(v.slice(1), 16);
    const mix = (c, t) => Math.round(c + (t - c) * k);
    out[key] = `rgb(${mix(n >> 16, 30)},${mix((n >> 8) & 255, 24)},${mix(n & 255, 16)})`;
  }
  return out;
}
const PAL = [COL0, COL1].map((p) => [0, 1, 2, 3, 4].map((l) => shade(p, l * 0.11)));
let COL = COL0;
const SQUAD_MARK = [['#e0cf98', '#a3c4e0', '#acd494', '#d8aad4'], ['#e0a08a', '#e6c07a', '#c99ad8', '#9ad8c8']];

// Shovel cycle: [time, upper-body twist, blade reach, blade lift]
const DIG = [[0, 0.22, 4.5, 0], [0.25, 0.3, 4.0, -0.25], [0.45, 0.5, 3.4, 0.35], [0.62, -0.12, 8.6, 0.95], [0.8, 0, 6.2, 0.4], [1, 0.22, 4.5, 0]];
function digKey(u) {
  for (let k = 0; k < DIG.length - 1; k++) {
    const a = DIG[k], b = DIG[k + 1];
    if (u <= b[0]) {
      const t = (u - a[0]) / (b[0] - a[0]);
      const e = t * t * (3 - 2 * t);
      return [lerp(a[1], b[1], e), lerp(a[2], b[2], e), lerp(a[3], b[3], e)];
    }
  }
  return [DIG[0][1], DIG[0][2], DIG[0][3]];
}

function line(ctx, x1, y1, x2, y2, w, c) {
  ctx.strokeStyle = c; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}
function circ(ctx, x, y, r, c) {
  ctx.fillStyle = c;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
}
function ell(ctx, x, y, rx, ry, c, rot = 0) {
  ctx.fillStyle = c;
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, 6.2832); ctx.fill();
}
function rrect(ctx, x, y, w, h, r, c) {
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.fill();
}

function drawRifle(ctx, x1, y1, x2, y2) {
  const mx = lerp(x1, x2, 0.6), my = lerp(y1, y2, 0.6);
  line(ctx, x1, y1, mx, my, 1.05, COL.wood);
  line(ctx, mx, my, x2, y2, 0.55, COL.metal);
}

function drawHead(ctx, s, hx, hy, localAng, scale, bare) {
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(localAng);
  ctx.scale(scale, scale);
  if (bare) {
    circ(ctx, 0.2, 0, 1.9, COL.hair);
    circ(ctx, 1.0, 0, 1.3, COL.skin);
  } else {
    circ(ctx, 0.95, 0, 1.45, COL.skin);
    ell(ctx, 0.2, 0, 2.65, 2.5, COL.helmet);
    ctx.strokeStyle = COL.rim; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.ellipse(0.2, 0, 2.65, 2.5, 0, 0, 6.2832); ctx.stroke();
    circ(ctx, -0.4, -0.7, 0.95, 'rgba(255,255,225,0.13)');
    circ(ctx, -1.6, 0, 0.55, SQUAD_MARK[s.team][s.squad.n % 4]);
    if (s.isNCO) line(ctx, -0.9, -1.8, -0.9, 1.8, 0.55, '#ece3c4');
  }
  ctx.restore();
}

export function drawSoldier(ctx, s, t, selected) {
  const sunk = s.alive && !s.downed ? s.sunk || 0 : 0;
  COL = PAL[s.team][Math.round(sunk * 4)];
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.lineCap = 'round';
  if (selected) {
    ctx.strokeStyle = 'rgba(255,236,170,0.9)';
    ctx.lineWidth = 0.8;
    ctx.setLineDash([2, 1.5]);
    ctx.beginPath(); ctx.arc(0, 0, 7.5, 0, 6.2832); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (!s.alive || s.downed) { drawLying(ctx, s, t); ctx.restore(); return; }

  const crouch = clamp(s.stance, 0, 1);
  const prone = clamp(s.stance - 1, 0, 1);
  const fl = s.flinch;
  const sit = s.posture === 'sit';
  const ph = s.walkPhase * 2;
  const mv = clamp(s.moveAmt, 0, 1.4);

  // Down in a trench he casts almost no shadow and looks smaller from above.
  ell(ctx, 1.2 * (1 - sunk), 1.6 * (1 - sunk), 3.7 + prone * 2.6, 3.4, `rgba(0,0,0,${(0.22 * (1 - sunk * 0.6)).toFixed(3)})`, s.angle);
  ctx.rotate(s.angle);
  if (sunk > 0.02) ctx.scale(1 - sunk * 0.1, 1 - sunk * 0.1);
  // Climbing in or out: a heave up and over.
  if (s.climbT > 0) { const c = Math.sin(Math.min(1, s.climbT) * Math.PI); ctx.scale(1 + c * 0.08, 1 + c * 0.08); }
  if (fl > 0.05) ctx.translate((Math.random() - 0.5) * fl * 0.8, (Math.random() - 0.5) * fl * 0.8);

  // Legs and boots.
  for (const side of [-1, 1]) {
    const swing = Math.sin(ph + (side > 0 ? 0 : Math.PI)) * 2.6 * mv;
    let fx = 0.3 + swing, fy = side * 1.5;
    fx = lerp(fx, -0.3 + swing * 0.6, crouch);
    fy = lerp(fy, side * 2.3, crouch);
    const kick = Math.sin(ph + (side > 0 ? 0 : Math.PI)) * 0.9 * mv;
    fx = lerp(fx, -6.8 + kick, prone);
    fy = lerp(fy, side * (1.9 + (side > 0 ? 0.4 : 0)), prone);
    if (sit) { fx = 4.6; fy = side * 1.9; }
    const hx = -0.5 - prone * 1.2 + (sit ? 0.3 : 0), hy = side * 1.2;
    line(ctx, hx, hy, fx, fy, 1.9, COL.trousers);
    ell(ctx, fx + (sit || prone < 0.5 ? 0.6 : -0.4), fy, 1.3, 0.9, COL.boot);
  }

  // Upper body.
  let tx = (sit ? -0.9 : 0) + crouch * 0.5 + prone * 0.6;
  let twist = 0, reach = 0, lift = 0;
  if (s.digging) { [twist, reach, lift] = digKey(s.digT); tx += (reach - 4.5) * 0.12; }
  const bob = 1 + 0.045 * Math.abs(Math.sin(ph)) * mv * (1 - prone);
  const duckScale = 1 - fl * 0.08;
  ctx.save();
  ctx.translate(tx, Math.sin(ph) * 0.3 * mv * (1 - prone));
  ctx.rotate(twist);
  ctx.scale(bob * duckScale, bob * duckScale);

  rrect(ctx, -3.7, -2.1, 2.4, 4.2, 0.8, COL.pack);
  ell(ctx, 0, 0, 2.3 + prone * 0.5, 3.45, COL.uniform);
  ell(ctx, 0.3, -0.3, 1.5, 2.5, COL.uniformHi);
  line(ctx, -1.5, -2.3, 1.2, 2.5, 0.45, COL.strap);

  let L, R, rifle = null, rifleBack = true, shovel = null;
  if (s.digging) {
    const bx = reach, by = 0.4;
    R = [0.9, 2.0];
    L = [lerp(R[0], bx, 0.55), lerp(R[1], by, 0.55) - 0.6];
    shovel = { x1: R[0] - 0.8, y1: R[1] + 0.3, x2: bx, y2: by, lift };
  } else if (s.posture === 'aim') {
    // Rifle shouldered and pointed, cheek on the stock. Kicks back when he fires.
    rifleBack = false;
    const kick = Math.max(0, 1 - (t - (s.shotAt || -9)) * 7) * 1.2;
    rifle = [1.0 - kick, 1.3, 11.2 - kick, 0.25]; R = [1.4 - kick, 1.7]; L = [6.0 - kick, 0.55];
  } else if (s.posture === 'mg') {
    // Gunner behind the gun: both hands forward on the grips.
    L = [4.2, -0.9]; R = [4.2, 0.9];
  } else if (s.posture === 'mortar') {
    const w = Math.sin(t * 2 + s.seed * 5) * 0.4;
    L = [3.6 + w, -1.4]; R = [3.4 - w, 1.4];
  } else if (s.posture === 'ready' || prone > 0.5) {
    rifleBack = false;
    if (prone > 0.5) { rifle = [1.5, 1.0, 11.5, 0.4]; R = [2.2, 1.3]; L = [6.2, 0.7]; }
    else { rifle = [-0.4, 1.9, 8.8, 0.5]; R = [0.8, 2.0]; L = [4.4, 0.9]; }
  } else if (s.posture === 'bandage') {
    const w = Math.sin(t * 9 + s.seed * 6) * 0.6;
    L = [3.7 + w, -1.0]; R = [3.4 - w, 1.2];
  } else if (s.posture === 'check') {
    rifleBack = false;
    rifle = [2.4, -4.2, 3.4, 4.8];
    const w = Math.sin(t * 3 + s.seed * 6) * 0.4;
    L = [2.6, -2.0 + w]; R = [3.0, 2.2];
  } else if (sit) {
    L = [3.2, -2.1]; R = [3.0, 2.1];
  } else {
    const sw = Math.sin(ph) * 1.7 * mv;
    L = [0.5 + sw, -3.4]; R = [0.5 - sw, 3.4];
  }
  let ember = null;
  if (s.smoking && !s.digging && rifleBack) {
    const c = (t + s.seed * 7) % 5;
    if (c < 1.3) { R = [2.0, 0.8]; ember = [2.4, 0.6, true]; }
    else ember = [R[0] + 0.5, R[1], false];
  }

  if (rifleBack) {
    line(ctx, -2.9, -3.7, -1.4, 3.5, 0.95, COL.wood);
    line(ctx, -2.9, -3.7, -3.3, -5.3, 0.5, COL.metal);
  }
  line(ctx, 0.2, -2.9, L[0], L[1], 1.5, COL.sleeve);
  line(ctx, 0.2, 2.9, R[0], R[1], 1.5, COL.sleeve);
  if (rifle) drawRifle(ctx, rifle[0], rifle[1], rifle[2], rifle[3]);
  if (shovel) {
    line(ctx, shovel.x1, shovel.y1, shovel.x2, shovel.y2, 0.7, COL.handle);
    const a = Math.atan2(shovel.y2 - shovel.y1, shovel.x2 - shovel.x1);
    ctx.save();
    ctx.translate(shovel.x2, shovel.y2);
    ctx.rotate(a);
    const sc = 1 + shovel.lift * 0.4;
    ctx.scale(sc, sc);
    rrect(ctx, -0.4, -1.2, 2.5, 2.4, 0.6, shovel.lift < -0.1 ? '#6d7177' : COL.blade);
    if (s.digT > 0.25 && s.digT < 0.63) circ(ctx, 0.9, 0, 1.2, '#5b4430');
    ctx.restore();
  }
  circ(ctx, L[0], L[1], 0.78, COL.skin);
  circ(ctx, R[0], R[1], 0.78, COL.skin);
  if (ember) {
    circ(ctx, ember[0], ember[1], 0.35, '#eeeadc');
    circ(ctx, ember[0] + 0.3, ember[1], 0.28, ember[2] ? '#ff7a2a' : '#c4552a');
  }

  const hx = 0.4 + crouch * 0.5 + prone * 1.6 - fl * 0.4;
  drawHead(ctx, s, hx, 0, s.headAng - s.angle - twist, 1 - fl * 0.12, false);
  ctx.restore();
  ctx.restore();
}

function drawLying(ctx, s, t) {
  COL = s.team === 1 ? COL1 : COL0;
  const f = easeOut(s.fallT);
  if (s.bleed > 0.02) ell(ctx, -0.5, 0.8, 3 + s.bleed * 3.5, 2.6 + s.bleed * 2.6, `rgba(72,20,14,${(0.38 * s.bleed).toFixed(3)})`, s.angle);
  ctx.rotate(s.angle + s.fallSpin * (1 - f));
  const sc = 1 + (1 - f) * 0.18;
  ctx.scale(sc, sc);
  ell(ctx, 1, 1.5, 6.2, 3.6, `rgba(0,0,0,${(0.12 + 0.1 * f).toFixed(3)})`);
  const writhe = s.alive ? Math.sin(t * 2.2 + s.seed * 9) * 0.7 : 0;
  const crawl = s.alive ? Math.sin(s.walkPhase * 2) * clamp(s.moveAmt, 0, 1) * 1.5 : 0;
  const lx = lerp(-1, -6.8, f);
  line(ctx, -1, -1.2, lx + crawl, -1.6 - s.seed * 1.2, 1.9, COL.trousers);
  line(ctx, -1, 1.2, lerp(-1, -5.2, f) - crawl, 2.6 + s.seed, 1.9, COL.trousers);
  ell(ctx, lx + crawl - 0.4, -1.6 - s.seed * 1.2, 1.3, 0.9, COL.boot);
  ell(ctx, lerp(-1, -5.2, f) - crawl - 0.4, 2.6 + s.seed, 1.3, 0.9, COL.boot);
  rrect(ctx, -3.3, -2.0, 2.2, 4.0, 0.8, COL.pack);
  ell(ctx, 0, 0, 2.8, 3.3, COL.uniform);
  const aL = [lerp(1, 2 + s.seed * 2, f) + crawl, lerp(-3.4, -5.6, f) + writhe];
  const aR = [lerp(1, 3.6, f) - crawl, lerp(3.4, 4.4 - s.seed * 2, f)];
  line(ctx, 0.4, -2.9, aL[0], aL[1], 1.5, COL.sleeve);
  line(ctx, 0.4, 2.9, aR[0], aR[1], 1.5, COL.sleeve);
  circ(ctx, aL[0], aL[1], 0.78, COL.skin);
  circ(ctx, aR[0], aR[1], 0.78, COL.skin);
  if (!s.alive && s.seed > 0.45) drawRifle(ctx, 4 + s.seed * 2, 6.5, 11, 3.5);
  const bare = !s.alive && s.helmetOff;
  drawHead(ctx, s, 3.1, 0.2, (s.alive ? writhe * 0.3 : 0) + (s.seed - 0.5), 1, bare);
  if (bare) {
    ctx.save();
    ctx.translate(6.5, -4.8);
    ell(ctx, 0, 0, 2.65, 2.5, COL.rim);
    ell(ctx, 0, 0, 2.0, 1.9, '#2a2b22');
    ctx.restore();
  }
}
