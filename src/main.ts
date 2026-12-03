// MONSTER TERRARIUM ADVENTURE（仮称）Phase 1 試作版。
// 1つの世界（地形＋生態系）を、テラリウムモード（上空から観察）とアドベンチャーモード（地上を歩く）で共有する。
// モードを切り替えても世界は作り直さず、同じ生態系が動き続ける。
import './style.css';
import { biomes, preset, type Settings } from './mt/world';
import { dayPhase, dayPhaseNames, daylightAt, environment, weatherNames, worldHour, type Environment } from './mt/environment';
import { ecosystem } from './mt/ecosystem';
import { makeScene } from './mt/scene';
import { speciesGuide } from './mt/species-guide';
import { CATCHUP_DT, catchUpPlan, duration } from './mt/catchup';
import { input, pollInput, endFrame, getLastDevice, onGamepad, getPadStyle, padLabel } from './e118/core/input';
import { padNav } from './adventure/pad-nav';
import { adventureMode } from './adventure/adventure-mode';
import { applyPresence } from './adventure/presence';
import { ADVENTURE_TIME } from './adventure/scale';
import { Kit, worldEra } from './adventure/kit';
import { RemainsTracker } from './adventure/remains';
import { pouch } from './adventure/pouch';
import { Wildlife } from './adventure/wildlife';
import { Civilization, STAGES, STAGE_NOTE, seedAncestors, isHumanCreature, homeOf } from './adventure/civilization';
import { talk } from './adventure/talk';
import { Quests } from './adventure/quests';
import { Chronicle } from './adventure/chronicle';
import { cooking } from './adventure/cook';
import { HORIZONTAL } from './adventure/scale';
import { archetype } from './mt/bestiary';
import { loadSave, writeSave, type AdventureSave, type Mode } from './save';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const terrariumHost = $('terrarium'), adventureHost = $('adventure');
const setup = $('setup'), status = $('status'), eventLine = $('event'), hint = $('hint'), fade = $('fade');
const modeBar = $('modebar'), modeButton = $<HTMLButtonElement>('mode-button'), speedButton = $<HTMLButtonElement>('speed-button');
const guideButton = $<HTMLButtonElement>('guide-button'), controls = $('controls');
const clock = $('clock'), census = $('census');
const openGuide = speciesGuide($<HTMLDialogElement>('species-guide'), guideButton);
const STEP = .075;

let world: AdventureSave | undefined;
let sim: ReturnType<typeof ecosystem> | undefined;
let mode: Mode = 'terrarium';
let speed = 1;
let switching = false;
let catching: { left: number; total: number; seconds: number; births: number; deaths: number } | undefined;
let env: Environment | undefined;
let daylight = 1;
let notifyUntil = 0;
/** この世界で地上へ降りたことがあるか（あれば前回の場所から続ける）。 */
let landedBefore = false;

function notice(text: string, ms = 5200) { eventLine.textContent = text; notifyUntil = Date.now() + ms; }

