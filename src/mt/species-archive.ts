import type { Genome } from './ecosystem';
import type { Species } from './species';

export type SpeciesRecord = Pick<Species,'id'|'key'|'name'|'born'|'ancestor'|'extinct'> & { genes?:Genome };

/** Preserve the first recorded appearance, even after the live simulation prunes the species. */
export function rememberSpecies(archive:SpeciesRecord[], species:Species, genes?:Genome){
  const record=archive.find(entry=>entry.id===species.id);
  if(record){
    record.extinct=species.extinct;
    if(!record.genes&&genes)record.genes={...genes};
    return;
  }
  const {id,key,name,born,ancestor,extinct}=species;
  archive.push({id,key,name,born,ancestor,extinct,genes:genes&&{...genes}});
}

export function nextSpeciesId(archive:SpeciesRecord[]){
  return archive.reduce((next,entry)=>Math.max(next,entry.id+1),0);
}
