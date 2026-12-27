// Sluice v29.1.0 – a hillside you can cut into a gold wash.
'use strict';
const $ = id => document.getElementById(id);
const canvas=$('game'), ctx=canvas.getContext('2d',{alpha:false});
const panel=$('panel'), audio=makeSluiceAudio();
const W=1440, H=840, TAU=Math.PI*2, STEP=1/100;
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const {sin,cos,atan2,hypot,random}=Math;
const keyAt=(x,y)=>(x/6|0)+(y/6|0)*240;
const pan=x=>(x-720)/720;
const maps=[
  {name:'First Light',goal:6,tip:'Follow three seams down to the sluice.',
    veins:[[464,399,.25],[679,492,.41],[884,605,.45]],walls:[]},
  {name:'Split Rock',goal:8,tip:'Cut above the black rock or take the low road.',
    veins:[[437,418,.45],[653,342,-.16],[621,637,.26],[881,553,.58]],
    walls:[[[505,475],[562,427],[683,413],[763,463],[731,521],[664,558],[552,544]]]},
  {name:'The Undertow',goal:10,tip:'Break into the flooded cavern from below.',
    veins:[[377,465,.94],[511,618,.14],[687,488,-.49],[879,400,.13],[913,554,.9]],
    walls:[[[436,270],[535,261],[606,339],[577,471],[532,518],[470,473],[442,388]],
        [[671,605],[730,555],[803,547],[849,650],[819,716],[712,740],[650,708]]]},
  {name:'High Water',goal:9,tip:'Ease the gate or dive for gold that gets away.',
    veins:[[440,409,.35],[606,511,.45],[775,564,-.22],[930,460,-.18]],
    walls:[[[506,270],[647,258],[789,325],[759,425],[661,451],[601,419],[564,345]]]}
];
const solid=new Uint8Array(240*140), hard=new Uint8Array(solid.length);
const water=mineWater(solid,(x,y,u,v)=>spray(x,y,2,'spray',u*.4,-v*.27));
const storeKey='sluice.pass2.best';
let best=maps.map(()=>0);
try{const saved=JSON.parse(localStorage.getItem(storeKey));best=best.map((_,i)=>clamp(+saved?.[i]||0,0,maps[i].veins.length*3))}catch{}
let lift=0,pressure=0,level=0, rig, ore, score, log, undoStack, route, effects, mode, gate, pulse, time=0;
let lastStamp,rerouting,rockSound,shake,blocked,toastTime,muted=false,ready=false;
let pointer=null,keys=new Set(),keyTrip=false,pointed=false;
const ridge=new Image(),slate=new Image();
ridge.src='../assets/sluice/ridge.png';
slate.src='../assets/sluice/slate.png';

