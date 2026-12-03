// 世界の状況から生まれる依頼（クエスト）。決まった筋書きではなく、いまの生態系と集落から作る。
// - 討伐：集落の近くに肉食の獣がいる
// - 食料：集落の蓄えが少ない
// - 鉱石：集落が金属を知らない（文明の段階を進める）
// - 行方不明：住人が集落から遠く離れている
// - 目撃情報：ぬし（長生きした強い個体）や、島に1匹しかいない珍しい生き物
// - 建設：集落の住まいを大きくする
import type { State } from '../mt/ecosystem';
import { archetype } from '../mt/bestiary';
import { personName } from '../mt/species';
import { itemName } from './items';
import type { Kit } from './kit';
import { homeOf, isHumanCreature, type Civilization } from './civilization';
import { HORIZONTAL as S } from './scale';

export type QuestKind = 'hunt' | 'food' | 'ore' | 'missing' | 'sighting' | 'build';
export type Quest = {
  id: string; kind: QuestKind; title: string; detail: string;
  town?: number; target?: number; spot?: { x: number; z: number };
  need?: [string, number][]; reward: [string, number][];
  done?: boolean;
};
const MAX_ACTIVE = 5;

export class Quests {
  active: Quest[] = [];
  completed = 0;
  load(s: { active?: Quest[]; completed?: number } | undefined) { this.active = Array.isArray(s?.active) ? s!.active.filter((q) => q && q.id) : []; this.completed = s?.completed ?? 0; }
  save() { return { active: this.active, completed: this.completed }; }

  /** いまの世界から、依頼の候補を作る（town を指定するとその集落の住人からの依頼）。 */
  offers(state: State, civ: Civilization, seed: number, town?: number): Quest[] {
    const out: Quest[] = [];
    const metal = civ.stage(state) >= 7;
    const reward = (base: [string, number][]): [string, number][] => metal ? [...base, ['mta_iron_ingot', 1]] : base;
    const towns = civ.towns(state).filter((t) => town === undefined || t.id === town);
    for (const t of towns) {
      const tname = `${state.species.find((s) => s.id === t.species)?.name ?? ''}の集落`;
      const pred = state.creatures.find((c) => c.genes.diet === 'meat' && !isHumanCreature(c) && Math.hypot(c.x - t.x, c.z - t.z) < 5);
      if (pred) out.push({ id: `hunt-${pred.id}`, kind: 'hunt', town: t.id, target: pred.id, title: `${archetype(pred.genes.form)?.name ?? '肉食の獣'}を退治して`, detail: `${tname}の近くに${archetype(pred.genes.form)?.name ?? '肉食の獣'}がうろついている。倒すか、遠くへ追い払ってほしい。`, reward: reward([['mta_hide', 1], ['mta_cooked_meat', 2]]) });
      if ((t.store ?? 0) < .35) out.push({ id: `food-${t.id}`, kind: 'food', town: t.id, title: '食べ物を分けて', detail: `${tname}の蓄えが少ない。木の実を4つ届けてほしい。`, need: [['mta_berry', 4]], reward: reward([['mta_flint', 2], ['mta_bone', 2]]) });
      if (civ.stage(state) >= 5 && civ.s.metalAt === undefined) out.push({ id: `ore-${t.id}`, kind: 'ore', town: t.id, title: '色のついた石を探して', detail: '崖のふもとにある色のついた石（銅・鉄の鉱石）を集落に届けてほしい。火で溶かせるかもしれない。', reward: [['mta_cooked_meat', 2]] });
      const lost = state.creatures.find((c) => c.species === t.species && isHumanCreature(c) && Math.hypot(c.x - t.x, c.z - t.z) > 7);
      if (lost) out.push({ id: `missing-${lost.id}`, kind: 'missing', town: t.id, target: lost.id, title: `${personName(lost.id, seed)}を探して`, detail: `${personName(lost.id, seed)}が集落に戻ってこない。見つけて声をかけてほしい。地図の「？」のあたりで見かけたらしい。`, spot: { x: lost.x, z: lost.z }, reward: reward([['mta_berry', 3], ['mta_hide', 1]]) });
      out.push({ id: `build-${t.id}-${Math.floor(state.elapsed / 3600)}`, kind: 'build', town: t.id, title: '住まいづくりを手伝って', detail: `${tname}の家を大きくしたい。木の枝5本と重い石2つがほしい。`, need: [['mta_branch', 5], ['mta_rock', 2]], reward: reward([['mta_cooked_meat', 2]]) });
    }
    if (town === undefined) {
      // 目撃情報：ぬしと、島に1匹しかいない珍しい生き物
      const counts = new Map<number, number>();
      for (const c of state.creatures) counts.set(c.species, (counts.get(c.species) ?? 0) + 1);
      const rare = state.creatures.find((c) => counts.get(c.species) === 1 && !isHumanCreature(c));
      if (rare) out.push({ id: `sighting-${rare.id}`, kind: 'sighting', target: rare.id, spot: { x: rare.x, z: rare.z }, title: `珍しい${archetype(rare.genes.form)?.name ?? '生き物'}の目撃情報`, detail: `島に1匹しかいない${archetype(rare.genes.form)?.name ?? '生き物'}を見たという話がある。近くまで行って確かめよう。`, reward: [['mta_feather', 1], ['mta_berry', 2]] });
    }
    return out.filter((q) => !this.active.some((a) => a.id === q.id));
  }

