// 持ち物と装備。武器は ELEMENT 118 の自由製作（部品を組むと性能が決まる）で作り、
// 弓・矢・盾はこの作品の簡単な作り方（items.ts の RECIPES）で作る。保存できる形で持つ。
import { craftFromInventory, makeTool, restoreTool, toolWear, type SavedTool, type Tool, type ToolDesign } from '../e118/ch1/game/craft';
import { ITEMS, MATERIALS } from '../e118/ch1/game/materials';
import type { State } from '../mt/ecosystem';
import { archetype } from '../mt/bestiary';
import { formOf } from '../mt/species';
import { ARMORS, RECIPES, registerItems, type Era, type Recipe } from './items';

export type Bow = { uses: number };
export type Shield = { defense: number; uses: number; max: number; boned: boolean };
export type Armor = { id: string; name: string; defense: number };
export type KitSave = {
  inv: Record<string, number>;
  tools: SavedTool[];
  equipped: number | null;
  bow?: Bow; arrows: number; feathered: number;
  shield?: Shield; shieldOn: boolean;
  /** 弓を構えている（攻撃で矢を射る）か。 */
  bowOn: boolean;
  /** 防具（Phase 6）。 */
  armor?: Armor; armors?: Armor[];
  pot?: boolean; basket?: boolean;
};

export const BOW_USES = 40;

export class Kit {
  inv: Record<string, number> = {};
  tools: Tool[] = [];
  equipped: number | null = null;
  bow?: Bow;
  arrows = 0;
  /** 羽つきの矢の数（羽つきから先に使う）。 */
  feathered = 0;
  shield?: Shield;
  shieldOn = false;
  bowOn = false;
  /** 着ている防具と、持っている防具。 */
  armor?: Armor;
  armors: Armor[] = [];
  /** 石の鍋（調理器具）とかご（採集道具）を持っているか。 */
  pot = false; basket = false;
  /** 変化があったら描き直し・保存のために呼ばれる。 */
  onChange: () => void = () => {};

  constructor() { registerItems(); }

  armorDefense() { return this.armor?.defense ?? 0; }
  get weapon() { return this.equipped !== null ? this.tools[this.equipped] ?? null : null; }
  count(id: string) { return this.inv[id] ?? 0; }
  add(id: string, n = 1) { this.inv[id] = this.count(id) + n; this.onChange(); }

  /** 武器を組み立てる（部品が足りなければ null）。 */
  craftWeapon(design: ToolDesign) {
    const tool = craftFromInventory(design, this.inv, this.tools);
    if (tool) { this.equipped = this.tools.length - 1; this.bowOn = false; this.onChange(); }
    return tool;
  }

  /** 弓・矢・盾の材料：必要なもの（それぞれ持っている中から最初に見つかったもの）と、あれば使う任意の材料。 */
  plan(r: Recipe) {
    const use: Record<string, number> = {};
    for (const need of r.needs) {
      const id = need.any.find((x) => this.count(x) - (use[x] ?? 0) >= need.n);
      if (!id) return null;
      use[id] = (use[id] ?? 0) + need.n;
    }
    const extra = r.optional?.any.find((x) => this.count(x) - (use[x] ?? 0) >= 1);
    if (extra) use[extra] = (use[extra] ?? 0) + 1;
    return { use, extra };
  }

  craft(r: Recipe) {
    const p = this.plan(r);
    if (!p) return false;
    for (const [id, n] of Object.entries(p.use)) this.inv[id] -= n;
    if (r.id === 'bow') { this.bow = { uses: BOW_USES }; this.bowOn = true; }
    if (r.id === 'arrows') { this.arrows += r.makes; if (p.extra) this.feathered += r.makes; }
    if (r.id === 'shield') {
      const binding = p.use.mta_hide ? 'mta_hide' : 'mta_plant_fiber';
      const boned = !!p.extra;
      const max = (binding === 'mta_hide' ? 18 : 11) + (boned ? 8 : 0);
      this.shield = { defense: (binding === 'mta_hide' ? 4 : 3) + (boned ? 2 : 0), uses: max, max, boned };
      this.shieldOn = true;
    }
    if (r.id === 'pot') this.pot = true;
    if (r.id === 'basket') this.basket = true;
    if (r.id === 'campfire') this.inv.mta_campfire_kit = this.count('mta_campfire_kit') + 1;
    const armor = ARMORS[r.id];
    if (armor) { const a = { id: `${r.id}-${Date.now()}`, name: armor.name, defense: armor.defense }; this.armors.push(a); this.armor = a; }
    this.onChange();
    return true;
  }

