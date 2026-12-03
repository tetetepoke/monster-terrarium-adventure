// 生き物図鑑（段階11）：100種類の体の型。
// 個体は遺伝子 form に型の番号を持ち、型が体のつくり（脚の数・ヒレ・翼・腕・食性）と見た目を決める。
// 突然変異でまれに近い型へ移り（新しい種族になる）、霊長類はサル → 類人猿 → 原人 → 初期人類 → 人類 → 文明人へと進化しうる。
// Three.js・DOM・IndexedDB に依存しない純粋なデータと関数。
import type { Genome } from './ecosystem';
type Rng = () => number;

/** 体の組み立て方。 */
export type Mode = 'quad' | 'biped' | 'bird' | 'lizard' | 'dino' | 'frog' | 'serpent' | 'fish' | 'insect' | 'spider' | 'tentacle' | 'blob';
export type Family = 'mammal' | 'primate' | 'bird' | 'reptile' | 'amphibian' | 'serpent' | 'fish' | 'insect' | 'arachnid' | 'mollusk' | 'myth';
export type Look = {
  /** 胴体の幅・高さ・奥行き（倍率）。 */
  body?: [number, number, number];
  /** 頭の大きさ（倍率）・鼻先の長さ（0〜1）。 */
  head?: number; snout?: number;
  neck?: number;
  ears?: 'none' | 'round' | 'point' | 'long' | 'fan';
  horns?: 'none' | 'antler' | 'nose' | 'twin' | 'curl' | 'antenna' | 'tusk' | 'trunk' | 'crest' | 'unicorn' | 'mandible';
  beak?: 'short' | 'long' | 'hook' | 'flat';
  tail?: 'none' | 'thin' | 'tuft' | 'bushy' | 'short' | 'fan' | 'fish' | 'long' | 'sting' | 'club' | 'curl';
  shell?: 'none' | 'dome' | 'beetle' | 'spiral' | 'plates' | 'spines';
  wingStyle?: 'feather' | 'membrane' | 'insect' | 'butterfly';
  mane?: boolean; hump?: boolean; whiskers?: boolean; claws?: boolean; crest?: boolean; hair?: boolean;
  /** 脚の長さ・太さ（倍率）。 */
  leg?: number; legWidth?: number;
  /** 毛色（16進）と模様の色。個体の色相の遺伝子と混ざる。 */
  color: number; accent?: number;
  /** 縞（stripes）か斑点（spots）。 */
  marks?: 'stripes' | 'spots' | 'none';
  /** 触手の数（タコ・クラゲ）。 */
  tentacles?: number;
  /** 服：毛皮・上着・色のある衣（人間への系統）。 */
  clothes?: 'pelt' | 'tunic' | 'robe';
};
export type Archetype = {
  id: number; name: string; emoji: string; family: Family; mode: Mode;
  diet: Genome['diet']; legs: Genome['legs']; fins: boolean; wings: boolean; arms: boolean;
  /** 見た目の大きさ（遺伝子の体の大きさに掛ける）と、必要な食べ物の量。 */
  scale: number; demand: number;
  /** 遺伝子の初期値（この型の系統が寄っていく値）。 */
  genes: Partial<Record<'size' | 'speed' | 'strength' | 'aquatic' | 'cold' | 'heat' | 'intelligence' | 'social' | 'aggression' | 'fur' | 'scales' | 'shell' | 'horns' | 'ears' | 'tail' | 'legLength' | 'glow' | 'lifespan' | 'curiosity', number>>;
  /** 最初から暮らしていやすい環境（world.ts の biomes の番号）。 */
  homes: number[];
  look: Look;
  /** 人間への系統の段階（1サル〜6文明人）。 */
  primate?: number;
};

