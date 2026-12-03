import type { InputState } from '../e118/core/input';

/**
 * ゲームパッドとキーボードで画面（ポーチ・会話・料理・図鑑）を操作する。
 * 十字キー／左スティック／矢印キーでボタンを選び、A（Enter・E）で押す。B（Space）で閉じる。L・R でタブを切り替える。
 * ELEMENT 118 の入力（共通の input）だけを読み、ボタンの番号やキーは見ない。
 */
export function padNav(layers: { root: () => HTMLElement | null; close: () => void; isOpen: () => boolean }[]) {
  let focused: HTMLElement | undefined;
  let held = 0, repeatAt = 0, lastDir = '';
  let lastAt: { x: number; y: number; key: string } | undefined;
  const keyOf = (el: HTMLElement) => [...el.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `${a.name}=${a.value}`).join('&') + '|' + el.textContent;

  const visible = (el: HTMLElement) => {
    if (el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const buttons = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled]), [data-pad]')].filter(visible);

  function setFocus(el: HTMLElement | undefined) {
    focused?.classList.remove('pad-focus');
    focused = el;
    if (!el) return;
    el.classList.add('pad-focus');
    const r = el.getBoundingClientRect();
    lastAt = { x: r.left + r.width / 2, y: r.top + r.height / 2, key: keyOf(el) };
    // ブラウザ自身のフォーカスは使わない（Enter・Space で二重に押されるのを防ぐ）。
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && active.tagName === 'BUTTON') active.blur();
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /** 選択肢（素材の選択など）は左右で切り替える。 */
  function cycle(sel: HTMLSelectElement, step: number) {
    const n = sel.options.length;
    if (n < 2) return;
    let i = sel.selectedIndex;
    for (let k = 0; k < n; k++) { i = (i + step + n) % n; if (!sel.options[i].disabled) break; }
    sel.selectedIndex = i;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    sel.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** いまの選択から、押した向きにいちばん近いボタンへ。 */
  function move(list: HTMLElement[], dx: number, dy: number) {
    if (!focused || !list.includes(focused)) { setFocus(list.find((b) => !b.matches('[data-close]')) ?? list[0]); return; }
    const a = focused.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best: HTMLElement | undefined, score = Infinity;
    for (const b of list) {
      if (b === focused) continue;
      const r = b.getBoundingClientRect(), bx = r.left + r.width / 2, by = r.top + r.height / 2;
      const along = (bx - ax) * dx + (by - ay) * dy; // 押した向きにどれだけ進むか
      if (along <= 4) continue;
      const side = Math.abs((bx - ax) * dy) + Math.abs((by - ay) * dx); // 横へのずれ
      const s = along + side * 2.2;
      if (s < score) { score = s; best = b; }
    }
    if (best) setFocus(best);
  }

  return {
    /** 画面が開いていれば操作を受け取り、true を返す（そのフレームの入力はゲームに渡さない）。 */
    update(input: InputState, dt: number) {
      const layer = layers.find((l) => l.isOpen());
      const root = layer?.root();
      if (!layer || !root) { if (focused) setFocus(undefined); lastAt = undefined; held = 0; return false; }
      const list = buttons(root);
      // 押したあとに画面が描き直されたら、同じボタン（なければいちばん近いボタン）を選び直す。
      if (focused && !root.contains(focused)) {
        focused = undefined;
        const at = lastAt;
        if (at && list.length) setFocus(list.find((b) => keyOf(b) === at.key) ?? list.reduce((a, b) => {
          const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
          return Math.hypot(rb.left + rb.width / 2 - at.x, rb.top + rb.height / 2 - at.y) < Math.hypot(ra.left + ra.width / 2 - at.x, ra.top + ra.height / 2 - at.y) ? b : a;
        }));
      }
      // 向き：十字キー（menuX/Y）か、左スティック・矢印キー（moveX/Y）。押しっぱなしは少し待ってから繰り返す。
      let dx = input.menuX || 0, dy = -(input.menuY || 0);
      if (!dx && !dy && Math.hypot(input.moveX, input.moveY) > .55) {
        if (Math.abs(input.moveX) > Math.abs(input.moveY)) dx = Math.sign(input.moveX); else dy = -Math.sign(input.moveY);
      }
      const dir = dx || dy ? `${dx},${dy}` : '';
      if (dir) {
        held += dt;
        const go = () => focused instanceof HTMLSelectElement && dx && !dy && list.includes(focused) ? cycle(focused, dx) : move(list, dx, dy);
        if (dir !== lastDir) { held = 0; repeatAt = .38; go(); }
        else if (held >= repeatAt) { repeatAt = held + .13; go(); }
      } else held = 0;
      lastDir = dir;
      if (input.action) {
        if (focused instanceof HTMLSelectElement && list.includes(focused)) cycle(focused, 1);
        else if (focused && list.includes(focused)) focused.click();
        else setFocus(list.find((b) => !b.matches('[data-close]')) ?? list[0]);
      }
      if (input.jump) { layer.close(); setFocus(undefined); lastAt = undefined; }
      if (input.toolNext || input.toolPrev) {
        const tabs = list.filter((b) => b.matches('[data-tab]'));
        if (tabs.length) {
          const i = tabs.findIndex((t) => t.getAttribute('aria-pressed') === 'true' || t.classList.contains('on'));
          tabs[(Math.max(0, i) + (input.toolNext ? 1 : tabs.length - 1)) % tabs.length].click();
          setFocus(undefined); lastAt = undefined;
        }
      }
      // ここで使った入力は、ゲーム（攻撃・ジャンプ・道具の切り替え）には渡さない。
      input.action = input.jump = input.toolNext = input.toolPrev = input.breakForm = input.actionR = false;
      return true;
    },
    get focused() { return focused; },
  };
}
