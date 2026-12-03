// Particles: flying dirt (with a fake height so it arcs and casts a shadow), smoke, flashes.
import { CELL } from './config.js';
import { vrand as rand, vpick as pick } from './util.js';

const G = 420;
const WIND = 5;
const DIRT = ['#4e3b28', '#5f4a33', '#6e5739', '#3d2e1f', '#7b6446'];
const SMOKE = ['#6d665b', '#5a544b', '#7d766a', '#4b463f'];

export class FX {
  constructor() { this.list = []; }

  add(p) { if (this.list.length < 2200) this.list.push(p); }

  explosion(x, y, scale = 1) {
    this.add({ t: 'flash', x, y, r: CELL * 3.4 * scale, life: 0.16, max: 0.16 });
    for (let i = 0; i < 46 * scale; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(15, 120) * scale;
      this.add({ t: 'dirt', x, y, z: 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: rand(60, 240), s: rand(0.7, 2.3), c: pick(DIRT), life: rand(1.6, 2.6), max: 2.6 });
    }
    for (let i = 0; i < 11 * scale; i++) {
      const a = rand(0, 6.28), sp = rand(4, 28);
      this.add({ t: 'smoke', x: x + rand(-4, 4), y: y + rand(-4, 4), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rand(4, 8), gr: rand(5, 11), life: rand(2.5, 4.8), max: 4.8, c: pick(SMOKE), a0: rand(0.35, 0.6) });
    }
    for (let i = 0; i < 8; i++) {
      const a = rand(0, 6.28), sp = rand(80, 200);
      this.add({ t: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.1, 0.25), max: 0.25 });
    }
  }

  // Dirt thrown from a shovel, landing exactly on the spoil pile.
  dirtThrow(x0, y0, x1, y1, n) {
    for (let i = 0; i < n; i++) {
      const T = rand(0.32, 0.5);
      const tx = x1 + rand(-2.5, 2.5), ty = y1 + rand(-2.5, 2.5);
      this.add({ t: 'dirt', x: x0, y: y0, z: 5, vx: (tx - x0) / T, vy: (ty - y0) / T, vz: (G * T) / 2 - 5 / T, s: rand(0.6, 1.4), c: pick(DIRT), life: T + 0.7, max: T + 0.7 });
    }
    this.add({ t: 'smoke', x: x1, y: y1, vx: rand(-3, 3), vy: rand(-3, 3), r: 1.5, gr: 3, life: 1.2, max: 1.2, c: '#8a7656', a0: 0.25, delay: 0.4 });
  }

  // Rifle or MG shot: muzzle flash plus a faint tracer streak to where the round went.
  shot(x0, y0, x1, y1, mg) {
    this.add({ t: 'muzzle', x: x0, y: y0, a: Math.atan2(y1 - y0, x1 - x0), life: 0.07, max: 0.07, s: mg ? 1.3 : 1 });
    this.add({ t: 'tracer', x: x0, y: y0, x1, y1, life: mg ? 0.12 : 0.09, max: mg ? 0.12 : 0.09, mg });
    if (Math.random() < 0.5) this.add({ t: 'smoke', x: x0, y: y0, vx: rand(-3, 3), vy: rand(-3, 3), r: 0.8, gr: 2.5, life: 0.9, max: 0.9, c: '#cfcac0', a0: 0.25 });
  }

  // A bullet striking the ground.
  kick(x, y) {
    for (let i = 0; i < 3; i++) this.add({ t: 'dirt', x, y, z: 0.5, vx: rand(-15, 15), vy: rand(-15, 15), vz: rand(30, 70), s: rand(0.5, 1), c: pick(DIRT), life: 0.6, max: 0.6 });
  }

  puff(x, y) {
    this.add({ t: 'smoke', x, y, vx: rand(2, 6), vy: rand(-5, -1), r: 0.8, gr: 2.4, life: 2.2, max: 2.2, c: '#d8d6cc', a0: 0.3 });
  }

  dust(x, y, n = 4, color = '#8b7759') {
    for (let i = 0; i < n; i++) {
      this.add({ t: 'smoke', x: x + rand(-3, 3), y: y + rand(-3, 3), vx: rand(-8, 8), vy: rand(-8, 8), r: rand(1.5, 3), gr: rand(2, 5), life: rand(0.8, 1.6), max: 1.6, c: color, a0: 0.3 });
    }
  }

  update(dt) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.life -= dt;
      if (p.life <= 0) { L[i] = L[L.length - 1]; L.pop(); continue; }
      if (p.t === 'dirt') {
        if (!p.landed) {
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= G * dt;
          if (p.z <= 0) { p.z = 0; p.landed = true; p.life = Math.min(p.life, 0.6); }
        }
      } else if (p.t === 'smoke') {
        p.x += (p.vx + WIND) * dt; p.y += p.vy * dt;
        const k = Math.exp(-dt * 1.6);
        p.vx *= k; p.vy *= k;
        p.r += p.gr * dt;
      } else if (p.t === 'spark') {
        p.x += p.vx * dt; p.y += p.vy * dt;
      }
    }
  }

  drawLow(ctx) {
    for (const p of this.list) {
      if (p.t !== 'dirt' || !p.landed) continue;
      ctx.globalAlpha = Math.min(1, p.life / 0.6);
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    ctx.globalAlpha = 1;
  }

  drawHigh(ctx) {
    for (const p of this.list) {
      if (p.t !== 'dirt' || p.landed || p.delay > 0) continue;
      const sc = 1 + p.z / 90;
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
      ctx.fillStyle = p.c;
      const s = p.s * sc;
      ctx.fillRect(p.x - s / 2, p.y - p.z * 0.55 - s / 2, s, s);
    }
    for (const p of this.list) {
      if (p.t !== 'smoke' || p.delay > 0) continue;
      const k = p.life / p.max;
      ctx.globalAlpha = p.a0 * Math.min(1, k * 1.6) * Math.min(1, (p.max - p.life) * 6 + 0.2);
      ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const p of this.list) {
      if (p.t === 'flash') {
        const k = p.life / p.max;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * (1.4 - k * 0.4));
        g.addColorStop(0, `rgba(255,240,190,${0.95 * k})`);
        g.addColorStop(0.4, `rgba(255,170,70,${0.6 * k})`);
        g.addColorStop(1, 'rgba(255,120,40,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 1.4, 0, 6.2832); ctx.fill();
      } else if (p.t === 'muzzle') {
        const k = p.life / p.max;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.a);
        ctx.fillStyle = `rgba(255,220,140,${0.9 * k})`;
        ctx.beginPath(); ctx.moveTo(0, -0.9 * p.s); ctx.lineTo(4 * p.s, 0); ctx.lineTo(0, 0.9 * p.s); ctx.closePath(); ctx.fill();
        ctx.fillStyle = `rgba(255,250,220,${k})`;
        ctx.beginPath(); ctx.arc(0, 0, 0.9 * p.s, 0, 6.2832); ctx.fill();
        ctx.restore();
      } else if (p.t === 'tracer') {
        const k = p.life / p.max;
        ctx.strokeStyle = p.mg ? `rgba(255,200,120,${0.55 * k})` : `rgba(255,240,200,${0.35 * k})`;
        ctx.lineWidth = p.mg ? 0.5 : 0.35;
        const t0 = 1 - k;
        ctx.beginPath();
        ctx.moveTo(p.x + (p.x1 - p.x) * t0 * 0.6, p.y + (p.y1 - p.y) * t0 * 0.6);
        ctx.lineTo(p.x + (p.x1 - p.x) * Math.min(1, t0 + 0.5), p.y + (p.y1 - p.y) * Math.min(1, t0 + 0.5));
        ctx.stroke();
      } else if (p.t === 'spark') {
        ctx.strokeStyle = 'rgba(255,210,120,0.9)';
        ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
      }
    }
  }
}
