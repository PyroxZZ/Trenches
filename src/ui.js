// DOM overlay: tool buttons, turn control, status line, selected-soldier card, toasts, hint.
import { TURN_TIME, COST, UNITS } from './config.js';

export class UI {
  constructor(g) {
    this.g = g;
    this.t = 0;
    this.toastT = 0;
    const $ = (id) => document.getElementById(id);
    this.$ = $;
    this.status = $('status');
    this.info = $('info');
    this.banner = $('banner');
    this.toastEl = $('toast');
    this.endBtn = $('btn-end');

    document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => this.setTool(b.dataset.tool)));
    document.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => g.buy(b.dataset.buy)));
    this.endBtn.addEventListener('click', () => g.endTurn());
    $('btn-pause').addEventListener('click', () => { g.paused = !g.paused; this.labels(); });
    $('btn-speed').addEventListener('click', () => { g.speed = g.speed === 1 ? 2 : g.speed === 2 ? 4 : 1; this.labels(); });
    $('btn-sound').addEventListener('click', () => { g.audio.unlock(); g.audio.setMuted(!g.audio.muted); this.labels(); });
    $('btn-hand').addEventListener('click', () => {
      document.body.classList.toggle('lefty');
      localStorage.setItem('tw-lefty', document.body.classList.contains('lefty') ? '1' : '0');
    });
    $('btn-reset').addEventListener('click', () => { if (confirm('Start a new battle?')) location.reload(); });
    $('btn-again').addEventListener('click', () => location.reload());
    if (localStorage.getItem('tw-lefty') === '1') document.body.classList.add('lefty');

    const hint = $('hint');
    if (localStorage.getItem('tw-hint5') === '1') hint.hidden = true;
    $('hint-ok').addEventListener('click', () => { hint.hidden = true; localStorage.setItem('tw-hint5', '1'); });

    // iOS only starts audio inside a user gesture.
    for (const ev of ['pointerdown', 'pointerup', 'touchend']) document.addEventListener(ev, () => g.audio.unlock(), true);
    this.labels();
  }

  setTool(t) {
    this.g.tool = t;
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  }

  toast(msg) {
    this.toastEl.textContent = msg;
    this.toastEl.hidden = false;
    this.toastT = 2.2;
  }

  labels() {
    const g = this.g, $ = this.$;
    $('btn-pause').querySelector('.lbl').textContent = g.paused ? 'Play' : 'Pause';
    $('btn-pause').querySelector('.ic').textContent = g.paused ? '▶' : '❚❚';
    $('btn-speed').querySelector('.lbl').textContent = g.speed + '×';
    $('btn-sound').querySelector('.lbl').textContent = g.audio.muted ? 'Muted' : 'Sound';
    $('btn-sound').querySelector('.ic').textContent = g.audio.muted ? '✕' : '♪';
  }

  update(dt) {
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) this.toastEl.hidden = true; }
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.25;
    const g = this.g, team = g.team;
    const plan = g.phase === 'plan';

    // Turn button: big and ready at night, a countdown by day.
    this.endBtn.classList.toggle('ready', plan);
    this.endBtn.disabled = !plan || g.winner >= 0;
    this.endBtn.querySelector('.lbl').textContent = plan ? 'End night' : `Day ${Math.max(0, Math.ceil(g.turnT))}s`;
    this.endBtn.querySelector('.ic').textContent = plan ? '☀' : '◷';
    this.endBtn.style.setProperty('--p', plan ? 0 : 1 - Math.max(0, g.turnT) / TURN_TIME);
    this.$('btn-pause').disabled = plan;
    this.$('btn-speed').disabled = plan;

    // Supply and the shop.
    const sup = Math.floor(g.supply[team] + 1e-6);
    this.$('supply-n').textContent = sup;
    this.$('supply-inc').textContent = `+${g.income(team)} a night`;
    const room = g.canSpawn(team);
    document.querySelectorAll('[data-buy]').forEach((b) => { b.disabled = !plan || !room || sup < UNITS[b.dataset.buy].cost; });
    document.querySelectorAll('.tool[data-tool]').forEach((b) => { const c = COST[b.dataset.tool]; if (c >= 10) b.classList.toggle('poor', sup < c); });

    const mine = g.soldiers.filter((s) => s.team === team);
    const theirs = g.soldiers.filter((s) => s.team !== team);
    const able = (l) => l.filter((s) => s.alive && !s.downed).length;
    const lost = mine.filter((s) => !s.alive).length;
    let txt = `Turn ${g.turn} · ${plan ? 'Night — give your orders' : 'Day — orders under way'}`;
    txt += ` · Your men ${able(mine)}` + (lost ? ` (${lost} lost)` : '') + ` · Enemy ${able(theirs)}`;
    const work = g.world.work[team].size;
    if (work) txt += ` · ${work} to dig`;
    if (g.paused && !plan) txt += ' · PAUSED';
    this.status.textContent = txt;

    if (g.winner >= 0) {
      this.$('over').hidden = false;
      this.$('over-title').textContent = g.winner === team ? 'Victory' : 'Defeat';
      this.$('over-text').textContent = g.winner === team
        ? `The enemy line is broken after ${g.turn} turns.`
        : `Your supply bunker has fallen after ${g.turn} turns.`;
    }
    const cap = g.capture[team];
    if (cap > 0 && g.winner < 0) { this.banner.hidden = false; this.banner.textContent = 'ENEMY AT YOUR BUNKER!'; }
    else if (g.capture[1 - team] > 0 && g.winner < 0) { this.banner.hidden = false; this.banner.textContent = 'TAKING THE ENEMY BUNKER…'; }
    else this.banner.hidden = true;

    const s = g.selected;
    if (!s) { this.info.hidden = true; return; }
    this.info.hidden = false;
    const bar = (v, c) => `<div class="bar"><i style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%;background:${c}"></i></div>`;
    const enemy = s.team !== team;
    this.info.innerHTML =
      `<div class="name">${enemy ? 'Enemy soldier' : `${s.rank} ${s.name}`}</div>` +
      `<div class="sub">${s.squad.name}${s.squad.nco === s ? ' · section leader' : ''}${s.kind !== 'rifle' ? ' · ' + UNITS[s.kind].name.toLowerCase() : ''}</div>` +
      (enemy ? '' : `<div class="sub">${s.traitsText()}</div>`) +
      `<div class="doing">${s.activityText()}</div>` +
      (s.alive && !enemy
        ? `<label>Health</label>${bar(s.health, '#8fb36a')}<label>Fear</label>${bar(s.fear, '#d0703f')}<label>Fatigue</label>${bar(s.fatigue, '#c9b061')}<label>Aim</label>${bar(s.stab, '#9fc0e0')}`
        : '');
  }
}
