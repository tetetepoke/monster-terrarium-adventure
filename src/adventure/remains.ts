// 亡きがら：生態系で生き物が死ぬと（寿命・飢え・捕食など）、その場所に骨が残る。
// 主人公はそこから骨・牙・角・皮・羽を拾える。生き物の体（遺伝子）で残る素材が変わる。
// 生態系のコードは変えず、個体の一覧から消えた個体を見つけて記録する。
import type { Creature, Genome, State } from '../mt/ecosystem';
import { bodySize } from '../mt/animal-shape';

export type Remains = { x: number; z: number; born: number; drops: string[]; size: number };
/** 残る数の上限と、残っている時間（世界の秒）。 */
const MAX = 40, LASTS = 6 * 3600;

export function dropsOf(g: Genome) {
  const drops = ['mta_bone'];
  const size = bodySize(g);
  if (size > .9 && !g.fins) drops.push('mta_long_bone');
  if (g.diet === 'meat') drops.push('mta_fang', 'mta_fang');
  else if (g.diet === 'mixed' && g.aggression > .45) drops.push('mta_fang');
  if (g.horns > .6 && !g.fins && g.legs >= 4) drops.push('mta_horn');
  if (g.fur > .45 && !g.fins && g.legs >= 2) drops.push('mta_hide');
  if ((g.wings ?? 0) > .5) drops.push('mta_feather', 'mta_feather');
  // 体の大きな生き物（虫や魚以外）からは肉も取れる。
  if (size > .5 && g.legs !== 6 && g.legs !== 8 && !g.fins) drops.push('mta_meat');
  if (size > 1.1 && g.legs !== 6 && g.legs !== 8 && !g.fins) drops.push('mta_meat');
  return { drops, size: Math.max(.5, Math.min(1.6, size)) };
}

export class RemainsTracker {
  list: Remains[] = [];
  private last = new Map<number, Pick<Creature, 'x' | 'z' | 'genes'>>();
  private primed = false;

  load(list: Remains[] | undefined) { this.list = (list ?? []).filter((r) => Number.isFinite(r.x) && Number.isFinite(r.z) && Array.isArray(r.drops)); }

  /** 生態系の一覧と見比べる。新しく亡きがらができたら true。 */
  update(state: State) {
    let changed = false;
    const alive = new Set<number>();
    for (const c of state.creatures) { alive.add(c.id); this.last.set(c.id, { x: c.x, z: c.z, genes: c.genes }); }
    if (this.primed) {
      for (const [id, c] of this.last) {
        if (alive.has(id)) continue;
        const { drops, size } = dropsOf(c.genes);
        this.list.push({ x: c.x, z: c.z, born: state.elapsed, drops, size });
        changed = true;
      }
    }
    for (const id of [...this.last.keys()]) if (!alive.has(id)) this.last.delete(id);
    this.primed = true;
    const before = this.list.length;
    this.list = this.list.filter((r) => state.elapsed - r.born < LASTS && r.drops.length).slice(-MAX);
    return changed || before !== this.list.length;
  }

  /** 読み込み直したとき（世界が作り直されたとき）に、最初の見比べをやり直す。 */
  reset() { this.last.clear(); this.primed = false; }
}
