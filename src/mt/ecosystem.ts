import { random, type Point, type Terrain, type Settings } from './world';
import { averageGenes, geneticDistance, inherit, mutationChance } from './genetics';
import { environment } from './environment';
import { SPECIATION, formOf, speciesKey, speciesName, twoGroups, type Species } from './species';
import { fruitTree, MAX_FRUIT, makeNature, TREE_LIFE, TREE_SOLID, type Disaster, type DisasterKind, type Tree } from './nature';
import { findPath, makeGrid, regionOf, type Grid } from './path';
import { applyForm, archetype, bestiary, canUse, foundingForms, legacyForm } from './bestiary';
import { MAX_FRONTIER, terrain } from './world';
import { nextSpeciesId, rememberSpecies, type SpeciesRecord } from './species-archive';
import { claimNest, contestDamage, foodRegrowth, NEST_EMPTY_SECONDS, NEST_HUNGER_SECONDS, vacateNest } from './territory';
import { bodyRadius, foodDemand, waterOnly } from './animal-shape';
import { canProvision, CHILD_FEED_RADIUS, feedFrom, MAX_CARRIED_FOOD, MAX_NEST_FOOD, spoil } from './provisioning';
import type { TerrainMark } from './weathering';
export type Genome = {
  head:number; body:number; size:number; eyes:number; eyeSize:number; legs:0|2|4|6|8; legLength:number;
  arms:boolean; wings:number; fins:boolean; tail:number; horns:number; ears:number; fur:number;
  scales:number; shell:number; hue:number; pattern:number; glow:number; speed:number; strength:number;
  cold:number; heat:number; aquatic:number; diet:'plant'|'meat'|'mixed'; metabolism:number;
  intelligence:number; curiosity:number; aggression:number; social:number; fertility:number; lifespan:number;
  /** 病気へのかかりにくさと治りやすさ（段階7で追加。旧データの個体は0.5として読み込む）。 */
  immunity:number;
  /** 図鑑の型の番号（段階11、bestiary.ts）。古い個体は読み込み時に決まる。 */
  form?:number;
};
export type Action = 'walk'|'eat'|'sleep'|'drink'|'explore'|'hunt'|'play'|'flee'|'court'|'follow'|'build'|'sow'|'climb'|'visit'|'celebrate'|'dig'|'cook'|'relocate'|'contest'|'fish'|'fence'|'gather'|'provision'|'pantry';
type Memory = {food?:Point; danger?:Point; bed?:Point; avoid?:Point[]};
export type Creature = Point & {
  id:number; genes:Genome; hunger:number; thirst:number; fatigue:number; age:number; health:number;
  stress:number; alert:number; loneliness:number; temperature:number;
  /** 繁殖欲求（0〜1）。成体で体調が良いと高まる。 */
  fertility:number;
  action:Action; angle:number; moving:boolean; memory:Memory; nocturnal:boolean; target:Point; peer?:number; rethink:number;
  /** 世代番号。初期個体が1。 */
  generation:number;
  /** 両親のID。初期個体は空。 */
  parents:number[];
  /** 子の数。 */
  offspring:number;
  /** 次に繁殖できるまでの残り時間（シミュレーション秒）。 */
  cooldown:number;
  /** 目的地へ近づけていない時間と、それまでの最短距離。一定を超えたら届かない場所として避ける。 */
  stuck?:number; best?:number;
  /** 障害物をよける側（1 または -1）。同じ側へよけ続け、左右に揺れないようにする。 */
  side?:number;
  /** 種族ID。 */
  species:number;
  /** 病気の重さ（0〜1）。かかっていなければ undefined。 */
  sick?:number;
  /** 病気が治ってから、再びかからない残り時間（シミュレーション秒）。 */
  immune?:number;
  /** 目的地までの経由地点（経路探索の結果）。 */
  path?:Point[];
  /** 飛んでいるか（翼のある個体）。 */
  flying?:boolean;
  /** 登っている木のID（木登りする個体）。 */
  perch?:number;
  /** 訪ねている集落のID（段階9）と、運んでいる蓄え。 */
  visit?:number; carry?:number;
  /** 持ち帰った獲物の肉（段階10）と、焼いている残り時間。 */
  meat?:number; roasting?:number;
  provisions?:{amount:number; nest:number};
  movingNest?:number;
  contestUntil?:number;
};
/** 飛べるか：十分な翼があり、体が小さめ。 */
export const canFly=(g:Genome)=>(g.wings??0)>.5&&g.size<.85;
/** 木に登れるか：腕がある、または力が強く体が小さい。ヒレのある体は登れない。 */
export const canClimb=(g:Genome)=>{
  // 図鑑の型を持つ個体は、サルと類人猿（猿のなかま）だけが木に登る。
  const form=archetype(g.form);
  if(form)return (form.primate??0)>=1&&(form.primate??0)<=2;
  return !g.fins&&(g.arms||(g.strength>.55&&g.size<.75));
};
/** 卵。甲羅や鱗の発達した系統が産む。巣で温められて孵る。 */
export type Egg = Point & {id:number; genes:Genome; parents:number[]; generation:number; species:number; laid:number; hatch:number; warmth:number; nocturnal:boolean};
export const MAX_EGGS=24;
/** 卵が孵るまでの時間（シミュレーション秒、進化速度100%）。 */
export const INCUBATION=100;
/** 卵で産むか：甲羅か鱗が発達した系統。 */
export const oviparous=(g:Genome)=>g.shell>.67||g.scales>.72;
/** 食料になる植物。amount は実りの量（0〜1）。age は芽生えからの時間、bare は食べ尽くされた状態が続いた時間。 */
export type Food = Point & {amount:number; age?:number; bare?:number; water?:boolean};
/** 植物の寿命（シミュレーション秒）。寿命を過ぎると枯れる。種を落として次の世代に置き換わる。 */
export const PLANT_LIFE=1800;
export const MAX_PLANTS=420;
export type LifeEvent = {t:number; type:'birth'|'death'|'generation'|'extinct'|'species'|'speciesExtinct'|'tools'|'dwelling'|'settlement'|'abandoned'|'disaster'|'epidemic'|'epidemicEnd'|'trade'|'friendship'|'raid'|'custom'|'festival'|'frontier'|'cave'|'weapons'|'cooking'|'relocation'|'nestReuse'|'contest'|'arrival'|'leader'|'order'|'fenced'|'house'; id:number; generation:number; cause?:'age'|'hunger'|'thirst'|'predation'|'climate'|'disaster'|'disease'|'territory'; species?:number; disaster?:DisasterKind; other?:number; custom?:Custom; order?:OrderKind};
/** 巣。子を産んだ親が作り、家族が眠る。使われないと朽ちて消える。level 2 は道具を使う種族が建てた住居。 */
export type Nest = Point & {id:number; species:number; strength:number; built:number; level?:number; progress?:number; vacantAt?:number; lastOccupied?:number; scarcity?:number; provisions?:number};
/** 集落。同じ種族の住居が近くに3軒以上集まると生まれる。 */
export type Settlement = Point & {id:number; species:number; founded:number; abandoned?:number;
  /** 蓄え（0〜1）。周りの実りから少しずつたまり、空腹の住人が食べ、訪問で贈られ、略奪で奪われる。 */
  store?:number;
  /** 文化（段階9）：飾りの色（0〜1の色相）と風習。 */
  motif?:number; custom?:Custom;
  /** ほかの集落との関係（−1〜1、キーは集落ID）。交易で深まり、略奪で悪くなる。 */
  ties?:Record<string,number>;
  /** 祭りが終わる時刻。 */
  festival?:number; trades?:number;
  /** 最後に訪問者を送り出した時刻。 */
  sent?:number;
  /** 群れのリーダー（個体のID、段階12）と、出している指示。 */
  leader?:number; order?:Order; orderAt?:number;
  /** 集落を囲む柵のできぐあい（0〜1）。1になると、ほかの種族の動物は中へ入れない。 */
  fence?:number};
/** リーダーの指示：狩り・家作り・釣り・柵作り・大きな家。 */
export type OrderKind='hunt'|'build'|'fish'|'fence'|'house';
export const orderNames:Record<OrderKind,string>={hunt:'狩り',build:'家作り',fish:'釣り',fence:'柵作り',house:'大きな家作り'};
export type Order={kind:OrderKind; until:number; target?:number; spot?:Point};
/** 柵の半径（m）。 */
export const FENCE_RADIUS=7;
/** 集落の風習：踊り（火の周りを回る）、歌（火を囲んで揺れる）、石の輪、旗。 */
export const CUSTOMS=['dance','song','stones','banners'] as const;
export type Custom=typeof CUSTOMS[number];
export const customNames:Record<Custom,string>={dance:'踊り',song:'歌',stones:'石の輪',banners:'旗'};
/** 2つの集落の関係。 */
export const tie=(a:Settlement,b:Settlement)=>a.ties?.[b.id]??0;
export const MAX_SETTLEMENTS=8;
export const MAX_NESTS=24;
/** 洞穴（段階10）。力の強い4本以上の脚の個体や道具を使う種族が、丘の斜面に掘る。yaw は入口の向き。 */
export type Cave = Point & {id:number; species:number; progress:number; strength:number; yaw:number};
export const MAX_CAVES=10;
export type History = {births:number; deaths:number; generation:number; log:LifeEvent[]};
export type State = { creatures:Creature[]; food:Food[]; elapsed:number; nextId:number; history:History; species:Species[]; nests:Nest[]; nextNest:number; settlements?:Settlement[];
  /** 木（段階6）。旧データにはなく、読み込み時に地形の木から作る。 */
  trees?:Tree[]; nextTree?:number;
  /** 進行中の災害。 */
  disaster?:Disaster|null;
  /** 卵（段階7）。 */
  eggs?:Egg[];
  /** 開拓で広がった土地（m、段階10）と、混み合いが続いた時間。 */
  frontier?:number; crowded?:number;
  /** 洞穴（段階10）。 */
  caves?:Cave[]; nextCave?:number; speciesArchive?:SpeciesRecord[]; landMarks?:TerrainMark[]; packedSnow?:number; rainRunoff?:number };
export const limit=(n:number)=>Math.max(0,Math.min(1,n));
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);

/** 端末負荷のための絶対上限。通常は食料から求める収容力がこれより先に効く。 */
export const MAX_POPULATION=40;
/** 開拓で土地が広がると、住める数の上限も増える（2mごとに4体）。 */
export const populationLimit=(state:State)=>MAX_POPULATION+Math.round((state.frontier??0)*2);
const LOG_LIMIT=40;
/** 寿命遺伝子からシミュレーション秒の寿命を求める。進化速度100%で約5〜22分（初期個体は7.5〜17.5分）。 */
export const lifeOf=(g:Genome)=>g.lifespan*5;
export const MATURITY=.22, ELDER=.8;
/** 体の大きさの成長率（0.45〜1）。描画と移動速度に使う。 */
export function growth(c:Pick<Creature,'age'|'genes'>){
  const t=Math.min(1,c.age/(lifeOf(c.genes)*MATURITY));
  return .45+.55*t*t*(3-2*t);
}
export const isAdult=(c:Creature)=>c.age>=lifeOf(c.genes)*MATURITY;
/** 食料と水域から求める環境収容力。 */
export function capacity(state:State, settings:Settings){
  // 水中の藻はヒレを持つ個体だけが食べられるため、その割合だけ収容力に数える。
  const swimmers=state.creatures.filter(c=>c.genes.fins).length/Math.max(1,state.creatures.length);
  const food=state.food.reduce((s,f)=>s+f.amount*(f.water?swimmers:1),0);
  // 人の住む集落は、住居と農耕で住める数を増やす。
  const towns=(state.settlements??[]).filter(t=>t.abandoned===undefined).length;
  return Math.max(18,Math.min(populationLimit(state),Math.round(8+food*.18+settings.water*.04+towns*3)));
}
/** 体温調節の負担（0〜1）。耐寒・耐熱・体毛の遺伝子で軽くなる。 */
export function climateStress(g:Genome, temperature:number){
  const cold=Math.max(0,(12-temperature)/40)*(1-Math.min(1,g.cold*.75+g.fur*.35));
  const heat=Math.max(0,(temperature-28)/26)*(1-Math.min(1,g.heat*.85+(1-g.fur)*.15));
  return Math.min(1,cold+heat);
}

/** A finned body trades terrestrial efficiency for propulsion and foraging in water. */
export function habitatEfficiency(g:Genome, water:boolean){
  if(!g.fins)return 1;
  return water?.78+g.aquatic*.67:1-g.aquatic*.32;
}

