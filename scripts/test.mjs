// 試作版のテスト：世界の共有・地上の大きさ・主人公の存在・保存の分離。
// 描画を使わない部分だけを Node で確かめる（ブラウザでの確認は scripts/browser-check.py）。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' });
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok', name); };
try {
  const { terrain, preset } = await server.ssrLoadModule('/src/mt/world.ts');
  const { ecosystem } = await server.ssrLoadModule('/src/mt/ecosystem.ts');
  const { adventureGround, findSpawn, terrace, CLIFF_START } = await server.ssrLoadModule('/src/adventure/ground.ts');
  const { Stamina, STAMINA_MAX } = await server.ssrLoadModule('/src/adventure/stamina.ts');
  const { HORIZONTAL, VERTICAL, ADVENTURE_TIME } = await server.ssrLoadModule('/src/adventure/scale.ts');
  const { applyPresence } = await server.ssrLoadModule('/src/adventure/presence.ts');
  const { validSave, PREFIX } = await server.ssrLoadModule('/src/save.ts');

  for (const biome of [0, 1, 6]) {
    const seed = 1234 + biome, settings = preset(biome, seed);
    const land = terrain(seed, settings);
    const spawnU = findSpawn(land, seed);
    const ground = adventureGround(land, { x: spawnU.x * HORIZONTAL, z: spawnU.z * HORIZONTAL });

    await test(`biome ${biome}: 地上の地形はテラリウムの地形を引き伸ばしたもの（低い所はそのまま）`, () => {
      for (const [ux, uz] of [[0, 0], [3, -2], [-5, 4], [spawnU.x, spawnU.z]]) {
        assert.ok(Math.abs(ground.unitHeight(ux, uz) - land.height(ux, uz)) < 1e-9);
        const raw = land.height(ux, uz) * VERTICAL, x = ux * HORIZONTAL, z = uz * HORIZONTAL;
        if (raw < CLIFF_START && ground.riverDistance(x, z) > 8) assert.ok(Math.abs(ground.heightAt(x, z) - raw) < 1e-9);
      }
      // 島の外は海の下へ下っていく。
      assert.ok(ground.heightAt(ground.limitRadius, 0) < 0);
      assert.equal(ground.waterAt(ground.limitRadius, 0), 0);
      assert.ok(ground.shoreRadius * 2 > 190, '冒険できる広さがある（直径約190m以上）');
    });

    await test(`biome ${biome}: 崖（段丘）はつながっていて、段の境目が急な壁になる`, () => {
      let prev = terrace(0), steep = 0;
      for (let h = .05; h < 60; h += .05) {
        const t = terrace(h);
        assert.ok(t >= prev - 1e-9 && t - prev < .05 * 14, `段丘はなめらかに上がる（h=${h.toFixed(2)}）`);
        if ((t - prev) / .05 > 4) steep++;
        prev = t;
      }
      assert.ok(steep > 0, '急な所（崖）がある');
    });

    await test(`biome ${biome}: 川は高い所から水辺まで流れ、浅くて歩いて渡れる`, () => {
      if (!ground.river.length) return;
      const first = ground.river[0], end = ground.river.at(-1);
      assert.ok(ground.baseHeightAt(first.x, first.z) > ground.baseHeightAt(end.x, end.z));
      assert.ok(ground.heightAt(end.x, end.z) < 1 || Math.hypot(end.x, end.z) > ground.shoreRadius, '水辺に届く');
      const mid = ground.river[Math.floor(ground.river.length / 3)];
      const w = ground.waterAt(mid.x, mid.z);
      if (w !== null && w > 0.5) assert.ok(w - ground.heightAt(mid.x, mid.z) < 1.1, '泳がずに渡れる深さ');
    });

    await test(`biome ${biome}: 降り立つ場所は乾いた地面で、崖でも川でもない`, () => {
      assert.ok(land.walkable(spawnU.x, spawnU.z), 'walkable');
      assert.ok(ground.heightAt(ground.spawn.x, ground.spawn.z) > 0, '水の上ではない');
      assert.equal(ground.waterAt(ground.spawn.x, ground.spawn.z), null);
      assert.ok(ground.cliffAt(ground.spawn.x, ground.spawn.z) < .05);
    });
  }

  await test('スタミナ：ダッシュで減り、使い切るとへとへと、休むと戻る', () => {
    const st = new Stamina();
    for (let i = 0; i < 200; i++) st.update(.05, 'run', true);
    assert.equal(st.value, 0); assert.ok(st.exhausted);
    assert.ok(!st.spend(5), 'へとへとの間は使えない');
    for (let i = 0; i < 400; i++) st.update(.05, 'rest', true);
    assert.equal(st.value, STAMINA_MAX); assert.ok(!st.exhausted);
    const air = new Stamina(); air.value = 50;
    for (let i = 0; i < 100; i++) air.update(.05, 'rest', false);
    assert.equal(air.value, 50, '空中や崖では回復しない');
  });

  const { Kit } = await server.ssrLoadModule('/src/adventure/kit.ts');
  const { RECIPES, ITEM_IDS } = await server.ssrLoadModule('/src/adventure/items.ts');
  const { dropsOf, RemainsTracker } = await server.ssrLoadModule('/src/adventure/remains.ts');
  const { WEAPONS, eligiblePart } = await server.ssrLoadModule('/src/e118/gameplay/weaponTypes.ts');

  await test('武器づくり：この世界の素材で、ELEMENT 118 の計算どおり武器が作れる', () => {
    const kit = new Kit();
    kit.add('mta_flint', 2); kit.add('mta_branch', 2); kit.add('mta_plant_fiber', 1); kit.add('mta_rock', 1);
    const axe = kit.craftWeapon({ kind: 'axe', head: 'mta_flint', handle: 'mta_branch', binding: 'mta_plant_fiber' });
    assert.ok(axe && axe.stats.attack > 0 && axe.stats.durability > 0, '石斧ができる');
    assert.equal(kit.count('mta_flint'), 1); assert.equal(kit.count('mta_plant_fiber'), 0);
    assert.equal(kit.weapon, axe, 'できた武器を装備する');
    assert.equal(kit.craftWeapon({ kind: 'hammer', head: 'mta_rock', handle: 'mta_branch', binding: 'mta_plant_fiber' }), null, '結ぶものが足りなければ作れない');
    // 素材ごとに使える部品が決まる
    assert.ok(eligiblePart('handle', 'mta_branch', 'spear') && !eligiblePart('handle', 'mta_fang', 'spear'));
    assert.ok(eligiblePart('head', 'mta_fang', 'spear') && eligiblePart('head', 'mta_rock', 'hammer') && !eligiblePart('head', 'mta_rock', 'spear'));
    // どの種類の武器も、どれかの素材の組み合わせで作れる
    for (const kind of Object.keys(WEAPONS)) {
      const head = ITEM_IDS.find((id) => eligiblePart('head', id, kind)), handle = ITEM_IDS.find((id) => eligiblePart('handle', id, kind));
      assert.ok(head && handle, `${kind} の素材がある`);
    }
  });

  await test('弓・矢・盾：材料がそろうと作れて、矢は射ると減る', () => {
    const kit = new Kit();
    const [bow, arrows, shield] = RECIPES;
    assert.equal(kit.plan(bow), null);
    kit.add('mta_branch', 4); kit.add('mta_plant_fiber', 2); kit.add('mta_flint', 1); kit.add('mta_feather', 1); kit.add('mta_hide', 1);
    assert.ok(kit.craft(bow) && kit.bow && kit.bowOn);
    assert.ok(kit.craft(arrows)); assert.equal(kit.arrows, 5); assert.equal(kit.feathered, 5);
    assert.ok(kit.craft(shield) && kit.shield.defense > 0);
    assert.equal(kit.takeArrow(), true); assert.equal(kit.arrows, 4);
    const saved = JSON.parse(JSON.stringify(kit.save()));
    const again = new Kit(); again.load(saved);
    assert.equal(again.arrows, 4); assert.ok(again.bow && again.shield);
  });

  await test('亡きがら：死んだ生き物の体に合った素材が残る', () => {
    const base = { size: 1, fins: false, legs: 4, horns: 0, fur: 0, wings: 0, diet: 'plant', aggression: 0, form: undefined };
    assert.ok(dropsOf({ ...base, diet: 'meat' }).drops.includes('mta_fang'));
    assert.ok(dropsOf({ ...base, horns: .9 }).drops.includes('mta_horn'));
    assert.ok(dropsOf({ ...base, fur: .9 }).drops.includes('mta_hide'));
    assert.ok(dropsOf({ ...base, wings: .9, legs: 2 }).drops.includes('mta_feather'));
    const seed = 3, settings = preset(0, seed), sim = ecosystem(seed, terrain(seed, settings), settings);
    const tracker = new RemainsTracker();
    tracker.update(sim.state);
    const gone = sim.state.creatures.pop();
    assert.ok(tracker.update(sim.state), '一覧から消えた個体の亡きがらができる');
    assert.ok(Math.abs(tracker.list[0].x - gone.x) < 1e-9 && tracker.list[0].drops.includes('mta_bone'));
  });

  const { Wildlife, maxHpOf, likes } = await server.ssrLoadModule('/src/adventure/wildlife.ts');
  await test('狩り：攻撃で体力が減り、倒すと生態系が死んだ扱いにして亡きがらが残る', () => {
    const seed = 11, settings = preset(0, seed), sim = ecosystem(seed, terrain(seed, settings), settings);
    const wild = new Wildlife(); wild.setSeed(seed);
    const tracker = new RemainsTracker(); tracker.update(sim.state);
    const prey = sim.state.creatures.find((c) => c.genes.diet !== 'meat');
    const before = sim.state.creatures.length;
    let killed = false;
    for (let i = 0; i < 40 && !killed; i++) killed = wild.damage(sim.state, prey, 10, { x: 0, z: 0 });
    assert.ok(killed);
    sim.step(.075, 1);
    assert.ok(!sim.state.creatures.some((c) => c.id === prey.id), '生態系から消える');
    assert.ok(sim.state.creatures.length < before + 2);
    tracker.update(sim.state);
    assert.ok(tracker.list.some((r) => r.drops.includes('mta_bone')), '亡きがらが残る');
  });

  await test('手懐け：好きなえさを何度かやると仲間になり、仲間の子も仲間になる', () => {
    const seed = 12, settings = preset(0, seed), sim = ecosystem(seed, terrain(seed, settings), settings);
    const wild = new Wildlife(); wild.setSeed(seed);
    const herb = sim.state.creatures.find((c) => c.genes.diet === 'plant');
    assert.equal(wild.feed(herb, 'mta_meat', 0), 'refuse', '草食は肉を食べない');
    let r = '';
    for (let i = 0; i < 5 && r !== 'tamed'; i++) r = wild.feed(herb, 'mta_berry', 0);
    assert.equal(r, 'tamed'); assert.ok(wild.tamed(herb.id));
    assert.equal(wild.feed(herb, 'mta_berry', 0), 'fed'); assert.equal(herb.fertility, 1, '仲間にえさで繁殖の準備');
    const mate = sim.state.creatures.find((c) => c !== herb);
    wild.bonds.set(mate.id, { trust: 1, tamed: true, name: 'x', follow: true });
    const child = { ...herb, id: 9999, parents: [herb.id, mate.id] };
    sim.state.creatures.push(child);
    wild.update(sim.state, { x: 0, y: 0, z: 0 }, .1, () => {});
    assert.ok(wild.tamed(9999));
    const saved = JSON.parse(JSON.stringify(wild.save())); const again = new Wildlife(); again.load(saved);
    assert.ok(again.tamed(herb.id));
    assert.ok(maxHpOf(herb, true) > maxHpOf(herb, false), 'ぬしは体力が多い');
  });

  await test('反撃：肉食の生き物は近くの主人公を狙い、届けば攻撃する', () => {
    const seed = 13, settings = preset(0, seed), sim = ecosystem(seed, terrain(seed, settings), settings);
    const wild = new Wildlife(); wild.setSeed(seed);
    const pred = sim.state.creatures.find((c) => c.genes.diet === 'meat') ?? sim.state.creatures[0];
    pred.genes.diet = 'meat'; pred.hunger = .9;
    let hurt = 0;
    wild.update(sim.state, { x: pred.x * HORIZONTAL + .4, y: 0, z: pred.z * HORIZONTAL }, .1, (n) => { hurt += n; });
    assert.equal(pred.action, 'hunt'); assert.ok(hurt > 0);
  });

  const { Civilization, seedAncestors, STAGES } = await server.ssrLoadModule('/src/adventure/civilization.ts');
  await test('人類の祖先がいる島：原人の種族が加わり、保存できる形のまま', () => {
    const seed = 21, settings = preset(0, seed), land = terrain(seed, settings);
    let sim = ecosystem(seed, land, settings);
    seedAncestors(sim.state, seed);
    sim = ecosystem(seed, land, settings, sim.state);
    const civ = new Civilization();
    assert.ok(civ.stage(sim.state) >= 2, `人類がいる（${STAGES[civ.stage(sim.state)]}）`);
    const save = { version: 1, seed, settings, born: 1, saved: 2, state: JSON.parse(JSON.stringify(sim.state)), mode: 'terrarium', civ: civ.s };
    assert.ok(validSave(save), '保存形式として正しい');
    for (let i = 0; i < 400; i++) sim.step(.075, 1);
    assert.ok(sim.state.creatures.length > 0);
  });

  await test('文明：集落に鉱石を届けると「金属を加工する人類」へ進み、文明は交易で広がる', () => {
    const seed = 22, settings = preset(0, seed), land = terrain(seed, settings);
    let sim = ecosystem(seed, land, settings);
    seedAncestors(sim.state, seed);
    const civ = new Civilization();
    const human = sim.state.species.at(-1);
    human.tools = 1; human.cooking = 2;
    const member = sim.state.creatures.find((c) => c.species === human.id);
    sim.state.settlements = [{ id: 1, x: member.x, z: member.z, species: human.id, founded: 0, store: .5 }];
    assert.equal(civ.stage(sim.state), 5, '集落を作る人類');
    assert.equal(civ.deliver(sim.state, 2), false); assert.equal(civ.oresNeeded, 1);
    assert.equal(civ.deliver(sim.state, 1), true); assert.equal(civ.stage(sim.state), 7, '金属');
    civ.s.trades = 6; civ.update(sim.state);
    assert.equal(civ.stage(sim.state), 8, '文明');
  });

  const { Quests } = await server.ssrLoadModule('/src/adventure/quests.ts');
  const { Chronicle } = await server.ssrLoadModule('/src/adventure/chronicle.ts');
  const { buildCave } = await server.ssrLoadModule('/src/adventure/cave.ts');
  const { DISHES, ARMORS } = await server.ssrLoadModule('/src/adventure/items.ts');

  await test('依頼：集落の状況から生まれ、届け物で果たせる', () => {
    const seed = 31, settings = preset(0, seed), land = terrain(seed, settings);
    const sim = ecosystem(seed, land, settings);
    seedAncestors(sim.state, seed);
    const human = sim.state.species.at(-1); human.tools = 1; human.cooking = 2;
    const member = sim.state.creatures.find((c) => c.species === human.id);
    sim.state.settlements = [{ id: 7, x: member.x, z: member.z, species: human.id, founded: 0, store: .1 }];
    const civ = new Civilization(), quests = new Quests(), kit = new Kit();
    const offers = quests.offers(sim.state, civ, seed, 7);
    const food = offers.find((q) => q.kind === 'food');
    assert.ok(food, '蓄えが少ないと食料の依頼'); assert.ok(offers.some((q) => q.kind === 'build'));
    assert.ok(quests.accept(food));
    assert.equal(quests.hand(food, kit), false, '品がないと渡せない');
    kit.add('mta_berry', 4);
    assert.ok(quests.hand(food, kit));
    const done = quests.check(sim.state, kit, civ, { x: 0, z: 0 });
    assert.equal(done.length, 1); assert.ok(sim.state.settlements[0].store > .1, '集落の蓄えが増える');
  });

  await test('洞窟：通路の中は床と天井があり、壁の外は通れない。ぬしは倒せる', () => {
    const cave = buildCave('cave-test', false, 'low');
    const g = cave.ground;
    assert.ok(g.ceilingAt(0, 0) - g.heightAt(0, 0) > 3, '入口に頭上の空間がある');
    assert.ok(g.heightAt(cave.chamber.x, cave.chamber.z) < g.heightAt(cave.chamber.x + 40, cave.chamber.z + 40) - 5, '壁の外は高い（通れない）');
    assert.equal(cave.foes.length, 1);
    let down = false;
    for (let i = 0; i < 40 && !down; i++) down = cave.foes[0].hit(10);
    assert.ok(down && !cave.foes[0].alive);
    assert.ok(cave.targets.length > 0, '水晶がある');
    assert.equal(buildCave('cave-test', true, 'low').foes.length, 0, '踏破した洞窟にぬしはいない');
  });

  await test('料理と防具：材料から作れて、防具は守りの値を持つ', () => {
    const kit = new Kit();
    kit.add('mta_hide', 2); kit.add('mta_plant_fiber', 1);
    assert.ok(kit.craft(RECIPES.find((r) => r.id === 'armor_hide')));
    assert.equal(kit.armorDefense(), ARMORS.armor_hide.defense);
    assert.ok(DISHES.find((d) => d.id === 'mta_stew').pot, '煮込みには鍋が要る');
  });

  await test('記録：テラリウムの出来事が年代記になる', () => {
    const seed = 32, settings = preset(0, seed), sim = ecosystem(seed, terrain(seed, settings), settings);
    const ch = new Chronicle(); ch.update(sim.state, settings);
    sim.state.history.log.push({ t: sim.state.elapsed + 1, type: 'tools', id: 0, generation: 1, species: sim.state.species[0].id });
    ch.update(sim.state, settings);
    assert.ok(ch.list.some((e) => e.text.includes('道具')));
  });

  await test('主人公が近づくと草食の生き物が逃げる（生態系のコードは変えずに）', () => {
    const seed = 99, settings = preset(0, seed);
    const land = terrain(seed, settings);
    const sim = ecosystem(seed, land, settings);
    const prey = sim.state.creatures.find((c) => c.genes.diet !== 'meat' && !c.genes.fins);
    assert.ok(prey);
    let fled = false;
    for (let i = 0; i < 400 && !fled; i++) {
      const player = { x: prey.x + .6, z: prey.z };
      applyPresence(sim.state, player, false);
      sim.step(.075 * ADVENTURE_TIME, 1);
      if (prey.action === 'flee' || prey.action === 'climb') fled = true;
    }
    assert.ok(fled, '逃げる（または木に登る）行動が選ばれる');
  });

  await test('主人公がいても生態系は長く動き続ける（数値が壊れない）', () => {
    const seed = 7, settings = preset(6, seed);
    const land = terrain(seed, settings);
    const sim = ecosystem(seed, land, settings);
    for (let i = 0; i < 3000; i++) {
      applyPresence(sim.state, { x: Math.sin(i / 200) * 6, z: Math.cos(i / 300) * 6 }, i % 7 === 0);
      sim.step(i % 3 ? .075 * ADVENTURE_TIME : .075, .8);
    }
    for (const c of sim.state.creatures) assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z) && Number.isFinite(c.health));
    assert.ok(sim.state.elapsed > 0);
  });

  await test('地上での生き物の速さが自然（最速でも9 m/s未満）', () => {
    const seed = 21, settings = preset(0, seed);
    const land = terrain(seed, settings);
    const sim = ecosystem(seed, land, settings);
    const before = new Map(sim.state.creatures.map((c) => [c.id, { x: c.x, z: c.z }]));
    const realSeconds = 20, steps = realSeconds / .075;
    for (let i = 0; i < steps; i++) sim.step(.075 * ADVENTURE_TIME, 1);
    const speeds = sim.state.creatures.filter((c) => before.has(c.id)).map((c) => Math.hypot(c.x - before.get(c.id).x, c.z - before.get(c.id).z) * HORIZONTAL / realSeconds);
    const top = Math.max(...speeds);
    assert.ok(top < 9, `最も速い個体 ${top.toFixed(2)} m/s`);
  });

  await test('保存形式：世界と主人公の位置を検証する', () => {
    const seed = 5, settings = preset(0, seed);
    const sim = ecosystem(seed, terrain(seed, settings), settings);
    const save = { version: 1, seed, settings, born: 1, saved: 2, state: JSON.parse(JSON.stringify(sim.state)), mode: 'adventure', player: { x: 1, y: 2, z: 3, facing: 0, yaw: 1 } };
    assert.ok(validSave(save));
    assert.ok(!validSave({ ...save, mode: 'other' }));
    assert.ok(!validSave({ ...save, player: { ...save.player, x: NaN } }));
    assert.equal(PREFIX, 'mtAdventure.');
  });

  await test('保存の分離：他の作品の保存キーを読み書きしない', () => {
    const files = [];
    const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
    walk('src');
    for (const f of files.filter((f) => f.endsWith('.ts'))) {
      const text = readFileSync(f, 'utf8');
      assert.ok(!/localStorage\.clear\(/.test(text), `${f}: localStorage.clear() を使わない`);
      if (f.startsWith(join('src', 'mt')) || f.startsWith(join('src', 'e118'))) continue;
      assert.ok(!/monsterTerrarium\.|element118\./.test(text), `${f}: 他の作品の保存キーに触れない`);
      assert.ok(!/localStorage/.test(text), `${f}: この作品は localStorage を使わない`);
    }
    // 取り込んだテラリウムの保存処理（save.ts）は持ち込んでいない。
    assert.ok(!files.some((f) => f === join('src', 'mt', 'save.ts')));
    assert.ok(readFileSync('scripts/offline.mjs', 'utf8').includes("'mtAdventure.shell.'"));
  });

  await test('マス目に分けた描画：位置ごとに振り分け、増えても入りきる', async () => {
    const THREE = await server.ssrLoadModule('three');
    const { Chunked } = await server.ssrLoadModule('/src/adventure/chunked.ts');
    const scene = new THREE.Scene();
    const c = new Chunked(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 100, 4, { color: true, castShadow: true });
    const m = new THREE.Matrix4();
    const fill = (n) => { c.begin(); for (let i = 0; i < n; i++) c.push(m.makeTranslation(-90 + (i % 10) * 20, 0, -90 + Math.floor(i / 10) % 10 * 20), new THREE.Color(1, 0, 0)); c.end(); };
    fill(100);
    assert.equal(c.total, 100);
    assert.equal(c.chunks, 16);
    const meshes = scene.children.filter((o) => o.isInstancedMesh);
    assert.equal(meshes.reduce((s, o) => s + o.count, 0), 100);
    for (const o of meshes) { assert.ok(o.boundingSphere.radius < 60, 'マスの範囲だけを囲む'); assert.ok(o.castShadow); }
    fill(1000); // 同じ場所に重ねて10倍：入れ物が足りなければ作り直す
    assert.equal(scene.children.filter((o) => o.isInstancedMesh).reduce((s, o) => s + o.count, 0), 1000);
    fill(0);
    assert.equal(c.chunks, 0);
    c.cullFar(new THREE.Vector3(), 10);
    c.dispose();
    assert.equal(scene.children.length, 0);
  });

  await test('取り込んだ既存コード（src/mt・src/e118）は元のまま', async () => {
    const { createHash } = await import('node:crypto');
    const hashes = JSON.parse(readFileSync('docs/vendor-hashes.json', 'utf8'));
    for (const [file, hash] of Object.entries(hashes)) {
      assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), hash, `${file} が変更されています（変える場合は docs/REUSE_LOG.md に記録して更新）`);
    }
  });

  console.log(`\n${passed} tests passed`);
} finally {
  await server.close();
}
