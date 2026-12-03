// アドベンチャーモード：テラリウムの世界に降り立ち、三人称で歩き回る。
// 操作系（入力・カメラ・移動・当たり判定）は ELEMENT 118 の3D版（src/e118）をそのまま使い、
// 景色と生き物はテラリウム（src/mt）の世界を地上の大きさで描く。
import * as THREE from 'three';
import type { Settings, Terrain } from '../mt/world';
import type { State } from '../mt/ecosystem';
import type { Environment } from '../mt/environment';
import { setGround } from '../e118/world/ground';
import { ColliderWorld } from '../e118/world/colliders';
import { PlayerController, TUNING } from '../e118/player/controller';
import { ThirdPersonCamera, CAMERA_TUNING } from '../e118/core/camera';
import { input, initKeyboardMouse, initTouch, bindButton } from '../e118/core/input';
import { adventureGround, findSpawn, type AdventureGround } from './ground';
import { adventureWorld, type AdventureWorld } from './world-view';
import { creaturesLayer } from './creatures-layer';
import { HumanVisual, PLAYER_HEIGHT } from './player-visual';
import { HORIZONTAL as S, toUnits } from './scale';

export type PlayerSave = { x: number; y: number; z: number; facing: number; yaw: number };

// 主人公（身長約1.7m）に合わせた当たり判定とカメラ。ELEMENT 118 の設定値を上書きするだけで、元のコードは変えない。
TUNING.height = PLAYER_HEIGHT + .05;
Object.assign(CAMERA_TUNING, { distance: 5.6, pivotHeight: 1.55, lookAbove: .55, maxPitch: 1.2 });

let inputReady = false;

export function adventureMode(host: HTMLElement, ui: { stickBase: HTMLElement; stickKnob: HTMLElement; jump: HTMLElement }) {
  const mobile = matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ antialias: !mobile, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, mobile ? 1.4 : 2);
  renderer.setPixelRatio(ratio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  host.append(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(55, 1, .1, 2400);
  let scene = new THREE.Scene();
  let world: AdventureWorld | undefined;
  let player: PlayerController | undefined;
  let cam: ThirdPersonCamera | undefined;
  let ground: AdventureGround | undefined;
  let layer: ReturnType<typeof creaturesLayer> | undefined;
  const visual = new HumanVisual();

  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);

  if (!inputReady) {
    inputReady = true;
    initKeyboardMouse(renderer.domElement);
    initTouch(host, ui.stickBase, ui.stickKnob);
    bindButton(ui.jump, () => (input.jump = true));
  }

  /** 世界を組み立てる。saved があればその位置から、なければ島の中ほどから始める。 */
  function build(land: Terrain, settings: Settings, seed: number, saved?: PlayerSave) {
    world?.dispose();
    layer?.clear();
    scene = new THREE.Scene();
    const spawnU = findSpawn(land, seed);
    ground = adventureGround(land, { x: spawnU.x * S, z: spawnU.z * S });
    setGround(ground);
    const colliders = new ColliderWorld();
    world = adventureWorld(scene, land, settings, seed, ground, colliders, mobile);
    layer = creaturesLayer(scene, ground, colliders, mobile);
    scene.add(visual.root);
    player = new PlayerController(visual, colliders);
    cam = new ThirdPersonCamera(camera, colliders);
    if (saved) {
      player.teleport(saved.x, saved.z, saved.y);
      player.facing = saved.facing;
      cam.setView(saved.yaw);
    } else cam.setView(player.facing + Math.PI);
    resize();
  }

  /** テラリウムの視点の真下へ降り立つ（箱庭の単位）。 */
  function landAt(ux: number, uz: number) {
    if (!player || !ground) return;
    const x = ux * S, z = uz * S;
    const ok = Math.hypot(x, z) < ground.shoreRadius - 4 && ground.heightAt(x, z) > .3;
    const p = ok ? { x, z } : ground.spawn;
    player.teleport(p.x, p.z);
  }

  let slow = 0, frames = 0;
  function frame(dt: number, state: State, env: Environment | undefined, light: number, nowSec: number) {
    if (!player || !cam || !world || !layer || !ground) return;
    cam.addLook(input.lookX, input.lookY);
    const { forward, right } = cam.basis();
    const steps = Math.max(1, Math.ceil(dt / (1 / 30)));
    for (let i = 0; i < steps; i++) {
      player.update(dt / steps, input, forward, right);
      if (i === 0) input.jump = false;
    }
    // 海の先へは行けない（外周で押し戻す）。
    const d = Math.hypot(player.pos.x, player.pos.z);
    if (d > ground.limitRadius) { player.pos.x *= ground.limitRadius / d; player.pos.z *= ground.limitRadius / d; }
    visual.update(dt);
    cam.update(dt, player.pos, player.moving, player.facing);
    layer.update(state, player.pos, nowSec, dt);
    world.update(state, env, nowSec, light, player.pos);
    renderer.render(scene, camera);
    // 端末が重いときは解像度を下げる（テラリウムの描画と同じ考え方）。
    frames++; if (dt > 1 / 24) slow++;
    if (frames >= 90) {
      if (slow > 40 && ratio > .75) { ratio *= .85; renderer.setPixelRatio(ratio); resize(); }
      frames = slow = 0;
    }
  }

  return {
    build, landAt, frame, resize,
    get canvas() { return renderer.domElement; },
    /** 主人公の位置（箱庭の単位）。生態系に「主人公がここにいる」と伝えるのに使う。 */
    get unitPosition() { return player ? { x: toUnits(player.pos.x), z: toUnits(player.pos.z) } : undefined; },
    get running() { return (player?.horizontalSpeed ?? 0) > TUNING.walk + .5; },
    get swimming() { return player?.state === 'Swim'; },
    get creatureCount() { return layer?.count ?? 0; },
    save(): PlayerSave | undefined {
      if (!player || !cam) return undefined;
      return { x: player.pos.x, y: player.pos.y, z: player.pos.z, facing: player.facing, yaw: cam.yaw };
    },
    /** テスト用：主人公と地形の状態。 */
    debug() { return player && ground ? { x: player.pos.x, y: player.pos.y, z: player.pos.z, ground: ground.heightAt(player.pos.x, player.pos.z), state: player.state, penetration: player.penetration } : undefined; },
  };
}
export type AdventureMode = ReturnType<typeof adventureMode>;
