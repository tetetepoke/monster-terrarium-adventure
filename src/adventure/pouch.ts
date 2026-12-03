// ポーチ（持ち物・装備・ものづくり）の画面。
// 武器は「種類を選ぶ → 攻撃部分・柄・結ぶものを選ぶ」と、ELEMENT 118 の計算で性能が決まり、
// 完成品を3Dで回して確かめられる（3D表示も ELEMENT 118 のアイテムビューアをそのまま使う）。
import { WEAPONS, eligiblePart, type WeaponKind, type PartSlot } from '../e118/gameplay/weaponTypes';
import { partsNeeded, toolMesh, type ToolDesign } from '../e118/ch1/game/craft';
import { mountPreview, thumbnail, unmount, equipmentThumbnail, zoomPreview } from '../e118/ch1/itemViewer';
import { ITEM_IDS, RECIPES, eraNames, itemName, itemNote, bowMesh, shieldMesh, arrowMesh, type Era } from './items';
import { previewTool, type Kit } from './kit';
import { FOOD } from './items';
import { HEART, rideable, type Wildlife } from './wildlife';
import { rewardText, type Quests } from './quests';
import type { Chronicle } from './chronicle';
import { HORIZONTAL as SC } from './scale';
import type { State } from '../mt/ecosystem';
import { lifeOf } from '../mt/ecosystem';
import { archetype } from '../mt/bestiary';

