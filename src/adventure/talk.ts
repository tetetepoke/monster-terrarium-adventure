// 集落の住人との会話と交易。住人は生態系の中で暮らす人の系統の個体で、
// 話す内容は、その集落の蓄え・近くの肉食の生き物・最近の出来事・文明の段階から、その場で作る。
// 段階が低い人類は言葉が少なく、身ぶりで伝える。
import type { Creature, State } from '../mt/ecosystem';
import { archetype } from '../mt/bestiary';
import { personName } from '../mt/species';
import { STAGES, homeOf, type Civilization } from './civilization';
import { itemName } from './items';
import type { Kit } from './kit';
import { rewardText, type Quests } from './quests';

export type Trade = { give: [string, number][]; get: [string, number][]; stage: number };
export const TRADES: Trade[] = [
  { stage: 3, give: [['mta_meat', 1]], get: [['mta_flint', 2]] },
  { stage: 4, give: [['mta_meat', 2]], get: [['mta_cooked_meat', 2]] },
  { stage: 5, give: [['mta_plant_fiber', 3]], get: [['mta_hide', 1]] },
  { stage: 6, give: [['mta_branch', 3]], get: [['mta_berry', 4]] },
  { stage: 7, give: [['mta_copper_ore', 2]], get: [['mta_copper_ingot', 1]] },
  { stage: 7, give: [['mta_iron_ore', 2]], get: [['mta_iron_ingot', 1]] },
  { stage: 8, give: [['mta_hide', 2], ['mta_bone', 2]], get: [['mta_iron_ingot', 1]] },
];
const ORES = ['mta_copper_ore', 'mta_iron_ore'];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const list = (xs: [string, number][]) => xs.map(([id, n]) => `${itemName(id)}×${n}`).join('・');

