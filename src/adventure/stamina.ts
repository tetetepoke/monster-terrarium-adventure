// スタミナ：ダッシュ・泳ぎ・崖登りで減り、地面で休むと戻る。
// 使い切ると「へとへと」になり、満タンに戻るまで走れない・登れない・ゆっくりしか泳げない。

export const STAMINA_MAX = 100;
/** 1秒あたりの消費（ダッシュ・泳ぎ・崖登り中に動く・崖でじっとする）。 */
export const DRAIN = { run: 11, swim: 4, climb: 9, hang: 2.5 } as const;
/** 1秒あたりの回復と、使い終わってから回復が始まるまでの時間（秒）。 */
const RECOVER = 28, RECOVER_DELAY = .7;

export type Effort = keyof typeof DRAIN | 'rest';

export class Stamina {
  value = STAMINA_MAX;
  exhausted = false;
  private idle = 0;
  /** 最後に満タンでなくなってからの時間（表示を出す・消すのに使う）。 */
  shownFor = 0;
  /** 料理の効果：この時間（秒）のあいだ、消費が半分。 */
  buff = 0;

  update(dt: number, effort: Effort, onGround: boolean) {
    if (effort === 'rest') {
      this.idle += dt;
      if (onGround && this.idle > RECOVER_DELAY) this.value = Math.min(STAMINA_MAX, this.value + RECOVER * dt * (this.exhausted ? .75 : 1));
    } else {
      this.idle = 0;
      this.value = Math.max(0, this.value - DRAIN[effort] * dt * (this.buff > 0 ? .5 : 1));
    }
    this.buff = Math.max(0, this.buff - dt);
    if (this.value <= 0) this.exhausted = true;
    if (this.exhausted && this.value >= STAMINA_MAX) this.exhausted = false;
    this.shownFor = this.value < STAMINA_MAX ? 0 : this.shownFor + dt;
  }

  /** 一度に使う分（崖を蹴って跳び上がるなど）。足りなければ false。 */
  spend(amount: number) {
    if (this.exhausted || this.value <= 0) return false;
    this.value = Math.max(0, this.value - amount);
    this.idle = 0;
    if (this.value <= 0) this.exhausted = true;
    return true;
  }

  get ratio() { return this.value / STAMINA_MAX; }
}
