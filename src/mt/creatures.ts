import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { growth, type Creature, type Genome } from './ecosystem';
import { bodySize } from './animal-shape';
import { archetype, legacyForm, type Archetype, type Look, type Mode } from './bestiary';
// 生き物の見た目（段階11で100種類の体の型に対応）。
// 図鑑の型（bestiary.ts）の組み立て方（mode）と見た目の指定（look）から、球・円錐・棒を組み合わせて体を作る。
// 個体ごとの遺伝子（色相・模様・目・耳・角・尾・脚の長さなど）が型の上に個体差を加える。
const sphere=new T.SphereGeometry(1,14,10);
const simple=new T.IcosahedronGeometry(1,0);
const cone=new T.ConeGeometry(1,1,7);
const stick=new T.CylinderGeometry(1,1,1,5);
const plane=new T.CircleGeometry(1,10);
const dark=new T.MeshStandardMaterial({color:0x101a17,roughness:.33});
const glint=new T.MeshBasicMaterial({color:0xfff5d6});
const wood=new T.MeshStandardMaterial({color:0x7b5b3a,roughness:.9});
const stoneTip=new T.MeshStandardMaterial({color:0x9a968c,roughness:.8,flatShading:true});
const ivory=new T.MeshStandardMaterial({color:0xe7bd7d,roughness:.84});
const amber=new T.MeshStandardMaterial({color:0xf2a844,roughness:.68});
const membrane=new T.MeshStandardMaterial({color:0xdfe8ee,roughness:.4,transparent:true,opacity:.42,side:T.DoubleSide,depthWrite:false});
function shape(p:T.Object3D, mat:T.Material, x:number,y:number,z:number, sx:number,sy:number,sz:number, geo:T.BufferGeometry=sphere){
  const m=new T.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);p.add(m);return m;
}
/** 夜の輪郭の明るさ（0〜1）。描画側が毎フレーム設定する。 */
let nightGlow=0;
export const setNightGlow=(value:number)=>{nightGlow=value;};

type Parts={
  body:T.Group; upper:T.Group; torso:T.Mesh; head:T.Group; tail:T.Group;
  legs:{hip:T.Group;knee:T.Group;splay:number}[]; arms:T.Group[]; wings:{root:T.Group;side:number;flat:boolean}[];
  fins:T.Mesh[]; ears:T.Group[]; eyes:T.Mesh[]; segments:T.Group[]; tentacles:T.Group[];
  tool?:T.Mesh; tip?:T.Mesh;
  /** リーダーの羽飾り（段階12）。 */
  crown?:T.Group;
  /** 立っているときの胴体の高さと、眠ると下がる量。 */
  ride:number; drop:number; upright:number;
};

