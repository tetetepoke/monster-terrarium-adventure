// アドベンチャーモード：テラリウムの世界に降り立ち、三人称で歩き回る。
// 操作系（入力・カメラ・移動・当たり判定）は ELEMENT 118 の3D版（src/e118）をそのまま使い、
// 景色と生き物はテラリウム（src/mt）の世界を地上の大きさで描く。
// Phase 2：崖登り・スタミナ（ダッシュ・泳ぎ・崖登り）・ミニマップ・画質設定。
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
import { adventureWorld, QUALITY, type AdventureWorld, type Quality } from './world-view';
import { creaturesLayer } from './creatures-layer';
import { HumanVisual, PLAYER_HEIGHT } from './player-visual';
import { Stamina } from './stamina';
import { Climber } from './climbing';
import { minimap } from './minimap';
import { HORIZONTAL as S, toUnits } from './scale';

export type PlayerSave = { x: number; y: number; z: number; facing: number; yaw: number };

// 主人公（身長約1.7m）に合わせた当たり判定とカメラ。ELEMENT 118 の設定値を上書きするだけで、元のコードは変えない。
TUNING.height = PLAYER_HEIGHT + .05;
Object.assign(CAMERA_TUNING, { distance: 5.6, pivotHeight: 1.55, lookAbove: .55, maxPitch: 1.2 });
const SWIM_SPEED = TUNING.swim;

let inputReady = false;