// 環境の番号：0森林 1海洋 2砂漠 3氷雪 4火山 5熱帯雨林 6草原 7湿地 8地底世界 9幻想世界
type Spec = Omit<Archetype, 'id' | 'fins' | 'wings' | 'arms' | 'demand'> & { fins?: boolean; wings?: boolean; arms?: boolean; demand?: number };
const S = (spec: Spec): Spec => spec;
const specs: Spec[] = [
  // ---- 哺乳類（4本脚） ----
  S({ name: 'ライオン', emoji: '🦁', family: 'mammal', mode: 'quad', diet: 'meat', legs: 4, scale: 1, homes: [6, 2], genes: { strength: .8, aggression: .8, fur: .6 }, look: { color: 0xba7c3e, mane: true, tail: 'tuft', ears: 'round', snout: .4 } }),
  S({ name: 'トラ', emoji: '🐯', family: 'mammal', mode: 'quad', diet: 'meat', legs: 4, scale: 1.05, homes: [5, 0], genes: { strength: .85, aggression: .8 }, look: { color: 0xd98a2b, accent: 0x2a1d14, marks: 'stripes', tail: 'thin', ears: 'round', snout: .4 } }),
  S({ name: 'ヒョウ', emoji: '🐆', family: 'mammal', mode: 'quad', diet: 'meat', legs: 4, scale: .9, homes: [6, 5], genes: { speed: 1.8, aggression: .7 }, look: { color: 0xd8b36a, accent: 0x3a2a18, marks: 'spots', tail: 'thin', ears: 'round', leg: 1.15, body: [.85, .9, 1.1] } }),
  S({ name: 'オオカミ', emoji: '🐺', family: 'mammal', mode: 'quad', diet: 'meat', legs: 4, scale: .85, homes: [0, 3], genes: { social: .9, aggression: .7, cold: .7 }, look: { color: 0x7d7f86, accent: 0xd9d6cc, tail: 'bushy', ears: 'point', snout: .7 } }),
  S({ name: 'キツネ', emoji: '🦊', family: 'mammal', mode: 'quad', diet: 'mixed', legs: 4, scale: .6, homes: [0, 6, 3], genes: { curiosity: .8, intelligence: .5 }, look: { color: 0xd8692a, accent: 0xf3e7d4, tail: 'bushy', ears: 'point', snout: .75, body: [.85, .85, 1] } }),
  S({ name: 'クマ', emoji: '🐻', family: 'mammal', mode: 'quad', diet: 'mixed', legs: 4, scale: 1.35, homes: [0, 3], genes: { strength: .95, cold: .7, size: 1 }, look: { color: 0x6b4630, tail: 'short', ears: 'round', snout: .45, body: [1.25, 1.15, 1.05], legWidth: 1.4, leg: .85 } }),
  S({ name: 'シロクマ', emoji: '🐻‍❄️', family: 'mammal', mode: 'quad', diet: 'meat', legs: 4, scale: 1.4, homes: [3, 1], genes: { strength: .95, cold: .95, aquatic: .6 }, look: { color: 0xeeeae0, tail: 'short', ears: 'round', snout: .55, body: [1.2, 1.1, 1.15], legWidth: 1.4, leg: .85 } }),
  S({ name: 'パンダ', emoji: '🐼', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: 1.2, homes: [5, 0], genes: { aggression: .1, social: .3 }, look: { color: 0xf1efe8, accent: 0x1d1d1f, marks: 'spots', tail: 'short', ears: 'round', snout: .3, body: [1.2, 1.15, 1], legWidth: 1.4, leg: .8 } }),
  S({ name: 'シカ', emoji: '🦌', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: .85, demand: .9, homes: [0, 6], genes: { speed: 1.6 }, look: { color: 0x9d754c, horns: 'antler', ears: 'long', tail: 'short', neck: .55, leg: 1.27, marks: 'spots', accent: 0xf2e6cf } }),
  S({ name: 'ヘラジカ', emoji: '🫎', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: 1.35, homes: [3, 0, 7], genes: { cold: .8, strength: .7 }, look: { color: 0x5d4330, horns: 'antler', ears: 'long', tail: 'short', neck: .45, leg: 1.3, snout: .6 } }),
  S({ name: 'ウマ', emoji: '🐎', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: 1.25, homes: [6], genes: { speed: 1.9, social: .8 }, look: { color: 0x8a5a36, mane: true, ears: 'point', tail: 'tuft', neck: .7, leg: 1.35, snout: .8, body: [.9, 1, 1.15] } }),
  S({ name: 'シマウマ', emoji: '🦓', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: 1.15, homes: [6, 2], genes: { speed: 1.8, social: .9 }, look: { color: 0xf1f0ea, accent: 0x1c1c1c, marks: 'stripes', mane: true, ears: 'point', tail: 'tuft', neck: .65, leg: 1.3, snout: .8 } }),
  S({ name: 'キリン', emoji: '🦒', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: 1.55, demand: 1.2, homes: [6], genes: { size: 1 }, look: { color: 0xe0b45b, accent: 0x8a5a2b, marks: 'spots', ears: 'point', horns: 'twin', tail: 'tuft', neck: 1.6, leg: 1.6, snout: .6, body: [.85, .9, .95] } }),
  S({ name: 'ゾウ', emoji: '🐘', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: 1.7, demand: 1.4, homes: [6, 5], genes: { strength: 1, intelligence: .65, social: .8, lifespan: 250 }, look: { color: 0x8d8f93, ears: 'fan', horns: 'trunk', tail: 'thin', body: [1.35, 1.3, 1.2], legWidth: 1.8, leg: 1.1 } }),
  S({ name: 'サイ', emoji: '🦏', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: 1.5, demand: 1.25, homes: [6, 2], genes: { strength: .95, aggression: .5 }, look: { color: 0x8c8a86, horns: 'nose', ears: 'point', tail: 'thin', body: [1.3, 1.15, 1.25], legWidth: 1.6, leg: .85, snout: .6 } }),
  S({ name: 'カバ', emoji: '🦛', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: 1.45, demand: 1.2, homes: [7, 1], genes: { aquatic: .85, strength: .9 }, look: { color: 0x8a7b88, ears: 'round', tail: 'short', body: [1.4, 1.1, 1.25], legWidth: 1.7, leg: .65, snout: .5, head: 1.25 } }),
  S({ name: 'バイソン', emoji: '🦬', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: 1.4, demand: 1.15, homes: [6, 3], genes: { strength: .9, social: .8, cold: .6 }, look: { color: 0x4d3426, horns: 'twin', hump: true, mane: true, ears: 'round', tail: 'tuft', legWidth: 1.4 } }),
  S({ name: 'ヒツジ', emoji: '🐑', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: .8, homes: [6, 3], genes: { social: .9, fur: 1, cold: .7 }, look: { color: 0xf0ebdf, accent: 0x2b2722, horns: 'curl', ears: 'point', tail: 'short', body: [1.2, 1.15, 1] } }),
  S({ name: 'ラクダ', emoji: '🐫', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: 1.35, homes: [2], genes: { heat: .95 }, look: { color: 0xc89b62, hump: true, ears: 'round', tail: 'tuft', neck: 1, leg: 1.45, snout: .7 } }),
  S({ name: 'イノシシ', emoji: '🐗', family: 'mammal', mode: 'quad', diet: 'mixed', legs: 4, scale: .9, homes: [0, 5], genes: { strength: .7, aggression: .5 }, look: { color: 0x5b4636, horns: 'tusk', ears: 'point', tail: 'thin', snout: .65, leg: .8, mane: true } }),
  S({ name: 'ウサギ', emoji: '🐇', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: .45, demand: .6, homes: [6, 0, 3], genes: { speed: 1.7 } as Archetype['genes'], look: { color: 0xd8c8b0, ears: 'long', tail: 'short', snout: .2, leg: .75, body: [.95, 1, .9] } }),
  S({ name: 'リス', emoji: '🐿️', family: 'mammal', mode: 'quad', diet: 'plant', legs: 4, scale: .38, demand: .55, homes: [0, 5], genes: { speed: 1.6, curiosity: .8 }, look: { color: 0xa8653a, ears: 'point', tail: 'curl', snout: .3, leg: .7 } }),
  S({ name: 'ハリネズミ', emoji: '🦔', family: 'mammal', mode: 'quad', diet: 'mixed', legs: 4, scale: .4, demand: .55, homes: [0, 6], genes: { shell: .6 }, look: { color: 0x8a7a66, shell: 'spines', ears: 'round', tail: 'none', snout: .55, leg: .5 } }),
  S({ name: 'アルマジロ', emoji: '🦫', family: 'mammal', mode: 'quad', diet: 'mixed', legs: 4, scale: .55, demand: .65, homes: [2, 8], genes: { shell: .9, heat: .7 }, look: { color: 0x9b8b78, shell: 'plates', ears: 'point', tail: 'thin', snout: .65, leg: .5 } }),
  S({ name: 'モグラ', emoji: '🐀', family: 'mammal', mode: 'quad', diet: 'mixed', legs: 4, scale: .4, demand: .55, homes: [8, 6], genes: { strength: .7, eyeSize: 0 } as Archetype['genes'], look: { color: 0x3b3433, ears: 'none', tail: 'short', snout: .6, leg: .45, claws: true } }),
  S({ name: 'カワウソ', emoji: '🦦', family: 'mammal', mode: 'quad', diet: 'meat', legs: 4, scale: .6, homes: [7, 1], genes: { aquatic: .9, curiosity: .8 }, look: { color: 0x6d4b33, accent: 0xd8c3a5, ears: 'round', tail: 'long', snout: .35, leg: .55, whiskers: true, body: [.85, .85, 1.25] } }),
  S({ name: 'アライグマ', emoji: '🦝', family: 'mammal', mode: 'quad', diet: 'mixed', legs: 4, scale: .55, homes: [0, 7], genes: { intelligence: .55, curiosity: .9 }, look: { color: 0x8a8580, accent: 0x2a2624, marks: 'stripes', ears: 'point', tail: 'bushy', snout: .5, leg: .7 } }),
  S({ name: 'コウモリ', emoji: '🦇', family: 'mammal', mode: 'quad', diet: 'mixed', legs: 4, wings: true, scale: .4, demand: .5, homes: [8, 5, 4], genes: { size: .5 }, look: { color: 0x3c3238, wingStyle: 'membrane', ears: 'point', tail: 'none', snout: .2, leg: .4 } }),
  // ---- 霊長類（人間への系統） ----
  S({ name: 'リスザル', emoji: '🐒', family: 'primate', mode: 'biped', diet: 'mixed', legs: 2, scale: .55, demand: .65, primate: 1, homes: [5, 0], genes: { intelligence: .5, social: .85, curiosity: .85, size: .6 }, look: { color: 0xc99a5a, accent: 0xf2dfc0, ears: 'round', tail: 'curl', snout: .25, hair: true } }),
  S({ name: 'テナガザル', emoji: '🐒', family: 'primate', mode: 'biped', diet: 'mixed', legs: 2, scale: .75, primate: 2, homes: [5], genes: { intelligence: .62, social: .85 }, look: { color: 0x3d322b, accent: 0xd9c9b4, ears: 'round', tail: 'none', snout: .25, hair: true } }),
  S({ name: 'チンパンジー', emoji: '🐵', family: 'primate', mode: 'biped', diet: 'mixed', legs: 2, scale: .95, primate: 2, homes: [5, 0], genes: { intelligence: .72, social: .9, strength: .7 }, look: { color: 0x2c2420, accent: 0xc9a98a, ears: 'round', tail: 'none', snout: .35, hair: true } }),
  S({ name: 'ゴリラ', emoji: '🦍', family: 'primate', mode: 'biped', diet: 'plant', legs: 2, scale: 1.3, demand: 1.15, primate: 2, homes: [5], genes: { intelligence: .7, strength: 1, social: .8 }, look: { color: 0x26221f, accent: 0x5a5550, ears: 'round', tail: 'none', snout: .3, body: [1.3, 1.2, 1.1], hair: true } }),
  S({ name: '原人', emoji: '🧔', family: 'primate', mode: 'biped', diet: 'mixed', legs: 2, scale: 1, primate: 3, homes: [], genes: { intelligence: .8, social: .9, curiosity: .85, fur: .6 }, look: { color: 0x7a5236, accent: 0x3a2a20, ears: 'round', tail: 'none', snout: .15, hair: true } }),
  S({ name: '初期人類', emoji: '🧔', family: 'primate', mode: 'biped', diet: 'mixed', legs: 2, scale: 1, primate: 4, homes: [], genes: { intelligence: .87, social: .92, curiosity: .9, fur: .35 }, look: { color: 0xa8714a, accent: 0x7a5a3a, ears: 'round', tail: 'none', snout: .06, hair: true, clothes: 'pelt' } }),
  S({ name: '人類', emoji: '🧑', family: 'primate', mode: 'biped', diet: 'mixed', legs: 2, scale: 1, primate: 5, homes: [], genes: { intelligence: .92, social: .95, curiosity: .95, fur: .15, lifespan: 230 }, look: { color: 0xc8956c, accent: 0xb8a070, ears: 'round', tail: 'none', snout: 0, hair: true, clothes: 'tunic' } }),
  S({ name: '文明人', emoji: '🧑', family: 'primate', mode: 'biped', diet: 'mixed', legs: 2, scale: 1, primate: 6, homes: [], genes: { intelligence: .97, social: .97, curiosity: .95, fur: .05, lifespan: 250 }, look: { color: 0xd6a57c, accent: 0x3a6aa8, ears: 'round', tail: 'none', snout: 0, hair: true, clothes: 'robe' } }),
  // ---- 鳥 ----
  S({ name: 'スズメ', emoji: '🐦', family: 'bird', mode: 'bird', diet: 'plant', legs: 2, wings: true, scale: .4, demand: .5, homes: [0, 6], genes: { size: .5, social: .8 }, look: { color: 0x9a6b44, accent: 0xe8d8c0, beak: 'short', tail: 'fan', wingStyle: 'feather' } }),
  S({ name: 'ハト', emoji: '🕊️', family: 'bird', mode: 'bird', diet: 'plant', legs: 2, wings: true, scale: .5, demand: .55, homes: [6, 0], genes: { size: .55, social: .9 }, look: { color: 0x8f97a3, accent: 0x5e7c6a, beak: 'short', tail: 'fan', wingStyle: 'feather' } }),
  S({ name: 'カラス', emoji: '🐦‍⬛', family: 'bird', mode: 'bird', diet: 'mixed', legs: 2, wings: true, scale: .55, demand: .6, homes: [0, 6, 3], genes: { size: .6, intelligence: .7, curiosity: .9 }, look: { color: 0x1d1f26, beak: 'long', tail: 'fan', wingStyle: 'feather' } }),
  S({ name: 'フクロウ', emoji: '🦉', family: 'bird', mode: 'bird', diet: 'meat', legs: 2, wings: true, scale: .55, demand: .6, homes: [0, 3], genes: { size: .6, intelligence: .6 }, look: { color: 0x8a6d4e, accent: 0xe9dcc4, beak: 'hook', tail: 'short', ears: 'point', head: 1.35, wingStyle: 'feather', marks: 'spots' } }),
  S({ name: 'ワシ', emoji: '🦅', family: 'bird', mode: 'bird', diet: 'meat', legs: 2, wings: true, scale: .75, homes: [3, 6, 4], genes: { size: .75, strength: .7, aggression: .8 }, look: { color: 0x5a3f2a, accent: 0xf1ede4, beak: 'hook', tail: 'fan', wingStyle: 'feather' } }),
  S({ name: 'ペンギン', emoji: '🐧', family: 'bird', mode: 'bird', diet: 'meat', legs: 2, fins: true, scale: .7, homes: [3, 1], genes: { aquatic: .95, cold: 1, social: .95 }, look: { color: 0x22252b, accent: 0xf3f2ee, beak: 'long', tail: 'short', leg: .5, body: [1.1, 1.2, 1] } }),
  S({ name: 'ダチョウ', emoji: '🐦', family: 'bird', mode: 'bird', diet: 'plant', legs: 2, scale: 1.4, demand: 1.1, homes: [2, 6], genes: { speed: 2, size: 1 }, look: { color: 0x3a302c, accent: 0xe8ddd0, beak: 'flat', tail: 'bushy', neck: 1.5, leg: 1.8 } }),
  S({ name: 'ツル', emoji: '🦢', family: 'bird', mode: 'bird', diet: 'mixed', legs: 2, wings: true, scale: .85, homes: [7, 3], genes: { aquatic: .6 }, look: { color: 0xf2f1ec, accent: 0xc0242a, beak: 'long', tail: 'short', neck: 1.3, leg: 1.7, wingStyle: 'feather', crest: true } }),
  S({ name: 'フラミンゴ', emoji: '🦩', family: 'bird', mode: 'bird', diet: 'plant', legs: 2, wings: true, scale: .85, homes: [7, 1], genes: { aquatic: .7, social: .95 }, look: { color: 0xf08aa0, beak: 'hook', tail: 'short', neck: 1.4, leg: 1.9, wingStyle: 'feather' } }),
  S({ name: 'アヒル', emoji: '🦆', family: 'bird', mode: 'bird', diet: 'mixed', legs: 2, wings: true, fins: true, scale: .55, demand: .6, homes: [7, 1, 0], genes: { aquatic: .85, size: .6 }, look: { color: 0xf1e7c8, accent: 0x2f6b4b, beak: 'flat', tail: 'short', leg: .55, wingStyle: 'feather' } }),
  S({ name: 'オウム', emoji: '🦜', family: 'bird', mode: 'bird', diet: 'plant', legs: 2, wings: true, scale: .5, demand: .55, homes: [5], genes: { intelligence: .7, social: .9, size: .55 }, look: { color: 0x2fae4a, accent: 0xe8382d, beak: 'hook', tail: 'long', wingStyle: 'feather', crest: true } }),
  S({ name: 'クジャク', emoji: '🦚', family: 'bird', mode: 'bird', diet: 'mixed', legs: 2, scale: .9, homes: [5, 9], genes: { glow: .4 }, look: { color: 0x1f5fa8, accent: 0x2fa36b, beak: 'short', tail: 'fan', crest: true, neck: .9, marks: 'spots' } }),
  S({ name: 'キツツキ', emoji: '🐦', family: 'bird', mode: 'bird', diet: 'mixed', legs: 2, wings: true, scale: .45, demand: .5, homes: [0, 5], genes: { size: .5 }, look: { color: 0x2b2b2e, accent: 0xd8322a, beak: 'long', tail: 'fan', wingStyle: 'feather', crest: true, marks: 'spots' } }),
  // ---- 爬虫類 ----
  S({ name: 'トカゲ', emoji: '🦎', family: 'reptile', mode: 'lizard', diet: 'mixed', legs: 4, scale: .5, demand: .55, homes: [2, 5, 4], genes: { scales: .9, heat: .8 }, look: { color: 0x6f9a3e, tail: 'long', snout: .5, leg: .5, marks: 'stripes', accent: 0xd8d07a } }),
  S({ name: 'イグアナ', emoji: '🦎', family: 'reptile', mode: 'lizard', diet: 'plant', legs: 4, scale: .75, homes: [5, 2], genes: { scales: 1, heat: .8 }, look: { color: 0x4f8a49, tail: 'long', snout: .45, leg: .55, crest: true, shell: 'spines' } }),
  S({ name: 'カメレオン', emoji: '🦎', family: 'reptile', mode: 'lizard', diet: 'meat', legs: 4, scale: .5, demand: .55, homes: [5], genes: { scales: .8 }, look: { color: 0x58b452, accent: 0xe0c33c, tail: 'curl', snout: .3, leg: .7, crest: true, head: 1.2 } }),
  S({ name: 'ワニ', emoji: '🐊', family: 'reptile', mode: 'lizard', diet: 'meat', legs: 4, scale: 1.4, demand: 1.2, homes: [7, 5], genes: { aquatic: .9, strength: .95, aggression: .8, scales: 1 }, look: { color: 0x4a5a3a, tail: 'long', snout: 1, leg: .45, shell: 'spines', body: [1.1, .75, 1.4] } }),
  S({ name: 'カメ', emoji: '🐢', family: 'reptile', mode: 'lizard', diet: 'plant', legs: 4, scale: .7, demand: .65, homes: [7, 1, 6], genes: { shell: 1, speed: .55, aquatic: .7, lifespan: 260 }, look: { color: 0x6c7c4a, shell: 'dome', tail: 'short', snout: .3, leg: .45 } }),
  S({ name: 'ステゴサウルス', emoji: '🦕', family: 'reptile', mode: 'lizard', diet: 'plant', legs: 4, scale: 1.55, demand: 1.3, homes: [9, 4], genes: { strength: .8, scales: .9 }, look: { color: 0x7a8a4a, accent: 0xc0603a, shell: 'plates', tail: 'club', snout: .4, leg: .9, body: [1.2, 1.15, 1.3] } }),
  S({ name: 'トリケラトプス', emoji: '🦕', family: 'reptile', mode: 'lizard', diet: 'plant', legs: 4, scale: 1.55, demand: 1.3, homes: [9, 4, 6], genes: { strength: .9, horns: 1 }, look: { color: 0x8a7a5a, horns: 'twin', crest: true, tail: 'long', snout: .5, leg: .9, head: 1.3, body: [1.25, 1.1, 1.25] } }),
  S({ name: 'ティラノサウルス', emoji: '🦖', family: 'reptile', mode: 'dino', diet: 'meat', legs: 2, arms: false, scale: 1.6, demand: 1.35, homes: [9, 4], genes: { strength: 1, aggression: .95, scales: .9 }, look: { color: 0x5f6b3a, tail: 'long', snout: .8, head: 1.4, leg: 1.2 } }),
  S({ name: 'ラプトル', emoji: '🦖', family: 'reptile', mode: 'dino', diet: 'meat', legs: 2, arms: false, scale: .85, homes: [9, 2], genes: { speed: 1.9, aggression: .85, intelligence: .55, social: .8 }, look: { color: 0x9a7a4a, accent: 0x4a3a2a, marks: 'stripes', tail: 'long', snout: .7, leg: 1.1, claws: true } }),
  S({ name: 'ドラゴン', emoji: '🐉', family: 'myth', mode: 'lizard', diet: 'meat', legs: 4, wings: true, scale: 1.5, demand: 1.3, homes: [9, 4], genes: { strength: 1, glow: .6, heat: .95, intelligence: .7, size: .84 }, look: { color: 0xa83a2e, accent: 0xe6b84a, wingStyle: 'membrane', horns: 'twin', tail: 'long', snout: .7, leg: .8, shell: 'spines' } }),
  // ---- 両生類 ----
  S({ name: 'カエル', emoji: '🐸', family: 'amphibian', mode: 'frog', diet: 'meat', legs: 4, scale: .45, demand: .5, homes: [7, 5], genes: { aquatic: .8 } as Archetype['genes'], look: { color: 0x5aa33e, accent: 0xe6e08a, head: 1.2, tail: 'none', marks: 'spots' } }),
  S({ name: 'イモリ', emoji: '🦎', family: 'amphibian', mode: 'lizard', diet: 'meat', legs: 4, scale: .4, demand: .5, homes: [7, 0], genes: { aquatic: .85 }, look: { color: 0x3b3a34, accent: 0xe0562a, tail: 'long', snout: .3, leg: .4 } }),
  S({ name: 'ウーパールーパー', emoji: '🦎', family: 'amphibian', mode: 'lizard', diet: 'meat', legs: 4, fins: true, scale: .45, demand: .5, homes: [7, 1], genes: { aquatic: 1 }, look: { color: 0xf3b8c6, accent: 0xd8507a, tail: 'fish', snout: .2, leg: .35, crest: true, head: 1.25 } }),
  // ---- ヘビ・ミミズ・貝のなかま（脚なし） ----
  S({ name: 'ヘビ', emoji: '🐍', family: 'serpent', mode: 'serpent', diet: 'meat', legs: 0, scale: .7, demand: .6, homes: [5, 2, 0], genes: { scales: 1, aggression: .6 }, look: { color: 0x5f8a3a, accent: 0xd8c86a, marks: 'stripes' } }),
  S({ name: 'ニシキヘビ', emoji: '🐍', family: 'serpent', mode: 'serpent', diet: 'meat', legs: 0, scale: 1.1, demand: .95, homes: [5, 7], genes: { strength: .9, scales: 1 }, look: { color: 0x8a6a3a, accent: 0x3a2a1a, marks: 'spots', body: [1.3, 1.3, 1.2] } }),
  S({ name: 'ミミズ', emoji: '🪱', family: 'serpent', mode: 'serpent', diet: 'plant', legs: 0, scale: .35, demand: .4, homes: [8, 0, 6], genes: {}, look: { color: 0xc77a7a, head: .7, body: [.7, .7, .8] } }),
  S({ name: 'カタツムリ', emoji: '🐌', family: 'mollusk', mode: 'serpent', diet: 'plant', legs: 0, scale: .4, demand: .45, homes: [7, 0, 5], genes: { shell: 1, speed: .5 }, look: { color: 0xc9b38a, accent: 0x8a5a3a, shell: 'spiral', horns: 'antenna', body: [.9, .8, .7] } }),
  S({ name: 'ウナギ', emoji: '🐍', family: 'fish', mode: 'serpent', diet: 'meat', legs: 0, fins: true, scale: .7, demand: .6, homes: [1, 7], genes: { aquatic: 1 }, look: { color: 0x3b4a4a, accent: 0xc8c8a0, tail: 'fish' } }),
  // ---- 魚 ----
  S({ name: 'キンギョ', emoji: '🐠', family: 'fish', mode: 'fish', diet: 'plant', legs: 0, fins: true, scale: .4, demand: .45, homes: [7, 1], genes: { aquatic: 1, size: .5 }, look: { color: 0xe8552a, accent: 0xf3e3c3, tail: 'fan', body: [1.1, 1.1, .85] } }),
  S({ name: 'コイ', emoji: '🐟', family: 'fish', mode: 'fish', diet: 'plant', legs: 0, fins: true, scale: .7, demand: .65, homes: [7, 1, 0], genes: { aquatic: 1, lifespan: 250 }, look: { color: 0xf1ede4, accent: 0xd8442a, marks: 'spots', tail: 'fish', whiskers: true } }),
  S({ name: 'ナマズ', emoji: '🐟', family: 'fish', mode: 'fish', diet: 'mixed', legs: 0, fins: true, scale: .8, homes: [7, 8], genes: { aquatic: 1 }, look: { color: 0x5a5448, tail: 'fish', whiskers: true, head: 1.3, body: [1.15, .85, 1.1] } }),
  S({ name: 'フグ', emoji: '🐡', family: 'fish', mode: 'fish', diet: 'mixed', legs: 0, fins: true, scale: .45, demand: .5, homes: [1], genes: { aquatic: 1, shell: .5 }, look: { color: 0xd8c27a, accent: 0x3a3a2a, marks: 'spots', shell: 'spines', tail: 'short', body: [1.45, 1.4, 1] } }),
  S({ name: 'エイ', emoji: '🐟', family: 'fish', mode: 'fish', diet: 'meat', legs: 0, fins: true, scale: .9, homes: [1], genes: { aquatic: 1 }, look: { color: 0x6b7a84, accent: 0xe8ece8, tail: 'thin', body: [2.2, .35, 1.2] } }),
  S({ name: 'サメ', emoji: '🦈', family: 'fish', mode: 'fish', diet: 'meat', legs: 0, fins: true, scale: 1.4, demand: 1.2, homes: [1], genes: { aquatic: 1, aggression: .9, strength: .9, speed: 1.8 }, look: { color: 0x7b8a96, accent: 0xeef0f0, tail: 'fish', snout: .6, crest: true, body: [.9, .9, 1.5] } }),
  S({ name: 'マグロ', emoji: '🐟', family: 'fish', mode: 'fish', diet: 'meat', legs: 0, fins: true, scale: 1.05, demand: .95, homes: [1], genes: { aquatic: 1, speed: 2, social: .9 }, look: { color: 0x2a3f6a, accent: 0xc8d0d8, tail: 'fish', body: [1, 1.05, 1.35] } }),
  S({ name: 'タツノオトシゴ', emoji: '🐟', family: 'fish', mode: 'fish', diet: 'meat', legs: 0, fins: true, scale: .35, demand: .4, homes: [1], genes: { aquatic: 1, speed: .55 }, look: { color: 0xe0a33a, tail: 'curl', snout: .8, crest: true, body: [.7, 1.6, .7] } }),
  S({ name: 'チョウチンアンコウ', emoji: '🐟', family: 'fish', mode: 'fish', diet: 'meat', legs: 0, fins: true, scale: .6, demand: .6, homes: [1, 8], genes: { aquatic: 1, glow: 1 }, look: { color: 0x3a2f3a, horns: 'antenna', head: 1.5, tail: 'short', body: [1.2, 1.15, 1] } }),
  S({ name: 'メダカ', emoji: '🐟', family: 'fish', mode: 'fish', diet: 'plant', legs: 0, fins: true, scale: .3, demand: .4, homes: [7, 0], genes: { aquatic: 1, social: .95, size: .45 }, look: { color: 0xd8c88a, tail: 'fish' } }),
  // ---- 虫（6本脚） ----
  S({ name: 'カブトムシ', emoji: '🪲', family: 'insect', mode: 'insect', diet: 'plant', legs: 6, scale: .46, demand: .7, homes: [0, 5], genes: { strength: .9, shell: 1, horns: 1 }, look: { color: 0x4a2a1e, shell: 'beetle', horns: 'unicorn' } }),
  S({ name: 'クワガタ', emoji: '🪲', family: 'insect', mode: 'insect', diet: 'plant', legs: 6, scale: .45, demand: .7, homes: [0, 5], genes: { strength: .8, shell: 1 }, look: { color: 0x221a16, shell: 'beetle', horns: 'mandible' } }),
  S({ name: 'テントウムシ', emoji: '🐞', family: 'insect', mode: 'insect', diet: 'meat', legs: 6, wings: true, scale: .3, demand: .45, homes: [0, 6], genes: { shell: .8, size: .5 }, look: { color: 0xd8302a, accent: 0x151515, marks: 'spots', shell: 'beetle', horns: 'antenna', wingStyle: 'insect' } }),
  S({ name: 'アリ', emoji: '🐜', family: 'insect', mode: 'insect', diet: 'mixed', legs: 6, scale: .3, demand: .4, homes: [6, 0, 8, 2], genes: { social: 1, strength: .7, size: .5 }, look: { color: 0x3a1f18, horns: 'antenna', body: [.7, .8, 1.3] } }),
  S({ name: 'バッタ', emoji: '🦗', family: 'insect', mode: 'insect', diet: 'plant', legs: 6, wings: true, scale: .4, demand: .45, homes: [6, 2], genes: { speed: 1.6, size: .55 }, look: { color: 0x7aa83a, horns: 'antenna', leg: 1.4, wingStyle: 'insect', body: [.7, .8, 1.4] } }),
  S({ name: 'カマキリ', emoji: '🦗', family: 'insect', mode: 'insect', diet: 'meat', legs: 6, scale: .45, demand: .5, homes: [6, 5], genes: { aggression: .9 }, look: { color: 0x7ab84a, horns: 'antenna', leg: 1.3, claws: true, neck: .8, body: [.6, .7, 1.5] } }),
  S({ name: 'チョウ', emoji: '🦋', family: 'insect', mode: 'insect', diet: 'plant', legs: 6, wings: true, scale: .35, demand: .4, homes: [6, 5, 0, 9], genes: { size: .45, aggression: 0 }, look: { color: 0x2a2a3a, accent: 0x3a8ae0, wingStyle: 'butterfly', horns: 'antenna', body: [.5, .6, 1] } }),
  S({ name: 'トンボ', emoji: '🪰', family: 'insect', mode: 'insect', diet: 'meat', legs: 6, wings: true, scale: .4, demand: .45, homes: [7, 6], genes: { speed: 2, size: .45 }, look: { color: 0x2a6ab8, wingStyle: 'insect', tail: 'long', body: [.5, .5, 1.2], head: 1.2 } }),
  S({ name: 'ハチ', emoji: '🐝', family: 'insect', mode: 'insect', diet: 'plant', legs: 6, wings: true, scale: .32, demand: .4, homes: [6, 0], genes: { social: 1, aggression: .6, size: .45 }, look: { color: 0xe8b52a, accent: 0x1a1a1a, marks: 'stripes', wingStyle: 'insect', horns: 'antenna', tail: 'sting' } }),
  S({ name: 'ホタル', emoji: '🪲', family: 'insect', mode: 'insect', diet: 'plant', legs: 6, wings: true, scale: .3, demand: .4, homes: [7, 0], genes: { glow: 1, size: .45 }, look: { color: 0x2a2a22, accent: 0xe8e86a, wingStyle: 'insect', horns: 'antenna' } }),
  // ---- クモ・カニのなかま（8本脚） ----
  S({ name: 'クモ', emoji: '🕷️', family: 'arachnid', mode: 'spider', diet: 'meat', legs: 8, scale: .4, demand: .45, homes: [0, 8, 5], genes: { aggression: .7 }, look: { color: 0x2a2420, accent: 0xd8a03a, marks: 'spots' } }),
  S({ name: 'サソリ', emoji: '🦂', family: 'arachnid', mode: 'spider', diet: 'meat', legs: 8, scale: .5, demand: .5, homes: [2, 4], genes: { heat: .95, aggression: .8, shell: .8 }, look: { color: 0x8a6a3a, claws: true, tail: 'sting' } }),
  S({ name: 'カニ', emoji: '🦀', family: 'arachnid', mode: 'spider', diet: 'mixed', legs: 8, fins: true, scale: .5, demand: .5, homes: [1, 7], genes: { aquatic: .8, shell: 1 }, look: { color: 0xd84a2a, claws: true, shell: 'dome', body: [1.3, .7, 1] } }),
  S({ name: 'ダンゴムシ', emoji: '🐛', family: 'arachnid', mode: 'insect', diet: 'plant', legs: 8, scale: .3, demand: .4, homes: [8, 0], genes: { shell: 1 }, look: { color: 0x5a5a62, shell: 'plates', horns: 'antenna', body: [.8, .6, 1.2] } }),
  // ---- 軟体動物・クラゲ ----
  S({ name: 'タコ', emoji: '🐙', family: 'mollusk', mode: 'tentacle', diet: 'meat', legs: 0, fins: true, scale: .7, demand: .6, homes: [1], genes: { aquatic: 1, intelligence: .75 }, look: { color: 0xc84a5a, tentacles: 8, head: 1.3 } }),
  S({ name: 'イカ', emoji: '🦑', family: 'mollusk', mode: 'tentacle', diet: 'meat', legs: 0, fins: true, scale: .7, demand: .6, homes: [1], genes: { aquatic: 1, speed: 1.7, glow: .4 }, look: { color: 0xe8d8d0, tentacles: 10, crest: true } }),
  S({ name: 'クラゲ', emoji: '🪼', family: 'mollusk', mode: 'tentacle', diet: 'meat', legs: 0, fins: true, scale: .55, demand: .45, homes: [1], genes: { aquatic: 1, glow: .8, speed: .6 }, look: { color: 0xa8c8f0, tentacles: 6, head: 1.2 } }),
  // ---- 幻想の生き物 ----
  S({ name: 'スライム', emoji: '🫧', family: 'myth', mode: 'blob', diet: 'plant', legs: 0, scale: .5, demand: .5, homes: [9, 8, 7], genes: { glow: .3 } as Archetype['genes'], look: { color: 0x4ab8e0 } }),
  S({ name: 'ユニコーン', emoji: '🦄', family: 'myth', mode: 'quad', diet: 'plant', legs: 4, scale: 1.2, homes: [9], genes: { speed: 1.9, glow: .7 }, look: { color: 0xf3f0f8, accent: 0xc08ae0, mane: true, horns: 'unicorn', ears: 'point', tail: 'tuft', neck: .7, leg: 1.35, snout: .7 } }),
  S({ name: 'グリフォン', emoji: '🦅', family: 'myth', mode: 'quad', diet: 'meat', legs: 4, wings: true, scale: 1.1, homes: [9, 3], genes: { strength: .85, size: .82, aggression: .7 }, look: { color: 0xc8a060, accent: 0xf1ece0, wingStyle: 'feather', ears: 'point', tail: 'tuft', snout: .3, crest: true } }),
  S({ name: 'フェニックス', emoji: '🔥', family: 'myth', mode: 'bird', diet: 'plant', legs: 2, wings: true, scale: .8, homes: [9, 4], genes: { glow: 1, heat: 1, size: .75, lifespan: 260 }, look: { color: 0xe8552a, accent: 0xf3c03a, beak: 'hook', tail: 'fan', crest: true, wingStyle: 'feather' } }),
  S({ name: 'ゴーレム', emoji: '🗿', family: 'myth', mode: 'biped', diet: 'plant', legs: 2, scale: 1.5, demand: 1.2, homes: [9, 8, 4], genes: { strength: 1, speed: .55, shell: 1, intelligence: .3 }, look: { color: 0x8a8478, accent: 0x5a8a4a, ears: 'none', tail: 'none', body: [1.35, 1.25, 1.1], head: .85, shell: 'plates' } }),
  S({ name: 'キノコ族', emoji: '🍄', family: 'myth', mode: 'biped', diet: 'plant', legs: 2, scale: .55, demand: .5, homes: [9, 8, 7], genes: { glow: .5, social: .8 }, look: { color: 0xf0e6d0, accent: 0xd8302a, marks: 'spots', ears: 'none', tail: 'none', crest: true } }),
];

