// 世界の記録（物語）：世界の変化そのものが物語になる。
// テラリウムの出来事（新しい種族・絶滅・道具・火・集落・災害・祭り）と、主人公の行い（仲間・ぬし・洞窟・依頼・文明）を
// 年代記として書き残す。
import type { LifeEvent, State } from '../mt/ecosystem';
import { archetype } from '../mt/bestiary';
import { formOf } from '../mt/species';
import { worldAge } from '../mt/environment';
import type { Settings } from '../mt/world';

export type Entry = { day: number; text: string; deed?: boolean };
const MAX = 200;

export class Chronicle {
  list: Entry[] = [];
  private seen = -1;
  load(list: Entry[] | undefined, lastSeen: number | undefined) {
    this.list = Array.isArray(list) ? list.filter((e) => e && typeof e.text === 'string').slice(-MAX) : [];
    this.seen = lastSeen ?? -1;
  }
  get lastSeen() { return this.seen; }

  private dayOf(settings: Settings, elapsed: number) { return worldAge(settings, elapsed).days + 1; }
  add(state: State, settings: Settings, text: string, deed = false) {
    this.list.push({ day: this.dayOf(settings, state.elapsed), text, deed });
    if (this.list.length > MAX) this.list.splice(0, this.list.length - MAX);
  }

  /** テラリウムの記録から、新しい大きな出来事を書き写す。 */
  update(state: State, settings: Settings) {
    const name = (id?: number) => state.species.find((s) => s.id === id)?.name ?? 'ある種族';
    const kind = (id?: number) => { const sp = state.species.find((s) => s.id === id); return sp ? archetype(formOf(sp.key))?.name : undefined; };
    const fresh = state.history.log.filter((e) => e.t > this.seen);
    if (this.seen < 0) { this.seen = state.history.log.reduce((m, e) => Math.max(m, e.t), 0); return; }
    for (const e of fresh) {
      const text = describe(e, name, kind);
      if (text) this.list.push({ day: this.dayOf(settings, e.t), text });
      this.seen = Math.max(this.seen, e.t);
    }
    if (this.list.length > MAX) this.list.splice(0, this.list.length - MAX);
  }
}

function describe(e: LifeEvent, name: (id?: number) => string, kind: (id?: number) => string | undefined) {
  const k = kind(e.species);
  switch (e.type) {
    case 'species': return `新しい種族「${name(e.species)}」${k ? `（${k}）` : ''}が生まれた。`;
    case 'arrival': return `島の外から「${name(e.species)}」${k ? `（${k}）` : ''}がやってきた。`;
    case 'speciesExtinct': return `種族「${name(e.species)}」が絶滅した。`;
    case 'tools': return `「${name(e.species)}」が道具を使い始めた。`;
    case 'weapons': return `「${name(e.species)}」が木と石で武器を作った。`;
    case 'cooking': return `「${name(e.species)}」が火で獲物を焼くようになった。`;
    case 'settlement': return `「${name(e.species)}」の集落が生まれた。`;
    case 'abandoned': return 'ひとつの集落が無人になった。';
    case 'disaster': return e.disaster === 'flood' ? '洪水が島を襲った。' : e.disaster === 'eruption' ? '火山が噴火した。' : '山火事が起きた。';
    case 'festival': return '集落で祭りが開かれた。';
    case 'raid': return 'ある集落が、よその蓄えを奪った。';
    case 'epidemic': return `「${name(e.species)}」の間で病がはやった。`;
    case 'frontier': return '島が広がり、新しい土地が現れた。';
    default: return undefined;
  }
}
