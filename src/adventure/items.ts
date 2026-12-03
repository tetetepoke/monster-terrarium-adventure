// この世界の素材と、作れる道具。
// 武器の性能計算と3Dモデルは ELEMENT 118 の自由製作（e118/ch1/game/craft.ts）をそのまま使い、
// 素材だけをこの世界のもの（木・石・骨・牙・角・皮・羽・植物・鉱石）に差し替えて登録する。
// （ELEMENT 118 自身も、第1章の表に素材を実行時に追加している。同じやり方。）
import * as THREE from 'three';
import { ITEMS, MATERIALS, type ItemDef, type MaterialDef } from '../e118/ch1/game/materials';

type Mat = Pick<MaterialDef, 'id' | 'nameJa' | 'hardness' | 'toughness' | 'flammability'> & { weak: MaterialDef['weak']; note: string };
const materials: Mat[] = [
  { id: 'mta_wood', nameJa: '木', hardness: 2, toughness: 5, flammability: 7, weak: { cut: 1, impact: .6 }, note: '軽くてねばり強い。柄に向く。' },
  { id: 'mta_stone', nameJa: '石', hardness: 5, toughness: 4, flammability: 0, weak: { impact: 1, cut: .2 }, note: '硬いが欠けやすい。打ち欠くと鋭い刃になる。' },
  { id: 'mta_bone', nameJa: '骨', hardness: 4, toughness: 5, flammability: 1, weak: { impact: .9, cut: .4 }, note: '生き物が残したもの。軽く、とがらせると刺す道具になる。' },
  { id: 'mta_tooth', nameJa: '牙', hardness: 6, toughness: 4, flammability: 0, weak: { impact: .8 }, note: '肉食の生き物の牙。鋭く硬い。' },
  { id: 'mta_horn', nameJa: '角', hardness: 4, toughness: 6, flammability: 1, weak: { cut: .5 }, note: '角のある生き物から。ねばりがあって折れにくい。' },
  { id: 'mta_hide', nameJa: '皮', hardness: 1, toughness: 7, flammability: 3, weak: { cut: 1 }, note: '毛のある生き物から。部品を固く結べる。' },
  { id: 'mta_feather', nameJa: '羽', hardness: 1, toughness: 2, flammability: 6, weak: { cut: 1 }, note: '翼のある生き物から。矢に付けるとまっすぐ飛ぶ。' },
  { id: 'mta_plant', nameJa: '植物の繊維', hardness: 1, toughness: 3, flammability: 6, weak: { cut: 1 }, note: '茂みのつる。部品を結べる（皮ほど丈夫ではない）。' },
  { id: 'mta_copper', nameJa: '銅', hardness: 6, toughness: 7, flammability: 0, weak: { impact: .7, cut: .3 }, note: '集落の炉で鉱石から取り出した金属。石より丈夫で、刃にも柄の補強にもなる。' },
  { id: 'mta_iron', nameJa: '鉄', hardness: 8, toughness: 8, flammability: 0, weak: { impact: .6, cut: .2 }, note: '集落の炉で鉱石から取り出した硬い金属。鋭い刃と重い打撃に向く。' },
  { id: 'mta_crystal', nameJa: '水晶', hardness: 7, toughness: 3, flammability: 0, weak: { impact: 1 }, note: '洞窟の奥で育つ透きとおった石。とても鋭いが、欠けやすい。' },
  { id: 'mta_food', nameJa: '食べ物', hardness: 1, toughness: 1, flammability: 3, weak: { cut: 1 }, note: '' },
  { id: 'mta_copper_ore', nameJa: '銅の鉱石', hardness: 4, toughness: 4, flammability: 0, weak: { impact: 1 }, note: '緑がかった鉱石。金属にするには火と炉が要る。' },
  { id: 'mta_iron_ore', nameJa: '鉄の鉱石', hardness: 6, toughness: 4, flammability: 0, weak: { impact: 1 }, note: '赤茶色の鉱石。金属にするには火と炉が要る。' },
];

