// テラリウムの地形（mt/world.ts の Terrain）を、ELEMENT 118 の移動制御が使う Ground に変換するつなぎ。
// 地形は保存せず、テラリウムと同じシードと設定から作り直したものをそのまま使う。
//
// 地上でだけ加える地形（Phase 2）：
// - 崖：高い丘は段丘になり、段の境目が登れる崖になる（ほぼ垂直の岩壁）。
// - 川：島で一番高い所から、いちばん急な下り坂をたどって湖や海へ流れる。浅いので歩いて渡れる。
// どちらも見た目と主人公の移動だけの変化で、生態系が使う箱庭の地形（Terrain）は変えない。
import type { Terrain } from '../mt/world';
import type { Ground } from '../e118/world/ground';
import { HORIZONTAL, SEA_MARGIN, VERTICAL } from './scale';

/** 水面の高さ（m）。テラリウムの湖面（高さ0）と同じ。 */
export const WATER_LEVEL = 0;
/** 段丘が始まる高さ（m）と、1段の高さ（m）。 */
export const CLIFF_START = 7.5;
export const CLIFF_STEP = 6;
/** 段の高さのうち、崖になる割合（残りは段の上のなだらかな面）。 */
const RISER = .14;
/** 川の幅（m）と深さ（m）。 */
export const RIVER_WIDTH = 4.2;
const RIVER_DEPTH = .95;

export type AdventureGround = Ground & {
  /** 箱庭の単位での高さ（テラリウムと同じ。崖や川は含まない）。 */
  unitHeight(ux: number, uz: number): number;
  /** 崖・川を含まない地上の高さ（m）。 */
  baseHeightAt(x: number, z: number): number;
  /** その場所が崖の岩壁か（0〜1）。色分けと崖登りに使う。 */
  cliffAt(x: number, z: number): number;
  /** 川の中心からの距離（m）。川がなければ Infinity。 */
  riverDistance(x: number, z: number): number;
  /** 川の流れ（上流→下流の点の列、m）。 */
  river: { x: number; z: number }[];
  /** 歩いて行ける範囲の半径（m）。 */
  shoreRadius: number;
  /** 泳いで行ける範囲の半径（m）。 */
  limitRadius: number;
};

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 段丘：高さ h（m）を、なだらかな段と急な崖の繰り返しに変える。 */
export function terrace(h: number) {
  if (h <= CLIFF_START) return h;
  const t = (h - CLIFF_START) / CLIFF_STEP, k = Math.floor(t), f = t - k;
  // 段の上は少しだけ傾け（完全に平らにしない）、最後の RISER の区間で一気に上がる。
  const lift = smooth(1 - RISER, 1, f);
  return CLIFF_START + CLIFF_STEP * (k + f * .12 + lift * .88);
}
/** 崖の岩壁らしさ（0〜1）：段の切り替わりの区間ほど 1。 */
export function riserAt(h: number) {
  if (h <= CLIFF_START) return 0;
  const f = (h - CLIFF_START) / CLIFF_STEP % 1;
  return smooth(1 - RISER - .03, 1 - RISER + .04, f) * (1 - smooth(.985, 1, f));
}