const terrarium = makeScene(terrariumHost);
const kit = new Kit();
const remains = new RemainsTracker();
const wild = new Wildlife();
const adventure = adventureMode(adventureHost, kit, wild, (t) => notice(t, 3200), { stickBase: $('stickBase'), stickKnob: $('stickKnob'), jump: $('jump-button'), attack: $('attack-button'), action: $('action-button'), map: $('minimap'), stamina: $('stamina'), hearts: $('hearts'), foe: $('foe'), hurt: $('hurt') });
const quests = new Quests();
const chronicle = new Chronicle();
let cleared: string[] = [];
const deed = (text: string) => { if (sim && world) chronicle.add(sim.state, world.settings, text, true); };
const bag = pouch($('pouch'), kit, wild, () => sim?.state, (t) => notice(t, 3200), {
  quests, chronicle,
  offers: () => sim && world ? quests.offers(sim.state, civ, world.seed) : [],
  place: () => !!adventure.placeCampfire(),
  eat: (id) => { if (id === 'mta_stew') { adventure.buff(180); notice('体の芯から温まった。しばらくスタミナが減りにくい', 4000); } },
  player: () => { const p = adventure.unitPosition; return p ? { x: p.x * HORIZONTAL, z: p.z * HORIZONTAL } : undefined; },
});
const cook = cooking($('talk'), kit, (t) => notice(t, 3200));
adventure.onCook = () => cook.show();
adventure.isCleared = (key) => cleared.includes(key);
adventure.onCaveCleared = (key) => { if (!cleared.includes(key)) cleared.push(key); deed('洞窟の奥で「洞窟のぬし」を倒し、洞窟を踏破した。'); void persist(); };
wild.onKill = (c, boss) => { if (boss) deed(`${archetype(c.genes.form)?.name ?? '生き物'}のぬし「${wild.nameOf(c)}」を倒した。`); };
let tamedSeen = -1;
const civ = new Civilization();
civ.onAdvance = (stage) => { notice(`この世界の人類は「${STAGES[stage]}」になった（${stage}段階目）`, 7000); deed(`この世界の人類は「${STAGES[stage]}」になった。`); };
const chat = talk($('talk'), kit, civ, () => world?.seed ?? 0, (t) => notice(t, 3600), quests, (text) => deed(text));
adventure.onTalk = (state, c) => chat.show(state, c);
const humanButton = $<HTMLButtonElement>('human-button');
humanButton.addEventListener('click', () => becomeHuman());
/** この世界の人類の一人として降り立つ。 */
function becomeHuman() {
  if (!sim || !world) return;
  const people = sim.state.creatures.filter(isHumanCreature);
  if (!people.length) return;
  // いちばん進んだ人類の種族の、集落の近くにいる人を選ぶ。
  people.sort((a, b) => (archetype(b.genes.form)?.primate ?? 0) - (archetype(a.genes.form)?.primate ?? 0) || (homeOf(sim!.state, b) ? 1 : 0) - (homeOf(sim!.state, a) ? 1 : 0));
  const one = people[0];
  civ.s.origin = { species: one.species, form: one.genes.form ?? 0, hue: one.genes.hue };
  adventure.setLook(civ.s.origin.form, civ.s.origin.hue);
  const town = homeOf(sim.state, one);
  if (mode === 'terrarium') switchMode(town ? { x: town.x + .7, z: town.z + .5 } : { x: one.x + .5, z: one.z + .5 });
  const kind = archetype(one.genes.form)?.name ?? '人';
  deed(`この世界の人類の一人として生まれ、冒険を始めた。`);
  setTimeout(() => notice(`あなたは${sim!.state.species.find((s) => s.id === one.species)?.name ?? ''}（${kind}）の一人として、この世界に生まれた`, 6500), 600);
  humanButton.hidden = true;
  void persist();
}
const pouchButton = $<HTMLButtonElement>('pouch-button');
pouchButton.addEventListener('click', () => togglePouch());
// ゲームパッド・キーボードで画面を操作する（ポーチ・会話・料理・図鑑）。
const guideDialog = $<HTMLDialogElement>('species-guide');
const nav = padNav([
  { isOpen: () => guideDialog.open, root: () => guideDialog, close: () => guideDialog.close() },
  { isOpen: () => chat.open || cook.open, root: () => $('talk'), close: () => { chat.hide(); cook.hide(); } },
  { isOpen: () => bag.open, root: () => $('pouch'), close: () => bag.hide() },
]);
let padConnected = false;
onGamepad((id, connected) => {
  padConnected = connected;
  const name = getPadStyle() === 'nintendo' ? 'Nintendo 系' : getPadStyle() === 'playstation' ? 'PlayStation 系' : 'Xbox 系';
  notice(connected ? `コントローラーをつなぎました（${name}の配置）` : 'コントローラーが外れました', 3600);
  if (connected) showHint();
  void id;
});
function togglePouch() { if (!sim || mode !== 'adventure') return; if (bag.open) bag.hide(); else bag.show(civ.era(sim.state)); }
const qualityButton = $<HTMLButtonElement>('quality-button');
const qualityNames = { low: '低', mid: '中', high: '高' } as const;

function snapshot(): AdventureSave | undefined {
  if (!world || !sim) return undefined;
  return { ...world, saved: Date.now(), state: sim.state, player: adventure.save() ?? world.player, mode, options: { ...world.options, quality: adventure.quality }, kit: kit.save(), remains: remains.list, wild: wild.save(), civ: civ.s, story: { quests: quests.save(), chronicle: chronicle.list, lastSeen: chronicle.lastSeen, campfires: adventure.campfires, cleared } };
}
let saving = false;
async function persist() {
  const s = snapshot();
  if (!s || saving || catching) return;
  saving = true;
  try { await writeSave(s); world = s; } catch { notice('保存できませんでした。次の自動保存で再試行します。'); } finally { saving = false; }
}

