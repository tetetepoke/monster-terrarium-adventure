import * as T from 'three';
import { creatureView } from './creatures';
import { animalMotif } from './animal-shape';
import { lifeOf, type Genome, type State } from './ecosystem';
import { worldAge } from './environment';
import { describe, formOf } from './species';
import { archetype } from './bestiary';
import type { SpeciesRecord } from './species-archive';
import type { Settings } from './world';

const animals = {
  fish:['🐟','魚型'],bird:['🐦','鳥型'],lion:['🦁','ライオン型'],deer:['🦌','シカ型'],beetle:['🪲','甲虫型']
} as const;

function motif(entry:SpeciesRecord) {
  if(entry.genes)return animalMotif(entry.genes);
  const [diet,legs,fins]=entry.key.split('-');
  if(!['plant','meat','mixed'].includes(diet)||!['2','4','6'].includes(legs))return undefined;
  return animalMotif({diet:diet as Genome['diet'],legs:Number(legs) as Genome['legs'],fins:fins==='1'});
}

export function speciesGuide(dialog:HTMLDialogElement, opener:HTMLButtonElement) {
  const list=dialog.querySelector<HTMLUListElement>('#guide-list')!;
  const summary=dialog.querySelector<HTMLElement>('#guide-summary')!;
  const portrait=dialog.querySelector<HTMLElement>('#guide-portrait')!;
  const canvas=portrait.querySelector('canvas')!;
  const caption=portrait.querySelector('p')!;
  let renderer:T.WebGLRenderer|undefined;

  function preview(entry:SpeciesRecord){
    portrait.hidden=false;
    canvas.hidden=true;
    caption.textContent=`「${entry.name}」の個体の見た目は記録されていません。`;
    if(!entry.genes)return;
    caption.textContent=`「${entry.name}」の記録個体`;
    const context=canvas.getContext('2d');
    if(!context)return;
    try{
      if(!renderer){
        renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});
        renderer.setSize(canvas.width,canvas.height,false);
      }
      const scene=new T.Scene(), camera=new T.OrthographicCamera(-2.5,2.5,1.15,-1.15,.1,20);
      const light=new T.DirectionalLight(0xffe1b5,2.6);
      light.position.set(2,5,4);
      scene.add(light,new T.HemisphereLight(0xf0f9e4,0x686757,1.8));
      const genes=entry.genes;
      const view=creatureView({id:entry.id,age:lifeOf(genes)*.4,genes,action:'walk',moving:false});
      try{
        for(let i=0;i<64;i++)view.update(2.2,false,false,genes.fins);
        view.root.rotation.y=.68;
        scene.add(view.root);
        scene.updateMatrixWorld(true);
        const bounds=new T.Box3().setFromObject(view.root);
        const center=bounds.getCenter(new T.Vector3());
        camera.zoom=Math.min(2.3,1.9/Math.max(...bounds.getSize(new T.Vector3()).toArray()));
        camera.updateProjectionMatrix();
        camera.position.copy(center).add(new T.Vector3(2,1.5,4));
        camera.lookAt(center);
        renderer.render(scene,camera);
        context.clearRect(0,0,canvas.width,canvas.height);
        context.drawImage(renderer.domElement,0,0);
        canvas.hidden=false;
      }finally{view.dispose();}
    }catch{caption.textContent=`「${entry.name}」の3D表示を読み込めませんでした。`;}
  }

  dialog.addEventListener('close',()=>{
    renderer?.dispose();
    renderer=undefined;
    list.replaceChildren();
    portrait.hidden=true;
    opener.focus();
  });

  return (state:State, settings:Settings)=>{
    if(dialog.open)return;
    const entries=(state.speciesArchive??state.species).slice().sort((a,b)=>b.born-a.born||b.id-a.id);
    const names=new Map(entries.map(entry=>[entry.id,entry.name]));
    const living=entries.filter(entry=>entry.extinct===undefined).length;
    summary.textContent=entries.length?`全${entries.length}種族 · 現存${living} · 絶滅${entries.length-living}`:'種族の記録はまだありません。';
    const rows=document.createDocumentFragment();
    for(const entry of entries){
      const row=document.createElement('li');
      const button=document.createElement('button');
      const icon=document.createElement('span');
      const title=document.createElement('strong');
      const details=document.createElement('small');
      const status=document.createElement('span');
      button.type='button';
      const animal=motif(entry), form=archetype(formOf(entry.key));
      icon.className='guide-icon';icon.textContent=form?.emoji??(animal?animals[animal][0]:'◇');
      icon.setAttribute('aria-hidden','true');
      title.textContent=entry.name;
      const born=worldAge(settings,entry.born).days+1;
      const kind=form?'':animal?animals[animal][1]+' · ':'';
      const ancestor=entry.ancestor===null?'初期種族':`祖先 ${names.get(entry.ancestor)??'記録なし'}`;
      details.textContent=`${kind}${describe(entry.key)} · ${born}日目に誕生 · ${ancestor}`;
      status.textContent=entry.extinct===undefined?'現存':'絶滅';
      status.className=entry.extinct===undefined?'guide-live':'guide-extinct';
      button.setAttribute('aria-pressed','false');
      button.addEventListener('click',()=>{
        list.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false');
        button.setAttribute('aria-pressed','true');
        preview(entry);
      });
      button.append(icon,title,status,details);row.append(button);rows.append(row);
    }
    list.replaceChildren(rows);
    dialog.showModal();
  };
}