/** 図鑑（100種類）。番号は保存データの遺伝子 form と対応するため、並びを変えない（追加は末尾へ）。 */
export const bestiary: Archetype[] = specs.map((s, id) => ({
  ...s, id, fins: s.fins ?? (s.mode === 'fish' || s.mode === 'tentacle'), wings: s.wings ?? false,
  arms: s.arms ?? (s.legs === 2 && s.mode !== 'bird' && s.mode !== 'dino'),
  demand: s.demand ?? Math.max(.4, Math.min(1.4, Math.pow(s.scale, .8))),
}));
export const archetype = (id: number | undefined) => id === undefined ? undefined : bestiary[id];
export const archetypeByName = (name: string) => bestiary.find(a => a.name === name)!;
export const HUMAN = archetypeByName('人類').id;
/** 人間への系統の段階：1サル 2類人猿 3原人 4初期人類 5人類 6文明人。 */
export const stageNames = ['', 'サル', '類人猿', '原人', '初期人類', '人類', '文明人'];
/**
 * 文明の段階で使える力（段階11）。図鑑の型を持たない個体（テストなどで体を直接決めた個体）はこれまでどおりすべて使える。
 * 道具：類人猿から。武器：原人から。火で焼く・住居・集落：初期人類から。種まき（農耕）：人類から。交易・祭り：文明人から。
 */
