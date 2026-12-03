// 主人公のまわりの生き物を描く。モデルはテラリウムと同じ（mt/creatures.ts）で、
// 生態系（mt/ecosystem.ts）の個体の位置を地上の大きさへ引き伸ばして置く。
// 近くの個体には動く当たり判定を付け、主人公が生き物にめり込まないようにする。
import * as THREE from 'three';
import { creatureView } from '../mt/creatures';
import { bodyRadius } from '../mt/animal-shape';
import type { Creature, State } from '../mt/ecosystem';
import type { Collider, ColliderWorld } from '../e118/world/colliders';
import type { AdventureGround } from './ground';
import { HORIZONTAL as S, VERTICAL as V } from './scale';

/** これより遠い個体はモデルを作らない（m、初期値。画質設定で変わる）。霧で見えなくなる距離に合わせる。 */
const DRAW_RANGE = 120;
/** これより遠い個体は粗いモデルで描く（m）。 */
const DETAIL_RANGE = 38;
/** 当たり判定を付ける範囲（m）。 */
const SOLID_RANGE = 24;

type View = ReturnType<typeof creatureView> & { creature: Creature; leaving: boolean; lift: number; solid?: Collider; ring?: THREE.Mesh };
export type Mark = 'boss' | 'tamed' | 'hostile' | undefined;
const ringGeo = new THREE.RingGeometry(.9, 1.05, 28);
const ringMats = { boss: new THREE.MeshBasicMaterial({ color: 0xff6b4a, transparent: true, opacity: .8, side: THREE.DoubleSide, depthWrite: false }), tamed: new THREE.MeshBasicMaterial({ color: 0x8fe3ff, transparent: true, opacity: .75, side: THREE.DoubleSide, depthWrite: false }), hostile: new THREE.MeshBasicMaterial({ color: 0xffb04a, transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false }) };

export function creaturesLayer(scene: THREE.Scene, ground: AdventureGround, colliders: ColliderWorld, drawRange = DRAW_RANGE, shadows = false) {
  const views = new Map<number, View>();
  const spare: Collider[] = [];
  const group = new THREE.Group();
  scene.add(group);
  const range = drawRange;

  function remove(v: View) {
    group.remove(v.root);
    v.ring?.removeFromParent();
    v.dispose();
    if (v.solid) { v.solid.enabled = false; spare.push(v.solid); }
    views.delete(v.creature.id);
  }

  function update(state: State, focus: THREE.Vector3, nowSec: number, dt: number, markOf: (id: number) => Mark = () => undefined, hide?: number) {
    const alive = new Set<number>();
    for (const c of state.creatures) {
      const x = c.x * S, z = c.z * S;
      const d = Math.hypot(x - focus.x, z - focus.z);
      if (d > range) continue;
      alive.add(c.id);
      let v = views.get(c.id);
      if (!v) {
        v = Object.assign(creatureView(c), { creature: c, leaving: false, lift: 0 });
        v.root.position.set(x, ground.heightAt(x, z), z);
        v.root.rotation.y = c.angle;
        v.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = shadows; });
        views.set(c.id, v);
        group.add(v.root);
      }
      v.creature = c;
    }
    const k = 1 - Math.exp(-dt * 7);
    for (const v of [...views.values()]) {
      const c = v.creature;
      if (!alive.has(c.id)) v.leaving = true;
      const p = v.root.position;
      if (!v.leaving) {
        // 生態系は約13回/秒（地上ではさらにゆっくり）で進むので、描画では位置をなめらかに補う。
        const tx = c.x * S, tz = c.z * S;
        if (Math.hypot(p.x - tx, p.z - tz) > 12) { p.x = tx; p.z = tz; } else { p.x += (tx - p.x) * k; p.z += (tz - p.z) * k; }
        const tree = c.perch !== undefined ? state.trees?.find((t) => t.id === c.perch) : undefined;
        const lift = c.flying ? 3.2 : tree ? tree.height * 1.6 * (.18 + .82 * tree.growth) * .95 : 0;
        v.lift += (lift - v.lift) * k;
        const floor = ground.heightAt(p.x, p.z);
        const swimming = floor < -.14 * V && !c.flying;
        p.y = (swimming ? Math.max(floor, -.35) : floor) + v.lift;
        v.root.rotation.y += Math.atan2(Math.sin(c.angle - v.root.rotation.y), Math.cos(c.angle - v.root.rotation.y)) * k * 1.4;
      }
      const kind = state.species.find((s) => s.id === c.species);
      const holding = c.genes.arms && c.genes.intelligence > .4 && kind?.tools !== undefined;
      const armed = holding && kind?.weapons !== undefined;
      const leader = state.settlements?.some((t) => t.leader === c.id && t.abandoned === undefined) ?? false;
      const d = Math.hypot(p.x - focus.x, p.z - focus.z);
      const swimming = ground.heightAt(p.x, p.z) < -.14 * V && !c.flying;
      const visible = v.update(nowSec, d > DETAIL_RANGE, v.leaving, swimming, holding, !!c.flying, armed, leader);
      if (!visible && v.leaving) { remove(v); continue; }
      // ぬしは大きく、仲間・ぬし・向かってくる個体には足元に輪を出す。
      const mark = v.leaving ? undefined : markOf(c.id);
      if (mark === 'boss') v.root.scale.multiplyScalar(1.5);
      if (mark) {
        if (!v.ring) { v.ring = new THREE.Mesh(ringGeo, ringMats[mark]); v.ring.rotation.x = -Math.PI / 2; group.add(v.ring); }
        v.ring.material = ringMats[mark];
        const r = Math.max(.5, bodyRadius(c.genes) * (mark === 'boss' ? 2.4 : 1.6));
        v.ring.scale.setScalar(r); v.ring.position.set(p.x, ground.heightAt(p.x, p.z) + .06, p.z);
      } else if (v.ring) { v.ring.removeFromParent(); v.ring = undefined; }
      // 近くの個体だけ当たり判定を持つ（飛んでいる・木の上の個体は持たない）。
      const solid = !v.leaving && d < SOLID_RANGE && !c.flying && c.perch === undefined && !swimming && c.id !== hide;
      if (solid) {
        const r = Math.max(.18, bodyRadius(c.genes) * .8);
        if (!v.solid) v.solid = spare.pop() ?? colliders.add({ id: `creature${c.id}`, kind: 'cyl', x: p.x, z: p.z, r, bottom: p.y, top: p.y + 1, dynamic: true, cameraIgnore: true, climbable: false, tags: ['creature'] });
        Object.assign(v.solid, { x: p.x, z: p.z, r, bottom: p.y - .3, top: p.y + Math.max(.4, r * 2.2), enabled: true });
      } else if (v.solid) { v.solid.enabled = false; spare.push(v.solid); v.solid = undefined; }
    }
  }

  function clear() { for (const v of [...views.values()]) remove(v); }
  return { update, clear, get count() { return views.size; } };
}
