import { foodDemand } from './animal-shape';
import { archetype } from './bestiary';
import type { Creature, Genome } from './ecosystem';

export const MAX_CARRIED_FOOD = .58;
export const MAX_NEST_FOOD = 1.1;
export const CHILD_FEED_RADIUS = 2.8;

export function canProvision(g: Genome) {
  const form = archetype(g.form);
  return g.arms && g.legs === 2 && !g.fins && g.diet !== 'meat' &&
    (form?.primate ?? 0) >= 3;
}

/** Consume actual resource units, leaving enough appetite for ordinary foraging. */
export function feedFrom(c: Creature, available: number, reserve: number) {
  const demand = foodDemand(c.genes);
  const portion = Math.min(available, Math.max(0, (c.hunger - reserve) * demand));
  c.hunger -= portion / demand;
  return available - portion;
}

export function spoil(amount: number, dt: number, temperature: number) {
  const rate = 1 + Math.max(0, temperature - 18) / 18;
  const remainder = amount * Math.exp(-dt * rate / 180);
  return remainder > .001 ? remainder : undefined;
}