  accept(q: Quest) { if (this.active.length >= MAX_ACTIVE) return false; this.active.push(q); return true; }

  /** 届け物の依頼を、その集落の住人に渡す。 */
  hand(q: Quest, kit: Kit) {
    if (!q.need || !q.need.every(([id, n]) => kit.count(id) >= n)) return false;
    for (const [id, n] of q.need) kit.inv[id] -= n;
    q.done = true; kit.onChange();
    return true;
  }

  /** 毎秒：達成したかを調べ、報酬を渡す。達成した依頼の題名を返す。 */
  check(state: State, kit: Kit, civ: Civilization, player: { x: number; z: number }): Quest[] {
    const done: Quest[] = [];
    const pu = { x: player.x / S, z: player.z / S };
    for (const q of this.active) {
      const target = q.target !== undefined ? state.creatures.find((c) => c.id === q.target) : undefined;
      const town = (state.settlements ?? []).find((t) => t.id === q.town);
      if (q.kind === 'hunt') q.done = !target || !town || Math.hypot(target.x - town.x, target.z - town.z) > 8;
      if (q.kind === 'ore') q.done = civ.s.metalAt !== undefined;
      if (q.kind === 'missing') {
        if (!target) q.done = true;
        else if (Math.hypot(target.x - pu.x, target.z - pu.z) < .8) {
          const home = homeOf(state, target);
          if (home) { target.target = { x: home.x, z: home.z }; target.rethink = 30; target.action = 'walk'; }
          q.done = true;
        } else q.spot = { x: target.x, z: target.z };
      }
      if (q.kind === 'sighting') {
        if (!target) { q.done = true; q.reward = []; }
        else { q.spot = { x: target.x, z: target.z }; if (Math.hypot(target.x - pu.x, target.z - pu.z) < 2.5) q.done = true; }
      }
      if (q.done) {
        for (const [id, n] of q.reward) kit.add(id, n);
        if (q.kind === 'food' && town) town.store = Math.min(1, (town.store ?? 0) + .35);
        if (q.kind === 'build' && town) {
          const nest = state.nests.find((n) => n.species === town.species && Math.hypot(n.x - town.x, n.z - town.z) < 6);
          if (nest) nest.level = (nest.level ?? 0) + 1;
          town.fence = Math.min(1, (town.fence ?? 0) + .3);
        }
        done.push(q);
      }
    }
    this.active = this.active.filter((q) => !q.done);
    this.completed += done.length;
    return done;
  }
}
export const rewardText = (q: Quest) => q.reward.map(([id, n]) => `${itemName(id)}×${n}`).join('・') || 'なし';