export type Skill = 'tools' | 'weapons' | 'fishing' | 'fire' | 'fence' | 'farming' | 'house' | 'trade';
/** 釣り：原人から。柵：初期人類から。大きな家：人類から（段階12）。 */
const skillStage: Record<Skill, number> = { tools: 2, weapons: 3, fishing: 3, fire: 4, fence: 4, farming: 5, house: 5, trade: 6 };
export function canUse(genes: Pick<Genome, 'form'>, skill: Skill) {
  const form = archetype(genes.form);
  if (!form) return true;
  return (form.primate ?? 0) >= skillStage[skill];
}

const familyKin: Record<Family, Family[]> = {
  mammal: ['mammal', 'primate', 'myth'], primate: ['primate'], bird: ['bird', 'reptile'],
  reptile: ['reptile', 'amphibian', 'bird'], amphibian: ['amphibian', 'reptile', 'fish'], serpent: ['serpent', 'reptile'],
  fish: ['fish', 'amphibian', 'mollusk'], insect: ['insect', 'arachnid'], arachnid: ['arachnid', 'insect'],
  mollusk: ['mollusk', 'fish', 'serpent'], myth: ['myth', 'mammal', 'reptile'],
};
/**
 * 突然変異で移りうる型。同じなかまが多く、近いなかまはときどき。霊長類は段階を一つ進むか戻る。
 * 知能の高い霊長類ほど、次の段階（人間へ近い型）へ進みやすい。
 */
