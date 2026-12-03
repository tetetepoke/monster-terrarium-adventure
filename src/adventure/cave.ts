// 洞窟：島の丘にある洞穴（テラリウムで生き物が掘った洞穴と、崖にある天然の洞窟）の中。
// 入ると別の場所（洞窟の中だけの小さな世界）に切り替わる。くねった通路の奥に広間があり、
// 水晶が光り、奥には「洞窟のぬし」が棲む。ELEMENT 118 の移動制御は、天井（ceilingAt）のある地面として扱う。
import * as THREE from 'three';
import { random } from '../mt/world';
import { creatureView } from '../mt/creatures';
import { archetypeByName } from '../mt/bestiary';
import { lifeOf, type Genome } from '../mt/ecosystem';
import type { Ground } from '../e118/world/ground';
import { ColliderWorld } from '../e118/world/colliders';
import type { Target } from './world-view';

export type CaveFoe = { x: number; z: number; r: number; hp: number; max: number; name: string; alive: boolean; hit(power: number): boolean };

const HALF_W = 3.4, CHAMBER = 9;

export function buildCave(key: string, cleared: boolean, quality: 'low' | 'mid' | 'high') {
  let h = 0; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const rng = random(h);
  // ── 通路（くねりながら奥へ）と、奥の広間 ──
  const path: { x: number; z: number }[] = [{ x: 0, z: 0 }];
  let a = rng() * Math.PI * 2;
  for (let i = 0; i < 12; i++) {
    a += (rng() - .5) * 1.1;
    const p = path[path.length - 1];
    path.push({ x: p.x + Math.sin(a) * 6, z: p.z + Math.cos(a) * 6 });
  }
  const end = path[path.length - 1];
  const chamber = { x: end.x + Math.sin(a) * CHAMBER * .8, z: end.z + Math.cos(a) * CHAMBER * .8 };
  const distPath = (x: number, z: number) => {
    let best = Infinity;
    for (let i = 0; i + 1 < path.length; i++) {
      const p = path[i], q = path[i + 1], vx = q.x - p.x, vz = q.z - p.z, l2 = vx * vx + vz * vz;
      const t = Math.max(0, Math.min(1, ((x - p.x) * vx + (z - p.z) * vz) / l2));
      best = Math.min(best, Math.hypot(x - p.x - vx * t, z - p.z - vz * t));
    }
    return best;
  };
  /** 0未満なら通路・広間の中。 */
  const inside = (x: number, z: number) => Math.min(distPath(x, z) - HALF_W - Math.sin(x * .7 + z * .4) * .4, Math.hypot(x - chamber.x, z - chamber.z) - CHAMBER);
  const floorAt = (x: number, z: number) => Math.sin(x * .45) * Math.cos(z * .38) * .35 + Math.sin(x * 1.3 + z) * .08;
  const heightAt = (x: number, z: number) => { const d = inside(x, z); return floorAt(x, z) + (d > 0 ? Math.min(10, d * 7) : 0); };
  const ceilingAt = (x: number, z: number) => { const d = inside(x, z); return floorAt(x, z) + (Math.hypot(x - chamber.x, z - chamber.z) < CHAMBER ? 7.5 : 4.6) + Math.sin(x * .8 - z * .6) * .35 + (d > 0 ? Math.min(10, d * 7) : 0); };
  const xs = [...path.map((p) => p.x), chamber.x], zs = [...path.map((p) => p.z), chamber.z];
  const minX = Math.min(...xs) - 14, maxX = Math.max(...xs) + 14, minZ = Math.min(...zs) - 14, maxZ = Math.max(...zs) + 14;
  const ground: Ground = { heightAt, waterAt: () => null, ceilingAt, half: Math.max(maxX, -minX, maxZ, -minZ) + 4, spawn: { x: 0, z: 0 } };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07090b);
  scene.fog = new THREE.FogExp2(0x07090b, .045);
  scene.add(new THREE.HemisphereLight(0x5a6a80, 0x1a1410, .55));
  const torch = new THREE.PointLight(0xffb36a, 26, 22, 1.6);
  scene.add(torch);
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => { disposables.push(x); return x; };

  // ── 床・壁と天井（同じ格子を2枚：下は床と壁、上は天井） ──
  const cell = quality === 'low' ? .9 : .6;
  const nx = Math.ceil((maxX - minX) / cell), nz = Math.ceil((maxZ - minZ) / cell);
  const makeSheet = (top: boolean) => {
    const g = keep(new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, nx, nz));
    g.rotateX(-Math.PI / 2); g.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
    const pos = g.attributes.position as THREE.BufferAttribute, rgb: number[] = [];
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), d = inside(x, z);
      pos.setY(i, top ? ceilingAt(x, z) : heightAt(x, z));
      c.set(top ? 0x2a2622 : d > 0 ? 0x4e4a44 : 0x3a332c).multiplyScalar(.85 + Math.sin(x * 2.1 + z * 1.7) * .1);
      rgb.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, side: top ? THREE.BackSide : THREE.FrontSide })));
    m.receiveShadow = true;
    return m;
  };
  scene.add(makeSheet(false), makeSheet(true));
  // 入口の光（外へ出られる場所）
  const exitGlow = new THREE.Mesh(keep(new THREE.CircleGeometry(2.2, 20)), keep(new THREE.MeshBasicMaterial({ color: 0xbfe0c8, transparent: true, opacity: .25, side: THREE.DoubleSide })));
  exitGlow.rotation.x = -Math.PI / 2; exitGlow.position.set(0, floorAt(0, 0) + .05, 0); scene.add(exitGlow);
  const exitLight = new THREE.PointLight(0xcfe8d8, 8, 12); exitLight.position.set(0, 3, 0); scene.add(exitLight);

  // ── 水晶（叩くと水晶が取れる） ──
  const colliders = new ColliderWorld();
  const targets: Target[] = [];
  const crystalMat = keep(new THREE.MeshStandardMaterial({ color: 0xbfe0ff, emissive: 0x3a7ab8, emissiveIntensity: .9, roughness: .15, transparent: true, opacity: .85, flatShading: true }));
  const crystalGeo = keep(new THREE.OctahedronGeometry(1, 0));
  const spots = [...path.slice(3).filter((_, i) => i % 3 === 0), chamber];
  spots.forEach((p, i) => {
    const side = rng() * Math.PI * 2;
    const r = i === spots.length - 1 ? CHAMBER - 1.6 : HALF_W - .7;
    const x = p.x + Math.sin(side) * r, z = p.z + Math.cos(side) * r, y = heightAt(x, z);
    const g = new THREE.Group();
    for (let k = 0; k < 5; k++) {
      const m = new THREE.Mesh(crystalGeo, crystalMat);
      m.position.set((rng() - .5) * .8, .3 + rng() * .5, (rng() - .5) * .8); m.scale.set(.18, .5 + rng() * .5, .18); m.rotation.set(rng() - .5, rng() * 6, rng() - .5);
      g.add(m);
    }
    g.position.set(x, y, z); scene.add(g);
    if (i % 2 === 0) { const l = new THREE.PointLight(0x7ab8ff, 6, 9); l.position.set(x, y + 1.2, z); scene.add(l); }
    targets.push({ key: `${key}-crystal${i}`, kind: 'ore', ore: 'crystal', x, z, y, r: .7, top: y + 1.4 });
    colliders.add({ id: `crystal${i}`, kind: 'cyl', x, z, r: .6, bottom: y - 1, top: y + 1.3, tags: ['ore'] });
  });

  // ── 洞窟のぬし（ゴーレム）。倒すと、この洞窟は「踏破」になる ──
  const foes: CaveFoe[] = [];
  let boss: { view: ReturnType<typeof creatureView>; foe: CaveFoe; cool: number; solid: ReturnType<ColliderWorld['add']> } | undefined;
  const form = archetypeByName('ゴーレム');
  if (!cleared && form) {
    const genes: Genome = { head: .5, body: .6, size: 1, eyes: 2, eyeSize: .5, legs: 2, legLength: .5, arms: true, wings: 0, fins: false, tail: 0, horns: .2, ears: .2, fur: 0, scales: .3, shell: .8, hue: .08, pattern: .3, glow: .7, speed: 1, strength: 1, cold: .5, heat: .5, aquatic: 0, diet: 'meat', metabolism: 1, intelligence: .3, curiosity: .2, aggression: 1, social: 0, fertility: 0, lifespan: 200, immunity: 1, form: form.id };
    const self = { genes, age: lifeOf(genes) * .6, id: 4242, moving: false, action: 'walk' as const, sick: undefined, provisions: undefined };
    const view = creatureView(self);
    view.root.position.set(chamber.x, heightAt(chamber.x, chamber.z), chamber.z);
    scene.add(view.root);
    const foe: CaveFoe = {
      x: chamber.x, z: chamber.z, r: 1.4, hp: 120, max: 120, name: '洞窟のぬし', alive: true,
      hit(power) { if (!this.alive) return false; this.hp -= power; if (this.hp <= 0) { this.hp = 0; this.alive = false; return true; } return false; },
    };
    foes.push(foe);
    boss = { view, foe, cool: 0, solid: colliders.add({ id: 'cave-boss', kind: 'cyl', x: chamber.x, z: chamber.z, r: 1.3, bottom: -1, top: 4, dynamic: true, climbable: false }) };
    (boss as unknown as { self: typeof self }).self = self;
  }

  let t = 0, vanish = 1;
  function update(dt: number, player: THREE.Vector3, hurt: (n: number) => void) {
    t += dt;
    torch.position.set(player.x, player.y + 2.2, player.z);
    exitGlow.material.opacity = .2 + Math.sin(t * 2) * .06;
    if (!boss) return;
    const { view, foe } = boss;
    const self = (boss as unknown as { self: { moving: boolean; action: string } }).self;
    if (!foe.alive) {
      vanish = Math.max(0, vanish - dt * .8);
      view.update(t, false, true);
      if (vanish <= 0) { view.root.removeFromParent(); boss.solid.enabled = false; boss = undefined; }
      return;
    }
    const dx = player.x - foe.x, dz = player.z - foe.z, d = Math.hypot(dx, dz);
    const awake = d < 18;
    self.moving = awake && d > 2.3;
    if (self.moving) {
      const step = Math.min(dt * 1.9, d - 2.2);
      const nx2 = foe.x + dx / d * step, nz2 = foe.z + dz / d * step;
      if (inside(nx2, nz2) < -1) { foe.x = nx2; foe.z = nz2; }
    }
    boss.cool -= dt;
    if (awake && d < 2.8 && boss.cool <= 0) { boss.cool = 1.8; hurt(4); }
    view.root.position.set(foe.x, heightAt(foe.x, foe.z), foe.z);
    view.root.rotation.y = Math.atan2(dx, dz);
    view.update(t, false);
    view.root.scale.multiplyScalar(1.9);
    Object.assign(boss.solid, { x: foe.x, z: foe.z, bottom: heightAt(foe.x, foe.z) - .5, top: heightAt(foe.x, foe.z) + 3.5 });
  }

  return {
    scene, ground, colliders, targets, foes, update, chamber,
    /** 入口（出口）の近くか。 */
    atExit: (p: THREE.Vector3) => Math.hypot(p.x, p.z) < 2.6,
    get bossAlive() { return !!boss && boss.foe.alive; },
    dispose() { for (const d of disposables) d.dispose(); scene.clear(); },
  };
}
export type CaveLevel = ReturnType<typeof buildCave>;