/** 世界を組み立てる：地形はテラリウムの描画が作り、同じ地形を生態系とアドベンチャーモードが使う。 */
let builtFrontier = -1;
let builtMarks: unknown;
function assemble(save: AdventureSave) {
  world = save;
  kit.load(save.kit);
  wild.load(save.wild);
  civ.load(save.civ);
  quests.load(save.story?.quests); chronicle.load(save.story?.chronicle, save.story?.lastSeen);
  adventure.campfires = Array.isArray(save.story?.campfires) ? save.story!.campfires : []; cleared = Array.isArray(save.story?.cleared) ? save.story!.cleared : [];
  tamedSeen = -1;
  if (civ.s.origin) adventure.setLook(civ.s.origin.form, civ.s.origin.hue);
  remains.load(save.remains); remains.reset();
  landedBefore = Boolean(save.player);
  builtFrontier = save.state.frontier ?? 0; builtMarks = save.state.landMarks;
  const land = terrarium.build(save.seed, save.settings, builtFrontier, save.state.landMarks);
  sim = ecosystem(save.seed, land, save.settings, save.state);
  terrarium.observe(sim.state);
  if (save.options?.quality) adventure.setQuality(save.options.quality);
  adventure.build(land, save.settings, save.seed, save.player);
  qualityButton.textContent = `画質 ${qualityNames[adventure.quality]}`;
}
/** 開拓や長雨で地形が変わったら、両方の描画を作り直す（テラリウムと同じ）。 */
function regrow() {
  if (!sim || !world) return;
  const expanded = (sim.state.frontier ?? 0) !== builtFrontier;
  if (!expanded && sim.state.landMarks === builtMarks) return;
  builtFrontier = sim.state.frontier ?? 0; builtMarks = sim.state.landMarks;
  const land = terrarium.build(world.seed, world.settings, builtFrontier, sim.state.landMarks);
  if (expanded) sim = ecosystem(world.seed, land, world.settings, sim.state);
  terrarium.observe(sim.state);
  adventure.build(land, world.settings, world.seed, adventure.save());
}

function showMode(next: Mode) {
  mode = next;
  const adv = next === 'adventure';
  document.body.classList.toggle('adventure', adv);
  terrariumHost.hidden = adv; adventureHost.hidden = !adv;
  controls.hidden = !adv;
  speedButton.hidden = adv; guideButton.hidden = adv; pouchButton.hidden = !adv;
  if (!adv) { bag.hide(); chat.hide(); cook.hide(); }
  modeButton.textContent = adv ? '空へ戻る' : '地上へ降りる';
  window.dispatchEvent(new Event('resize'));
  adventure.resize();
  showHint();
}
/** ゲームパッドの案内（つないだコントローラーに印刷された文字で出す）。 */
function padHint() {
  const L = (a: Parameters<typeof padLabel>[0]) => padLabel(a);
  return `左スティック 移動（倒しきると走る）· ${L('Jump')} ジャンプ · ${L('Break')}/${L('ActionR')} 攻撃 · ${L('Interact')} 調べる · ${L('ToolPrev')}/${L('ToolNext')} 道具 · ${L('Menu')} ポーチ · R3 地図 · ${L('Map')} 上空へ。画面では十字キーで選んで ${L('Interact')}、${L('Jump')} で閉じる`;
}
function showHint() {
  const touch = getLastDevice() === 'touch' || matchMedia('(pointer: coarse)').matches;
  hint.textContent = mode === 'adventure'
    ? getLastDevice() === 'gamepad' || padConnected && getLastDevice() !== 'touch' ? padHint()
      : touch ? '左側をなぞって移動（端まで倒すと走る）· 右側をなぞって視点 · 崖に向かって進むと登る · 地図はタップで拡大'
      : 'WASD 移動 · Shift 走る · ドラッグで視点 · Space ジャンプ · F 攻撃 · E 調べる · I ポーチ（矢印キーと Enter で選ぶ）· Tab で上空へ'
    : 'ドラッグで回転 · 2本指で移動 · ピンチで拡大 · ダブルタップで動物を追う · 「地上へ降りる」で世界に降り立つ';
  hint.hidden = false;
  clearTimeout(hintTimer); hintTimer = window.setTimeout(() => (hint.hidden = true), 9000);
}
let hintTimer = 0;