/** 持ち物になる素材。形の数値（長さ・重さ・刃・先・打撃面）が武器の性能を決める。 */
export const MATERIAL_ITEMS: ItemDef[] = [
  { id: 'mta_branch', nameJa: '木の枝', mat: 'mta_wood', length: 1.05, mass: .6, edge: 0, point: .15, blunt: .25, color: 0x8a6a44, visual: { proc: 'stick' } },
  { id: 'mta_flint', nameJa: '鋭い石', mat: 'mta_stone', length: .18, mass: .4, edge: .6, point: .7, blunt: .1, color: 0x8c8580, visual: { proc: 'stone' } },
  { id: 'mta_rock', nameJa: '重い石', mat: 'mta_stone', length: .26, mass: 2, edge: 0, point: 0, blunt: 1, color: 0x6e6862, visual: { proc: 'heavy' } },
  { id: 'mta_bone', nameJa: '骨', mat: 'mta_bone', length: .42, mass: .3, edge: .2, point: .45, blunt: .5, color: 0xe6dcc4, visual: { proc: 'stick' } },
  { id: 'mta_long_bone', nameJa: '大きな骨', mat: 'mta_bone', length: .82, mass: .7, edge: 0, point: .2, blunt: .6, color: 0xe2d6bb, visual: { proc: 'stick' } },
  { id: 'mta_fang', nameJa: '牙', mat: 'mta_tooth', length: .13, mass: .12, edge: .55, point: .95, blunt: 0, color: 0xf2ead6, visual: { proc: 'blade' } },
  { id: 'mta_horn', nameJa: '角', mat: 'mta_horn', length: .36, mass: .4, edge: .3, point: .85, blunt: .2, color: 0xc9b38c, visual: { proc: 'blade' } },
  { id: 'mta_hide', nameJa: '皮', mat: 'mta_hide', length: .6, mass: .3, edge: 0, point: 0, blunt: 0, binding: true, color: 0x9a6b45, visual: { proc: 'fiber' } },
  { id: 'mta_plant_fiber', nameJa: '植物の繊維', mat: 'mta_plant', length: .5, mass: .05, edge: 0, point: 0, blunt: 0, binding: true, color: 0x7ea25a, visual: { proc: 'fiber' } },
  { id: 'mta_feather', nameJa: '羽', mat: 'mta_feather', length: .3, mass: .02, edge: 0, point: 0, blunt: 0, color: 0xf0f0e8, visual: { proc: 'blade' } },
  { id: 'mta_copper_ingot', nameJa: '銅の地金', mat: 'mta_copper', length: .32, mass: .9, edge: .75, point: .7, blunt: .45, color: 0xc97a45, visual: { proc: 'blade' } },
  { id: 'mta_iron_ingot', nameJa: '鉄の地金', mat: 'mta_iron', length: .34, mass: 1.1, edge: .9, point: .8, blunt: .55, color: 0x9aa2a8, visual: { proc: 'blade' } },
  { id: 'mta_crystal', nameJa: '水晶', mat: 'mta_crystal', length: .22, mass: .35, edge: 1, point: .95, blunt: 0, color: 0xcfe8ff, visual: { proc: 'crystal' } },
  { id: 'mta_roast_berry', nameJa: '焼き木の実', mat: 'mta_food', length: .05, mass: .05, edge: 0, point: 0, blunt: 0, color: 0x9a3a22, visual: { proc: 'heavy' } },
  { id: 'mta_stew', nameJa: '肉と木の実の煮込み', mat: 'mta_food', length: .2, mass: .6, edge: 0, point: 0, blunt: 0, color: 0xb0703a, visual: { proc: 'heavy' } },
  { id: 'mta_campfire_kit', nameJa: 'たき火のもと', mat: 'mta_wood', length: .5, mass: 1.5, edge: 0, point: 0, blunt: 0, color: 0x8a6a44, visual: { proc: 'stick' } },
  { id: 'mta_meat', nameJa: '生肉', mat: 'mta_food', length: .2, mass: .5, edge: 0, point: 0, blunt: 0, color: 0xc0504a, visual: { proc: 'heavy' } },
  { id: 'mta_berry', nameJa: '木の実', mat: 'mta_food', length: .05, mass: .05, edge: 0, point: 0, blunt: 0, color: 0xd8402a, visual: { proc: 'heavy' } },
  { id: 'mta_cooked_meat', nameJa: '焼き肉', mat: 'mta_food', length: .2, mass: .4, edge: 0, point: 0, blunt: 0, color: 0x8a4a24, visual: { proc: 'heavy' } },
  { id: 'mta_copper_ore', nameJa: '銅の鉱石', mat: 'mta_copper_ore', length: .28, mass: 2.4, edge: 0, point: 0, blunt: 1, color: 0x5f9a7e, visual: { proc: 'heavy' } },
  { id: 'mta_iron_ore', nameJa: '鉄の鉱石', mat: 'mta_iron_ore', length: .28, mass: 3, edge: 0, point: 0, blunt: 1, color: 0x8a4a34, visual: { proc: 'heavy' } },
];
export const ITEM_IDS = MATERIAL_ITEMS.map((i) => i.id);