export function evolveForm(from: Archetype, intelligence: number, rng: Rng): Archetype {
  if (from.primate) {
    const up = bestiary.filter(a => a.primate === from.primate! + 1), down = bestiary.filter(a => a.primate === from.primate! - 1);
    const climb = .45 + Math.max(0, intelligence - .5) * 1.1;
    const same = bestiary.filter(a => a.primate === from.primate && a.id !== from.id);
    let pool = rng() < climb && up.length ? up : down.length && rng() < .5 ? down : same;
    if (!pool.length) pool = up.length ? up : down;
    return pool[Math.floor(rng() * pool.length)];
  }
  const kin = familyKin[from.family];
  const near = bestiary.filter(a => a.id !== from.id && !a.primate || (a.primate === 1 && from.family === 'mammal'));
  const same = near.filter(a => a.family === from.family && a.mode === from.mode);
  const family = near.filter(a => a.family === from.family);
  const related = near.filter(a => kin.includes(a.family));
  const roll = rng();
  let pool = roll < .5 && same.length ? same : roll < .82 && family.length ? family : related.length ? related : near;
  // 食性の違う型へ移ると親の種族と交配できなくなるため、たいていは同じ食性の型へ移る。
  const sameDiet = pool.filter(a => a.diet === from.diet);
  if (sameDiet.length && rng() < .8) pool = sameDiet;
  return pool[Math.floor(rng() * pool.length)];
}