export function talk(root: HTMLElement, kit: Kit, civ: Civilization, seed: () => number, say: (t: string) => void, quests?: Quests, onQuest: (text: string) => void = () => {}) {
  let open = false;
  function hide() { open = false; root.hidden = true; }

  function lines(state: State, c: Creature) {
    const st = civ.stage(state);
    const town = homeOf(state, c);
    const out: string[] = [];
    const speaks = st >= 4;
    const say1 = (words: string, gesture: string) => out.push(speaks ? words : `（${gesture}）`);
    say1('……旅の人か。よく来た。', 'じっとこちらを見て、ゆっくりうなずいた');
    if (town) {
      const store = town.store ?? 0;
      if (store < .25) say1('この冬を越せるか……。食べ物が足りない。', 'お腹をさすり、空っぽの手を見せた');
      else if (store > .7) say1('今年は実りがいい。蓄えも十分ある。', '満足そうに蓄えの山を指さした');
      const predators = state.creatures.filter((p) => p.genes.diet === 'meat' && Math.hypot(p.x - town.x, p.z - town.z) < 5).length;
      if (predators) say1(`近くに肉食の獣が${predators > 1 ? '何匹も' : ''}うろついている。気をつけろ。`, '牙をむくまねをして、森の方を指さした');
      if (town.festival !== undefined && town.festival > state.elapsed) say1('いまは祭りの最中だ。歌って踊ろう！', '楽しそうに体を揺らしている');
    }
    // 最近の出来事（テラリウムの記録から）
    const recent = [...state.history.log].reverse().find((e) => ['disaster', 'raid', 'trade', 'festival', 'speciesExtinct', 'epidemic'].includes(e.type));
    if (recent && speaks) {
      const text = recent.type === 'disaster' ? 'このあいだの災害はひどかった……。' : recent.type === 'raid' ? 'よその集落に蓄えを奪われたことがある。' : recent.type === 'trade' ? 'となりの集落とは物を交換している。' : recent.type === 'festival' ? '祭りの歌は、となりの集落から伝わったんだ。' : recent.type === 'epidemic' ? '病がはやったことがあって、仲間が倒れた。' : 'この島から姿を消した生き物もいる。';
      out.push(text);
    }
    if (st >= 5 && civ.s.metalAt === undefined) out.push(speaks ? `山の崖のふもとに、色のついた石があるらしい。火で溶かせば、硬い道具になるかもしれない……。${civ.oresNeeded}つあれば試せる。` : '（色のついた石を描いて、火のそばで叩くまねをした）');
    if (st >= 7 && civ.s.civAt === undefined) out.push('炉の火が絶えない。交易が増えれば、集落はもっと大きくなる。');
    if (st >= 8) out.push('となりの集落とも道でつながった。ここはもう、ひとつの「国」だ。');
    return out;
  }

  function show(state: State, c: Creature) {
    open = true;
    const st = civ.stage(state);
    const town = homeOf(state, c);
    const name = personName(c.id, seed());
    const kind = archetype(c.genes.form)?.name ?? '人';
    const trades = TRADES.filter((t) => t.stage <= st);
    const ores = ORES.reduce((n, id) => n + kit.count(id), 0);
    const canDeliver = st >= 5 && civ.s.metalAt === undefined && ores > 0;
    // 困りごと（この集落からの依頼）と、届け物の依頼
    const offers = town && quests ? quests.offers(state, civ, seed(), town.id) : [];
    const handIns = quests ? quests.active.filter((q) => q.town === town?.id && q.need) : [];
    const questHtml = quests && (offers.length || handIns.length) ? `<h4>困りごと</h4><ul class="talk-trades">${handIns.map((q, i) => `<li><span>【受けている】${esc(q.title)}<br><small>${esc(q.need!.map(([id, n]) => `${itemName(id)}×${n}`).join('・'))}を渡す</small></span><button type="button" data-hand="${i}" ${q.need!.every(([id, n]) => kit.count(id) >= n) ? '' : 'disabled'}>渡す</button></li>`).join('')}${offers.map((q, i) => `<li><span>${esc(q.title)}<br><small>${esc(q.detail)}（お礼：${esc(rewardText(q))}）</small></span><button type="button" data-accept="${i}">引き受ける</button></li>`).join('')}</ul>` : '';
    root.hidden = false;
    root.innerHTML = `<div class="talk-panel" role="dialog" aria-label="会話">
      <header><b>${esc(name)}</b><span>${esc(kind)}${town ? '・集落の住人' : ''}　この世界の人類：${st}段階目「${STAGES[st]}」</span><button type="button" data-close>さようなら</button></header>
      <div class="talk-lines">${lines(state, c).map((l) => `<p>${esc(l)}</p>`).join('')}</div>
      ${canDeliver ? `<button type="button" class="deliver" data-deliver>色のついた石（鉱石）を渡す（${ores}つ持っている）</button>` : ''}
      ${trades.length ? `<h4>交換</h4><ul class="talk-trades">${trades.map((t, i) => {
        const ok = t.give.every(([id, n]) => kit.count(id) >= n);
        return `<li><span>${esc(list(t.give))} → <b>${esc(list(t.get))}</b></span><button type="button" data-trade="${i}" ${ok ? '' : 'disabled'}>交換する</button></li>`;
      }).join('')}</ul>` : '<p class="note">（まだ物の交換という考えがないようだ）</p>'}
      ${questHtml}
    </div>`;
    root.querySelector<HTMLButtonElement>('[data-close]')!.onclick = hide;
    root.querySelectorAll<HTMLButtonElement>('[data-trade]').forEach((b) => (b.onclick = () => {
      const t = trades[Number(b.dataset.trade)];
      if (!t.give.every(([id, n]) => kit.count(id) >= n)) return;
      for (const [id, n] of t.give) kit.inv[id] -= n;
      for (const [id, n] of t.get) kit.add(id, n);
      civ.s.trades++;
      // 食べ物を渡すと集落の蓄えが増える（生態系の集落にも届く）。
      if (town && t.give.some(([id]) => id === 'mta_meat' || id === 'mta_berry')) town.store = Math.min(1, (town.store ?? 0) + .15);
      say(`${list(t.give)}を${list(t.get)}と交換した`);
      show(state, c);
    }));
    root.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach((b) => (b.onclick = () => {
      const q = offers[Number(b.dataset.accept)];
      if (quests!.accept(q)) { say(`依頼「${q.title}」を引き受けた（ポーチの「依頼」で確かめられる）`); onQuest(`依頼「${q.title}」を引き受けた。`); } else say('これ以上は引き受けられない（5つまで）');
      show(state, c);
    }));
    root.querySelectorAll<HTMLButtonElement>('[data-hand]').forEach((b) => (b.onclick = () => {
      const q = handIns[Number(b.dataset.hand)];
      if (quests!.hand(q, kit)) say(`「${q.title}」の品を渡した`);
      show(state, c);
    }));
    const d = root.querySelector<HTMLButtonElement>('[data-deliver]');
    if (d) d.onclick = () => {
      let n = 0;
      for (const id of ORES) { n += kit.count(id); kit.inv[id] = 0; }
      kit.onChange();
      const metal = civ.deliver(state, n);
      say(metal ? '集落の人々は炉を作り、鉱石を溶かして金属を取り出した——この世界の人類は「金属を加工する人類」になった！' : `鉱石を${n}つ渡した（あと${civ.oresNeeded}つ）`);
      show(state, c);
    };
  }
  return { show, hide, get open() { return open; } };
}
