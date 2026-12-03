// Phase 4：生態系との融合。生き物は敵として置かれたものではなく、生態系の一員のまま、
// 主人公と関わる（狩る・反撃される・えさをやる・手懐ける・仲間にする・一緒に戦う・背中に乗る・繁殖させる）。
// 生態系のコード（mt/ecosystem.ts）は変えず、個体の体力・行動・目的地を外から書き込む。
// 体力（health）が 0 になった個体は、生態系が次の計算で死んだ扱いにする（亡きがらは remains.ts が残す）。
import type { Creature, State } from '../mt/ecosystem';
import { lifeOf } from '../mt/ecosystem';
import { bodySize, bodyRadius } from '../mt/animal-shape';
import { archetype } from '../mt/bestiary';
import { personName } from '../mt/species';
import { HORIZONTAL as S } from './scale';

export type Bond = { trust: number; tamed: boolean; name: string; follow: boolean; since?: number };
export type WildSave = { bonds: Record<string, Bond>; hp: number; maxHp: number };

/** 主人公の体力（ハート1つ＝4）。 */
export const HEART = 4;
const START_HEARTS = 5;

const isHuman = (c: Creature) => (archetype(c.genes.form)?.primate ?? 0) >= 3;
export const maxHpOf = (c: Creature, boss: boolean) => (14 + bodySize(c.genes) * 26 + c.genes.strength * 10) * (boss ? 3 : 1);
/** 好んで食べるもの。草食は木の実・植物、肉食は肉、雑食はどれでも。 */
export function likes(c: Creature, item: string) {
  if (c.genes.diet === 'meat') return item === 'mta_meat' || item === 'mta_cooked_meat';
  if (c.genes.diet === 'plant') return item === 'mta_berry' || item === 'mta_plant_fiber';
  return item === 'mta_berry' || item === 'mta_meat' || item === 'mta_cooked_meat';
}
export const rideable = (c: Creature) => c.genes.legs >= 4 && !c.genes.fins && !c.flying && bodySize(c.genes) >= .95 && !isHuman(c);

export class Wildlife {
  bonds = new Map<number, Bond>();
  hp = START_HEARTS * HEART;
  maxHp = START_HEARTS * HEART;
  /** 主人公に向かってくる個体と、いつまで（ミリ秒）。 */
  hostile = new Map<number, number>();
  /** 「ぬし」（長生きした強い個体）。 */
  bosses = new Set<number>();
  /** 主人公が最後に攻撃した相手（仲間が一緒に戦う）。 */
  foe: number | null = null; foeUntil = 0;
  riding: number | null = null;
  private hitCooldown = new Map<number, number>();
  private bossAt = -Infinity;
  private seed = 0;
  onChange: () => void = () => {};
  /** 主人公（や仲間）が生き物を倒したとき。 */
  onKill: (c: Creature, boss: boolean) => void = () => {};

  setSeed(seed: number) { this.seed = seed; }
  nameOf(c: Creature) { return this.bonds.get(c.id)?.name ?? personName(c.id, this.seed); }
  tamed(id: number) { return this.bonds.get(id)?.tamed ?? false; }

  /** ぬし：種族ごとに、寿命の半分を超えて生きた最も大きな肉食・大型の個体。 */
  private findBosses(state: State) {
    this.bosses.clear();
    const best = new Map<number, Creature>();
    for (const c of state.creatures) {
      if (isHuman(c) || this.tamed(c.id) || c.age < lifeOf(c.genes) * .5) continue;
      if (c.genes.diet !== 'meat' && bodySize(c.genes) < 1.15) continue;
      const b = best.get(c.species);
      if (!b || c.age * bodySize(c.genes) > b.age * bodySize(b.genes)) best.set(c.species, c);
    }
    for (const c of best.values()) this.bosses.add(c.id);
  }

  /** 生き物に攻撃が当たった。倒したら true。 */
  damage(state: State, c: Creature, amount: number, from: { x: number; z: number }) {
    if (this.tamed(c.id)) return false;
    const boss = this.bosses.has(c.id);
    c.health -= amount / maxHpOf(c, boss);
    this.foe = c.id; this.foeUntil = performance.now() + 8000;
    // 気の荒い個体・肉食・ぬしは向かってくる。ほかは逃げる。
    if (c.genes.diet === 'meat' || c.genes.aggression > .5 || boss) this.hostile.set(c.id, performance.now() + 20000);
    else { c.memory.danger = { x: from.x / S, z: from.z / S }; c.stress = Math.max(c.stress, .9); c.rethink = 0; }
    if (c.health <= 0) { c.health = 0; this.hostile.delete(c.id); this.onKill(c, boss); return true; }
    return false;
  }

  /** えさをやる。手懐けたら true。 */
  feed(c: Creature, item: string, day: number) {
    if (!likes(c, item)) return 'refuse' as const;
    c.hunger = Math.max(0, c.hunger - .45);
    c.stress = 0;
    this.hostile.delete(c.id);
    const b = this.bonds.get(c.id) ?? { trust: 0, tamed: false, name: personName(c.id, this.seed), follow: true };
    if (b.tamed) {
      // 仲間にえさをやると、元気になって繁殖の準備が整う。
      c.health = Math.min(1, c.health + .3);
      c.fertility = 1; c.cooldown = 0;
      this.bonds.set(c.id, b); this.onChange();
      return 'fed' as const;
    }
    b.trust += this.bosses.has(c.id) ? .12 : c.genes.diet === 'meat' || c.genes.aggression > .5 ? .2 : .34;
    if (b.trust >= 1) { b.tamed = true; b.since = day; }
    this.bonds.set(c.id, b); this.onChange();
    return b.tamed ? 'tamed' as const : 'trust' as const;
  }