const slotNames: Record<PartSlot, string> = { head: '攻撃部分', handle: '柄', binding: '結ぶもの' };
const statNames = { cut: '切る', impact: '叩く', pierce: '突く' } as const;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export type PouchExt = { quests: Quests; chronicle: Chronicle; offers: () => import('./quests').Quest[]; place: () => boolean; eat: (id: string) => void; player: () => { x: number; z: number } | undefined };
export function pouch(root: HTMLElement, kit: Kit, wild: Wildlife, getState: () => State | undefined, say: (t: string) => void, ext: PouchExt) {
  let tab: 'items' | 'craft' | 'friends' | 'quests' | 'story' = 'items';
  let kind: WeaponKind = 'axe';
  let design: ToolDesign = { kind, head: null, handle: null, binding: null };
  let era: Era = 'stone';
  let open = false;

  function show(e: Era) { era = e; open = true; root.hidden = false; render(); }
  function hide() { open = false; root.hidden = true; unmount(); }

  function owned(slot: PartSlot) {
    return ITEM_IDS.filter((id) => kit.count(id) > 0 && eligiblePart(slot, id, kind));
  }
  function autofill() {
    for (const slot of ['head', 'handle', 'binding'] as PartSlot[]) {
      const list = owned(slot);
      if (!design[slot] || !list.includes(design[slot]!)) design[slot] = list[0] ?? null;
    }
  }
  function enough(d: ToolDesign) { return Object.entries(partsNeeded(d)).every(([id, n]) => kit.count(id) >= n); }

  function render() {
    if (!open) return;
    design.kind = kind;
    autofill();
    const wName = kit.bowOn ? '弓' : kit.weapon?.name ?? '素手';
    root.innerHTML = `<div class="pouch-panel" role="dialog" aria-label="ポーチ">
      <header><h2>ポーチ</h2><span class="pouch-equip">装備：${esc(wName)}${kit.shieldOn && kit.shield && !kit.bowOn ? '＋盾' : ''}</span><button type="button" data-close>とじる</button></header>
      <nav><button type="button" data-tab="items" aria-pressed="${tab === 'items'}">持ち物</button><button type="button" data-tab="craft" aria-pressed="${tab === 'craft'}">つくる</button><button type="button" data-tab="friends" aria-pressed="${tab === 'friends'}">なかま</button><button type="button" data-tab="quests" aria-pressed="${tab === 'quests'}">依頼</button><button type="button" data-tab="story" aria-pressed="${tab === 'story'}">記録</button></nav>
      <div class="pouch-body">${tab === 'items' ? itemsView() : tab === 'craft' ? craftView() : tab === 'friends' ? friendsView() : tab === 'quests' ? questsView() : storyView()}</div>
      <footer>文明の段階：${eraNames[era]}　石・木・骨・牙・角の道具はいつでも作れます。${era === 'metal' ? '金属の部品（銅・鉄の地金）は、集落との交換で手に入ります。' : '金属の道具は、この世界の人類が金属を扱えるようになると作れます（集落に鉱石を届けると早まります）。'}</footer></div>`;
    root.querySelector<HTMLButtonElement>('[data-close]')!.onclick = hide;
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab as typeof tab; render(); }));
    if (tab === 'items') wireItems(); else if (tab === 'craft') wireCraft(); else if (tab === 'friends') wireFriends(); else if (tab === 'quests') wireQuests();
  }

  function itemsView() {
    const mats = ITEM_IDS.filter((id) => kit.count(id) > 0);
    const gear: string[] = [];
    kit.tools.forEach((t, i) => gear.push(`<li><span class="thumb" data-tool="${i}"></span><div><b>${esc(t.name)}</b><small>攻撃力 ${t.stats.attack}・耐久 ${t.uses}/${t.stats.durability}・${statNames[t.design.kind ? WEAPONS[t.design.kind].stat : 'impact']}</small></div>
      <button type="button" data-equip="${i}">${kit.equipped === i && !kit.bowOn ? '外す' : '装備'}</button></li>`));
    if (kit.bow) gear.push(`<li><span class="thumb" data-gear="bow"></span><div><b>弓</b><small>矢 ${kit.arrows}本（羽つき ${kit.feathered}）・耐久 ${kit.bow.uses}</small></div><button type="button" data-bow>${kit.bowOn ? 'しまう' : '構える'}</button></li>`);
    for (const a of kit.armors) gear.push(`<li><span class="thumb big">🛡️</span><div><b>${esc(a.name)}</b><small>守り ${a.defense}（受ける攻撃が減る）</small></div><button type="button" data-armor="${esc(a.id)}">${kit.armor?.id === a.id ? '脱ぐ' : '着る'}</button></li>`);
    if (kit.pot) gear.push('<li><span class="thumb big">🍲</span><div><b>石の鍋</b><small>調理器具：たき火で煮込みが作れる</small></div><span></span></li>');
    if (kit.basket) gear.push('<li><span class="thumb big">🧺</span><div><b>かご</b><small>採集道具：茂みから採れる量が増える</small></div><span></span></li>');
    if (kit.shield) gear.push(`<li><span class="thumb" data-gear="shield"></span><div><b>盾</b><small>防御 ${kit.shield.defense}・耐久 ${kit.shield.uses}/${kit.shield.max}（生き物との戦いで使う）</small></div><button type="button" data-shield>${kit.shieldOn ? '外す' : '装備'}</button></li>`);
    return `<section><h3>装備</h3>${gear.length ? `<ul class="pouch-gear">${gear.join('')}</ul>` : '<p class="note">まだ道具がありません。「つくる」で武器を組み立てられます。</p>'}</section>
      <section><h3>素材</h3>${mats.length ? `<div class="pouch-grid">${mats.map((id) => `<button type="button" class="cell" data-item="${id}"><span class="thumb"></span><b>${esc(itemName(id))}</b><small>×${kit.count(id)}</small></button>`).join('')}</div><p class="pouch-note" id="pouchNote"></p>` :
      '<p class="note">素材がありません。攻撃ボタンで木を叩くと木の枝、岩を叩くと石が取れます。茂みや骨はアクションボタンで拾えます。</p>'}</section>`;
  }
  function wireItems() {
    root.querySelectorAll<HTMLElement>('[data-item]').forEach((b) => {
      const id = b.dataset.item!;
      void thumbnail({ kind: 'item', id }, 96).then((url) => { if (url && b.isConnected) b.querySelector('.thumb')!.innerHTML = `<img src="${url}" alt="">`; });
      b.onclick = () => {
        const note = root.querySelector<HTMLElement>('#pouchNote')!;
        note.textContent = `${itemName(id)}：${itemNote(id)}`;
        if (FOOD[id]) {
          const eat = document.createElement('button'); eat.type = 'button'; eat.textContent = '食べる';
          eat.onclick = () => {
            if (kit.count(id) <= 0) return;
            kit.inv[id]--; wild.hp = Math.min(wild.maxHp, wild.hp + FOOD[id]); kit.onChange(); wild.onChange(); ext.eat(id);
            say(`${itemName(id)}を食べた（体力 ${wild.hp}/${wild.maxHp}）`); render();
          };
          note.append(' ', eat);
        }
        if (id === 'mta_campfire_kit') {
          const put = document.createElement('button'); put.type = 'button'; put.textContent = '目の前に置く';
          put.onclick = () => { if (kit.count(id) > 0 && ext.place()) { kit.inv[id]--; kit.onChange(); say('たき火を置いた。そばで「料理」ができる'); hide(); } };
          note.append(' ', put);
        }
      };
    });
    root.querySelectorAll<HTMLElement>('[data-tool]').forEach((el) => {
      const t = kit.tools[Number(el.dataset.tool)];
      if (t) void equipmentThumbnail(JSON.stringify(t.design), () => toolMesh(t.design)).then((url) => { if (url && el.isConnected) el.innerHTML = `<img src="${url}" alt="">`; });
    });
    root.querySelectorAll<HTMLElement>('[data-gear]').forEach((el) => {
      const g = el.dataset.gear!;
      void equipmentThumbnail(g + (kit.shield?.boned ? 'b' : ''), () => g === 'bow' ? bowMesh() : shieldMesh(kit.shield?.boned)).then((url) => { if (url && el.isConnected) el.innerHTML = `<img src="${url}" alt="">`; });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-equip]').forEach((b) => (b.onclick = () => {
      const i = Number(b.dataset.equip);
      kit.equip(kit.equipped === i && !kit.bowOn ? null : i); render();
    }));
    root.querySelectorAll<HTMLButtonElement>('[data-armor]').forEach((b) => (b.onclick = () => {
      const a = kit.armors.find((x) => x.id === b.dataset.armor);
      kit.armor = kit.armor?.id === a?.id ? undefined : a; kit.onChange(); render();
    }));
    const bow = root.querySelector<HTMLButtonElement>('[data-bow]');
    if (bow) bow.onclick = () => { kit.bowOn = !kit.bowOn; if (kit.bowOn) kit.equipped = null; kit.onChange(); render(); };
    const shield = root.querySelector<HTMLButtonElement>('[data-shield]');
    if (shield) shield.onclick = () => { kit.shieldOn = !kit.shieldOn; kit.onChange(); render(); };
  }

  function craftView() {
    const tool = previewTool(design);
    const ready = !!tool && enough(design);
    const slots = (['head', 'handle', 'binding'] as PartSlot[]).map((slot) => {
      const list = owned(slot);
      return `<label>${slotNames[slot]}<select data-slot="${slot}">${list.length ? list.map((id) => `<option value="${id}" ${design[slot] === id ? 'selected' : ''}>${esc(itemName(id))}（${kit.count(id)}）</option>`).join('') : '<option value="">使える素材がない</option>'}</select></label>`;
    }).join('');
    const stats = tool ? `<dl><dt>攻撃力</dt><dd>${tool.stats.attack}</dd><dt>耐久</dt><dd>${tool.stats.durability}</dd><dt>重さ</dt><dd>${tool.stats.weight} kg</dd><dt>得意</dt><dd>${statNames[WEAPONS[kind].stat]}</dd></dl>
      <p class="note">${kind === 'axe' ? '木を切ると枝が確実に取れる。' : kind === 'hammer' || kind === 'club' ? '叩く力が強いと鉱石を割れる。' : kind === 'spear' ? '長く、遠くまで届く。' : '取り回しやすい。'}いちばん傷みやすいのは「${slotNames[tool.stats.limitingPart]}」。</p>` :
      '<p class="note">この組み合わせでは作れません。必要な部品の素材を集めましょう。</p>';
    const recipes = RECIPES.map((r) => {
      const plan = kit.plan(r);
      const needs = r.needs.map((n) => `<li class="${n.any.some((id) => kit.count(id) >= n.n) ? 'ok' : ''}">${esc(n.label)}</li>`).join('') + (r.optional ? `<li class="opt ${r.optional.any.some((id) => kit.count(id) > 0) ? 'ok' : ''}">${esc(r.optional.label)}</li>` : '');
      const owned = (r.id === 'pot' && kit.pot) || (r.id === 'basket' && kit.basket);
      return `<li><span class="thumb" data-recipe="${r.id}"></span><div><b>${esc(r.name)}</b><ul>${needs}</ul></div><button type="button" data-make="${r.id}" ${plan && !owned ? '' : 'disabled'}>${owned ? '持っている' : 'つくる'}</button></li>`;
    }).join('');
    return `<section class="pouch-forge"><h3>武器を組み立てる</h3>
      <div class="kinds">${(Object.keys(WEAPONS) as WeaponKind[]).map((k) => `<button type="button" data-kind="${k}" aria-pressed="${k === kind}">${WEAPONS[k].label}</button>`).join('')}</div>
      <div class="forge-row"><div class="parts"><div class="slots">${slots}</div>${stats}<button type="button" class="make" data-forge ${ready ? '' : 'disabled'}>${esc(WEAPONS[kind].label)}をつくる</button></div>
      <div class="preview" id="forgePreview" aria-label="完成品の3Dプレビュー（ドラッグで回せます）"></div></div></section>
      <section><h3>弓・矢・盾・道具・防具</h3><ul class="pouch-recipes">${recipes}</ul></section>`;
  }
  function wireCraft() {
    root.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => (b.onclick = () => { kind = b.dataset.kind as WeaponKind; design = { kind, head: null, handle: null, binding: null }; render(); }));
    root.querySelectorAll<HTMLSelectElement>('[data-slot]').forEach((s) => (s.onchange = () => { design[s.dataset.slot as PartSlot] = s.value || null; render(); }));
    const box = root.querySelector<HTMLElement>('#forgePreview')!;
    if (previewTool(design)) { mountPreview(box, toolMesh(design)); zoomPreview(-3); } else unmount();
    root.querySelector<HTMLButtonElement>('[data-forge]')!.onclick = () => {
      const t = kit.craftWeapon({ ...design });
      if (t) { say(`${t.name}をつくって装備した（攻撃力 ${t.stats.attack}）`); render(); }
    };
    root.querySelectorAll<HTMLElement>('[data-recipe]').forEach((el) => {
      const id = el.dataset.recipe!;
      if (id !== 'bow' && id !== 'shield' && id !== 'arrows') { el.textContent = id.startsWith('armor') ? '🛡️' : id === 'pot' ? '🍲' : id === 'basket' ? '🧺' : '🔥'; el.classList.add('big'); return; }
      void equipmentThumbnail('recipe-' + id, () => id === 'bow' ? bowMesh() : id === 'shield' ? shieldMesh() : arrowMesh()).then((url) => { if (url && el.isConnected) el.innerHTML = `<img src="${url}" alt="">`; });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-make]').forEach((b) => (b.onclick = () => {
      const r = RECIPES.find((x) => x.id === b.dataset.make)!;
      if (kit.craft(r)) { say(`${r.name}をつくった${r.id === 'bow' ? '（構えた状態。攻撃ボタンで矢を射る）' : ''}`); render(); }
    }));
  }

  function friendsView() {
    const state = getState();
    const list = state ? state.creatures.filter((c) => wild.tamed(c.id)) : [];
    if (!list.length) return `<p class="note">まだ仲間がいません。えさ（草食には木の実や植物の繊維、肉食には肉）を持ってゆっくり近づき、アクションボタンで何度かえさをやると心を許してくれます。</p>
      <p class="note">大きな四つ足の仲間には背中に乗れます。仲間どうしにえさをやると、繁殖の準備が整い、生まれた子も仲間になります。長く生き延びた強い個体は「ぬし」になり、手強い相手です。</p>`;
    return `<ul class="pouch-gear">${list.map((c) => {
      const b = wild.bonds.get(c.id)!;
      const form = archetype(c.genes.form);
      const life = Math.min(1, c.age / lifeOf(c.genes));
      const stage = life < .22 ? '子ども' : life < .8 ? 'おとな' : 'お年寄り';
      return `<li><span class="thumb big">${form?.emoji ?? '🐾'}</span><div><b>「${esc(b.name)}」${esc(form?.name ?? '')}</b>
        <small>${stage}・体力 ${Math.round(c.health * 100)}%・空腹 ${Math.round(c.hunger * 100)}%${rideable(c) ? '・乗れる' : ''}${c.fertility > .6 ? '・繁殖の準備ができている' : ''}</small></div>
        <button type="button" data-follow="${c.id}">${b.follow ? '待たせる' : 'ついてこさせる'}</button></li>`;
    }).join('')}</ul><p class="note">体力：${wild.hp}/${wild.maxHp}（ハート${wild.maxHp / HEART}つ）</p>`;
  }
  function questsView() {
    const offers = ext.offers();
    const p = ext.player();
    const where = (q: import('./quests').Quest) => q.spot && p ? `（ここから約${Math.round(Math.hypot(q.spot.x * SC - p.x, q.spot.z * SC - p.z))}m・地図の「？」）` : '';
    return `<section><h3>受けている依頼（${ext.quests.active.length}/5）</h3>${ext.quests.active.length ? `<ul class="pouch-gear">${ext.quests.active.map((q) => `<li><span class="thumb big">📜</span><div><b>${esc(q.title)}</b><small>${esc(q.detail)}${where(q)}　お礼：${esc(rewardText(q))}</small></div><span></span></li>`).join('')}</ul>` : '<p class="note">集落の人と話すと、いま困っていることを教えてくれます。</p>'}</section>
      <section><h3>世界のうわさ</h3>${offers.length ? `<ul class="pouch-gear">${offers.map((q, i) => `<li><span class="thumb big">👁️</span><div><b>${esc(q.title)}</b><small>${esc(q.detail)}　お礼：${esc(rewardText(q))}</small></div><button type="button" data-rumor="${i}">追う</button></li>`).join('')}</ul>` : '<p class="note">いまは目立ったうわさはない。</p>'}
      <p class="note">これまでに果たした依頼：${ext.quests.completed}</p></section>`;
  }
  function wireQuests() {
    const offers = ext.offers();
    root.querySelectorAll<HTMLButtonElement>('[data-rumor]').forEach((b) => (b.onclick = () => {
      const q = offers[Number(b.dataset.rumor)];
      if (ext.quests.accept(q)) say(`「${q.title}」を追うことにした`); else say('これ以上は追えない（5つまで）');
      render();
    }));
  }
  function storyView() {
    const list = [...ext.chronicle.list].reverse();
    return list.length ? `<ol class="chronicle">${list.map((e) => `<li class="${e.deed ? 'deed' : ''}"><b>${e.day}日目</b>${esc(e.text)}</li>`).join('')}</ol>` : '<p class="note">この世界の出来事と、あなたの行いがここに書き残されていきます。</p>';
  }
  function wireFriends() {
    root.querySelectorAll<HTMLButtonElement>('[data-follow]').forEach((b) => (b.onclick = () => {
      const bond = wild.bonds.get(Number(b.dataset.follow));
      if (bond) { bond.follow = !bond.follow; wild.onChange(); render(); }
    }));
  }

  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  return { show, hide, render, get open() { return open; } };
}