/** モードの切り替え：画面を一瞬暗くして入れ替える。世界はそのまま動き続ける。 */
function switchMode(landing?: { x: number; z: number }) {
  if (!sim || switching || catching) return;
  if (adventure.inCave) { notice('洞窟の中からは空へ戻れない。入口から外へ出よう'); return; }
  switching = true;
  fade.classList.add('on');
  setTimeout(() => {
    if (mode === 'terrarium') {
      // 追いかけている動物がいれば、その近くに降り立つ。
      const id = terrarium.following;
      const target = id !== undefined ? sim!.state.creatures.find((c) => c.id === id) : undefined;
      if (landing) adventure.landAt(landing.x, landing.z);
      else if (target) adventure.landAt(target.x + .5, target.z + .5);
      else if (!landedBefore && !landing) {
        // 初めて降りるときは、生き物の群れが見える場所へ。
        const herd = sim!.state.creatures.filter((c) => c.genes.diet !== 'meat' && !c.genes.fins && !c.flying);
        const pick = herd[Math.floor(Math.random() * herd.length)];
        if (pick) adventure.landAt(pick.x + 1.6, pick.z + 1.2);
      }
      landedBefore = true;
      showMode('adventure');
      notice(target ? `「${terrarium.nameOf(target.id) ?? '生き物'}」のそばに降り立ちました` : '世界に降り立ちました。地上では時間がゆっくり流れます');
      if (!kit.tools.length && !Object.keys(kit.inv).length) setTimeout(() => notice('攻撃ボタンで木を叩くと木の枝、岩を叩くと石が取れます。素材が集まったら「ポーチ」で武器をつくれます', 7000), 4500);
    } else showMode('terrarium');
    fade.classList.remove('on');
    switching = false;
    void persist();
  }, 360);
}
modeButton.addEventListener('click', () => switchMode());
speedButton.addEventListener('click', () => { speed = speed === 1 ? 4 : speed === 4 ? 16 : 1; speedButton.textContent = `早送り ×${speed}`; });
qualityButton.addEventListener('click', () => {
  const next = adventure.quality === 'low' ? 'mid' : adventure.quality === 'mid' ? 'high' : 'low';
  adventure.setQuality(next);
  qualityButton.textContent = `画質 ${qualityNames[next]}`;
  notice(next === 'low' ? '画質：低（動きの軽さを優先）' : next === 'mid' ? '画質：中' : '画質：高（影・草花・遠くの生き物が増えます）');
  void persist();
});
adventure.onAutoQuality = (q) => {
  qualityButton.textContent = `画質 ${qualityNames[q]}`;
  notice(`動きが重いため、画質を「${qualityNames[q]}」に下げました（「画質」ボタンで戻せます）`, 5000);
  void persist();
};
guideButton.addEventListener('click', () => { if (world && sim) openGuide(sim.state, world.settings); });

