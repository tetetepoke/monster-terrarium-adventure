// 遺伝子の伝達と突然変異。Three.js・DOM・IndexedDBに依存しない純粋な関数だけを置く。
// 乱数は呼び出し側が渡すシード付き乱数のみを使い、同じ入力から同じ子を作る。
import type { Genome } from './ecosystem';
import { applyForm, archetype, evolveForm } from './bestiary';

type Rng = () => number;
type NumericGene = Exclude<{ [K in keyof Genome]-?: Genome[K] extends number ? K : never }[keyof Genome], 'form'>;

// 連続値の遺伝子と、その取りうる範囲。突然変異の幅は範囲に比例させる。
export const numericGenes: Record<Exclude<NumericGene, 'eyes' | 'legs' | 'wings'>, [number, number]> = {
  head: [0, 1], body: [0, 1], size: [.45, 1.1], eyeSize: [0, 1], legLength: [0, 1], tail: [.2, 1],
  horns: [0, 1], ears: [0, 1], fur: [0, 1], scales: [0, 1], shell: [0, 1], hue: [0, 1], pattern: [0, 1],
  glow: [0, 1], speed: [.5, 2], strength: [0, 1], cold: [0, 1], heat: [0, 1], aquatic: [0, 1],
  metabolism: [.5, 1.6], intelligence: [0, 1], curiosity: [0, 1], aggression: [0, 1], social: [0, 1],
  fertility: [0, 1], lifespan: [60, 260], immunity: [0, 1],
};
const keys = Object.keys(numericGenes) as (keyof typeof numericGenes)[];
const diets: Genome['diet'][] = ['plant', 'mixed', 'meat'];

function gaussian(rng: Rng) {
  const u = Math.max(1e-9, rng()), v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * v);
}

/** 初期設定「突然変異の発生率」(0〜100%) を、遺伝子1つあたりの変異確率へ変換する。 */
export function mutationChance(setting: number) {
  return .01 + Math.max(0, Math.min(100, setting)) / 100 * .5;
}

/**
 * 両親の遺伝子から子の遺伝子を作る。
 * 連続値は遺伝子ごとにどちらかの親から受け継ぎ（混ぜ合わせない）、わずかな揺らぎを加える。
 * 混ぜ合わせると集団の個体差が数世代で消えるため、個体差が残る受け継ぎ方にしている。
 * chance の確率で大きめの突然変異が起きる。腕は2本脚（直立）の体型で生じる。翼は体の小さい系統にまれに生える。
 */
export function inherit(a: Genome, b: Genome, rng: Rng, chance: number): { genes: Genome; mutations: number } {
  const child = { ...a } as Genome;
  let mutations = 0;
  for (const key of keys) {
    const [min, max] = numericGenes[key];
    const span = max - min;
    // 段階7より前の個体は免疫の遺伝子を持たないため、範囲の中央とみなす。
    let value = (rng() < .5 ? a[key] ?? (min + max) / 2 : b[key] ?? (min + max) / 2) + gaussian(rng) * span * .015;
    if (rng() < chance) { value += gaussian(rng) * span * .14; mutations++; }
    child[key] = key === 'hue' ? ((value % 1) + 1) % 1 : Math.max(min, Math.min(max, value));
  }
  child.eyes = rng() < .5 ? a.eyes : b.eyes;
  child.legs = rng() < .5 ? a.legs : b.legs;
  child.fins = rng() < .5 ? a.fins : b.fins;
  child.diet = rng() < .5 ? a.diet : b.diet;
  // 翼：体の小さい系統にまれに生える。翼のある親からは、わずかな揺らぎとともに受け継ぐ。
  child.wings = rng() < .5 ? a.wings ?? 0 : b.wings ?? 0;
  if (child.wings > 0) child.wings = Math.max(.3, Math.min(1, child.wings + gaussian(rng) * .03));
  const rare = chance * .15;
  if (rng() < rare) { child.eyes = child.eyes === 2 ? 4 : 2; mutations++; }
  // 脚の数：4本からは6本か2本（直立して前脚が腕になる）、6本と2本からは4本へ変わりうる。
  if (rng() < rare) { child.legs = child.legs === 4 ? (rng() < .5 ? 6 : 2) : 4; mutations++; }
  // ヒレ：水適応の高い個体にまれに生える。失うこともある。
  if (!child.fins && child.aquatic > .55 && rng() < rare) { child.fins = true; mutations++; }
  else if (child.fins && rng() < rare * .3) { child.fins = false; mutations++; }
  if (!child.wings && child.size < .8 && rng() < rare * .6) { child.wings = .55 + rng() * .4; mutations++; }
  else if (child.wings && rng() < rare * .3) { child.wings = 0; mutations++; }
  child.arms = child.legs === 2;
  if (rng() < rare * .5) {
    const i = diets.indexOf(child.diet);
    child.diet = diets[Math.max(0, Math.min(2, i + (rng() < .5 ? -1 : 1)))];
    mutations++;
  }
  // 図鑑の型（段階11）：型を持つ系統では、体のつくり（脚・ヒレ・翼・腕・食性）は型が決める。
  // まれに近い型へ移り（新しい種族になる）、数値の遺伝子は新しい型へ少しだけ寄る（親の種族と交配できる近さを保つ）。
  // 霊長類は人間へ向かう系統のため、型の変化が起きやすい。
  const inheritedForm = archetype(rng() < .5 ? a.form ?? b.form : b.form ?? a.form);
  if (inheritedForm) {
    let form = inheritedForm;
    const shift = inheritedForm.primate ? .1 + chance * .5 : rare;
    if (rng() < shift) { form = evolveForm(inheritedForm, child.intelligence, rng); mutations++; }
    applyForm(child, form, form === inheritedForm ? 0 : .2);
  }
  return { genes: child, mutations };
}

/** 2個体の遺伝的な違い（0〜1）。繁殖相手の相性判定と、将来の種族分岐の判定に使う。 */
export function geneticDistance(a: Genome, b: Genome) {
  let sum = 0;
  for (const key of keys) {
    const [min, max] = numericGenes[key];
    const mid = (min + max) / 2;
    let d = Math.abs((a[key] ?? mid) - (b[key] ?? mid)) / (max - min);
    if (key === 'hue') d = Math.min(d, 1 - d) * 2;
    sum += d;
  }
  return sum / keys.length + (a.diet === b.diet ? 0 : .5);
}

/** 集団の遺伝子平均。開発ログやテストで世代ごとの変化を確かめるために使う。 */
export function averageGenes(list: Genome[]) {
  const out = {} as Record<keyof typeof numericGenes, number>;
  for (const key of keys) out[key] = list.length ? list.reduce((s, g) => s + g[key], 0) / list.length : 0;
  return out;
}