export function ecosystem(seed:number, land:Terrain, settings:Settings, saved?:State){
  const rng=random(seed ^ Math.floor(saved?.elapsed ?? 0));
  function place(free = (_x: number, _z: number) => true):Point {
    for(let i=0;i<300;i++){
      const x=(rng()*2-1)*land.half, z=(rng()*2-1)*land.half;
      if(land.walkable(x,z)&&free(x,z))return {x,z};
    }
    return land.features.find(p=>land.walkable(p.x,p.z)&&free(p.x,p.z)) ?? {x:0,z:0};
  }
  const food=land.features.filter(f=>(f.type==='flower'||f.type==='grass')&&land.walkable(f.x,f.z))
    .filter(()=>rng()<settings.food/100).map(({x,z})=>({x,z,amount:.6+rng()*.4}));
  const shore=land.features.filter(f=>f.type==='reed'&&land.walkable(f.x,f.z));
  const founders:Creature[]=[];
  // 世界の始まりの種族（段階11）：環境に合う図鑑の型を7つ選び、それぞれ2体ずつ。
  const forms=saved?[]:foundingForms(settings.biome,rng,7);
  if(!saved)for(let id=0;id<14;id++){
    const form=forms[Math.floor(id/2)%Math.max(1,forms.length)];
    const genes:Genome={head:rng(),body:rng(),size:.55+rng()*.45,eyes:rng()>.83?4:2,eyeSize:rng(),
      legs:rng()>.75?6:4,legLength:rng(),arms:false,wings:0,fins:false,tail:.4+rng()*.6,horns:rng(),ears:rng(),
      fur:rng(),scales:rng(),shell:rng(),hue:id%5===0?.045+rng()*.035:.18+rng()*.29,pattern:rng(),glow:rng(),
      speed:.8+rng()*.7,strength:rng(),cold:rng(),heat:rng(),aquatic:rng(),
      diet:id%5===0?'meat':id%4===0?'mixed':'plant',metabolism:.75+rng()*.65,intelligence:rng(),
      curiosity:rng(),aggression:id%5===0?.6+rng()*.4:rng()*.25,social:rng(),fertility:rng(),lifespan:90+rng()*120,immunity:rng()};
    if(form){
      applyForm(genes,form,.75);
      genes.aggression=form.diet==='meat'?Math.max(genes.aggression,.6):Math.min(genes.aggression,.4);
      genes.hue=rng();
    }
    // 初期個体は若い成体から始め、観察を始めて間もなく世代交代が見えるようにする。
    const age=lifeOf(genes)*(.22+rng()*.12);
    founders.push({...place((x,z)=>(waterOnly(genes)?land.swimmable(x,z):land.walkable(x,z,bodyRadius(genes)))&&founders.every(c=>Math.hypot(x-c.x,z-c.z)>1.2)),id,genes,hunger:.28+rng()*.47,thirst:rng()*.53,fatigue:rng()*.63,
      age,health:1,stress:0,alert:0,loneliness:0,temperature:settings.temperature,fertility:0,
      action:'explore',angle:rng()*6.28,moving:false,memory:{},nocturnal:id%4===0,target:place(),rethink:0,
      generation:1,parents:[],offspring:0,cooldown:8+rng()*22,species:-1});
  }
  // 段階11より前の個体と卵は、これまでの見た目に対応する図鑑の型を持たせ、種族の体の基本形も書き直す。
  if(saved){
    // 道具・武器・火を身につけていた種族は、その段階の人間への系統（類人猿・原人・初期人類）として続ける。
    const reached=(id:number)=>{const sp=saved.species.find(x=>x.id===id);return sp?.cooking!==undefined?4:sp?.weapons!==undefined?3:sp?.tools!==undefined?2:0;};
    const legacy=(g:Genome,species:number)=>{if(g.form===undefined)applyForm(g,legacyForm(g,reached(species)),0);};
    for(const c of saved.creatures)legacy(c.genes,c.species);
    for(const e of saved.eggs??[])legacy(e.genes,e.species);
    for(const sp of saved.species){
      const member=saved.creatures.find(c=>c.species===sp.id)??saved.eggs?.find(e=>e.species===sp.id);
      if(member&&!/-f\d+/.test(sp.key))sp.key=speciesKey(member.genes);
    }
  }
  const species:Species[]=[];
  for(const c of founders){
    const key=speciesKey(c.genes);
    let s=species.find(x=>x.key===key);
    if(!s){s={id:species.length,key,name:speciesName(species.length,seed),born:0,ancestor:null,peak:0};species.push(s);}
    c.species=s.id;s.peak++;
  }
  const state:State=saved??{elapsed:0,food,creatures:founders,nextId:founders.length,
    history:{births:0,deaths:0,generation:1,log:[]},species,nests:[],nextNest:0};
  const archive=state.speciesArchive??=[];
  for(const sp of state.species){
    const sample=state.creatures.find(c=>c.species===sp.id)??state.eggs?.find(e=>e.species===sp.id);
    rememberSpecies(archive,sp,sample?.genes);
  }
  function addSpecies(sp:Species, genes:Genome){
    state.species.push(sp);
    rememberSpecies(archive,sp,genes);
  }
  // 植物の上限。地形の草花と食料資源の設定から決め、種による広がりはここまで。
  // 開拓した土地（段階10）：保存された広さに地形を合わせる（同じ地形オブジェクトを描画と共有するため、その場で書き換える）。
  if((state.frontier??0)!==land.half-land.base)Object.assign(land,terrain(seed,settings,state.frontier??0,state.landMarks));
  const grassland=land.features.filter(f=>(f.type==='flower'||f.type==='grass')&&land.walkable(f.x,f.z)).length;
  /** 開拓した土地の分だけ、植物の上限を増やす（元の島の草花の密度で）。 */
  const newGround=()=>Math.round(grassland/(Math.PI*land.base**2)*Math.PI*(land.half**2-land.base**2)*settings.food/100*1.4);
  let plantCap=Math.min(320,Math.round(grassland*settings.food/100*1.4)+10)+Math.min(MAX_PLANTS-320,newGround());
  state.settlements??=[];
  state.caves??=[];
  state.eggs??=[];
  // 段階7より前の個体には免疫の遺伝子がないため、中央の値で補う。
  for(const c of state.creatures)c.genes.immunity??=.5;
  for(const e of state.eggs)e.genes.immunity??=.5;
  const towns=state.settlements;
  const chance=mutationChance(settings.mutation);
  const speciesOf=(c:Creature)=>state.species.find(s=>s.id===c.species);
  /** 道具を使えるか：腕があり、知能が一定以上で、その種族が道具の使い方を知っている。 */
  const usesTools=(c:Creature)=>c.genes.arms&&c.genes.intelligence>.4&&speciesOf(c)?.tools!==undefined&&canUse(c.genes,'tools');
  const homeTown=(c:Creature)=>nearest(c,towns.filter(t=>t.species===c.species&&t.abandoned===undefined&&distance(t,c)<18));
  function setTie(a:Settlement,b:Settlement,value:number){
    const v=Math.max(-1,Math.min(1,value));
    (a.ties??={})[b.id]=v;(b.ties??={})[a.id]=v;
  }
  /** 集落の文化：同じ種族の集落があればそれを受け継ぎ（飾りの色は少し変わる）、なければ新しく生まれる。 */
  function foundCulture(town:Settlement){
    const kin=[...towns].reverse().find(t=>t!==town&&t.species===town.species&&t.custom);
    town.motif=kin?((kin.motif??0)+(rng()-.5)*.12+1)%1:rng();
    town.custom=kin?.custom??CUSTOMS[Math.floor(rng()*CUSTOMS.length)];
    town.store=.2;
  }
  const nature=makeNature(land,settings,state,rng,e=>record(e));
  // 経路探索のマス目。陸だけを通る体と、水中も泳げる体の2種類。木が変わったら作り直す。
  let waterGrid:{version:number;grid:Grid}|undefined;
  let grids:{byRadius:Map<string,Grid>;version:number}|undefined;
  function grid(g:Genome){
    if(waterOnly(g)){
      if(!waterGrid||waterGrid.version!==land.half)waterGrid={version:land.half,grid:makeGrid(land.half,(x,z)=>land.swimmable(x,z))};
      return waterGrid.grid;
    }
    // 体の大きな動物は狭いすき間を通れないため、体の大きさに合わせたマス目を使う。
    const radius=bodyRadius(g)<=.45?.4:bodyRadius(g)<=.62?.6:.8;
    const version=nature.version()+land.half*1000;
    if(!grids||grids.version!==version)grids={version,byRadius:new Map()};
    const key=`${g.fins?'swim':'land'}${radius}`;
    let made=grids.byRadius.get(key);
    if(!made){
      made=g.fins?makeGrid(land.half,(x,z)=>land.walkable(x,z,radius)||land.swimmable(x,z)):makeGrid(land.half,(x,z)=>land.walkable(x,z,radius));
      grids.byRadius.set(key,made);
    }
    return made;
  }
  const standingTrees=()=>(state.trees??[]).filter(t=>t.dead===undefined&&t.growth>=TREE_SOLID);
  /** 木から降りる：木の根元のまわりで通れる場所へ。見つからなければ木の上に残る。 */
  function descend(c:Creature,tree?:Point){
    const at=tree??c, base=.45+bodyRadius(c.genes)+.12;
    // 木の根元が混み合っていれば、少しずつ遠くへ降りる場所を探す（木の上から降りられず飢えないように）。
    for(let i=0;i<36;i++){
      const r=base+Math.floor(i/12)*.7, a=i/12*Math.PI*2+rng()*.3, x=at.x+Math.cos(a)*r, z=at.z+Math.sin(a)*r;
      if(land.walkable(x,z,bodyRadius(c.genes))&&(i>=24||!foreignFence(c,x,z))&&state.creatures.every(p=>p===c||p.flying||p.perch!==undefined||Math.hypot(p.x-x,p.z-z)>(bodyRadius(c.genes)+bodyRadius(p.genes)))){
        c.x=x;c.z=z;c.perch=undefined;c.action='walk';c.target={x,z};c.rethink=0;return true;
      }
    }
    return false;
  }
  const aging=settings.evolution/100;
  function record(event:LifeEvent){
    state.history.log.push(event);
    if(state.history.log.length>LOG_LIMIT)state.history.log.splice(0,state.history.log.length-LOG_LIMIT);
  }
  const avoid=(c:Creature)=>c.memory.avoid??[];
  /** 通れる場所か。ヒレを持つ個体は水中も泳いで通れる。 */
  // 魚のように脚のない水の生き物は水の中だけ、ヒレと脚のある生き物は水と陸の両方を動ける。
  const passable=(g:Genome,x:number,z:number)=>waterOnly(g)?land.swimmable(x,z):land.walkable(x,z,bodyRadius(g))||(g.fins&&land.swimmable(x,z));
  const inWater=(p:Point)=>land.height(p.x,p.z)<-.14;
  function nearest<T extends Point>(from:Point, choices:T[]):T|undefined{
    let best:T|undefined, range=Infinity;
    for(const choice of choices){const d=distance(from,choice);if(d<range){range=d;best=choice;}}
    return best;
  }
  /** 繁殖相手として成立するか。食性が同じで、遺伝的に離れすぎていない成体同士。 */
  function compatible(a:Creature,b:Creature){
    // 同じ種族どうし、または遺伝的にごく近い（分岐して間もない・体型が変わっただけの）個体どうしだけが交配できる。
    return a!==b&&isAdult(b)&&b.cooldown<=0&&b.health>.45&&b.hunger<.75&&!(b.sick&&b.sick>.5)&&
      b.genes.diet===a.genes.diet&&geneticDistance(a.genes,b.genes)<(a.species===b.species?.45:.3);
  }
  /** 子の種族を決める。親と同じ体の基本形なら親の種族、新しい体型なら新しい種族の誕生として記録する。 */
  function assignSpecies(child:{id:number;genes:Genome;generation:number;species:number},a:Creature,b:Creature){
    const key=speciesKey(child.genes);
    const parent=[a,b].map(p=>state.species.find(s=>s.id===p.species)).find(s=>s&&s.key===key&&s.extinct===undefined);
    const living=parent??state.species.find(s=>s.key===key&&s.extinct===undefined);
    if(living){child.species=living.id;return;}
    const id=nextSpeciesId(archive);
    // 新しい種族は、親の種族が身につけた知恵（道具・武器・火で焼くこと）を受け継ぐ。
        // 人間への系統の型では、原人より先は道具と武器を、初期人類より先は火で焼くことも最初から知っている。
        const parentKind=speciesOf(a), stage=archetype(child.genes.form)?.primate??0;
        addSpecies({id,key,name:speciesName(id,seed),born:state.elapsed,ancestor:a.species,peak:1,
          tools:parentKind?.tools??(stage>=3?state.elapsed:undefined),weapons:parentKind?.weapons??(stage>=3?state.elapsed:undefined),
          cooking:parentKind?.cooking??(stage>=4?state.elapsed:undefined)},child.genes);
    child.species=id;
    record({t:state.elapsed,type:'species',id:child.id,generation:child.generation,species:id});
    // 記録は直近の40種族まで（絶滅した古い種族から消す）。
    while(state.species.length>40){const old=state.species.findIndex(s=>s.extinct!==undefined);if(old<0)break;state.species.splice(old,1);}
  }
  function occupy(nest:Nest, c:Creature){
    const former=nest.species;
    claimNest(nest,c.species,state.elapsed);
    record({t:state.elapsed,type:'nestReuse',id:nest.id,generation:c.generation,species:c.species,other:former});
  }
  const wildNest=(n:Nest)=>(n.level??1)<2;
  const availableNest=(n:Nest,c:Creature)=>n.vacantAt!==undefined&&
    (n.species!==c.species||state.elapsed-n.vacantAt>90);
  const localFood=(point:Point, consumer:Pick<Genome,'diet'|'fins'>)=>{
    if(consumer.diet==='meat')return state.creatures.filter(c=>c.health>0&&c.genes.diet!=='meat'&&
      (!inWater(c)||consumer.fins)&&distance(point,c)<7).length*.65;
    let food=0;
    for(const f of state.food)if(f.amount>.13&&(!f.water||consumer.fins)&&distance(point,f)<6.5)food+=f.amount;
    return food;
  };
  const hasEggs=(nest:Nest)=>state.eggs!.some(e=>e.species===nest.species&&distance(e,nest)<2.6);
  let nestClock=0;
  function observeTerritories(dt:number){
    nestClock+=dt;
    if(nestClock<8)return;
    for(const n of state.nests){
      if(!wildNest(n)||n.vacantAt!==undefined||hasEggs(n))continue;
      const local=state.creatures.find(c=>c.species===n.species&&c.health>0&&distance(c,n)<8);
      if(local){
        n.lastOccupied=state.elapsed;
        n.scarcity=localFood(n,local.genes)<1.2?(n.scarcity??0)+nestClock:0;
      }else{
        n.lastOccupied??=state.elapsed;
        if(state.elapsed-n.lastOccupied>=NEST_EMPTY_SECONDS)vacateNest(n,state.elapsed);
      }
    }
    nestClock=0;
  }
  function relocationSite(c:Creature, old:Nest){
    let best:Point|undefined, bestScore=0;
    for(const point of [c.memory.food,...state.nests.filter(n=>n.vacantAt!==undefined)]){
      if(!point||distance(old,point)<7||distance(c,point)>19||!land.walkable(point.x,point.z,.5))continue;
      const food=localFood(point,c.genes);
      if(food<2.25||state.nests.some(n=>n.vacantAt===undefined&&n.species!==c.species&&distance(n,point)<3))continue;
      const score=food-distance(c,point)*.18;
      if(score>bestScore){bestScore=score;best=point;}
    }
    if(best)return best;
    // Nearby ripe plants offer candidate locations when an animal has no useful food memory.
    for(const f of state.food){
      if(f.water||f.amount<.5||distance(old,f)<7||distance(c,f)>16||!land.walkable(f.x,f.z,.5))continue;
      const score=f.amount/(1+distance(c,f)*.11);
      if(score>bestScore){bestScore=score;best=f;}
    }
    return best&&localFood(best,c.genes)>=2.25?best:undefined;
  }
  function settleNewNest(c:Creature){
    const old=state.nests.find(n=>n.id===c.movingNest);
    if(!old||old.vacantAt!==undefined||!wildNest(old)||hasEggs(old)||distance(old,c)<6)return;
    const near=state.nests.find(n=>distance(n,c)<2);
    if(near?.vacantAt!==undefined)occupy(near,c);
    else if(!near){
      if(state.nests.length>=MAX_NESTS||!land.walkable(c.x,c.z,.5))return;
      state.nests.push({x:c.x,z:c.z,id:state.nextNest++,species:c.species,strength:1,built:state.elapsed});
    }else if(near.species!==c.species)return;
    vacateNest(old,state.elapsed);
    c.memory.bed={x:c.x,z:c.z};
    record({t:state.elapsed,type:'relocation',id:c.id,generation:c.generation,species:c.species});
  }
  const closeFamily=(a:Creature,b:Creature)=>a.parents.includes(b.id)||b.parents.includes(a.id)||
    a.parents.some(parent=>b.parents.includes(parent));
  function contestRival(c:Creature, meal:Food|undefined, home:Nest|undefined){
    if(!isAdult(c)||c.health<.40||c.thirst>.75||c.flying||c.perch!==undefined||
      c.genes.aggression<.42||(c.contestUntil??0)>state.elapsed)return undefined;
    return nearest(c,state.creatures.filter(other=>other!==c&&isAdult(other)&&other.health>0&&
      other.perch===undefined&&!other.flying&&distance(c,other)<3.4&&!closeFamily(c,other)&&
      (Boolean(home&&distance(c,home)<3.8&&distance(other,home)<3.0&&other.species!==c.species)||
      Boolean(meal&&meal.amount<.65&&c.hunger>.35&&other.action==='eat'&&other.hunger>.32&&
        distance(c,meal)<2.6&&distance(other.target,meal)<.9))));
  }
  function resolveContest(c:Creature, rival:Creature, dt:number){
    if((c.contestUntil??0)>state.elapsed||!isAdult(rival))return;
    // A wary or exhausted animal yields before contact when it has space to escape.
    if(rival.genes.aggression<.32&&rival.health>.18&&pushAway(rival,c)){
      c.contestUntil=state.elapsed+50;c.rethink=0;
      return;
    }
    const wasFighting=(rival.contestUntil??0)>state.elapsed;
    if(!wasFighting)record({t:state.elapsed,type:'contest',id:c.id,generation:c.generation,species:c.species,other:rival.species});
    rival.contestUntil=state.elapsed+35;
    for(const [loser,winner] of [[rival,c],[c,rival]]){
      loser.health=limit(loser.health-dt*contestDamage(winner,loser)*(loser===c?.55:1));
      loser.stress=limit(loser.stress+dt*.22);
      if(loser.health<=0)record({t:state.elapsed,type:'death',id:loser.id,generation:loser.generation,cause:'territory',species:loser.species});
    }
    const yielded=(rival.health>0&&rival.health<=.38&&pushAway(rival,c))||
      (c.health>0&&c.health<=.42&&pushAway(c,rival));
    if(c.health<=0||rival.health<=0||yielded){
      c.contestUntil=state.elapsed+50;
      c.rethink=0;
    }
  }
  function pushAway(c:Creature, threat:Creature){
    const angle=Math.atan2(c.z-threat.z,c.x-threat.x);
    for(const offset of [0,.55,-.55,1.05,-1.05]){
      const turn=angle+offset;
      const x=Math.cos(turn), z=Math.sin(turn);
      const open=(step:number)=>passable(c.genes,c.x+x*step,c.z+z*step);
      if(!open(.65)||!open(1.25)||!open(2.1))continue;
      c.memory.danger={x:threat.x,z:threat.z};
      c.stress=Math.max(c.stress,.55);
      c.target={x:c.x+x*2.1,z:c.z+z*2.1};
      c.action='flee';c.peer=undefined;c.rethink=2;c.path=undefined;
      return true;
    }
    return false;
  }
  /** 出産した親が巣を作る。近くに同じ種族の巣があればそれを使う。 */
  function nestFor(parent:Creature){
    const near=state.nests.find(n=>n.vacantAt===undefined&&n.species===parent.species&&distance(n,parent)<4);
    if(near){near.strength=1;return near;}
    const empty=state.nests.find(n=>availableNest(n,parent)&&distance(n,parent)<3);
    if(empty){occupy(empty,parent);return empty;}
    if(state.nests.length>=MAX_NESTS||!land.walkable(parent.x,parent.z))return undefined;
    let at:Point={x:parent.x,z:parent.z};
    // 道具を使う種族は、仲間の住居の近くに新しい巣を作る（家が寄り集まり、集落になりやすい）。
    if(speciesOf(parent)?.tools!==undefined){
      const home=nearest(parent,state.nests.filter(n=>n.species===parent.species&&(n.level??1)>=2&&distance(n,parent)<14));
      if(home)for(let i=0;i<12;i++){
        const t=rng()*Math.PI*2, r=2.5+rng()*2.5, x=home.x+Math.cos(t)*r, z=home.z+Math.sin(t)*r;
        if(land.walkable(x,z,.5)&&state.nests.every(n=>Math.hypot(n.x-x,n.z-z)>1.6)){at={x,z};break;}
      }
    }
    const nest:Nest={...at,id:state.nextNest++,species:parent.species,strength:1,built:state.elapsed};
    state.nests.push(nest);
    return nest;
  }
  function birth(a:Creature,b:Creature,born:Creature[]){
    const eggs=state.eggs!;
    const population=state.creatures.length+born.length+eggs.length;
    if(population>=populationLimit(state)){a.cooldown=b.cooldown=30;a.fertility*=.4;return;}
    const demand=[...state.creatures,...born,...eggs].reduce((sum,member)=>sum+foodDemand(member.genes),0);
    let room=Math.min(1,1.15-demand/capacity(state,settings));
    // 肉食は獲物の数が支えられる範囲でしか増えない（捕食者が増えすぎて共倒れになるのを防ぐ）。
    if(a.genes.diet==='meat'){
      const all=[...state.creatures,...born];
      const prey=all.filter(p=>p.genes.diet!=='meat').length, hunters=all.filter(p=>p.genes.diet==='meat').length;
      room=Math.min(room,1-hunters/(prey*.25+1));
    }
    // 収容力に近いほど成功しにくい。失敗しても短い待ち時間のあと再び相手を探す。
    // 個体数がごく少ないときは繁殖が成功しやすい（小集団が偶然で絶滅しにくくする）。
    const scarce=population<8?1.5:1;
    // 多様性（段階11）：数の多い種族は収容力に近づくと先に増えにくくなり、少ない種族は残りの余地を使える。
    const own=state.creatures.filter(p=>p.species===a.species).length, share=own/Math.max(1,state.creatures.length);
    const kinds=new Set(state.creatures.map(p=>p.species)).size;
    if(kinds>=3){room-=Math.max(0,share-.3)*1.6;if(own<=4)room=Math.max(room,.45);}
    if(room<=0||rng()>room*scarce*(.55+(a.genes.fertility+b.genes.fertility)*.22)){
      a.cooldown=b.cooldown=25+rng()*20;a.fertility*=.4;return;
    }
    const litter=rng()<(a.genes.fertility+b.genes.fertility)*.18&&room>.35?2:1;
    // 卵で産む系統は、少し多めに産む（卵のうちに失われることがあるため）。
    const laying=oviparous(a.genes), clutch=laying?litter+(rng()<.35?1:0):litter;
    for(let n=0;n<clutch;n++){
      if(state.creatures.length+born.length+eggs.length>=populationLimit(state))break;
      const {genes}=inherit(a.genes,b.genes,rng,chance);
      if(laying){
        if(eggs.length>=MAX_EGGS)break;
        const nest=nestFor(a), base:Point=nest??a;
        let spot:Point={x:base.x,z:base.z};
        for(let i=0;i<8;i++){const t=rng()*Math.PI*2, r=.15+rng()*.3, x=base.x+Math.cos(t)*r, z=base.z+Math.sin(t)*r;if((waterOnly(genes)?land.swimmable(x,z):land.walkable(x,z,.1))&&!foreignFence(a,x,z)){spot={x,z};break;}}
        // 柵で囲まれたほかの種族の集落の中には卵を産まない（生まれた子が柵の内側に現れないように）。
        if(foreignFence(a,spot.x,spot.z))continue;
        // 水の中だけで暮らす子（親が水辺の生き物で、型が魚へ変わった場合など）の卵は、水の中でしか育たない。
        if(waterOnly(genes)&&!land.swimmable(spot.x,spot.z))continue;
        const generation=Math.max(a.generation,b.generation)+1;
        const egg:Egg={...spot,id:state.nextId++,genes,parents:[a.id,b.id],generation,species:a.species,laid:state.elapsed,
          hatch:state.elapsed+INCUBATION*(.8+rng()*.4)/aging,warmth:1,nocturnal:rng()<.5?a.nocturnal:b.nocturnal};
        assignSpecies(egg,a,b);
        if(nest)a.memory.bed={x:nest.x,z:nest.z};
        eggs.push(egg);a.offspring++;b.offspring++;
        continue;
      }
      let spot:Point|undefined;
      for(let i=0;i<24&&!spot;i++){
        const angle=rng()*Math.PI*2, r=.7+rng()*1.3;
        const x=a.x+Math.cos(angle)*r, z=a.z+Math.sin(angle)*r;
        if(passable(genes,x,z)&&!foreignFence(a,x,z)&&[...state.creatures,...born].every(p=>Math.hypot(p.x-x,p.z-z)>(bodyRadius(genes)+bodyRadius(p.genes))))spot={x,z};
      }
      if(!spot)break;
      const generation=Math.max(a.generation,b.generation)+1;
      const child:Creature={...spot,id:state.nextId++,genes,hunger:.2,thirst:.2,fatigue:.3,age:0,health:1,
        stress:0,alert:0,loneliness:0,temperature:a.temperature,fertility:0,action:'sleep',angle:rng()*6.28,
        moving:false,memory:{bed:{...spot},food:a.memory.food},nocturnal:rng()<.5?a.nocturnal:b.nocturnal,
        target:{...spot},rethink:1.5,generation,parents:[a.id,b.id],offspring:0,cooldown:0,species:a.species};
      assignSpecies(child,a,b);
      const nest=nestFor(a);
      if(nest){child.memory.bed={x:nest.x,z:nest.z};a.memory.bed={x:nest.x,z:nest.z};}
      born.push(child);
      a.offspring++;b.offspring++;
      state.history.births++;
      record({t:state.elapsed,type:'birth',id:child.id,generation});
      if(generation>state.history.generation){
        state.history.generation=generation;
        record({t:state.elapsed,type:'generation',id:child.id,generation});
      }
    }
    a.hunger=limit(a.hunger+.14);b.hunger=limit(b.hunger+.06);
    a.fertility=b.fertility=0;
    a.cooldown=b.cooldown=45+rng()*35;
  }
  /** 卵を温め、孵す。親や同じ種族の成体がそばにいないと、寒いほど早く冷えて孵らなくなる。 */
  function incubate(dt:number, temperature:number, born:Creature[]){
    const eggs=state.eggs!;
    if(!eggs.length)return;
    const lost=new Set<Egg>();
    for(const e of eggs){
      const keeper=state.creatures.some(c=>(c.species===e.species||e.parents.includes(c.id))&&isAdult(c)&&distance(c,e)<2.5);
      if(keeper)e.warmth=Math.min(1,e.warmth+dt*.02);
      else if(temperature<14)e.warmth-=dt*.004*(14-temperature)/14;
      if(e.warmth<=0||(state.disaster&&nature.inDisaster(e))){lost.add(e);continue;}
      if(state.elapsed<e.hatch)continue;
      const g=e.genes;
      let spot:Point|undefined;
      for(let i=0;i<10&&!spot;i++){
        const t=rng()*Math.PI*2, r=i?.4+rng()*1.2:0, x=e.x+Math.cos(t)*r, z=e.z+Math.sin(t)*r;
        // 柵ができる前に産まれた卵は柵の中でもかえる（その子は外へ出ていく）。それ以外は柵の外を選ぶ。
        if(passable(g,x,z)&&(i>=6||!foreignFence({species:e.species} as Creature,x,z))&&[...state.creatures,...born].every(p=>Math.hypot(p.x-x,p.z-z)>(bodyRadius(g)*.45+bodyRadius(p.genes))))spot={x,z};
      }
      if(!spot)continue;
      const child:Creature={...spot,id:e.id,genes:g,hunger:.25,thirst:.2,fatigue:.3,age:0,health:1,stress:0,alert:0,loneliness:0,
        temperature,fertility:0,action:'sleep',angle:rng()*6.28,moving:false,memory:{bed:{x:e.x,z:e.z}},nocturnal:e.nocturnal,
        target:{...spot},rethink:1.5,generation:e.generation,parents:e.parents,offspring:0,cooldown:0,species:e.species};
      born.push(child);lost.add(e);
      state.history.births++;
      record({t:state.elapsed,type:'birth',id:child.id,generation:child.generation});
      if(child.generation>state.history.generation){state.history.generation=child.generation;record({t:state.elapsed,type:'generation',id:child.id,generation:child.generation});}
    }
    if(lost.size)state.eggs=eggs.filter(e=>!lost.has(e));
  }
  /** 病気：まれに発生し、近くの個体にうつる。免疫の遺伝子が高いほどかかりにくく、治りやすい。 */
  let outbreakClock=0;
  function disease(dt:number){
    const sick=state.creatures.filter(c=>c.sick);
    for(const c of state.creatures){
      if(c.immune)c.immune=Math.max(0,c.immune-dt)||undefined;
      if(!c.sick)continue;
      const g=c.genes;
      c.sick+=dt*(.004*(1-g.immunity)-.005*(.4+g.immunity));
      if(c.sick<=0){c.sick=undefined;c.immune=1800;}
      else c.sick=Math.min(1,c.sick);
    }
    // 感染：病気の個体の1.4m以内にいる、かかっていない個体に、免疫に応じた確率でうつる。
    for(const s of sick){
      if(!s.sick)continue;
      for(const c of state.creatures){
        if(c===s||c.sick||c.immune||distance(c,s)>1.4)continue;
        if(rng()<dt*.02*s.sick*(1-c.genes.immunity*.8)*(c.species===s.species?1:.3))c.sick=.2;
      }
    }
    // 発生：混み合い、湿った世界ほど起きやすい（約1.5時間に1回が目安）。
    outbreakClock+=dt;
    if(outbreakClock>=1){
      const d=outbreakClock;outbreakClock=0;
      const crowd=state.creatures.length/Math.max(1,capacity(state,settings));
      if(state.creatures.length>=6&&rng()<d/5400*(.5+crowd)*(.6+settings.humidity/120)){
        const candidates=state.creatures.filter(c=>!c.sick&&!c.immune);
        if(candidates.length)candidates[Math.floor(rng()*candidates.length)].sick=.3;
      }
      // 流行の記録：同じ種族で3体以上がかかったら流行、全員が治ったら終息。
      for(const sp of state.species){
        if(sp.extinct!==undefined)continue;
        const n=state.creatures.filter(c=>c.species===sp.id&&c.sick).length;
        if(n>=3&&!sp.epidemic){sp.epidemic=true;record({t:state.elapsed,type:'epidemic',id:-1,generation:state.history.generation,species:sp.id});}
        else if(n===0&&sp.epidemic){sp.epidemic=false;record({t:state.elapsed,type:'epidemicEnd',id:-1,generation:state.history.generation,species:sp.id});}
      }
    }
  }
  /**
   * 遺伝的な種の分岐：同じ種族の中を、遺伝子と住む場所の近さで2つの集団に分け、
   * 集団の平均の遺伝子が十分に離れていれば、少ないほうを新しい種族として独立させる。
   */
  let speciationClock=0;
  /**
   * 新しい生き物の到来（段階11）：島の外から、まだいない型のつがいがときどきやってくる。
   * 種族が少ないほど来やすい（6種族未満で約20分に1回、それ以上で約90分に1回）。
   */
  function arrive(dt:number){
    const alive=state.species.filter(s=>s.extinct===undefined).length;
    if(rng()>=dt/(alive<6?1200:5400))return;
    if(state.creatures.length+(state.eggs?.length??0)+2>populationLimit(state))return;
    const template=state.creatures[Math.floor(rng()*state.creatures.length)]?.genes;
    if(!template)return;
    const present=new Set(state.creatures.map(c=>c.genes.form));
    const options=foundingForms(settings.biome,rng,7).filter(f=>!present.has(f.id));
    // 霊長類がいない森の世界には、ときどきサルがやってくる（人間への系統が途絶えたままにならないよう）。
    const monkey=bestiary.find(f=>f.primate===1)!;
    const noPrimates=!state.creatures.some(c=>archetype(c.genes.form)?.primate);
    const form=noPrimates&&monkey.homes.includes(settings.biome)&&rng()<.4?monkey:options[Math.floor(rng()*options.length)];
    if(!form)return;
    const make=()=>applyForm({...template,form:undefined,hue:rng(),eyes:rng()>.85?4:2,legLength:rng(),tail:.4+rng()*.6,horns:rng(),ears:rng(),pattern:rng(),
      aggression:form.diet==='meat'?.6+rng()*.3:rng()*.3,fertility:.4+rng()*.4,lifespan:110+rng()*90,intelligence:.3+rng()*.3,size:.55+rng()*.4},form,1);
    const pair=[make(),make()];
    // 島の縁に2体そろって現れる（泳ぐ型は水辺でもよい）。
    const radius=Math.max(...pair.map(bodyRadius));
    const fits=(x:number,z:number)=>waterOnly(pair[0])?land.swimmable(x,z):land.walkable(x,z,radius)||(form.fins&&land.swimmable(x,z));
    // 柵で囲まれた集落の中には現れない。
    const outsideFences=(x:number,z:number)=>towns.every(t=>t.abandoned!==undefined||(t.fence??0)<1||Math.hypot(x-t.x,z-t.z)>FENCE_RADIUS+1);
    const first=place((x,z)=>Math.hypot(x,z)>land.half*.55&&fits(x,z)&&outsideFences(x,z));
    if(!outsideFences(first.x,first.z))return;
    if(!fits(first.x,first.z))return;
    const id=nextSpeciesId(archive);
    addSpecies({id,key:speciesKey(pair[0]),name:speciesName(id,seed),born:state.elapsed,ancestor:null,peak:2,arrived:state.elapsed},pair[0]);
    pair.forEach((genes,k)=>{
      const at={x:first.x+(k?.9:0),z:first.z+(k?.4:0)}, spot=fits(at.x,at.z)?at:first;
      state.creatures.push({...spot,id:state.nextId++,genes,hunger:.3,thirst:.3,fatigue:.2,age:lifeOf(genes)*.25,health:1,stress:0,alert:0,loneliness:0,
        temperature:settings.temperature,fertility:0,action:'explore',angle:rng()*6.28,moving:false,memory:{},nocturnal:rng()<.2,target:place(),rethink:0,
        generation:1,parents:[],offspring:0,cooldown:20,species:id});
    });
    record({t:state.elapsed,type:'arrival',id,generation:state.history.generation,species:id});
  }
  function speciate(dt:number){
    speciationClock+=dt;
    if(speciationClock<90)return;
    speciationClock=0;
    for(const sp of state.species.filter(x=>x.extinct===undefined)){
      const members=state.creatures.filter(c=>c.species===sp.id&&isAdult(c));
      if(members.length<8)continue;
      const split=twoGroups(members,land.half);
      if(!split)continue;
      const [big,small]=split;
      const mean=(group:Creature[])=>({...group[0].genes,...averageGenes(group.map(c=>c.genes))} as Genome);
      if(small.length<4||geneticDistance(mean(big),mean(small))<SPECIATION)continue;
      const id=nextSpeciesId(archive);
      // 分かれた種族も、祖先が見つけた道具の使い方を受け継ぐ。
      addSpecies({id,key:sp.key,name:speciesName(id,seed),born:state.elapsed,ancestor:sp.id,peak:small.length,tools:sp.tools},small[0].genes);
      for(const c of small)c.species=id;
      // 幼い個体と卵は、親の多い側の種族に属する。
      for(const c of state.creatures)if(!isAdult(c)&&c.species===sp.id&&small.some(p=>c.parents.includes(p.id)))c.species=id;
      for(const e of state.eggs!)if(e.species===sp.id&&small.some(p=>e.parents.includes(p.id)))e.species=id;
      record({t:state.elapsed,type:'species',id:small[0].id,generation:small[0].generation,species:id});
      break;
    }
  }
  /** 植物の成長・種による広がり・枯死。季節と天候で育ち方が変わる。 */
  const seedBank=land.features.filter(f=>(f.type==='flower'||f.type==='grass')&&land.walkable(f.x,f.z));
  // 水中の藻が育つ場所。地形から決まるため保存しない。
  let shallows:Point[]=[];
  const survey=()=>{shallows=[];for(let x=-land.half;x<land.half;x+=1.1)for(let z=-land.half;z<land.half;z+=1.1)if(land.swimmable(x,z)&&land.height(x,z)>-1.6)shallows.push({x,z});};
  survey();
  // 以前の版で陸に上がっていた魚などは、いちばん近い水の中へ戻す（卵も同じ）。
  for(const c of [...state.creatures,...(state.eggs??[])]){
    if(!waterOnly(c.genes)||land.swimmable(c.x,c.z))continue;
    const water=nearest(c,shallows)??nearest(c,(()=>{const all:Point[]=[];for(let x=-land.half;x<land.half;x+=.8)for(let z=-land.half;z<land.half;z+=.8)if(land.swimmable(x,z))all.push({x,z});return all;})());
    if(water){c.x=water.x;c.z=water.z;if('target' in c)c.target={...water};}
  }
  const algaeCap=Math.min(60,Math.round(shallows.length*.22*(.5+settings.food/200)));
  const spread=(p:Point)=>((p.x*7.3+p.z*3.1)%1+1)%1;
  function plants(dt:number, growth:number, temperature:number, rain:number){
    // 乾燥による枯れは、その世界の平均より大きく暑く、雨のないときだけ。
    const drought=temperature>settings.temperature+8&&rain===0&&settings.humidity<40;
    const seedlings:Food[]=[];
    const landPlants=state.food.filter(f=>!f.water).length, algae=state.food.length-landPlants;
    const lifeOfPlant=(f:Food)=>PLANT_LIFE*(1+spread(f)*.6);
    for(const f of state.food){
      // 年齢のない植物（初期の植物や旧セーブ）は、位置から決まる年齢で始め、いっせいに枯れないようにする。
      f.age=(f.age??spread({x:f.z,z:f.x})*PLANT_LIFE)+dt;
      f.amount=limit(f.amount+dt*(foodRegrowth(f,growth)-(drought?.002:0)));
      // 根が残るため、食べ尽くされても育つ季節なら回復する。育たない季節は枯れたとみなさない。
      f.bare=f.amount<.05&&growth>.35?(f.bare??0)+dt:0;
      // 実った植物は近くに種を落とす。混み合うほど芽生えにくい。
      if(!f.water&&f.amount>.5&&f.age>90&&growth>.2&&rng()<dt*.0035*growth*(1-(landPlants+seedlings.length)/plantCap)){
        for(let i=0;i<6;i++){
          const a=rng()*Math.PI*2, r=1+rng()*2.4, x=f.x+Math.cos(a)*r, z=f.z+Math.sin(a)*r;
          if(land.walkable(x,z)&&[...state.food,...seedlings].every(p=>Math.hypot(p.x-x,p.z-z)>.75)){
            seedlings.push({x,z,amount:.08,age:0,bare:0});break;
          }
        }
      }
    }
    // 食べ尽くされたまま回復しない植物と、寿命を迎えた植物は枯れる。
    const before=state.food.length;
    // 寿命で枯れた植物は、多くの場合その場に種を残して次の世代に入れ替わる。
    for(const f of state.food)if((f.age??0)>=lifeOfPlant(f)&&rng()<.75)seedlings.push({x:f.x,z:f.z,amount:.08,age:0,bare:0,water:f.water});
    state.food=state.food.filter(f=>(f.bare??0)<240&&(f.age??0)<lifeOfPlant(f));
    // 植物が極端に減ったら、土の中に残った種から芽吹く（種子バンク）。完全に消えた世界でも植生は戻る。
    // 水中の藻は季節の影響を受けにくく、空いた浅瀬に生える。
    if(algae+seedlings.filter(f=>f.water).length<algaeCap&&shallows.length&&rng()<dt*.05*(.4+growth*.5)){
      const p=shallows[Math.floor(rng()*shallows.length)];
      if(state.food.every(f=>Math.hypot(f.x-p.x,f.z-p.z)>.9))seedlings.push({x:p.x,z:p.z,amount:.1,age:0,bare:0,water:true});
    }
    if(growth>.25&&landPlants+seedlings.length<plantCap*.2&&seedBank.length&&rng()<dt*.15*growth){
      const f=seedBank[Math.floor(rng()*seedBank.length)];
      if([...state.food,...seedlings].every(p=>Math.hypot(p.x-f.x,p.z-f.z)>.75))seedlings.push({x:f.x,z:f.z,amount:.05,age:0,bare:0});
    }
    if(seedlings.length||state.food.length!==before)state.food=state.food.concat(seedlings);
  }
  /**
   * 新しい土地の発見と開拓（段階10）。生き物が収容力いっぱいの状態が続くと、島の外側に土地が現れる（約30分）。
   * 集落のある種族は、その半分の時間で土地を切り開く。広がるのは2mずつ、最大 MAX_FRONTIER m。
   */
  function frontier(dt:number,crowd:number){
    if((state.frontier??0)>=MAX_FRONTIER)return;
    const settlers=towns.filter(t=>t.abandoned===undefined);
    state.crowded=crowd>=.9?(state.crowded??0)+dt*(settlers.length?2:1):Math.max(0,(state.crowded??0)-dt*.5);
    if(state.crowded<1800)return;
    state.crowded=0;
    const before=land.half;
    state.frontier=Math.min(MAX_FRONTIER,(state.frontier??0)+2);
    Object.assign(land,terrain(seed,settings,state.frontier,state.landMarks));
    nature.resync();survey();
    plantCap=Math.min(320,Math.round(grassland*settings.food/100*1.4)+10)+Math.min(MAX_PLANTS-320,newGround());
    // 新しい土地には草花の種が届き、苗木も少し根づく。
    const ring=(r0:number,r1:number):Point=>{const a=rng()*Math.PI*2, r=Math.sqrt(r0*r0+rng()*(r1*r1-r0*r0));return {x:Math.cos(a)*r,z:Math.sin(a)*r};};
    for(let i=0;i<40&&state.food.length<plantCap;i++){
      const p=ring(before-.4,land.half-.6);
      if(land.walkable(p.x,p.z)&&state.food.every(f=>Math.hypot(f.x-p.x,f.z-p.z)>.9))state.food.push({...p,amount:.3+rng()*.4,age:0,bare:0});
    }
    if(state.trees){
      for(let i=0;i<6;i++){
        const p=ring(before,land.half-.8);
        if(land.walkable(p.x,p.z,.6)&&land.height(p.x,p.z)>.4)state.trees.push({...p,id:state.nextTree!++,height:2.5+rng()*3.8,growth:.05,age:0,life:TREE_LIFE*(.8+rng()*.5),yaw:rng()*6.28,tint:rng()});
      }
    }
    const pioneer=settlers.length?settlers[Math.floor(rng()*settlers.length)].species:undefined;
    record({t:state.elapsed,type:'frontier',id:state.frontier,generation:state.history.generation,species:pioneer});
  }
  /** 洞穴を掘れるか：力が強く脚が4本以上、または道具を使う種族。ヒレのある体は掘らない。 */
  /** 武器を持っているか：道具を使い、種族が武器の作り方を知っている。 */
  const armed=(c:Creature)=>usesTools(c)&&speciesOf(c)?.weapons!==undefined&&canUse(c.genes,'weapons');
  const digger=(c:Creature)=>!c.genes.fins&&((c.genes.strength>.6&&c.genes.legs>=4)||usesTools(c));
  /** 洞穴に向く場所：丘の斜面（高さ0.7以上で、1m先が0.25以上高い）。入口は下り側を向く。 */
  function caveSite(c:Creature):(Point&{yaw:number})|undefined{
    for(let i=0;i<10;i++){
      const a=rng()*Math.PI*2, r=1+rng()*9, x=c.x+Math.cos(a)*r, z=c.z+Math.sin(a)*r;
      if(!land.walkable(x,z,.5)||land.height(x,z)<.7)continue;
      const gx=land.height(x+.5,z)-land.height(x-.5,z), gz=land.height(x,z+.5)-land.height(x,z-.5);
      if(Math.hypot(gx,gz)<.25)continue;
      if(state.caves!.some(v=>distance(v,{x,z})<4)||state.nests.some(n=>distance(n,{x,z})<1.5))continue;
      return {x,z,yaw:Math.atan2(-gx,-gz)};
    }
    return undefined;
  }
  /** 洞穴の中にいるか（眠っている個体は外から狙われにくく、寒さ暑さもしのげる）。 */
  const inCave=(c:Creature)=>c.action==='sleep'&&!c.moving&&state.caves!.some(v=>v.progress>=1&&distance(v,c)<1.2);
  /**
   * 集落の仲間の種族か：同じ種族、親子の種族（集落の住人から分かれた種族など）、または人間への系統（原人より先）どうし。
   * 柵は仲間を通し、それ以外の動物を防ぐ。
   */
  function kinship(species:number,other:number){
    if(species===other)return true;
    const a=archive.find(s=>s.id===species), b=archive.find(s=>s.id===other);
    if(a?.ancestor===other||b?.ancestor===species)return true;
    const fa=archetype(formOf(a?.key??'')), fb=archetype(formOf(b?.key??''));
    return (fa?.primate??0)>=3&&(fb?.primate??0)>=3;
  }
  /** その場所が、柵で囲まれたほかの種族の集落の中か。 */
  const foreignFence=(c:Creature,x:number,z:number)=>towns.some(t=>t.abandoned===undefined&&(t.fence??0)>=1&&!kinship(t.species,c.species)&&Math.hypot(x-t.x,z-t.z)<FENCE_RADIUS);
  /** 柵：ほかの種族の動物は、柵のできた集落の内側へ進めない（外へ出るのは自由）。 */
  function fenceStops(c:Creature,x:number,z:number){
    for(const t of towns){
      if(t.abandoned!==undefined||(t.fence??0)<1||kinship(t.species,c.species))continue;
      const now=Math.hypot(c.x-t.x,c.z-t.z), next=Math.hypot(x-t.x,z-t.z);
      if(next<FENCE_RADIUS&&next<now)return true;
    }
    return false;
  }
  /** 柵の内側にいる住人は、外の捕食者から狙われない。 */
  const fencedIn=(hunter:Creature,prey:Creature)=>towns.some(t=>t.abandoned===undefined&&(t.fence??0)>=1&&kinship(t.species,prey.species)&&!kinship(t.species,hunter.species)&&
    distance(prey,t)<FENCE_RADIUS&&distance(hunter,t)>=FENCE_RADIUS);
  /** 集落の近くの水辺（陸の上で、すぐ隣が水の場所）。 */
  function shoreNear(t:Settlement):Point|undefined{
    for(let i=0;i<60;i++){
      const a=rng()*Math.PI*2, r=2+rng()*16, x=t.x+Math.cos(a)*r, z=t.z+Math.sin(a)*r;
      if(!land.walkable(x,z,.4))continue;
      for(let k=0;k<6;k++){const b=k/6*Math.PI*2;if(land.swimmable(x+Math.cos(b)*.9,z+Math.sin(b)*.9))return {x,z};}
    }
    return undefined;
  }
  /**
   * 群れのリーダー（段階12）：集落の大人のうち、賢く強く、群れをまとめる力があり、経験を積んだ者がリーダーになる。
   * リーダーは約2分半ごとに群れの様子を見て指示を出す：外敵がいれば柵作りや狩り、蓄えが乏しければ狩りや釣り、
   * 住居が足りなければ家作り、ゆとりがあれば大きな家作りや柵作り。仲間は指示された仕事を優先する。
   */
  function lead(t:Settlement){
    // リーダーは亡くなるか、集落から遠く離れるまで続ける。
    let leader=state.creatures.find(c=>c.id===t.leader&&c.species===t.species&&distance(c,t)<30);
    if(!leader)t.leader=undefined;
    const members=state.creatures.filter(c=>c.species===t.species&&isAdult(c)&&distance(c,t)<20);
    if(members.length<3){t.order=undefined;return;}
    if(!leader){
      // 経験は年とともに増えるが、寿命の近い者は選ばれにくい（すぐに代替わりしないように）。
      const merit=(c:Creature)=>{const life=c.age/lifeOf(c.genes);return c.genes.intelligence*.5+c.genes.strength*.25+c.genes.social*.25+Math.min(1,life*2)*.25-(life>.75?.4:0);};
      leader=members.reduce((m,c)=>merit(c)>merit(m)?c:m);
      t.leader=leader.id;t.order=undefined;
      record({t:state.elapsed,type:'leader',id:leader.id,generation:leader.generation,species:t.species,other:t.id});
    }
    if(t.order&&state.elapsed>=t.order.until)t.order=undefined;
    if(t.order||state.elapsed-(t.orderAt??-1e9)<150)return;
    t.orderAt=state.elapsed;
    const g=leader.genes, armedKin=members.some(armed);
    const danger=state.creatures.find(p=>p.species!==t.species&&p.genes.diet!=='plant'&&!p.flying&&distance(p,t)<12);
    const huts=state.nests.filter(n=>n.species===t.species&&(n.level??1)>=2&&distance(n,t)<9);
    const hungry=members.reduce((s,c)=>s+c.hunger,0)/members.length;
    const prey=state.creatures.filter(p=>p.species!==t.species&&p.genes.diet!=='meat'&&distance(p,t)<22&&!p.flying&&
      state.creatures.filter(o=>o.species===p.species).length>5).sort((a,b)=>distance(a,t)-distance(b,t))[0];
    const give=(kind:OrderKind,extra:Partial<Order>={})=>{
      t.order={kind,until:state.elapsed+120,...extra};
      record({t:state.elapsed,type:'order',id:leader!.id,generation:leader!.generation,species:t.species,other:t.id,order:kind});
    };
    if(danger&&(t.fence??0)<1&&canUse(g,'fence'))return give('fence');
    if(danger&&armedKin)return give('hunt',{target:danger.id});
    if((t.store??0)<.35&&hungry>.3){
      if(prey&&armedKin)return give('hunt',{target:prey.id});
      const spot=canUse(g,'fishing')?shoreNear(t):undefined;
      if(spot)return give('fish',{spot});
    }
    if(huts.length<Math.min(8,Math.ceil(members.length/2))&&state.nests.length<MAX_NESTS){
      // 住居が足りない：建てる場所を決め（まだ巣がなければ新しく）、みんなで建てる。
      if(!state.nests.some(n=>n.species===t.species&&(n.level??1)<2&&n.vacantAt===undefined&&distance(n,t)<10)){
        for(let i=0;i<12;i++){
          const a=rng()*Math.PI*2, r=2.5+rng()*3.5, x=t.x+Math.cos(a)*r, z=t.z+Math.sin(a)*r;
          if(land.walkable(x,z,.5)&&state.nests.every(n=>Math.hypot(n.x-x,n.z-z)>1.4)){
            state.nests.push({x,z,id:state.nextNest++,species:t.species,strength:1,built:state.elapsed});break;
          }
        }
      }
      return give('build');
    }
    const hut=huts.find(n=>n.level===2);
    if(hut&&canUse(g,'house')&&(t.store??0)>.3)return give('house',{target:hut.id});
    if((t.fence??0)<1&&canUse(g,'fence')&&(t.store??0)>.25)return give('fence');
    const spot=canUse(g,'fishing')&&(t.store??0)<.7?shoreNear(t):undefined;
    if(spot)return give('fish',{spot});
  }
  function step(dt:number, daylight:number){
    state.elapsed+=dt;
    const env=environment(seed,settings,state.elapsed);
    const born:Creature[]=[];
    const living=state.creatures.length;
    const support=capacity(state,settings);
    const crowd=state.creatures.reduce((sum,c)=>sum+foodDemand(c.genes),0)/support;
    const counts=new Map<number,number>();
    for(const c of state.creatures)counts.set(c.species,(counts.get(c.species)??0)+1);
    plants(dt,env.growth,env.temperature,env.rain);
    nature.tick(dt,env);
    // 木の実：育ちきった広葉樹に、草木の育つ季節ほど早く実る（1つ約8分）。
    for(const t of state.trees??[])if(t.dead===undefined&&t.growth>.8&&fruitTree(t,settings.biome)&&(t.fruit??0)<MAX_FRUIT)
      t.fruit=Math.min(MAX_FRUIT,(t.fruit??0)+dt/480*Math.max(.15,env.growth));
    incubate(dt,env.temperature,born);
    disease(dt);
    speciate(dt);
    arrive(dt);
    frontier(dt,living/support);
    observeTerritories(dt);
    // 巣は使われないと少しずつ朽ちる（約30分で消える）。
    for(const n of state.nests){
      n.strength-=dt/((n.level??1)>=2?7200:1800);
      if(n.provisions!==undefined)n.provisions=spoil(n.provisions,dt,env.temperature);
    }
    if(state.nests.some(n=>n.strength<=0))state.nests=state.nests.filter(n=>n.strength>0);
    // 洞穴は使われないとゆっくり埋もれる（約4時間）。掘りかけの洞穴は約1時間で崩れる。
    for(const v of state.caves!)v.strength-=dt/(v.progress>=1?14400:3600);
    if(state.caves!.some(v=>v.strength<=0))state.caves=state.caves!.filter(v=>v.strength>0);
    // 住む者がいなくなった集落は無人になる。
    // 集落どうしの関係は時とともに薄れる（両側を同じ値に保つ）。
    for(const t of towns)if(t.ties)for(const k of Object.keys(t.ties)){
      const other=towns.find(o=>o.id===Number(k));
      if(!other){delete t.ties[k];continue;}
      if(t.id<other.id){const v=t.ties[k]*(1-dt*.00005);if(Math.abs(v)<.01){delete t.ties[k];delete other.ties?.[t.id];}else setTie(t,other,v);}
    }
    for(const t of towns){
      if(t.abandoned!==undefined)continue;
      const homes=state.nests.filter(n=>n.species===t.species&&(n.level??1)>=2&&distance(n,t)<9).length;
      const people=state.creatures.some(c=>c.species===t.species&&distance(c,t)<20);
      if(homes<2||!people){t.abandoned=state.elapsed;t.festival=undefined;record({t:state.elapsed,type:'abandoned',id:t.id,generation:state.history.generation,species:t.species});continue;}
      if(t.custom===undefined)foundCulture(t);
      // 蓄え：周りの実った植物から少しずつたまる。
      const ripe=state.food.filter(f=>!f.water&&f.amount>.5&&distance(f,t)<7).length;
      t.store=limit((t.store??0)+dt*.00007*Math.min(ripe,12));
      lead(t);
      // 祭り：蓄えがあり、日が暮れたころに、ときどき開かれる（夜のあいだ、約1時間に1回の割合）。
      if(t.festival!==undefined&&state.elapsed>t.festival)t.festival=undefined;
      if(t.festival===undefined&&(t.store??0)>.2&&daylight<.45&&rng()<dt/3600){
        t.festival=state.elapsed+150;t.store=limit((t.store??0)-.1);
        record({t:state.elapsed,type:'festival',id:t.id,generation:state.history.generation,species:t.species,custom:t.custom});
      }
    }
    const visiting=new Set(state.creatures.filter(c=>c.visit!==undefined).map(c=>c.species));
    for(const c of state.creatures){
      if(c.health<=0)continue;
      const g=c.genes;
      const life=lifeOf(g), adult=isAdult(c), elder=c.age>life*ELDER;
      const threat=nearest(c,state.creatures.filter(p=>p!==c&&p.action==='hunt'&&p.peer===c.id));
      c.age+=dt*aging;
      c.cooldown=Math.max(0,c.cooldown-dt*aging);
      const strain=climateStress(g,env.temperature);
      const swimming=g.fins&&inWater(c)&&!c.flying;
      const efficiency=habitatEfficiency(g,swimming);
      // The previous step's locomotion incurs a cost, including during offline catch-up.
      const travelCost=c.moving?1+.45*(1/efficiency-1):1;
      const appetite=foodDemand(g);
      c.hunger=limit(c.hunger+dt*.0046*g.metabolism*appetite*(1+strain*1.1)*travelCost*(adult?1:.8)*(1+(c.sick??0)*.5));
      c.thirst=limit(c.thirst+dt*(.004+Math.max(0,env.temperature-20)*.0001*(1.2-g.heat*.6))*(1-env.rain*.6));
      c.fatigue=limit(c.fatigue+dt*(c.action==='hunt'?.014:.0045)*travelCost);
      // 飛ぶのは疲れ、空腹が早まる。
      if(c.flying&&c.moving){c.hunger=limit(c.hunger+dt*.002);c.fatigue=limit(c.fatigue+dt*.003);}
      if(swimming)c.thirst=limit(c.thirst-dt*.2);
      c.stress=limit(c.stress+dt*(threat&&distance(c,threat)<7?.13:-.09));
      c.alert=c.stress;
      c.temperature+=(env.temperature+daylight*4-c.temperature)*dt*.05;
      const ready=adult&&!elder&&c.cooldown<=0&&c.hunger<.6&&c.thirst<.65&&c.health>.6;
      // 多様性（段階11）：数の多い種族ほど子が生まれにくく、少ない種族ほど生まれやすい（同じ食べ物や場所の取り合い）。
      const share=(counts.get(c.species)??1)/Math.max(1,living), niche=counts.size<3?1:Math.max(.2,Math.min(1.35,1.45-share*2.1));
      c.fertility=limit(c.fertility+dt*(ready?.018*(.5+g.fertility)*(1.3-Math.min(1.2,crowd*.8))*(1-strain*.85)*niche:-.05));
      const forager=adult&&canProvision(g);
      const ownsNest=(n:Nest)=>n.vacantAt===undefined&&n.species===c.species;
      if(c.provisions){
        const remaining=spoil(c.provisions.amount,dt,env.temperature);
        c.provisions=remaining===undefined?undefined:{...c.provisions,amount:remaining};
        if(c.provisions&&c.hunger>.72)c.provisions.amount=feedFrom(c,c.provisions.amount,.58);
      }
      const close=nearest(c,state.creatures.filter(p=>p!==c&&p.genes.diet===g.diet&&p.action!=='sleep'));
      c.loneliness=limit(c.loneliness+dt*(close&&distance(c,close)<4?-.12:.027));
      c.rethink-=dt;
      if(c.rethink<=0&&c.perch===undefined){
        const avoid=c.memory.avoid??[];
        // 行けない場所：最近つまずいた場所と、水や陸で隔てられた別の場所（分かれた池の藻など）。
        const region=regionOf(grid(g),c);
        const reachable=(p:Point)=>avoid.every(a=>distance(a,p)>1.2)&&(region===0||regionOf(grid(g),p)===region);
        let plant:Food|undefined;
        let bestMeal=Infinity;
        const foodCost=(f:Food)=>distance(c,f)/habitatEfficiency(g,Boolean(f.water));
        for(const f of state.food){
          if(f.amount<=.13||(!g.fins&&f.water)||!reachable(f))continue;
          const cost=foodCost(f);
          if(cost<bestMeal){plant=f;bestMeal=cost;}
        }
        const rememberedFood=c.memory.food;
        const familiarFood=rememberedFood&&plant&&distance(c,rememberedFood)<bestMeal+2
          ?state.food.find(f=>distance(f,rememberedFood)<.01&&f.amount>.15&&reachable(f)&&
            (g.fins||!f.water)&&foodCost(f)<bestMeal+2):undefined;
        const meal=familiarFood??plant;
        const pond=nearest(c,shore.filter(reachable));
        const prey=adult?nearest(c,state.creatures.filter(p=>p!==c&&p.genes.diet!=='meat'&&distance(c,p)<(armed(c)?22:13)&&(g.fins||!inWater(p)||p.flying)&&p.perch===undefined&&!inCave(p)&&!fencedIn(c,p)&&!(usesTools(c)&&(p.species===c.species||(counts.get(p.species)??0)<=5))&&(counts.get(p.species)??0)>3&&(!p.flying||canFly(g))&&!c.parents.includes(p.id)&&!p.parents.includes(c.id))):undefined;
        const mate=c.fertility>.3&&adult?nearest(c,state.creatures.filter(p=>distance(c,p)<16&&compatible(c,p))):undefined;
        // 同じ種族の巣が近くにあれば、そこで眠る。
        const occupied=nearest(c,state.nests.filter(n=>n.vacantAt===undefined&&n.species===c.species&&distance(n,c)<14&&reachable(n)));
        const vacant=nearest(c,state.nests.filter(n=>availableNest(n,c)&&distance(n,c)<6&&reachable(n)));
        const home=nearest<Point>(c,[...(occupied?[occupied]:[]),
          ...state.caves!.filter(v=>v.species===c.species&&v.progress>=1&&distance(v,c)<14&&reachable(v))]);
        const rest=waterOnly(g)?{x:c.x,z:c.z}:home??vacant??c.memory.bed??{x:c.x,z:c.z};
        const danger=threat??nature.hazard(c)??(c.memory.danger&&distance(c,c.memory.danger)<3&&c.stress>.24?c.memory.danger:undefined);
        // 群れ：社交的な個体は、同じ種族の仲間の近くを歩き回る。
        const kin=state.creatures.filter(p=>p!==c&&p.species===c.species&&distance(c,p)<11);
        // 散策先は、いくつかの候補のうち混み合っていない場所を選ぶ（みんなが一か所に集まり続けないように）。
        const crowdAt=(p:Point,r=3.5)=>state.creatures.reduce((n,o)=>o!==c&&Math.hypot(o.x-p.x,o.z-p.z)<r?n+1:n,0);
        let drift=place(), driftCrowd=crowdAt(drift);
        for(let i=0;i<3;i++){const p=place(), n=crowdAt(p);if(n<driftCrowd){drift=p;driftCrowd=n;}}
        // 群れで暮らす種族は仲間の近くを歩くが、仲間がすでに大勢いるところへは寄らない。
        // 道具を使う種族（人間への系統など）は、住居のまわりに集まって暮らす。
        if(g.social>.45&&kin.length>=2&&usesTools(c)){
          const cx=kin.reduce((s,p)=>s+p.x,0)/kin.length, cz=kin.reduce((s,p)=>s+p.z,0)/kin.length;
          for(let i=0;i<8;i++){const x=cx+(rng()*2-1)*2.5, z=cz+(rng()*2-1)*2.5;if(passable(g,x,z)){drift={x,z};break;}}
        }else if(g.social>.45&&kin.length>=2&&kin.length<6){
          const cx=kin.reduce((s,p)=>s+p.x,0)/kin.length, cz=kin.reduce((s,p)=>s+p.z,0)/kin.length;
          for(let i=0;i<8;i++){const x=cx+(rng()*2-1)*4, z=cz+(rng()*2-1)*4;if(passable(g,x,z)&&crowdAt({x,z})<5){drift={x,z};break;}}
        }
        // A resident ordinarily explores near its resting site. Occasional long trips
        // remain possible, and hunger, thirst and courtship can take it elsewhere.
        if(g.fins&&c.memory.bed&&rng()<.72){
          const bed=c.memory.bed;
          for(let i=0;i<6;i++){
            const x=bed.x+(rng()*2-1)*5, z=bed.z+(rng()*2-1)*5;
            if(passable(g,x,z)){drift={x,z};break;}
          }
        }
        // 子育て：幼い子は親についていく。
        const parent=!adult?state.creatures.find(p=>p.id===c.parents[0]&&p.health>0)??state.creatures.find(p=>p.id===c.parents[1]&&p.health>0):undefined;
        const options:{action:Action; score:number; target:Point; peer?:number; site?:Point&{yaw:number}}[]=[
          {action:'walk',score:.16+rng()*.12,target:drift},
          {action:'explore',score:.19+g.curiosity*.17*(adult?1:.6)+rng()*.12,target:drift},
          {action:'sleep',score:c.fatigue*1.23+(c.nocturnal?daylight:1-daylight)*.22+(elder?.08:0)+env.storm*.25+env.snow*.1+(c.sick??0)*.5,target:rest},
        ];
        if(adult&&occupied&&(occupied.scarcity??0)>=NEST_HUNGER_SECONDS&&!hasEggs(occupied)&&
          (state.nests.length<MAX_NESTS||state.nests.some(n=>n.vacantAt!==undefined))){
          const site=relocationSite(c,occupied);
          if(site&&reachable(site))options.push({action:'relocate',score:.73+c.hunger*.44-c.thirst*.28,target:site});
        }
        const rival=contestRival(c,meal,occupied);
        if(rival)options.push({action:'contest',score:.57+g.aggression*.42+c.hunger*.10-c.fatigue*.32,target:rival,peer:rival.id});
        // 知能の高い個体は、遠くの食べ物でも迷わず目指す。
        if(meal&&g.diet!=='meat')options.push({action:'eat',score:c.hunger*(1.62-Math.min(foodCost(meal),16)*.024*(1.25-g.intelligence*.5)),target:meal});
        if(forager&&c.thirst<.76&&c.fatigue<.82){
          const destination=c.provisions&&state.nests.find(n=>n.id===c.provisions?.nest&&ownsNest(n)&&reachable(n));
          const depot=destination||occupied;
          if(c.provisions&&depot){
            c.provisions.nest=depot.id;
            options.push({action:'provision',score:.83-distance(c,depot)*.012,target:depot});
          }else if(!c.provisions&&occupied&&meal&&!meal.water&&meal.amount>.24&&c.hunger<.62&&
            distance(occupied,meal)<16&&distance(c,meal)<13&&(occupied.scarcity??0)<NEST_HUNGER_SECONDS){
            const hungryChild=state.creatures.some(child=>child.health>0&&!isAdult(child)&&child.parents.includes(c.id)&&
              child.hunger>.32&&distance(child,occupied)<CHILD_FEED_RADIUS);
            if(hungryChild||(occupied.provisions??0)<.27){
              options.push({action:'gather',score:(hungryChild?.8:.52)-foodCost(meal)*.025,target:meal});
            }
          }
        }
        if(g.diet!=='meat'&&c.hunger>.48){
          const pantry=nearest(c,state.nests.filter(n=>ownsNest(n)&&(n.provisions??0)>.035&&distance(n,c)<9&&reachable(n)));
          if(pantry&&passable(g,pantry.x,pantry.z)){
            options.push({action:'pantry',score:c.hunger*1.75-distance(c,pantry)*.032,target:pantry});
          }
        }
        if(pond)options.push({action:'drink',score:c.thirst*1.52-distance(c,pond)*.013,target:pond});
        // 遊び：同じ種族の仲間と。さびしいときや子どものうちに多く、すでに混み合っている相手のところへは行かない。
        if(close&&close.species===c.species&&(c.loneliness>.15||!adult)){
          const around=state.creatures.reduce((n,o)=>o!==c&&o!==close&&distance(o,close)<3.5?n+1:n,0);
          if(around<5)options.push({action:'play',score:.1+g.social*.2+c.loneliness*.38-c.fatigue*.33-c.hunger*.25+(adult?0:.12)-around*.04,target:close,peer:close.id});
        }
        // 卵：肉食・雑食の成体は、ほかの種族の守られていない卵を食べることがある。
        const clutch=adult&&g.diet!=='plant'&&c.hunger>.35?nearest(c,state.eggs!.filter(e=>e.species!==c.species&&distance(c,e)<10&&
          !state.creatures.some(p=>p.species===e.species&&isAdult(p)&&distance(p,e)<2))):undefined;
        if(clutch)options.push({action:'hunt',score:c.hunger*1.3-distance(c,clutch)*.03,target:clutch});
        // 武器を持つ人間は、お腹がすくと積極的に狩りに出る（獲物は集落のたき火で焼いて食べる）。
        if(prey&&g.diet!=='plant')options.push({action:'hunt',score:c.hunger*1.48+g.aggression*.23+(armed(c)&&homeTown(c)&&c.hunger>.3?.25:0)-distance(c,prey)*.036-c.fatigue*.23,target:prey,peer:prey.id});
        if(parent&&distance(c,parent)>2.2&&c.age<lifeOf(g)*MATURITY*.7)options.push({action:'follow',score:.55+(1-c.age/(lifeOf(g)*MATURITY))*.3-c.fatigue*.3,target:parent,peer:parent.id});
        // 道具を使う種族：巣を住居に建て替え、集落の周りに種をまく。
        // 住居と集落は火を使う初期人類から、種まき（農耕）は人類から（図鑑の型を持つ系統の場合）。
        if(adult&&usesTools(c)&&canUse(g,'fire')&&c.hunger<.6&&c.fatigue<.65){
          const site=nearest(c,state.nests.filter(n=>n.vacantAt===undefined&&n.species===c.species&&(n.level??1)<2&&distance(n,c)<16));
          if(site)options.push({action:'build',score:.32+g.intelligence*.3-c.hunger*.2-distance(c,site)*.01,target:site});
          const town=nearest(c,towns.filter(t=>t.species===c.species&&t.abandoned===undefined&&distance(t,c)<18));
          if(town&&canUse(g,'farming')&&state.food.filter(f=>!f.water&&distance(f,town)<6).length<10){
            for(let i=0;i<8;i++){
              const a=rng()*Math.PI*2, r=2+rng()*4, x=town.x+Math.cos(a)*r, z=town.z+Math.sin(a)*r;
              if(land.walkable(x,z)&&state.food.every(f=>Math.hypot(f.x-x,f.z-z)>.9)){options.push({action:'sow',score:.3+g.intelligence*.25-c.hunger*.2,target:{x,z}});break;}
            }
          }
        }
        // 集落の暮らし（段階9）：空腹なら蓄えを食べ、祭りに加わり、ほかの集落を訪ねる。
        const own=homeTown(c);
        // 柵の内側に取り残されたほかの種族の動物は、柵の外へ出ていく。
        const trapped=!g.fins?towns.find(t=>t.abandoned===undefined&&(t.fence??0)>=1&&!kinship(t.species,c.species)&&distance(c,t)<FENCE_RADIUS):undefined;
        if(trapped){
          const a=Math.atan2(c.z-trapped.z,c.x-trapped.x), out={x:trapped.x+Math.cos(a)*(FENCE_RADIUS+1.5),z:trapped.z+Math.sin(a)*(FENCE_RADIUS+1.5)};
          if(passable(g,out.x,out.z))options.push({action:'walk',score:1.3,target:out});
        }
        // リーダーの指示（段階12）：集落の大人は、指示された仕事を優先する。
        const order=own?.order&&state.elapsed<own.order.until&&adult&&usesTools(c)&&c.hunger<.5&&c.thirst<.55&&c.fatigue<.65?own.order:undefined;
        if(order&&own){
          if(order.kind==='hunt'){
            const quarry=state.creatures.find(p=>p.id===order.target&&p.health>0);
            if(quarry&&quarry.species!==c.species)options.push({action:'hunt',score:.8+(armed(c)?.15:0)-distance(c,quarry)*.01,target:quarry,peer:quarry.id});
          }else if(order.kind==='fish'&&order.spot&&canUse(g,'fishing')){
            const a=rng()*Math.PI*2, spot={x:order.spot.x+Math.cos(a)*.7,z:order.spot.z+Math.sin(a)*.7};
            options.push({action:'fish',score:.76,target:passable(g,spot.x,spot.z)?spot:order.spot});
          }else if(order.kind==='build'){
            const site=nearest(c,state.nests.filter(n=>n.vacantAt===undefined&&n.species===c.species&&(n.level??1)<2&&distance(n,own)<10));
            if(site)options.push({action:'build',score:.76,target:site});
          }else if(order.kind==='house'){
            const hut=state.nests.find(n=>n.id===order.target&&n.level===2);
            if(hut)options.push({action:'build',score:.76,target:hut});
          }else if(order.kind==='fence'&&(own.fence??0)<1){
            for(let i=0;i<6;i++){
              const a=c.id*2.4+i*1.1+rng()*.5, x=own.x+Math.cos(a)*FENCE_RADIUS, z=own.z+Math.sin(a)*FENCE_RADIUS;
              if(passable(g,x,z)){options.push({action:'fence',score:.76,target:{x,z}});break;}
            }
          }
        }
        if(own&&(own.store??0)>.08&&c.hunger>.5){
          // 蓄えは集落の火のまわりで食べる（真ん中は混み合うので、少し離れた場所へ）。
          const a=rng()*Math.PI*2, spot={x:own.x+Math.cos(a)*1.5,z:own.z+Math.sin(a)*1.5};
          options.push({action:'eat',score:c.hunger*1.5-distance(c,own)*.02,target:passable(g,spot.x,spot.z)?spot:own});
        }
        if(own&&own.festival!==undefined&&adult&&canUse(g,'trade')&&c.hunger<.6&&c.thirst<.6&&c.fatigue<.7){
          const a=rng()*Math.PI*2, r=1.5+rng()*.8, x=own.x+Math.cos(a)*r, z=own.z+Math.sin(a)*r;
          if(passable(g,x,z))options.push({action:'celebrate',score:.62+g.social*.3,target:{x,z}});
        }
        const destination=c.visit!==undefined?towns.find(t=>t.id===c.visit&&t.abandoned===undefined):undefined;
        if(destination)options.push({action:'visit',score:.62,target:destination});
        else if(own&&adult&&usesTools(c)&&canUse(g,'trade')&&!visiting.has(c.species)&&state.elapsed-(own.sent??-1e9)>600&&c.hunger<.45&&c.thirst<.5&&c.fatigue<.5){
          const others=towns.filter(t=>t!==own&&t.abandoned===undefined&&distance(t,own)<36);
          const gift=(own.store??0)>.3, raider=g.diet!=='plant'&&((own.store??0)<.15||g.aggression>.7);
          const host=gift?others[Math.floor(rng()*others.length)]:raider?others.find(t=>tie(own,t)<.1&&(t.store??0)>.2&&t.species!==c.species):undefined;
          if(host&&rng()<.2)options.push({action:'visit',score:.24+g.social*.18+g.curiosity*.14+(raider?g.aggression*.25:0),target:host,peer:undefined});
        }
        // 洞穴（段階10）：掘れる個体は、寒さ暑さがこたえるときや、種族にまだ洞穴が少ないときに丘の斜面を掘る。
        if(adult&&digger(c)&&c.hunger<.5&&c.thirst<.6&&c.fatigue<.6){
          const dig=nearest(c,state.caves!.filter(v=>v.species===c.species&&v.progress<1&&distance(v,c)<12));
          if(dig)options.push({action:'dig',score:.18+g.strength*.15+strain*.2-c.hunger*.3,target:dig});
          else if(state.caves!.length<MAX_CAVES&&state.caves!.filter(v=>v.species===c.species).length<2&&(strain>.15||rng()<.04)){
            const site=caveSite(c);
            if(site)options.push({action:'dig',score:.16+g.strength*.15+strain*.25-c.hunger*.3,target:site,site});
          }
        }
        // 焼いて食べる（段階10）：武器で仕留めた獲物の肉は、集落のたき火で焼く。集落がなければその場で食べる。
        if(c.meat){
          const fire=homeTown(c);
          if(fire){
            const a=rng()*Math.PI*2, x=fire.x+Math.cos(a)*1.1, z=fire.z+Math.sin(a)*1.1;
            options.push({action:'cook',score:.95,target:passable(g,x,z)?{x,z}:fire});
          }else{c.hunger=limit(c.hunger-c.meat);c.meat=undefined;}
        }
        if(mate)options.push({action:'court',score:c.fertility*1.15+g.social*.12-distance(c,mate)*.02-c.hunger*.3,target:mate,peer:mate.id});
        // 木登り：登れる個体は、危険が迫ると近くの木に逃げ、眠るときも木の上を選ぶことがある。
        const roost=canClimb(g)&&c.perch===undefined&&!c.flying?nearest(c,standingTrees().filter(t=>distance(c,t)<6&&reachable(t)&&!fenceStops(c,t.x,t.z))):undefined;
        // 猿のなかまは、お腹がすくと実のなった木に登って木の実を食べる。
        const orchard=canClimb(g)&&g.diet!=='meat'&&c.perch===undefined&&!c.flying&&c.hunger>.28?
          nearest(c,standingTrees().filter(t=>(t.fruit??0)>=1&&distance(c,t)<14&&reachable(t)&&!fenceStops(c,t.x,t.z))):undefined;
        if(orchard)options.push({action:'climb',score:c.hunger*1.6+.08-distance(c,orchard)*.012,target:orchard});
        if(roost&&danger&&distance(c,danger)<7)options.push({action:'climb',score:1.15+c.stress,target:roost});
        else if(roost&&c.fatigue>.45)options.push({action:'climb',score:c.fatigue*1.23+(c.nocturnal?daylight:1-daylight)*.22+.04,target:roost});
        if(danger&&distance(c,danger)<7){
          const a=Math.atan2(c.z-danger.z,c.x-danger.x);
          options.push({action:'flee',score:1.08+c.stress,target:{x:c.x+Math.cos(a)*6,z:c.z+Math.sin(a)*6}});
          c.memory.danger={x:danger.x,z:danger.z};
        }
        // 行動の継続ボーナス。目的地に着く前や欲求が満たされる前に別の行動へ乗り換え続ける迷いを防ぐ。
        const need:Partial<Record<Action,number>>={eat:c.hunger,drink:c.thirst,sleep:c.fatigue,court:c.fertility,hunt:c.hunger,build:.5,visit:.5,dig:.2,cook:.5,relocate:.25,fish:.5,fence:.5,gather:.25,provision:.25,pantry:c.hunger};
        for(const o of options)if(o.action===c.action&&(need[o.action]??0)>.12)o.score+=.32;
        // 柵で囲まれたほかの種族の集落の中は、目的地に選ばない（中に取り残されたときに外へ出る行き先は除く）。
        if(!trapped)for(let i=options.length-1;i>0;i--)if(foreignFence(c,options[i].target.x,options[i].target.z))options.splice(i,1);
        // 水の中だけで暮らす生き物は、陸の目的地（陸の草・巣・陸の獲物など）を選ばない。
        if(waterOnly(g))for(let i=options.length-1;i>0;i--)if(!land.swimmable(options[i].target.x,options[i].target.z))options.splice(i,1);
        if(waterOnly(g)&&!land.swimmable(options[0].target.x,options[0].target.z))options[0].target={x:c.x,z:c.z};
        options.sort((a,b)=>b.score-a.score);
        const decision=options[0];
        if(decision.site){
          const v:Cave={id:state.nextCave=(state.nextCave??0)+1,species:c.species,x:decision.site.x,z:decision.site.z,yaw:decision.site.yaw,progress:0,strength:1};
          state.caves!.push(v);
        }
        // 訪問を始めるときは蓄えの一部を持っていく（贈り物）。別の行動に移ると訪問はやめる（持ち物は自分で食べる）。
        if(decision.action==='visit'&&c.visit===undefined){
          const own=homeTown(c), host=towns.find(t=>t.x===decision.target.x&&t.z===decision.target.z);
          if(host){c.visit=host.id;if(own)own.sent=state.elapsed;if(own&&(own.store??0)>.3){c.carry=Math.min(.2,own.store??0);own.store=limit((own.store??0)-c.carry);}}
        }else if(decision.action!=='visit'&&c.visit!==undefined){
          c.hunger=limit(c.hunger-(c.carry??0)*.5);c.visit=undefined;c.carry=undefined;
        }
        c.movingNest=decision.action==='relocate'?occupied?.id:undefined;
        c.action=decision.action;
        c.target={x:decision.target.x,z:decision.target.z};
        c.peer=decision.peer;
        c.rethink=c.action==='flee'?.75:2.2+rng()*2.2;
        c.best=undefined;
        // 飛べる個体は、遠くへ行くときと逃げるときに飛び立つ。
        if(canFly(g)&&(distance(c,c.target)>4||c.action==='flee'))c.flying=true;
        // 遠くの目的地へは経路探索で道筋を求める（湖や林を回り込む）。
        c.path=undefined;
        if(!decision.peer&&!c.flying&&distance(c,c.target)>3.5&&c.action!=='flee'){
          const route=findPath(grid(g),c,c.target);
          if(route&&route.length>1)c.path=route;
        }
      }
      const peer=state.creatures.find(p=>p.id===c.peer&&p.health>0);
      if(peer)c.target={x:peer.x,z:peer.z};
      else if(c.peer!==undefined&&(c.action==='hunt'||c.action==='court'||c.action==='play'||c.action==='follow'||c.action==='contest'))c.rethink=0;
      // 木の上：その木が立っている限りとどまり、疲れていれば眠る。危険が去り、休めたか、飢えや渇きが強くなれば降りる。
      let perched=false;
      if(c.perch!==undefined){
        const tree=standingTrees().find(t=>t.id===c.perch);
        if(!tree)descend(c);
        else{
          perched=true;c.x=tree.x;c.z=tree.z;c.target={x:c.x,z:c.z};c.flying=false;
          const hunted=state.creatures.some(p=>p.genes.diet!=='plant'&&p.action==='hunt'&&distance(p,c)<8);
          // 木の実があれば食べる（1つでお腹が0.35ほど満ちる）。
          const picking=g.diet!=='meat'&&(tree.fruit??0)>=.3&&c.hunger>.06;
          if(picking){
            c.action='eat';const bite=Math.min(dt*.12,c.hunger);c.hunger=limit(c.hunger-bite);tree.fruit=Math.max(0,(tree.fruit??0)-bite/.35);
          }else if(c.fatigue>.15){c.action='sleep';c.fatigue=limit(c.fatigue-dt*.14);}else c.action='climb';
          c.stress=limit(c.stress-dt*.1);
          if(!hunted&&!picking&&(c.fatigue<.12||c.hunger>.6||c.thirst>.6)&&descend(c,tree))perched=false;
        }
      }
      const gap=distance(c,c.target);
      const reach=c.action==='contest'?1.26:c.action==='hunt'?1.12:c.action==='play'||c.action==='court'||c.action==='follow'?1.6:c.action==='climb'?.45+bodyRadius(g)+.3:c.action==='visit'?1.6:c.action==='gather'||c.action==='provision'||c.action==='pantry'?1.15:.58;
      c.moving=false;
      let arrived=gap<=reach+.02;
      if(!arrived){
        const pace=(adult?1:.85)*(elder?.8:1);
        // 体型による速さ：2本脚は少し遅い。ヒレを持つ個体は水中で速く、陸で遅い。
        const body=(g.legs===2&&!swimming?.88:1)*efficiency*(1-(c.sick??0)*.4);
        const speed=g.speed*pace*body*(c.flying?1.6:1)*(c.action==='hunt'?2.75:c.action==='flee'?2.12:c.action==='play'||c.action==='court'||c.action==='follow'?1.55:1.18);
        // 経路があれば、次の経由地点へ向かう。
        while(c.path&&c.path.length>1&&distance(c,c.path[0])<.45){c.path.shift();c.best=undefined;}
        const waypoint=c.path&&c.path.length>1?c.path[0]:undefined;
        const aim=waypoint??c.target;
        const direction=Math.atan2(aim.x-c.x,aim.z-c.z);
        // 飛んでいる個体は、島の上ならどこでも通れる（水・木・ほかの個体を越える）。
        const free=c.flying?(x:number,z:number)=>Math.hypot(x,z)<land.half-.35:
          (x:number,z:number)=>passable(g,x,z)&&!fenceStops(c,x,z)&&state.creatures.every(p=>p===c||p.health<=0||p.flying||p.perch!==undefined||Math.hypot(p.x-x,p.z-z)>(bodyRadius(g)+bodyRadius(p.genes)));
        const stride=waypoint?Math.min(dt*speed,distance(c,waypoint)):Math.min(dt*speed,gap-reach);
        // 目的地の目前で正面がふさがっている場合は、その場を目的地とみなす。
        // 以前は横へ微小に動き続け、到着扱いにならず食事や飲水が始まらなかった。
        const blocked=!free(c.x+Math.sin(direction)*stride,c.z+Math.cos(direction)*stride);
        const settle=c.action==='eat'||c.action==='drink'||c.action==='sleep'||c.action==='build'||c.action==='sow'||c.action==='climb'||c.action==='celebrate'||c.action==='dig'||c.action==='cook'||c.action==='fish'||c.action==='fence'?.75:c.action==='visit'?1.6:c.action==='hunt'||c.action==='court'||c.action==='contest'?.45:0;
        if(blocked&&!waypoint&&gap<reach+settle)arrived=true;
        else{
          // 後ろ向きの候補は入れない（前進と後退を細かく繰り返して震えるため）。
          // 抜けられない場合は下の「3秒近づけない」処理で回り道をする。
          const side=c.side??1;
          for(const offset of [0,.6*side,-.6*side,1.2*side,-1.2*side,1.8*side,-1.8*side]){
            const angle=direction+offset, step=offset===0?stride:Math.min(dt*speed*.7,gap);
            const x=c.x+Math.sin(angle)*step,z=c.z+Math.cos(angle)*step;
            if(free(x,z)){c.x=x;c.z=z;c.angle=angle;c.moving=true;if(offset)c.side=Math.sign(offset);break;}
          }
        }
        // 3秒近づけない（行き止まりで往復している場合を含む）なら、その目的地を届かない場所として覚え、
        // 近くの通れる場所へ回り道してから考え直す。
        const now=distance(c,aim);
        // まったく動けない（四方を仲間にふさがれている）ときは、早めに回り道へ切り替える。
        if(c.best===undefined||now<c.best-.3){c.best=now;c.stuck=0;}else c.stuck=(c.stuck??0)+dt*(c.moving?1:3);
        if(c.stuck>3){
          if(c.action==='eat'||c.action==='drink'||c.action==='sleep'||c.action==='relocate'){
            c.memory.avoid=[...avoid(c),{x:c.target.x,z:c.target.z}].slice(-6);
            if(c.action==='sleep')c.memory.bed=undefined;
          }
          for(let i=0;i<20;i++){
            const a=rng()*Math.PI*2, r=1.5+rng()*3.5, x=c.x+Math.cos(a)*r, z=c.z+Math.sin(a)*r;
            if(passable(g,x,z)){c.action='walk';c.target={x,z};c.peer=undefined;c.path=undefined;c.rethink=1.6+rng();break;}
          }
          c.stuck=0;c.best=undefined;
        }
      }else{c.stuck=0;c.best=undefined;}
      // 飛んでいる個体は、着いた場所に降りられるときだけ着地する。降りられなければ近くの降りられる場所へ向かう。
      if(arrived&&c.flying&&!perched){
        // 柵で囲まれたほかの種族の集落の中には降りない。
        if(passable(g,c.x,c.z)&&!foreignFence(c,c.x,c.z)&&state.creatures.every(p=>p===c||p.flying||p.perch!==undefined||Math.hypot(p.x-c.x,p.z-c.z)>(bodyRadius(g)+bodyRadius(p.genes))))c.flying=false;
        else{
          arrived=false;
          for(let i=0;i<16;i++){const a=rng()*Math.PI*2, r=.6+rng()*(i<8?2.5:FENCE_RADIUS*2), x=c.x+Math.cos(a)*r, z=c.z+Math.sin(a)*r;if(passable(g,x,z)&&!foreignFence(c,x,z)){c.target={x,z};break;}}
        }
      }
      if(arrived)c.path=undefined;
      if(perched){
        /* 木の上 */
      }else if(!arrived){
        /* 移動中 */
      }else if(c.action==='climb'){
        // 柵の内側の木には、外のほかの種族は登れない（木を伝って柵を越えないように）。
        const tree=nearest(c,standingTrees().filter(t=>distance(t,c)<reach+.9&&!fenceStops(c,t.x,t.z)));
        if(tree){c.perch=tree.id;c.x=tree.x;c.z=tree.z;c.flying=false;}
        else c.rethink=0;
      }else if(c.action==='relocate'){
        settleNewNest(c);c.movingNest=undefined;c.rethink=0;
      }else if(c.action==='contest'&&peer){
        resolveContest(c,peer,dt);
        if(c.health<=0)continue;
      }else if(c.action==='sleep'){
        c.fatigue=limit(c.fatigue-dt*.14);c.memory.bed={x:c.x,z:c.z};
        const nest=state.nests.find(n=>(availableNest(n,c)||n.vacantAt===undefined&&n.species===c.species)&&distance(n,c)<1.6);
        if(nest?.vacantAt!==undefined&&isAdult(c))occupy(nest,c);
        else if(nest)nest.strength=1;
      }else if(c.action==='drink'){
        c.thirst=limit(c.thirst-dt*.28);
      }else if(c.action==='gather'){
        const source=state.food.find(f=>!f.water&&f.amount>.13&&distance(f,c.target)<.01&&distance(f,c)<1.4);
        const nest=nearest(c,state.nests.filter(n=>ownsNest(n)&&distance(c,n)<16&&
          (c.memory.avoid??[]).every(p=>distance(p,n)>1.2)));
        if(source&&nest&&!c.provisions&&forager){
          const amount=Math.min(MAX_CARRIED_FOOD,source.amount-.1);
          source.amount-=amount;
          c.provisions={amount,nest:nest.id};
          c.memory.food={x:source.x,z:source.z};
        }
        c.rethink=0;
      }else if(c.action==='provision'){
        const load=c.provisions;
        const nest=load&&state.nests.find(n=>n.id===load.nest&&ownsNest(n)&&distance(c,n)<1.4);
        if(load&&nest){
          const children=state.creatures.filter(child=>child.health>0&&!isAdult(child)&&child.species===c.species&&
            child.genes.diet!=='meat'&&distance(child,nest)<CHILD_FEED_RADIUS).sort((a,b)=>b.hunger-a.hunger||a.id-b.id);
          for(const child of children)load.amount=feedFrom(child,load.amount,.3);
          load.amount=feedFrom(c,load.amount,.38);
          const deposited=Math.min(load.amount,MAX_NEST_FOOD-(nest.provisions??0));
          if(deposited>0)nest.provisions=(nest.provisions??0)+deposited;
          c.provisions=undefined;
        }
        c.rethink=0;
      }else if(c.action==='pantry'){
        const nest=state.nests.find(n=>ownsNest(n)&&distance(n,c.target)<.01&&distance(n,c)<1.4);
        if(nest?.provisions){
          const waitingChild=adult&&state.creatures.some(child=>child.health>0&&!isAdult(child)&&
            child.species===c.species&&child.genes.diet!=='meat'&&child.hunger>.45&&distance(child,nest)<CHILD_FEED_RADIUS);
          if(!waitingChild||c.hunger>.8){
            const ration=Math.min(nest.provisions,dt*.24*appetite);
            nest.provisions-=ration-feedFrom(c,ration,.28);
          }else c.rethink=0;
        }else c.rethink=0;
      }else if(c.action==='eat'){
        // 手の届く範囲（1.4m）でいちばん実りの多い植物を食べる（食べ尽くされた株の前で待ち続けないように）。
        const f=state.food.filter(p=>p.amount>.02&&(g.fins||!p.water)&&distance(c,p)<Math.max(1.4,bodyRadius(g)+1)).reduce<Food|undefined>((m,p)=>!m||p.amount>m.amount?p:m,undefined);
        if(f){
          // 腕のある2本脚の個体は、食べ物を集めるのが速い。
          const bite=Math.min(f.amount,dt*.25*appetite*(g.arms?1.4:1)*(usesTools(c)?1.3:1)*(f.water?habitatEfficiency(g,true):1));f.amount-=bite;c.hunger=limit(c.hunger-bite/appetite);
          c.memory.food={x:f.x,z:f.z};
        }else{
          // 集落の蓄えを食べる。
          const own=homeTown(c);
          if(own&&distance(c,own)<3.2&&(own.store??0)>0){const bite=Math.min(own.store??0,dt*.12,c.hunger);own.store=limit((own.store??0)-bite);c.hunger=limit(c.hunger-bite*1.6);}
          else c.rethink=Math.min(c.rethink,.3);
        }
      }else if(c.action==='dig'){
        const v=state.caves!.find(v=>v.species===c.species&&v.progress<1&&distance(v,c)<1.6);
        if(v){
          v.progress+=dt*.004*(.5+g.strength)*(usesTools(c)?1.4:1);v.strength=1;c.fatigue=limit(c.fatigue+dt*.008);
          if(v.progress>=1){
            v.progress=1;c.rethink=0;
            record({t:state.elapsed,type:'cave',id:v.id,generation:c.generation,species:c.species});
          }
        }else c.rethink=0;
      }else if(c.action==='cook'){
        if(!c.meat)c.rethink=0;
        else{
          c.roasting=(c.roasting??8)-dt;
          if(c.roasting<=0){
            // 焼いた肉は生より多くの滋養になり、病気も和らぐ。
            c.hunger=limit(c.hunger-c.meat*1.6);c.sick=c.sick?Math.max(0,c.sick-.3)||undefined:undefined;c.stress=limit(c.stress-.2);
            c.meat=undefined;c.roasting=undefined;c.rethink=0;
            const kind=speciesOf(c);
            if(kind&&kind.cooking===undefined){kind.cooking=state.elapsed;record({t:state.elapsed,type:'cooking',id:c.id,generation:c.generation,species:c.species});}
          }
        }
      }else if(c.action==='visit'){
        const host=towns.find(t=>t.id===c.visit);
        const own=towns.filter(t=>t.species===c.species&&t.abandoned===undefined&&t!==host).sort((a,b)=>distance(a,host??c)-distance(b,host??c))[0];
        if(host&&own){
          const before=tie(own,host);
          if(c.carry){
            // 交易：贈り物を届け、関係が深まる。風習が伝わることがある。
            host.store=limit((host.store??0)+c.carry);
            setTie(own,host,before+.25);own.trades=(own.trades??0)+1;host.trades=(host.trades??0)+1;
            if(!state.history.log.some(e=>e.type==='trade'&&((e.id===own.id&&e.other===host.id)||(e.id===host.id&&e.other===own.id))))
              record({t:state.elapsed,type:'trade',id:own.id,other:host.id,generation:c.generation,species:c.species});
            if(before<.6&&before+.25>=.6)record({t:state.elapsed,type:'friendship',id:own.id,other:host.id,generation:c.generation,species:c.species});
            own.motif=((own.motif??0)+((((host.motif??0)-(own.motif??0))%1+1.5)%1-.5)*.25+1)%1;
            if(host.custom&&host.custom!==own.custom&&rng()<.3){own.custom=host.custom;record({t:state.elapsed,type:'custom',id:own.id,other:host.id,generation:c.generation,species:c.species,custom:host.custom});}
          }else{
            // 略奪：蓄えを奪い、住人を脅かす。関係は悪くなる。
            const loot=Math.min(.3,host.store??0);host.store=limit((host.store??0)-loot);c.hunger=limit(c.hunger-loot);
            setTie(own,host,before-.4);
            for(const p of state.creatures)if(p.species===host.species&&distance(p,host)<7)p.stress=limit(p.stress+.3);
            record({t:state.elapsed,type:'raid',id:own.id,other:host.id,generation:c.generation,species:c.species});
          }
        }
        c.visit=undefined;c.carry=undefined;c.rethink=0;
      }else if(c.action==='celebrate'){
        c.stress=limit(c.stress-dt*.2);c.loneliness=limit(c.loneliness-dt*.3);
        const town=homeTown(c);
        if(!town||town.festival===undefined)c.rethink=0;
        else if(town.custom==='dance'){
          // 踊り：火の周りを少しずつ回る。
          const a=Math.atan2(c.z-town.z,c.x-town.x)+.5, r=Math.max(1.5,distance(c,town)), x=town.x+Math.cos(a)*r, z=town.z+Math.sin(a)*r;
          if(passable(g,x,z))c.target={x,z};
        }
      }else if(c.action==='hunt'&&peer){
        c.hunger=limit(c.hunger-dt*.17);peer.stress=limit(peer.stress+dt*.42);
        peer.health=limit(peer.health-dt*.13*(.6+g.strength*.6)*(g.arms?1.3:1)*(usesTools(c)?1.3:1)*(armed(c)?1.6:1)/(.7+peer.genes.strength*.5));
        if(peer.health<=0){
          // 武器を持つ種族は、集落があれば肉を持ち帰って焼く。
          if(armed(c)&&homeTown(c)){c.hunger=limit(c.hunger-.12);c.meat=.45;c.rethink=0;}
          else c.hunger=limit(c.hunger-.35);
          record({t:state.elapsed,type:'death',id:peer.id,generation:peer.generation,cause:'predation'});
        }
      }else if(c.action==='build'&&state.nests.some(n=>n.species===c.species&&n.level===2&&homeTown(c)?.order?.kind==='house'&&homeTown(c)?.order?.target===n.id&&distance(n,c)<1.9)){
        // 大きな家（段階12）：リーダーの指示で、小屋を大きな家に建て替える。
        const own=homeTown(c)!, hut=state.nests.find(n=>n.id===own.order!.target)!;
        hut.progress=(hut.progress??0)+dt*.006*(.5+g.intelligence);hut.strength=1;c.fatigue=limit(c.fatigue+dt*.006);
        if(hut.progress>=1){
          hut.level=3;hut.progress=0;own.order=undefined;c.rethink=0;
          record({t:state.elapsed,type:'house',id:hut.id,generation:c.generation,species:c.species,other:own.id});
        }
      }else if(c.action==='fish'){
        // 釣り：水辺で道具を使って魚をとる。とれた魚は自分で食べ、残りは集落の蓄えになる。
        const own=homeTown(c);
        c.roasting=(c.roasting??14)-dt;
        if(c.roasting<=0){
          c.roasting=undefined;c.hunger=limit(c.hunger-.12);c.rethink=0;
          if(own)own.store=limit((own.store??0)+.05);
        }
      }else if(c.action==='fence'){
        const own=homeTown(c);
        if(own&&(own.fence??0)<1){
          own.fence=Math.min(1,(own.fence??0)+dt*.0026*(.5+g.strength));c.fatigue=limit(c.fatigue+dt*.006);
          if(own.fence>=1){own.order=undefined;c.rethink=0;record({t:state.elapsed,type:'fenced',id:own.id,generation:c.generation,species:c.species});}
        }else c.rethink=0;
      }else if(c.action==='build'){
        const site=state.nests.find(n=>n.vacantAt===undefined&&n.species===c.species&&(n.level??1)<2&&distance(n,c)<1.6);
        if(site){
          site.progress=(site.progress??0)+dt*.007*(.5+g.intelligence);c.fatigue=limit(c.fatigue+dt*.006);
          if(site.progress>=1){
            site.level=2;site.progress=0;site.strength=1;
            const sp=speciesOf(c);
            record({t:state.elapsed,type:'dwelling',id:site.id,generation:c.generation,species:c.species});
            // 同じ種族の住居が近くに3軒以上集まり、まだ集落がなければ集落が生まれる。
            const homes=state.nests.filter(n=>n.species===c.species&&(n.level??1)>=2&&distance(n,site)<8);
            if(sp&&homes.length>=3&&!towns.some(t=>t.abandoned===undefined&&distance(t,site)<10)&&towns.filter(t=>t.abandoned===undefined).length<MAX_SETTLEMENTS){
              const x=homes.reduce((s,n)=>s+n.x,0)/homes.length, z=homes.reduce((s,n)=>s+n.z,0)/homes.length;
              const town:Settlement={id:towns.reduce((m,t)=>Math.max(m,t.id+1),0),species:c.species,x,z,founded:state.elapsed};
              towns.push(town);foundCulture(town);
              record({t:state.elapsed,type:'settlement',id:town.id,generation:c.generation,species:c.species});
              while(towns.length>MAX_SETTLEMENTS*2){const old=towns.findIndex(t=>t.abandoned!==undefined);if(old<0)break;towns.splice(old,1);}
            }
          }
        }else c.rethink=0;
      }else if(c.action==='sow'){
        if(state.food.length<MAX_PLANTS&&land.walkable(c.x,c.z)&&state.food.every(f=>Math.hypot(f.x-c.x,f.z-c.z)>.8)){
          state.food.push({x:c.x,z:c.z,amount:.12,age:0,bare:0});
        }
        c.rethink=0;
      }else if(c.action==='hunt'&&!peer){
        const egg=state.eggs!.find(e=>distance(e,c)<1.4&&e.species!==c.species);
        if(egg){state.eggs=state.eggs!.filter(e=>e!==egg);c.hunger=limit(c.hunger-.3);}
        c.rethink=0;
      }else if(c.action==='play'){
        c.stress=limit(c.stress-dt*.22);c.loneliness=limit(c.loneliness-dt*.25);
      }else if(c.action==='court'&&peer&&compatible(c,peer)&&c.cooldown<=0){
        birth(c,peer,born);
      }
      // 子育て：親のそばにいる幼い子は、親から食べ物を分けてもらえる（親は少し空腹になる）。
      if(!adult){
        const keeper=state.creatures.find(p=>c.parents.includes(p.id)&&p.health>0&&distance(p,c)<2&&p.hunger<.65&&!canProvision(p.genes));
        if(keeper&&c.hunger>.2){c.hunger=limit(c.hunger-dt*.02);keeper.hunger=limit(keeper.hunger+dt*.008);}
      }
      // 道具の発見：腕があり知能の高い成体が、まれに道具の使い方を見つける。種族全体に伝わる。
      const kind=speciesOf(c);
      if(kind&&kind.tools===undefined&&adult&&g.arms&&g.intelligence>.55&&canUse(g,'tools')&&rng()<dt*.0012*(g.intelligence-.5)*2){
        kind.tools=state.elapsed;
        record({t:state.elapsed,type:'tools',id:c.id,generation:c.generation,species:c.species});
      }
      // 武器の発見（段階10）：道具を使う種族の賢い成体が、立っている木と岩のそばで、木と石を組み合わせた武器を作る。
      if(kind&&kind.tools!==undefined&&kind.weapons===undefined&&adult&&g.arms&&g.intelligence>.65&&canUse(g,'weapons')&&rng()<dt*.002&&
        standingTrees().some(t=>distance(t,c)<3)&&land.features.some(f=>f.type==='rock'&&distance(f,c)<3)){
        kind.weapons=state.elapsed;
        record({t:state.elapsed,type:'weapons',id:c.id,generation:c.generation,species:c.species});
      }
      // 住居や洞穴で眠ると、寒さや暑さの負担が軽くなる。
      const cave=inCave(c)?state.caves!.find(v=>distance(v,c)<1.2):undefined;
      if(cave)cave.strength=1;
      const sheltered=Boolean(cave)||c.action==='sleep'&&state.nests.some(n=>(n.level??1)>=2&&n.species===c.species&&distance(n,c)<1.8);
      // 体調の回復と衰え。飢え・渇き・気候の負担・老化が重なると体力が尽きる。
      let drain=0;
      if(c.hunger>.9)drain+=(c.hunger-.9)*.24;
      if(c.thirst>.9)drain+=(c.thirst-.9)*.24;
      drain+=strain*.009*(sheltered?.3:1)+(c.sick??0)*.008;
      if(elder)drain+=.03*(c.age/life-ELDER)/(1-ELDER);
      const recover=c.hunger<.7&&c.thirst<.7?.006:0;
      c.health=limit(c.health+dt*(recover-drain));
      if(c.health<=0||c.age>life*1.3){
        c.health=0;
        const cause=c.age>=life?'age':(c.sick??0)>.5?'disease':c.hunger>.9?'hunger':c.thirst>.9?'thirst':strain>.3?'climate':state.disaster&&nature.inDisaster(c)?'disaster':'age';
        record({t:state.elapsed,type:'death',id:c.id,generation:c.generation,cause});
      }
    }
    const dead=state.creatures.filter(c=>c.health<=0).length;
    if(dead||born.length){
      state.history.deaths+=dead;
      state.creatures=state.creatures.filter(c=>c.health>0).concat(born);
      if(!state.creatures.length&&living)record({t:state.elapsed,type:'extinct',id:-1,generation:state.history.generation});
      // 種族ごとの個体数を数え、最大数の更新と絶滅を記録する。
      const counts=new Map<number,number>();
      for(const c of state.creatures)counts.set(c.species,(counts.get(c.species)??0)+1);
      // 卵が残っている種族は、まだ絶滅していない。
      for(const e of state.eggs!)if(!counts.has(e.species))counts.set(e.species,0);
      for(const sp of state.species){
        if(sp.extinct!==undefined)continue;
        const n=counts.get(sp.id)??0;
        sp.peak=Math.max(sp.peak,n);
        if(n===0&&!state.eggs!.some(e=>e.species===sp.id)){sp.extinct=state.elapsed;rememberSpecies(archive,sp);record({t:state.elapsed,type:'speciesExtinct',id:-1,generation:state.history.generation,species:sp.id});}
      }
    }
  }
  return {state,step};
}