const times = new Intl.DateTimeFormat('ja-JP', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function updateHud() {
  if (!world || !sim) return;
  const now = new Date();
  const hour = worldHour(now, world.born, world.settings.day);
  daylight = daylightAt(hour);
  env = environment(world.seed, world.settings, sim.state.elapsed);
  $('time').textContent = times.format(now);
  $('date').textContent = `${env.season}・${weatherNames[env.weather]} ${Math.round(env.temperature)}℃`;
  const phase = dayPhase(hour); const p = $('phase'); p.textContent = `世界は${dayPhaseNames[phase]}`; p.dataset.phase = phase;
  const kinds = sim.state.species.filter((s) => s.extinct === undefined).length;
  const towns = (sim.state.settlements ?? []).filter((t) => t.abandoned === undefined).length;
  $('population').textContent = `生命 ${sim.state.creatures.length}`;
  $('generation').textContent = `${kinds}種族${towns ? `・集落${towns}` : ''}・第${sim.state.history.generation}世代`;
  if (Date.now() > notifyUntil) eventLine.textContent = '';
}

function enter(save: AdventureSave) {
  assemble(save);
  setup.hidden = true; status.textContent = '';
  modeBar.hidden = false; clock.hidden = false; census.hidden = false;
  showMode(save.mode);
  const plan = catchUpPlan(Date.now() - save.saved);
  if (plan.steps) catching = { left: plan.steps, total: plan.steps, seconds: plan.seconds, births: save.state.history.births, deaths: save.state.history.deaths };
  updateHud();
}

async function start() {
  let save: AdventureSave | undefined;
  try { save = await loadSave(); } catch { status.textContent = '保存データを読み込めません。ブラウザのストレージを確認してください。'; return; }
  if (save) { enter(save); return; }
  // 新しい世界を創る。
  status.textContent = '';
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  let settings: Settings = preset(0, seed);
  const biome = $<HTMLSelectElement>('biome');
  biomes.forEach((name, i) => biome.add(new Option(name, String(i))));
  const preview = () => terrarium.build(seed, settings);
  biome.addEventListener('change', () => { settings = preset(Number(biome.value), seed); preview(); });
  preview(); terrarium.setPreview(true);
  setup.hidden = false;
  setup.querySelector('form')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const land = terrarium.build(seed, settings);
    let first = ecosystem(seed, land, settings);
    if ($<HTMLInputElement>('ancestors').checked) { seedAncestors(first.state, seed); first = ecosystem(seed, land, settings, first.state); }
    const now = Date.now();
    const fresh: AdventureSave = { version: 1, seed, settings: { ...settings }, born: now, saved: now, state: first.state, mode: 'terrarium' };
    try { await writeSave(fresh); } catch { notice('世界を保存できませんでした。'); return; }
    terrarium.setPreview(false);
    enter(fresh);
    notice('世界が誕生しました。「地上へ降りる」で世界に降り立てます');
  });
}

