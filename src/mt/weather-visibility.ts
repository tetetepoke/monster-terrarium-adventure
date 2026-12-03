import type { Environment } from './environment';

/** Keep at least a third of the terrain's original color at the back of the island. */
export function islandFogDensity(distance:number, radius:number, weather?:Pick<Environment,'fog'|'rain'|'snow'>){
  const local=.010+(weather?weather.fog*.045+weather.rain*.01+weather.snow*.014:0);
  // This slightly overestimates view depth and leaves room for the height of the land.
  const farDepth=Math.max(1,distance+radius*1.25);
  return Math.min(local,Math.sqrt(-Math.log(1/3))/farDepth);
}

/** Soften cloud shadows only in the overview, leaving close weather effects intact. */
export function overviewWeight(distance:number,radius:number){
  return Math.max(0,Math.min(1,(distance/Math.max(1,radius)-1.5)/2));
}
