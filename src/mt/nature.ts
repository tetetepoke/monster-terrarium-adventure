// 木の生活環と自然災害（洪水・噴火・山火事）。生態系（ecosystem.ts）から1秒ごとに呼ばれる。
// 木は地形の障害物でもあるため、立っている木が変わるたびに land.obstacles を作り直す。
import { bodyRadius } from './animal-shape';
import type { Feature, Point, Settings, Terrain } from './world';
import type { Environment } from './environment';
import type { Creature, Food, LifeEvent, Nest, State } from './ecosystem';

import { disasterMark, MAX_TERRAIN_MARKS, snowPack, type TerrainMark } from './weathering';

export type Tree = Point & {
  id: number;
  /** 育ちきったときの高さ（m）。 */
  height: number;
  /** 育ち具合（0〜1）。0.35を超えると障害物になる。 */
  growth: number;
  age: number;
  /** 寿命（シミュレーション秒）。 */
  life: number;
  yaw: number; tint: number;
  /** 枯れた時刻。枯れ木はしばらく立ったまま残り、やがて倒れて消える。 */
  dead?: number;
  /** 火事や噴火で焼けた。 */
  burnt?: boolean;
  /** 実っている木の実の数（0〜4、小数は育ちかけ）。 */
  fruit?: number;
};
/** 実のなる木：広葉樹（海洋・氷雪の世界と針葉樹には実らない）。描画の針葉樹の判定と同じ。 */
export const fruitTree = (t: Pick<Tree, 'tint'>, biome: number) => biome !== 1 && biome !== 3 && t.tint >= .53;
export const MAX_FRUIT = 4;
export type DisasterKind = 'flood' | 'eruption' | 'wildfire';
export type Disaster = { kind: DisasterKind; x: number; z: number; radius: number; started: number; until: number };

export const disasterNames: Record<DisasterKind, string> = { flood: '洪水', eruption: '火山の噴火', wildfire: '山火事' };
/** 木の寿命の基準（シミュレーション秒）。約6〜9時間。 */
export const TREE_LIFE = 6 * 3600;
/** 苗木が育ちきるまでの時間。 */
export const TREE_GROW = 2400;
/** 枯れ木が倒れて消えるまでの時間。 */
export const SNAG_TIME = 1200;
/** 障害物になる育ち具合。 */
export const TREE_SOLID = .35;
const TREE_RADIUS = .45;
/** 洪水で水につかる土地の高さ。 */
export const FLOOD_LEVEL = .6;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