  /** 毎フレーム：ぬしの判定、向かってくる個体の動き、仲間の動き、乗っている個体。 */
  update(state: State, player: { x: number; z: number; y: number }, dt: number, hurt: (amount: number, by: Creature) => void) {
    const now = performance.now();
    if (now - this.bossAt > 2000) {
      this.bossAt = now;
      this.findBosses(state);
      // 仲間どうしの子は、生まれたときから仲間。
      for (const c of state.creatures) {
        if (this.bonds.has(c.id) || c.parents.length < 2 || !c.parents.every((p) => this.tamed(p))) continue;
        this.bonds.set(c.id, { trust: 1, tamed: true, name: personName(c.id, this.seed), follow: true });
        this.onChange();
      }
      for (const id of [...this.bonds.keys()]) if (!state.creatures.some((c) => c.id === id)) { this.bonds.delete(id); this.onChange(); }
    }
    const pu = { x: player.x / S, z: player.z / S };
    const foe = this.foe !== null && now < this.foeUntil ? state.creatures.find((c) => c.id === this.foe) : undefined;
    for (const c of state.creatures) {
      const d = Math.hypot(c.x - pu.x, c.z - pu.z);
      const bond = this.bonds.get(c.id);
      if (c.id === this.riding) continue;
      if (bond?.tamed) {
        // 仲間：お腹がすいた・のどが渇いた・疲れたときは自分で暮らし、それ以外は主人公についてくる。
        const needs = c.hunger > .65 || c.thirst > .65 || c.fatigue > .85;
        if (foe && Math.hypot(foe.x - c.x, foe.z - c.z) < 3 && !needs) {
          c.target = { x: foe.x, z: foe.z }; c.action = 'hunt'; c.rethink = 1; c.peer = undefined; c.path = undefined;
          if (Math.hypot(foe.x - c.x, foe.z - c.z) < (bodyRadius(c.genes) + bodyRadius(foe.genes)) / S * 2 + .25) {
            foe.health -= (3 + c.genes.strength * 7 + bodySize(c.genes) * 5) * dt / maxHpOf(foe, this.bosses.has(foe.id));
            if (foe.health <= 0) { foe.health = 0; this.foe = null; }
          }
        } else if (bond.follow && !needs && d > .45) {
          const a = Math.atan2(c.z - pu.z, c.x - pu.x);
          c.target = { x: pu.x + Math.cos(a) * .3, z: pu.z + Math.sin(a) * .3 };
          c.action = d > 1.5 ? 'follow' : 'walk'; c.rethink = 1.5; c.peer = undefined; c.path = undefined; c.memory.danger = undefined;
        }
        continue;
      }
      // 向かってくる個体：主人公を追い、届けば攻撃する。
      let hostile = (this.hostile.get(c.id) ?? 0) > now;
      // お腹をすかせた肉食の生き物とぬしは、近くの主人公を狙う（人の系統は狙わない）。
      if (!hostile && !isHuman(c) && d < 1.6 && (this.bosses.has(c.id) || c.genes.diet === 'meat' && c.hunger > .55)) { hostile = true; this.hostile.set(c.id, now + 15000); }
      if (!hostile) continue;
      if (d > 5) { this.hostile.delete(c.id); continue; }
      c.target = { x: pu.x, z: pu.z }; c.action = 'hunt'; c.rethink = 1; c.peer = undefined; c.path = undefined; c.memory.danger = undefined;
      const reach = bodyRadius(c.genes) * 1.2 + .9;
      if (d * S < reach && Math.abs(player.y - 0) < 1e9 && (this.hitCooldown.get(c.id) ?? 0) < now) {
        this.hitCooldown.set(c.id, now + (this.bosses.has(c.id) ? 1100 : 1500));
        const power = Math.round((1.5 + c.genes.strength * 3 + bodySize(c.genes) * 2) * (this.bosses.has(c.id) ? 2 : 1));
        hurt(power, c);
      }
    }
  }

  save(): WildSave {
    return { bonds: Object.fromEntries([...this.bonds].map(([k, v]) => [String(k), v])), hp: this.hp, maxHp: this.maxHp };
  }
  load(s: WildSave | undefined) {
    this.bonds.clear(); this.hostile.clear(); this.riding = null;
    if (!s) { this.hp = this.maxHp = START_HEARTS * HEART; return; }
    for (const [k, v] of Object.entries(s.bonds ?? {})) if (v && Number.isFinite(v.trust)) this.bonds.set(Number(k), v);
    this.maxHp = Number.isFinite(s.maxHp) ? s.maxHp : START_HEARTS * HEART;
    this.hp = Number.isFinite(s.hp) ? Math.max(1, Math.min(this.maxHp, s.hp)) : this.maxHp;
  }
}
