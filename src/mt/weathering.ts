import type { Environment } from './environment';
import type { Disaster } from './nature';
import type { Point } from './world';

export type TerrainMark = Point & {
  kind:'erosion'|'silt'|'lava'|'char';
  angle:number;
  length:number;
  width:number;
  rise:number;
};
export const MAX_TERRAIN_MARKS=16;

export function markInfluence(mark:TerrainMark,x:number,z:number){
  const dx=x-mark.x,dz=z-mark.z;
  if(Math.abs(dx)>Math.max(mark.length,mark.width)||Math.abs(dz)>Math.max(mark.length,mark.width))return 0;
  const cos=Math.cos(mark.angle),sin=Math.sin(mark.angle);
  const along=(dx*cos+dz*sin)/mark.length, across=(dz*cos-dx*sin)/mark.width;
  const edge=Math.max(0,1-along*along-across*across);
  return edge*edge;
}

/** Smooth accumulated relief while preserving the original water/land boundary. */
export function weatheredHeight(base:number,marks:readonly TerrainMark[],x:number,z:number){
  let delta=0;
  for(const mark of marks)if(mark.rise!==0)delta+=mark.rise*markInfluence(mark,x,z);
  const height=base+Math.max(-.64,Math.min(.72,delta));
  return base>-.14?Math.max(-.139,height):Math.min(-.14,height);
}

export function disasterMark(disaster:Disaster, shore:Point):TerrainMark{
  if(disaster.kind==='flood')return {...shore,kind:'silt',angle:0,length:3.8,width:2.3,rise:.30};
  if(disaster.kind==='eruption')return {x:disaster.x,z:disaster.z,kind:'lava',angle:.6,length:4.8,width:3.2,rise:.66};
  return {x:disaster.x,z:disaster.z,kind:'char',angle:.3,length:disaster.radius,width:disaster.radius*.75,rise:0};
}

export function snowPack(previous:number,dt:number,env:Pick<Environment,'snow'|'rain'|'temperature'>){
  const accumulation=env.snow*.0022;
  const melt=Math.max(0,env.temperature)*.000095*(1+env.rain*2);
  return Math.max(0,Math.min(1,previous+dt*(accumulation-melt)));
}