export function makeNature(land: Terrain, settings: Settings, state: State, rng: () => number, record: (e: LifeEvent) => void) {
  land.setMarks(state.landMarks??[]);
  function leaveMark(mark:TerrainMark){
    state.landMarks=[...(state.landMarks??[]).slice(1-MAX_TERRAIN_MARKS),mark];
    land.setMarks(state.landMarks);
  }
  // A deterministic sequence of rain-cut slopes and low places for deposits.
  function runoffSite(){
    const bearing=state.elapsed*.0137;
    for(let i=0;i<36;i++){
      const angle=bearing+i*2.39996, radius=land.base*(.23+(i%5)*.115);
      const x=Math.cos(angle)*radius,z=Math.sin(angle)*radius,h=land.baseHeight(x,z);
      if(h>.22&&h<2.9){
        const dx=land.baseHeight(x+1,z)-land.baseHeight(x-1,z);
        const dz=land.baseHeight(x,z+1)-land.baseHeight(x,z-1);
        if(Math.hypot(dx,dz)>.10)return {x,z,angle:Math.atan2(dz,dx)};
      }
    }
    return undefined;
  }
  const rocks = land.obstacles.filter(o => o.type !== 'tree');
  const spread = (p: Point) => ((p.x * 5.3 + p.z * 2.9) % 1 + 1) % 1;
  if (!state.trees) {
    state.trees = land.features.filter(f => f.type === 'tree').map((f, i) => ({
      id: i, x: f.x, z: f.z, height: f.height, growth: 1, yaw: f.yaw, tint: f.tint,
      life: TREE_LIFE * (1 + spread(f) * .5),
      // 初期の木の年齢はばらけさせ、いっせいに枯れないようにする。
      age: TREE_LIFE * spread({ x: f.z, z: f.x }) * .9,
    }));
    state.nextTree = state.trees.length;
  }
  state.nextTree ??= state.trees.reduce((m, t) => Math.max(m, t.id + 1), 0);
  const trees = () => state.trees!;
  const treeCap = Math.max(12, Math.round(trees().length * 1.25 + 5));

  /** 立っている木（育ち具合が一定以上）を障害物にする。scene も同じ land を使うため、カメラの衝突判定にも反映される。 */
  let version = 0;
  function syncObstacles() {
    version++;
    land.obstacles.length = 0;
    land.obstacles.push(...rocks);
    for (const t of trees()) if (t.growth >= TREE_SOLID) {
      land.obstacles.push({ x: t.x, z: t.z, type: 'tree', radius: TREE_RADIUS, height: t.height * t.growth, yaw: t.yaw, tint: t.tint } as Feature);
    }
  }
  syncObstacles();

  // 噴火口：地形で最も高い場所。
  let peak: Point = { x: 0, z: 0 }, top = -Infinity;
  for (let x = -land.half * .8; x <= land.half * .8; x += 1) for (let z = -land.half * .8; z <= land.half * .8; z += 1) {
    if (Math.hypot(x, z) > land.half * .8) continue;
    const h = land.height(x, z); if (h > top) { top = h; peak = { x, z }; }
  }
  const volcanic = settings.biome === 4 || settings.relief > 80;

  function chooseDisaster(env: Environment): Disaster | undefined {
    const options: { kind: DisasterKind; weight: number }[] = [];
    if (env.rain > .3 && settings.water > 20) options.push({ kind: 'flood', weight: 1 + env.rain * 2 });
    if (volcanic) options.push({ kind: 'eruption', weight: settings.biome === 4 ? 2 : .7 });
    const standing = trees().filter(t => t.dead === undefined && t.growth >= TREE_SOLID);
    if (standing.length && env.rain < .1 && env.temperature > 12 && settings.humidity < 75) options.push({ kind: 'wildfire', weight: env.storm > 0 ? 2 : .8 });
    if (!options.length) return undefined;
    let roll = rng() * options.reduce((s, o) => s + o.weight, 0), kind = options[0].kind;
    for (const o of options) { roll -= o.weight; if (roll <= 0) { kind = o.kind; break; } }
    const now = state.elapsed;
    if (kind === 'flood') return { kind, x: 0, z: 0, radius: land.half, started: now, until: now + 600 };
    if (kind === 'eruption') return { kind, x: peak.x, z: peak.z, radius: 5, started: now, until: now + 900 };
    const t = standing[Math.floor(rng() * standing.length)];
    return { kind, x: t.x, z: t.z, radius: 1, started: now, until: now + 300 };
  }

  /** 災害の影響範囲にいるか。洪水は低い土地、噴火と山火事は中心からの距離で決まる。 */
  function inDisaster(p: Point, d = state.disaster) {
    if (!d) return false;
    if (d.kind === 'flood') return land.height(p.x, p.z) < FLOOD_LEVEL && land.height(p.x, p.z) > -.14;
    return distance(p, d) < d.radius;
  }

  /** 生き物が避けるべき地点（逃げる先を決めるため）。 */
  function hazard(c: Creature): Point | undefined {
    const d = state.disaster;
    if (!d) return undefined;
    if (d.kind === 'flood') return inDisaster(c) ? { x: c.x * .8, z: c.z * .8 } : undefined;
    return distance(c, d) < d.radius + 2.5 ? { x: d.x, z: d.z } : undefined;
  }

  function burn(t: Tree) {
    if (t.dead === undefined) t.dead = state.elapsed;
    t.burnt = true;
  }

  let clock = 0;
  /** 木と災害を進める。生態系の step から毎回呼ばれ、約1秒ごとにまとめて処理する。 */
  function tick(dt: number, env: Environment) {
    clock += dt;
    if (clock < 1) return;
    const d = clock; clock = 0;
    state.packedSnow=snowPack(state.packedSnow??0,d,env);
    state.rainRunoff=Math.max(0,(state.rainRunoff??0)+d*(env.rain>.42?env.rain:-.18));
    if(state.rainRunoff>=180){
      state.rainRunoff=0;
      const site=runoffSite();
      if(site)leaveMark({...site,kind:'erosion',length:3.9,width:1.15,rise:-.46});
    }
    let changed = false;
    const list = trees();
    const seedlings: Tree[] = [];
    for (const t of list) {
      t.age += d;
      if (t.dead !== undefined) continue;
      // 苗木は育ち、障害物になる大きさに達するときは、その場に生き物や巣がないときだけ根を張る。
      if (t.growth < 1) {
        const next = Math.min(1, t.growth + d / TREE_GROW * (.3 + env.growth * .7));
        if (t.growth < TREE_SOLID && next >= TREE_SOLID) {
          const blocked = state.creatures.some(c => distance(c, t) < TREE_RADIUS + bodyRadius(c.genes) + .15) ||
            state.nests.some(n => distance(n, t) < 1);
          if (blocked) continue;
          state.food = state.food.filter(f => f.water || distance(f, t) > TREE_RADIUS + .4);
          changed = true;
        }
        t.growth = next;
      }
      if (t.age > t.life) { t.dead = state.elapsed; continue; }
      // 育ちきった木は、まれに近くへ苗木を落とす。
      if (t.growth >= 1 && env.growth > .3 && list.length + seedlings.length < treeCap && rng() < d / 1800 * (1 - (list.length + seedlings.length) / treeCap)) {
        for (let i = 0; i < 6; i++) {
          const a = rng() * Math.PI * 2, r = 2 + rng() * 3, x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r;
          if (land.height(x, z) > .4 && land.walkable(x, z, TREE_RADIUS + .2) && [...list, ...seedlings].every(o => distance(o, { x, z }) > 1.4)) {
            seedlings.push({ id: state.nextTree!++, x, z, height: 2.5 + rng() * 3.6, growth: .02, age: 0, life: TREE_LIFE * (1 + rng() * .5), yaw: rng() * 6.28, tint: rng() });
            break;
          }
        }
      }
    }
    // 枯れ木はやがて倒れて消える。
    const before = list.length;
    state.trees = list.filter(t => t.dead === undefined || state.elapsed - t.dead < SNAG_TIME).concat(seedlings);
    if (state.trees.length !== before + seedlings.length) changed = true;

    // 災害
    const now = state.elapsed;
    let dis = state.disaster ?? null;
    if (dis && (now >= dis.until || (dis.kind === 'wildfire' && env.rain > .4))) {
      if(dis.kind==='flood'){
        const shore=land.features.filter(f=>f.type==='reed'&&land.baseHeight(f.x,f.z)>.03);
        const deposit=shore[Math.floor(dis.started*1.71)%shore.length];
        if(deposit)leaveMark(disasterMark(dis,deposit));
      }else leaveMark(disasterMark(dis,dis));
      dis = state.disaster = null;
    }
    if (!dis && settings.disasters > 0 && rng() < d * settings.disasters / 100 / 3000) {
      const started = chooseDisaster(env);
      if (started) {
        dis = state.disaster = started;
        record({ t: now, type: 'disaster', id: -1, generation: state.history.generation, disaster: started.kind });
        if (started.kind === 'flood') {
          // 低い土地の巣と住居は水に流される・傷む。
          for (const n of state.nests) if (inDisaster(n, started)) n.strength -= (n.level ?? 1) >= 2 ? .4 : 1;
        }
      }
    }
    if (dis) {
      const progress = (now - dis.started) / (dis.until - dis.started);
      if (dis.kind === 'wildfire') dis.radius = 1 + 4.5 * Math.min(1, progress * 1.6);
      for (const c of state.creatures) if (inDisaster(c, dis)) {
        c.stress = Math.min(1, c.stress + d * .3);
        if (dis.kind !== 'flood') c.health = Math.max(0, c.health - d * (dis.kind === 'eruption' ? .012 : .012));
      }
      for (const f of state.food) if (!f.water && inDisaster(f, dis)) f.amount = Math.max(0, f.amount - d * (dis.kind === 'flood' ? .01 : .2));
      if (dis.kind !== 'flood') for (const t of state.trees) if (t.dead === undefined && distance(t, dis) < dis.radius) { burn(t); changed = true; }
      if (dis.kind !== 'flood') for (const n of state.nests) if (distance(n, dis) < dis.radius) n.strength -= d * .05;
    }
    if (changed) syncObstacles();
  }

  return { tick, hazard, inDisaster, peak, version: () => version, resync: syncObstacles };
}
export type Nature = ReturnType<typeof makeNature>;
export type { Food, Nest };
