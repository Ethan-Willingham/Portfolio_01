// The winch retraces the tunnels the rig actually drove. Record a compact
// tree of positions, joining the existing track on each crossing.
let track=[],buckets=new Map(),here=0,anchor=0,flying=false,destination=0;
const depthAt=y=>Math.max(0,Math.round((y-340)/10));
const slot=(x,y)=>Math.floor(y/36)*48+Math.floor(x/36);
function indexPoint(n){
  const p=track[n],k=slot(p.x,p.y);
  if(!buckets.has(k))buckets.set(k,[]);
  buckets.get(k).push(n);
}
function reindex(){
  buckets.clear();track.forEach((p,i)=>indexPoint(i));
}
function recordStep(){
  const p=track[here];
  if(hypot(p.x-rig.x,p.y-rig.y)<18)return;
  const k=slot(rig.x,rig.y);
  for(const d of [-49,-48,-47,-1,0,1,47,48,49]){
    const matches=buckets.get(k+d);if(!matches)continue;
    for(const i of matches){
      const v=track[i];
      if(hypot(v.x-rig.x,v.y-rig.y)<16){here=i;return}
    }
  }
  track.push({x:Math.round(rig.x),y:Math.round(rig.y),parent:here});
  here=track.length-1;indexPoint(here);
}
function stopWinch(){
  if(flying){flying=false;route=[];audio.event('click')}
}
function flyTo(index){
  if(!track[index])return;
  cancelSteering();route=[];flying=false;
  if(here===index&&hypot(rig.x-track[index].x,rig.y-track[index].y)<3)return;
  if(index===0&&here>0)anchor=here;
  const up=new Set([0]),down=[];
  for(let i=here;i;i=track[i].parent)up.add(i);
  let common=index;
  while(!up.has(common)){down.push(common);common=track[common].parent}
  for(let i=here;i!==common;i=track[i].parent)route.push({...track[i],node:i});
  route.push({...track[common],node:common});
  for(let i=down.length-1;i>=0;i--){const j=down[i];route.push({...track[j],node:j})}
  flying=true;destination=index;audio.event('gate');
}
function atBay(){return hypot(rig.x-330,rig.y-340)<58}
function winch(){
  if(flying){stopWinch();return}
  if(atBay()&&anchor){flyTo(anchor);return}
  if(atBay()){toast('You are at the surface bay');return}
  flyTo(0);
}
function followCamera(dt){
  // Let the first channel and the shed stay together in the opening view.
  const target=clamp((rig.y-417)*clamp((rig.y-665)/350,0,1),0,DEPTH-H);
  if(pointer!==null&&Math.abs(pointerY-H/2)<H*.42&&rig.y>cameraY+83&&rig.y<cameraY+H-72)return;
  cameraY+=(target-cameraY)*(1-Math.exp(-dt*(flying?11:7)));
  if(Math.abs(target-cameraY)<.16)cameraY=target;
}
function survey(){
  const map=$('survey'),g=map.getContext('2d');
  const bottom=clamp(Math.max(1460,deepest+660),1460,DEPTH);
  const span=Math.min(3,Math.ceil(bottom/2650)),length=bottom/span;
  const gap=18,step=map.width/span,w=step-gap;
  const scale=Math.min(w/W,(map.height-20)/length);
  const margin=(step-W*scale)/2;
  for(let i=0;i<span;i++){
    g.save();g.translate(step*i+margin,10);
    g.fillStyle='#25363b';g.fillRect(0,0,W*scale,length*scale);
    g.beginPath();g.rect(0,0,W*scale,length*scale);g.clip();
    g.scale(scale,scale);g.translate(0,-i*length);
    g.lineCap='round';g.lineJoin='round';
    for(let y=340;y<bottom;y+=1000){
      line(g,0,y,W,y,'#304751',2/scale);
      g.fillStyle='#aac1b8';g.font='700 '+(19/scale)+'px Commit,monospace';g.fillText(depthAt(y)+' m',9/scale,y-10/scale);
    }
    for(const p of reefs)if(p.top<deepest+440)polygon(g,p,'#121c23','#566871',1.4/scale);
    for(const [x,y] of aquifers)if(y<deepest+380)disc(g,x,y,63,'#248397');
    for(const p of track){
      const v=track[p.parent];line(g,p.x,p.y,v.x,v.y,'#f6d6a1',Math.max(33,6/scale));
    }
    for(const q of ore)if(!q.caught&&!q.cargo&&q.y<deepest+380)disc(g,q.x,q.y,4/scale,'#ffb333');
    disc(g,330,340,12/scale,'#9cfff4');
    if(tray)disc(g,tray.x,tray.y,10/scale,'#9cfff4');
    disc(g,rig.x,rig.y,15/scale,'#fff6d9');disc(g,rig.x,rig.y,11/scale,'#f14620');
    g.restore();
  }
  map.onclick=e=>{
    const rect=map.getBoundingClientRect(),u=(e.clientX-rect.x)*map.width/rect.width,v=(e.clientY-rect.y)*map.height/rect.height;
    const x=((u%step)-margin)/scale,y=(v-10)/scale+length*Math.floor(u/step);
    let nearest=0,d=Infinity;
    for(let i=0;i<track.length;i++){
      const r=hypot(x-track[i].x,y-track[i].y);
      if(r<d){d=r;nearest=i}
    }
    if(d*scale>78){$('mapTip').textContent='Pick a point on a cream tunnel.';return}
    closePanel();flyTo(nearest);
  };
}
