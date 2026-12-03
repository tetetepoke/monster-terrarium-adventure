// 保存データの形式・検証・旧形式からの移行。IndexedDBに依存しないため、Nodeのテストからも読み込める。
import { lifeOf, type Creature, type State } from './ecosystem';
import { speciesKey, speciesName, type Species } from './species';
import { fields, type Settings } from './world';
import { MAX_CARRIED_FOOD, MAX_NEST_FOOD } from './provisioning';
import { MAX_TERRAIN_MARKS } from './weathering';

export const SNAPSHOT_VERSION = 4;
export type Snapshot = { version: 4; seed: number; settings: Settings; born: number; saved: number; state: State };
/** 版3以前の状態（種族と巣を持たない）。 */
type LegacyState = Omit<State, 'species' | 'nests' | 'nextNest' | 'creatures'> & { creatures: Omit<Creature, 'species'>[] };
type Legacy = { version: number; seed: number; born: number; saved: number; settings: Settings; state: LegacyState };

const finite = (...values: unknown[]) => values.every(Number.isFinite);

function validSettings(s: Settings | undefined) {
  return !!s && Number.isInteger(s.biome) && s.biome >= 0 && s.biome < 12 &&
    fields.every(([key, , min, max]) => Number.isFinite(s[key]) && s[key] >= min && s[key] <= max);
}

/** 版1〜版4の共通部分の検証。 */
function validBase(v: unknown): v is Legacy {
  if (!v || typeof v !== 'object') return false;
  const s = v as Snapshot;
  return Number.isInteger(s.seed) && finite(s.born, s.saved) && validSettings(s.settings) &&
    !!s.state && finite(s.state.elapsed) && Array.isArray(s.state.food) && Array.isArray(s.state.creatures) &&
    s.state.food.every(f => f && finite(f.x, f.z, f.amount)) &&
    s.state.creatures.every(c => c && finite(c.x, c.z, c.id, c.hunger, c.thirst, c.fatigue, c.angle, c.genes?.size,
      c.genes?.hue, c.genes?.speed, c.genes?.lifespan, c.target?.x, c.target?.z) && !!c.memory);
}

/** 版2以降の生態系（繁殖・世代）の項目がそろっているか。 */
function validLife(v: unknown) {
  if (!validBase(v)) return false;
  const s = v.state;
  return Number.isInteger(s.nextId) && !!s.history && finite(s.history.births, s.history.deaths, s.history.generation) &&
    Array.isArray(s.history.log) &&
    s.creatures.every(c => finite(c.age, c.generation, c.offspring, c.cooldown, c.fertility) && Array.isArray(c.parents) &&
      c.id < s.nextId);
}

/** 現在の形式（版4）として読み込めるか。 */
export function valid(v: unknown): v is Snapshot {
  if (!validLife(v) || (v as Snapshot).version !== 4) return false;
  const s = (v as Snapshot).state;
  const archive=s.speciesArchive;
  const archiveValid=archive===undefined||Array.isArray(archive)&&archive.every(entry=>
    entry&&Number.isInteger(entry.id)&&typeof entry.key==='string'&&typeof entry.name==='string'&&
    finite(entry.born)&&(entry.ancestor===null||Number.isInteger(entry.ancestor))&&
    (entry.extinct===undefined||finite(entry.extinct)));
  const marks=s.landMarks;
  const landscapeValid=(marks===undefined||Array.isArray(marks)&&marks.length<=MAX_TERRAIN_MARKS&&marks.every(mark=>
    mark&&['erosion','silt','lava','char'].includes(mark.kind)&&
    finite(mark.x,mark.z,mark.angle,mark.length,mark.width,mark.rise)&&mark.length>0&&mark.width>0))&&
    (s.packedSnow===undefined||finite(s.packedSnow)&&s.packedSnow>=0&&s.packedSnow<=1)&&
    (s.rainRunoff===undefined||finite(s.rainRunoff)&&s.rainRunoff>=0);
  return landscapeValid && archiveValid && Array.isArray(s.species) && Array.isArray(s.nests) && Number.isInteger(s.nextNest) &&
    s.species.every(x => x && Number.isInteger(x.id) && typeof x.key === 'string') &&
    s.nests.every(n => n && finite(n.x, n.z, n.strength, n.species) &&
      (n.provisions===undefined||finite(n.provisions)&&n.provisions>=0&&n.provisions<=MAX_NEST_FOOD+1e-9)) &&
    s.creatures.every(c => Number.isInteger(c.species) && s.species.some(x => x.id === c.species) &&
      (c.provisions===undefined||c.provisions!==null&&Number.isInteger(c.provisions.nest)&&
        finite(c.provisions.amount)&&c.provisions.amount>=0&&c.provisions.amount<=MAX_CARRIED_FOOD));
}

