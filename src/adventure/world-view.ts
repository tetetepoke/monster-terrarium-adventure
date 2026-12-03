// アドベンチャーモードの景色：地形・海・草花・岩・木・食べ物の草・巣と集落・遠くの島・空と光。
// 形と色はテラリウム（mt/scene.ts）のローポリ調をそのまま地上の大きさへ引き伸ばす。
// 木・食べ物・巣は生態系の状態から描き直すので、テラリウムで育った森や集落がそのまま見える。
import * as THREE from 'three';
import { random, type Settings, type Terrain } from '../mt/world';
import type { State } from '../mt/ecosystem';
import { SNAG_TIME } from '../mt/nature';
import type { Environment } from '../mt/environment';
import type { Collider, ColliderWorld } from '../e118/world/colliders';
import type { AdventureGround } from './ground';
import { HORIZONTAL as S } from './scale';
import { RIVER_WIDTH } from './ground';
import { Chunked } from './chunked';

/** 木や草を分けるマス目の数（一辺）。 */
const CHUNKS = 4;

export type Quality = 'low' | 'mid' | 'high';
export const QUALITY = {
  low: { ratio: 1, shadow: 0, seg: 150, tufts: 1400, range: 80, creatureShadow: false },
  mid: { ratio: 1.4, shadow: 1024, seg: 200, tufts: 2800, range: 100, creatureShadow: false },
  high: { ratio: 2, shadow: 2048, seg: 280, tufts: 6500, range: 125, creatureShadow: true },
} as const;

/** 木の高さの倍率（箱庭の木 2.5〜6.3 → 地上 4〜10 m）。 */
const TREE = 1.6;
/** テラリウムの木1本が地上で表す木立の本数（親の木を含む）。箱庭で茂った森を、地上でも森に見せる。 */
const GROVE = 4;
/** 岩の大きさの倍率。 */
const ROCK = 2.4;

const palettes = [
  [0x53743d, 0x9eac65, 0x284e35], [0x84a46f, 0xb8bf85, 0x3a7767],
  [0xb98a50, 0xe6b777, 0x8f7348], [0xa6bbc3, 0xe6eff2, 0x537962],
  [0x4a403b, 0x8c7562, 0x754539], [0x3b7247, 0x9cac60, 0x185541],
  [0x6e914e, 0xb5bf74, 0x436645], [0x537a44, 0x8d9d63, 0x245c49],
  [0x666866, 0x988e7c, 0x535875], [0x646794, 0xa4a6cc, 0x385c8e],
  [0x598257, 0xabb470, 0x36665c],
];

