// 経路探索。地形をマス目に分け、A*法で目的地までの道筋を求める。
// 木が育ったり倒れたりして障害物が変わったら、呼び出し側がマス目を作り直す。
import type { Point } from './world';

export const CELL = .6;

export type Grid = { half: number; size: number; open: Uint8Array };

/** 通れるマスの一覧を作る。free(x, z) が真のマスだけを通れるとする。 */
export function makeGrid(half: number, free: (x: number, z: number) => boolean): Grid {
  const size = Math.ceil(half * 2 / CELL);
  const open = new Uint8Array(size * size);
  for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) {
    const x = -half + (i + .5) * CELL, z = -half + (j + .5) * CELL;
    open[i * size + j] = free(x, z) ? 1 : 0;
  }
  return { half, size, open };
}

const index = (g: Grid, p: Point) => {
  const i = Math.floor((p.x + g.half) / CELL), j = Math.floor((p.z + g.half) / CELL);
  return i >= 0 && j >= 0 && i < g.size && j < g.size ? i * g.size + j : -1;
};
const center = (g: Grid, k: number): Point => ({ x: -g.half + (Math.floor(k / g.size) + .5) * CELL, z: -g.half + (k % g.size + .5) * CELL });

/** マスが通れないとき、近くの通れるマスを探す（最大3マス先まで）。 */
function nearestOpen(g: Grid, k: number) {
  if (k >= 0 && g.open[k]) return k;
  if (k < 0) return -1;
  const i0 = Math.floor(k / g.size), j0 = k % g.size;
  for (let r = 1; r <= 3; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
    const i = i0 + di, j = j0 + dj;
    if (i >= 0 && j >= 0 && i < g.size && j < g.size && g.open[i * g.size + j]) return i * g.size + j;
  }
  return -1;
}

/** 2マスのあいだがまっすぐ通れるか（道筋を短くするため）。 */
function clear(g: Grid, a: Point, b: Point) {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL * .5));
  for (let s = 1; s < steps; s++) {
    const k = index(g, { x: a.x + (b.x - a.x) * s / steps, z: a.z + (b.z - a.z) * s / steps });
    if (k < 0 || !g.open[k]) return false;
  }
  return true;
}

/**
 * from から to までの経由地点を返す（to を含む）。見つからなければ undefined。
 * 探索するマスは maxNodes までに抑え、端末の負荷を一定にする。
 */
export function findPath(g: Grid, from: Point, to: Point, maxNodes = 3500): Point[] | undefined {
  const start = nearestOpen(g, index(g, from)), goal = nearestOpen(g, index(g, to));
  if (start < 0 || goal < 0) return undefined;
  if (start === goal) return [to];
  const n = g.size, came = new Int32Array(n * n).fill(-1), cost = new Float32Array(n * n).fill(Infinity);
  const gi = Math.floor(goal / n), gj = goal % n;
  const h = (k: number) => { const di = Math.abs(Math.floor(k / n) - gi), dj = Math.abs(k % n - gj); return Math.max(di, dj) + .414 * Math.min(di, dj); };
  // 二分ヒープによる優先度付きキュー。
  const heap: number[] = [], score: number[] = [];
  const push = (k: number, f: number) => {
    heap.push(k); score.push(f);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (score[p] <= score[i]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; [score[p], score[i]] = [score[i], score[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!, lastScore = score.pop()!;
    if (heap.length) {
      heap[0] = last; score[0] = lastScore;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let m = i;
        if (l < heap.length && score[l] < score[m]) m = l;
        if (r < heap.length && score[r] < score[m]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]]; [score[m], score[i]] = [score[i], score[m]]; i = m;
      }
    }
    return top;
  };
  cost[start] = 0; push(start, h(start));
  let visited = 0, found = false;
  while (heap.length && visited < maxNodes) {
    const k = pop(); visited++;
    if (k === goal) { found = true; break; }
    const i = Math.floor(k / n), j = k % n;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const m = a * n + b;
      if (!g.open[m]) continue;
      // 斜めは、角を切らないように両隣が通れるときだけ。
      if (di && dj && (!g.open[i * n + b] || !g.open[a * n + j])) continue;
      const next = cost[k] + (di && dj ? 1.414 : 1);
      if (next < cost[m]) { cost[m] = next; came[m] = k; push(m, next + h(m)); }
    }
  }
  if (!found) return undefined;
  const cells: Point[] = [];
  for (let k = goal; k !== start && k >= 0; k = came[k]) cells.push(center(g, k));
  cells.reverse();
  cells[cells.length - 1] = to;
  // 見通しの利く経由地点を飛ばして、道筋を短くする。
  const out: Point[] = [];
  let anchor = from;
  for (let i = 0; i < cells.length; i++) {
    const next = cells[i + 1];
    if (next && clear(g, anchor, next)) continue;
    out.push(cells[i]); anchor = cells[i];
  }
  return out;
}

/**
 * つながっている場所ごとの番号（0 は通れないマス）。湖が分かれていたり、陸が水で隔てられていたりすると番号が変わる。
 * 一度だけ数え、マス目に覚えておく。
 */
export function regionOf(g: Grid & { regions?: Int32Array }, p: Point) {
  if (!g.regions) {
    const regions = new Int32Array(g.size * g.size);
    let label = 0;
    const stack: number[] = [];
    for (let k = 0; k < regions.length; k++) {
      if (!g.open[k] || regions[k]) continue;
      label++; regions[k] = label; stack.push(k);
      while (stack.length) {
        const c = stack.pop()!, i = Math.floor(c / g.size), j = c % g.size;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const a = i + di, b = j + dj;
          if (a < 0 || b < 0 || a >= g.size || b >= g.size) continue;
          const n = a * g.size + b;
          if (g.open[n] && !regions[n]) { regions[n] = label; stack.push(n); }
        }
      }
    }
    g.regions = regions;
  }
  const k = nearestOpen(g, index(g, p));
  return k < 0 ? 0 : g.regions[k];
}