/** 読み込めるか（版1〜版3は移行してから使う）。 */
export function readable(v: unknown): v is Pick<Snapshot, 'seed' | 'born' | 'saved'> {
  const version = (v as { version?: number } | undefined)?.version;
  return valid(v) || (validLife(v) && (version === 2 || version === 3)) || (validBase(v) && version === 1);
}

/**
 * 古い保存データを現在の形式（版4）へ移行する。元のデータは変更しない。
 * - 版1 → 版2：Phase 3の繁殖・世代の項目を補う（migrateV1）。
 * - 版2 → 版3：昼夜の長さを1時間にする。2026-12-02にオーナーの依頼で、既存の世界へ一度だけ適用する例外。
 *   世界創造後に設定を変えない原則は維持し、操作やAPIは追加しない。版3以降の世界は創造時の設定のまま。
 * - 版3 → 版4：体の基本形から種族を割り当て、巣の一覧を空で用意する。
 */
export function migrate(v: unknown): Snapshot | undefined {
  if (valid(v)) return v;
  const version = (v as { version?: number } | undefined)?.version;
  let current: Legacy;
  if (validBase(v) && version === 1) current = migrateV1(v);
  else if (validLife(v) && (version === 2 || version === 3)) current = JSON.parse(JSON.stringify(v)) as Legacy;
  else return undefined;
  if (current.version === 2) current = { ...current, version: 3, settings: { ...current.settings, day: 1 } };
  const species: Species[] = [];
  const creatures = current.state.creatures.map(c => {
    const key = speciesKey(c.genes);
    let s = species.find(x => x.key === key);
    if (!s) { s = { id: species.length, key, name: speciesName(species.length, current.seed), born: 0, ancestor: null, peak: 0 }; species.push(s); }
    s.peak++;
    return { ...c, species: s.id } as Creature;
  });
  return { version: 4, seed: current.seed, settings: current.settings, born: current.born, saved: current.saved,
    state: { ...current.state, creatures, species, nests: [], nextNest: 0 } };
}

/**
 * 版1（Phase 2の試作）の保存データを版2へ移行する。元のデータは変更しない。
 * 版1の年齢は経過秒数そのもので、寿命の概念がなかった。そのまま使うと移行直後に全個体が老衰するため、
 * 各個体を若い成体の年齢へ置き換える。位置・遺伝子・欲求・記憶はそのまま残す。
 */
function migrateV1(v: Legacy): Legacy {
  const copy = JSON.parse(JSON.stringify(v)) as Legacy;
  const creatures = copy.state.creatures.map(c => ({
    ...c,
    age: lifeOf(c.genes) * (.26 + ((c.id * .137) % .28)),
    health: Math.max(.5, Math.min(1, Number.isFinite(c.health) ? c.health : 1)),
    fertility: 0,
    generation: 1,
    parents: [],
    offspring: 0,
    cooldown: 20 + (c.id * 7) % 30,
  }));
  return {
    version: 2 as const, seed: copy.seed, settings: copy.settings, born: copy.born, saved: copy.saved,
    state: {
      elapsed: copy.state.elapsed, food: copy.state.food, creatures,
      nextId: creatures.reduce((m, c) => Math.max(m, c.id + 1), 0),
      history: { births: 0, deaths: 0, generation: 1, log: [] },
    },
  };
}
