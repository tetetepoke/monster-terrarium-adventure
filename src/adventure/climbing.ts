// 崖登り：急な岩壁に向かって進むと、つかまって登る。スタミナを使い、切れると落ちる。
// ELEMENT 118 の移動制御（e118/player/controller.ts）は変えず、登っている間だけ位置と見た目をこちらで動かす。
// 登り切る・下り切る・手を離すと、移動制御に戻す。
import * as THREE from 'three';
import type { PlayerController } from '../e118/player/controller';
import type { InputState } from '../e118/core/input';
import type { AdventureGround } from './ground';
import type { Stamina } from './stamina';

/** 登る速さ（m/秒、縦方向）と横移動の速さ。 */
const CLIMB_UP = 1.7, CLIMB_SIDE = 1.5;
/** これより急な斜面（1mあたりの上がり）を「壁」とみなす。 */
export const WALL_SLOPE = 1.5;
/** この斜面より緩ければ、壁の上（または下）に着いた。 */
const LEDGE_SLOPE = .9;
/** 崖を蹴って跳び上がる高さ（m）と、使うスタミナ。 */
const LEAP = 1.8, LEAP_COST = 18;

export class Climber {
  active = false;
  moving = false;
  /** 手がかかっている壁の上の点（水平位置）。 */
  private c = new THREE.Vector2();
  private letGo = 0;
  private leap = 0;
  /** 直近に登りをやめた時刻（すぐにまたつかまらないため）。 */
  private cooldown = 0;

  constructor(private ground: AdventureGround) {}

  private grad(x: number, z: number) {
    const e = .35, h = this.ground.heightAt;
    return new THREE.Vector2((h(x + e, z) - h(x - e, z)) / (2 * e), (h(x, z + e) - h(x, z - e)) / (2 * e));
  }

  /** 進もうとしている方向に、登れる壁があるか。あればつかまる。 */
  tryStart(player: PlayerController, wish: THREE.Vector3, stamina: Stamina, dt: number) {
    this.cooldown -= dt;
    if (this.active || this.cooldown > 0 || stamina.exhausted || wish.lengthSq() < .25) return false;
    const h = this.ground.heightAt, p = player.pos;
    const d = new THREE.Vector2(wish.x, wish.z).normalize();
    const near = h(p.x + d.x * .3, p.z + d.y * .3), far = h(p.x + d.x * 1.1, p.z + d.y * 1.1);
    const slope = (far - near) / .8;
    if (slope < WALL_SLOPE || far - p.y < 1.1) return false;
    // 壁の表面の、いま手が届く高さの位置を探す（足元から約1m上）。
    let hit = .3;
    for (let s = .3; s <= 1.6; s += .05) { hit = s; if (h(p.x + d.x * s, p.z + d.y * s) > p.y + 1) break; }
    this.c.set(p.x + d.x * hit, p.z + d.y * hit);
    this.active = true; this.letGo = 0; this.leap = 0;
    return true;
  }

  /** 登っている間の1フレーム。終わったら false を返し、移動制御に戻す。 */
  update(dt: number, player: PlayerController, inp: InputState, camRight: THREE.Vector3, stamina: Stamina) {
    const h = this.ground.heightAt;
    const g = this.grad(this.c.x, this.c.y);
    const s = g.length();
    const u = s > 1e-3 ? g.clone().divideScalar(s) : new THREE.Vector2(0, 1);
    let t = new THREE.Vector2(u.y, -u.x);
    if (t.x * camRight.x + t.y * camRight.z < 0) t = t.negate();
    const up = inp.moveY, side = inp.moveX;

    // 上に着いた：壁の上へ這い上がる。
    const above = this.grad(this.c.x + u.x * .7, this.c.y + u.y * .7).length();
    if (up > .2 && above < LEDGE_SLOPE) return this.finish(player, this.c.x + u.x * 1.1, this.c.y + u.y * 1.1);
    // 下に着いた：地面に降りる。
    const below = this.grad(this.c.x - u.x * .9, this.c.y - u.y * .9).length();
    if (up < -.2 && below < LEDGE_SLOPE) return this.finish(player, this.c.x - u.x * 1.2, this.c.y - u.y * 1.2);

    // 崖を蹴って上へ跳ぶ。
    if (inp.jump && this.leap <= 0 && stamina.spend(LEAP_COST)) this.leap = .32;
    inp.jump = false;
    let dv = up * CLIMB_UP * dt, ds = side * CLIMB_SIDE * dt;
    if (stamina.exhausted) { dv = Math.min(0, dv); ds = 0; }
    if (this.leap > 0) { this.leap -= dt; dv = LEAP / .32 * dt; }
    const horizontal = dv / Math.max(s, 1);
    this.c.x += u.x * horizontal + t.x * ds;
    this.c.y += u.y * horizontal + t.y * ds;
    this.moving = Math.abs(up) > .15 || Math.abs(side) > .15 || this.leap > 0;
    stamina.update(dt, this.moving ? 'climb' : 'hang', false);

    // 横へ進んで壁がなくなった・スタミナが切れた・下へ引き続けた：手を離して落ちる。
    if (up < -.6 && below >= LEDGE_SLOPE) this.letGo += dt; else this.letGo = 0;
    const wall = this.grad(this.c.x, this.c.y).length();
    if (wall < LEDGE_SLOPE * .8 || stamina.exhausted || this.letGo > .5) return this.release(player, u);

    // 体は壁の手前にぶら下がる。
    const y = h(this.c.x, this.c.y) - 1.05;
    player.pos.set(this.c.x - u.x * .42, y, this.c.y - u.y * .42);
    player.facing = Math.atan2(u.x, u.y);
    player.visual.root.position.copy(player.pos);
    player.visual.root.rotation.y = player.facing;
    player.visual.setState('Climb', this.moving ? .5 : 0);
    return true;
  }

  private finish(player: PlayerController, x: number, z: number) {
    this.active = false; this.cooldown = .4;
    player.teleport(x, z, this.ground.heightAt(x, z));
    return false;
  }

  private release(player: PlayerController, u: THREE.Vector2) {
    this.active = false; this.cooldown = .8;
    player.pos.x -= u.x * .35; player.pos.z -= u.y * .35;
    player.onGround = false;
    player.vel.set(0, 0, 0);
    // 移動制御の内部の速さも止める（落ちる前に横へ滑らないように）。
    Reflect.set(player, 'speed', 0);
    return false;
  }
}