/** 型から体を組み立てる。detailed が偽なら遠景用（粗い形・目なし）。 */
function assemble(form:Archetype, g:Genome, mats:{coat:T.Material;trim:T.Material;shell:T.Material;accent:T.Material;skin:T.Material}, detailed:boolean):Parts{
  const L:Look=form.look, mode:Mode=form.mode;
  const geo=detailed?sphere:simple;
  const s=(p:T.Object3D,m:T.Material,x:number,y:number,z:number,sx:number,sy:number,sz:number,gm:T.BufferGeometry=geo)=>shape(p,m,x,y,z,sx,sy,sz,gm);
  const {coat,trim,shell,accent,skin}=mats;
  const [bw,bh,bd]=L.body??[1,1,1];
  const body=new T.Group();
  const P:Parts={body,upper:body,torso:undefined as unknown as T.Mesh,head:new T.Group(),tail:new T.Group(),legs:[],arms:[],wings:[],fins:[],ears:[],eyes:[],segments:[],tentacles:[],ride:.6,drop:.4,upright:0};
  const legScale=(L.leg??1)*(.75+g.legLength*.45);
  // ---- 胴体と頭の配置（組み立て方ごと） ----
  let torsoW=.43*bw, torsoH=.41*bh, torsoD=.65*bd, headR=(.3+g.head*.05)*(L.head??1), headPos=new T.Vector3(0,.25,.5);
  let legLen=.62*legScale;
  if(mode==='quad'){P.ride=legLen+.17;headPos.set(0,.27+(L.neck??0)*.55,.5+(L.neck??0)*.22);}
  else if(mode==='lizard'||mode==='frog'){
    legLen=.32*legScale;torsoH*=.72;torsoD*=mode==='frog'?.8:1.25;P.ride=legLen*.6+.1;
    headPos.set(0,mode==='frog'?.12:.05,torsoD*.85);if(mode==='frog')headR*=1.15;
  }else if(mode==='biped'||mode==='bird'){
    // 直立：霊長類は段階が進むほどまっすぐ立つ。鳥は少し前かがみ。
    const stage=form.primate??0;
    P.upright=mode==='bird'?1.18:form.primate?.75+stage*.13:1.45;
    legLen=.62*legScale*(mode==='bird'?.95:form.primate?.72+stage*.08:1);
    torsoW=mode==='bird'?.35*bw:.36*bw;torsoH=.38*bh;torsoD=.55*bd;P.ride=legLen+.12;
    headPos.set(0,.28+(L.neck??0)*.35,mode==='bird'?.5:.42);
  }else if(mode==='dino'){
    legLen=.7*legScale;P.ride=legLen+.15;P.upright=.32;torsoD=.8*bd;headPos.set(0,.35,.75);headR*=1.15;
  }else if(mode==='fish'){P.ride=.32*bh+.05;P.drop=.05;torsoW=.25*bw;torsoH=.43*bh;torsoD=.9*bd;headPos.set(0,.035,.6*bd);headR=.25*(L.head??1);legLen=0;}
  else if(mode==='serpent'){P.ride=.14*bh;P.drop=.02;torsoW=.17*bw;torsoH=.15*bh;torsoD=.3;headPos.set(0,.05,.32);headR=.18*(L.head??1);legLen=0;}
  else if(mode==='insect'||mode==='spider'){legLen=.42*legScale;P.ride=legLen*.55+.08;P.drop=.12;torsoW=.3*bw;torsoH=.26*bh;torsoD=.4*bd;headPos.set(0,.04,.42*bd);headR=.2*(L.head??1);}
  else if(mode==='tentacle'){P.ride=.55;P.drop=.15;torsoW=.38*bw;torsoH=.5*bh;torsoD=.38*bd;headPos.set(0,0,0);legLen=0;}
  else if(mode==='blob'){P.ride=.32;P.drop=.08;torsoW=.48;torsoH=.36;torsoD=.48;headPos.set(0,.05,.3);legLen=0;}
  const upper=P.upright?new T.Group():body;P.upper=upper;
  if(P.upright){upper.rotation.x=-P.upright;upper.position.set(0,mode==='dino'?.05:.3,-.04);body.add(upper);}

  // ---- 胴体 ----
  if(mode==='serpent'){
    // ヘビ：頭から後ろへ連なる節。歩くと左右にくねる。
    P.torso=s(body,coat,0,0,0,torsoW,torsoH,torsoD);
    let parent:T.Object3D=body;
    for(let i=0;i<7;i++){
      const seg=new T.Group();seg.position.z=i?-.34:-.22;parent.add(seg);
      const k=1-i*.09;
      s(seg,i%2&&L.marks==='stripes'?accent:coat,0,0,-.18,torsoW*k,torsoH*k,.24);
      if(L.marks==='spots'&&i%2===0)s(seg,accent,0,torsoH*k*.7,-.18,torsoW*.5,.04,.1,simple);
      P.segments.push(seg);parent=seg;
    }
    if(L.shell==='spiral'){const sh=s(body,shell,0,.3,-.25,.32,.32,.2,detailed?sphere:simple);sh.rotation.z=.3;s(body,trim,.09,.33,-.25,.2,.2,.21);}
  }else if(mode==='tentacle'){
    P.torso=s(body,coat,0,.1,0,torsoW,torsoH,torsoD);
    if(L.crest)s(body,trim,0,.55,0,.32,.08,.2,simple);
    const count=L.tentacles??8;
    for(let i=0;i<count;i++){
      const a=i/count*Math.PI*2, t=new T.Group();t.position.set(Math.cos(a)*torsoW*.6,-torsoH*.55,Math.sin(a)*torsoD*.6);body.add(t);
      s(t,trim,0,-.22,0,.05,.26,.05);s(t,trim,0,-.48,0,.035,.18,.035);
      P.tentacles.push(t);
    }
  }else if(mode==='blob'){
    P.torso=s(body,coat,0,0,0,torsoW,torsoH,torsoD);
    s(body,trim,0,.12,.05,torsoW*.55,torsoH*.4,torsoD*.55);
  }else if(mode==='insect'||mode==='spider'){
    // 胸と腹：腹は胸の後ろに。
    P.torso=s(body,coat,0,0,0,torsoW,torsoH,torsoD*.7);
    const abdomen=s(body,L.marks==='stripes'?accent:coat,0,mode==='spider'?.08:.02,-torsoD*1.1,torsoW*(mode==='spider'?1.35:1.1),torsoH*(mode==='spider'?1.35:1.05),torsoD*(mode==='spider'?1:1.15));
    if(L.marks==='stripes')for(let i=0;i<3;i++)s(body,coat,0,.02,-torsoD*(.75+i*.3),torsoW*1.12,torsoH*1.05,.05);
    if(L.marks==='spots')for(let i=0;i<4;i++)s(body,accent,(i%2?-1:1)*torsoW*.5,torsoH*.85,-torsoD*(.8+Math.floor(i/2)*.45),.07,.03,.07,simple);
    if(L.shell==='beetle')s(body,shell,0,torsoH*.4,-torsoD*.75,torsoW*1.2,torsoH*1.05,torsoD*1.35);
    if(L.shell==='plates')for(let i=0;i<5;i++)s(body,shell,0,torsoH*.55,torsoD*.3-i*torsoD*.4,torsoW*1.1,torsoH*.75,.16);
    if(L.shell==='dome')s(body,shell,0,torsoH*.35,-torsoD*.3,torsoW*1.4,torsoH,torsoD*1.4);
    if(L.tail==='sting'){
      const sting=new T.Group();sting.position.set(0,.1,-torsoD*1.9);body.add(sting);
      if(mode==='spider'){for(let i=0;i<4;i++)s(sting,coat,0,i*.13,-i*.08+.05*i*i*.5,.07,.07,.09);s(sting,dark,0,.55,.08,.035,.12,.035,cone);}
      else s(sting,dark,0,0,-.08,.035,.12,.035,cone).rotation.x=-Math.PI/2;
      P.tail=sting;
    }
    if(L.tail==='long')s(body,coat,0,0,-torsoD*2,.06,.06,.6);
    void abdomen;
  }else{
    P.torso=s(upper,coat,0,0,0,torsoW,torsoH,torsoD);
    // お腹の明るい部分。
    s(upper,trim,0,-.13*bh,.22*bd,torsoW*.84,torsoH*.7,torsoD*.72);
    if(L.marks==='stripes')for(let i=0;i<4;i++){const band=s(upper,accent,0,.02,torsoD*(.45-i*.3),torsoW*1.02,torsoH*1.02,.045);band.visible=detailed||i%2===0;}
    if(L.marks==='spots')for(let i=0;i<6;i++)for(const side of [-1,1]){
      const spot=s(upper,accent,side*torsoW*(.82-(i%3)*.08),torsoH*(.5-(i%2)*.2),torsoD*(.5-i*.18),.065,.05,.08,simple);
      spot.visible=g.pattern>.1+i*.1||!!L.marks;
    }
    // 人間への系統の服。
    if(L.clothes==='pelt')s(upper,accent,0,-torsoH*.45,0,torsoW*1.05,torsoH*.42,torsoD*1.05);
    if(L.clothes==='tunic')s(upper,accent,0,-torsoH*.1,0,torsoW*1.07,torsoH*.85,torsoD*1.07);
    if(L.clothes==='robe'){s(upper,accent,0,-torsoH*.05,0,torsoW*1.08,torsoH*.95,torsoD*1.08);s(upper,amber,0,-torsoH*.35,0,torsoW*1.1,.035,torsoD*1.1);}
    if(L.hump)s(upper,coat,0,torsoH*.85,-.05,torsoW*.55,torsoH*.6,torsoD*.45);
    if(L.shell==='dome'){s(upper,shell,0,torsoH*.35,0,torsoW*1.25,torsoH*1.05,torsoD*1.25);s(upper,trim,0,-torsoH*.4,0,torsoW*1.2,.05,torsoD*1.2);}
    if(L.shell==='spines')for(let i=0;i<(detailed?9:4);i++){const sp=s(upper,shell,((i%3)-1)*torsoW*.45,torsoH*.85,torsoD*(.5-Math.floor(i/3)*.4),.05,.22,.05,cone);sp.rotation.x=-.4;}
    if(L.shell==='plates')for(let i=0;i<5;i++){const pl=s(upper,mode==='lizard'?accent:shell,0,torsoH*1.05,torsoD*(.55-i*.3),.03,.2+(i===2?.08:0),.16,simple);pl.rotation.x=.1;}
    if(L.mane)s(upper,shell,0,torsoH*.4,torsoD*.75,torsoW*1.25,torsoH*1.3,torsoD*.55,detailed?sphere:simple);
  }
  // ---- 首と頭 ----
  const head=P.head;head.position.copy(headPos);upper.add(head);
  if((L.neck??0)>.2&&(mode==='quad'||mode==='bird')){
    const n=L.neck!;
    const neck=s(upper,coat,0,.2+n*.25,.38+n*.1,mode==='bird'?.1:.18,.2+n*.35,mode==='bird'?.1:.16);neck.rotation.x=.3;
  }
  if(mode!=='tentacle'&&mode!=='serpent'){
    const face=mode==='biped'&&form.primate?skin:coat;
    s(head,face,0,.04,.06,headR,headR,mode==='fish'?.31:headR*1.05);
    if(mode==='biped'&&form.primate&&L.hair)s(head,form.primate>=4?dark:coat,0,.13,-.02,headR*1.07,headR*.8,headR*1.07);
    if(mode==='biped'&&form.primate&&(form.primate??0)<=2)s(head,coat,0,.06,-.02,headR*1.12,headR*1.05,headR*1.05);
  }else if(mode==='serpent'){s(head,coat,0,.02,.02,headR*1.05,headR*.75,headR*1.3);}
  // リーダーの羽飾り：頭の鉢巻きと、立てた羽。ふだんは隠しておく。
  if(detailed){
    const crown=new T.Group();crown.visible=false;head.add(crown);
    const band=new T.MeshStandardMaterial({color:0xc0392b,roughness:.6}), plume=new T.MeshStandardMaterial({color:0xf3d36a,roughness:.5});
    shape(crown,band,0,headR*.55,0,headR*1.04,headR*.16,headR*1.04);
    for(const k of [-1,0,1]){const f=shape(crown,plume,k*headR*.25,headR*1.05,-headR*.55,.035,headR*.75,.06,cone);f.rotation.x=-.35;f.rotation.z=-k*.25;}
    P.crown=crown;
  }
  // 鼻先・くちばし。
  const snout=L.snout??0;
  if(L.beak){
    const len=L.beak==='long'?.45:L.beak==='flat'?.26:.3;
    const bill=s(head,amber,0,.03,headR+len*.35,L.beak==='flat'?.13:.09,len,L.beak==='flat'?.05:.09,cone);bill.rotation.x=Math.PI/2+(L.beak==='hook'?.35:0);
  }else if(snout>0&&(mode==='quad'||mode==='lizard'||mode==='dino'||mode==='biped')){
    const len=.12+snout*.32;
    s(head,mode==='biped'?skin:trim,0,-.06,headR*.75+len*.4,headR*.62,headR*.45,len);
    s(head,dark,0,-.02,headR*.75+len*.85,.07,.045,.035);
  }
  if(L.horns==='trunk'){const tr=s(head,coat,0,-.18,headR+.12,.09,.42,.09,stick);tr.rotation.x=.5;}
  // 角。
  const hornLen=.4+g.horns*.3;
  if(L.horns==='antler')for(const side of [-1,1]){
    const beam=s(head,ivory,side*.2,.3,0,.047,(.5+g.horns*.18)*.9,.047,stick);beam.rotation.z=-side*.36;
    const branch=s(head,ivory,side*.3,.43,.09,.034,.3,.034,stick);branch.rotation.x=.68;branch.rotation.z=-side*.54;
  }
  if(L.horns==='twin')for(const side of [-1,1]){const h=s(head,ivory,side*headR*.65,headR*.75,.05,.06,hornLen*.45,.06,cone);h.rotation.z=-side*.5;h.rotation.x=.3;}
  if(L.horns==='curl')for(const side of [-1,1])s(head,ivory,side*headR*.8,headR*.4,-.02,.1,.16,.14);
  if(L.horns==='nose'){const h=s(head,ivory,0,headR*.2,headR+snout*.3,.08,hornLen*.5,.08,cone);h.rotation.x=.35;}
  if(L.horns==='unicorn'){const h=s(head,mode==='insect'?shell:ivory,0,headR*(mode==='insect'?.3:.85),headR*(mode==='insect'?.9:.4),.05,hornLen*(mode==='insect'?.8:.75),.05,cone);h.rotation.x=mode==='insect'?-.6:.45;}
  if(L.horns==='tusk')for(const side of [-1,1]){const t=s(head,ivory,side*.12,-.12,headR+.15,.03,.14,.03,cone);t.rotation.x=-.6;}
  if(L.horns==='mandible')for(const side of [-1,1]){const m=s(head,shell,side*.1,0,headR+.18,.04,.3,.05,cone);m.rotation.x=Math.PI/2;m.rotation.z=side*.5;}
  if(L.horns==='antenna'||((mode==='insect'||mode==='spider')&&L.horns!=='mandible'&&L.horns!=='unicorn'&&mode!=='spider'))for(const side of [-1,1]){
    const an=s(head,dark,side*headR*.45,headR*.8,headR*.4,.02,.35+g.horns*.12,.02,stick);an.rotation.x=.55;an.rotation.z=-side*.45;
  }
  if(L.crest){const c=s(head,mode==='lizard'||mode==='fish'?trim:accent,0,headR*.95,-headR*.25,.04,headR*.6,headR*.7,simple);if(form.name==='トリケラトプス'){c.scale.set(headR*1.3,headR*1.1,.05);c.position.set(0,headR*.5,-headR*.6);c.rotation.x=-.5;}}
  if(L.whiskers&&detailed)for(const side of [-1,1])for(const k of [-1,1]){const w=s(head,dark,side*.14,-.06+k*.03,headR+.08,.006,.006,.22,stick);w.rotation.y=side*.5;}
  // 目。
  const eyes=P.eyes;
  if(detailed&&mode!=='blob'||mode==='blob'){
    const count=mode==='spider'?4:g.eyes;
    for(let i=0;i<count;i++){
      const side=i%2?-1:1, top=i>1;
      const big=mode==='frog'||form.name==='フクロウ'?1.6:1;
      const x=side*headR*(top?.5:mode==='fish'?.92:.62), y=mode==='frog'?headR*.8:top?headR*.65:headR*.38, z=mode==='fish'?.17:headR*.85;
      const sz=(.035+g.eyeSize*.03)*big*(mode==='insect'||mode==='spider'?.8:1)*(form.name==='モグラ'?.3:1);
      const loose=mode==='blob'||mode==='tentacle';
      const eye=shape(loose?body:head,dark,loose?side*torsoW*.4:x,loose?torsoH*.25+(mode==='tentacle'?.1:0):y,loose?torsoD*.93:z,sz,sz*1.2,sz*.7);
      eye.rotation.y=side*(mode==='fish'?1.1:.45);
      if(detailed){const gl=new T.Group();eye.add(gl);shape(gl,glint,-.16,.28,.85,.25,.22,.12);}
      eyes.push(eye);
    }
  }
  // 耳。
  const ears=L.ears??'none';
  if(ears!=='none')for(const side of [-1,1]){
    const ear=new T.Group();head.add(ear);ear.position.set(side*headR*.75,headR*.75,0);
    const len=ears==='long'?.28+g.ears*.15:ears==='fan'?.3:ears==='round'?.09+g.ears*.03:.14+g.ears*.06;
    if(ears==='fan'){s(ear,coat,side*.18,-.1,-.05,.05,len,len*.9);ear.position.y=headR*.3;}
    else if(ears==='round'){s(ear,coat,0,len*.4,0,.1,len,.06);}
    else{s(ear,coat,0,len*.55,0,ears==='long'?.08:.1,len,.06);s(ear,trim,0,len*.62,.04,.05,len*.55,.025);}
    P.ears.push(ear);
  }
  // ---- 脚 ----
  const legW=.09*(L.legWidth??1)*(mode==='insect'||mode==='spider'?.38:mode==='bird'?.6:1);
  const limb=mode==='bird'?amber:mode==='insect'||mode==='spider'?shell:coat;
  const legCount=mode==='fish'||mode==='serpent'||mode==='tentacle'||mode==='blob'?0:g.legs;
  for(let i=0;i<legCount;i++){
    const side=i%2?-1:1, row=Math.floor(i/2), rows=Math.max(1,legCount/2);
    const hip=new T.Group();body.add(hip);
    let splay=0;
    if(legCount===2){hip.position.set(side*(mode==='bird'?.14:.19),-.05,mode==='dino'?-.1:-.06);}
    else if(mode==='insect'||mode==='spider'){hip.position.set(side*torsoW*.8,-.02,torsoD*.45-row*(torsoD*1.1/(rows-1||1)));splay=side*(mode==='spider'?1.15:1.0);}
    else if(mode==='lizard'||mode==='frog'){hip.position.set(side*torsoW*.85,-.02,(row===0?1:-1)*torsoD*.55);splay=side*.9;}
    else hip.position.set(side*torsoW*.68,-.13,torsoD*.62-row*(torsoD*1.24/(rows-1||1)));
    const splayer=new T.Group();splayer.rotation.z=splay;hip.add(splayer);
    const hind=mode==='frog'&&row>0;
    const len=legLen*(hind?1.6:1);
    s(splayer,limb,0,-len*.22,0,legW*(hind?1.6:1),len*.36,legW*1.15*(hind?1.6:1));
    const knee=new T.Group();knee.position.y=-len*.5;splayer.add(knee);
    if(mode==='insect'||mode==='spider'){knee.rotation.z=-splay*1.6;}
    if(mode==='biped'&&form.primate&&(L.clothes==='tunic'||L.clothes==='robe'))s(splayer,accent,0,-len*.08,0,legW*1.15,len*.18,legW*1.3);
    s(knee,limb,0,-len*.18,0,legW*.7,len*.32,legW*.78);
    const foot=mode==='bird'?amber:mode==='quad'&&(form.look.horns==='antler'||form.name==='ウマ'||form.name==='シマウマ')?dark:mode==='biped'&&form.primate&&form.primate>=4?wood:trim;
    if(mode!=='insect'&&mode!=='spider')s(knee,foot,0,-len*.4,.06,legW*.85,.07,mode==='bird'?.2:.13);
    P.legs.push({hip,knee,splay});
  }
  // ---- 腕 ----
  if(g.arms&&(mode==='biped'||mode==='dino')){
    for(const side of [-1,1]){
      const shoulder=new T.Group();
      const ape=(form.primate??0)>0&&(form.primate??0)<=2;
      shoulder.position.set(side*(torsoW+.02),mode==='dino'?.2:.62,mode==='dino'?.45:.14);body.add(shoulder);
      const len=mode==='dino'?.4:ape?1.25:1;
      s(shoulder,L.clothes&&L.clothes!=='pelt'?accent:coat,0,-.2*len,0,.09,.24*len,.1);
      s(shoulder,mode==='biped'&&form.primate?skin:trim,0,-.44*len,.02,.08,.08,.09);
      if(side===1&&mode==='biped'){
        P.tool=shape(shoulder,wood,0,-.48,.16,.03,.42,.03,stick);P.tool.rotation.x=Math.PI/2.4;P.tool.visible=false;
        P.tip=shape(P.tool,stoneTip,0,.55,0,2.4,.2,2.4,cone);P.tip.visible=false;
      }
      P.arms.push(shoulder);
    }
  }
  if(mode==='dino'&&!g.arms)for(const side of [-1,1]){const a=s(upper,coat,side*torsoW*.7,-.05,torsoD*.7,.04,.12,.04);a.rotation.x=.8;}
  // はさみ（カニ・サソリ）、鎌（カマキリ）。
  if(L.claws&&(mode==='spider'||mode==='insect'))for(const side of [-1,1]){
    const arm=new T.Group();arm.position.set(side*torsoW*.6,.02,torsoD*.6);body.add(arm);
    s(arm,limb,side*.06,0,.14,.04,.04,.16);
    if(mode==='spider'){s(arm,shell,side*.08,0,.34,.1,.07,.13);s(arm,shell,side*.12,0,.45,.04,.04,.09);}
    else{const blade=s(arm,coat,side*.03,.12,.3,.03,.18,.03);blade.rotation.x=-.6;}
    P.arms.push(arm);
  }
  // ---- 翼 ----
  if(form.wings||(g.wings??0)>.5){
    const style=L.wingStyle??(mode==='bird'?'feather':'membrane');
    for(const side of [-1,1]){
      const root=new T.Group();
      if(mode==='bird'||mode==='biped'){root.position.set(side*torsoW*.75,torsoH*.55,-.02);upper.add(root);}
      else{root.position.set(side*torsoW*.6,torsoH*.75,mode==='insect'?-torsoD*.2:0);body.add(root);}
      const span=(style==='butterfly'?.55:style==='insect'?.5:.5)+(g.wings??.6)*.45;
      if(style==='feather')s(root,mode==='bird'?shell:trim,side*span*.45,0,-.05,span*.5,.035,.28+(g.wings??.6)*.12,detailed?sphere:simple);
      else if(style==='membrane'){s(root,shell,side*span*.5,0,0,span*.5,.02,.3,simple);s(root,dark,side*span*.5,.02,.12,span*.48,.015,.02,stick).rotation.z=Math.PI/2;}
      else if(style==='insect'){const w=s(root,membrane,side*span*.45,.02,-.1,span*.45,span*.14,1,plane);w.rotation.x=-Math.PI/2;}
      else{const w=s(root,accent,side*span*.5,.02,0,span*.5,span*.42,1,plane);w.rotation.x=-Math.PI/2;const w2=s(root,coat,side*span*.38,.03,-.25,span*.32,span*.28,1,plane);w2.rotation.x=-Math.PI/2;}
      P.wings.push({root,side,flat:style==='insect'||style==='butterfly'});
    }
  }
  // ---- ヒレ ----
  if(form.fins||g.fins){
    if(mode==='fish'||mode==='serpent'){
      for(const side of [-1,1]){const fin=s(upper,trim,side*torsoW,-.07,.08,.045,.12+g.aquatic*.12,.22,simple);fin.rotation.z=side*.5;P.fins.push(fin);}
      if(L.crest||mode==='fish')s(upper,trim,0,torsoH*.95,-.1,.04,.22,.3,simple);
    }else if(mode!=='tentacle'&&mode!=='spider'){
      for(const side of [-1,1]){const fin=s(upper,trim,side*torsoW,-.07,.02,.04,.12,.2,simple);fin.rotation.z=side*.5;P.fins.push(fin);}
    }
  }
  // ---- 尾 ----
  const tail=P.tail;
  if(!tail.parent){
    upper.add(tail);
    const tailZ=mode==='bird'?-.39:-torsoD*.82;
    tail.position.set(0,mode==='bird'?-.1:.02,tailZ);
    const t=L.tail??'none', len=.3+g.tail*.4;
    if(t==='fish'||(mode==='fish'&&t!=='fan'&&t!=='curl'&&t!=='thin'&&t!=='short')){
      s(tail,coat,0,0,-.12,.09,.1,.2);
      for(const side of [-1,1]){const lobe=s(tail,trim,0,side*.15,-.32-g.tail*.12,.045,.24,.22,simple);lobe.rotation.x=side*-.45;}
    }else if(t==='fan'){
      if(mode==='fish'){for(const side of [-1,1]){const lobe=s(tail,trim,0,side*.18,-.3,.03,.32,.3,simple);lobe.rotation.x=side*-.6;}}
      else{const fan=s(tail,form.name==='クジャク'?accent:shell,0,form.name==='クジャク'?.35:-.05,-.25,form.name==='クジャク'?.6:.18,form.name==='クジャク'?.55:.06,.32+g.tail*.1,simple);fan.rotation.x=form.name==='クジャク'?-1.1:-.3;}
    }else if(t==='thin')s(tail,coat,0,.1,-len*.5,.04,.04,len*.6).rotation.x=.3;
    else if(t==='tuft'){s(tail,coat,0,.12,-len*.45,.045,.045,len*.55).rotation.x=.25;s(tail,shell,0,.2,-len*.95,.09,.09,.13);}
    else if(t==='bushy'){const b=s(tail,coat,0,.12,-len*.5,.15,.15,len*.6);b.rotation.x=.4;s(tail,trim,0,.18,-len*.98,.11,.11,.14);}
    else if(t==='short')s(tail,trim,0,.07,-.08,.1,.1,.12);
    else if(t==='long'){for(let i=0;i<4;i++)s(tail,coat,0,-i*.02,-.15-i*.22,torsoW*(.6-i*.13),torsoH*(.55-i*.12),.18);}
    else if(t==='club'){for(let i=0;i<3;i++)s(tail,coat,0,0,-.15-i*.22,torsoW*(.55-i*.13),torsoH*(.5-i*.12),.18);s(tail,shell,0,0,-.85,.16,.13,.16,simple);}
    else if(t==='curl'){for(let i=0;i<5;i++){const a=i*.7;s(tail,coat,0,.12+Math.sin(a)*.22*(i/5),-.15-Math.cos(a)*.2*(i/4),.05,.05,.09);}}
    else if(t==='sting')s(tail,dark,0,0,-.1,.035,.12,.035,cone).rotation.x=-Math.PI/2;
  }
  // 光る生き物（ホタル・アンコウなど）：光る点。
  if(g.glow>.75&&mode!=='blob')s(mode==='fish'?head:body,glint,0,mode==='fish'?headR+.15:torsoH*.4,mode==='fish'?headR*.6:-torsoD*1.2,.07,.07,.07,simple);
  return P;
}

