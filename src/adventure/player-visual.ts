// 主人公の見た目。テラリウムの「人類」と同じ組み立て方（mt/creatures.ts）で作り、
// ELEMENT 118 の移動制御が使う CharacterVisual の窓口に合わせる。
// 操作（e118/player/controller.ts）は見た目を知らないので、後で正式なモデルに差し替えられる。
import * as THREE from 'three';
import { creatureView } from '../mt/creatures';
import { HUMAN } from '../mt/bestiary';
import { lifeOf, type Creature, type Genome } from '../mt/ecosystem';
import type { CharacterVisual, MoveInfo, MoveState } from '../e118/player/visual';

/** 主人公の身長（m）。 */
export const PLAYER_HEIGHT = 1.72;
/** 人類の型・大きさ1のときのモデルの高さ（実測）。 */
const MODEL_HEIGHT = 1.94;

export function playerGenome(hue: number, form = HUMAN): Genome {
  return {
    head: .5, body: .5, size: 1, eyes: 2, eyeSize: .5, legs: 2, legLength: .55, arms: true, wings: 0, fins: false,
    tail: 0, horns: 0, ears: .4, fur: .1, scales: 0, shell: 0, hue, pattern: .2, glow: 0, speed: 1, strength: .6,
    cold: .5, heat: .5, aquatic: .2, diet: 'mixed', metabolism: 1, intelligence: .95, curiosity: .95, aggression: .2,
    social: .9, fertility: .5, lifespan: 230, immunity: .6, form,
  };
}

export class HumanVisual implements CharacterVisual {
  readonly root = new THREE.Group();
  private body: ReturnType<typeof creatureView>;
  private self: Pick<Creature, 'genes' | 'age' | 'id' | 'moving' | 'action' | 'sick' | 'provisions'>;
  private t = 0;
  private swimming = false;

  constructor(hue = .08, form = HUMAN) {
    const genes = playerGenome(hue, form);
    this.self = { genes, age: lifeOf(genes) * .4, id: 7, moving: false, action: 'walk' };
    this.body = creatureView(this.self);
    this.root.add(this.body.root);
    this.root.scale.setScalar(PLAYER_HEIGHT / MODEL_HEIGHT);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  }

  setState(state: MoveState, speed01: number, _info?: MoveInfo) {
    const moving = state === 'Walk' || state === 'Run' || state === 'Swim' || state === 'Climb' || ((state === 'Jump' || state === 'Fall') && speed01 > .15);
    this.self.moving = moving;
    this.self.action = state === 'Run' || speed01 > .7 ? 'flee' : 'walk';
    this.swimming = state === 'Swim';
  }

  private vest?: THREE.Mesh;
  /** 防具の見た目（胴を覆う）。null で外す。 */
  setArmor(color: number | null) {
    this.vest?.removeFromParent(); this.vest = undefined;
    if (color === null) return;
    const s = this.root.scale.x;
    this.vest = new THREE.Mesh(new THREE.CylinderGeometry(.27 / s, .3 / s, .5 / s, 9, 1, true), new THREE.MeshStandardMaterial({ color, roughness: .8, flatShading: true, side: THREE.DoubleSide }));
    this.vest.position.y = 1.08 / s; this.vest.castShadow = true;
    this.root.add(this.vest);
  }
  setForm() { /* 主人公には変身がない */ }
  playAction() { return 0; }

  update(dt: number) {
    this.t += dt;
    this.body.update(this.t, false, false, this.swimming);
  }
}
