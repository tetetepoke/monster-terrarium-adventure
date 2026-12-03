// 攻撃と採集：武器を振る（または弓で射る）。当たったものに応じて素材が取れる。
// - 木を叩く → 木の枝（斧なら確実）
// - 岩を叩く → 鋭い石・重い石
// - 鉱石を叩く → 鉱石（ハンマーなど打撃の強い道具が必要）
// - 生き物に当たる → 体力が減る（Phase 4）。倒すと亡きがらが残る。肉食・気の荒い個体・ぬしは反撃してくる
// 武器の性能（届く距離・攻撃の速さ・切る/叩く/突く）は ELEMENT 118 の製作の計算をそのまま使う。
import * as THREE from 'three';
import { toolMesh, weaponDimensions, type Tool } from '../e118/ch1/game/craft';
import type { State } from '../mt/ecosystem';
import { bodyRadius } from '../mt/animal-shape';
import type { Kit } from './kit';
import type { AdventureGround } from './ground';
import type { Target } from './world-view';
import { arrowMesh, bowMesh, shieldMesh } from './items';
import { HORIZONTAL as S } from './scale';
import type { Wildlife } from './wildlife';
import type { CaveFoe } from './cave';
import { archetype } from '../mt/bestiary';

type Stock = { left: number; next: number };
const STOCK = { tree: 3, rock: 4, ore: 3 } as const;
/** 取り尽くした場所が1つ回復するまでの時間（ミリ秒）。 */
const REGROW = 60_000;
const HARDNESS = { tree: 2, rock: 5, ore: 6 } as const;

export type HitReport = (text: string) => void;

