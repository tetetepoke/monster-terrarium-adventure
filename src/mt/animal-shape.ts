import type { Genome } from './ecosystem';
import { archetype } from './bestiary';

type BodyPlan = Pick<Genome,'diet'|'fins'|'legs'>&{form?:number};

export function animalMotif(g:BodyPlan){
  if(g.fins||g.legs===0)return 'fish';
  if(g.legs===2)return 'bird';
  if(g.legs===6||g.legs===8)return 'beetle';
  if(g.diet==='meat')return 'lion';
  return 'deer';
}

const scale={fish:1,bird:1,lion:1,deer:.85,beetle:.46};
const demand={fish:1,bird:1,lion:1,deer:.90,beetle:.70};

/** 水の中だけで暮らす体（ヒレがあり脚のない魚・ウナギ・タコ・クラゲなど）。陸には上がらない。 */
export const waterOnly=(g:{fins:boolean;legs:number})=>!!g.fins&&g.legs===0;
export const bodySize=(g:BodyPlan&Pick<Genome,'size'>)=>g.size*(archetype(g.form)?.scale??scale[animalMotif(g)]);
export const bodyRadius=(g:BodyPlan&Pick<Genome,'size'>)=>bodySize(g)*.43;
export const foodDemand=(g:BodyPlan)=>archetype(g.form)?.demand??demand[animalMotif(g)];
