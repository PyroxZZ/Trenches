// A* over the cell grid, 8-directional, with a caller-supplied cost per cell.
// Buffers are reused between calls; a generation counter avoids clearing them.
import { GW, GH } from './config.js';

const N = GW * GH;
const gScore = new Float32Array(N);
const fScore = new Float32Array(N);
const parent = new Int32Array(N);
const seen = new Uint32Array(N);
const closed = new Uint32Array(N);
const heap = new Int32Array(N * 8);
let hsize = 0;
let gen = 0;

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
const DC = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

function push(i) {
  if (hsize >= heap.length) return;
  let k = hsize++;
  heap[k] = i;
  while (k > 0) {
    const p = (k - 1) >> 1;
    if (fScore[heap[p]] <= fScore[heap[k]]) break;
    const t = heap[p]; heap[p] = heap[k]; heap[k] = t;
    k = p;
  }
}

function pop() {
  const top = heap[0];
  hsize--;
  heap[0] = heap[hsize];
  let k = 0;
  for (;;) {
    const l = k * 2 + 1, r = l + 1;
    let m = k;
    if (l < hsize && fScore[heap[l]] < fScore[heap[m]]) m = l;
    if (r < hsize && fScore[heap[r]] < fScore[heap[m]]) m = r;
    if (m === k) break;
    const t = heap[m]; heap[m] = heap[k]; heap[k] = t;
    k = m;
  }
  return top;
}

function h(a, b) {
  const dx = Math.abs((a % GW) - (b % GW));
  const dy = Math.abs(((a / GW) | 0) - ((b / GW) | 0));
  return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
}

// Returns the cells to walk through (excluding start, ending at goal or the closest reachable cell).
// edgeFn(from, to), if given, adds the cost of the step itself (climbing in or out of a trench).
export function findPath(start, goal, costFn, maxExpand = 5000, edgeFn = null) {
  if (start === goal) return [goal];
  gen++;
  hsize = 0;
  gScore[start] = 0;
  fScore[start] = h(start, goal);
  parent[start] = -1;
  seen[start] = gen;
  push(start);
  let best = start, bestH = fScore[start], expanded = 0;
  while (hsize > 0) {
    const cur = pop();
    if (closed[cur] === gen) continue;
    closed[cur] = gen;
    if (cur === goal) { best = cur; break; }
    const hh = fScore[cur] - gScore[cur];
    if (hh < bestH) { bestH = hh; best = cur; }
    if (++expanded > maxExpand) break;
    const cx = cur % GW, cy = (cur / GW) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = cx + DX[k], ny = cy + DY[k];
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
      const n = ny * GW + nx;
      if (closed[n] === gen) continue;
      const ng = gScore[cur] + DC[k] * costFn(n) + (edgeFn ? edgeFn(cur, n) : 0);
      if (seen[n] !== gen || ng < gScore[n]) {
        seen[n] = gen;
        gScore[n] = ng;
        parent[n] = cur;
        fScore[n] = ng + h(n, goal);
        push(n);
      }
    }
  }
  const path = [];
  let c = best;
  while (c !== start && c !== -1) { path.push(c); c = parent[c]; }
  path.reverse();
  return path.length ? path : [goal];
}