/** 型の体のつくりを遺伝子に反映し、数値の遺伝子を型の初期値へ weight の割合で寄せる。 */
export function applyForm(genes: Genome, form: Archetype, weight: number) {
  genes.form = form.id; genes.legs = form.legs; genes.fins = form.fins; genes.diet = form.diet; genes.arms = form.arms;
  genes.wings = form.wings ? Math.max(genes.wings ?? 0, .65) : 0;
  for (const [key, value] of Object.entries(form.genes) as [keyof Archetype['genes'], number][]) {
    const g = genes as unknown as Record<string, number>;
    g[key] = (g[key] ?? value) + (value - (g[key] ?? value)) * weight;
  }
  // 翼で飛ぶ型は体を小さめに保つ（飛べる大きさ 0.85 未満）。
  if (form.wings && form.mode !== 'lizard' && form.mode !== 'quad') genes.size = Math.min(genes.size, .8);
  return genes;
}

/** 古い個体（form を持たない）の型：これまでの見た目に近い型。 */
export function legacyForm(g: Pick<Genome, 'diet' | 'fins' | 'legs'> & { intelligence?: number }, stage = 0) {
  // 腕のある2本脚の個体はサルのなかま（賢いものは類人猿）とし、人間への系統につなげる。
  const name = g.fins ? 'コイ' : g.legs === 2 ? (stage === 4 ? '初期人類' : stage === 3 ? '原人' : stage === 2 || (g.intelligence ?? 0) > .55 ? 'チンパンジー' : 'リスザル') : g.legs === 6 ? 'カブトムシ' : g.diet === 'meat' ? 'ライオン' : 'シカ';
  return archetypeByName(name);
}

