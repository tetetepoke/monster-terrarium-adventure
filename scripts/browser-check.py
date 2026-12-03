"""ブラウザでの通し確認：世界を創る → テラリウム → 地上へ降りる → 歩く・ジャンプ → 空へ戻る → 保存。
使い方：npm run build && npx vite preview --port 4173 & python3 scripts/browser-check.py
スクリーンショットは shots/ に保存する。"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

URL = os.environ.get('URL', 'http://localhost:4173/?test&fixedq')
os.makedirs('shots', exist_ok=True)
errors = []

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    # iPhone 横向きに近い画面
    ctx = browser.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.goto(URL)
    page.wait_for_selector('#setup:not([hidden])', timeout=20000)
    page.screenshot(path='shots/0-setup.png')
    page.check('#ancestors')
    page.click('#setup button[type=submit]')
    page.wait_for_selector('#modebar:not([hidden])', timeout=20000)
    time.sleep(2.5)
    page.screenshot(path='shots/1-terrarium.png')
    page.evaluate('window.__mta.switchMode()')
    time.sleep(2.5)
    assert page.evaluate('window.__mta.mode') == 'adventure'
    page.screenshot(path='shots/2-landed.png')
    start = page.evaluate('window.__mta.adventure.debug()')
    # 前へ歩く（キーボード）
    page.keyboard.down('KeyW'); time.sleep(2.2); page.keyboard.up('KeyW')
    page.keyboard.down('ShiftLeft'); page.keyboard.down('KeyW'); time.sleep(1.5)
    page.keyboard.press('Space'); time.sleep(.25)
    page.screenshot(path='shots/3-run-jump.png')
    page.keyboard.up('KeyW'); page.keyboard.up('ShiftLeft')
    time.sleep(.8)
    moved = page.evaluate('window.__mta.adventure.debug()')
    # 視点をぐるっと回して景色を見る
    page.mouse.move(600, 200); page.mouse.down(); page.mouse.move(380, 230, steps=12); page.mouse.up()
    time.sleep(1)
    page.screenshot(path='shots/4-look.png')
    info = page.evaluate('({n: window.__mta.adventure.creatureCount, pop: window.__mta.state.creatures.length})')
    # スタミナ：走り続けると減る
    page.keyboard.down('ShiftLeft'); page.keyboard.down('KeyW'); time.sleep(2.5)
    run = page.evaluate('window.__mta.adventure.debug()')
    page.keyboard.up('KeyW'); page.keyboard.up('ShiftLeft')
    # 崖登り：崖の下に立ち、壁に向かって進む
    cliff = page.evaluate('window.__mta.adventure.test.findCliff()')
    climb = None
    if cliff:
        page.evaluate(f"window.__mta.adventure.test.teleport({cliff['x']}, {cliff['z']})")
        page.evaluate(f"window.__mta.adventure.test.face({cliff['uphill']} + Math.PI)")
        time.sleep(.6)
        before = page.evaluate('window.__mta.adventure.debug()')
        page.keyboard.down('KeyW'); time.sleep(1.6)
        during = page.evaluate('window.__mta.adventure.debug()')
        page.screenshot(path='shots/6-climb.png')
        time.sleep(3.5)
        page.keyboard.up('KeyW')
        after = page.evaluate('window.__mta.adventure.debug()')
        climb = {'before_y': before['y'], 'during': during['climbing'], 'during_y': during['y'], 'after_y': after['y'], 'after_climbing': after['climbing'], 'stamina': after['stamina']}
    # 川
    river = page.evaluate('''(() => { const d = window.__mta.adventure.debug(); return d.river; })()''')
    # 採集：岩と木を叩く
    gather = {}
    for kind in ['rock', 'tree']:
        if page.evaluate(f"window.__mta.adventure.test.faceNearest('{kind}')"):
            time.sleep(.4)
            for _ in range(6):
                page.keyboard.press('KeyF'); time.sleep(.7)
    gather = page.evaluate('({...window.__mta.kit.inv})')
    page.screenshot(path='shots/8-gather.png')
    # ポーチで武器をつくる（足りない素材はテスト用に補う）
    page.evaluate('''(() => { const k = window.__mta.kit; k.add('mta_flint', 2); k.add('mta_branch', 3); k.add('mta_plant_fiber', 3); k.add('mta_feather', 1); })()''')
    page.keyboard.press('KeyI'); time.sleep(.8)
    page.click('[data-tab=craft]'); time.sleep(.8)
    page.screenshot(path='shots/9-forge.png')
    page.click('[data-forge]'); time.sleep(.5)
    page.click('[data-make=bow]'); time.sleep(.3)
    page.click('[data-make=arrows]'); time.sleep(.3)
    page.click('[data-tab=items]'); time.sleep(1.2)
    page.screenshot(path='shots/10-items.png')
    page.click('[data-close]'); time.sleep(.3)
    crafted = page.evaluate('({tools: window.__mta.kit.tools.map(t => t.name), bow: !!window.__mta.kit.bow, arrows: window.__mta.kit.arrows})')
    # 弓で射る
    page.keyboard.press('KeyF'); time.sleep(.6)
    page.screenshot(path='shots/11-shoot.png')
    shot = page.evaluate('window.__mta.kit.arrows')
    page.keyboard.press('KeyZ'); time.sleep(.4)  # 装備を切り替え（弓→斧）
    page.keyboard.press('KeyF'); time.sleep(.22)
    page.screenshot(path='shots/12-swing.png')
    # Phase 4：えさをやって仲間にする・狩る・ハート
    page.evaluate("window.__mta.kit.add('mta_berry', 6)")
    tame = None
    cid = page.evaluate("window.__mta.adventure.test.nearCreature(window.__mta.state, 'plant')")
    if cid is not None:
        for _ in range(8):
            page.evaluate(f"window.__mta.adventure.test.nearCreature(window.__mta.state, 'plant')")
            time.sleep(.25)
            page.keyboard.press('KeyE'); time.sleep(.35)
            if page.evaluate("[...window.__mta.wild.bonds.values()].some(b => b.tamed)"): break
        tame = page.evaluate("[...window.__mta.wild.bonds.values()].map(b => ({name: b.name, tamed: b.tamed, trust: b.trust}))")
        page.screenshot(path='shots/13-tamed.png')
    page.keyboard.press('KeyI'); time.sleep(.6); page.click('[data-tab=friends]'); time.sleep(.6)
    page.screenshot(path='shots/14-friends.png'); page.click('[data-close]'); time.sleep(.3)
    hearts = page.evaluate("document.querySelectorAll('#hearts i').length")
    # Phase 5：この世界の人間として・住人と話す
    page.evaluate('window.__mta.becomeHuman()'); time.sleep(1)
    human = page.evaluate('''(() => { const s = window.__mta.state; const a = window.__mta.adventure;
      const p = s.creatures.find(c => c.genes.form !== undefined && c.genes.legs === 2 && c.genes.arms);
      if (!p) return null; a.test.teleport(p.x * 8 + 1.5, p.z * 8); return p.id; })()''')
    talked = False
    if human is not None:
        time.sleep(.4)
        page.keyboard.press('KeyE'); time.sleep(.8)
        talked = page.evaluate("!document.querySelector('#talk').hidden")
        page.screenshot(path='shots/15-talk.png')
        if talked: page.click('#talk [data-close]')
    stage = page.evaluate('window.__mta.adventure.civStage')
    # Phase 6：たき火と料理・洞窟・依頼・記録
    page.evaluate("(()=>{const k=window.__mta.kit; k.add('mta_branch',3); k.add('mta_flint',2); k.add('mta_meat',2);})()")
    page.keyboard.press('KeyI'); time.sleep(.5); page.click('[data-tab=craft]'); time.sleep(.5)
    page.click('[data-make=campfire]'); time.sleep(.3); page.click('[data-tab=items]'); time.sleep(.5)
    page.click('[data-item=mta_campfire_kit]'); time.sleep(.3)
    page.click('#pouchNote button:last-child'); time.sleep(.6)
    page.keyboard.press('KeyE'); time.sleep(.6)
    cooked = False
    if page.evaluate("!document.querySelector('#talk').hidden && !!document.querySelector('.cook-panel')"):
        page.click('[data-dish="0"]'); time.sleep(.3)
        page.screenshot(path='shots/16-cook.png')
        page.click('#talk [data-close]')
        cooked = page.evaluate("window.__mta.kit.count('mta_cooked_meat') > 0")
    cave = None
    if page.evaluate('window.__mta.adventure.test.goEntrance()'):
        time.sleep(.5); page.keyboard.press('KeyE'); time.sleep(1.2)
        inside = page.evaluate('window.__mta.adventure.inCave')
        page.screenshot(path='shots/17-cave.png')
        page.evaluate('window.__mta.adventure.test.toBoss()'); time.sleep(1.2)
        for _ in range(4): page.keyboard.press('KeyF'); time.sleep(.6)
        page.screenshot(path='shots/18-cave-boss.png')
        cave = {'inside': inside, 'boss': page.evaluate('window.__mta.adventure.caveBossAlive')}
    page.keyboard.press('KeyI'); time.sleep(.5); page.click('[data-tab=quests]'); time.sleep(.5)
    page.screenshot(path='shots/19-quests.png'); page.click('[data-tab=story]'); time.sleep(.4)
    page.screenshot(path='shots/20-story.png'); page.click('[data-close]'); time.sleep(.3)
    if page.evaluate('window.__mta.adventure.inCave'):
        page.evaluate("window.__mta.adventure.test.teleport(0,0)") if False else None
    # 地図を広げる
    page.click('#minimap'); time.sleep(.6)
    page.screenshot(path='shots/7-map.png')
    page.click('#minimap'); time.sleep(.3)
    page.evaluate('window.__mta.switchMode()')
    time.sleep(1.5)
    assert page.evaluate('window.__mta.mode') == 'terrarium'
    page.screenshot(path='shots/5-back.png')
    page.evaluate('window.__mta.save()')
    time.sleep(.5)
    keys = page.evaluate('''async () => {
      const dbs = (await indexedDB.databases()).map(d => d.name);
      return { dbs, local: Object.keys(localStorage) };
    }''')
    # 読み込み直すと、同じ世界・同じモードで続く
    page.reload(); time.sleep(4)
    again = page.evaluate('({mode: window.__mta.mode, pop: window.__mta.state?.creatures.length})')
    browser.close()

print(json.dumps({'start': start, 'moved': moved, 'run': run, 'climb': climb, 'river': river, 'gather': gather, 'crafted': crafted, 'arrows_after_shot': shot, 'tame': tame, 'hearts': hearts, 'talked': talked, 'stage': stage, 'cooked': cooked, 'cave': cave, 'creatures': info, 'storage': keys, 'reload': again}, ensure_ascii=False, indent=1))
dist = ((moved['x'] - start['x']) ** 2 + (moved['z'] - start['z']) ** 2) ** .5
print('walked', round(dist, 1), 'm; penetration', moved['penetration'])
print('errors', errors)
ok = cooked and (cave is None or cave['inside']) and talked and stage >= 2 and hearts == 5 and (tame is None or any(t['tamed'] for t in tame)) and len(crafted['tools']) >= 1 and crafted['bow'] and shot == crafted['arrows'] - 1 and (climb is None or (climb['during'] and climb['during_y'] > climb['before_y'] + .5)) and run['stamina'] < 100 and dist > 5 and moved['penetration'] < .05 and not errors and all(n.startswith('mtAdventure.') for n in keys['dbs']) and again['pop']
sys.exit(0 if ok else 1)