let last = 0, accumulator = 0, hudAt = 0, remainsAt = 0;
// 計測（?perf で画面に出す。テストでは __mta.perf から読む）。
const perf = { fps: 0, frameMs: 0, simMs: 0, drawMs: 0, worst: 0, frames: 0, since: 0, sim: 0, draw: 0, heap: 0 };
const perfBox = location.search.includes('perf') ? Object.assign(document.createElement('pre'), { className: 'perf' }) : undefined;
if (perfBox) document.body.append(perfBox);
function measure(now: number, dt: number, simMs: number, drawMs: number) {
  perf.frames++; perf.sim += simMs; perf.draw += drawMs; perf.worst = Math.max(perf.worst, dt * 1000);
  if (!perf.since) perf.since = now;
  if (now - perf.since < 1000) return;
  const span = now - perf.since;
  perf.fps = Math.round(perf.frames * 1000 / span); perf.frameMs = +(span / perf.frames).toFixed(1);
  perf.simMs = +(perf.sim / perf.frames).toFixed(2); perf.drawMs = +(perf.draw / perf.frames).toFixed(2);
  perf.heap = Math.round(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576);
  if (perfBox) {
    const g = mode === 'adventure' ? adventure.stats() : undefined;
    perfBox.textContent = `${perf.fps} fps  ${perf.frameMs}ms（最大 ${Math.round(perf.worst)}）\n生態系 ${perf.simMs}ms  描画 ${perf.drawMs}ms\n`
      + (g ? `描画回数 ${g.calls}  三角形 ${(g.triangles / 1000).toFixed(0)}k\n形 ${g.geometries}  画像 ${g.textures}  画質 ${g.quality}×${g.ratio.toFixed(2)}\n` : '')
      + `生き物 ${sim?.state.creatures.length ?? 0}` + (perf.heap ? `  メモリ ${perf.heap}MB` : '');
  }
  perf.frames = 0; perf.sim = perf.draw = perf.worst = 0; perf.since = now;
}
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(.25, (now - (last || now)) / 1000); last = now;
  pollInput(dt);
  if (document.hidden) { endFrame(); return; }
  if (now - hudAt > 700) { hudAt = now; updateHud(); }
  if (!sim || !world) { terrarium.draw(now, .94); endFrame(); return; }
  if (input.codex && !adventure.inCave) { bag.hide(); chat.hide(); cook.hide(); switchMode(); }
  if (input.menu) { if (chat.open || cook.open) { chat.hide(); cook.hide(); } else if (guideDialog.open) guideDialog.close(); else togglePouch(); input.menu = false; }
  const navigating = nav.update(input, dt);
  if (!navigating && mode === 'adventure' && input.stickR) $('minimap').click();
  const simStart = performance.now();
  if (catching) {
    // 閉じていた間の時間を早送りする（テラリウムと同じ、1フレームあたり約25ミリ秒ぶん）。
    const until = performance.now() + 25;
    while (catching.left > 0 && performance.now() < until) { sim.step(CATCHUP_DT, daylight); catching.left--; }
    status.textContent = `留守のあいだの時間を進めています… ${Math.floor((1 - catching.left / catching.total) * 100)}%`;
    if (catching.left <= 0) {
      const born = sim.state.history.births - catching.births, ended = sim.state.history.deaths - catching.deaths;
      status.textContent = '';
      notice(`留守のあいだ（${duration(catching.seconds)}）に ${born}体が生まれ、${ended}体が生涯を終えました`);
      catching = undefined; accumulator = 0; regrow(); void persist();
    }
  } else if (mode === 'adventure') {
    // 地上では時間がゆっくり流れる：細かい刻みで進めて、生き物の動きをなめらかにする。
    accumulator += dt;
    while (accumulator >= STEP) { sim.step(STEP * ADVENTURE_TIME, daylight); accumulator -= STEP; }
    const p = adventure.unitPosition;
    if (p) applyPresence(sim.state, p, adventure.running, (id) => wild.tamed(id), ['mta_berry', 'mta_meat', 'mta_cooked_meat', 'mta_plant_fiber'].some((id) => kit.count(id) > 0));
  } else {
    accumulator += dt * speed;
    let budget = 64;
    while (accumulator >= STEP && budget-- > 0) { sim.step(STEP, daylight); accumulator -= STEP; }
    if (budget <= 0) accumulator = 0;
  }
  const simMs = performance.now() - simStart;
  regrow();
  if (now - remainsAt > 1000) {
    remainsAt = now; remains.update(sim.state); civ.update(sim.state); chronicle.update(sim.state, world.settings);
    // 依頼の達成と、仲間になった生き物の記録
    const pos = adventure.unitPosition;
    if (pos) for (const q of quests.check(sim.state, kit, civ, { x: pos.x * HORIZONTAL, z: pos.z * HORIZONTAL })) { notice(`依頼「${q.title}」を果たした！`, 5000); deed(`依頼「${q.title}」を果たした。`); }
    adventure.questMarks = quests.active.filter((q) => q.spot).map((q) => ({ x: q.spot!.x * HORIZONTAL, z: q.spot!.z * HORIZONTAL }));
    const tamedNow = [...wild.bonds.values()].filter((b) => b.tamed);
    if (tamedSeen >= 0 && tamedNow.length > tamedSeen) deed(`「${tamedNow.at(-1)!.name}」が仲間になった。`);
    tamedSeen = tamedNow.length;
    adventure.civStage = civ.stage(sim.state);
    humanButton.hidden = mode !== 'terrarium' || !!civ.s.origin || adventure.civStage < 2;
  }
  const drawStart = performance.now();
  if (mode === 'adventure') adventure.frame(dt, sim.state, env, daylight, now / 1000, remains.list, bag.open || chat.open || cook.open);
  else terrarium.draw(now, daylight);
  measure(now, dt, simMs, performance.now() - drawStart);
  endFrame();
}
requestAnimationFrame(frame);
setInterval(() => { if (!document.hidden) void persist(); }, 15000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); void persist(); }
  else {
    last = 0;
    if (hiddenAt && sim && !catching) {
      const plan = catchUpPlan(Date.now() - hiddenAt);
      if (plan.steps) catching = { left: plan.steps, total: plan.steps, seconds: plan.seconds, births: sim.state.history.births, deaths: sim.state.history.deaths };
    }
    hiddenAt = 0;
  }
});
let hiddenAt = 0;
window.addEventListener('pagehide', () => void persist());
// iPhone Safari：ページ自体の拡大やスクロールを止める（操作はゲームにだけ届ける）。
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (e.target as Element | null)?.closest?.('.stage')) e.preventDefault(); }, { passive: false });

// テスト用の窓口（?test のときだけ）。
if (location.search.includes('test')) {
  (window as unknown as { __mta: unknown }).__mta = {
    get mode() { return mode; }, perf, switchMode, adventure, kit, remains, bag, wild, civ, chat, becomeHuman, quests, chronicle, cook, get state() { return sim?.state; },
    async save() { await persist(); },
  };
}
void start();
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').catch(console.warn); });
}