function surface(){
  const c=document.createElement('canvas'); c.width=W;c.height=H;
  return c.getContext('2d');
}
const land=surface(), rims=surface(), cave=surface(), outcrops=surface();
function seeded(n){
  let s=n|0;
  return ()=>((s=(Math.imul(1664525,s)+1013904223)>>>0)/4294967296);
}
function polygon(g,pts,fill,stroke,width=1){
  g.beginPath();
  for(const [x,y] of pts)g.lineTo(x,y);
  g.closePath();
  if(fill){g.fillStyle=fill;g.fill()}
  if(stroke){g.lineWidth=width;g.strokeStyle=stroke;g.stroke()}
}
function line(g,x,y,X,Y,c,w=1){
  g.strokeStyle=c;g.lineWidth=w;g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke();
}
function disc(g,x,y,r,c){
  g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,TAU);g.fill();
}
function glow(g,x,y,r,c){
  const f=g.createRadialGradient(x,y,0,x,y,r);
  f.addColorStop(0,c);f.addColorStop(1,'rgba(255,159,46,0)');
  g.fillStyle=f;g.fillRect(x-r,y-r,r*2,r*2);
}
function fade(g,y1,y2,...colors){
  const f=g.createLinearGradient(0,y1,0,y2);
  colors.forEach((c,i)=>f.addColorStop(i/(colors.length-1),c));
  return f;
}
function makeLand(){
  const g=land,rnd=seeded(179);
  g.drawImage(ridge,0,225,ridge.width,415,0,0,W,217);
  g.save();g.beginPath();g.moveTo(0,H);
  for(let x=0;x<W+8;x+=8)g.lineTo(x,207+sin(x*.021)*3+rnd()*6);
  g.lineTo(W,H);g.clip();
  g.drawImage(slate,0,201,W,H-201);
  g.fillStyle=fade(g,202,H,'#88441655','#17182619','#04091144','#070a13a1');
  g.fillRect(0,201,W,H);
  for(let i=0;i<900;i++){
    const x=rnd()*W,y=204+sin(x*.021)*3+rnd()**2*25;
    line(g,x,y,x+5+rnd()*15,y-rnd()*3,['#be702c8a','#e8a24670','#76412cbf','#281b1bbb'][i%4],1+rnd()*5);
  }
  g.restore();
  if(level){
    g.fillStyle=level===3?fade(g,0,420,'#0a3f6aa3','#0e667a76','#09616f4f','#1e454b38'):
                level===1?fade(g,0,390,'#9b294865','#ff701247','#ab473725','#21142935'):
                           fade(g,0,500,'#0a1131dd','#142950b2','#21244880','#19264753');
    g.fillRect(0,0,W,H);
    if(level===2){
      for(let i=0;i<102;i++)disc(g,rnd()*W,rnd()*90,rnd()*1.3,'#faefd5a6');
      glow(g,451,111,70,'#f7eac158');disc(g,451,111,28,'#fff2cb');
      for(const [x,y] of [[671,179],[810,177],[961,164],[1018,158]]){
        glow(g,x,y,28,'#ff950989');
        for(let i=-1;i<2;i++){g.fillStyle='#ffbf46';g.fillRect(x+6*i-2,y-4,4,8)}
      }
    }
  }
  // Ragged granite bank around the lake.
  const bank=[[0,271],[98,267],[166,280],[286,280],[310,260],[350,256],[370,235],[399,234],[419,208],[441,194],[433,145]];
  polygon(g,[[0,166],...bank,[430,170]],'#342937');
  polygon(g,[[380,213],[431,143],[445,145],[468,185],[486,197],[501,211],[486,224],[409,242]],'#322728');
  for(let i=0;i<310;i++){
    const x=429+rnd()*62;
    const y=146+(x-429)*1.08+rnd()*38;
    line(g,x,y,x+6+rnd()*10,y-3,['#7c5236','#513933','#413234','#221f23'][i%4],2+rnd()*5);
  }
  for(let j=1;j<bank.length;j++){
    const [x,y]=bank[j], [X,Y]=bank[j-1];
    for(let i=0;i<15;i++){
      const u=rnd(),cx=x+(X-x)*u+rnd()*12,cy=y+(Y-y)*u+rnd()*13;
      polygon(g,[[cx-12,cy],[cx,cy-7],[cx+10,cy],[cx-2,cy+8]],['#523831','#6f4830','#38272a','#926639'][i%4]);
    }
  }
  for(let j=0;j<6;j++){
    const y=140+j*11;
    polygon(g,[[421,y],[449,y+1],[452,y+10],[420,y+10]],'#a55d2a','#2e2020',2);
    line(g,424,y+2,446,y+3,'#fac675',1.5);
    line(g,425,y+7,438,y+6,'#713b21',1.5);
    disc(g,444,y+5,2.3,'#362222');
  }
  for(const x of [424,446]){
    line(g,x,134,x,207,'#21181a',9);
    line(g,x-1,134,x-1,205,'#9e5228',5);
    line(g,x-2,134,x-2,202,'#ffca79',1.5);
    disc(g,x,145,1.7,'#301d20');
  }
  hard.fill(0);
  const a=outcrops;a.clearRect(0,0,W,H);
  for(const p of maps[level].walls){
    const path=new Path2D();for(const [x,y] of p)path.lineTo(x,y);path.closePath();
    for(let j=0;j<140;j++)for(let i=0;i<240;i++)if(a.isPointInPath(path,6*i+3,6*j+3))hard[j*240+i]=1;
    a.save();a.lineJoin='round';
    polygon(a,p,'#0d121e','#201819',13);
    polygon(a,p,null,'#a1a9b7',3);
    const cx=p.reduce((s,v)=>s+v[0],0)/p.length,cy=p.reduce((s,v)=>s+v[1],0)/p.length;
    let core=p.map(([x,y])=>[x+(cx-x)*(.16+rnd()*.27),y+(cy-y)*(.13+rnd()*.29)]);
    for(let i=0;i<p.length;i++){
      const j=(i+1)%p.length;
      polygon(a,[p[i],p[j],core[j],core[i]],['#556077','#293447','#131927','#0f1320','#222f42'][i%5],'#090d17',1.5);
      polygon(a,[core[i],core[j],[cx+10,cy+7]],['#141c2b','#1f2637','#0e1323'][i%3]);
    }
    a.clip(path);
    for(let i=0;i<190;i++){
      let x=cx+rnd()*310-155,y=cy+rnd()*260-130,d=rnd()**2*33;
      line(a,x,y,x+d,y-d*.42,i%2?'#bedafa24':'#10142871',.5+rnd()*3);
    }
    a.restore();
  }
}
// A cut is a circle in the same coordinate system as the mask. Separate
// rim and interior layers keep the borders continuous when routes overlap.
function carve(x,y,r,record=true){
  let cut=false;
  for(let j=Math.max(45,(y-r)/6|0);j<=Math.min(134,(y+r)/6|0);j++){
    const dy=j*6+3-y,rr=r*r-dy*dy;if(rr<0)continue;
    const dx=Math.sqrt(rr);
    for(let i=Math.max(4,Math.ceil((x-dx-3)/6));i<=Math.min(234,(x+dx-3)/6|0);i++){
      const k=j*240+i;
      if(solid[k]&&!hard[k]){solid[k]=0;cut=true}
    }
  }
  if(!cut)return false;
  if(record)log.push([x,y,r]);
  const rnd=seeded(10243*x+473*y),shape=[];
  for(let i=0;i<19;i++){
    const a=i*TAU/19,h=(r+6+rnd()*6);
    shape.push([x+cos(a)*h,y+sin(a)*h]);
  }
  polygon(rims,shape,'#53352a','#291e20',4);
  for(let i=0;i<shape.length;i++){
    const [xx,yy]=shape[i],[X,Y]=shape[(i+1)%shape.length];
    const v=yy>y?'#b56b34':'#845139';
    line(rims,xx,yy,X,Y,v,1+rnd()*3);
    line(rims,xx,yy,xx+(x-xx)*.25,yy+(y-yy)*.25,'#352121',1+rnd()*3);
    disc(rims,xx+rnd()*6,yy+rnd()*6,rnd()*2.5,v);
  }
  disc(cave,x,y,r+1,'#10141d');
  for(let i=0;i<16;i++){
    const a=rnd()*TAU,xx=x+cos(a)*r,yy=y+sin(a)*r;
    line(cave,xx-2,yy+1,xx+3,yy-1,i%2?'#292129':'#39282a',rnd()*3+1);
  }
  return true;
}
function restoreMine(saved){
  solid.fill(1);
  for(const c of [rims,cave]){
    c.clearRect(0,0,W,H);c.save();c.beginPath();c.rect(0,269,W,571);c.clip();
  }
  for(let y=275;y<=325;y+=10)carve(220,y,43,false);
  for(let x=220;x<=330;x+=10)carve(x,323+(x-220)*.155,45,false);
  for(let x=1020;x<=1110;x+=10)carve(x,687-lift+(x-1020)*.08,47,false);
  for(let x=1150;x<1350;x+=25)carve(x,702-lift,97,false);
  if(lift){
    for(let x=1040;x<=1325;x+=19)carve(x,700+sin(x*.044)*6,91,false);
  }
  if(level===2){
    for(const [x,y,r] of [[804,385,53],[843,374,77],[890,358,82],[945,361,69],[977,377,46]])carve(x,y,r,false);
  }
  for(const [x,y,r] of log)carve(x,y,r,false);
  for(const c of [rims,cave])c.restore();
  lastStamp=null;water.restore(saved,lift);rerouting=0;
  if(!saved&&level===2)water.fillPocket(748,339,1028,462);
}
function vein(x,y,angle){
  for(const [i,u,v] of [[0,-25,7],[1,0,-10],[2,25,5]]){
    const xx=x+cos(angle)*u-sin(angle)*v, yy=y+sin(angle)*u+cos(angle)*v;
    ore.push({x:xx,y:yy,u:0,v:0,angle:angle+(i-1)*.78,scale:[.91,1.18,1][i],loose:false,wet:0,arrival:0,caught:false});
  }
}
function cancelSteering(){
  keys.clear();keyTrip=false;pointer=null;
}
function startClaim(i){
  level=i;lift=level===3?222:0;pressure=0;score=0;mode=gate=0;rockSound=shake=blocked=pulse=toastTime=0;
  pointed=false;route=[];log=[];effects=[];undoStack=[];ore=[];
  cancelSteering();$('toast').classList.remove('show');
  rig={x:330,y:340,angle:.4,speed:0,cut:0,jet:0,wet:false};
  for(const p of maps[i].veins)vein(...p);
  makeLand();restoreMine();
  $('mapNo').textContent='Claim 0'+(i+1);
  $('mapName').textContent=maps[i].name;
  $('stars').innerHTML=ore.map(()=>'<i></i>').join('');
  updateUI();
}
function checkpoint(){
  undoStack.push({rig:{...rig},length:log.length,ore:ore.map(q=>({...q})),score,gate,mode,pressure,water:water.snapshot()});
  if(undoStack.length>25)undoStack.shift();
  $('undo').disabled=false;
}
function undo(){
  const s=undoStack.pop();if(!s)return;
  cancelSteering();route=[];log.length=s.length;rig=s.rig;ore=s.ore;gate=s.gate;mode=s.mode;score=s.score;pressure=s.pressure;
  effects=[];shake=pulse=blocked=0;restoreMine(s.water);
  audio.event('reset');updateUI();toast('Cut undone');
}
function toggleGate(v=1){
  mode=mode===v?0:v;
  audio.event('gate',-.6);updateUI();
}
function toast(s){
  $('toast').textContent=s;$('toast').classList.add('show');toastTime=2;
}
function spray(x,y,n,kind,u=0,v=-60){
  const spark=kind==='spark',speed=spark?280:kind==='spray'?80:150;
  for(let i=0;i<n&&effects.length<360;i++){
    const life=.17+random()*(spark?.6:.27);
    effects.push({x,y,kind,u:u+speed*(random()-.5)*1.7,v:v-random()*speed,size:1.1+random()*(kind==='rock'?4:2),life,ttl:life});
  }
}
function steer(dt){
  const held=(a,b)=>Number(keys.has(a)||keys.has(b));
  let u=held('ArrowRight','KeyD')-held('ArrowLeft','KeyA'),v=held('ArrowDown','KeyS')-held('ArrowUp','KeyW');
  const manual=!!(u||v);
  if(manual){
    if(!keyTrip){checkpoint();keyTrip=true;route=[];pointer=null}
  }else{
    keyTrip=false;
    while(route.length&&hypot(route[0].x-rig.x,route[0].y-rig.y)<3)route.shift();
    if(route.length){u=route[0].x-rig.x;v=route[0].y-rig.y}
  }
  const d=hypot(u,v);
  rig.cut=Math.max(0,rig.cut-dt);rig.jet=Math.max(0,rig.jet-dt*3.8);
  rig.speed*=.88;
  if(!d)return;
  u/=d;v/=d;
  const a=atan2(v,u);
  rig.angle+=atan2(sin(a-rig.angle),cos(a-rig.angle))*.33;
  const digging=solid[keyAt(rig.x+u*47,rig.y+v*47)];
  const speed=digging?181:325;
  const step=Math.min(manual?Infinity:d,speed*dt);
  let x=clamp(rig.x+step*u,65,lift&&rig.y>=632?1374:1058),y=clamp(rig.y+step*v,310,754);
  if(lift&&x>1058&&y<632)y=632;
  function againstWall(x,y){
    for(let i=0;i<16;i++)if(hard[keyAt(x+cos(i*TAU/16)*37,y+sin(i*TAU/16)*37)])return true;
    return false;
  }
  if(againstWall(x,y)){
    if(blocked<=0){
      audio.event('empty',pan(x));toast('Solid granite. Cut around the black rock.');
      spray(x+u*34,y+v*34,11,'spark');shake=2.2;
    }
    blocked=1.6;
    if(!manual){route=[];pointer=null;return}
    if(!againstWall(rig.x,y))x=rig.x;
    else if(!againstWall(x,rig.y))y=rig.y;
    else return;
  }
  rig.speed=hypot(x-rig.x,y-rig.y)/dt;
  rig.x=x;rig.y=y;
  rig.jet=clamp(.14+(1-v)*.31+(v<-.3?.32:0),0,1);
  if(lastStamp&&hypot(x-lastStamp.x,y-lastStamp.y)<4)return;
  lastStamp={x,y};
  if((!lift||x<1060)&&carve(x,y,43)){
    rig.cut=.075;
    if(!rerouting)rerouting=.04;
    if(rockSound<=0){audio.event('rock',pan(x),.7);rockSound=.087+random()*.09}
    spray(x+u*41,y+v*41,4,'rock',-u*95,-v*110);
    if(random()<.37)spray(x+u*41,y+v*41,2,'spark',-u*105,-v*75);
  }
}
function collect(q){
  q.caught=true;score++;pulse=1;
  const goal=maps[level].goal;
  const win=score===goal||score===ore.length;
  audio.event(win?'win':'gold',.62);
  spray(q.x,q.y,win?54:15,'spark',0,win?-110:-60);
  if(win){shake=2.3;$('toast').classList.remove('show')}
  if(score>best[level]){
    best[level]=score;
    try{localStorage.setItem(storeKey,JSON.stringify(best))}catch{}
  }
  updateUI();
}
// In High Water the tray can flood. A missed piece is still physical cargo
// in the lower pool, recoverable by driving down and carrying it to the lip.
function carried(){
  return ore.filter(q=>q.cargo).length;
}
function rescue(q,dt){
  q.spill+=dt;
  let t=q.spill;
  if(t<.46){
    const f=t/.46;
    q.x=1074+f*292;
    q.y=q.startY+(556-q.startY)*f-59*sin(f*Math.PI);
  }else if(t<.92){
    const f=(t-.46)/.46;
    q.x=1366+31*f;
    q.y=556+154*f*f;
  }else{
    if(!q.splashed){
      q.splashed=true;audio.event('splash',.83);spray(1382,701,18,'spray',-95,-82);
    }
    const f=Math.min(1,(t-.92)/1.16);
    q.x=1397+(q.beach-1397)*(1-(1-f)**2);
    q.y=710+42*Math.min(1,f*3)+sin(time*2+q.beach)*3;
    if(hypot(q.x-rig.x,q.y-rig.y)<64){
      q.cargo=true;q.spill=0;spray(q.x,q.y,14,'spark');audio.event('pickup',pan(q.x));
    }
  }
  if(t<2.12)q.angle+=dt*10;
}
function moveGold(q,dt){
  if(q.caught)return;
  if(q.cargo){
    if(hypot(rig.x-1054,rig.y-475)<67){
      q.cargo=false;q.startY=rig.y;q.arrival=.001;q.slot=1101+ore.indexOf(q)%10*25;
    }
    return;
  }
  if(q.spill){rescue(q,dt);return}
  if(lift&&q.loose&&q.x>979&&q.y>694&&!q.arrival){
    q.beach=clamp(q.x,1004,1360);q.spill=2.13;q.splashed=true;
    return;
  }
  if(q.arrival){
    q.arrival+=dt;
    const f=Math.min(1,q.arrival/.4);
    q.x=1074+f*(q.slot-1074);q.y=q.startY+(746-lift+(q.slot-1080)*.13-q.startY)*f*f-26*sin(f*Math.PI);
    q.angle+=dt*10;
    if(f===1)collect(q);
    return;
  }
  if(!q.loose){
    if(solid[keyAt(q.x,q.y)])return;
    q.loose=true;q.kick=.36;
    q.u=30+random()*36;q.v=-90;
    spray(q.x,q.y,11,'spark');audio.event('free',pan(q.x));shake=1.1;
  }
  // An extra pass with the nose of the drill can rescue a stranded piece.
  if((q.kick-=dt)<=0&&rig.speed>80){
    const nx=cos(rig.angle),ny=sin(rig.angle);
    const dx=q.x-rig.x,dy=q.y-rig.y;
    if(dx*nx+dy*ny>0&&hypot(dx-31*nx,dy-31*ny)<34){
      q.u=nx*350;q.v=ny*320-117;q.kick=.45;
      audio.event('pickup',pan(q.x),.54);spray(q.x,q.y,5,'spark');
    }
  }
  const a=water.near(q.x,q.y,22);
  q.wet=a.count?.25:Math.max(0,q.wet-dt);
  const flowing=q.wet>0&&a.distance>=0;
  const power=gate>.45?1:.23;
  q.v+=dt*915;
  if(flowing){
    // The local current entrains loose gold. Pressure can lift it up a
    // short lip once the cut forms a continuous watercourse.
    const pull=(a.count?1:.23)*(78+gate*136);
    q.u+=(a.dx*pull+a.u*.41-q.u)*dt*7;
    q.v+=(a.dy*pull*(a.dy<0?2.1:.85)+a.v*.48-22*power-q.v)*dt*8;
  }else{
    q.u+=dt*(a.u*.6-q.u)*(a.count?4:1.7);
    if(a.count)q.v+=dt*(a.v-q.v)*3;
  }
  q.u=clamp(q.u,-355,380);q.v=clamp(q.v,-300,360);
  const x=q.x+q.u*dt,y=q.y+q.v*dt;
  // Let rolling nuggets climb single-cell steps without tunnelling through ledges.
  const free=(x,y)=>!solid[keyAt(x,y)]&&!solid[keyAt(x,y+7)];
  if(free(x,q.y))q.x=x;
  else if(flowing&&free(x,q.y-6)){q.x=x;q.y-=6;q.v=Math.min(0,q.v)}
  else q.u*=-.18;
  if(free(q.x,y))q.y=y;
  else{
    if(q.v>164){audio.event('click',pan(q.x),.28);q.u+=flowing?a.dx*q.v*.29:random()*58-29}
    q.v=q.v>100?-q.v*.26:0;
    q.u*=flowing?.997:.93;
  }
  q.angle+=dt*q.u*.062;
  if(q.x>=1074&&q.y>596-lift&&q.y<830-lift){
    if(lift&&pressure>=.98){
      q.startY=q.y;q.spill=.001;
      q.beach=1046+26*ore.indexOf(q);
      audio.event('empty',.8,.65);spray(q.x,q.y,8,'spray');
      return;
    }
    q.arrival=.001;q.startY=q.y;
    const order=score+ore.filter(o=>o.arrival&&!o.caught).length-1;
    q.slot=1095+((order*3+1)%10)*25;
  }
}
function separateGold(){
  // Discrete contacts keep a pile readable even when several pieces arrive
  // on the same simulation tick. Yield against walls instead of forcing a jam.
  for(let i=0;i<ore.length;i++){
    const a=ore[i];if(!a.loose||a.arrival||a.cargo||a.spill)continue;
    for(let j=0;j<i;j++){
      const b=ore[j];if(!b.loose||b.arrival||b.cargo||b.spill)continue;
      const dx=a.x-b.x,dy=a.y-b.y;
      const rr=(a.scale+b.scale)*10.8;
      if(dx*dx+dy*dy>rr*rr)continue;
      const d=hypot(dx,dy)||.01,nx=dx/d,ny=dy/d;
      const impulse=Math.max(0,-(nx*(a.u-b.u)+ny*(a.v-b.v))*.53);
      a.u+=nx*impulse;b.u-=nx*impulse;
      a.v+=ny*impulse;b.v-=ny*impulse;
      const fix=(rr-d)*.48;
      for(const q of [a,b]){
        const push=q===a?fix:-fix,x=q.x+nx*push,y=q.y+ny*push;
        if(!solid[keyAt(x,y)]&&!solid[keyAt(x,y+7)]){q.x=x;q.y=y}
      }
    }
  }
}
function simulate(dt){
  time+=dt;rockSound-=dt;blocked-=dt;shake*=.92;pulse=Math.max(0,pulse-dt*1.6);
  if(toastTime>0&&(toastTime-=dt)<=0)$('toast').classList.remove('show');
  steer(dt);
  if(rerouting&&(rerouting-=dt)<=0){water.reroute();rerouting=0}
  gate+=clamp(mode-gate,-dt*2.1,dt*2.1);
  if(gate||water.size)water.simulate(dt,gate);
  if(lift)pressure=clamp(pressure+dt*(gate>.67?.405:-1.65),0,1);
  const wet=(lift&&rig.x>990&&rig.y>692)||water.near(rig.x,rig.y,26).count>4;
  if(wet&&!rig.wet&&rig.speed>80){audio.event('splash',pan(rig.x));spray(rig.x,rig.y,12,'spray')}
  rig.wet=wet;
  for(const q of ore)moveGold(q,dt);
  separateGold();
  if(water.flow>.4&&random()<dt*45)spray(1085,736-lift,3,'spray',69,-96);
  if(gate>.05&&random()<dt*46*gate)spray(233,359,4,'spray',75,-101);
  for(let i=effects.length-1;i>=0;i--){
    const p=effects[i];
    if((p.life-=dt)<0){effects[i]=effects[effects.length-1];effects.pop();continue}
    p.x+=p.u*dt;p.y+=p.v*dt;p.v+=dt*(p.kind==='rock'?850:540);
  }
}
function drawLake(g){
  const t=time,surface=152+gate*4;
  g.save();
  const wave=x=>surface+1.2*sin(x*.041+t*1.5)+.89*sin(x*.093-t*1.8);
  const pts=[];
  for(let x=0;x<=420;x+=4)pts.push([x,wave(x)]);
  const border=[[421,189],[408,203],[392,224],[364,226],[346,247],[303,252],[276,268],[160,268],[97,258],[0,261]];
  polygon(g,pts.concat(border),fade(g,150,268,'#6eeee3','#23afb6','#137e91','#0b5269','#113447'));
  g.clip();
  const rnd=seeded(799);
  for(let j=0;j<350;j++){
    const y=surface+rnd()**2*36, x=rnd()*460-20+sin(t+j)*5;
    const colors=['#f8f1bb6b','#0d596f40','#06587b40','#4fc9cc99'];
    line(g,x,y,x+3+rnd()*32,y+.4*sin(t*2+j),colors[j%4],rnd()*2.5);
  }
  for(let j=0;j<43;j++){
    const y=surface+rnd()**1.55*74, x=390-rnd()*53+sin(t*2+j)*9;
    line(g,x,y,x+5+rnd()*24,y+1,'#fff6be91',rnd()*2.9);
  }
  for(let i=0;i<12;i++){
    const x=rnd()*430;
    polygon(g,[[x,surface],[x+27,surface],[x-22,249],[x-32,248]],'#b7fff80b');
  }
  for(let i=0;i<155;i++){
    const y=surface+rnd()**2*115;
    const x=(rnd()*530+t*(rnd()*15+5))%530-50;
    line(g,x,y,x+2+rnd()*39,y+sin(t*2+i),i%2?'#adfff930':'#12597430',rnd()*2+1);
  }
  if(gate>.01){
    g.globalAlpha=.8*gate;
    for(let i=0;i<41;i++){
      const f=(rnd()+t*(.46+rnd()*.46))%1,dx=360*(rnd()-.5);
      const x=220+dx*(1-f*.94),y=159+f*f*114;
      line(g,x,y,x+dx*.08,y-10*f,'#adfefa9e',1.5);
    }
    g.globalAlpha=1;
  }
  g.restore();
  for(let x=0;x<420;x+=4)line(g,x,wave(x),x+4.2,wave(x+4),'#c7fff4',2.7);
  if(gate>.01){
    const h=gate*36;
    polygon(g,[[220-h,261],[220+h,261],[220+h*.91,296],[220-h*.91,296]],fade(g,260,296,'#086580','#159ea8','#159ea800'));
  }
  drawGate(g,220,267,t,gate,gate);
}
function glint(g,x,y,r){
  polygon(g,[[x-r*.78,y],[x-r*.15,y-r*.12],[x,y-r],[x+r*.15,y-r*.12],[x+r*.78,y],[x+r*.13,y+r*.13],[x,y+r],[x-r*.12,y+r*.13]],'#fffce0');
}
function drawGold(g,q,i){
  if(q.caught||q.cargo)return;
  g.save();g.translate(q.x,q.y);
  g.rotate(q.angle);const s=q.scale*(q.loose?.87:1);g.scale(s,s);
  if(!q.loose){
    const rnd=seeded(i+58);
    for(let j=0;j<15;j++){
      const a=rnd()*TAU,b=12+rnd()*29,u=b*cos(a),v=b*sin(a);
      line(g,u,v,u+1+rnd()*5,v-3,j%3?'#cc792d':'#ffce4f',.7+rnd()*3);
    }
  }
  glow(g,0,0,44,'#ff980898');
  g.lineJoin='round';
  polygon(g,[[-15,2],[-10,-9],[2,-13],[12,-8],[15,4],[8,11],[-5,12]],'#b65909','#401e12',3.8);
  polygon(g,[[-14,1],[-9,-9],[1,-12],[11,-7],[12,0],[4,8],[-6,8]],'#ffbe0a','#fff561',1.6);
  polygon(g,[[-14,1],[-9,-9],[1,-12],[4,-9],[-5,-4],[-7,0]],'#fffbc2');
  polygon(g,[[-7,0],[-5,-4],[5,-9],[9,-3],[2,3]],'#ffe849');
  polygon(g,[[12,-5],[15,4],[6,10],[1,7],[8,2]],'#e88303');
  polygon(g,[[-12,3],[-4,5],[3,4],[1,7],[-5,9]],'#ff9515');
  g.restore();
  const shimmer=Math.max(0,sin(time*2.5+i*2.3))**12;
  if(shimmer>.015)glint(g,q.x-7,q.y-9,shimmer*17);
}
function drawEffects(g){
  for(const p of effects){
    g.globalAlpha=Math.min(1,p.life*6);
    const r=p.size*p.life/p.ttl;
    if(p.kind==='rock'){
      polygon(g,[[p.x-r,p.y],[p.x,p.y-r],[p.x+r,p.y+2],[p.x,p.y+r]],'#b47242','#452531',1);
    }else{
      line(g,p.x,p.y,p.x-p.u*.02,p.y-p.v*.02,p.kind==='spark'?'#ffdb66':'#bafef8',r+.4);
    }
  }
  g.globalAlpha=1;
}
function drawAir(g){
  for(let i=0;i<5;i++){
    const x=(time*19+295+i*33)%1730-135,y=69+sin(time*.55+i*.74)*14-i*4;
    const f=sin(time*7+i*2)*3;
    line(g,x-7,y-f,x,y+1,'#43322fba',1.7);line(g,x,y+1,x+6,y-f,'#43322fba',1.7);
  }
  for(let i=0;i<65;i++){
    const x=(i*389+time*(4+i%5))%W,y=214+i*97%610+sin(time*.6+i*67)*11;
    disc(g,x,y,.7+(i%3)*.49,'rgba(255,192,108,'+(.26+.22*sin(time*2+i))+')');
  }
}
function drawGuide(g){
  g.save();g.lineCap='round';g.lineJoin='round';
  if(route.length){
    g.strokeStyle='#ffe2a7';g.lineWidth=2.6;g.setLineDash([5,11]);g.lineDashOffset=-time*25;
    g.beginPath();g.moveTo(rig.x,rig.y);for(const p of route)g.lineTo(p.x,p.y);g.stroke();
    const p=route[route.length-1];
    g.setLineDash([]);g.beginPath();g.arc(p.x,p.y,12+sin(time*6)*2,0,TAU);g.stroke();
    disc(g,p.x,p.y,3,'#fff1b4');
  }else if(level===0&&!pointed&&!log.length){
    for(let i=0;i<3;i++){
      const x=392+i*13,y=366+i*5;
      g.globalAlpha=.55+.39*sin(time*4-i);
      line(g,x-4,y-8,x+1,y,'#fff2ca',3);
      line(g,x+1,y,x-8,y+3,'#fff2ca',3);
    }
  }
  g.restore();
}
function drawPool(g){
  const t=time;
  const pts=[];
  for(let x=952;x<=1412;x+=5)pts.push([x,694+sin(x*.05+t*2)*2+sin(x*.13-t*4)]);
  pts.push([1401,751],[1377,777],[1316,789],[1050,789],[999,775],[971,749]);
  g.save();
  polygon(g,pts,fade(g,690,794,'#49d6d2','#0d8fa2','#0e526c','#0c344f'));
  g.clip();
  for(let i=0;i<143;i++){
    const x=1428-((t*(14+i%41)+i*169)%510),y=697+Math.pow(i*53%143/143,2)*85;
    line(g,x,y,x-9-i%21,y+sin(t*2+i),i%4?'#b0f9ea3c':'#00547074',1.4);
  }
  g.restore();
  for(let i=0;i<pts.length-6;i++)line(g,...pts[i],...pts[i+1],'#b4fff7',2.3);
  if(water.flow>.1){
    const shine=water.flow;
    g.save();g.globalAlpha=shine;
    polygon(g,[[1364,613],[1388,614],[1399,694],[1374,700]],fade(g,618,698,'#0f627c','#159db9','#6becfa'));
    for(let i=0;i<30;i++){
      const y=(t*410+i*39)%86+613, x=1365+(y-613)*.15+i%21;
      line(g,x,y,x+1,y+10,i%3?'#4ddaec':'#defff5',1.9);
      const v=sin(i*81+t*7);
      disc(g,1380+sin(i*3.72+t)*32,694-v*10,1.2+i%3,'#c9f8f9');
    }
    g.restore();
  }
  if(score===ore.length)return;
  const red=pressure>=.98,hot=pressure>.45;
  const tone=red?'#ff7350':hot?'#ffc661':'#82e2d8';
  const title=red?'OVERFLOW':hot?'EASE THE GATE':'TRAY PRESSURE';
  g.save();g.translate(1234,305);
  g.fillStyle='#0b151cec';g.fillRect(-116,-18,232,57);
  line(g,-115,-18,115,-18,tone,3);
  g.font='700 19px Commit, monospace';g.fillStyle=tone;g.textAlign='center';
  g.fillText(title,0,7);
  for(let i=0;i<20;i++){
    g.fillStyle=i<pressure*20?tone:'#36404a';
    g.fillRect(-99+i*10,18,8,9);
  }
  g.restore();
}
function draw(){
  const g=ctx;
  g.save();g.scale(canvas.width/W,canvas.height/H);
  if(shake>.1&&!reduceMotion)g.translate((random()-.5)*shake,(random()-.5)*shake);
  g.drawImage(land.canvas,0,0);g.drawImage(rims.canvas,0,0);g.drawImage(cave.canvas,0,0);
  g.drawImage(outcrops.canvas,0,0);
  drawAir(g);drawLake(g);
  if(water.size)water.draw(g);
  if(lift)drawPool(g);
  g.save();g.translate(0,-lift);
  drawCatcher(g,1080,738,time,score,pulse,water.flow);
  if(water.flow>.04){
    g.save();g.globalAlpha=water.flow;
    const width=9+gate*12;
    polygon(g,[[1343,781],[1360,778],[1371,781],[1382,798],[1388,842],[1387-width,842],[1373-width,805],[1366-width,789]],fade(g,777,845,'#91ece4','#1da7bc','#0f627c'));
    for(let i=0;i<32;i++){
      const s=(time*3+.618*i)%1;
      const x=1351+(i%6)*.17*width+19*(s-s*s*.4),y=781+s*s*67;
      line(g,x,y,x+4*(1-s),y+14*s,i%3?'#41e5ee':'#fffde7',1.3);
    }
    g.restore();
  }
  g.restore();
  drawGuide(g);
  g.save();g.translate(rig.x,rig.y);g.rotate(rig.angle);
  const light=g.createLinearGradient(21,0,128,0);
  light.addColorStop(0,'#ffda7180');light.addColorStop(1,'#ffbb4210');
  polygon(g,[[21,-5],[121,-36],[132,2],[121,32],[21,5]],light);
  glow(g,33,0,76,'#ffad4285');g.restore();
  drawRig(g,rig.x,rig.y,rig.angle,rig.jet,rig.cut>0,time,rig.speed,rig.wet);
  for(let i=0;i<ore.length;i++)drawGold(g,ore[i],i);
  if(lift&&carried()){
    const load=carried();
    const side=cos(rig.angle)<0?1:-1;
    for(let i=0;i<load;i++){
      const x=rig.x+side*(19+(i%4)*5),y=rig.y-14-Math.floor(i/4)*6;
      disc(g,x,y,5,'#773508');disc(g,x,y-1,3.8,'#ffc52c');disc(g,x-1,y-2,1.8,'#fff6ad');
    }
    const a=.5+.5*sin(time*5);
    glow(g,1057,485,44,'rgba(255,191,54,'+(.32+.4*a)+')');
    glint(g,1057,485,12+6*a);
  }
  drawEffects(g);g.restore();
}
function updateUI(){
  const goal=maps[level].goal, won=score>=goal, full=score===ore.length;
  $('scorelabel').textContent=won?'Gold caught':'Gold target';
  $('score').textContent=score;$('quota').textContent='/ '+(won?ore.length:goal);
  for(const [i,el] of [...$('stars').children].entries())el.className=(i<score?'on ':'')+(i>=goal?'extra':'');
  $('next').hidden=!won;
  if(won){
    $('victory').textContent=full?'Clean sweep!':'Target reached';
    $('bonus').textContent=full?'Every nugget caught':(ore.length-score)+' left in the mine';
    $('advance').textContent=level===maps.length-1?'Results →':level===2?'Bonus claim →':'Next claim →';
  }
  $('gate').classList.toggle('open',mode===1);
  $('gateText').textContent=mode===1?'Close gate':mode?'Full flow':'Open gate';
  $('mode').classList.toggle('active',mode===.2);
  $('mode').setAttribute('aria-pressed',mode===.2);
  $('undo').disabled=!undoStack.length;
  updateHint();
}
function updateHint(){
  let text='Drag through the gold to the wooden sluice.';
  const loose=ore.filter(q=>q.loose).length;
  if(score===ore.length)text=lift?'All gold caught. Check your best scores.':'All gold caught. Try another claim.';
  else if(lift&&carried())text='Carrying '+carried()+'. Fly back to the glowing tray.';
  else if(lift&&ore.some(q=>q.spill))text='Dive into the pool and drive through the gold.';
  else if(lift&&mode===1)text='Switch to Trickle before the tray floods!';
  else if(lift&&mode===.2)text='Use a short burst of full flow to lift gold.';
  else if(lift&&water.linked)text='Open the gate, then ease off to Trickle.';
  else if(blocked>0)text='Steer around the black granite.';
  else if(mode===.2)text='Watch the trickle. Switch to full flow to lift gold.';
  else if(water.linked&&!mode)text=loose?'Open the gate to wash your gold.':'Cut through the gold to break it loose.';
  else if(water.linked){
    if(water.flow<.05&&gate>.1)text='Watch the wash. Dig under any stranded gold.';
    else text=loose<ore.length?'Cut a second branch to reach buried gold.':'Nudge stranded gold with the nose of the drill.';
  }
  else if(mode)text='Dig downhill to the wooden sluice on the right.';
  else if(log.length)text='Connect your cut to the wooden sluice.';
  else if(level!==0)text=maps[level].tip;
  if($('hint').textContent!==text)$('hint').textContent=text;
}
function closePanel(){
  panel.close();canvas.focus({preventScroll:true});audio.setMuted(muted);lastFrame=performance.now();
}
function menu(type){
  cancelSteering();audio.setMuted(true);
  let html='';
  if(type==='claims'||type==='results'){
    html='<small>Claims • Personal best</small><h1>'+(type==='results'?best.reduce((s,e)=>s+e,0)+' / '+maps.reduce((s,m)=>s+m.veins.length*3,0)+' gold caught':'Choose a claim')+'</h1>';
    for(const [i,m] of maps.entries()){
      html+='<button class="pick" data-map="'+i+'"><span>0'+(i+1)+' &nbsp; '+m.name+'<small>'+m.tip+'</small></span><span>'+best[i]+' / '+m.veins.length*3+'</span></button>';
    }
    html+='<p>Choose a claim to start a fresh run.</p>';
  }else if(type==='help'){
    html='<small>Field guide • v29.1.0</small><h1>Make the mine a sluice.</h1>'+
      '<p><b>Cut a channel.</b> Drag a line through the gold, or click where you want to dig. Steer with the arrow keys or WASD. Black granite blocks the drill.</p>'+
      '<p><b>Wash it out.</b> Reach the lit shed on the right. Use <span class="teal">Trickle</span> (T) to test the slope. Open the gate (Space) to carry loose gold onto the tray.</p>'+
      '<p><b>Keep digging</b> while the water runs. Nudge stranded pieces with your drill. Undo a cut with Z or retry with R.</p>'+
      (lift?'<p><b>High Water.</b> Ease off to Trickle when the gauge turns yellow. Dive to pick up lost gold and fly it back to the lit tray.</p>':'');
  }else{
    html='<small>Claim 0'+(level+1)+' • Paused</small><h1>'+maps[level].name+'</h1><p><b>'+score+' gold caught</b> &nbsp; / &nbsp; '+maps[level].goal+' needed</p>';
  }
  html+='<button class="action" id="resume">Back to the mine</button>';
  $('menuContent').innerHTML=html;
  $('resume').onclick=closePanel;
  for(const b of panel.querySelectorAll('[data-map]'))b.onclick=()=>{closePanel();startClaim(+b.dataset.map)};
  panel.showModal();
}
function mute(){
  muted=!muted;audio.setMuted(muted);
  $('waves').style.display=muted?'none':'';
  $('mute').style.display=muted?'':'none';
  $('sound').setAttribute('aria-label',muted?'Enable sound':'Mute sound');
}
function retry(){startClaim(level);audio.event('reset')}
function position(e){
  const rect=canvas.getBoundingClientRect();
  return {x:(e.clientX-rect.left)*W/rect.width,y:(e.clientY-rect.top)*H/rect.height};
}
function addWaypoint(p,force){
  let next=p.x>=1063&&p.y>=567-lift?{x:1058,y:693-lift}:{x:clamp(p.x,65,1058),y:clamp(p.y,310,754)};
  if(lift){
    const prev=route[route.length-1]||rig;
    if(p.x>1058&&p.y>600){
      if(prev.y<632)route.push({x:1046,y:664});
      next={x:clamp(p.x,1059,1374),y:clamp(p.y,640,754)};
    }else if(prev.x>1058&&next.y<632){
      route.push({x:1046,y:655});
    }
  }
  const last=route[route.length-1]||rig;
  if(force||hypot(next.x-last.x,next.y-last.y)>9)route.push(next);
}
function controls(){
  document.addEventListener('click',e=>{
    if(!panel.open&&e.target.closest('button'))canvas.focus({preventScroll:true});
  });
  document.addEventListener('pointerdown',()=>audio.unlock(),true);
  canvas.addEventListener('pointerdown',e=>{
    if(!ready||e.button!==0||pointer!==null)return;
    canvas.focus({preventScroll:true});
    const p=position(e);
    if(p.x<440&&p.y<286&&p.y>143){toggleGate();return}
    if(p.y<240)return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);cancelSteering();pointer=e.pointerId;pointed=true;
    checkpoint();route=[];addWaypoint(p,true);
  });
  canvas.addEventListener('pointermove',e=>{
    if(pointer===e.pointerId)addWaypoint(position(e),false);
    else if(e.pointerType==='mouse'){
      const p=position(e);
      canvas.style.cursor=p.x<440&&p.y<286&&p.y>143?'pointer':p.y<240?'default':'crosshair';
    }
  });
  canvas.addEventListener('pointerup',e=>{
    if(pointer!==e.pointerId)return;
    addWaypoint(position(e),false);pointer=null;
  });
  canvas.addEventListener('lostpointercapture',e=>{if(e.pointerId===pointer)pointer=null});
  $('claim').onclick=()=>menu('claims');
  $('retry').onclick=retry;$('undo').onclick=undo;
  $('gate').onclick=()=>toggleGate();$('mode').onclick=()=>toggleGate(.2);
  $('sound').onclick=mute;
  $('help').onclick=()=>menu('help');$('pause').onclick=()=>menu('pause');
  $('close').onclick=closePanel;
  $('advance').onclick=()=>level<maps.length-1?startClaim(level+1):menu('results');
  panel.oncancel=e=>{e.preventDefault();closePanel()};
  panel.addEventListener('click',e=>{if(e.target===panel)closePanel()});
  const movement=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowRight','ArrowDown']);
  window.addEventListener('keydown',e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||panel.open||!ready)return;
    if(e.code==='Space'&&e.target.matches?.('button:focus-visible'))return;
    audio.unlock();
    if(movement.has(e.code)){e.preventDefault();canvas.focus({preventScroll:true});keys.add(e.code);return}
    if(e.code==='Space')e.preventDefault();
    if(['KeyZ','KeyR','KeyM','KeyT'].includes(e.code))canvas.focus({preventScroll:true});
    if(e.repeat)return;
    switch(e.code){
      case 'KeyR':retry();break;
      case 'Space':toggleGate();break;
      case 'KeyT':toggleGate(.2);break;
      case 'KeyM':mute();break;
      case 'KeyZ':undo();break;
      case 'Slash':menu('help');break;
      case 'Escape':case 'KeyP':e.preventDefault();menu('pause');break;
    }
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));
  window.addEventListener('blur',cancelSteering);
  document.addEventListener('visibilitychange',()=>{lastFrame=performance.now();cancelSteering()});
}
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastFrame=0,bank=0;
function frame(now){
  const dt=clamp((now-lastFrame)/1000,0,.083);
  lastFrame=now;
  if(!panel.open&&!document.hidden){
    bank+=dt;
    while(bank>=STEP){simulate(STEP);bank-=STEP}
    draw();updateHint();
    audio.tick(dt,rig.cut?1:0,rig.jet,gate*.74+water.flow*.26,rig.wet,pan(rig.x));
  }
  requestAnimationFrame(frame);
}
Promise.all([ridge.decode(),slate.decode()]).then(()=>{
  startClaim(0);controls();ready=true;draw();$('loading').hidden=true;
  lastFrame=performance.now();requestAnimationFrame(frame);
}).catch(err=>{
  $('loading').textContent='The mine could not load. Reopen the full game file.';
  console.error(err);
});
