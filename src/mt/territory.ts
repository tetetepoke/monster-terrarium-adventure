import { bodySize } from './animal-shape';
import type { Creature, Food, Nest } from './ecosystem';

export const NEST_HUNGER_SECONDS=55;
export const NEST_EMPTY_SECONDS=105;

/** Heavily grazed plants recover more slowly until some foliage has returned. */
export function foodRegrowth(food:Food, growth:number){
  return .0036*growth*(food.amount<.16?.86:1);
}

export function contestDamage(attacker:Creature, rival:Creature){
  const power=(c:Creature)=>.35+c.genes.strength*.48+bodySize(c.genes)*.17;
  return .11*power(attacker)/power(rival);
}

export function vacateNest(nest:Nest, elapsed:number){
  nest.vacantAt=elapsed;
  nest.scarcity=0;
}

export function claimNest(nest:Nest, species:number, elapsed:number){
  nest.species=species;
  nest.vacantAt=undefined;
  nest.lastOccupied=elapsed;
  nest.scarcity=0;
  nest.strength=1;
}
