// 料理：たき火（自分で置いたもの、または集落の火）のそばで、食材から料理を作る。
import { DISHES, itemName, itemNote } from './items';
import type { Kit } from './kit';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function cooking(root: HTMLElement, kit: Kit, say: (t: string) => void) {
  let open = false;
  function hide() { open = false; root.hidden = true; }
  function show() {
    open = true; root.hidden = false;
    root.innerHTML = `<div class="talk-panel cook-panel" role="dialog" aria-label="料理">
      <header><b>たき火で料理</b><span>${kit.pot ? '石の鍋あり' : '石の鍋なし（煮込みには鍋が必要）'}</span><button type="button" data-close>やめる</button></header>
      <ul class="talk-trades">${DISHES.map((d, i) => {
        const ok = d.needs.every(([id, n]) => kit.count(id) >= n) && (!d.pot || kit.pot);
        return `<li><span><b>${esc(itemName(d.id))}</b>　${esc(d.needs.map(([id, n]) => `${itemName(id)}×${n}`).join('＋'))}${d.pot ? '＋石の鍋' : ''}<br><small>${esc(d.note)}</small></span><button type="button" data-dish="${i}" ${ok ? '' : 'disabled'}>つくる</button></li>`;
      }).join('')}</ul>
      <p class="note">できた料理はポーチの「持ち物」から食べられます。${esc(itemNote('mta_stew'))}</p></div>`;
    root.querySelector<HTMLButtonElement>('[data-close]')!.onclick = hide;
    root.querySelectorAll<HTMLButtonElement>('[data-dish]').forEach((b) => (b.onclick = () => {
      const d = DISHES[Number(b.dataset.dish)];
      if (!d.needs.every(([id, n]) => kit.count(id) >= n) || (d.pot && !kit.pot)) return;
      for (const [id, n] of d.needs) kit.inv[id] -= n;
      kit.add(d.id);
      say(`${itemName(d.id)}ができた`);
      show();
    }));
  }
  return { show, hide, get open() { return open; } };
}