type Sway = { value: number };
/** 叩いたり拾ったりできるもの（地上の座標、m）。 */
export type Target = { key: string; kind: 'tree' | 'rock' | 'ore'; x: number; z: number; y: number; r: number; top: number; ore?: 'copper' | 'iron' | 'crystal' };
export type RemainsView = { x: number; z: number; size: number };
function swaying(mat: THREE.MeshStandardMaterial, time: Sway, amount: number) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.swayTime = time;
    shader.vertexShader = 'uniform float swayTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float swayBase = instanceMatrix[3].x * .31 + instanceMatrix[3].z * .23;
      #else
        float swayBase = 0.;
      #endif
      float swayH = max(position.y + .5, 0.);
      transformed.x += sin(swayTime * 1.7 + swayBase) * ${amount.toFixed(3)} * swayH;
      transformed.z += cos(swayTime * 1.3 + swayBase * 1.4) * ${(amount * .6).toFixed(3)} * swayH;`);
  };
}

export function adventureWorld(scene: THREE.Scene, land: Terrain, settings: Settings, seed: number, ground: AdventureGround, colliders: ColliderWorld, quality: Quality) {
  const Q = QUALITY[quality];
  const rng = random(seed ^ 0x5eed);
  const [soil, grass, leaves] = palettes[settings.biome === 11 ? Math.floor(random(seed ^ 8129)() * palettes.length) : settings.biome];
  const time: Sway = { value: 0 };
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => { disposables.push(x); return x; };

  // ── 空と光 ──
  const sky = new THREE.Color(0x89aaa1);
  scene.background = sky;
  scene.fog = new THREE.FogExp2(0x89aaa1, .0058);
  const hemi = new THREE.HemisphereLight(0xfff6cf, 0x536b5e, 1.9);
  const sun = new THREE.DirectionalLight(0xffe3ae, 2.2);
  sun.castShadow = Q.shadow > 0;
  if (Q.shadow) sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -38; sc.right = sc.top = 38; sc.near = 1; sc.far = 220;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  const moon = new THREE.DirectionalLight(0xb8cdf0, 0);
  scene.add(hemi, sun, sun.target, moon);

  // ── 地形 ──
  const span = ground.limitRadius + 3 * S;
  const seg = Q.seg;
  const geo = keep(new THREE.PlaneGeometry(span * 2, span * 2, seg, seg));
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const rgb: number[] = [];
  const shade = new THREE.Color(), soilC = new THREE.Color(soil), grassC = new THREE.Color(grass);
  const rockC = new THREE.Color(0x7f8178), gravelC = new THREE.Color(0x8d8a72);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const uh = ground.unitHeight(x / S, z / S);
    pos.setY(i, ground.heightAt(x, z));
    const ripple = Math.sin(x * .09 + z * .06) * Math.cos(z * .11) + rng() * .28;
    if (uh < .31) shade.set(uh < -.3 ? 0x4b796a : 0xa9ab76);
    else shade.copy(soilC).lerp(grassC, THREE.MathUtils.clamp(.32 + ripple * .23 + (uh - 1) * .063, 0, 1));
    // 崖の岩肌と、川底・川岸の砂利。
    const cliff = ground.cliffAt(x, z);
    if (cliff > 0) shade.lerp(rockC.clone().multiplyScalar(.86 + ripple * .1), Math.min(1, cliff * 1.4));
    const rd = ground.riverDistance(x, z);
    if (rd < RIVER_WIDTH * 1.4) shade.lerp(gravelC, 1 - THREE.MathUtils.smoothstep(rd, RIVER_WIDTH * .5, RIVER_WIDTH * 1.4));
    rgb.push(shade.r, shade.g, shade.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geo.computeVertexNormals();
  const groundMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  // 地形はマス目に分けて置く：カメラの後ろのマスは描かれない（法線は分ける前に島全体で計算したので継ぎ目は出ない）。
  {
    const T = 4, verts = seg + 1;
    const P = geo.attributes.position.array as Float32Array, Nn = geo.attributes.normal.array as Float32Array, Cc = geo.attributes.color.array as Float32Array;
    for (let ty = 0; ty < T; ty++) for (let tx = 0; tx < T; tx++) {
      const x0 = Math.round(tx * seg / T), x1 = Math.round((tx + 1) * seg / T), y0 = Math.round(ty * seg / T), y1 = Math.round((ty + 1) * seg / T);
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      const tp = new Float32Array(w * h * 3), tn = new Float32Array(w * h * 3), tc = new Float32Array(w * h * 3);
      let top = -Infinity;
      for (let iy = 0; iy < h; iy++) for (let ix = 0; ix < w; ix++) {
        const src = ((y0 + iy) * verts + x0 + ix) * 3, dst = (iy * w + ix) * 3;
        for (let k = 0; k < 3; k++) { tp[dst + k] = P[src + k]; tn[dst + k] = Nn[src + k]; tc[dst + k] = Cc[src + k]; }
        top = Math.max(top, P[src + 1]);
      }
      if (top < -4) continue; // 深い海の底だけのマスは見えないので置かない
      const index: number[] = [];
      for (let iy = 0; iy < h - 1; iy++) for (let ix = 0; ix < w - 1; ix++) {
        const a = iy * w + ix, b = a + w, c = b + 1, d = a + 1;
        index.push(a, b, d, b, c, d);
      }
      const tile = keep(new THREE.BufferGeometry());
      tile.setAttribute('position', new THREE.BufferAttribute(tp, 3));
      tile.setAttribute('normal', new THREE.BufferAttribute(tn, 3));
      tile.setAttribute('color', new THREE.BufferAttribute(tc, 3));
      tile.setIndex(index);
      tile.computeBoundingSphere();
      const mesh = new THREE.Mesh(tile, groundMat);
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
    geo.dispose();
  }

  // ── 海と湖（同じ水面） ──
  const waterMat = keep(new THREE.MeshStandardMaterial({ color: 0x1f6f64, roughness: .18, metalness: .05, transparent: true, opacity: .8 }));
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.waveTime = time;
    shader.vertexShader = 'varying vec3 wPos;\n' + shader.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nwPos = (modelMatrix * vec4(transformed, 1.)).xyz;');
    shader.fragmentShader = 'uniform float waveTime; varying vec3 wPos;\n' + shader.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      float wa = sin(wPos.x * .21 + wPos.z * .35 + waveTime * 1.23);
      float wb = sin(wPos.x * .36 - wPos.z * .24 - waveTime * .88);
      normal = normalize(normal + vec3(wa * .09, 0., wb * .11));`);
  };
  const water = new THREE.Mesh(keep(new THREE.PlaneGeometry(4000, 4000)), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.renderOrder = 2;
  scene.add(water);

  // ── 川（流れる水面） ──
  if (ground.river.length > 1) {
    const pts = ground.river, positions: number[] = [], along: number[] = [], index: number[] = [];
    let dist = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l, nz = dx / l, w = RIVER_WIDTH * .82;
      if (i) dist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      const y = Math.max(-.05, ground.baseHeightAt(pts[i].x, pts[i].z) - .28);
      positions.push(pts[i].x + nx * w, y, pts[i].z + nz * w, pts[i].x - nx * w, y, pts[i].z - nz * w);
      along.push(dist, dist);
      if (i) { const k = i * 2; index.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
    const rg = keep(new THREE.BufferGeometry());
    rg.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    rg.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
    rg.setIndex(index); rg.computeVertexNormals();
    const riverMat = keep(new THREE.MeshStandardMaterial({ color: 0x2b7f73, roughness: .15, transparent: true, opacity: .82, side: THREE.DoubleSide }));
    riverMat.onBeforeCompile = (shader) => {
      shader.uniforms.waveTime = time;
      shader.vertexShader = 'attribute float along; varying float vAlong; varying vec3 rPos;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = along; rPos = position;');
      shader.fragmentShader = 'uniform float waveTime; varying float vAlong; varying vec3 rPos;\n' + shader.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        float fa = sin(vAlong * .9 - waveTime * 4.2 + rPos.x * .3);
        float fb = sin(vAlong * 1.7 - waveTime * 5.6 - rPos.z * .4);
        normal = normalize(normal + vec3(fa * .12, 0., fb * .12));`).replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb += vec3(.25) * pow(max(0., sin(vAlong * 1.3 - waveTime * 5. + rPos.x)), 12.);`);
    };
    const riverMesh = new THREE.Mesh(rg, riverMat);
    riverMesh.renderOrder = 3;
    scene.add(riverMesh);
  }

  // ── 遠くの島（霧に溶けない遠景。色は空に合わせて毎フレーム変える） ──
  const farMat = keep(new THREE.MeshBasicMaterial({ color: 0x6d8a86, fog: false }));
  const farGeo = keep(new THREE.ConeGeometry(1, 1, 7, 2));
  const fars = new THREE.InstancedMesh(farGeo, farMat, 9);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + rng() * .5, r = 720 + rng() * 420;
    dummy.position.set(Math.cos(a) * r, -6, Math.sin(a) * r);
    dummy.scale.set(120 + rng() * 160, 50 + rng() * 120, 110 + rng() * 140);
    dummy.rotation.set(0, rng() * 6, 0);
    dummy.updateMatrix(); fars.setMatrixAt(i, dummy.matrix);
  }
  scene.add(fars);

  // ── 岩（地形の特徴から。テラリウムの生き物もよける障害物） ──
  const rocks = land.features.filter((f) => f.type === 'rock');
  const rockTargets: Target[] = [];
  const rockMesh = new THREE.InstancedMesh(keep(new THREE.DodecahedronGeometry(1, 0)), keep(new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true })), Math.max(1, rocks.length));
  rocks.forEach((f, i) => {
    const x = f.x * S, z = f.z * S, y = ground.heightAt(x, z);
    const r = f.radius * ROCK, h = f.height * .65 * ROCK * 1.6;
    dummy.position.set(x, y + h * .18, z); dummy.scale.set(r, h, r * .82); dummy.rotation.set(0, f.yaw, 0); dummy.updateMatrix();
    rockMesh.setMatrixAt(i, dummy.matrix);
    rockMesh.setColorAt(i, new THREE.Color(0x748279).lerp(new THREE.Color(0xadb296), f.tint * .62));
    colliders.add({ id: `rock${i}`, kind: 'cyl', x, z, r: r * .82, bottom: y - 2, top: y + h * 1.05, tags: ['rock'] });
    rockTargets.push({ key: `rock${i}`, kind: 'rock', x, z, y, r: r * .82, top: y + h });
  });
  rockMesh.castShadow = rockMesh.receiveShadow = true;
  scene.add(rockMesh);

  // ── 鉱石の露頭（崖のふもとや丘に。銅は緑、鉄は赤茶） ──
  const oreTargets: Target[] = [];
  for (let tries = 0; tries < 4000 && oreTargets.length < 12; tries++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * ground.shoreRadius * .9;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (ground.waterAt(x, z) !== null || ground.cliffAt(x, z) > .05 || ground.riverDistance(x, z) < 8) continue;
    const nearCliff = [0, 1, 2, 3, 4, 5].some((k) => ground.cliffAt(x + Math.sin(k) * 5, z + Math.cos(k) * 5) > .4);
    if (!nearCliff && ground.baseHeightAt(x, z) < 6) continue;
    if (oreTargets.some((o) => Math.hypot(o.x - x, o.z - z) < 25)) continue;
    const y = ground.heightAt(x, z), size = 1 + rng() * .5;
    oreTargets.push({ key: `ore${oreTargets.length}`, kind: 'ore', x, z, y, r: size, top: y + size * 1.1, ore: rng() < .55 ? 'copper' : 'iron' });
  }
  const oreMesh = new THREE.InstancedMesh(keep(new THREE.DodecahedronGeometry(1, 0)), keep(new THREE.MeshStandardMaterial({ roughness: .75, flatShading: true })), Math.max(1, oreTargets.length * 3));
  const veinMesh = new THREE.InstancedMesh(keep(new THREE.OctahedronGeometry(1, 0)), keep(new THREE.MeshStandardMaterial({ roughness: .3, metalness: .5, flatShading: true })), Math.max(1, oreTargets.length * 5));
  let on = 0, vn = 0;
  for (const o of oreTargets) {
    for (let k = 0; k < 3; k++) {
      dummy.position.set(o.x + (k - 1) * o.r * .5, o.y + o.r * (.35 - Math.abs(k - 1) * .15), o.z + Math.sin(k * 2.1) * o.r * .3);
      dummy.scale.set(o.r * (k === 1 ? 1 : .7), o.r * (k === 1 ? .95 : .6), o.r * .8); dummy.rotation.set(k, k * 1.7, 0); dummy.updateMatrix();
      oreMesh.setMatrixAt(on, dummy.matrix); oreMesh.setColorAt(on++, new THREE.Color(0x6f706a));
    }
    for (let k = 0; k < 5; k++) {
      const a = k * 1.26;
      dummy.position.set(o.x + Math.cos(a) * o.r * .6, o.y + o.r * (.4 + (k % 2) * .35), o.z + Math.sin(a) * o.r * .55);
      dummy.scale.setScalar(.12 + (k % 3) * .05); dummy.rotation.set(k, a, 0); dummy.updateMatrix();
      veinMesh.setMatrixAt(vn, dummy.matrix); veinMesh.setColorAt(vn++, new THREE.Color(o.ore === 'copper' ? 0x4fb08a : 0xb0553a));
    }
    colliders.add({ id: o.key, kind: 'cyl', x: o.x, z: o.z, r: o.r * 1.05, bottom: o.y - 1, top: o.top, tags: ['ore'] });
  }
  oreMesh.count = on; veinMesh.count = vn;
  oreMesh.castShadow = oreMesh.receiveShadow = veinMesh.castShadow = true;
  scene.add(oreMesh, veinMesh);

  // ── 洞窟の入口（崖のふもとの天然の洞窟と、生き物が丘に掘った洞穴） ──
  type Entrance = { key: string; x: number; z: number; y: number; yaw: number };
  const natural: Entrance[] = [];
  for (let tries = 0; tries < 3000 && natural.length < 2; tries++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * ground.shoreRadius * .85;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (ground.cliffAt(x, z) < .7) continue;
    const e = .6, gx = ground.heightAt(x + e, z) - ground.heightAt(x - e, z), gz = ground.heightAt(x, z + e) - ground.heightAt(x, z - e), l = Math.hypot(gx, gz) || 1;
    const bx = x - gx / l * 2.2, bz = z - gz / l * 2.2;
    if (ground.waterAt(bx, bz) !== null || ground.cliffAt(bx, bz) > .3 || natural.some((n) => Math.hypot(n.x - bx, n.z - bz) < 60)) continue;
    natural.push({ key: `cave-n${natural.length}`, x: bx, z: bz, y: ground.heightAt(bx, bz), yaw: Math.atan2(-gx / l, -gz / l) });
  }
  const archGeo = keep(new THREE.CylinderGeometry(1.7, 1.7, .6, 16, 1, false, -Math.PI / 2, Math.PI));
  const darkMat = keep(new THREE.MeshBasicMaterial({ color: 0x050606 }));
  const archStone = keep(new THREE.TorusGeometry(1.85, .35, 5, 14, Math.PI));
  const stoneMat = keep(new THREE.MeshStandardMaterial({ color: 0x6a6660, roughness: 1, flatShading: true }));
  const entranceGroup = new THREE.Group(); scene.add(entranceGroup);
  let entrancesShown = '';
  let entrances: Entrance[] = [];
  function drawEntrances(state: State) {
    const dug = (state.caves ?? []).filter((c) => c.progress >= 1).map((c) => {
      const x = c.x * S, z = c.z * S;
      return { key: `cave-d${c.id}`, x, z, y: ground.heightAt(x, z), yaw: c.yaw };
    });
    const list = [...natural, ...dug];
    const k = list.map((e) => e.key).join(',');
    if (k === entrancesShown) return;
    entrancesShown = k; entrances = list;
    entranceGroup.clear();
    for (const e of list) {
      const g = new THREE.Group();
      const hole = new THREE.Mesh(archGeo, darkMat); hole.rotation.x = Math.PI / 2; hole.rotation.z = Math.PI; hole.position.y = 0; g.add(hole);
      const ring = new THREE.Mesh(archStone, stoneMat); ring.position.set(0, 0, .25); g.add(ring);
      g.position.set(e.x, e.y - .05, e.z); g.rotation.y = e.yaw;
      entranceGroup.add(g);
    }
  }

  // ── 生き物の亡きがら（骨）。自然に死んだ生き物が残し、素材になる ──
  const boneMat = keep(new THREE.MeshStandardMaterial({ color: 0xe6dcc4, roughness: .8 }));
  const boneMesh = new THREE.InstancedMesh(keep(new THREE.CapsuleGeometry(.05, .5, 3, 6)), boneMat, 240);
  boneMesh.count = 0; boneMesh.castShadow = true; scene.add(boneMesh);
  function drawRemains(list: RemainsView[]) {
    let k = 0;
    for (const r of list) {
      const y = ground.heightAt(r.x, r.z);
      for (let j = 0; j < 6 && k < boneMesh.instanceMatrix.count; j++) {
        const a = j * 1.9 + r.x;
        dummy.position.set(r.x + Math.cos(a) * .25 * r.size, y + .06, r.z + Math.sin(a) * .25 * r.size);
        dummy.scale.set(r.size, r.size * (.5 + (j % 3) * .25), r.size); dummy.rotation.set(Math.PI / 2, 0, a); dummy.updateMatrix();
        boneMesh.setMatrixAt(k++, dummy.matrix);
      }
    }
    boneMesh.count = k; boneMesh.instanceMatrix.needsUpdate = true;
  }

  // ── 草・葦・花 ──
  const tuftCount = Q.tufts;
  const tuftMat = keep(new THREE.MeshStandardMaterial({ roughness: .9 }));
  swaying(tuftMat, time, .16);
  const tuftGeo = keep(new THREE.ConeGeometry(.09, 1, 4)); tuftGeo.translate(0, .5, 0);
  const tufts = new Chunked(scene, tuftGeo, tuftMat, span, CHUNKS, { color: true });
  const bloomMat = keep(new THREE.MeshStandardMaterial({ roughness: .7 }));
  swaying(bloomMat, time, .05);
  const blooms = new Chunked(scene, keep(new THREE.IcosahedronGeometry(.11, 0)), bloomMat, span, CHUNKS, { color: true });
  const bloomCap = Math.ceil(tuftCount / 6);
  tufts.begin(); blooms.begin();
  const leafC = new THREE.Color(leaves);
  let n = 0, b = 0;
  const lim = ground.shoreRadius;
  for (let tries = 0; n < tuftCount && tries < tuftCount * 4; tries++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * lim;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const uh = ground.unitHeight(x / S, z / S);
    if (uh < .05 || ground.cliffAt(x, z) > .2 || ground.riverDistance(x, z) < RIVER_WIDTH * .7) continue;
    const reed = uh < .31 || ground.riverDistance(x, z) < RIVER_WIDTH * 1.6;
    const y = ground.heightAt(x, z), tint = rng();
    for (let k = 0; k < 3 && n < tuftCount; k++) {
      const ox = (rng() - .5) * .5, oz = (rng() - .5) * .5;
      const h = reed ? .9 + rng() * .9 : .28 + rng() * .45;
      dummy.position.set(x + ox, y - .04, z + oz); dummy.scale.set(1, h, 1); dummy.rotation.set((rng() - .5) * .4, rng() * 6, (rng() - .5) * .4); dummy.updateMatrix();
      tufts.push(dummy.matrix, leafC.clone().lerp(grassC, .25 + tint * .55));
      n++;
    }
    if (!reed && tint > .78 && b < bloomCap) {
      dummy.position.set(x, y + .42, z); dummy.scale.setScalar(1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      blooms.push(dummy.matrix, new THREE.Color(tint > .93 ? 0xddbb63 : tint > .86 ? 0xe2d9ac : 0xd5937e));
      b++;
    }
  }
  tufts.end(); blooms.end();
  disposables.push(tufts, blooms);

  // ── 木（生態系の木。育つ・枯れる・倒れる・焼ける） ──
  const treeCap = (Math.round(land.features.filter((f) => f.type === 'tree').length * 1.6) + 40) * GROVE;
  const pine = (tint: number) => settings.biome === 1 || settings.biome === 3 || tint < .53;
  const shade3 = { castShadow: true, receiveShadow: true, color: true };
  const trunkMesh = keep(new Chunked(scene, keep(new THREE.CylinderGeometry(.63, 1, 1, 7)), keep(new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true })), span, CHUNKS, shade3));
  const crownMat = keep(new THREE.MeshStandardMaterial({ roughness: .95, flatShading: true }));
  swaying(crownMat, time, .025);
  const crownMesh = keep(new Chunked(scene, settings.biome === 3 ? keep(new THREE.ConeGeometry(1, 1, 8)) : keep(new THREE.IcosahedronGeometry(1, 1)), crownMat, span, CHUNKS, shade3));
  const pineMesh = keep(new Chunked(scene, keep(new THREE.ConeGeometry(1, 1, 8)), crownMat, span, CHUNKS, shade3));
  const treeColliders = new Map<number, Collider>();
  const snag = new THREE.Color(0x7a6d5c), charred = new THREE.Color(0x2a2522), bark = new THREE.Color(0x6a543a);
  const ochre = new THREE.Color(0xdaa153), scarlet = new THREE.Color(0xb34e30), frost = new THREE.Color(0xe6f4fa);
  let treeStamp = '';
  const treeTargets: Target[] = [];
  let targetCache: Target[] | undefined;
  function drawTrees(state: State, env: Environment | undefined) {
    const list = state.trees ?? [];
    // 描き直すのは見た目が変わったときだけ：育ち具合は大まかに丸め、倒れている途中の木があるときは毎回描く。
    let growth = 0, dead = 0, burnt = 0, falling = false;
    for (const t of list) {
      growth += t.growth;
      if (t.dead !== undefined) { dead++; if (state.elapsed - t.dead < SNAG_TIME * 1.02 && state.elapsed - t.dead > SNAG_TIME * .75) falling = true; }
      if (t.burnt) burnt++;
    }
    const stamp = `${list.length}:${Math.round(growth * 2)}:${dead}:${burnt}:${falling ? state.elapsed.toFixed(1) : ''}:${(env?.autumn ?? 0).toFixed(2)}${(env?.snowCover ?? 0).toFixed(2)}`;
    if (stamp === treeStamp) return;
    treeStamp = stamp;
    const seen = new Set<number>();
    treeTargets.length = 0; targetCache = undefined;
    trunkMesh.begin(); crownMesh.begin(); pineMesh.begin();
    for (const t of list.slice(0, Math.floor(treeCap / GROVE))) for (let g = 0; g < GROVE; g++) {
      // 木立：親の木のまわりに、同じ育ち具合・同じ運命の木を数本。位置は木の番号から決まる（毎回同じ）。
      const hash = Math.sin((t.id + 1) * 12.9898 + g * 78.233) * 43758.5453, u = hash - Math.floor(hash);
      const ga = g === 0 ? 0 : u * Math.PI * 2 + g * 2.1, gr = g === 0 ? 0 : 3.4 + ((u * 7.13) % 1) * 4.2;
      const x = t.x * S + Math.cos(ga) * gr, z = t.z * S + Math.sin(ga) * gr, y = ground.heightAt(x, z);
      if (g > 0 && (y < .4 || Math.hypot(x, z) > ground.shoreRadius - 2 || ground.cliffAt(x, z) > .15 || ground.waterAt(x, z) !== null)) continue;
      const h = t.height * TREE * (.18 + .82 * t.growth) * (g === 0 ? 1 : .7 + ((u * 3.7) % 1) * .35);
      const key = t.id * GROVE + g;
      const fall = t.dead === undefined ? 0 : THREE.MathUtils.smoothstep(state.elapsed - t.dead, SNAG_TIME * .78, SNAG_TIME);
      const lean = fall * Math.PI * .48;
      const fx = Math.sin(t.yaw) * Math.sin(lean), fz = Math.cos(t.yaw) * Math.sin(lean);
      const w = .16 + h * .028;
      dummy.position.set(x + fx * h * .3, y + Math.cos(lean) * h * .3, z + fz * h * .3);
      dummy.scale.set(w, h * .68, w); dummy.rotation.set(lean, t.yaw, 0, 'YXZ'); dummy.updateMatrix();
      trunkMesh.push(dummy.matrix, t.burnt ? charred : t.dead !== undefined ? snag : bark);
      // 立っている木だけが通せんぼする（倒れた木はまたげる）。
      if (fall < .5 && t.growth > .2) {
        seen.add(key);
        let c = treeColliders.get(key);
        if (!c) { c = colliders.add({ id: `tree${key}`, kind: 'cyl', x, z, r: w * .9, bottom: y - 1, top: y + h, tags: ['tree'], climbable: false }); treeColliders.set(key, c); }
        else { c.r = w * .9; c.top = y + h; c.enabled = true; }
        treeTargets.push({ key: `tree${key}`, kind: 'tree', x, z, y, r: w * .9, top: y + h });
      }
      if (t.dead !== undefined) continue;
      const tint = g === 0 ? t.tint : (t.tint + u * .3) % 1;
      const evergreen = pine(tint);
      for (let j = 0; j < 3; j++) {
        const color = new THREE.Color(leaves).lerp(grassC, .12 + j * .13 + tint * .2);
        const turn = evergreen ? 0 : THREE.MathUtils.smoothstep(env?.autumn ?? 0, .04 + tint * .18, .43 + tint * .23);
        color.lerp(tint > .78 ? scarlet : ochre, turn * .92).lerp(frost, (env?.snowCover ?? 0) * (.18 + j * .16));
        const cw = h * (.245 - j * .056) * (1 - turn * .16);
        // 地上から見上げる木なので、テラリウムより葉を高い位置に付け、幹の下を歩けるようにする。
        dummy.position.set(x + Math.sin(t.yaw) * j * .3, y + h * (evergreen ? .58 + j * .16 : .66 + j * .14), z);
        dummy.scale.set(cw, evergreen ? h * .48 : h * .26, cw); dummy.rotation.set(0, t.yaw + j + g, 0); dummy.updateMatrix();
        (evergreen ? pineMesh : crownMesh).push(dummy.matrix, color);
      }
    }
    for (const [id, c] of treeColliders) if (!seen.has(id)) c.enabled = false;
    colliders.markMoved();
    trunkMesh.end(); crownMesh.end(); pineMesh.end();
  }

  // ── 食べ物の草（生き物が食べる植物） ──
  const bushMat = keep(new THREE.MeshStandardMaterial({ color: 0x5f8f45, roughness: .9, flatShading: true }));
  swaying(bushMat, time, .04);
  const bushes = keep(new Chunked(scene, keep(new THREE.IcosahedronGeometry(1, 0)), bushMat, span, CHUNKS, { receiveShadow: true, color: true }));
  const ripe = new THREE.Color(0x6f9a46).lerp(new THREE.Color(0xd4b04c), .45), unripe = new THREE.Color(0x6f9a46);
  let foodStamp = '';
  function drawFood(state: State) {
    let k = 0, sum = 0;
    for (const f of state.food) if (!f.water && f.amount >= .04) sum += Math.round(f.amount * 10);
    const stamp = `${state.food.length}:${sum}`;
    if (stamp === foodStamp) return;
    foodStamp = stamp;
    bushes.begin();
    for (const f of state.food) {
      if (k >= 460) break;
      if (f.water || f.amount < .04) continue;
      const x = f.x * S, z = f.z * S, s = .25 + f.amount * .55;
      dummy.position.set(x, ground.heightAt(x, z) + s * .35, z); dummy.scale.set(s * 1.3, s * .8, s * 1.2); dummy.rotation.set(0, x + z, 0); dummy.updateMatrix();
      bushes.push(dummy.matrix, f.amount > .85 ? ripe : unripe);
      k++;
    }
    bushes.end();
  }

  // ── 巣・住居・集落の火 ──
  const nestMesh = new THREE.InstancedMesh(keep(new THREE.TorusGeometry(1, .38, 5, 12)), keep(new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: 1, flatShading: true })), 24);
  const wallMesh = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(1, 1.08, 1, 9)), keep(new THREE.MeshStandardMaterial({ color: 0x9c7d58, roughness: 1, flatShading: true })), 24);
  const roofMesh = new THREE.InstancedMesh(keep(new THREE.ConeGeometry(1, 1, 9)), keep(new THREE.MeshStandardMaterial({ color: 0x8a6a3e, roughness: 1, flatShading: true })), 24);
  const fireMat = keep(new THREE.MeshBasicMaterial({ color: 0xff9a40 }));
  const fireMesh = new THREE.InstancedMesh(keep(new THREE.ConeGeometry(1, 1, 6)), fireMat, 8);
  for (const m of [nestMesh, wallMesh, roofMesh]) { m.castShadow = m.receiveShadow = true; }
  scene.add(nestMesh, wallMesh, roofMesh, fireMesh);
  // 金属の段階：集落の炉。文明の段階：石の塔と、集落どうしを結ぶ道。
  const forgeMesh = new THREE.InstancedMesh(keep(new THREE.BoxGeometry(1.6, 1.2, 1.6)), keep(new THREE.MeshStandardMaterial({ color: 0x6d5f55, roughness: 1, flatShading: true })), 8);
  const emberMesh = new THREE.InstancedMesh(keep(new THREE.BoxGeometry(.7, .25, .7)), keep(new THREE.MeshBasicMaterial({ color: 0xff7a2a })), 8);
  const towerMesh = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(1.1, 1.5, 7, 8)), keep(new THREE.MeshStandardMaterial({ color: 0xb8b2a4, roughness: 1, flatShading: true })), 8);
  const towerRoof = new THREE.InstancedMesh(keep(new THREE.ConeGeometry(1.7, 2.2, 8)), keep(new THREE.MeshStandardMaterial({ color: 0x7a4a34, roughness: 1, flatShading: true })), 8);
  const roadMesh = new THREE.InstancedMesh(keep(new THREE.BoxGeometry(1.6, .12, 1.1)), keep(new THREE.MeshStandardMaterial({ color: 0xa8a090, roughness: 1, flatShading: true })), 600);
  for (const m of [forgeMesh, towerMesh, towerRoof]) { m.castShadow = m.receiveShadow = true; m.count = 0; }
  emberMesh.count = 0; roadMesh.count = 0; roadMesh.receiveShadow = true;
  scene.add(forgeMesh, emberMesh, towerMesh, towerRoof, roadMesh);
  let civShown = -1, townsShown = '';
  const towerColliders = new Map<number, Collider>();
  function drawCivilization(state: State, stage: number) {
    const towns = (state.settlements ?? []).filter((t) => t.abandoned === undefined);
    const key = towns.map((t) => `${t.id}`).join(',');
    if (stage === civShown && key === townsShown) return;
    civShown = stage; townsShown = key;
    let f = 0, r = 0;
    const towersSeen = new Set<number>();
    for (const t of towns.slice(0, 8)) {
      const x = t.x * S + 4, z = t.z * S + 3, y = ground.heightAt(x, z);
      if (stage >= 7) {
        dummy.rotation.set(0, t.id, 0); dummy.scale.setScalar(1);
        dummy.position.set(x, y + .6, z); dummy.updateMatrix(); forgeMesh.setMatrixAt(f, dummy.matrix);
        dummy.position.set(x, y + 1.25, z); dummy.updateMatrix(); emberMesh.setMatrixAt(f, dummy.matrix);
        if (stage >= 8) {
          const tx = t.x * S - 5, tz = t.z * S - 4, ty = ground.heightAt(tx, tz);
          dummy.position.set(tx, ty + 3.5, tz); dummy.updateMatrix(); towerMesh.setMatrixAt(f, dummy.matrix);
          dummy.position.set(tx, ty + 8.1, tz); dummy.updateMatrix(); towerRoof.setMatrixAt(f, dummy.matrix);
          // 塔の当たり判定は集落ごとに1つ（描き直すたびに増やさない）。
          let c = towerColliders.get(t.id);
          if (!c) { c = colliders.add({ id: `tower${t.id}`, kind: 'cyl', x: tx, z: tz, r: 1.5, bottom: ty - 1, top: ty + 9, tags: ['house'] }); towerColliders.set(t.id, c); }
          else { c.x = tx; c.z = tz; c.bottom = ty - 1; c.top = ty + 9; }
          c.enabled = true; towersSeen.add(t.id);
        }
        f++;
      }
    }
    // 道：集落どうしを石畳で結ぶ（文明の段階）。
    if (stage >= 8) for (let i = 0; i < towns.length; i++) for (let j = i + 1; j < towns.length; j++) {
      const a = towns[i], b = towns[j], ax = a.x * S, az = a.z * S, bx = b.x * S, bz = b.z * S;
      const len = Math.hypot(bx - ax, bz - az), n = Math.floor(len / 1.8);
      for (let k = 1; k < n && r < roadMesh.instanceMatrix.count; k++) {
        const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
        if (ground.waterAt(x, z) !== null) continue;
        dummy.position.set(x, ground.heightAt(x, z) + .03, z); dummy.rotation.set(0, Math.atan2(bx - ax, bz - az) + (k % 2) * .2, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
        roadMesh.setMatrixAt(r++, dummy.matrix);
      }
    }
    for (const [id, c] of towerColliders) if (!towersSeen.has(id)) c.enabled = false;
    forgeMesh.count = emberMesh.count = f; towerMesh.count = towerRoof.count = stage >= 8 ? f : 0; roadMesh.count = r;
    for (const m of [forgeMesh, emberMesh, towerMesh, towerRoof, roadMesh]) m.instanceMatrix.needsUpdate = true;
    colliders.markMoved();
  }

  const homeColliders = new Map<number, Collider>();
  function drawHomes(state: State) {
    let ni = 0, hi = 0;
    const seen = new Set<number>();
    for (const nest of state.nests) {
      const x = nest.x * S, z = nest.z * S, y = ground.heightAt(x, z);
      if ((nest.level ?? 0) >= 1) {
        const r = 1.3 + (nest.level ?? 1) * .35;
        dummy.rotation.set(0, nest.id, 0);
        dummy.position.set(x, y + .9, z); dummy.scale.set(r, 1.8, r); dummy.updateMatrix(); wallMesh.setMatrixAt(hi, dummy.matrix);
        dummy.position.set(x, y + 2.5, z); dummy.scale.set(r * 1.3, 1.6, r * 1.3); dummy.updateMatrix(); roofMesh.setMatrixAt(hi, dummy.matrix);
        hi++;
        seen.add(nest.id);
        let c = homeColliders.get(nest.id);
        if (!c) { c = colliders.add({ id: `home${nest.id}`, kind: 'cyl', x, z, r: r * 1.02, bottom: y - 1, top: y + 3.3, tags: ['house'] }); homeColliders.set(nest.id, c); }
        else { c.x = x; c.z = z; c.r = r * 1.02; c.enabled = true; }
      } else if (nest.vacantAt === undefined) {
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.position.set(x, y + .12, z); dummy.scale.setScalar(.7 + nest.strength * .4); dummy.updateMatrix(); nestMesh.setMatrixAt(ni++, dummy.matrix);
      }
    }
    for (const [id, c] of homeColliders) if (!seen.has(id)) c.enabled = false;
    colliders.markMoved();
    let fi = 0;
    for (const t of state.settlements ?? []) {
      if (t.abandoned !== undefined || fi >= 8) continue;
      const x = t.x * S, z = t.z * S;
      dummy.rotation.set(0, 0, 0); dummy.position.set(x, ground.heightAt(x, z) + .35, z); dummy.scale.set(.35, .8, .35); dummy.updateMatrix();
      fireMesh.setMatrixAt(fi++, dummy.matrix);
    }
    nestMesh.count = ni; wallMesh.count = roofMesh.count = hi; fireMesh.count = fi;
    for (const m of [nestMesh, wallMesh, roofMesh, fireMesh]) m.instanceMatrix.needsUpdate = true;
  }

  // ── 空の色・光の強さ（テラリウムの描画と同じ考え方） ──
  const noon = new THREE.Color(0x9fbfc4), night = new THREE.Color(0x182c33), dusk = new THREE.Color(0x947c65), storm = new THREE.Color(0x5d6866);
  const moonSky = new THREE.Color(0xc4d4f2), moonGround = new THREE.Color(0x4a5a72);
  function updateSky(light: number, env: Environment | undefined, focus: THREE.Vector3) {
    const cloud = env ? Math.min(1, (env.weather === 'cloudy' ? env.intensity * .55 : 0) + env.rain * .8 + env.snow * .45 + env.fog * .5 + env.storm * .3) : 0;
    const lit = light * (1 - cloud * .38);
    sky.copy(night).lerp(dusk, Math.min(lit * 2.8, 1)).lerp(noon, lit).lerp(storm, cloud * .45);
    const fog = scene.fog as THREE.FogExp2;
    fog.color.copy(sky);
    fog.density = .0042 + (env?.fog ?? 0) * .012 + (env?.rain ?? 0) * .004;
    farMat.color.copy(new THREE.Color(0x5f7b78).lerp(sky, .55 + cloud * .3));
    const dark = Math.max(0, 1 - light * 1.6);
    moon.intensity = dark * 1.1 * (1 - cloud * .5);
    hemi.color.set(0xfff6cf).lerp(moonSky, dark * .7);
    hemi.groundColor.set(0x536b5e).lerp(moonGround, dark * .6);
    hemi.intensity = .55 + dark * .4 + lit * 1.35;
    sun.intensity = (.15 + lit * 2.0) * (1 - cloud * .55);
    // 影は主人公のまわりだけ細かく作る（太陽はいつも同じ向きから当てる）。
    sun.position.set(focus.x - 60, focus.y + 90, focus.z + 25);
    sun.target.position.copy(focus);
    moon.position.set(focus.x + 50, focus.y + 70, focus.z - 40);
    moon.target = sun.target;
    groundMat.color.setScalar(1).lerp(new THREE.Color(0xd8e4ea), (env?.snowCover ?? 0) * .5);
  }

  // ── たき火（主人公が置いたもの） ──
  const logMesh = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(.09, .09, 1.1, 6)), keep(new THREE.MeshStandardMaterial({ color: 0x5a3e26, roughness: 1 })), 24);
  const flameMat = keep(new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: .9 }));
  const flameMesh = new THREE.InstancedMesh(keep(new THREE.ConeGeometry(.35, 1, 6)), flameMat, 6);
  logMesh.count = flameMesh.count = 0; scene.add(logMesh, flameMesh);
  const fireLights = [0, 1].map(() => { const l = new THREE.PointLight(0xff9a4a, 0, 14, 1.6); scene.add(l); return l; });
  function drawFires(list: { x: number; z: number }[], t: number, focus: THREE.Vector3) {
    let k = 0;
    list.forEach((f, i) => {
      const y = ground.heightAt(f.x, f.z);
      for (let j = 0; j < 4; j++) { dummy.position.set(f.x, y + .12, f.z); dummy.rotation.set(Math.PI / 2, 0, j * Math.PI / 4); dummy.scale.setScalar(1); dummy.updateMatrix(); logMesh.setMatrixAt(k++, dummy.matrix); }
      dummy.position.set(f.x, y + .5 + Math.sin(t * 9 + i) * .04, f.z); dummy.rotation.set(0, t * 2, 0); dummy.scale.set(1, .9 + Math.sin(t * 13 + i) * .15, 1); dummy.updateMatrix(); flameMesh.setMatrixAt(i, dummy.matrix);
    });
    logMesh.count = k; flameMesh.count = list.length;
    logMesh.instanceMatrix.needsUpdate = flameMesh.instanceMatrix.needsUpdate = true;
    const near = [...list].sort((a, b) => Math.hypot(a.x - focus.x, a.z - focus.z) - Math.hypot(b.x - focus.x, b.z - focus.z));
    fireLights.forEach((l, i) => { const f = near[i]; l.intensity = f ? 12 + Math.sin(t * 11 + i) * 2 : 0; if (f) l.position.set(f.x, ground.heightAt(f.x, f.z) + 1.2, f.z); });
  }

  let lastSlow = -Infinity;
  return {
    sun,
    /** 叩いて素材を取れるもの（木・岩・鉱石）。 */
    targets() { return targetCache ??= [...treeTargets, ...rockTargets, ...oreTargets]; },
    /** 計測用：木と草の数、描いているマスの数。 */
    counts() { return { trees: trunkMesh.total, crowns: crownMesh.total + pineMesh.total, tufts: tufts.total, chunks: trunkMesh.chunks + crownMesh.chunks + pineMesh.chunks + tufts.chunks }; },
    drawRemains,
    /** 洞窟の入口。 */
    entrances() { return entrances; },
    update(state: State, env: Environment | undefined, nowSec: number, light: number, focus: THREE.Vector3, civStage = 0, fires: { x: number; z: number }[] = []) {
      time.value = nowSec;
      drawFires(fires, nowSec, focus);
      tufts.cullFar(focus, Q.range * .7); blooms.cullFar(focus, Q.range * .6); bushes.cullFar(focus, Q.range * 1.6);
      updateSky(light, env, focus);
      if (nowSec - lastSlow > 1.5) {
        lastSlow = nowSec;
        drawTrees(state, env);
        drawFood(state);
        drawHomes(state);
        drawEntrances(state);
        drawCivilization(state, civStage);
      }
    },
    /** 生態系が作り直されたとき（世界の読み込み直後）に、すぐ描き直す。 */
    refresh() { lastSlow = -Infinity; treeStamp = ''; foodStamp = ''; },
    dispose() { for (const d of disposables) d.dispose(); },
  };
}
export type AdventureWorld = ReturnType<typeof adventureWorld>;
