// 種族の判定と命名。体の基本形（食性・脚の数・ヒレ）が同じ系統を一つの種族とみなす。
// Three.js・DOM・IndexedDBに依存しない純粋な関数。
import type { Creature, Genome } from './ecosystem';
import { numericGenes } from './genetics';
import { archetype } from './bestiary';

export type Species = {
  id: number;
  /** 体の基本形の組み合わせ（例：plant-4-0）。 */
  key: string;
  name: string;
  /** 誕生した時刻（シミュレーション秒）。 */
  born: number;
  /** 祖先の種族ID。初期の種族は null。 */
  ancestor: number | null;
  /** 最も多かったときの個体数。 */
  peak: number;
  /** 絶滅した時刻。生きている種族は undefined。 */
  extinct?: number;
  /** 道具の使い方を見つけた時刻。まだなら undefined。 */
  tools?: number;
  /** 木と石で武器を作るようになった時刻（段階10）。 */
  weapons?: number;
  /** 火で肉を焼いて食べるようになった時刻（段階10）。 */
  cooking?: number;
  /** 島の外からやってきた時刻（祖先のいない新しい種族、段階11）。 */
  arrived?: number;
  /** 病気が流行中か。 */
  epidemic?: boolean;
};

/** 種の分岐とみなす、2つの集団の平均の遺伝的距離。 */
export const SPECIATION = .19;

/**
 * 個体を遺伝子と住む場所の近さで2つの集団に分ける（2平均法）。多いほう・少ないほうの順に返す。
 * 場所は遺伝子より軽く数え、離れて暮らす集団ほど分かれやすい。
 */
export function twoGroups(members: Creature[], half: number): [Creature[], Creature[]] | undefined {
  if (members.length < 4) return undefined;
  const keys = Object.keys(numericGenes) as (keyof typeof numericGenes)[];
  const vec = (c: Creature) => [
    ...keys.map(k => { const [min, max] = numericGenes[k]; return ((c.genes[k] ?? (min + max) / 2) - min) / (max - min); }),
    c.x / half * 1.5, c.z / half * 1.5,
  ];
  const points = members.map(vec);
  const dist = (a: number[], b: number[]) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
  // 初期の中心：最初の個体から最も遠い個体と、そこから最も遠い個体。
  let a = points.reduce((best, p) => dist(p, points[0]) > dist(best, points[0]) ? p : best, points[0]);
  let b = points.reduce((best, p) => dist(p, a) > dist(best, a) ? p : best, points[0]);
  let side: boolean[] = [];
  for (let iter = 0; iter < 8; iter++) {
    side = points.map(p => dist(p, a) <= dist(p, b));
    const mean = (flag: boolean) => {
      const group = points.filter((_, i) => side[i] === flag);
      return group.length ? group[0].map((_, j) => group.reduce((s, p) => s + p[j], 0) / group.length) : (flag ? a : b);
    };
    a = mean(true); b = mean(false);
  }
  const first = members.filter((_, i) => side[i]), second = members.filter((_, i) => !side[i]);
  if (!first.length || !second.length) return undefined;
  return first.length >= second.length ? [first, second] : [second, first];
}

/** 体の基本形の組み合わせ。翼で飛べる系統には末尾に -w が付く（段階8より前の種族と同じ書式を保つため）。 */
export const speciesKey = (g: Genome) => `${g.diet}-${g.legs}-${g.fins ? 1 : 0}${(g.wings ?? 0) > .5 ? '-w' : ''}${g.form !== undefined ? `-f${g.form}` : ''}`;

const dietNames = { plant: '草食', mixed: '雑食', meat: '肉食' } as const;
/** 種族の体の特徴を短く表す（例：2本脚・草食・ヒレ）。 */
export function describe(key: string) {
  const [diet, legs, fins, ...rest] = key.split('-');
  const wings = rest.includes('w'), form = archetype(formOf(key));
  return [form ? `${form.name}のなかま` : '', legs === '0' ? '脚なし' : `${legs}本脚`, dietNames[diet as keyof typeof dietNames] ?? diet, fins === '1' ? 'ヒレ' : '', wings ? '翼' : ''].filter(Boolean).join('・');
}
/** 種族の体の基本形から、図鑑の型の番号を取り出す（段階11より前の種族は undefined）。 */
export function formOf(key: string) {
  const part = key.split('-').find(p => /^f\d+$/.test(p));
  return part ? Number(part.slice(1)) : undefined;
}

const first = ['ル', 'モ', 'ピ', 'ナ', 'コ', 'リ', 'ス', 'テ', 'ア', 'ノ', 'ク', 'ミ', 'ハ', 'ト', 'ユ', 'ソ'];
const middle = ['ピ', 'ナ', 'ム', 'ロ', 'キ', 'ポ', 'ラ', 'メ', 'ツ', 'レ', 'ヌ', 'フ'];
const last = ['ン', 'ル', 'ナ', 'ゴ', 'ミ', 'ロ', 'ス', 'ア', 'リ', 'ト', 'ポ', 'カ'];
/** 種族IDとシードから決まる名前（同じ世界なら再読み込みしても同じ）。 */
export function speciesName(id: number, seed: number) {
  let n = (Math.imul(id + 1, 0x9e3779b1) ^ seed) >>> 0;
  const take = (list: string[]) => { const v = list[n % list.length]; n = Math.floor(n / list.length) ^ (n >>> 7); return v; };
  return take(first) + take(middle) + take(last);
}

/** 個体の名前（群れのリーダーなど、段階12）。種族名と同じ音の組み合わせから、個体のIDで決める。 */
export const personName = (id: number, seed: number) => speciesName(id * 31 + 7, (seed ^ 0x5bd1e995) >>> 0);
