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
import { itemName, ARMORS } from './items';
import { buildCave, type CaveLevel } from './cave';
import { HEART, likes, rideable, type Wildlife } from './wildlife';
import { bodySize } from '../mt/animal-shape';
import { archetype } from '../mt/bestiary';
import { HORIZONTAL as S, toUnits } from './scale';

export type PlayerSave = { x: number; y: number; z: number; facing: number; yaw: number };

// 主人公（身長約1.7m）に合わせた当たり判定とカメラ。ELEMENT 118 の設定値を上書きするだけで、元のコードは変えない。
TUNING.height = PLAYER_HEIGHT + .05;
Object.assign(CAMERA_TUNING, { distance: 5.6, pivotHeight: 1.55, lookAbove: .55, maxPitch: 1.2 });
const SWIM_SPEED = TUNING.swim;
// 攻撃：キーボード F / Q、ゲームパッド Y（左のボタン）・ZR。ELEMENT 118 の入力設定の割り当てだけを変える。
Object.assign(INPUT_CONFIG.keyboard, { Break: ['KeyF', 'KeyQ'], Form: [], Scan: ['KeyR'] });

let inputReady = false;

export function adventureMode(host: HTMLElement, kit: Kit, wild: Wildlife, say: (text: string) => void, ui: { stickBase: HTMLElement; stickKnob: HTMLElement; jump: HTMLElement; attack: HTMLElement; action: HTMLElement; map: HTMLElement; stamina: HTMLElement; hearts: HTMLElement; foe: HTMLElement; hurt: HTMLElement }) {
  const mobile = matchMedia('(pointer: coarse)').matches;
  let quality: Quality = mobile ? 'mid' : 'high';
  const renderer = new THREE.WebGLRenderer({ antialias: !mobile, powerPreference: 'high-performance' });
  let ratio = 1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // 影は毎フレーム描き直さず、画質「中」以下では2フレームに1回にする（主人公の影が1フレーム遅れる程度）。
  renderer.shadowMap.autoUpdate = false;
  let frameNo = 0, drawnAt = 0;
  /** 描く。メニューを開いている間は 1秒に10回まで（電池と発熱を抑える）。 */
  const draw = (target: THREE.Scene, paused: boolean) => {
    const t = performance.now();
    if (paused && t - drawnAt < 100) return;
    drawnAt = t;
    frameNo++;
    if (quality === 'high' || frameNo % 2 === 0 || paused) renderer.shadowMap.needsUpdate = true;
    renderer.render(target, camera);
  };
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
  let visual = new HumanVisual();
  let look: { form: number; hue: number } | undefined;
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
    fight = combat(scene, kit, ground, say, wild);
    wild.setSeed(seed); wild.riding = null;
    remainsShown = '';
    if (look) visual = new HumanVisual(look.hue, look.form);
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

  let slow = 0, frames = 0, spent = 0, mapAt = 0, smooth = 0, struggling = 0;
  const fixedQuality = location.search.includes('fixedq');
  /**
   * 端末に合わせた調整（約2秒ごと）。
   * 重い → 解像度を少しずつ下げる。下げきっても重い状態が続く → 画質を1段下げて知らせる（保存される）。
   * 軽い状態が続く → 解像度を元の上限まで少しずつ戻す。
   */
  function adapt(dt: number, paused: boolean) {
    if (paused) return;
    frames++; spent += dt; if (dt > 1 / 24) slow++;
    // 2秒ごと（かつ10フレーム以上）に判断する。とても重い端末でも早めに軽くなるように、フレーム数でなく時間で区切る。
    if (spent < 2 || frames < 10) return;
    const share = slow / frames;
    const top = Math.min(devicePixelRatio, QUALITY[quality].ratio), floor = Math.min(top, .75);
    if (share > .45) {
      smooth = 0;
      if (ratio > floor + .01) { ratio = Math.max(floor, ratio * .85); renderer.setPixelRatio(ratio); resize(); }
      else if (++struggling >= 3 && quality !== 'low' && !cave && !fixedQuality) {
        struggling = 0;
        const next: Quality = quality === 'high' ? 'mid' : 'low';
        setQuality(next);
        api.onAutoQuality?.(next);
      }
    } else {
      struggling = 0;
      if (share < .04 && ++smooth >= 3 && ratio < top - .01) { ratio = Math.min(top, ratio / .85); renderer.setPixelRatio(ratio); resize(); smooth = 0; }
    }
    frames = slow = spent = 0;
  }
  let remainsShown = '';
  const head = new THREE.Vector3(), aim = new THREE.Vector3();

  const WALK = TUNING.walk, RUN = TUNING.run;
  /** 近くで拾える・採れるもの（亡きがら・茂み）、えさをやれる・乗れる生き物。 */
  function nearby(state: State, remains: Remains[]) {
    if (!player) return undefined;
    const p = player.pos;
    if (wild.riding !== null) return { label: '降りる', run: () => dismount(state) };
    const door = world?.entrances().find((e) => Math.hypot(e.x - p.x, e.z - p.z) < 3.4);
    if (door) return { label: '洞窟に入る', run: () => enterCave(door) };
    const fire = api.campfires.some((f) => Math.hypot(f.x - p.x, f.z - p.z) < 3.5) || (state.settlements ?? []).some((t) => t.abandoned === undefined && Math.hypot(t.x * S - p.x, t.z * S - p.z) < 4.5);
    if (fire && api.onCook) return { label: '料理', run: () => api.onCook!() };
    const person = state.creatures.find((c) => c.health > 0 && (archetype(c.genes.form)?.primate ?? 0) >= 3 && Math.hypot(c.x * S - p.x, c.z * S - p.z) < 3);
    if (person && api.onTalk) return { label: '話す', run: () => { person.rethink = 4; person.target = { x: person.x, z: person.z }; api.onTalk!(state, person); } };
    const close = state.creatures.filter((c) => c.health > 0 && !c.flying && (archetype(c.genes.form)?.primate ?? 0) < 3 && Math.hypot(c.x * S - p.x, c.z * S - p.z) < 2.6 + bodySize(c.genes))
      .sort((a, b) => Math.hypot(a.x * S - p.x, a.z * S - p.z) - Math.hypot(b.x * S - p.x, b.z * S - p.z));
    for (const c of close) {
      if (wild.tamed(c.id) && rideable(c) && c.hunger < .65) return { label: '乗る', run: () => { wild.riding = c.id; say(`「${wild.nameOf(c)}」に乗った（もう一度押すと降りる）`); } };
      const food = ['mta_cooked_meat', 'mta_meat', 'mta_berry', 'mta_plant_fiber'].find((id) => kit.count(id) > 0 && likes(c, id));
      if (food) return { label: 'えさ', run: () => {
        kit.inv[food]--; kit.onChange();
        const r = wild.feed(c, food, state.elapsed);
        const kind = archetype(c.genes.form)?.name ?? '生き物';
        say(r === 'tamed' ? `${kind}が心を許した。「${wild.nameOf(c)}」が仲間になった` : r === 'fed' ? `「${wild.nameOf(c)}」は元気になった（繁殖の準備ができた）` : `${kind}は${itemName(food)}を食べた（もう少しでなついてくれそう）`);
      } };
    }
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
      kit.add('mta_plant_fiber', kit.basket ? 2 : 1);
      const berry = bush.amount > .3 && Math.random() < .55;
      if (berry) kit.add('mta_berry');
      say(`植物の繊維${berry ? 'と木の実' : ''}を手に入れた（茂みの実りが少し減った）`);
    } };
    return undefined;
  }

  function dismount(state: State) {
    const c = state.creatures.find((k) => k.id === wild.riding);
    wild.riding = null;
    TUNING.walk = WALK; TUNING.run = RUN;
    if (player) { player.teleport(player.pos.x + Math.cos(player.facing) * 1.4, player.pos.z - Math.sin(player.facing) * 1.4); }
    say(c ? `「${wild.nameOf(c)}」から降りた` : '降りた');
  }
  let hurtFlash = 0, heartsShown = '', armorShown = '';
  /** 生き物の攻撃を受けた。盾があれば防ぐ。 */
  function hurt(amount: number, by: { genes: { form?: number } } | string) {
    if (!player || !ground) return;
    let dmg = amount;
    if (kit.shieldOn && kit.shield && !kit.bowOn) {
      dmg = Math.max(0, amount - kit.shield.defense * .5);
      kit.shield.uses--;
      if (kit.shield.uses <= 0) { kit.shield = undefined; kit.shieldOn = false; say('盾が壊れた'); }
      kit.onChange();
    }
    dmg = Math.max(dmg > 0 ? 1 : 0, Math.round(dmg - kit.armorDefense() * .4));
    wild.hp = Math.max(0, wild.hp - dmg);
    hurtFlash = .35;
    if (wild.hp <= 0) {
      // 気を失う：島の始まりの場所で目を覚ます（持ち物はそのまま）。
      wild.hp = wild.maxHp; wild.hostile.clear(); wild.riding = null;
      TUNING.walk = WALK; TUNING.run = RUN;
      climber && (climber.active = false);
      if (cave) exitCave();
      player.teleport(ground.spawn.x, ground.spawn.z);
      say('気を失った……。目を覚ますと、見覚えのある場所にいた');
    } else if (dmg) say(`${typeof by === 'string' ? by : archetype(by.genes.form)?.name ?? '生き物'}の攻撃を受けた（−${dmg}）`);
    wild.onChange();
  }

  /** スタミナの輪・ハート・戦っている相手（地上と洞窟で共通）。 */
  function hudFrame(dt: number, state: State, P: PlayerController) {
    // スタミナの輪（主人公の横）。満タンがしばらく続いたら隠す。
    const show = stamina.ratio < 1 || stamina.shownFor < 1.2;
    ui.stamina.hidden = !show;
    if (show) {
      head.set(P.pos.x, P.pos.y + 1.6, P.pos.z).project(camera);
      const w = host.clientWidth, h = host.clientHeight;
      ui.stamina.style.transform = `translate(${(head.x * .5 + .5) * w + 46}px, ${(-head.y * .5 + .5) * h - 20}px)`;
      ring.style.strokeDashoffset = String(100 - stamina.ratio * 100);
      ui.stamina.classList.toggle('tired', stamina.exhausted);
    }
    // ハートと、戦っている相手の体力
    const hs = `${wild.hp}/${wild.maxHp}`;
    if (hs !== heartsShown) {
      heartsShown = hs;
      const n = wild.maxHp / HEART;
      ui.hearts.innerHTML = Array.from({ length: n }, (_, i) => { const f = Math.max(0, Math.min(1, (wild.hp - i * HEART) / HEART)); return `<i style="--f:${f}"></i>`; }).join('');
    }
    hurtFlash = Math.max(0, hurtFlash - dt); ui.hurt.style.opacity = String(hurtFlash * 1.6);
    const foe = wild.foe !== null && performance.now() < wild.foeUntil ? state.creatures.find((c) => c.id === wild.foe) : undefined;
    ui.foe.hidden = !foe;
    if (foe) {
      const boss = wild.bosses.has(foe.id);
      ui.foe.innerHTML = `<span>${boss ? `${archetype(foe.genes.form)?.name ?? ''}のぬし「${wild.nameOf(foe)}」` : archetype(foe.genes.form)?.name ?? '生き物'}</span><b style="--f:${Math.max(0, foe.health)}"></b>`;
      ui.foe.classList.toggle('boss', boss);
    }
    const caveFoe = cave?.foes.find((f) => f.alive && Math.hypot(f.x - P.pos.x, f.z - P.pos.z) < 16);
    if (caveFoe) { ui.foe.hidden = false; ui.foe.classList.add('boss'); ui.foe.innerHTML = `<span>${caveFoe.name}</span><b style="--f:${caveFoe.hp / caveFoe.max}"></b>`; }
  }

  // ── 洞窟 ──
  let cave: CaveLevel | undefined, caveP: PlayerController | undefined, caveCam: ThirdPersonCamera | undefined, caveFight: ReturnType<typeof combat> | undefined;
  let caveFrom: { x: number; z: number; yaw: number; key: string } | undefined;
  function enterCave(e: { key: string; x: number; z: number; yaw: number }) {
    if (!player || cave) return;
    const cleared = api.isCleared?.(e.key) ?? false;
    cave = buildCave(e.key, cleared, quality);
    caveFrom = { x: e.x, z: e.z, yaw: e.yaw, key: e.key };
    setGround(cave.ground);
    climber && (climber.active = false);
    wild.riding = null; TUNING.walk = WALK; TUNING.run = RUN;
    caveP = new PlayerController(visual, cave.colliders);
    cave.scene.add(visual.root);
    caveCam = new ThirdPersonCamera(camera, cave.colliders);
    const c = cave;
    caveCam.extraSolid = (x, y, z) => y > (c.ground.ceilingAt?.(x, z) ?? 99) - .25;
    caveCam.setView(Math.atan2(-c.chamber.x, -c.chamber.z));
    caveP.facing = Math.atan2(c.chamber.x, c.chamber.z);
    caveFight = combat(c.scene, kit, c.ground, say, wild, () => c.foes, () => {
      api.onCaveCleared?.(e.key);
      kit.add('mta_crystal', 3); kit.add(api.civStage >= 7 ? 'mta_iron_ingot' : 'mta_fang', 2);
      say('洞窟のぬしを倒した！ 水晶と戦利品を手に入れた');
    });
    ui.map.hidden = true;
    say(cleared ? '洞窟に入った（ぬしはもういない）' : '洞窟に入った。奥から重い足音がする……');
  }
  function exitCave() {
    if (!cave || !caveFrom || !player || !ground) return;
    cave.dispose(); cave = undefined; caveP = undefined; caveCam = undefined; caveFight = undefined;
    setGround(ground);
    scene.add(visual.root);
    player.teleport(caveFrom.x + Math.sin(caveFrom.yaw) * 2.5, caveFrom.z + Math.cos(caveFrom.yaw) * 2.5);
    cam?.setView(caveFrom.yaw + Math.PI);
    ui.map.hidden = false;
    say('洞窟から出た');
  }
  function caveFrame(dt: number, state: State, paused: boolean) {
    if (!cave || !caveP || !caveCam || !caveFight) return;
    caveCam.addLook(input.lookX, input.lookY);
    const { forward, right } = caveCam.basis();
    if (stamina.exhausted) input.run = false;
    const steps = Math.max(1, Math.ceil(dt / (1 / 30)));
    for (let i = 0; i < steps; i++) { caveP.update(dt / steps, input, forward, right); if (i === 0) input.jump = false; }
    const moving = caveP.horizontalSpeed > .6;
    stamina.update(dt, moving && caveP.horizontalSpeed > TUNING.walk + .4 ? 'run' : 'rest', caveP.onGround);
    if (input.breakForm || input.actionR) { camera.getWorldDirection(aim); caveFight.attack(state, caveP.pos, caveP.facing, aim, cave.targets); }
    const near = cave.atExit(caveP.pos) ? { label: '外に出る', run: exitCave } : undefined;
    ui.action.hidden = !near;
    if (near) { ui.action.textContent = near.label; if (input.action) { near.run(); return; } }
    if (input.toolNext || input.toolPrev) kit.cycle(input.toolNext ? 1 : -1);
    ui.attack.textContent = kit.bowOn ? '射る' : '攻撃';
    caveFight.update(dt, state, caveP.pos, caveP.facing, cave.targets);
    cave.update(dt, caveP.pos, (n) => hurt(n, '洞窟のぬし'));
    if (!cave) return;
    visual.update(dt);
    caveCam.update(dt, caveP.pos, caveP.moving, caveP.facing);
    draw(cave.scene, paused);
    hudFrame(dt, state, caveP);
  }

  function frame(dt: number, state: State, env: Environment | undefined, light: number, nowSec: number, remains: Remains[], paused = false) {
    if (!player || !cam || !world || !layer || !ground || !climber || !fight) return;
    if (paused) { input.moveX = input.moveY = input.lookX = input.lookY = 0; input.jump = input.breakForm = input.actionR = input.action = false; }
    if (cave) { caveFrame(dt, state, paused); return; }
    const armorKey = kit.armor?.id ?? '';
    if (armorKey !== armorShown) { armorShown = armorKey; visual.setArmor(kit.armor ? ARMORS[kit.armor.id.split('-')[0]]?.color ?? 0x9a6b45 : null); }
    cam.addLook(input.lookX, input.lookY);
    const { forward, right } = cam.basis();
    // へとへとのときは走れず、ゆっくりしか泳げない。
    if (stamina.exhausted) input.run = false;
    TUNING.swim = stamina.exhausted ? SWIM_SPEED * .5 : SWIM_SPEED;
    const wish = new THREE.Vector3().addScaledVector(forward, input.moveY).addScaledVector(right, input.moveX);
    const mount = wild.riding !== null ? state.creatures.find((c) => c.id === wild.riding) : undefined;
    if (wild.riding !== null && !mount) { wild.riding = null; TUNING.walk = WALK; TUNING.run = RUN; say('乗っていた仲間がいなくなった'); }
    if (mount) { TUNING.walk = WALK * 1.7; TUNING.run = RUN * 1.9; }
    if (!climber.active && !mount) climber.tryStart(player, wish, stamina, dt);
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
      stamina.update(dt, mount ? 'rest' : effort, player.onGround || player.state === 'Swim' && !moving);
    }
    if (mount) {
      // 乗っている生き物は主人公と一緒に動く（生態系の位置も書き換える）。
      mount.x = player.pos.x / S; mount.z = player.pos.z / S; mount.angle = player.facing;
      mount.moving = player.moving; mount.action = player.horizontalSpeed > WALK * 1.8 ? 'flee' : 'walk';
      mount.target = { x: mount.x, z: mount.z }; mount.rethink = 1.5; mount.peer = undefined; mount.path = undefined;
      visual.root.position.y += bodySize(mount.genes) * .95;
    }
    wild.update(state, player.pos, dt, hurt);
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
    layer.update(state, player.pos, nowSec, dt, (id) => wild.bosses.has(id) ? 'boss' : wild.tamed(id) ? 'tamed' : (wild.hostile.get(id) ?? 0) > performance.now() ? 'hostile' : undefined, wild.riding ?? undefined);
    world.update(state, env, nowSec, light, player.pos, api.civStage, api.campfires);
    draw(scene, paused);
    hudFrame(dt, state, player);
    if (nowSec - mapAt > .2) { mapAt = nowSec; map.update(state, player.pos.x, player.pos.z, player.facing, cam.yaw, api.questMarks); }
    // 端末が重いときは解像度を下げる（テラリウムの描画と同じ考え方）。
    adapt(dt, paused);
  }

  function save(): PlayerSave | undefined {
    if (!player || !cam) return undefined;
    return { x: player.pos.x, y: player.pos.y, z: player.pos.z, facing: player.facing, yaw: cam.yaw };
  }

  /** 主人公の見た目を、この世界の人類の型に合わせる。 */
  function setLook(form: number, hue: number) {
    look = { form, hue };
    if (!player) return;
    const next = new HumanVisual(hue, form);
    player.setVisual(next);
    visual = next;
  }

  const api = {
    onTalk: undefined as undefined | ((state: State, c: import('../mt/ecosystem').Creature) => void),
    onCook: undefined as undefined | (() => void),
    /** 重すぎて画質を自動で下げたとき。 */
    onAutoQuality: undefined as undefined | ((q: Quality) => void),
    onCaveCleared: undefined as undefined | ((key: string) => void),
    isCleared: undefined as undefined | ((key: string) => boolean),
    /** 置いたたき火（地上の座標、m）。 */
    campfires: [] as { x: number; z: number }[],
    /** 地図に出す依頼の目印（m）。 */
    questMarks: [] as { x: number; z: number }[],
    /** たき火を主人公の前に置く。 */
    placeCampfire() {
      if (!player || cave) return undefined;
      const f = { x: player.pos.x + Math.sin(player.facing) * 1.6, z: player.pos.z + Math.cos(player.facing) * 1.6 };
      api.campfires.push(f); if (api.campfires.length > 6) api.campfires.shift();
      return f;
    },
    /** 料理の効果（スタミナが減りにくい）。 */
    buff(seconds: number) { stamina.buff = seconds; },
    get inCave() { return !!cave; },
    get caveBossAlive() { return cave?.bossAlive ?? false; },
    build, landAt, frame, resize, setQuality, save, setLook,
    /** 計測用：直前の描画の重さ（?perf の表示とテストで使う）。 */
    stats() {
      const i = renderer.info;
      return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0, ratio, quality, shadows: renderer.shadowMap.enabled };
    },
    civStage: 0,
    get quality() { return quality; },
    get canvas() { return renderer.domElement; },
    /** 主人公の位置（箱庭の単位）。生態系に「主人公がここにいる」と伝えるのに使う。 */
    get unitPosition() { return player && !cave ? { x: toUnits(player.pos.x), z: toUnits(player.pos.z) } : undefined; },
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
      /** 計測用：場面の中の重いもの（三角形数×個数・影を落とすか）。 */
      breakdown() {
        const rows: { name: string; tris: number; count: number; shadow: boolean; culled: boolean }[] = [];
        (cave ? cave.scene : scene).traverseVisible((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.geometry) return;
          const g = m.geometry, n = (g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3;
          const count = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1;
          rows.push({ name: m.name || m.parent?.name || g.type, tris: Math.round(n * count), count, shadow: m.castShadow, culled: m.frustumCulled });
        });
        return rows.sort((a, b) => b.tris - a.tris).slice(0, 25);
      },
      /** 洞窟から出る（テスト用）。 */
      leaveCave() { if (cave) exitCave(); return !cave; },
      teleport(x: number, z: number) { if (climber) climber.active = false; player?.teleport(x, z); },
      /** 洞窟の入口の前に立つ（テスト用）。 */
      goEntrance() {
        const e = world?.entrances()[0];
        if (!e || !player || !cam) return undefined;
        if (climber) climber.active = false;
        player.teleport(e.x + Math.sin(e.yaw) * 1.5, e.z + Math.cos(e.yaw) * 1.5);
        cam.setView(e.yaw); player.facing = e.yaw + Math.PI;
        return e.key;
      },
      /** 洞窟の中で、ぬしの近くへ（テスト用）。 */
      toBoss() { if (!cave || !caveP || !caveCam) return false; const c = cave.chamber; caveP.teleport(c.x - 3.5, c.z); caveP.facing = Math.PI / 2; caveCam.setView(-Math.PI / 2); return true; },
      /** 生き物のすぐそばに立つ（テスト用）。 */
      nearCreature(state: State, diet: 'plant' | 'meat' | 'any') {
        if (!player || !cam) return undefined;
        const c = state.creatures.find((k) => k.health > 0 && !k.flying && !k.genes.fins && (archetype(k.genes.form)?.primate ?? 0) < 3 && (diet === 'any' || k.genes.diet === diet));
        if (!c) return undefined;
        if (climber) climber.active = false;
        player.teleport(c.x * S + 1.2, c.z * S);
        player.facing = -Math.PI / 2; cam.setView(Math.PI / 2);
        return c.id;
      },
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
  return api;
}
export type AdventureMode = ReturnType<typeof adventureMode>;
