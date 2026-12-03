"""重さの計測：テラリウム（×1・×16）・地上（立ち止まり・走る・見回す）・洞窟・ポーチを開いた状態を測る。
使い方：npm run build && npx vite preview --port 4173 & python3 scripts/perf-check.py
SOAK=秒数 を付けると、地上を歩き回り・テラリウムと行き来しながら長時間動かし、メモリと描画資源の増え方を記録する。
注意：この環境はソフトウェア描画（SwiftShader）なので fps の絶対値は実機と違う。描画回数・三角形数・生態系の計算時間を比べる。"""
import json, os, time
from playwright.sync_api import sync_playwright

URL = os.environ.get('URL', 'http://localhost:4173/?test&perf&fixedq')
SOAK = int(os.environ.get('SOAK', '0'))
os.makedirs('shots', exist_ok=True)
errors = []


def sample(page, seconds):
    """数秒待ってから、直近1秒の計測値と描画の数を読む。"""
    time.sleep(seconds)
    return page.evaluate('''(() => { const m = window.__mta; const p = {...m.perf};
      const g = m.mode === 'adventure' ? m.adventure.stats() : null;
      return {fps: p.fps, frameMs: p.frameMs, simMs: p.simMs, drawMs: p.drawMs, heap: p.heap, creatures: m.state.creatures.length, ...(g || {})}; })()''')


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'])
    ctx = browser.new_context(viewport={'width': 844, 'height': 390}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.goto(URL)
    page.wait_for_selector('#setup:not([hidden])', timeout=20000)
    page.check('#ancestors')
    page.click('#setup button[type=submit]')
    page.wait_for_selector('#modebar:not([hidden])', timeout=20000)
    out = {}
    out['terrarium_x1'] = sample(page, 3.5)
    for _ in range(3): page.click('#speed-button'); time.sleep(.2)
    out['terrarium_fast'] = sample(page, 3.5)
    while 'x1' not in page.inner_text('#speed-button').replace('×', 'x'): page.click('#speed-button'); time.sleep(.2)
    page.evaluate('window.__mta.switchMode()')
    out['ground_idle'] = sample(page, 4)
    page.screenshot(path='shots/perf-ground.png')
    page.keyboard.down('ShiftLeft'); page.keyboard.down('KeyW')
    out['ground_run'] = sample(page, 3)
    page.keyboard.up('KeyW'); page.keyboard.up('ShiftLeft')
    page.mouse.move(600, 200); page.mouse.down(); page.mouse.move(300, 220, steps=30); page.mouse.up()
    out['ground_look'] = sample(page, 2)
    page.keyboard.press('KeyI')
    out['pouch_open'] = sample(page, 2.5)
    page.click('[data-close]'); time.sleep(.3)
    if page.evaluate('window.__mta.adventure.test.goEntrance()'):
        time.sleep(.5); page.keyboard.press('KeyE')
        out['cave'] = sample(page, 3)
        page.screenshot(path='shots/perf-cave.png')
        page.evaluate('window.__mta.adventure.test.teleport(0, 0)')  # 洞窟内では出口付近へ戻るだけ
        time.sleep(.3)
    soak = []
    if SOAK:
        if page.evaluate('window.__mta.adventure.inCave'):
            # 出口まで歩いて出る代わりに、洞窟を出る処理を直接呼ぶ
            page.evaluate('window.__mta.adventure.test.leaveCave && window.__mta.adventure.test.leaveCave()')
            time.sleep(.5)
        end = time.time() + SOAK
        turn = 0
        while time.time() < end:
            turn += 1
            if turn % 5 == 0 and not page.evaluate('window.__mta.adventure.inCave'):
                page.evaluate('window.__mta.switchMode()'); time.sleep(3)
                page.evaluate('window.__mta.switchMode()'); time.sleep(1)
            page.keyboard.down('ShiftLeft'); page.keyboard.down('KeyW'); time.sleep(4)
            page.keyboard.up('KeyW'); page.keyboard.up('ShiftLeft')
            page.mouse.move(600, 200); page.mouse.down(); page.mouse.move(420, 210, steps=10); page.mouse.up()
            page.evaluate('window.gc && window.gc()')
            s = sample(page, 1.2)
            s['t'] = round(SOAK - (end - time.time()))
            soak.append(s)
            print(json.dumps(s, ensure_ascii=False), flush=True)
        out['soak_first'] = soak[0] if soak else None
        out['soak_last'] = soak[-1] if soak else None
    out['errors'] = errors
    print(json.dumps(out, ensure_ascii=False, indent=1))
    with open('shots/perf.json', 'w') as f: json.dump({'summary': out, 'soak': soak}, f, ensure_ascii=False, indent=1)
    browser.close()
