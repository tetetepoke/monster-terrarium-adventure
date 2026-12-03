// 保存：IndexedDB の mtAdventure.world だけを使う（MONSTER TERRARIUM・ELEMENT 118 の保存には触れない）。
// 世界は1つ。テラリウムと同じ「最新」と「直前」の2世代を持ち、最新が壊れていたら直前を使う。
// 地形は保存せず、シードと初期設定から作り直す（テラリウムと同じ方式）。
import { valid as validWorld, migrate as migrateWorld } from './mt/snapshot';
import type { Settings } from './mt/world';
import type { State } from './mt/ecosystem';
import type { PlayerSave } from './adventure/adventure-mode';
import { validKit, type KitSave } from './adventure/kit';
import type { Remains } from './adventure/remains';
import type { WildSave } from './adventure/wildlife';
import type { CivSave } from './adventure/civilization';
import type { Quest } from './adventure/quests';
import type { Entry } from './adventure/chronicle';

export const PREFIX = 'mtAdventure.';
export const SAVE_VERSION = 1;
export type Mode = 'terrarium' | 'adventure';
export type AdventureSave = {
  version: 1; seed: number; settings: Settings; born: number; saved: number;
  /** 生態系の状態（MONSTER TERRARIUM の保存形式 版4 と同じ中身）。 */
  state: State;
  player?: PlayerSave;
  mode: Mode;
  /** 遊び方の設定（画質など）。 */
  options?: { quality?: 'low' | 'mid' | 'high' };
  /** 持ち物と装備（Phase 3）。 */
  kit?: KitSave;
  /** 生き物の亡きがら（箱庭の単位）。 */
  remains?: Remains[];
  /** 生き物との関係（仲間）と主人公の体力（Phase 4）。 */
  wild?: WildSave;
  /** 文明（金属・文明の段階、届けた鉱石、この世界の人間としての生まれ）（Phase 5）。 */
  civ?: CivSave;
  /** 冒険の記録：依頼・年代記・置いたたき火・踏破した洞窟（Phase 6）。 */
  story?: { quests?: { active?: Quest[]; completed?: number }; chronicle?: Entry[]; lastSeen?: number; campfires?: { x: number; z: number }[]; cleared?: string[] };
};

const asWorld = (s: AdventureSave) => ({ version: 4 as const, seed: s.seed, settings: s.settings, born: s.born, saved: s.saved, state: s.state });

export function validSave(v: unknown): v is AdventureSave {
  if (!v || typeof v !== 'object') return false;
  const s = v as AdventureSave;
  if (s.version !== SAVE_VERSION || (s.mode !== 'terrarium' && s.mode !== 'adventure')) return false;
  if (s.player && ![s.player.x, s.player.y, s.player.z, s.player.facing, s.player.yaw].every(Number.isFinite)) return false;
  if (s.options?.quality !== undefined && !['low', 'mid', 'high'].includes(s.options.quality)) return false;
  if (s.kit !== undefined && !validKit(s.kit)) return false;
  if (s.remains !== undefined && !Array.isArray(s.remains)) return false;
  if (s.wild !== undefined && (typeof s.wild !== 'object' || typeof s.wild.bonds !== 'object')) return false;
  return validWorld(asWorld(s));
}

/** 生態系の中身を、今の版の形に整える（テラリウムの移行処理をそのまま使う）。 */
function upgrade(s: AdventureSave): AdventureSave {
  const w = migrateWorld(asWorld(s));
  return w ? { ...s, state: w.state } : s;
}

let opened: Promise<IDBDatabase> | undefined;
function db() {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(PREFIX + 'world', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('saves');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
  return opened;
}

export async function loadSave(): Promise<AdventureSave | undefined> {
  const store = (await db()).transaction('saves').objectStore('saves');
  return new Promise((resolve, reject) => {
    const latest = store.get('current'), fallback = store.get('previous');
    fallback.onsuccess = () => {
      const chosen = validSave(latest.result) ? latest.result : validSave(fallback.result) ? fallback.result : undefined;
      if (chosen) resolve(upgrade(chosen));
      else if (latest.result !== undefined || fallback.result !== undefined) reject(new Error('Invalid saves'));
      else resolve(undefined);
    };
    store.transaction.onabort = () => reject(store.transaction.error);
  });
}

export async function writeSave(save: AdventureSave) {
  const copy: AdventureSave = JSON.parse(JSON.stringify(save));
  if (!validSave(copy)) throw new Error('Refusing to save an invalid world');
  const tx = (await db()).transaction('saves', 'readwrite');
  const store = tx.objectStore('saves');
  return new Promise<void>((resolve, reject) => {
    const get = store.get('current');
    get.onsuccess = () => {
      const active = get.result as AdventureSave | undefined;
      // 別のタブが新しい世界を作っていたら上書きしない。
      if (validSave(active) && (active.seed !== copy.seed || active.born !== copy.born || active.saved > copy.saved)) { tx.abort(); return; }
      if (validSave(active)) store.put(active, 'previous');
      store.put(copy, 'current');
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Save conflict'));
  });
}

/** この作品の世界だけを消す（他の作品の保存には触れない）。 */
export async function eraseSave() {
  const tx = (await db()).transaction('saves', 'readwrite');
  tx.objectStore('saves').clear();
  return new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); });
}
