// One coordinate system and a single material mask from the lake to bedrock.
const DEPTH=7560, STRIDE=240, CELL=6;
const chambers=[
  [372,1225,'roots'], [1113,1970,'adit'], [477,2715,'crystal'],
  [907,3780,'roots'], [265,4480,'adit'], [1165,5240,'crystal'],
  [693,6245,'adit'], [348,7270,'crystal']
];
const aquifers=[
  [566,907],[843,1520],[260,2180],[1077,2480],[780,3100],
  [306,3510],[1173,4195],[626,4810],[297,5470],[980,5890],[368,6550],[900,7020]
];
const reefs=[
  [[653,1032],[785,953],[861,965],[925,1111],[841,1244],[697,1178]],
  [[281,1496],[480,1404],[606,1470],[537,1583],[381,1672],[244,1624]],
  [[706,1804],[822,1758],[878,1877],[805,2017],[659,1998],[629,1907]],
  [[496,2228],[660,2267],[752,2455],[694,2539],[511,2425],[425,2320]],
  [[1047,2750],[1150,2691],[1376,2782],[1277,2908],[1060,2932],[949,2860]],
  [[74,3041],[276,2924],[432,3101],[383,3213],[157,3178]],
  [[718,3436],[935,3320],[1165,3461],[1086,3572],[858,3518]],
  [[238,3850],[382,3751],[514,3832],[559,4050],[447,4134],[330,4020]],
  [[765,4277],[824,4151],[966,4389],[873,4561],[732,4481]],
  [[110,4761],[280,4632],[428,4724],[388,4831],[184,4870]],
  [[472,5173],[598,5005],[824,5114],[857,5262],[650,5327]],
  [[891,5532],[1139,5456],[1362,5594],[1130,5708],[1001,5697]],
  [[156,5883],[367,5728],[483,5831],[451,6030],[214,6117]],
  [[945,6219],[1168,6106],[1298,6192],[1163,6366],[982,6464]],
  [[161,6809],[368,6753],[603,6814],[632,6957],[431,7009],[209,6972]],
  [[1056,7207],[1280,7088],[1380,7217],[1296,7366],[1118,7369]]
];
const seams=[
  [464,399,.25],[679,492,.41],[884,605,.45],
  [282,619,.86],[497,770,.28],[1025,941,-.42],[313,995,-.52],[592,1086,1.21],
  [186,1370,-.4],[673,1388,.35],[1113,1332,.87],[945,1665,.72],[590,1730,-.58],
  [251,1845,.49],[515,1991,.72],[941,2080,.36],[1255,2229,-.85],[366,2322,.76],
  [235,2522,-.19],[842,2583,.87],[1190,2619,-.18],[700,2810,.54],[359,2856,-.41],
  [581,3027,.91],[990,3124,-.4],[240,3321,-.7],[644,3354,.81],[1269,3525,1.28],
  [578,3673,.45],[243,3693,-.65],[1070,3911,-.7],[743,3995,.71],[635,4178,.01],
  [1027,4258,-.9],[373,4273,-.37],[544,4501,-.48],[1060,4589,.89],[867,4756,-.12],
  [384,4975,.51],[1194,4864,-.4],[991,5065,1.27],[258,5161,-.37],[502,5411,-.67],
  [858,5425,.36],[236,5649,.48],[659,5704,.7],[865,6001,-.23],[1266,5900,.94],
  [505,6160,.75],[197,6352,.98],[827,6490,-.67],[1190,6610,.48],[570,6658,-.38],
  [900,6810,.17],[1201,6965,-.64],[291,7103,.52],[739,7156,-.38],[918,7294,.4],
  [565,7393,.77],[733,7420,-.3],[216,7428,.69]
];
const solid=new Uint8Array(STRIDE*DEPTH/CELL), hard=new Uint8Array(solid.length);
const keyAt=(x,y)=>(x/CELL|0)+(y/CELL|0)*STRIDE;
const cols=['#17152419','#23524358','#25436668','#31285861','#073b4261','#49312461','#39235d52','#471e256f','#0e1f4869'];
const terrainTiles=new Map();
let natural=[];
function prepareReefs(){
  hard.fill(0);
  for(const p of reefs){
    const path=new Path2D();
    for(const [x,y] of p)path.lineTo(x,y);
    path.closePath();
    p.top=Math.min(...p.map(v=>v[1]));p.bottom=Math.max(...p.map(v=>v[1]));
    for(let j=p.top/6|0;j<=p.bottom/6;j++)for(let i=0;i<240;i++){
      if(land.isPointInPath(path,6*i+3,6*j+3))hard[j*240+i]=1;
    }
  }
}
function paintReefs(a,y0){
  for(const p of reefs){
    if(p.top>y0+H||p.bottom<y0)continue;
    const rnd=seeded(p.top);
    const path=new Path2D();for(const [x,y] of p)path.lineTo(x,y);path.closePath();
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
function paintCut({rims,cave},x,y,r){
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
}
function carve(x,y,r,record=true){
  let cut=false;
  for(let j=Math.max(45,(y-r)/6|0);j<=Math.min(DEPTH/6-4,(y+r)/6|0);j++){
    const dy=j*6+3-y,rr=r*r-dy*dy;if(rr<0)continue;
    const dx=Math.sqrt(rr);
    for(let i=Math.max(4,Math.ceil((x-dx-3)/6));i<=Math.min(234,(x+dx-3)/6|0);i++){
      const k=j*240+i;
      if(solid[k]&&!hard[k]){solid[k]=0;cut=true}
    }
  }
  if(!cut)return false;

  (record?log:natural).push([x,y,r]);
  if(record)for(const [i,tile] of terrainTiles){
    if(y+r+18>=i*H&&y-r-18<=(i+1)*H)paintCut(tile,x,y,r);
  }
  return true;
}
function rebuildGround(saved){
  terrainTiles.clear();solid.fill(1);natural=[];
  for(let y=275;y<=325;y+=10)carve(220,y,43,false);
  for(let x=220;x<=330;x+=10)carve(x,323+(x-220)*.155,45,false);
  for(let x=1020;x<=1110;x+=10)carve(x,687+(x-1020)*.08,47,false);
  for(let x=1150;x<1350;x+=25)carve(x,702,97,false);
  for(const [x,y] of chambers)for(let i=-65;i<=65;i+=10)carve(x+i,y,100,false);
  for(const [x,y] of aquifers)for(let i=-51;i<=51;i+=17)carve(x+i,y+sin(i*.036)*5,68-Math.abs(i)*.17,false);
  const cuts=log;log=[];
  for(const [x,y,r] of cuts)carve(x,y,r);
  lastStamp=null;rerouting=0;
  water.setSluice(tray);water.restore(saved);
  wakeLakes();
}
// The aquifer is undisturbed before the first approach. Activate it well
// outside the camera so water can already be moving when its wall breaks.
function wakeLakes(){
  for(let i=0;i<aquifers.length;i++){
    if(awake[i])continue;
    const [x,y]=aquifers[i];
    if(y>Math.max(cameraY+H+95,rig.y+450))continue;
    awake[i]=true;
    water.fillPocket(x-120,y-8,x+120,y+74);
  }
}
// Cache only visible slices of the mine. All physics stays in world space.
function paintStone(g,i){
  if(!i)return;
  const top=i*H;
  // Offset and overlap strata to keep the rock continuous across cache edges.
  function stratum(n){
    g.save();
    const zoom=1+(n*13%5)*.075;
    g.translate(0,n*H);
    if(n%3===2){g.translate(W,0);g.scale(-1,1)}
    g.drawImage(slate,-W*(zoom-1)*.5,0,W*zoom,H+136);
    g.restore();
  }
  stratum(i);g.save();
  g.globalCompositeOperation='destination-in';
  g.fillStyle=fade(g,top,top+126,'#0000','#000');g.fillRect(0,top,W,H);
  g.globalCompositeOperation='destination-over';
  if(i>1)stratum(i-1);
  else{g.translate(0,2*H);g.scale(1,-1);g.drawImage(land.canvas,0,0)}
  g.restore();
  g.fillStyle=fade(g,top,top+H,cols[i-1],cols[i]);g.fillRect(0,top,W,H);
  g.fillStyle=i>1?'#03091a58':fade(g,top,top+126,'#03091a00','#03091a58');
  g.fillRect(0,top,W,H);
}
function tileAt(i){
  if(terrainTiles.has(i))return terrainTiles.get(i);
  const top=i*H,tile={rims:surface(),cave:surface(),rocks:surface()};
  for(const c of Object.values(tile)){
    c.translate(0,-top);c.beginPath();c.rect(0,269,W,DEPTH-269);c.clip();
  }
  paintStone(tile.rims,i);paintReefs(tile.rocks,top);
  for(const cuts of [natural,log])for(const p of cuts){
    if(p[1]+p[2]+18>=top&&p[1]-p[2]-18<=top+H)paintCut(tile,...p);
  }
  terrainTiles.set(i,tile);
  return tile;
}
function drawTerrain(g){
  const first=Math.floor(cameraY/H),last=Math.min(DEPTH/H-1,Math.floor((cameraY+H)/H));
  for(const i of terrainTiles.keys())if(i<first-1||i>last+1)terrainTiles.delete(i);
  for(let i=first;i<=last;i++){
    const top=i*H;
    if(i===0)g.drawImage(land.canvas,0,0);
    const {rims,cave,rocks}=tileAt(i);
    g.drawImage(rims.canvas,0,top);g.drawImage(cave.canvas,0,top);g.drawImage(rocks.canvas,0,top);
  }
  for(const [x,y,kind] of chambers)if(y>cameraY-118&&y<cameraY+H+118)drawGrotto(g,x,y,time,kind);
  if(cameraY+H>DEPTH-95){
    g.fillStyle=fade(g,DEPTH-95,DEPTH,'#02061000','#020610d9');g.fillRect(0,DEPTH-95,W,95);
  }
}