export function creatureView(c:Pick<Creature,'genes'|'age'|'id'|'moving'|'action'|'sick'|'provisions'>){
  const g=c.genes, root=new T.Group();
  root.scale.setScalar(bodySize(g)*growth(c));
  const form=archetype(g.form)??legacyForm(g);
  const L=form.look;
  // 色：型の毛色に、個体の色相の遺伝子を少し混ぜる（同じ型でも個体ごとに少しずつ違う）。
  const inherited=new T.Color().setHSL(g.hue,.5,.4+g.fur*.15);
  const base=new T.Color(L.color).lerp(inherited,form.primate?.04:.12);
  const coat=new T.MeshStandardMaterial({color:base,roughness:form.mode==='blob'||form.family==='mollusk'?.25:.72,
    transparent:form.mode==='blob'||form.name==='クラゲ',opacity:form.mode==='blob'||form.name==='クラゲ'?.78:1});
  const trim=new T.MeshStandardMaterial({color:base.clone().lerp(new T.Color(0xffdea5),.42),roughness:.78,transparent:coat.transparent,opacity:coat.opacity});
  const shell=new T.MeshStandardMaterial({color:base.clone().multiplyScalar(.62),roughness:.56,flatShading:true});
  const accent=new T.MeshStandardMaterial({color:new T.Color(L.accent??base.clone().lerp(new T.Color(0xffffff),.5).getHex()).lerp(inherited,.1),roughness:.7});
  const skin=new T.MeshStandardMaterial({color:new T.Color(form.primate&&form.primate>=3?new T.Color().setHSL(.07,.42,.32+g.hue*.35):base.clone().lerp(new T.Color(0xe9c9a5),.55)),roughness:.75});
  if(g.glow>.6){coat.emissive.copy(base).multiplyScalar((g.glow-.6)*.6);}
  const mats={coat,trim,shell,accent,skin};
  const P=assemble(form,g,mats,true);
  root.add(P.body);
  const basket=form.primate&&form.primate>=3&&P.arms[0]?new T.Group():undefined;
  if(basket){
    basket.position.set(0,-.45,.16);
    shape(basket,wood,0,0,0,.15,.08,.14,simple);
    shape(basket,amber,-.04,.06,.025,.06,.05,.06,simple);
    shape(basket,amber,.05,.07,-.03,.06,.07,.06,simple);
    basket.visible=false;
    P.arms[0].add(basket);
  }
  // 遠景：同じ組み立てを粗い形で作り、材質ごとにまとめて描画回数を減らす。
  const lite=assemble(form,g,mats,false);
  const distant=new T.Group();distant.add(lite.body);root.add(distant);
  const baked=bakeTree(distant);
  let sleeping=0, presence=0, motion=0, lowered=0, swim=0, fly=0, party=0;
  const healthy=coat.color.clone(), pale=new T.Color(0x9a9a8e);
  let shownSick=0, shownGlow=-1;
  const mode=form.mode, crawl=mode==='serpent'||mode==='fish'||mode==='tentacle'||mode==='blob';
  /** leaving が真のあいだは静かに小さくなって消える（死の描写を穏やかにするため）。戻り値は表示が残っているか。 */
  function update(t:number,lod:boolean,leaving=false,swimming=false,holding=false,flying=false,armed=false,leader=false){
    if(P.crown)P.crown.visible=leader;
    const carrying=basket!==undefined&&(c.provisions?.amount??0)>.02;
    if(basket)basket.visible=carrying;
    if(P.tool){P.tool.visible=holding;P.tool.scale.y=armed?.62:.42;if(P.tip)P.tip.visible=armed;}
    const ill=c.sick??0;
    if(Math.abs(ill-shownSick)>.02){shownSick=ill;coat.color.copy(healthy).lerp(pale,ill*.7);}
    if(Math.abs(nightGlow-shownGlow)>.01){shownGlow=nightGlow;coat.emissive.copy(coat.color).multiplyScalar(nightGlow*.32+Math.max(0,g.glow-.6)*.6);trim.emissive.copy(trim.color).multiplyScalar(nightGlow*.26);}
    presence+=((leaving?0:1)-presence)*(leaving?.045:.08);
    root.scale.setScalar(bodySize(g)*growth(c)*Math.max(.001,presence));
    P.body.visible=!lod;distant.visible=lod;
    motion+=((c.moving?1:0)-motion)*(c.moving?.18:.06);
    const sleep=c.action==='sleep'&&!c.moving;
    sleeping+=(Number(sleep)-sleeping)*.12;
    const fighting=c.action==='contest';
    const pace=(c.action==='hunt'||c.action==='flee'||fighting?11:7)*(mode==='insect'||mode==='spider'?1.6:1);
    const gait=t*pace+c.id;
    swim+=((swimming||mode==='fish'&&swimming?1:0)-swim)*.1;
    const bob=mode==='blob'?Math.abs(Math.sin(gait*.7))*.12*motion:mode==='tentacle'?Math.sin(t*2+c.id)*.06:Math.abs(Math.sin(gait))*.075*motion*(crawl?0:1);
    P.body.position.y=(P.ride-sleeping*P.drop+Math.sin(t*2+c.id)*.02+bob)*(1-swim)+swim*(Math.sin(t*2.4+c.id)*.03-.05+(mode==='fish'||mode==='tentacle'?.05:0));
    if(mode==='blob'){const sq=1+Math.sin(gait*.7)*.12*motion+Math.sin(t*3+c.id)*.03;P.torso.scale.set(.48/Math.sqrt(sq),.36*sq,.48/Math.sqrt(sq));}
    P.fins.forEach((fin,i)=>fin.rotation.x=Math.sin(t*(4+swim*5)+i*Math.PI)*.35);
    party+=((c.action==='celebrate'?1:0)-party)*.08;
    if(party>.01){P.body.position.y+=Math.abs(Math.sin(t*6+c.id))*.12*party;P.body.rotation.z=Math.sin(t*2.5+c.id)*.12*party;}else P.body.rotation.z=0;
    distant.position.y=P.body.position.y;
    fly+=((flying?1:0)-fly)*.1;
    P.wings.forEach(({root:w,side,flat})=>{
      const beat=Math.sin(t*(flat?28:14)+c.id);
      w.rotation.z=side*(flat?(-(1-fly)*.15+fly*beat*.6):(-(1-fly)*1.15+fly*beat*.75));
    });
    lowered+=(Number(!c.moving&&(c.action==='eat'||c.action==='drink'||c.action==='gather'||c.action==='pantry'))-lowered)*.08;
    P.head.rotation.x=(P.upright?P.upright*.85:0)+(fighting?.22+.18*Math.sin(t*12):0)+lowered*.48+(.04+lowered*.09)*Math.sin(t*5+c.id);
    P.tail.rotation.y=Math.sin(t*(mode==='fish'?7:c.action==='play'||c.action==='court'?9:3)+c.id)*(mode==='fish'?.53:.31);
    // ヘビのくねり、触手のゆらぎ。
    P.segments.forEach((seg,i)=>seg.rotation.y=Math.sin(gait*.9-i*.9)*(.18+.25*motion)*(1-sleeping*.7));
    P.tentacles.forEach((tt,i)=>{tt.rotation.x=Math.sin(t*2.6+i*1.3+c.id)*.35;tt.rotation.z=Math.cos(t*2.1+i)*.25;});
    P.ears.forEach((ear,i)=>ear.rotation.z=(i?1:-1)*(.26+Math.sin(t*3+c.id+i)*.09+sleeping*.41));
    P.eyes.forEach(eye=>eye.visible=!sleep&&(t+c.id*.71)%4.3> .11);
    P.legs.forEach(({hip,knee},i)=>{
      const many=P.legs.length>4;
      const wave=Math.sin(gait+(many?i*1.3:(i%2+Math.floor(i/2))*Math.PI))*motion;
      hip.scale.setScalar(1-swim*.92);
      hip.rotation.x=wave*(many?.4:.58)*(1-swim*.5)*(1-fly)+fly*-.7+(P.legs.length===2?.2:i<2?-.87:.82)*sleeping*(many?.3:1);
      if(!many)knee.rotation.x=Math.max(0,-wave)*.48+sleeping*.85;
    });
    P.arms.forEach((arm,i)=>{arm.rotation.x=Math.sin(gait+(i?0:Math.PI))*.5*motion+lowered*-.9+sleeping*-.3-party*(2.2+Math.sin(t*6+i)*.4);});
    if(carrying)P.arms[0].rotation.x=-.8+Math.sin(gait)*.08*motion;
    return presence>.02;
  }
  return {root,update,dispose(){baked.forEach(geometry=>geometry.dispose());coat.dispose();trim.dispose();shell.dispose();accent.dispose();skin.dispose();}};
}

/** 遠景用：入れ子の部品をすべて、材質ごとに1つの形へまとめる。 */
function bakeTree(group:T.Group){
  group.updateMatrixWorld(true);
  const inverse=new T.Matrix4().copy(group.matrixWorld).invert();
  const batches=new Map<T.Material,T.BufferGeometry[]>();
  group.traverse(part=>{
    if(!(part instanceof T.Mesh))return;
    const geometry=part.geometry.index?part.geometry.toNonIndexed():part.geometry.clone();
    // 円（翼の膜）など法線・UV の構成が違う形も、位置と法線だけにそろえてまとめる。
    for(const name of Object.keys(geometry.attributes))if(name!=='position'&&name!=='normal')geometry.deleteAttribute(name);
    geometry.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse,part.matrixWorld));
    const material=part.material as T.Material;
    const batch=batches.get(material);
    if(batch)batch.push(geometry);else batches.set(material,[geometry]);
  });
  group.clear();
  return Array.from(batches,([material,parts])=>{
    const geometry=mergeGeometries(parts)??parts[0];
    parts.forEach(part=>{if(part!==geometry)part.dispose();});
    group.add(new T.Mesh(geometry,material));
    return geometry;
  });
}
