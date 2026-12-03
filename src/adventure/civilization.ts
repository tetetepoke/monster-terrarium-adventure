// Phase 5：人類と文明。
// これはゲーム用に簡略化した進化・文明のモデルで、現実の人類進化を正確に再現したものではない。
// 1〜6段階はテラリウムの生態系（図鑑の型・道具・火・集落・農耕）から読み取り、
// 7（金属）と8（文明）はこの作品で加える段階。金属は、集落に鉱石が届くと（主人公が届けるか、農耕の段階から長い時間がたつと）始まる。
import type { Creature, Settlement, State } from '../mt/ecosystem';
import type { Species } from '../mt/species';
import { applyForm, archetype, archetypeByName } from '../mt/bestiary';
import { formOf, speciesKey, speciesName } from '../mt/species';
import type { Era } from './items';

export const STAGES = ['', '原始的な霊長類', '初期の人類', '石器を使う人類', '火を利用する人類', '集落を作る人類', '農業を始める人類', '金属を加工する人類', '文明を形成する人類'] as const;
export const STAGE_NOTE = 'ゲーム用に簡略化した進化・文明のモデルです（現実の人類の進化をそのまま再現したものではありません）。';

export type CivSave = {
  metalAt?: number; civAt?: number;
  /** 集落に届けた鉱石の数と、交易の回数。 */
  delivered: number; trades: number;
  /** この世界の人間として降り立った：その種族と図鑑の型。 */
  origin?: { species: number; form: number; hue: number };
  /** 農耕の段階に入った時刻（金属が自然に始まるまでの目安）。 */
  farmingAt?: number;
};

const primateOf = (sp: Species) => archetype(formOf(sp.key))?.primate ?? 0;
export const isHumanCreature = (c: Creature) => (archetype(c.genes.form)?.primate ?? 0) >= 3;

/** 金属が自然に始まるまでの時間（世界の秒）、届けると始まる鉱石の数。 */
const METAL_NATURAL = 2 * 24 * 3600, METAL_ORES = 3;

export class Civilization {
  s: CivSave = { delivered: 0, trades: 0 };
  onAdvance: (stage: number) => void = () => {};
  private last = 0;

  load(s: CivSave | undefined) { this.s = s ? { ...s, delivered: s.delivered ?? 0, trades: s.trades ?? 0 } : { delivered: 0, trades: 0 }; this.last = 0; }

  /** 世界の人類の段階（0＝まだ霊長類もいない）。 */
  stage(state: State) {
    const alive = state.species.filter((sp) => sp.extinct === undefined);
    const humans = alive.filter((sp) => primateOf(sp) >= 3);
    let st = alive.some((sp) => primateOf(sp) >= 1) ? 1 : 0;
    if (humans.length) st = 2;
    if (humans.some((sp) => sp.tools !== undefined || sp.weapons !== undefined)) st = 3;
    if (humans.some((sp) => sp.cooking !== undefined)) st = 4;
    const towns = this.towns(state);
    if (st >= 4 && towns.length) st = 5;
    if (st >= 5 && humans.some((sp) => primateOf(sp) >= 5)) st = 6;
    if (st >= 5 && this.s.metalAt !== undefined) st = 7;
    if (st >= 7 && this.s.civAt !== undefined) st = 8;
    return st;
  }
  towns(state: State) {
    return (state.settlements ?? []).filter((t) => t.abandoned === undefined && primateOf(state.species.find((sp) => sp.id === t.species) ?? { key: '' } as Species) >= 3);
  }
  era(state: State): Era { const st = this.stage(state); return st >= 7 ? 'metal' : st >= 4 ? 'fire' : 'stone'; }

  /** 時間で進む段階（金属の自然な始まり、文明）。 */
  update(state: State) {
    const st = this.stage(state);
    if (st >= 6 && this.s.farmingAt === undefined) this.s.farmingAt = state.elapsed;
    if (st === 6 && this.s.metalAt === undefined && this.s.farmingAt !== undefined && state.elapsed - this.s.farmingAt > METAL_NATURAL) this.s.metalAt = state.elapsed;
    // 文明：金属を扱う集落が2つ以上あって親しい間柄にある、または主人公との交易が重なった。
    if (this.stage(state) >= 7 && this.s.civAt === undefined) {
      const towns = this.towns(state);
      const close = towns.some((a) => towns.some((b) => a !== b && (a.ties?.[b.id] ?? 0) > .3));
      if (close || this.s.trades >= 6) this.s.civAt = state.elapsed;
    }
    const now = this.stage(state);
    if (now > this.last && this.last > 0) this.onAdvance(now);
    this.last = now;
  }

  /** 集落に鉱石を届けた。金属の段階に進んだら true。 */
  deliver(state: State, n: number) {
    this.s.delivered += n;
    if (this.s.metalAt === undefined && this.stage(state) >= 5 && this.s.delivered >= METAL_ORES) { this.s.metalAt = state.elapsed; return true; }
    return false;
  }
  get oresNeeded() { return Math.max(0, METAL_ORES - this.s.delivered); }
}

/** 住人の集落（一番近い、同じ種族の集落）。 */
export function homeOf(state: State, c: Creature): Settlement | undefined {
  return (state.settlements ?? []).filter((t) => t.species === c.species && t.abandoned === undefined)
    .sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z))[0];
}

/** 新しい世界の始まりに、人類の祖先（原人）を2人加える（「人類の祖先がいる島」）。 */
export function seedAncestors(state: State, seed: number) {
  const form = archetypeByName('原人');
  if (!form) return;
  const picks = state.creatures.filter((c) => !c.genes.fins && c.genes.diet !== 'meat').slice(0, 2);
  if (picks.length < 2) return;
  const sp: Species = { id: Math.max(-1, ...state.species.map((x) => x.id)) + 1, key: '', name: speciesName(state.species.length + 40, seed), born: 0, ancestor: null, peak: 2 };
  for (const c of picks) {
    applyForm(c.genes, form, 1);
    c.genes.hue = .08; c.genes.aggression = Math.min(c.genes.aggression, .3);
    const old = state.species.find((x) => x.id === c.species);
    if (old) old.peak = Math.max(0, old.peak - 1);
    c.species = sp.id;
  }
  sp.key = speciesKey(picks[0].genes);
  state.species.push(sp);
}
