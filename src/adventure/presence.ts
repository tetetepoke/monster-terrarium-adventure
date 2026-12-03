// 主人公も生態系の一員：近づくと草食・雑食の生き物が気づいて逃げる（木に登れる種は木へ逃げる）。
// 生態系のコード（mt/ecosystem.ts）は変えず、個体の「危険の記憶」と緊張を外から書き込み、
// 次の判断で既存の「逃げる」行動が選ばれるようにする。肉食の生き物はまだ主人公を気にしない。
import type { Point } from '../mt/world';
import type { State } from '../mt/ecosystem';
import { archetype } from '../mt/bestiary';

/** 気づく距離（箱庭の単位。地上ではこの8倍のメートル）。 */
export const NOTICE = 1.5;

/** tamed：仲間（逃げない）。carryingFood：えさを持ってゆっくり歩いていると、近くまで寄れる。 */
export function applyPresence(state: State, player: Point, running: boolean, tamed: (id: number) => boolean = () => false, carryingFood = false) {
  const reach = running ? NOTICE * 1.6 : carryingFood ? NOTICE * .28 : NOTICE;
  let startled = 0;
  for (const c of state.creatures) {
    if (c.genes.diet === 'meat' || c.flying || c.perch !== undefined || tamed(c.id)) continue;
    const d = Math.hypot(c.x - player.x, c.z - player.z);
    // 用心深さ：小さく臆病な個体ほど遠くで気づく。人の系統（道具を使う種族）は逃げない。
    const wary = reach * (1.25 - c.genes.aggression * .6) * (c.action === 'sleep' ? .5 : 1);
    if (d > wary) continue;
    if (state.species.find((s) => s.id === c.species)?.tools !== undefined || (archetype(c.genes.form)?.primate ?? 0) >= 3) continue;
    c.memory.danger = { x: player.x, z: player.z };
    // すでに逃げている（走って逃げる・木に登る）個体は、判断をやり直させない。
    if (c.action !== 'flee' && c.action !== 'climb') { c.stress = Math.max(c.stress, .55); c.rethink = 0; startled++; }
  }
  return startled;
}