let registered = false;
export function registerItems() {
  if (registered) return;
  registered = true;
  for (const m of materials) {
    MATERIALS[m.id] = {
      id: m.id, nameJa: m.nameJa, kind: 'material', composition: [], hardness: m.hardness, toughness: m.toughness,
      conductivity: 0, heatResistance: 2, flammability: m.flammability, moisture: 2, state: 'solid', weak: m.weak,
      breakable: true, facts: [], gameNote: m.note,
    };
  }
  for (const item of MATERIAL_ITEMS) ITEMS[item.id] = item;
}
export const itemName = (id: string) => ITEMS[id]?.nameJa ?? id;
export const itemNote = (id: string) => NOTES[id] ?? MATERIALS[ITEMS[id]?.mat]?.gameNote ?? '';
const NOTES: Record<string, string> = {
  mta_meat: '狩りや亡きがらから。肉食・雑食の生き物のえさになる。焼くと体力が回復する。',
  mta_berry: '茂みの実り。草食・雑食の生き物のえさになる。食べると少し回復する。',
  mta_cooked_meat: '火で焼いた肉。食べると体力がよく回復する。',
  mta_roast_berry: '火であぶった木の実。食べると体力が少し回復する。',
  mta_stew: '石の鍋でじっくり煮込んだ料理。体力がすべて回復し、しばらくスタミナが減りにくくなる。',
  mta_campfire_kit: '好きな場所に置くと、たき火になる。たき火のそばで料理ができる。',
};
/** 食べると回復する量（体力）。 */
export const FOOD: Record<string, number> = { mta_berry: 2, mta_cooked_meat: 8, mta_meat: 1, mta_roast_berry: 4, mta_stew: 99 };

// ── 文明の段階で作れるものが増える ──
// 主人公は人類なので、石・木・骨の道具はいつでも作れる。金属の部品は、世界の人類が金属を扱えるように
// なってから（テラリウムの文明はまだ金属に届いていないため、今は作れない）。
export type Era = 'stone' | 'fire' | 'metal';
export const eraNames: Record<Era, string> = { stone: '石器', fire: '火を使う', metal: '金属' };
/** 金属の部品（文明が金属の段階に入ると、集落との交易で手に入る）。 */
export const METAL_ITEMS = ['mta_copper_ingot', 'mta_iron_ingot'];

