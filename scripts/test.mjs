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
  const { adventureGround, findSpawn } = await server.ssrLoadModule('/src/adventure/ground.ts');
  const { HORIZONTAL, VERTICAL, ADVENTURE_TIME } = await server.ssrLoadModule('/src/adventure/scale.ts');
  const { applyPresence } = await server.ssrLoadModule('/src/adventure/presence.ts');
  const { validSave, PREFIX } = await server.ssrLoadModule('/src/save.ts');

  for (const biome of [0, 1, 6]) {
    const seed = 1234 + biome, settings = preset(biome, seed);
    const land = terrain(seed, settings);
    const spawnU = findSpawn(land, seed);
    const ground = adventureGround(land, { x: spawnU.x * HORIZONTAL, z: spawnU.z * HORIZONTAL });

    await test(`biome ${biome}: 地上の地形はテラリウムの地形を引き伸ばしたもの`, () => {
      for (const [ux, uz] of [[0, 0], [3, -2], [-5, 4], [spawnU.x, spawnU.z]]) {
        assert.ok(Math.abs(ground.heightAt(ux * HORIZONTAL, uz * HORIZONTAL) - land.height(ux, uz) * VERTICAL) < 1e-9);
      }
      // 島の外は海の下へ下っていく。
      assert.ok(ground.heightAt(ground.limitRadius, 0) < 0);
      assert.equal(ground.waterAt(ground.limitRadius, 0), 0);
      assert.ok(ground.shoreRadius * 2 > 190, '冒険できる広さがある（直径約190m以上）');
    });

    await test(`biome ${biome}: 降り立つ場所は乾いた歩ける地面`, () => {
      assert.ok(land.walkable(spawnU.x, spawnU.z), 'walkable');
      assert.ok(ground.heightAt(ground.spawn.x, ground.spawn.z) > 0, '水の上ではない');
      assert.equal(ground.waterAt(ground.spawn.x, ground.spawn.z), null);
    });
  }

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
