// Included only in the standalone guided playtest. Each jump uses the
// same running valley. Cuts, paid guests and discoveries survive the trip.
var tourStops=[
  {key:'ridge', name:'West Ridge', x:90, d:0, color:'#b4e7fa', hint:'Drive right with D. Release as you fall into the shaft under the ice.'},
  {key:'choir', name:'Blue Choir', x:93, d:93, color:'#7fe0ff', hint:'Fly through the ice with Space. Land and watch the rock below.'},
  {key:'tree', name:'East Grove', x:547, d:0, color:'#f0ad5a', hint:'Drive right with D. Release as you fall through the roots into Lanternwood.'},
  {key:'wood', name:'Lanternwood', x:550, d:173, color:'#ffc15f', hint:'Fly through a glowing seed with Space. Land, then open M to mark the ledge.'},
  {key:'bloom', name:'Lumen Well', x:518, d:475, color:'#e1a6fa', hint:'Hold A and tap Space to skim the violet pool. The fronds bend away from you.'},
  {key:'fall', name:'The Long Fall', x:228, d:416, color:'#83d6cd', hint:'Drive right with D. Release at the edge. Let the water catch you or brake with Space.'},
  {key:'shell', name:'The Old Shell', x:259, d:477, color:'#a8efd1', hint:'Stay still. Watch where the eye looks, then hold S to drill into the glint.'},
  {key:'depot', name:'The depot', x:327, d:0, color:'#dcca91', hint:'Drive left to sell earth at the red store, or press P to wash the sample load. V opens the baths.'},
  {key:'dusk', name:'Dusk in town', x:313, d:0, color:'#ffac8e', hint:'Let the slimes lift off, or drag one to keep it with you. Use the circular arrow to replay.'},
  {key:'nursery',name:'Shell Beds',x:281,d:662,color:'#ffa36d',hint:'Nudge one of the little slimes. Try dragging it against your hull after a fall.'},
  {key:'spill',name:'The Spillway',x:352,d:875,color:'#8ce3ff',hint:'Hold S through the diamond in the floor. Release and ride the water down.'},
  {key:'sky',name:'The Other Sky',x:324,d:1169,color:'#ff9e9b',hint:'Drive right. Release D just as you clear the ledge. Let yourself fall.'}
];
var tourIndex=0, tourPanel, tourTitle, tourCount, tourList, tourOpen=false, tourPrev=-1;
function tourChoose(i) {
  tourIndex=(i+tourStops.length)%tourStops.length;
  if(!tourPanel)return;
  var stop=tourStops[tourIndex];
  tourPanel.style.setProperty('--stop',stop.color);
  tourTitle.textContent=stop.name;
  tourCount.textContent='TOUR   '+(tourIndex+1)+' / '+tourStops.length;
  if(tourPrev>=0)tourList.children[tourPrev].removeAttribute('aria-current');
  tourList.children[tourIndex].setAttribute('aria-current','step');
  tourPrev=tourIndex;
}
function tourMenu(on) {
  tourOpen=on;
  if(!tourPanel)return;
  tourPanel.querySelector('.tour-menu').hidden=!on;
  tourPanel.querySelector('[data-trip="list"]').setAttribute('aria-expanded',String(on));
}
function tourDusk(){
  // Re-stage only the five loaner guests. Actual guests and any slime
  // the player took along in the scoop are left alone.
  for(var j=jelloBodies.length-1;j>=0;j--)if(jelloBodies[j]._tourGuest)jelloBodies.splice(j,1);
  jelloCount=jelloTotalPoints();
  p3Front('clear');p4CallWind(0);
  Object.assign(surfaceWind,{mean:-.28,target:-.28,current:-.28,gustT:21,shiftT:21,noise:0});
  timeOfDay=.731;
  skySlimeNext=Math.max(skySlimeNext,12);
  for(var i=0;i<5;i++){
    var b=surfaceSlimeBuild(player.x+101+i*68,SKY_ROWS*TILE-33,{
      r:[26,24,23,25,27][i],hue:[154,312,55,196,23][i],seed:[.75,.41,.22,.63,.96][i],
      bathed:true,journey:[60,12.2+.21*i,0]
    });
    if(b)b._tourGuest=true;
  }
}
function tourJump(i,initial){
  if(!valley)return;
  var s=tourStops[(i+tourStops.length)%tourStops.length],pos=valleyFloor(s);
  // Travel to a nearby intact ledge after the original floor is mined.
  if(!pos)for(var off=1;off<=12&&!pos;off++)pos=valleyFloor({x:s.x,d:s.d+off})||valleyFloor({x:s.x,d:s.d-off});
  if(!pos){showMsg('That ledge is gone. Pick another stop.');return}
  if(p3Pane)p3Close();
  tourMenu(false);tourChoose(i);
  if(!initial){
    surfaceSlimeGrabEnd(undefined,true);siphonStop();
    resetFlightBank();resetLandingFeedback();clearAllSmokeVisuals();
    Object.keys(keys).forEach(function(k){keys[k]=false});
    radioMsgReset();miningReset();
    sfxPlay('ui-confirm');
  }
  siphon.dump=null;siphon.equipped=false;siphon.mode='suck';
  p3Jet.armed=false;p3Jet.pointer=null;p3Jet.pressed=false;p3Jet.force=0;
  siphon.tank[0]+=Math.max(0,Math.min(siphon.capacity-siphonTotal(),18000-siphon.tank[0]));
  if(siphon.tank[0])siphon.selected=0;
  p3.hold=0;valley.noteTime=0;valley.echo=0;p3Clock=null;
  drilling=null;player.drillGlideLockX=player.drillGlideLockY=null;
  player.drillGlideT=player.thrustSpool=player.vx=player.vy=0;
  player.renderX=player.x=pos.x;player.renderY=player.y=pos.y;
  player.hull=getMaxHull();player.fuel=maxFuel;player.onGround=false;
  player.dir=s.key==='bloom'?-1:1;
  cam.snap=true;damageFlashT=0;
  if(s.key==='ridge'){timeOfDay=.264;p3Front('snow');p4CallWind(1)}
  if(s.key==='tree'){timeOfDay=.653;p3Front('clear');p4CallWind(0)}
  if(s.key==='dusk')tourDusk();
  if(s.key==='depot'){
    timeOfDay=.326;p3Front('clear');p4CallWind(0);
    paydirt.stored.topsoil=(paydirt.stored.topsoil||0)+30;
    paydirt.stored['river-gravel']=(paydirt.stored['river-gravel']||0)+9;
    paydirt.discovered['river-gravel']=true;paydirt.revision++;
  }
  // Meet the eye without the idle plume sitting across its gaze.
  var exhaust=s.key==='shell'||s.key==='dusk'?'stock':'prismatic';
  if(rigExhaustState.equipped!==exhaust)rigExhaustSelect(exhaust);
  if(!initial){canvas.focus({preventScroll:true});p3LastHud=0}
}
function tourHint(){
  var s=tourStops[tourIndex],here=valleyLocation(),d=here.d;
  if(s.key==='ridge'&&d>=74&&Math.abs(here.x-93)<18)tourChoose(1);
  if(s.key==='tree'&&d>=150&&Math.abs(here.x-550)<22)tourChoose(3);
  if(s.key==='fall'&&d>458&&here.x>=246&&here.x<272)tourChoose(6);
  s=tourStops[tourIndex];
  if(s.key==='sky'&&valley.found.crossed&&d<1)return 'You fell through the world. Hard landings are safe now.';
  if(d<=1&&p3Town()&&s.key!=='dusk'&&s.key!=='depot')return 'Click the stop name to jump anywhere. H hides the instruments.';
  if(s.key==='choir'&&valley.found.echo)return 'Land to reveal sealed pockets of air. Try dragging the slime through the water.';
  if(s.key==='wood'&&valley.found.root)return valley.anchor?'Your return point is on the map. Try X and spray the seeds.':'Land, press M and choose Root here. You can move this return point later.';
  if(s.key==='fall'&&d>454)return 'Fly right with D and Space to find the eye. Or jump straight there with 7.';
  if(s.key==='shell'&&valley.found.sight)return 'Your lamp can find buried ore now. Rest next to rock and watch it search.';
  if(s.key==='shell'&&d>478)return 'Keep digging toward the glint. Use the circular arrow to return to the ledge.';
  if(s.key==='depot'&&paydirtRawCount()===0)return 'Use the circular arrow for another sample load. Press V to visit the baths.';
  return s.hint;
}
function tourKey(e){
  if(!tourPanel||!siphonAvailable()||bathFading||sluiceStationOpen||seamCreditsOn||p3Pane||p3Watch)return false;
  var k=e.key;
  if(tourOpen&&k==='Escape'){e.preventDefault();tourMenu(false);canvas.focus({preventScroll:true});return true}
  if(k==='['||k===']'||/^[0-9]$/.test(k)){
    e.preventDefault();
    if(!e.repeat)tourJump(k==='['?tourIndex-1:k===']'?tourIndex+1:k==='0'?9:Number(k)-1);
    return true;
  }
  if(tourOpen&&!['Tab','Enter',' '].includes(k))tourMenu(false);
  return false;
}
function tourBuild(){
  if(tourPanel)return;
  var node=tourPanel=document.createElement('div');
  node.id='tour';
  function icon(path){
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
  }
  function btn(key,label,html){
    return '<button type="button" title="'+label+'" aria-label="'+label+'" data-trip="'+key+'">'+html+'</button>';
  }
  node.innerHTML='<div class="tour-strip">'+btn('prev','Previous stop  [',icon('M15 5l-7 7 7 7'))+
    btn('list','Choose a stop','<span><small></small><b></b></span>'+icon('M6 9l6 6 6-6'))+
    btn('again','Return to this stop and refill the rig',icon('M3 11a9 9 0 1 1 2 7M3 4v7h7'))+
    btn('next','Next stop  ]','Next'+icon('M9 5l7 7-7 7'))+'</div>'+
    '<div class="tour-menu" hidden><div class="tour-stops">'+tourStops.map(function(s,i){
      return '<button data-trip="'+i+'" style="--spot:'+s.color+'"><kbd>'+(i<9?i+1:i===9?'0':'·')+'</kbd><span>'+s.name+'</span><em>'+(s.d?s.d+' m':'Surface')+'</em></button>';
    }).join('')+'</div><p>Use [ and ] to travel. No saves.</p></div>';
  tourList=node.querySelector('.tour-stops');tourTitle=node.querySelector('b');tourCount=node.querySelector('small');
  node.querySelector('[data-trip="list"]').setAttribute('aria-controls','tour-destinations');
  tourList.id='tour-destinations';
  p3El.outdoors.appendChild(node);
  node.addEventListener('click',function(e){
    var b=e.target.closest('[data-trip]');if(!b)return;
    e.stopPropagation();
    var key=b.dataset.trip;
    if(key==='list')tourMenu(!tourOpen);
    else tourJump(key==='next'?tourIndex+1:key==='prev'?tourIndex-1:key==='again'?tourIndex:Number(key));
  });
  document.addEventListener('pointerdown',function(e){if(tourOpen&&!node.contains(e.target))tourMenu(false)},true);
  tourChoose(tourIndex);tourMenu(false);
}