// ── 弓・矢・盾（ELEMENT 118 の製作にない道具。ここで定義する） ──
export type Recipe = { id: 'bow' | 'arrows' | 'shield' | 'pot' | 'basket' | 'campfire' | 'armor_hide' | 'armor_bone' | 'armor_metal'; name: string; makes: number; needs: { any: string[]; n: number; label: string }[]; optional?: { any: string[]; label: string } };
export const RECIPES: Recipe[] = [
  { id: 'bow', name: '弓', makes: 1, needs: [{ any: ['mta_branch'], n: 1, label: '木の枝' }, { any: ['mta_plant_fiber', 'mta_hide'], n: 1, label: '弦（植物の繊維か皮）' }] },
  { id: 'arrows', name: '矢 ×5', makes: 5, needs: [{ any: ['mta_branch'], n: 1, label: '木の枝' }, { any: ['mta_flint', 'mta_fang', 'mta_bone'], n: 1, label: '矢じり（鋭い石・牙・骨）' }], optional: { any: ['mta_feather'], label: '羽（あるとまっすぐ飛ぶ）' } },
  { id: 'shield', name: '盾', makes: 1, needs: [{ any: ['mta_branch'], n: 2, label: '木の枝 ×2' }, { any: ['mta_hide', 'mta_plant_fiber'], n: 1, label: '結ぶもの（皮か植物の繊維）' }], optional: { any: ['mta_long_bone', 'mta_bone'], label: '骨（あると丈夫になる）' } },
  { id: 'campfire', name: 'たき火のもと', makes: 1, needs: [{ any: ['mta_branch'], n: 3, label: '木の枝 ×3' }, { any: ['mta_flint'], n: 1, label: '鋭い石（火打ち石）' }] },
  { id: 'pot', name: '石の鍋（調理器具）', makes: 1, needs: [{ any: ['mta_rock'], n: 2, label: '重い石 ×2' }, { any: ['mta_flint'], n: 1, label: '鋭い石（くりぬく）' }] },
  { id: 'basket', name: 'かご（採集道具）', makes: 1, needs: [{ any: ['mta_plant_fiber'], n: 4, label: '植物の繊維 ×4' }] },
  { id: 'armor_hide', name: '皮の服（防具）', makes: 1, needs: [{ any: ['mta_hide'], n: 2, label: '皮 ×2' }, { any: ['mta_plant_fiber'], n: 1, label: '植物の繊維' }] },
  { id: 'armor_bone', name: '骨の鎧（防具）', makes: 1, needs: [{ any: ['mta_bone', 'mta_long_bone'], n: 3, label: '骨 ×3' }, { any: ['mta_hide'], n: 1, label: '皮' }] },
  { id: 'armor_metal', name: '金属の胸当て（防具）', makes: 1, needs: [{ any: ['mta_iron_ingot'], n: 1, label: '鉄の地金' }, { any: ['mta_copper_ingot'], n: 1, label: '銅の地金' }, { any: ['mta_hide'], n: 1, label: '皮' }] },
];
/** 防具の守りの値と色。 */
export const ARMORS: Record<string, { name: string; defense: number; color: number }> = {
  armor_hide: { name: '皮の服', defense: 2, color: 0x9a6b45 }, armor_bone: { name: '骨の鎧', defense: 4, color: 0xe2d6bb }, armor_metal: { name: '金属の胸当て', defense: 7, color: 0x9aa2a8 },
};
/** 料理（たき火のそばで）。 */
export const DISHES: { id: string; needs: [string, number][]; pot?: boolean; note: string }[] = [
  { id: 'mta_cooked_meat', needs: [['mta_meat', 1]], note: '体力が8回復' },
  { id: 'mta_roast_berry', needs: [['mta_berry', 2]], note: '体力が4回復' },
  { id: 'mta_stew', needs: [['mta_meat', 1], ['mta_berry', 2]], pot: true, note: '体力がすべて回復＋しばらくスタミナが減りにくい（石の鍋が必要）' },
];

export function bowMesh() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a44, roughness: .8 });
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, -.62, 0), new THREE.Vector3(0, 0, .28), new THREE.Vector3(0, .62, 0));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, .022, 6), wood));
  const string = new THREE.Mesh(new THREE.CylinderGeometry(.004, .004, 1.24, 4), new THREE.MeshBasicMaterial({ color: 0xe8e0c8 }));
  g.add(string);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}
export function arrowMesh(feather = true) {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.008, .008, .75, 5), new THREE.MeshStandardMaterial({ color: 0x9a7a52 }));
  shaft.rotation.x = Math.PI / 2; g.add(shaft);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(.02, .07, 5), new THREE.MeshStandardMaterial({ color: 0x8c8580, flatShading: true }));
  tip.rotation.x = Math.PI / 2; tip.position.z = .4; g.add(tip);
  if (feather) for (let k = 0; k < 3; k++) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(.035, .1), new THREE.MeshStandardMaterial({ color: 0xf0f0e8, side: THREE.DoubleSide }));
    f.position.z = -.33; f.rotation.z = k / 3 * Math.PI * 2; f.rotation.x = Math.PI / 2; g.add(f);
  }
  return g;
}
export function shieldMesh(boned = false) {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a44, roughness: .9, flatShading: true });
  for (let i = -2; i <= 2; i++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(.11, .62 - Math.abs(i) * .07, .03), wood);
    plank.position.x = i * .11; g.add(plank);
  }
  const strap = new THREE.Mesh(new THREE.BoxGeometry(.6, .05, .035), new THREE.MeshStandardMaterial({ color: 0x9a6b45 }));
  strap.position.set(0, .12, .01); g.add(strap.clone()); strap.position.y = -.12; g.add(strap);
  if (boned) { const boss = new THREE.Mesh(new THREE.SphereGeometry(.07, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe6dcc4 })); boss.rotation.x = Math.PI / 2; boss.position.z = .02; g.add(boss); }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}