export function adventureMode(host: HTMLElement, ui: { stickBase: HTMLElement; stickKnob: HTMLElement; jump: HTMLElement; map: HTMLElement; stamina: HTMLElement }) {
  const mobile = matchMedia('(pointer: coarse)').matches;
  let quality: Quality = mobile ? 'mid' : 'high';
  const renderer = new THREE.WebGLRenderer({ antialias: !mobile, powerPreference: 'high-performance' });
  let ratio = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  host.append(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(55, 1, .1, 2400);
  let scene = new THREE.Scene();
  let world: AdventureWorld | undefined;
  let player: PlayerController | undefined;
  let cam: ThirdPersonCamera | undefined;
  let ground: AdventureGround | undefined;
  let layer: ReturnType<typeof creaturesLayer> | undefined;
  let climber: Climber | undefined;
  const visual = new HumanVisual();
  const stamina = new Stamina();
  const map = minimap(ui.map);
  const ring = ui.stamina.querySelector<SVGCircleElement>('circle.fill')!;
  let last: { land: Terrain; settings: Settings; seed: number } | undefined;

  const applyQuality = () => {
    ratio = Math.min(devicePixelRatio, QUALITY[quality].ratio);
    renderer.setPixelRatio(ratio);
    renderer.shadowMap.enabled = QUALITY[quality].shadow > 0;
  };
  applyQuality();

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
    last = { land, settings, seed };
    world?.dispose();
    layer?.clear();
    scene = new THREE.Scene();
    const spawnU = findSpawn(land, seed);
    ground = adventureGround(land, { x: spawnU.x * S, z: spawnU.z * S });
    setGround(ground);
    const colliders = new ColliderWorld();
    world = adventureWorld(scene, land, settings, seed, ground, colliders, quality);
    layer = creaturesLayer(scene, ground, colliders, QUALITY[quality].range, QUALITY[quality].creatureShadow);
    climber = new Climber(ground);
    scene.add(visual.root);
    player = new PlayerController(visual, colliders);
    cam = new ThirdPersonCamera(camera, colliders);
    if (saved) {
      player.teleport(saved.x, saved.z, saved.y);
      player.facing = saved.facing;
      cam.setView(saved.yaw);
    } else cam.setView(player.facing + Math.PI);
    map.draw(ground);
    resize();
  }

  /** 画質を変える（景色を作り直す。主人公の位置はそのまま）。 */
  function setQuality(q: Quality) {
    if (q === quality) return;
    quality = q;
    applyQuality();
    if (last) build(last.land, last.settings, last.seed, save());
  }

  /** テラリウムの視点の真下へ降り立つ（箱庭の単位）。 */
  function landAt(ux: number, uz: number) {
    if (!player || !ground) return;
    const x = ux * S, z = uz * S;
    const ok = Math.hypot(x, z) < ground.shoreRadius - 4 && ground.heightAt(x, z) > .3 && ground.waterAt(x, z) === null && ground.cliffAt(x, z) < .1;
    const p = ok ? { x, z } : ground.spawn;
    climber && (climber.active = false);
    player.teleport(p.x, p.z);
  }

  let slow = 0, frames = 0, mapAt = 0;
  const head = new THREE.Vector3();
  function frame(dt: number, state: State, env: Environment | undefined, light: number, nowSec: number) {
    if (!player || !cam || !world || !layer || !ground || !climber) return;
    cam.addLook(input.lookX, input.lookY);
    const { forward, right } = cam.basis();
    // へとへとのときは走れず、ゆっくりしか泳げない。
    if (stamina.exhausted) input.run = false;
    TUNING.swim = stamina.exhausted ? SWIM_SPEED * .5 : SWIM_SPEED;
    const wish = new THREE.Vector3().addScaledVector(forward, input.moveY).addScaledVector(right, input.moveX);
    if (!climber.active) climber.tryStart(player, wish, stamina, dt);
    if (climber.active) {
      climber.update(dt, player, input, right, stamina);
      input.jump = false;
    } else {
      const steps = Math.max(1, Math.ceil(dt / (1 / 30)));
      for (let i = 0; i < steps; i++) {
        player.update(dt / steps, input, forward, right);
        if (i === 0) input.jump = false;
      }
      const moving = player.horizontalSpeed > .6;
      const effort = player.state === 'Swim' ? (moving ? 'swim' : 'rest')
        : moving && player.horizontalSpeed > TUNING.walk + .4 ? 'run' : 'rest';
      stamina.update(dt, effort, player.onGround || player.state === 'Swim' && !moving);
    }
    // 海の先へは行けない（外周で押し戻す）。
    const d = Math.hypot(player.pos.x, player.pos.z);
    if (d > ground.limitRadius) { player.pos.x *= ground.limitRadius / d; player.pos.z *= ground.limitRadius / d; }
    visual.update(dt);
    cam.update(dt, player.pos, player.moving, player.facing);
    layer.update(state, player.pos, nowSec, dt);
    world.update(state, env, nowSec, light, player.pos);
    renderer.render(scene, camera);
    // スタミナの輪（主人公の横）。満タンがしばらく続いたら隠す。
    const show = stamina.ratio < 1 || stamina.shownFor < 1.2;
    ui.stamina.hidden = !show;
    if (show) {
      head.set(player.pos.x, player.pos.y + 1.6, player.pos.z).project(camera);
      const w = host.clientWidth, h = host.clientHeight;
      ui.stamina.style.transform = `translate(${(head.x * .5 + .5) * w + 46}px, ${(-head.y * .5 + .5) * h - 20}px)`;
      ring.style.strokeDashoffset = String(100 - stamina.ratio * 100);
      ui.stamina.classList.toggle('tired', stamina.exhausted);
    }
    if (nowSec - mapAt > .2) { mapAt = nowSec; map.update(state, player.pos.x, player.pos.z, player.facing, cam.yaw); }
    // 端末が重いときは解像度を下げる（テラリウムの描画と同じ考え方）。
    frames++; if (dt > 1 / 24) slow++;
    if (frames >= 90) {
      if (slow > 40 && ratio > .75) { ratio *= .85; renderer.setPixelRatio(ratio); resize(); }
      frames = slow = 0;
    }
  }

  function save(): PlayerSave | undefined {
    if (!player || !cam) return undefined;
    return { x: player.pos.x, y: player.pos.y, z: player.pos.z, facing: player.facing, yaw: cam.yaw };
  }

  return {
    build, landAt, frame, resize, setQuality, save,
    get quality() { return quality; },
    get canvas() { return renderer.domElement; },
    /** 主人公の位置（箱庭の単位）。生態系に「主人公がここにいる」と伝えるのに使う。 */
    get unitPosition() { return player ? { x: toUnits(player.pos.x), z: toUnits(player.pos.z) } : undefined; },
    get running() { return (player?.horizontalSpeed ?? 0) > TUNING.walk + .5; },
    get creatureCount() { return layer?.count ?? 0; },
    /** テスト用：主人公と地形の状態。 */
    debug() {
      return player && ground ? {
        x: player.pos.x, y: player.pos.y, z: player.pos.z, ground: ground.heightAt(player.pos.x, player.pos.z), state: player.state,
        penetration: player.penetration, climbing: climber?.active ?? false, stamina: stamina.value, exhausted: stamina.exhausted,
        river: ground.river.length, spawn: ground.spawn, quality,
      } : undefined;
    },
    /** テスト用：主人公を置く・崖を探す。 */
    test: {
      teleport(x: number, z: number) { player?.teleport(x, z); },
      face(yaw: number) { cam?.setView(yaw); if (player) player.facing = yaw + Math.PI; },
      findCliff() {
        if (!ground) return undefined;
        for (let r = 10; r < ground.shoreRadius; r += 3) for (let k = 0; k < 48; k++) {
          const a = k / 48 * Math.PI * 2, x = Math.sin(a) * r, z = Math.cos(a) * r;
          if (ground.cliffAt(x, z) > .8 && ground.waterAt(x, z) === null) {
            // 崖の下側の、平らな場所と壁の向き
            const e = .5, gx = (ground.heightAt(x + e, z) - ground.heightAt(x - e, z)), gz = (ground.heightAt(x, z + e) - ground.heightAt(x, z - e));
            const l = Math.hypot(gx, gz) || 1;
            return { x: x - gx / l * 3, z: z - gz / l * 3, uphill: Math.atan2(gx / l, gz / l) };
          }
        }
        return undefined;
      },
    },
  };
}
export type AdventureMode = ReturnType<typeof adventureMode>;
