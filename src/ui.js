// DOM overlay: tool buttons, actions, status line, selected-soldier card, hint.
export class UI {
  constructor(g) {
    this.g = g;
    this.t = 0;
    const $ = (id) => document.getElementById(id);
    this.$ = $;
    this.status = $('status');
    this.info = $('info');
    this.banner = $('banner');

    document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => this.setTool(b.dataset.tool)));
    $('btn-barrage').addEventListener('click', () => g.startBarrage());
    $('btn-reinforce').addEventListener('click', () => g.reinforce());
    $('btn-pause').addEventListener('click', () => { g.paused = !g.paused; this.labels(); });
    $('btn-speed').addEventListener('click', () => { g.speed = g.speed === 1 ? 2 : g.speed === 2 ? 4 : 1; this.labels(); });
    $('btn-sound').addEventListener('click', () => { g.audio.unlock(); g.audio.setMuted(!g.audio.muted); this.labels(); });
    $('btn-hand').addEventListener('click', () => {
      document.body.classList.toggle('lefty');
      localStorage.setItem('tw-lefty', document.body.classList.contains('lefty') ? '1' : '0');
    });
    $('btn-reset').addEventListener('click', () => { if (confirm('Start over with a fresh field?')) location.reload(); });
    if (localStorage.getItem('tw-lefty') === '1') document.body.classList.add('lefty');

    const hint = $('hint');
    if (localStorage.getItem('tw-hint') === '1') hint.hidden = true;
    $('hint-ok').addEventListener('click', () => { hint.hidden = true; localStorage.setItem('tw-hint', '1'); });

    // iOS only starts audio inside a user gesture.
    for (const ev of ['pointerdown', 'pointerup', 'touchend']) document.addEventListener(ev, () => g.audio.unlock(), true);
    this.labels();
  }

  setTool(t) {
    this.g.tool = t;
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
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
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.25;
    const g = this.g;
    const alive = g.soldiers.filter((s) => s.alive);
    const wounded = alive.filter((s) => s.downed).length;
    const dead = g.soldiers.length - alive.length;
    const work = g.world.work.size;
    const digging = alive.filter((s) => s.digging).length;
    let txt = `Men ${alive.length - wounded}` + (wounded ? ` · Wounded ${wounded}` : '') + (dead ? ` · Dead ${dead}` : '');
    txt += work ? ` · ${work} cells to dig (${digging} digging)` : ' · Draw trenches to dig';
    if (g.paused) txt += ' · PAUSED';
    this.status.textContent = txt;

    if (g.barrage.active) {
      this.banner.hidden = false;
      this.banner.textContent = 'ARTILLERY BARRAGE';
    } else this.banner.hidden = true;

    const s = g.selected;
    if (!s) { this.info.hidden = true; return; }
    this.info.hidden = false;
    const bar = (v, c) => `<div class="bar"><i style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%;background:${c}"></i></div>`;
    this.info.innerHTML =
      `<div class="name">${s.rank} ${s.name}</div>` +
      `<div class="sub">${s.squad.name}${s.squad.nco === s ? ' · section leader' : ''}</div>` +
      `<div class="sub">${s.traitsText()}</div>` +
      `<div class="doing">${s.activityText()}</div>` +
      (s.alive
        ? `<label>Health</label>${bar(s.health, '#8fb36a')}<label>Fear</label>${bar(s.fear, '#d0703f')}<label>Fatigue</label>${bar(s.fatigue, '#c9b061')}`
        : '');
  }
}