  /** 武器で何かを叩いた：相手の硬さに応じて耐久が減り、0で壊れる。壊れたら名前を返す。 */
  wear(hardness: number) {
    const tool = this.weapon;
    if (!tool) return undefined;
    tool.uses -= toolWear(tool, hardness);
    if (tool.uses > 0) { this.onChange(); return undefined; }
    this.tools.splice(this.equipped!, 1);
    this.equipped = null;
    this.onChange();
    return tool.name;
  }

  /** 矢を1本使う。羽つきなら true。 */
  takeArrow(): boolean | undefined {
    if (this.arrows <= 0 || !this.bow) return undefined;
    this.arrows--;
    const feather = this.feathered > 0;
    if (feather) this.feathered--;
    this.bow.uses--;
    if (this.bow.uses <= 0) { this.bow = undefined; this.bowOn = false; }
    this.onChange();
    return feather;
  }

  equip(index: number | null) { this.equipped = index; if (index !== null) this.bowOn = false; this.onChange(); }
  /** 装備を順に切り替える：素手 → 武器… → 弓。 */
  cycle(dir: number) {
    const slots: (number | 'bow' | null)[] = [null, ...this.tools.map((_, i) => i), ...(this.bow ? ['bow' as const] : [])];
    const now = this.bowOn ? 'bow' : this.equipped;
    const next = slots[(slots.indexOf(now) + dir + slots.length) % slots.length];
    if (next === 'bow') { this.bowOn = true; this.equipped = null; } else { this.bowOn = false; this.equipped = next; }
    this.onChange();
  }

  save(): KitSave {
    return {
      inv: { ...this.inv }, tools: this.tools.map((t) => ({ design: t.design, uses: t.uses, capacity: t.stats.durability })),
      equipped: this.equipped, bow: this.bow, arrows: this.arrows, feathered: this.feathered, shield: this.shield, shieldOn: this.shieldOn, bowOn: this.bowOn, armor: this.armor, armors: this.armors, pot: this.pot, basket: this.basket,
    };
  }
  load(s: KitSave | undefined) {
    this.inv = {}; this.tools = []; this.equipped = null; this.bow = undefined; this.arrows = 0; this.feathered = 0;
    this.shield = undefined; this.shieldOn = false; this.bowOn = false; this.armor = undefined; this.armors = []; this.pot = false; this.basket = false;
    if (!s) return;
    this.inv = Object.fromEntries(Object.entries(s.inv ?? {}).filter(([id, n]) => ITEMS[id] && MATERIALS[ITEMS[id].mat] && Number.isFinite(n) && n > 0));
    this.tools = (s.tools ?? []).map(restoreTool).filter((t): t is Tool => !!t);
    this.equipped = s.equipped !== null && s.equipped !== undefined && s.equipped < this.tools.length ? s.equipped : null;
    this.bow = s.bow; this.arrows = Math.max(0, s.arrows | 0); this.feathered = Math.min(this.arrows, Math.max(0, s.feathered | 0));
    this.shield = s.shield; this.shieldOn = !!s.shield && s.shieldOn; this.bowOn = !!s.bow && s.bowOn;
    this.pot = !!s.pot; this.basket = !!s.basket;
    this.armors = Array.isArray(s.armors) ? s.armors.filter((a) => a && Number.isFinite(a.defense)) : [];
    this.armor = s.armor && this.armors.some((a) => a.id === s.armor!.id) ? this.armors.find((a) => a.id === s.armor!.id) : undefined;
  }
}

/** 保存データの持ち物が正しい形か。 */
export function validKit(v: unknown): v is KitSave {
  if (!v || typeof v !== 'object') return false;
  const k = v as KitSave;
  return typeof k.inv === 'object' && Array.isArray(k.tools) && Number.isFinite(k.arrows) &&
    k.tools.every((t) => t && t.design && Number.isFinite(t.uses)) && (k.equipped === null || Number.isInteger(k.equipped));
}

/** この世界の人類の文明の段階（作れるものの説明に使う）。 */
export function worldEra(state: State): Era {
  let era: Era = 'stone';
  for (const s of state.species) {
    if (s.extinct !== undefined) continue;
    if (s.cooking !== undefined) era = 'fire';
    // 金属の段階はテラリウムの文明にまだない（Phase 5 で追加予定）。
  }
  return era;
}
/** 世界に人の系統（原人以降）がいるか。 */
export function humansIn(state: State) {
  return state.species.some((s) => s.extinct === undefined && (archetype(formOf(s.key))?.primate ?? 0) >= 3);
}

export const previewTool = (d: ToolDesign) => makeTool(d);
