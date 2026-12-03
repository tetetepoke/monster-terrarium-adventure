"""ゲームパッド操作の確認（ブラウザのゲームパッドを差し替えて、Switch Pro コントローラーのふりをする）。
使い方：npm run build && npx vite preview --port 4173 & python3 scripts/pad-check.py"""
import json, os, time
from playwright.sync_api import sync_playwright

URL = os.environ.get('URL', 'http://localhost:4173/?test&fixedq')
FAKE = '''
window.__pad = { buttons: new Array(17).fill(false), axes: [0, 0, 0, 0], on: false };
navigator.getGamepads = () => window.__pad.on ? [{ id: 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(),
  axes: window.__pad.axes.slice(), buttons: window.__pad.buttons.map((p) => ({ pressed: p, touched: p, value: p ? 1 : 0 })) }] : [];
'''
# 標準配置のボタン番号
B, A, Y, X, L, R, ZL, ZR, MINUS, PLUS, L3, R3, UP, DOWN, LEFT, RIGHT = range(16)
errors = []

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx = browser.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=2)
    ctx.add_init_script(FAKE)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))

    def press(i, hold=.15):
        page.evaluate(f'window.__pad.buttons[{i}] = true'); time.sleep(hold)
        page.evaluate(f'window.__pad.buttons[{i}] = false'); time.sleep(.2)

    page.goto(URL)
    page.wait_for_selector('#setup:not([hidden])', timeout=20000)
    page.check('#ancestors')
    page.click('#setup button[type=submit]')
    page.wait_for_selector('#modebar:not([hidden])', timeout=20000)
    time.sleep(1.5)
    page.evaluate('window.__mta.switchMode()'); time.sleep(2.5)
    page.evaluate('window.__pad.on = true'); time.sleep(.6)
    connected = page.inner_text('body')
    r = {}
    r['notice'] = 'コントローラーをつなぎました' in connected
    # −ボタン以外で：スティックを倒すと歩く
    a = page.evaluate('window.__mta.adventure.debug()')
    page.evaluate('window.__pad.axes[1] = -1'); time.sleep(1.5); page.evaluate('window.__pad.axes[1] = 0'); time.sleep(.3)
    b = page.evaluate('window.__mta.adventure.debug()')
    r['walked'] = round(((b['x'] - a['x']) ** 2 + (b['z'] - a['z']) ** 2) ** .5, 2)
    r['hint'] = page.inner_text('#hint') if page.is_visible('#hint') else ''
    # ＋でポーチ、十字キーで選ぶ、R で次のタブ、B で閉じる（ジャンプしない）
    press(PLUS)
    r['pouch_open'] = page.evaluate('window.__mta.bag.open')
    press(DOWN); press(RIGHT)
    r['focus1'] = page.evaluate("document.querySelector('.pad-focus')?.textContent || ''")
    press(R)
    r['tab_after_R'] = page.evaluate("document.querySelector('#pouch [data-tab][aria-pressed=true]')?.dataset.tab")
    page.evaluate("(() => { const k = window.__mta.kit; k.add('mta_flint', 2); k.add('mta_branch', 3); k.add('mta_plant_fiber', 3); k.add('mta_fang', 2); k.add('mta_horn', 2); k.add('mta_bone', 2); window.__mta.bag.render(); })()")
    time.sleep(.3)
    for _ in range(3): press(DOWN)
    r['focus2'] = page.evaluate("document.querySelector('.pad-focus')?.textContent || ''")
    # 素材の選択肢：上へ移って、左右で切り替える
    for _ in range(4):
        if page.evaluate("document.querySelector('.pad-focus')?.tagName") == 'SELECT': break
        press(DOWN)
    sel = page.evaluate("(() => { const s = document.querySelector('.pad-focus'); return s && s.tagName === 'SELECT' ? s.selectedIndex : null; })()")
    press(RIGHT)
    r['select'] = [sel, page.evaluate("(() => { const s = document.querySelector('.pad-focus'); return s && s.tagName === 'SELECT' ? s.selectedIndex : null; })()")]
    page.screenshot(path='shots/pad-pouch.png')
    y0 = page.evaluate('window.__mta.adventure.debug().y')
    press(B); time.sleep(.3)
    r['pouch_closed'] = not page.evaluate('window.__mta.bag.open')
    r['no_jump'] = abs(page.evaluate('window.__mta.adventure.debug().y') - y0) < .05
    # B だけ押すとジャンプする
    page.evaluate('window.__pad.buttons[0] = true'); time.sleep(.25)
    r['jump'] = page.evaluate('window.__mta.adventure.debug().y') - y0 > .2
    page.evaluate('window.__pad.buttons[0] = false'); time.sleep(.8)
    # R3 で地図を広げる
    press(R3); time.sleep(.3)
    r['map_expanded'] = page.evaluate("document.getElementById('minimap').classList.contains('expanded')")
    press(R3)
    # キーボード：I でポーチ、矢印と Enter で選ぶ、Space で閉じる
    page.keyboard.press('KeyI'); time.sleep(.3)
    page.keyboard.press('ArrowDown'); time.sleep(.3)
    r['kb_focus'] = page.evaluate("document.querySelector('.pad-focus')?.textContent || ''")
    page.keyboard.press('Space'); time.sleep(.3)
    r['kb_closed'] = not page.evaluate('window.__mta.bag.open')
    r['errors'] = errors
    print(json.dumps(r, ensure_ascii=False, indent=1))
    ok = r['notice'] and r['walked'] > 2 and r['pouch_open'] and r['focus1'] and r['tab_after_R'] == 'craft' and r['pouch_closed'] and r['no_jump'] and r['jump'] and r['map_expanded'] and r['select'][0] is not None and r['select'][0] != r['select'][1] and r['kb_focus'] and r['kb_closed'] and not errors
    print('OK' if ok else 'NG')
    browser.close()
