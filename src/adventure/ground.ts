// テラリウムの地形（mt/world.ts の Terrain）を、ELEMENT 118 の移動制御が使う Ground に変換するつなぎ。
// 地形は保存せず、テラリウムと同じシードと設定から作り直したものをそのまま使う。
import type { Terrain } from '../mt/world';
import type { Ground } from '../e118/world/ground';
import { HORIZONTAL, SEA_MARGIN, VERTICAL } from './scale';

/** 水面の高さ（m）。テラリウムの湖面（高さ0）と同じ。 */
export const WATER_LEVEL = 0;

export type AdventureGround = Ground & {
  /** 箱庭の単位での高さ。島の外は海底へ下っていく。 */
  unitHeight(ux: number, uz: number): number;
  /** 歩いて行ける範囲の半径（m）。 */
  shoreRadius: number;
  /** 泳いで行ける範囲の半径（m）。 */
  limitRadius: number;
};

export function adventureGround(land: Terrain, spawn: { x: number; z: number }): AdventureGround {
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
  const heightAt = (x: number, z: number) => unitHeight(x / HORIZONTAL, z / HORIZONTAL) * VERTICAL;
  return {
    heightAt,
    waterAt: (x, z) => (heightAt(x, z) < WATER_LEVEL ? WATER_LEVEL : null),
    half: (land.half + SEA_MARGIN + 2) * HORIZONTAL,
    spawn,
    unitHeight,
    shoreRadius: land.half * HORIZONTAL,
    limitRadius: (land.half + SEA_MARGIN) * HORIZONTAL,
  };
}

/** 主人公が立ち始める場所（箱庭の単位）：島の中ほどの、水辺でも木の上でもない乾いた地面。 */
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
