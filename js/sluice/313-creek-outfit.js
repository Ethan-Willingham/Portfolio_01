  // The field catalogue doubles as the rig's radio. The existing town shop
  // still carries consumables, exhaust cosmetics and the commodity board.
  function p3Parts(){
    var pump=p3.pump;
    function component(id,icon,name,desc,unit) {
      var lv=upgrades[id+'Level'], cost=shop[id][lv];
      return {id:id,icon:icon,name:name,detail:desc,level:lv,top:shop[id].length,price:cost,shells:0,stat:unit};
    }
    var items=[
      component('drill','down','Drill','',''),
      {id:'pump',icon:'pump',name:['Hydrojet','Frost coil','Monsoon turbine','Monsoon turbine'][pump],
       detail:['Fire a continuous stream of anything in your tank. Hold and drag to sweep material, throw a visitor or build a waterfall. Includes a first fill.',
       'Freeze water as it leaves the nozzle. Make snowbanks underground, blast a tunnel full of powder, then scoop it back up.',
       'More than twice the original discharge. Brace against the recoil or use it to fly. Pull in whole banks of snow with the wider intake.',
       'The big turbine is fitted. Aim downward in flight and feel the thrust. Try water and snow in the same shaft.'][pump],
       stat:(isMobile ?
         ['Tap Jet   /   160 L tank','Tap the snowflake to chill   /   250 L tank','High thrust   /   380 L tank','Tap Jet to equip and the snowflake to chill'] :
         ['X to equip   /   160 L tank','C to chill   /   250 L tank','High thrust   /   380 L tank','X to equip   /   C to chill'])[pump],level:pump,top:3,price:[85,245,960][pump],shells:[0,1,2][pump]},
      {id:'signal',name:'Pearl seeker',icon:'locate',level:p3.signal,top:1,price:130,shells:1,
        detail:'A school of luminous motes drifts out of the lamp, pointing through the rock toward the next lost pearl. Follow the current.',
        stat:'Underground   /   Always active'},
      {id:'recall',name:'Rescue winch',icon:'line',level:p3.recall,top:1,price:380,shells:1,
        detail:'Pull your rig back to the depot with every last piece of ore. The line also catches you when your tank runs dry underground.',
        stat:isMobile?'Tap Return   /   20 s cooldown':'U to return   /   20 s cooldown'},
      component('fuel','burst','Fuel tank','Carry more diesel between visits to town. Tank upgrades include a refill.',maxFuel+' L in the current tank'),
      component('cargo','cargo','Cargo bay','Bring more ore home in a single expedition. Dirt travels in its own bin, separate from valuables.',maxCargo+' ore slots   /   '+paydirtCapacity()+' scoops'),
      component('booster','arrow','Lift engines','Lift off faster, climb harder and brake sooner during a fall.',Math.round(100*getBoosterThrustMult())+'% thrust'),
      component('dive','dive','Downward thrusters','Hold down in midair to descend faster. Keep holding to drill on landing.','Works in the mine and on the Moon'),
      component('hull','gear','Hull plating','Reinforce the cabin for hard landings deep underground. The surface yard has free repairs.',getMaxHull()+' hull strength'),
      component('vert','line','Roof drill','Hold thrust against rock to cut a new shaft upward. Useful if the way home is blocked.','Thrust into a ceiling'),
      component('heat','sun','Heated drill','A heating coil fits your current head and stays on when you upgrade. It cuts through permafrost and methane ice.','Required from 200 to 270 m'),
      component('shield','prism','Heat shield','Reduce magma damage. The second shield makes the hull immune to molten rock.','For the volcanic layers')];
    return items;
  }
  function p3Price(row) {
    return row.level>=row.top?'Fitted':'$'+row.price.toLocaleString('en-US')+(row.shells?' + '+row.shells+' shell'+(row.shells===1?'':'s'):'');
  }
  function p3Buy() {
    var item=p3Parts().find(function(i){return i.id===p3Tab;});
    if(!item||!p3Town()||item.level>=item.top||money<item.price||p3.shells<item.shells)return;
    // Inspecting a future head never authorises a different purchase.
    if(p3Tab==='drill'&&p3DrillViewed!==item.level+1)return;
    money-=item.price;p3.shells-=item.shells;
    if(p3Tab==='pump'){
      p3.pump++;
      siphon.capacity=[16000,16000,25000,38000][p3.pump];
      if(p3.pump===1){
        siphon.tank[0]+=Math.min(8500,siphon.capacity-siphonTotal());
        if(siphon.tank[0])siphon.selected=0;
      }
      if(!p3Jet.armed)p3ToggleJet();
      p3Jet.cooling=p3.pump===2;
    } else if(p3Tab==='recall'||p3Tab==='signal')p3[p3Tab]=1;
    else {
      upgrades[p3Tab+'Level']++;
      maxFuel=getMaxFuel();maxCargo=getMaxCargo();player.hull=getMaxHull();player.fuel=maxFuel;
    }
    sfxPlay('ui-confirm');saveNow('outfit');
    p3Message=item.name+' fitted. '+(p3Tab==='pump'?(p3.pump===2?'Chiller on. Aim and hold to spray snow.':isMobile?'Drag to spray. Tap Jet to stow.':'Aim and hold to spray. X stows the nozzle.'):'Ready to go.');
    if(p3Tab==='drill')p3Message=drillModel(upgrades.drillLevel).name+' fitted.';
    p3Open('rig',true);
  }
  function p3Close() {
    p3Pane='';p3El.desk.hidden=true;p3El.desk.innerHTML='';p3Message='';
    p3El.game.hidden=false;
    syncViewportKeys();
    p3LastHud=0;lastTime=performance.now();simDebt=0;
    Object.keys(keys).forEach(function(key){keys[key]=false;});
    canvas.focus({preventScroll:true});sfxPlay('ui-click');
  }
  function p3Specimen(row) {
    // A copperplate drawing of the actual equipment in the shop window.
    var id=row.id,blue=(id==='pump'&&p3.pump>0)||id==='signal',color=blue?'#9fe6da':'#f3c579';
    var spinner='<circle cx="160" cy="74" r="48" stroke="#597675" fill="none" stroke-dasharray="2 5"/>';
    var art='';
    if(id==='pump'){
      var ribs='';
      for (var i=0;i<6;i++)ribs+='<rect x="'+(130+i*7)+'" y="58" width="4" height="32" rx="1" fill="#e8bc77"/>';
      art='<g transform="rotate(-12 160 75)"><path d="M118 83v23q0 16 16 16h21q16 0 16-16V94" fill="none" stroke="#182025" stroke-width="13"/><path d="M118 83v23q0 16 16 16h21q16 0 16-16V94" fill="none" stroke="#9ab6b0" stroke-width="6"/><rect x="76" y="64" width="155" height="22" rx="3" fill="#a96b3d"/><path fill="#467173" d="M80 54h28l13 9v24l-13 9H80l-8-9V63Z"/><circle cx="96" cy="75" r="14" fill="#1d3038"/><path d="M96 75l7-6" stroke="#ecae62" stroke-width="3"/><circle cx="96" cy="75" r="3" fill="#fede9d"/><rect x="123" y="54" width="69" height="41" rx="4" fill="#594031"/>'+ribs+'<rect x="174" y="51" width="11" height="46" rx="3" fill="#7eb6ad"/><path d="M192 60h30l16 9v11l-16 10h-30Z" fill="#728c8b"/><path d="M196 67h25l11 6h-36Z" fill="#bedbd0"/><rect x="233" y="64" width="11" height="22" fill="#ecc06e"/><g stroke="'+color+'" stroke-width="2" stroke-dasharray="4 4"><path d="M249 71l29-5M249 75h39M249 79l29 5"/></g></g>';
    }else{
      var paths=p3Icons[row.icon]||p3Icons.gear;
      art='<g transform="translate(121 35)scale(3.25)" fill="#1d3339" stroke="'+color+'" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths+'"/></g>';
    }
    return '<svg class="hc-plate" viewBox="0 0 320 148" aria-hidden="true" fill="none" stroke="#172326" stroke-width="1.6"><path d="M12 74H308 M160 10V138" stroke="#415a5a" stroke-dasharray="4 4"/>'+spinner+art+'</svg>';
  }
  // The workbench is a catalogue, with a single installable head. Browsing
  // never changes the fitted level, consumes money or moves the game clock.
  var p3DrillViewed = 0;
  function p3DrillBench(row,tier) {
    var fitted=row.level, next=Math.min(row.top,fitted+1);
    var selected=p3DrillViewed=tier>=1&&tier<=row.top?tier:next;
    var current=drillModel(fitted), model=drillModel(selected);
    var upgrade=selected===fitted+1, locked=selected>fitted+1;
    function stage(level,title) {
      var tool=drillModel(level);
      return '<div><small>'+title+' · Tier '+level+'</small>'+
        '<canvas data-assembly="'+level+'" width="460" height="280" role="img" aria-label="Miner with '+tool.name+(upgrades.heatLevel?' and heating coil':'')+'"></canvas>'+
        '<h3>'+tool.name+'</h3><span>'+tool.speed.toFixed(2)+'× cut speed</span></div>';
    }
    var rigs=stage(fitted,'Fitted');
    if(selected!==fitted)rigs+=p3Icon('arrow')+stage(selected,locked?'Locked':upgrade?'Next':'Owned');
    var rack='';
    for(var t=1;t<=row.top;t++) {
      var title='Tier '+t+' · '+drillModel(t).name+(t===fitted?' · Fitted':t<fitted?' · Owned':' · $'+shop.drill[t-1].toLocaleString('en-US'));
      rack+='<button type="button" data-hc="drill-'+t+'" aria-pressed="'+(t===selected)+'" aria-label="'+title+'" title="'+title+'"'+
        (t===fitted?' aria-current="true"':'')+'><canvas data-head="'+t+'" width="90" height="90" aria-hidden="true"></canvas><b>'+t+'</b></button>';
    }
    var price='$'+shop.drill[selected-1].toLocaleString('en-US');
    var shortage=row.price-money, issue='';
    var command='order', label='Install  ·  '+price, disabled=true;
    if(upgrade){
      if(!p3Town())issue='Return to town to install.';
      else if(shortage>0)issue='$'+shortage.toLocaleString('en-US')+' more needed.';
      else disabled=false;
    }else if(locked)label='Requires tier '+(selected-1)+'  ·  '+price;
    else if(fitted===row.top)label=selected===fitted?'Fully upgraded':'Already owned';
    else {command='drill-'+next;label='View '+drillModel(next).name;disabled=false;}
    var gain=Math.round((model.speed/current.speed-1)*100);
    var extra=model.ores.length?'Unlocks '+model.ores.join(', '):
      selected===row.top&&selected===fitted?'All ore tiers unlocked':
      selected===1?'Starting drill':
      selected===fitted?'Tier '+fitted+' of '+row.top:(gain>0?'+':'')+gain+'% cut speed';
    return '<article class="hc-drill"><div class="hc-preview">'+
      '<div class="hc-drill-stage">'+rigs+'</div>'+
      '<div class="hc-drill-rack" role="group" aria-label="Preview drill tiers">'+rack+'</div>'+
      '<div class="hc-drill-copy"><p>'+model.feature+'</p><strong>'+extra+'</strong></div>'+
      '</div><div class="hc-drill-order"><button class="hc-buy" data-hc="'+command+'" '+(disabled?'disabled':'')+'>'+label+'</button>'+
      '<p class="hc-status" role="status">'+[p3Message,issue].filter(Boolean).join(' ')+'</p></div></article>';
  }

  function p3DrawDrills() {
    var bench=p3El.desk.querySelector('.hc-drill');
    bench.querySelectorAll('[data-head]').forEach(function(el){
      drawDrillHead(el.getContext('2d'),+el.dataset.head,45,45,41,-0.2);
    });
    var tools=bench.querySelectorAll('[data-assembly]');
    var animate=!combatReduceMotion&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var start=performance.now();
    // A short spin test on the bench. The same cutter and ram are on the rig.
    function paint(now) {
      if(!bench.isConnected)return;
      var t=animate?Math.max(0,Math.min(1,(now-start)/1500)):0;
      var turn=t*t*(3-2*t);
      tools.forEach(function(el){
        var g=el.getContext('2d'),level=+el.dataset.assembly;
        g.clearRect(0,0,el.width,el.height);
        drawShopDrill(g,level,el.width/2,el.height/2,el.width,el.height,turn*drillModel(level).spin*0.6-0.2);
      });
      if(animate&&t<1)requestAnimationFrame(paint);
    }
    paint(start);
  }
  function p3Bench(tier){
    var list=p3Parts(),row=list.find(function(r){return r.id===p3Tab;});
    var fitted=row.level===row.top,needed=Math.max(0,row.shells-p3.shells),cash=Math.max(0,row.price-money);
    var issue=fitted?'':!p3Town()?'Available in town.':needed?'Earn '+needed+' more shell'+(needed>1?'s':'')+' at the baths.':cash?'Wash or sell another $'+cash.toLocaleString('en-US')+' of material.':'';
    var left='<div class="hc-bench"><div class="hc-list">'+list.map(function(r){
      return '<button data-hc="part-'+r.id+'" aria-pressed="'+(r.id===p3Tab)+'">'+p3Icon(r.icon)+'<span>'+r.name+'<small>'+('●'.repeat(r.level)+'○'.repeat(r.top-r.level))+'</small></span><b>'+p3Price(r)+'</b></button>';
    }).join('')+'</div>';
    if(row.id==='drill')return left+p3DrillBench(row,tier)+'</div>';
    return left+'<article><div class="hc-preview">'+p3Specimen(row)+'<div class="over">'+(row.id==='pump'?'Pressure tools':row.id==='signal'||row.id==='recall'?'Shellworks':'Workshop')+'   /   '+row.level+' of '+row.top+' fitted</div><h3>'+row.name+'</h3><p>'+row.detail+'</p><div class="hc-stat">'+row.stat+'</div></div><div class="hc-part-order"><button class="hc-buy" data-hc="order" '+(fitted||issue?'disabled':'')+'>'+(fitted?'Fully fitted':'Install  ·  '+p3Price(row))+'</button><p class="hc-status" role="status">'+(p3Message||issue)+'</p></div></article></div>';
  }
  function p3FieldBook() {
    var h=hollowsNext();
    var diveTip=upgrades.diveLevel?'Hold down in midair to descend faster.':'Buy downward thrusters in Outfit to descend faster in midair.';
    var page='<div class="hc-pages"><article><small>Field notes</small><h3>'+(h?(h.visited?h.name:'Rumors from the mine'):'The six pearls')+'</h3>'+
      '<p>'+(h?(h.visited?h.note:h.rumor):'All six chambers explored. There is still ore and rare material far below.')+'</p>'+
      '<div class="hc-sites">'+hollowsSites.map(function(site){
        var known=site.visited||site.found;
        return '<div class="'+(site.found?'found':site===h?'next':'')+'"><b>'+(site.found?'◆':'◇')+'</b> '+
          (known?site.name:site.traced?'Mineral trail':'Uncharted')+'<span>'+(known?site.depth+' m':'—')+'</span></div>';
      }).join('')+'</div>'+
      '<div class="hc-stat">'+hollowsFound()+' of '+hollowsSites.length+' pearls  ·  '+bathServed+' guests bathed</div>'+
      lunarLog()+
      (p3.archive.length?'<p>Last guests   '+p3.archive.slice(-4).map(function(a){return a.name;}).join('  ·  ')+'</p>':'')+'</article><article>'+
      (isMobile ?
      '<h4>Drive & explore</h4><p>Hold down on the pad to dig. Slide left or right to cut sideways. Hold up to fly and steer on the diagonals. '+diveTip+' If you get stuck underground, tap Get home in this journal.</p>'+
      '<h4>Bring it home</h4><p>Stop at the pumps to refuel and sell ore. Tap Sluice to wash dirt. Each sale fills the spillway. Tap Gate near the starting shaft to send water down.</p>'+
      '<h4>Fit your rig</h4><p>Tap Outfit and swipe up through the parts list. Select a drill tier to preview it. Town shop sells supplies for the Items wheel.</p>'+
      '<h4>Play with water</h4><p>Tap Air and drag to push a wave across a pond. Tap Scoop and drive over water, snow or a resting visitor. Switch tanks by tapping the tank. Tap Dump to launch or equip a Jet and drag to spray.</p>'+
      '<h4>Collect shells</h4><p>Tap Baths in town. Fill the tub, add coal, strike a spark and pump the bellows. Keep at least 40 L at 30–48°C for guests. Each completed soak earns $75 and a shell.</p>' :
      '<h4>Drive & explore</h4><p>A / D to drive, Space or W to fly. Hold S or Down to dig on contact. '+diveTip+' Hold toward rock to drill. Drag a soft slime by its skin and let go to throw. Z changes the zoom. Stuck? Use Get home in this journal.</p>'+
      '<h4>Bring it home</h4><p>Refuel and sell ore at the pumps. P washes soil at the mill. Sales feed the spillway. Open it with Y near the chute. Each pearl adds 15 L. G fits upgrades. Click the red shop for supplies and exhausts.</p>'+
      '<h4>Play with water</h4><p>Hold Shift and aim the air hose. Try pushing a wave across the west pond or clearing a snowdrift. Dig into wet rock to tap a spring. F scoops water, snow or a resting visitor. R switches tanks. Right click to dump and launch. X equips a purchased Hydrojet.</p>'+
      '<h4>Collect shells</h4><p>Press V in town. Fill the tub (W), add coal (C) and light the fire (F). Pump the bellows (B) for extra heat. Guests jump in at 30–48°C with at least 40 L of water. Drag them or stir the water. Each 18-second soak earns $75 and a shell, even while you mine.</p>'+
      '<div class="hc-stat">I   Cargo   ·   H   Hide HUD   ·   N   Bearing   ·   Esc   Pause</div>')+'</article></div>';
    return page;
  }
  function p3Open(page,keep,tier){
    if(!p3UI || bathMode || !siphonAvailable() || sluiceStationOpen||bathFading)return;
    if(!keep)p3Message='';
    if(!p3Pane) {
      Object.keys(keys).forEach(function(k){keys[k]=false;});
      if(typeof releaseFieldTouch==='function')releaseFieldTouch();
      surfaceSlimeGrabEnd(undefined,true);
      sfxPlay('ui-click');
    }
    var scroll=p3El.desk.querySelector('.hc-list');
    var y=scroll?scroll.scrollTop:0;
    p3Pane=page;p3El.game.hidden=true;p3El.desk.hidden=false;
    syncViewportKeys();
    var title=page==='tow'?'Recovery truck':page==='book'?'Field journal':page==='weather'?'Sky & weather':'Outfit the rig';
    var inner=page==='tow'?'<div class="hc-front"><p>Return to town and repair the rig? You’ll leave your cargo and loose dirt behind. The tow costs $'+Math.floor(money*.10)+' (10% of your cash). You keep your gear, shells and discoveries.</p><div>'+p3Btn('close-tow','Cancel','close')+p3Btn('tow-back','Tow me home','line')+'</div></div>':page==='book'?p3FieldBook():page==='weather'?
      '<div class="hc-front hc-sky"><small>Weather</small><div>'+
      p3Btn('weather-clear','Clear','sun')+p3Btn('weather-rain','Rain','weather')+p3Btn('weather-storm','Thunder','storm')+p3Btn('weather-snow','Snow','snow')+p3Btn('weather-squall','Squall','wind')+'</div>'+
      '<small>Wind  /  24-second gusts</small><div>'+p3Btn('wind-west','Blow west','west')+p3Btn('wind-auto','Natural','wind')+p3Btn('wind-east','Blow east','arrow')+'</div>'+
      '<small>Time of day</small><div>'+p3Btn('dawn','Sunrise','sun')+p3Btn('dusk','Sunset','moon')+'</div>'+
      '<p>'+(isMobile?'Tap Air and drag':'Hold Shift and aim the air hose')+' to blow snow, smoke and water around your rig.</p></div>':p3Bench(tier);
    p3El.desk.innerHTML='<div class="hc-window '+page+'" role="dialog" aria-modal="true" aria-label="'+title+'"><header><h2>'+title+'</h2><span>$'+money.toLocaleString('en-US')+'</span>'+p3Icon('shell')+p3.shells+p3Btn('close','','close','','Close [Esc]')+'</header>'+
      inner+'<footer>'+ (page==='book'?p3Btn('hints',p3.hints?'Hide tips':'Show tips','eye')+p3Btn('catalog','Collection','prism')+p3Btn('rig','Outfit','gear','G')+(!p3Town()?p3Btn('rescue','Get home','line'):''):
      p3Btn('book','Journal','map','J')+(p3Town()?p3Btn('shop','Town shop','gear'):p3Btn('rescue','Get home','line')) )+'<span>'+(saveLastOk?GAME_VERSION:'Save failed')+'</span></footer></div>';
    var nc=p3El.desk.querySelector('.hc-list');
    if(nc){
      nc.scrollTop=y;
      // Reopening the catalogue should reveal the last fitted or viewed
      // part even when the toolbar has reduced the available height.
      var selectedPart=nc.querySelector('[aria-pressed="true"]');
      if(selectedPart)selectedPart.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    var target=null;
    if(page==='rig'&&p3Tab==='drill'){
      p3DrawDrills();
      var active=p3El.desk.querySelector('.hc-drill-rack [aria-pressed="true"]');
      if(active.parentElement.scrollWidth>active.parentElement.clientWidth)active.scrollIntoView({block:'nearest',inline:'nearest'});
      if(tier)target=active;
    }
    (target||p3El.desk.querySelector('[data-hc="close"]')).focus({preventScroll:true});
  }
  // A read-only playtest summary for smoke tests and bug reports.
  window.__creek={info:function(){
    return !p3?null:{version:GAME_VERSION,pearls:hollowsFound(),shells:p3.shells,guests:bathServed,jet:p3.pump,signal:p3.signal,winch:p3.recall,
      door:p3Pane,room:bathMode?'baths':sluiceStationOpen?'mill':'field',temp:Math.round(bathThermalTemperature()*10)/10,litres:Math.floor(bathWater/100),
      bulk:paydirtUsed()+paydirtStored(),slimes:jelloBodies.filter(function(b){return b.surfaceSlime;}).map(function(b){return b.surfaceSlime.id;}),weather:rain.climate.kind};
  }};