/**
 * 世界の始まりの種族：環境に合う型を選ぶ（肉食1〜2、残りは草食・雑食）。森林や熱帯雨林ではサルのなかまも入りやすい。
 */
export function foundingForms(biome: number, rng: Rng, count = 7): Archetype[] {
  const fits = (a: Archetype) => !a.primate || a.primate === 1;
  let pool = bestiary.filter(a => fits(a) && (biome >= 10 ? a.homes.length > 0 : a.homes.includes(biome)));
  if (pool.length < count) pool = pool.concat(bestiary.filter(a => fits(a) && a.homes.length > 0 && !pool.includes(a)));
  const pick = (list: Archetype[]) => list.splice(Math.floor(rng() * list.length), 1)[0];
  const hunters = pool.filter(a => a.diet === 'meat'), grazers = pool.filter(a => a.diet !== 'meat');
  const chosen: Archetype[] = [];
  const monkey = grazers.find(a => a.primate === 1);
  if (monkey && rng() < .8) { chosen.push(monkey); grazers.splice(grazers.indexOf(monkey), 1); }
  // 草食・雑食の型は陸と水辺の両方から（泳げる型ばかりにならないよう、陸の型を先に）。
  const landGrazers = grazers.filter(a => !a.fins), waterGrazers = grazers.filter(a => a.fins);
  while (chosen.length < count - 2 && landGrazers.length) chosen.push(pick(landGrazers));
  if (waterGrazers.length && biome !== 2) chosen.push(pick(waterGrazers));
  const landHunters = hunters.filter(a => !a.fins), waterHunters = hunters.filter(a => a.fins);
  if (landHunters.length) chosen.push(pick(landHunters)); else if (waterHunters.length) chosen.push(pick(waterHunters));
  while (chosen.length < count && (landGrazers.length || grazers.length)) chosen.push(pick(landGrazers.length ? landGrazers : grazers.filter(a => !chosen.includes(a))));
  return chosen.filter(Boolean).slice(0, count);
}
