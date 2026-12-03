"""ブラウザでの通し確認：世界を創る → テラリウム → 地上へ降りる → 歩く・ジャンプ → 空へ戻る → 保存。
使い方：npm run build && npx vite preview --port 4173 & python3 scripts/browser-check.py
スクリーンショットは shots/ に保存する。"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

URL = os.environ.get('URL', 'http://localhost:4173/?test')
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

print(json.dumps({'start': start, 'moved': moved, 'run': run, 'climb': climb, 'river': river, 'creatures': info, 'storage': keys, 'reload': again}, ensure_ascii=False, indent=1))
dist = ((moved['x'] - start['x']) ** 2 + (moved['z'] - start['z']) ** 2) ** .5
print('walked', round(dist, 1), 'm; penetration', moved['penetration'])
print('errors', errors)
ok = (climb is None or (climb['during'] and climb['during_y'] > climb['before_y'] + .5)) and run['stamina'] < 100 and dist > 5 and moved['penetration'] < .05 and not errors and all(n.startswith('mtAdventure.') for n in keys['dbs']) and again['pop']
sys.exit(0 if ok else 1)
