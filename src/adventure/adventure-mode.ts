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
import { INPUT_CONFIG } from '../e118/core/inputConfig';
import { adventureGround, findSpawn, type AdventureGround } from './ground';
import { adventureWorld, QUALITY, type AdventureWorld, type Quality } from './world-view';
import { creaturesLayer } from './creatures-layer';
import { HumanVisual, PLAYER_HEIGHT } from './player-visual';
import { Stamina } from './stamina';
import { Climber } from './climbing';
import { minimap } from './minimap';
import { combat } from './combat';
import type { Kit } from './kit';
import type { Remains } from './remains';
import { itemName } from './items';
import { HORIZONTAL as S, toUnits } from './scale';

export type PlayerSave = { x: number; y: number; z: number; facing: number; yaw: number };

// 主人公（身長約1.7m）に合わせた当たり判定とカメラ。ELEMENT 118 の設定値を上書きするだけで、元のコードは変えない。
TUNING.height = PLAYER_HEIGHT + .05;
Object.assign(CAMERA_TUNING, { distance: 5.6, pivotHeight: 1.55, lookAbove: .55, maxPitch: 1.2 });
const SWIM_SPEED = TUNING.swim;
// 攻撃：キーボード F / Q、ゲームパッド Y（左のボタン）・ZR。ELEMENT 118 の入力設定の割り当てだけを変える。
Object.assign(INPUT_CONFIG.keyboard, { Break: ['KeyF', 'KeyQ'], Form: [], Scan: ['KeyR'] });

let inputReady = false;

export function adventureMode(host: HTMLElement, kit: Kit, say: (text: string) => void, ui: { stickBase: HTMLElement; stickKnob: HTMLElement; jump: HTMLElement; attack: HTMLElement; action: HTMLElement; map: HTMLElement; stamina: HTMLElement }) {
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
  let fight: ReturnType<typeof combat> | undefined;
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
    bindButton(ui.attack, () => (input.breakForm = true));
    bindButton(ui.action, () => (input.action = true));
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
    fight = combat(scene, kit, ground, say);
    remainsShown = '';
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
  let remainsShown = '';
  const head = new THREE.Vector3(), aim = new THREE.Vector3();

  /** 近くで拾える・採れるもの（亡きがら・茂み）。 */
  function nearby(state: State, remains: Remains[]) {
    if (!player) return undefined;
    const p = player.pos;
    const bones = remains.find((r) => r.drops.length && Math.hypot(r.x * S - p.x, r.z * S - p.z) < 2.4);
    if (bones) return { label: '拾う', run: () => {
      const names = new Map<string, number>();
      for (const id of bones.drops) { kit.add(id); names.set(itemName(id), (names.get(itemName(id)) ?? 0) + 1); }
      bones.drops = [];
      say(`亡きがらから ${[...names].map(([n, k]) => k > 1 ? `${n}×${k}` : n).join('・')} を拾った`);
    } };
    const bush = state.food.find((f) => !f.water && f.amount > .15 && Math.hypot(f.x * S - p.x, f.z * S - p.z) < 2.2);
    if (bush) return { label: '採る', run: () => {
      // 茂みは生き物の食べ物でもある。採ると、そのぶん実りが減る。
      bush.amount = Math.max(0, bush.amount - .25);
      kit.add('mta_plant_fiber');
      say('植物の繊維を手に入れた（茂みの実りが少し減った）');
    } };
    return undefined;
  }

  function frame(dt: number, state: State, env: Environment | undefined, light: number, nowSec: number, remains: Remains[], paused = false) {
    if (!player || !cam || !world || !layer || !ground || !climber || !fight) return;
    if (paused) { input.moveX = input.moveY = input.lookX = input.lookY = 0; input.jump = input.breakForm = input.actionR = input.action = false; }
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
    // 攻撃・拾う・装備の切り替え
    const targets = world.targets();
    if ((input.breakForm || input.actionR) && !climber.active) {
      camera.getWorldDirection(aim);
      fight.attack(state, player.pos, player.facing, aim, targets);
    }
    const near = climber.active ? undefined : nearby(state, remains);
    ui.action.hidden = !near;
    if (near) { if (ui.action.textContent !== near.label) ui.action.textContent = near.label; if (input.action) near.run(); }
    if (input.toolNext || input.toolPrev) kit.cycle(input.toolNext ? 1 : -1);
    ui.attack.textContent = kit.bowOn ? '射る' : '攻撃';
    fight.update(dt, state, player.pos, player.facing, targets);
    const stamp = remains.map((r) => r.drops.length ? `${r.x.toFixed(2)},${r.z.toFixed(2)}` : '').join('|');
    if (stamp !== remainsShown) { remainsShown = stamp; world.drawRemains(remains.filter((r) => r.drops.length).map((r) => ({ x: r.x * S, z: r.z * S, size: r.size }))); }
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
        river: ground.river.length, spawn: ground.spawn, quality, swinging: fight?.swinging ?? false,
      } : undefined;
    },
    /** テスト用：主人公を置く・崖を探す。 */
    test: {
      teleport(x: number, z: number) { if (climber) climber.active = false; player?.teleport(x, z); },
      /** いちばん近い木・岩・鉱石の手前に立って、それを向く。 */
      faceNearest(kind: 'tree' | 'rock' | 'ore') {
        if (!player || !world || !cam) return undefined;
        const p = player.pos;
        const t = world.targets().filter((x) => x.kind === kind).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
        if (!t) return undefined;
        if (climber) climber.active = false;
        const a = Math.atan2(p.x - t.x, p.z - t.z) || 0;
        player.teleport(t.x + Math.sin(a) * (t.r + .7), t.z + Math.cos(a) * (t.r + .7));
        player.facing = a + Math.PI; cam.setView(a);
        return { kind, x: t.x, z: t.z };
      },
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
