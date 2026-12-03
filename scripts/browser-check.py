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

print(json.dumps({'start': start, 'moved': moved, 'creatures': info, 'storage': keys, 'reload': again}, ensure_ascii=False, indent=1))
dist = ((moved['x'] - start['x']) ** 2 + (moved['z'] - start['z']) ** 2) ** .5
print('walked', round(dist, 1), 'm; penetration', moved['penetration'])
print('errors', errors)
ok = dist > 5 and moved['penetration'] < .05 and not errors and all(n.startswith('mtAdventure.') for n in keys['dbs']) and again['pop']
sys.exit(0 if ok else 1)