export function adventureGround(land: Terrain, spawnHint: { x: number; z: number }): AdventureGround {
  const unitHeight = (ux: number, uz: number) => {
    const d = Math.hypot(ux, uz);
    if (d <= land.half - 0.4) return land.height(ux, uz);
    // 島の縁から外は、縁の高さからなだらかに海底へ下る（テラリウムでは描かない部分）。
    const edge = land.half - 0.4;
    const ex = (ux / d) * edge, ez = (uz / d) * edge;
    const rim = land.height(ex, ez);
    const t = d - edge;
    return Math.max(-2.4, rim - t * 0.55 - t * t * 0.03);
  };
  const raw = (x: number, z: number) => unitHeight(x / HORIZONTAL, z / HORIZONTAL) * VERTICAL;
  const baseHeightAt = (x: number, z: number) => terrace(raw(x, z));
  const shoreRadius = land.half * HORIZONTAL;

  // ── 川：一番高い所から、いちばん急な下りをたどる ──
  let top = { x: 0, z: 0, h: -Infinity };
  for (let gx = -1; gx <= 1; gx += .04) for (let gz = -1; gz <= 1; gz += .04) {
    const x = gx * shoreRadius * .8, z = gz * shoreRadius * .8;
    if (Math.hypot(x, z) > shoreRadius * .8) continue;
    const h = raw(x, z);
    if (h > top.h) top = { x, z, h };
  }
  const river: { x: number; z: number }[] = [];
  if (top.h > 3) {
    let p = { x: top.x, z: top.z }, heading = NaN;
    for (let i = 0; i < 260; i++) {
      river.push({ ...p });
      if (raw(p.x, p.z) < -.4) break;
      let best: { x: number; z: number; a: number } | undefined, bestH = Infinity;
      for (let k = 0; k < 24; k++) {
        const a = k / 24 * Math.PI * 2;
        // 急に向きを変えない（くねりながら下る）。
        if (!Number.isNaN(heading) && Math.cos(a - heading) < .2) continue;
        const q = { x: p.x + Math.sin(a) * 3, z: p.z + Math.cos(a) * 3 };
        const h = raw(q.x, q.z) + (Number.isNaN(heading) ? 0 : (1 - Math.cos(a - heading)) * .35);
        if (h < bestH) { bestH = h; best = { ...q, a }; }
      }
      if (!best) break;
      // 窪みに入ったら、そのまま進んで抜ける（湖まで届かせる）。
      heading = best.a;
      p = { x: best.x, z: best.z };
      if (Math.hypot(p.x, p.z) > (land.half + SEA_MARGIN) * HORIZONTAL) break;
    }
    if (river.length < 12) river.length = 0;
  }
  // 川までの距離を素早く調べるための格子（1マス16m）。
  const CELL = 16, cells = new Map<number, number[]>();
  const key = (i: number, j: number) => (i + 512) * 1024 + (j + 512);
  for (let s = 0; s + 1 < river.length; s++) {
    const a = river[s], b = river[s + 1];
    const i0 = Math.floor((Math.min(a.x, b.x) - 10) / CELL), i1 = Math.floor((Math.max(a.x, b.x) + 10) / CELL);
    const j0 = Math.floor((Math.min(a.z, b.z) - 10) / CELL), j1 = Math.floor((Math.max(a.z, b.z) + 10) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const list = cells.get(key(i, j)); if (list) list.push(s); else cells.set(key(i, j), [s]);
    }
  }
  const riverDistance = (x: number, z: number) => {
    const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return Infinity;
    let best = Infinity;
    for (const s of list) {
      const a = river[s], b = river[s + 1];
      const vx = b.x - a.x, vz = b.z - a.z, l2 = vx * vx + vz * vz;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / l2));
      best = Math.min(best, Math.hypot(x - a.x - vx * t, z - a.z - vz * t));
    }
    return best;
  };
  const carve = (d: number) => RIVER_DEPTH * (1 - smooth(RIVER_WIDTH * .45, RIVER_WIDTH * 1.25, d));
  const heightAt = (x: number, z: number) => {
    const h = baseHeightAt(x, z);
    if (!river.length) return h;
    const d = riverDistance(x, z);
    return d < RIVER_WIDTH * 1.3 ? h - carve(d) : h;
  };
  const waterAt = (x: number, z: number) => {
    const h = heightAt(x, z);
    let w: number | null = h < WATER_LEVEL ? WATER_LEVEL : null;
    if (river.length) {
      const d = riverDistance(x, z);
      if (d < RIVER_WIDTH * .8) {
        const surface = baseHeightAt(x, z) - .28;
        if (surface > h + .05 && (w === null || surface > w)) w = surface;
      }
    }
    return w;
  };
  const cliffAt = (x: number, z: number) => riserAt(raw(x, z));

  // ── 降り立つ場所：乾いていて、崖でも川でもない ──
  const okSpawn = (x: number, z: number) => waterAt(x, z) === null && cliffAt(x, z) < .05 &&
    Math.abs(heightAt(x + 1.5, z) - heightAt(x - 1.5, z)) < 1.5 && Math.abs(heightAt(x, z + 1.5) - heightAt(x, z - 1.5)) < 1.5;
  let spawn = spawnHint;
  if (!okSpawn(spawn.x, spawn.z)) {
    search: for (let r = 2; r < 80; r += 2) for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2, x = spawnHint.x + Math.sin(a) * r, z = spawnHint.z + Math.cos(a) * r;
      if (okSpawn(x, z)) { spawn = { x, z }; break search; }
    }
  }

  return {
    heightAt, waterAt, baseHeightAt, cliffAt, riverDistance, river, unitHeight,
    half: (land.half + SEA_MARGIN + 2) * HORIZONTAL,
    spawn,
    shoreRadius,
    limitRadius: (land.half + SEA_MARGIN) * HORIZONTAL,
  };
}

/** 主人公が立ち始める場所の目安（箱庭の単位）：島の中ほどの、水辺でも木の上でもない乾いた地面。 */
export function findSpawn(land: Terrain, seed: number) {
  let best = { x: 0, z: 0 }, score = -Infinity;
  for (let i = 0; i < 400; i++) {
    const a = (i * 2.399 + seed % 7) % (Math.PI * 2);
    const r = Math.sqrt(((i * 0.618) % 1)) * land.half * 0.75;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!land.walkable(x, z, 0.6)) continue;
    const h = land.height(x, z);
    if (h < 0.35) continue;
    // 高すぎず低すぎず、中心に近い場所。
    const s = -Math.abs(h - 1.1) - r / land.half * 0.6;
    if (s > score) { score = s; best = { x, z }; }
  }
  return best;
}