export function combat(scene: THREE.Scene, kit: Kit, ground: Pick<AdventureGround, 'heightAt'>, say: HitReport, wild: Wildlife, foes: () => CaveFoe[] = () => [], onFoeDown: (f: CaveFoe) => void = () => {}) {
  const stocks = new Map<string, Stock>();
  const hand = new THREE.Group(), left = new THREE.Group();
  scene.add(hand, left);
  const pivot = new THREE.Group();
  hand.add(pivot);
  let held: THREE.Object3D | null = null, heldKey = '';
  let bow: THREE.Object3D | null = null, shield: THREE.Object3D | null = null;
  let swing = -1, swingLen = .5, struck = false;
  const arrows: { mesh: THREE.Object3D; pos: THREE.Vector3; vel: THREE.Vector3; life: number; stuck: boolean; spread: number; power: number }[] = [];

  function refreshHeld() {
    const w = kit.weapon;
    const key = (w ? JSON.stringify(w.design) : '') + (kit.bowOn ? 'bow' : '') + (kit.shieldOn ? 'shield' : '') + (kit.shield?.boned ? 'b' : '');
    if (key === heldKey) return;
    heldKey = key;
    for (const o of [held, bow, shield]) o?.removeFromParent();
    held = w && !kit.bowOn ? toolMesh(w.design) : null;
    if (held) pivot.add(held);
    bow = kit.bowOn && kit.bow ? bowMesh() : null;
    if (bow) { bow.rotation.y = Math.PI / 2; left.add(bow); }
    shield = kit.shieldOn && kit.shield && !kit.bowOn ? shieldMesh(kit.shield.boned) : null;
    if (shield) { shield.position.set(0, 0, .08); shield.rotation.y = Math.PI / 2; left.add(shield); }
  }

  const reachOf = (w: Tool | null) => w ? .55 + weaponDimensions(w.design).tip : .9;

  function stockOf(t: Target) {
    let s = stocks.get(t.key);
    const now = performance.now();
    if (!s) { s = { left: STOCK[t.kind], next: 0 }; stocks.set(t.key, s); }
    while (s.left < STOCK[t.kind] && s.next && now >= s.next) { s.left++; s.next = s.left < STOCK[t.kind] ? s.next + REGROW : 0; }
    return s;
  }
  function take(t: Target) { const s = stockOf(t); s.left--; if (!s.next) s.next = performance.now() + REGROW; }

  /** 当たったものから素材を取る。 */
  function harvest(t: Target, w: Tool | null) {
    const s = stockOf(t);
    const cut = w?.stats.cut ?? 0, impact = w?.stats.impact ?? .6;
    if (t.kind === 'ore' && t.ore === 'crystal' && !w) { say('素手では割れない。道具で叩こう'); return; }
    if (t.kind === 'ore' && t.ore !== 'crystal' && impact < 2) { say('硬くて欠けない。ハンマーのような、叩く力の強い道具が必要です'); return; }
    if (s.left <= 0) { say(t.kind === 'tree' ? 'この木からは、しばらく枝が取れない' : 'ここからは、しばらく何も取れない'); return; }
    let got: string[] = [];
    if (t.kind === 'tree') {
      const chance = cut >= 2 ? 1 : w ? .65 : .5;
      if (Math.random() < chance) got = ['mta_branch'];
      if (cut >= 3 && Math.random() < .4) got.push('mta_branch');
    } else if (t.kind === 'rock') {
      const chance = impact >= 2 ? .9 : w ? .6 : .45;
      if (Math.random() < chance) got = [Math.random() < .55 ? 'mta_flint' : 'mta_rock'];
    } else got = [t.ore === 'copper' ? 'mta_copper_ore' : t.ore === 'crystal' ? 'mta_crystal' : 'mta_iron_ore'];
    if (w) {
      const broke = kit.wear(HARDNESS[t.kind]);
      if (broke) say(`${broke}が壊れた`);
    }
    if (!got.length) { say(t.kind === 'tree' ? '枝は落ちてこなかった' : '小さなかけらしか取れなかった'); return; }
    take(t);
    for (const id of got) kit.add(id);
    const names = got.map((id) => ({ mta_branch: '木の枝', mta_flint: '鋭い石', mta_rock: '重い石', mta_copper_ore: '銅の鉱石', mta_iron_ore: '鉄の鉱石', mta_crystal: '水晶' } as Record<string, string>)[id]);
    say(`${names.join('・')}を手に入れた`);
  }

  /** 生き物に当たったか調べ、当たれば体力を減らす。 */
  function strike(state: State, cx: number, cz: number, from: { x: number; z: number }, power: number) {
    const foe = foes().find((f) => f.alive && Math.hypot(f.x - cx, f.z - cz) < f.r + .8);
    if (foe) {
      const down = foe.hit(power);
      say(down ? `${foe.name}を倒した！` : `${foe.name}に当たった（${Math.round(power)}）`);
      if (down) onFoeDown(foe);
      return true;
    }
    const c = state.creatures.find((k) => k.health > 0 && !k.flying && Math.hypot(k.x * S - cx, k.z * S - cz) < bodyRadius(k.genes) + .6);
    if (!c) return false;
    if (wild.tamed(c.id)) { say(`「${wild.nameOf(c)}」は仲間だ`); return true; }
    if ((archetype(c.genes.form)?.primate ?? 0) >= 3) { say('この世界の人には攻撃しない'); return true; }
    const boss = wild.bosses.has(c.id);
    const killed = wild.damage(state, c, power, from);
    const name = boss ? `${archetype(c.genes.form)?.name ?? '生き物'}のぬし` : archetype(c.genes.form)?.name ?? '生き物';
    say(killed ? `${name}を倒した。亡きがらから素材を拾える` : `${name}に当たった（${Math.round(power)}）`);
    return true;
  }

  /** 攻撃ボタン。 */
  function attack(state: State, pos: THREE.Vector3, facing: number, aim: THREE.Vector3, targets: Target[]) {
    if (kit.bowOn) return shoot(pos, aim);
    if (swing >= 0) return;
    const w = kit.weapon;
    swingLen = w ? .48 / Math.max(.5, w.stats.attackSpeed) : .34;
    swing = 0; struck = false;
    pendingHit = () => {
      const reach = reachOf(w);
      const fx = Math.sin(facing), fz = Math.cos(facing);
      // 前方 ±70° の、届くものの中でいちばん近いもの。
      let best: Target | undefined, bestD = Infinity;
      for (const t of targets) {
        const dx = t.x - pos.x, dz = t.z - pos.z, d = Math.hypot(dx, dz) - t.r;
        if (d > reach || pos.y + 1.4 < t.y - .5 || pos.y > t.top) continue;
        if ((dx * fx + dz * fz) / Math.max(.01, Math.hypot(dx, dz)) < Math.cos(1.2) && d > .2) continue;
        if (d < bestD) { bestD = d; best = t; }
      }
      const cx = pos.x + fx * reach * .7, cz = pos.z + fz * reach * .7;
      if (strike(state, cx, cz, pos, w ? w.stats.attack : 3)) { if (w) { const broke = kit.wear(3); if (broke) say(`${broke}が壊れた`); } return; }
      if (best) harvest(best, w);
    };
  }
  let pendingHit: (() => void) | null = null;

  function shoot(pos: THREE.Vector3, aim: THREE.Vector3) {
    if (swing >= 0) return;
    const feather = kit.takeArrow();
    if (feather === undefined) { say(kit.bow ? '矢がない。ポーチで矢を作れます' : '弓が壊れた'); return; }
    swing = 0; swingLen = .45; struck = true;
    const mesh = arrowMesh(feather);
    const start = new THREE.Vector3(pos.x, pos.y + 1.45, pos.z).addScaledVector(new THREE.Vector3(aim.x, 0, aim.z).normalize(), .5);
    const dir = aim.clone().normalize();
    dir.y += .06;
    const spread = feather ? .015 : .07;
    dir.x += (Math.random() - .5) * spread; dir.y += (Math.random() - .5) * spread; dir.z += (Math.random() - .5) * spread;
    arrows.push({ mesh, pos: start, vel: dir.normalize().multiplyScalar(36), life: 12, stuck: false, spread, power: feather ? 9 : 7 });
    scene.add(mesh);
  }

  function update(dt: number, state: State, pos: THREE.Vector3, facing: number, targets: Target[]) {
    refreshHeld();
    // 手（体の右側）と左手の位置
    const s = Math.sin(facing), c = Math.cos(facing);
    hand.position.set(pos.x - c * .32 + s * .14, pos.y + 1.0, pos.z + s * .32 + c * .14);
    left.position.set(pos.x + c * .34 + s * .12, pos.y + 1.05, pos.z - s * .34 + c * .12);
    hand.rotation.set(0, facing, 0); left.rotation.set(0, facing, 0);
    if (swing >= 0) {
      swing += dt;
      const p = Math.min(1, swing / swingLen);
      // 振りかぶる → 振り下ろす → 戻す
      pivot.rotation.x = p < .35 ? THREE.MathUtils.lerp(.9, -1.5, p / .35) : p < .6 ? THREE.MathUtils.lerp(-1.5, 1.3, (p - .35) / .25) : THREE.MathUtils.lerp(1.3, .9, (p - .6) / .4);
      if (!struck && p >= .5) { struck = true; pendingHit?.(); pendingHit = null; }
      if (p >= 1) swing = -1;
    } else pivot.rotation.x = .9;
    if (bow) bow.rotation.set(0, Math.PI / 2, swing >= 0 ? -.2 : 0);
    // 矢
    for (let i = arrows.length - 1; i >= 0; i--) {
      const a = arrows[i];
      a.life -= dt;
      if (!a.stuck) {
        const prev = a.pos.clone();
        a.vel.y -= 9.8 * .55 * dt;
        a.pos.addScaledVector(a.vel, dt);
        let hit = false;
        if (a.pos.y < ground.heightAt(a.pos.x, a.pos.z)) { hit = true; a.pos.y = ground.heightAt(a.pos.x, a.pos.z) + .05; }
        for (const t of targets) {
          if (t.kind !== 'tree') continue;
          if (Math.hypot(a.pos.x - t.x, a.pos.z - t.z) < t.r + .05 && a.pos.y > t.y && a.pos.y < t.top) { hit = true; break; }
        }
        if (!hit && a.pos.y < ground.heightAt(a.pos.x, a.pos.z) + 2.5 && strike(state, a.pos.x, a.pos.z, prev, a.power)) { hit = true; a.life = .05; }
        if (hit) a.stuck = true;
        a.mesh.position.copy(a.pos);
        a.mesh.lookAt(a.pos.clone().add(a.vel));
      }
      if (a.life <= 0) { a.mesh.removeFromParent(); arrows.splice(i, 1); }
    }
  }

  return { attack, update, get swinging() { return swing >= 0; }, reachOf };
}
