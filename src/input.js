// Pointer input tuned for tablets.
// - Apple Pencil (pointerType 'pen') always draws. Once a pencil has been used, fingers only pan/zoom,
//   and touches that arrive while the pencil is down are ignored (palm rejection).
// - Without a pencil, one finger draws and two fingers pan/zoom. The Move tool makes one finger pan.
// - Mouse: left draws, right/middle drags pan, wheel zooms.
// - Pencil hover (newer iPads) shows where the trench would go.

const STRING_PX = 14; // stabilizer string length in screen pixels
const PLACE = new Set(['dugout', 'mg', 'mortar', 'gun', 'obs', 'ammo']); // tools that place a structure

export class Input {
  constructor(game, canvas) {
    this.g = game;
    this.c = canvas;
    this.touches = new Map();
    this.penSeen = localStorage.getItem('tw-pen') === '1';
    this.penDown = false;
    this.stroke = null;
    this.pan = null;
    this.pinch = null;

    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e, true));
    canvas.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') this.g.hover = null; });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.g.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const n of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(n, (e) => e.preventDefault());
    document.addEventListener('touchmove', (e) => { if (e.target === canvas) e.preventDefault(); }, { passive: false });
    document.addEventListener('dblclick', (e) => e.preventDefault());
  }

  pt(e) {
    const r = this.c.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  down(e) {
    this.g.audio.unlock();
    const [sx, sy] = this.pt(e);
    try { this.c.setPointerCapture(e.pointerId); } catch { /* ignore */ }

    if (e.pointerType === 'pen') {
      if (!this.penSeen) { this.penSeen = true; localStorage.setItem('tw-pen', '1'); }
      this.penDown = true;
      this.g.hover = null;
      if (this.stroke && this.stroke.src === 'touch') this.stroke = null;
      this.pinch = null; this.pan = null; this.touches.clear();
      this.beginStroke(e, sx, sy, 'pen');
      return;
    }
    if (e.pointerType === 'mouse') {
      if (e.button === 0 && this.g.tool !== 'pan') this.beginStroke(e, sx, sy, 'mouse');
      else this.pan = { id: e.pointerId, sx, sy, moved: 0, t: performance.now() };
      return;
    }
    // Touch
    if (this.penDown) return;
    this.touches.set(e.pointerId, { x: sx, y: sy });
    const n = this.touches.size;
    if (n === 1) {
      if (!this.penSeen && this.g.tool !== 'pan') this.beginStroke(e, sx, sy, 'touch');
      else this.pan = { id: e.pointerId, sx, sy, moved: 0, t: performance.now() };
    } else if (n === 2) {
      if (this.stroke && this.stroke.src === 'touch') this.stroke = null; // it was the start of a pinch
      this.pan = null;
      this.startPinch();
    }
  }

  beginStroke(e, sx, sy, src) {
    const [wx, wy] = this.g.screenToWorld(sx, sy);
    const p = src === 'pen' ? (e.pressure || 0.5) : 0.5;
    this.stroke = { id: e.pointerId, src, tool: this.g.tool, pts: [{ x: wx, y: wy, p }], t0: performance.now(), sx0: sx, sy0: sy, maxD: 0 };
    if (this.stroke.tool === 'erase') this.g.eraseAt(wx, wy);
    if (PLACE.has(this.stroke.tool)) this.g.ghost = { x: wx, y: wy };
  }

  move(e) {
    const [sx, sy] = this.pt(e);
    const st = this.stroke;
    if (st && st.id === e.pointerId) {
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      // "Lazy brush": the line is pulled along behind the pen on a short string, so hand tremor
      // within the string length never reaches the line. Erasing follows the pen directly.
      const R = STRING_PX / this.g.cam.zoom;
      for (const ce of (evs.length ? evs : [e])) {
        const [cx, cy] = this.pt(ce);
        const [wx, wy] = this.g.screenToWorld(cx, cy);
        st.tip = { x: wx, y: wy };
        if (st.tool === 'erase') { this.g.eraseAt(wx, wy); continue; }
        const last = st.pts[st.pts.length - 1];
        const d = Math.hypot(wx - last.x, wy - last.y);
        if (d <= R) continue;
        const k = (d - R) / d;
        const nx = last.x + (wx - last.x) * k, ny = last.y + (wy - last.y) * k;
        if (Math.hypot(nx - last.x, ny - last.y) < 0.6) continue;
        st.pts.push({ x: nx, y: ny, p: st.src === 'pen' ? (ce.pressure || 0.5) : 0.5 });
      }
      st.maxD = Math.max(st.maxD, Math.hypot(sx - st.sx0, sy - st.sy0));
      if (PLACE.has(st.tool) && st.tip) this.g.ghost = { x: st.tip.x, y: st.tip.y };
      return;
    }

    if ((e.pointerType === 'pen' || e.pointerType === 'mouse') && e.buttons === 0) {
      const [wx, wy] = this.g.screenToWorld(sx, sy);
      this.g.hover = { x: wx, y: wy, pen: e.pointerType === 'pen' };
      return;
    }

    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, { x: sx, y: sy });
      if (this.pinch && this.touches.size >= 2) { this.updatePinch(); return; }
    }
    if (this.pan && this.pan.id === e.pointerId) {
      const dx = sx - this.pan.sx, dy = sy - this.pan.sy;
      this.pan.moved += Math.abs(dx) + Math.abs(dy);
      this.g.panBy(dx, dy);
      this.pan.sx = sx; this.pan.sy = sy;
    }
  }

  up(e, cancelled) {
    if (e.pointerType === 'pen') this.penDown = false;
    const st = this.stroke;
    if (st && st.id === e.pointerId) {
      this.stroke = null;
      if (!cancelled) {
        // The string makes the line trail the pen, so finish it at the pen tip.
        if (st.tip && st.tool !== 'erase' && st.tool !== 'order') {
          const last = st.pts[st.pts.length - 1];
          if (Math.hypot(st.tip.x - last.x, st.tip.y - last.y) > 0.6) st.pts.push({ x: st.tip.x, y: st.tip.y, p: last.p });
        }
        const dur = performance.now() - st.t0;
        if (st.tool === 'order' && st.tip) st.pts.push({ x: st.tip.x, y: st.tip.y, p: 0.5 });
        if (st.maxD < 10 && dur < 350 && !PLACE.has(st.tool)) this.g.tapAt(st.pts[0].x, st.pts[0].y);
        else this.g.commitStroke(st);
      }
      this.g.ghost = null;
    }
    if (e.pointerType === 'touch') {
      this.touches.delete(e.pointerId);
      if (this.pinch && this.touches.size < 2) {
        this.pinch = null;
        if (this.touches.size === 1) {
          const [id, p] = this.touches.entries().next().value;
          this.pan = { id, sx: p.x, sy: p.y, moved: 99, t: 0 };
        }
      }
    }
    if (this.pan && this.pan.id === e.pointerId) {
      if (!cancelled && this.pan.moved < 8 && performance.now() - this.pan.t < 300) {
        const [sx, sy] = this.pt(e);
        const [wx, wy] = this.g.screenToWorld(sx, sy);
        this.g.tapAt(wx, wy);
      }
      this.pan = null;
    }
  }

  startPinch() {
    const [a, b] = [...this.touches.values()];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    this.pinch = { d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), z0: this.g.cam.zoom, world: this.g.screenToWorld(mx, my) };
  }

  updatePinch() {
    const [a, b] = [...this.touches.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const g = this.g;
    g.cam.zoom = Math.min(g.maxZoom, Math.max(g.minZoom, (this.pinch.z0 * d) / this.pinch.d0));
    g.cam.x = this.pinch.world[0] - (mx - g.vw / 2) / g.cam.zoom;
    g.cam.y = this.pinch.world[1] - (my - g.vh / 2) / g.cam.zoom;
    g.clampCam();
  }
}
