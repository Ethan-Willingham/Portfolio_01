  // Instrument rail and field book. Native hit targets keep the
  // canvas for driving, dragging a visitor or firing the nozzle.
  var p3UI=null,p3El={},p3Tab='drill',p3LastHud=0,p3Choice='',p3Message='',p3LastBuoy=0;
  var p3HeldButtons = {};
  var p3Guide = '';
  var p3Icons = {
    guard:'M12 2L3 5v6c0 5 5 9 9 11 4-2 9-6 9-11V5L12 2zm0 5v9M8 11h8',
    mark:'M2 4h5v4l9 7h6v4h-8L2 10z M4 14l8 6 M13 5h8l-3 4h-3z',
    shell:'M6 19Q-1 9 5 5Q12 -1 19 5Q25 10 17 19L18 21H6Z M11 18Q3 8 6 5 M13 18Q20 10 18 4 M12 18V3 M9 18L2 9 M15 18L22 9 M7 18H17',
    cash:'M5 8l4-5h7l4 5v9l-5 4H8l-5-5z M11 8h5m-5 0c-3 0-3 4 0 4h2c3 0 3 4 0 4H8M12 7v10',
    sun:'M17 12a5 5 0 1 0-10 0a5 5 0 0 0 10 0 M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12l2 2M4 20l2-2M18 6l2-2',
    moon:'M20 15a9 9 0 1 1-11-11A9 9 0 0 0 20 15ZM17 3v6m-3-3h6',
    wind:'M3 9h12a3 3 0 1 0-3-3M2 13h17a2.5 2.5 0 1 0-2.5-2.5M5 17h8a2 2 0 1 1-2 2',
    storm:'M6 14a4 4 0 0 1 0-8a6 6 0 0 1 11 1a4 4 0 0 1 0 7M12 10l-4 6h5l-2 6 6-8h-6',
    west:'M20 12H4m6-6-6 6 6 6',
    weather:'M6 15a4 4 0 0 1 1-8a6 6 0 0 1 11 1a4 4 0 0 1 0 8 M8 17l-1 3M13 17l-1 3M17 19l-1 3',
    snow:'M12 2v20M3 7l18 10M3 17L21 7 M9 4l3 3l3-3 M9 20l3-3l3 3 M3 11l4-2V5 M21 13l-4 2v4 M3 13l4 2v4 M21 11l-4-2V5',
    bath:'M2 12h20v2c0 4-3 6-6 6H8c-4 0-6-3-6-6z M6 21v1m12-1v1M7 9Q5 7 7 5M12 9c-3-3 3-4 0-7M17 9q-2-2 0-4',
    pump:'M4 12l12-6 3 6-12 6-3-6Z M16 7l4-2 2 5-4 1M7 18l2 4 4-2-2-4M3 12l-2 1m3 2-2 1 M10 10l2 4',
    gear:'M14 4l-2 5 3 3 5-2c0 5-4 7-8 5l-6 6a2 2 0 0 1-3-3l6-6C6 8 10 3 14 4Z',
    expand:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
    minus:'M5 12h14',plus:'M5 12h14M12 5v14',
    map:'M3 4L10 2l5 3 6-2v16l-6 2-5-3-7 2z M10 2v16m5-13v16',
    scoop:'M3 5v7c0 5 3 9 9 9s9-4 9-9V5 M12 2v12l-4-4m4 4 4-4M6 16h12',
    burst:'M12 3C10 7 5 10 5 14a7 7 0 1 0 14 0C19 10 14 7 12 3Z M9 14c0 2 1 3 2 3',
    cargo:'M2 6L12 2l10 4v12l-10 4-10-4zM2 6l10 4 10-4m-10 4v12M7 4l10 4v5',
    down:'M3 3l9 7 9-7M3 11l9 7 9-7',
    dive:'M3 9h6l-1 4H4zM4 13v5h4v-5M4 6l2-5 2 5M15 9h6l-1 4h-4zM16 13v5h4v-5M16 6l2-5 2 5M12 11v12m-4-4 4 4 4-4',
    locate:'M12 1v5M1 12h5m6 6v5m6-11h5 M20 12a8 8 0 1 1-16 0a8 8 0 0 1 16 0 M10 14l2-4 2 4',
    close:'M5 5l14 14M19 5L5 19', line:'M5 13a7 7 0 1 0 14 0M5 13l4 3M12 11V2L8 6m4-4 4 4',
    prism:'M2 10l5-6h10l5 6-10 11zM2 10h20M8 10l4 11 4-11-4-6z',
    arrow:'M4 12h16m-6-6 6 6-6 6',
    eye:'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    zoom:'M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0M15 15l6 6M6.5 10h7M10 6.5v7',
    wide:'M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0M15 15l6 6M6.5 10h7'
  };
  function p3Icon(name) {
    return '<svg aria-hidden="true" class="hc-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+p3Icons[name]+'"/></svg>';
  }
  function p3Btn(id,label,icon,key,title) {
    return '<button type="button" data-hc="'+id+'" id="hc-'+id+'" title="'+(title||label)+'">'+(icon?p3Icon(icon):'')+'<span>'+label+'</span>'+(key?'<kbd>'+key+'</kbd>':'')+'</button>';
  }
  function p3SupplyGauges() {
    // All chambers share one tank. Keep water first so its edge can be
    // compared with the mark even when a different chamber is selected.
    var chambers=liquidCatalog.map(function(liquid){
      return '<u style="--fluid:'+liquid.color+'"></u>';
    }).join('');
    return '<div class="hc-gauges" id="hc-supplies" hidden>'+
      '<div id="hc-dirt" role="meter" aria-label="Dirt bin">Dirt<i><u id="hc-dbar"></u></i><b><span></span><span></span></b></div>'+
      '<div id="hc-miner" role="meter" aria-label="Miner tank">Tank<i id="hc-chambers">'+chambers+
      '<span id="hc-waterMark" hidden></span></i><b><span></span><span></span> L</b></div></div>';
  }
  function p3Build() {
    if(p3UI)return;
    var root=document.createElement('div');root.id='hc';
    root.innerHTML=
      '<div id="hc-game">'+
      '<div class="hc-left hc-group"><button data-hc="weather" id="hc-weather" title="Wind, sky and weather"><i id="hc-sun"></i><span id="hc-clock"></span><span id="hc-wind"></span></button>'+p3Btn('hide','','eye','', 'Hide instruments (H)')+
      (isMobile?p3Btn('zoom','','zoom','','Zoom in'):'')+'</div>'+
      '<div id="hc-shells" class="hc-right hc-group"><button id="hc-stock" data-hc="stock" title="Restock coal or spring water"></button><button data-hc="rig" title="Shed shells unlock special tools">'+p3Icon('shell')+'<strong id="hc-count"></strong></button></div>'+
      '<div id="hc-outdoors">'+
      '<button id="hc-minimap" data-hc="valley" aria-label="Open valley map" aria-haspopup="dialog" aria-keyshortcuts="m" title="Open valley map (M)" hidden>'+
      '<canvas aria-hidden="true"></canvas><span></span><kbd>M</kbd>'+p3Icon('expand')+'</button>'+
      '<div id="hc-rail">'+
      '<div class="hc-instruments"><div id="hc-meters">'+
      '<div class="hc-gauges"><div>Fuel <i><u id="hc-fbar"></u><span id="hc-homeFuel" hidden></span></i><b id="hc-fuel"></b></div><div title="Park at the red store for free hull repair">Hull <i><u id="hc-hbar"></u></i><b id="hc-hull"></b></div></div>'+
      p3SupplyGauges()+'</div>'+
      '<div id="hc-depth"><small>Depth</small><b></b></div>'+
      '<div class="hc-balance"><small>Cash</small><b id="hc-cash"></b></div>'+
      '<button id="hc-cargo" data-hc="cargo" title="Inspect cargo [I]" aria-haspopup="dialog" aria-keyshortcuts="i">'+p3Icon('cargo')+'<span><small>Cargo</small><b id="hc-load"></b></span><kbd>I</kbd></button></div>'+
      '<nav><button type="button" id="hc-wash" data-hc="wash" aria-keyshortcuts="P">'+p3Icon('mark')+
      '<span class="hc-wash-face"><span id="hc-washLabel">Sluice</span><small id="hc-water"></small>'+
      '<i><u id="hc-wbar"></u></i></span><kbd>P</kbd></button>'+
      p3Btn('rig','Store','gear','G')+p3Btn('bath','Baths','bath','V')+p3Btn('book','Journal','map','J')+'</nav></div>'+
      '<div id="hc-skirt"><div id="hc-inlet" class="hc-group">'+p3Btn('scoop','Scoop','scoop','F')+
      (isMobile?p3Btn('air','Air','wind','','Air hose'):'')+
      p3Btn('tank','','burst','R','Select tank')+p3Btn('dump','Dump','','','Dump the whole load and launch')+p3Btn('jet','Jet','pump','X')+p3Btn('cold','','snow','C','Chill water into snow')+p3Btn('line','Return','line','U')+p3Btn('gate','Spillway','mark','Y','Send water from the mill down your shaft')+'</div>'+
      '<button id="hc-tip" data-hc="nav" title="Show or hide pearl bearing [N]" hidden>'+p3Icon('locate')+'<span></span></button></div>'+
      '<div id="hc-cue"><b id="hc-lift" hidden></b><span id="hc-instruction"></span>'+
      '<button type="button" id="hc-skip" data-hc="skip" title="Skip the opening tips" hidden>I’ve played before</button></div>'+watchControls()+
      '</div>'+
      '<div id="hc-warm"><div id="hc-steam">'+
      '<div class="hc-reading"><div><strong id="hc-litres"></strong><small>40 L min</small></div><i><u id="hc-level"></u></i></div>'+
      '<div class="hc-reading"><div><strong id="hc-heat"></strong><small>30–48°C</small></div><i class="hc-band"><u id="hc-needle"></u></i></div>'+
      '<div id="hc-vent">'+
      '<div aria-hidden="true"><b>Bath vent</b><span id="hc-ventRate"></span><strong id="hc-ventLevel">Shut</strong></div>'+
      '<canvas id="hc-ventRail" aria-hidden="true"></canvas>'+
      '<input id="hc-ventSlide" type="range" min="0" max="100" step="1" value="0" aria-label="Bath vent" title="Slide right to cool the bath, left to hold the heat"></div>'+
      '<div class="bn-guide"><small id="hc-phase"></small><div id="hc-teach" aria-live="polite"></div></div><div id="hc-guestlist"></div>'+
      p3Btn('bell','Ring bell','','','Invite a visitor from outside')+'</div></div>'+
      '</div><div id="hc-earned" role="status"></div><section id="hc-desk" hidden></section>';
    if (typeof bathWallBuild === 'function') bathWallBuild(root);
    canvas.parentNode.appendChild(root);p3UI=root;
    root.querySelectorAll('[id]').forEach(function(el){p3El[el.id.slice(3)]=el;});
    setupSluiceStation(p3El.outdoors);
    bathVentBind();
    watchBind();
    function activate(b) {
      if(b.disabled || mobileLandscapeBlocked || b.closest('[hidden],[inert]'))return;
      p3Action(b.dataset.hc);
      if(!p3Pane&&!cargoManifestOpen){b.blur();canvas.focus({preventScroll:true});}
    }
    root.addEventListener('click',function(e){
      var b=e.target.closest('[data-hc]'); if(!b||b.disabled)return;
      e.stopPropagation();activate(b);
    });
    if(isMobile){
      p3El.tip.title='Show or hide bearing';
      p3El.cargo.title='Inspect cargo';
      // Browsers suppress the compatibility click while a second thumb
      // drives the rig. Own touch taps only on the non-scrolling field
      // controls, leaving keyboard, mouse, dialogs and bath trays native.
      function fieldTap(e) {
        for(var i=0;i<e.changedTouches.length;i++){
          var t=e.changedTouches[i], id=t.identifier;
          if(e.type==='touchstart'){
            if(bathMode || bathFading || introPhase!=='done')continue;
            var b=t.target.closest('[data-hc]');
            if(!b || b.disabled)continue;
            p3HeldButtons[id]=b;
            if(e.cancelable)e.preventDefault();
          }else{
            var held=p3HeldButtons[id];
            if(!held)continue;
            delete p3HeldButtons[id];
            if(e.cancelable)e.preventDefault();
            if(e.type==='touchend' && !bathMode && !bathFading &&
                held.contains(document.elementFromPoint(t.clientX,t.clientY)))activate(held);
          }
        }
      }
      ['touchstart','touchend','touchcancel'].forEach(function(type){
        p3El.game.addEventListener(type,fieldTap,{passive:false});
      });
    }
    root.addEventListener('contextmenu',function(e){e.preventDefault();});
    if(!p3El.bath||!ENABLE_BATH)p3El.bath.hidden=true;
  }
  function p3Key(e) {
    if (!p3 || e.altKey || e.metaKey || e.ctrlKey || gamePaused || mobileLandscapeBlocked) return false;
    var k=e.key.toLowerCase();
    if(p3Pane) {
      if(p3Pane==='valley' && valleyMapKey(k)){e.preventDefault();return true;}
      if(p3Pane==='defense'){
        if(watchPlan&&watchPlanKey(k,e.repeat)){e.preventDefault();return true;}
        if(k==='k'){e.preventDefault();if(!e.repeat)p3Close();return true;}
      }
      if(p3Pane==='exhaust' && (k==='arrowdown'||k==='arrowup')){
        e.preventDefault();
        var next=storeShelf+(k==='arrowdown'?1:-1);
        if(next>=0&&next<storeSundries('exhaust').length)storeAction('pick-'+next);
        return true;
      }
      if(p3Pane==='earth' && e.target && e.target.type==='range' && ['arrowleft','arrowright','arrowup','arrowdown','home','end','pageup','pagedown'].includes(k))return true;
      if(k==='tab'){e.preventDefault();storeFocus(e.shiftKey?-1:1);return true;}
      if(k==='enter'||k===' '){if(e.repeat)e.preventDefault();return true;}
      if(!e.repeat && (k==='escape'||k==='g'||k==='j'||k==='m')) {
        if(k==='g'&&p3Pane!=='counter')storeVisit();
        else if(k==='j'&&p3Pane!=='book')p3Open('book');
        else if(k==='m'&&p3Pane!=='valley')p3Open('valley');
        else p3Close();
      }
      e.preventDefault();return true;
    }
    if (ledgerOpen || cargoManifestOpen || bathFading || gameWon || gameOver || shopState!=='closed' || itemWheel.open) return false;
    if (bathMode) return false;
    if (sluiceStationCanOpen()) {
      if (k==='[' || k===']') {
        e.preventDefault();
        sluiceSetFlow(paydirt.valve+(k===']'?5:-5));
        return true;
      }
      if (k==='p' && e.shiftKey) {
        e.preventDefault();if (!e.repeat) sluiceCleanOut();
        return true;
      }
    }
    if (sluiceStationDOM && !sluiceStationDOM.log.hidden && k==='escape') {
      e.preventDefault(); sluiceFinds(true); return true;
    }
    if (e.target && e.target.closest && e.target.closest('#gm-sluice-panel, #hc-skip') &&
        (k==='enter'||k===' ')) return true;
    if(k==='y'&&devMode&&e.shiftKey){
      e.preventDefault();
      if(!e.repeat){devLoadTestHaul();showMsg('Test haul ready. Take it to the store.');}
      return true;
    }
    if(k==='k'&&(!devMode||!e.shiftKey)&&watch&&watch.seen){
      e.preventDefault();if(!e.repeat)p3Action('defense');return true;
    }
    // Bomb taps can begin and end between frames. Place one on the key edge.
    if((k==='1'||k==='2')&&introPhase==='done'&&!seamCreditsOn){
      e.preventDefault();if(!e.repeat)activateBomb(k==='1'?'small':'large');return true;
    }
    var fighting=k==='e'&&watchRun&&(watchRun.close&&watchRun.near<65||e.repeat&&watchRun.fighting);
    if(fighting&&!e.repeat)watchRun.press=.34;
    if(!fighting&&(k==='e'||k==='enter')&&atStoreCounter()){
      e.preventDefault();if(!e.repeat)storeVisit();return true;
    }
    var actions={m:'valley',g:'rig',j:'book',v:'bath',h:'hide',y:'gate',n:'nav',x:'jet',u:'line',c:'cold'};
    if (p3Jet.armed && k==='escape') {p3Jet.armed=false;p3Jet.pointer=null;e.preventDefault();return true;}
    if(!actions[k] || (k==='c'&&!p3Jet.armed) || (k==='u'&&!p3.recall))return false;
    e.preventDefault();if(!e.repeat)p3Action(actions[k]);return true;
  }
  function p3Action(key,owner) {
    if (gamePaused||mobileLandscapeBlocked||!p3)return;
    if (bathMode && (key==='rig'||key==='stock')) {
      if (!hearthHand.silos && !hearthHand.rack && !bathBusy()) {
        var tab=key==='rig'?'stones':'supply';
        if(bathDesk===tab)bathDeskAction('close');
        else {
          if(!bathDesk||bathDesk==='guests')bathDeskAction('build');
          if(bathDesk)bathDeskAction('tab-'+tab);
        }
      }
      return;
    }
    if(key==='defense'||key.indexOf('watch-')===0){watchAction(key);return;}
    if(key.indexOf('store-')===0){storeAction(key.slice(6));return;}
    if(key==='close-shop'){p3Close();return;}
    if((key==='wash'||key==='gate')&&!millOpenForTrade()){showMsg(millClosedHint());return;}
    if(key==='bath'&&!bathsOpenForTrade()){showMsg(bathsClosedHint());return;}
    if(key==='earth' || key.indexOf('earth-')===0)p3EarthAction(key);
    if(key==='valley')p3Open('valley');
    if(key.indexOf('map-')===0)valleyMapAction(key.slice(4));
    if(key.indexOf('route-')===0)valleyRide(key.slice(6));
    if(key==='wash') sluiceStationAction(owner);
    if(key==='sluice-run') sluiceToggleWater();
    if(key==='tray') sluiceAddTray();
    if(key==='sluice-clean') sluiceCleanOut();
    if(key==='sluice-finds' && sluiceStationCanOpen()) sluiceFinds(true);
    if(key==='air' && siphonAvailable()){
      p4Fan.touchArmed=!p4Fan.touchArmed;
      p4Fan.pointer=null; p4Fan.power=0;
      if(p4Fan.touchArmed){p3Jet.pointer=null;p3Jet.armed=false;}
      sfxPlay('ui-click');
    }
    if(key==='jet' || key==='dump' || key==='hide'){
      p4Fan.touchArmed=false; p4Fan.pointer=null;
    }
    if(key==='scoop')siphonToggle();
    if(key==='zoom')toggleZoom();
    if(key==='tank')siphonCycle();
    if(key==='jet')p3ToggleJet();
    if(key==='cold'&&p3.pump>=2)p3Jet.cooling=!p3Jet.cooling;
    if(key==='line')p3Recall();
    if(key==='dump')siphonDump();
    if(key==='gate'){
      if(!p3AtGate())showMsg('The spillway valve is beside the starting shaft, west of the shop.');
      else if(!p3.cistern)showMsg('Collect a pan to fill the separate spillway tank.');
      else {p3Gate=!p3Gate;sfxPlay('metal-latch',{gain:.39,rate:p3Gate?1.04:.78});}
    }
    if(key==='dawn'||key==='dusk'){p3WindClock(key==='dawn'?.228:.728);p3Close();}
    if(key==='bath') {if(p3Town())p3Welcome();else showMsg('Return to town to visit the bathhouse.');}
    if(key==='bell')p3Invite();
    if(key==='leave')bathExit();
    if(key==='hide'){p3Watch=!p3Watch;if(p3Watch)showMsg(isMobile?'Tap the eye to restore instruments.':'Press H or tap the eye to bring back the instruments.');}
    if(key==='nav'&&p3.signal)p3Nav=!p3Nav;
    if(key==='cargo')cargoManifestToggle();
    if(key==='rig')storeVisit();
    if(key==='book'||key==='weather')p3Open(key);
    if(key==='close')p3Close();
    if(key==='close-tow')p3Close();
    if(key==='rescue'){
      if(p3.recall && p3.hold<=0 && player.y>=SKY_ROWS*TILE+2){p3Close(true);p3Recall();}
      else p3Open('tow');
    }
    if(key==='tow-back'){p3Close();siphonStop();siphon.equipped=false;bailoutToTown();}
    if(key==='catalog'){p3Close();ledgerToggle();}
    if(key==='shop'&&atStoreCounter()){p3Close();enterShopFloor();}
    if(key==='hints'){p3.hints=!p3.hints;p3Open('book');}
    if(key==='skip' && p3Guide==='dig'){
      onboardingFinish();
      p3Guide='';
      p3El.cue.hidden=p3El.skip.hidden=true;
      saveNow('skip-intro');
    }
    if(key.indexOf('wind-')===0){p4CallWind(key==='wind-west'?-1:key==='wind-east'?1:0);p3Close();}
    if(key.indexOf('weather-')===0){p3Front(key.slice(8));p3Close();}
    if(key.indexOf('part-')===0)storeBrowse('rig',key.slice(5));
    if(key.indexOf('drill-')===0 && p3Pane==='rig' && p3Tab==='drill')p3Open('rig',false,+key.slice(6));
    if(key==='order')p3Buy();
    p3LastHud=0;
  }
  function p3Text(el,s){s=String(s);if(el.textContent!==s)el.textContent=s;}
  function p3Lit(b,flag) {if(b.classList.contains('lit')!==!!flag)b.classList.toggle('lit',!!flag);}
  function p3Litres(n) {
    // Never round a partial fill up to a full tank or a usable 30 L.
    return n>0 && n<100 ? '<1' : String(Math.floor(n/100));
  }
  function p3ReadLoad(row,now,max,reading,description) {
    if(row.title===description)return;
    row.title=description;
    row.setAttribute('aria-valuenow',now);
    row.setAttribute('aria-valuemax',max);
    row.setAttribute('aria-valuetext',description);
    row.classList.toggle('full',now>=max);
    p3Text(row.lastChild.firstChild,reading);
    p3Text(row.lastChild.lastElementChild,'/'+max);
  }
  function p3SupplyReadings(a,bulk,limit,total) {
    var mill=!a.wash.hidden,capacity=siphon.capacity;
    a.supplies.hidden=!(mill || upgrades.scoopLevel || p3.pump || total);
    if(a.supplies.hidden)return;
    a.dirt.hidden=!mill;
    var needed=mill ? WASH_CAPACITY-paydirt.water : 0;
    if(mill){
      var stored=paydirtStored(),head=sluiceHeadLitres(),max=WASH_CAPACITY/100;
      p3ReadLoad(a.dirt,bulk,limit,bulk,bulk+' / '+limit+' scoops aboard');
      a.dbar.style.width=Math.min(100,bulk*100/limit)+'%';
      var label=paydirt.pending?(paydirt.pending.status==='ready'?'Collect':'Washing'):'Sluice';
      p3Text(a.washLabel,label);
      p3Text(a.water,head+'/'+max+' L');
      a.wbar.style.width=head*100/max+'%';
      var info=(paydirt.pending?label+' · ':'')+'Sluice tank '+head+' / '+max+' L'+(stored?' · '+stored+' scoops stored':'');
      if(a.wash.title!==info){
        a.wash.title=info;
        a.wash.setAttribute('aria-label',info);
      }
      p3Lit(a.wash,!!(bulk || stored || paydirt.pending)&&sluiceStationCanOpen());
    }
    var contents=[];
    for(var i=0;i<liquidCatalog.length;i++){
      var amount=siphon.tank[i]||0;
      a.chambers.children[i].style.width=amount*100/capacity+'%';
      if(amount)contents.push(liquidCatalog[i].name+' '+amount/100+' L');
    }
    a.waterMark.hidden=!needed;
    if(needed)a.waterMark.style.left=needed*100/capacity+'%';
    p3ReadLoad(a.miner,total/100,capacity/100,p3Litres(total),
      total/100+' / '+capacity/100+' L aboard'+(contents.length?' · '+contents.join(' · '):'')+
      (needed?' · White mark at '+needed/100+' L of water for the sluice':''));
  }
  function p3ShowShell(){
    if(!p3UI)return;
    var el=p3El.earned;
    var count=p3Loot.n || 1;
    var gain='+'+count+' pearl shell'+(count>1?'s':'')+(p3Loot.n?'    ·    $'+count*BATH_VISIT.pay:'');
    el.innerHTML=p3Icon('shell')+'<div><b>'+gain+'</b><small>'+(p3Loot.name?p3Loot.name+' shed the last stone':'Found in the old workings')+'</small></div>';
    el.classList.remove('lit');void el.offsetWidth;el.classList.add('lit');
  }
  function p3LowTank() {
    return player.fuel<=maxFuel*.25;
  }
  function p3FuelCue(home) {
    if (!p3.hints || lunarAltitude()>28) return '';
    // The estimated cost falls as the rig climbs. Keep the bearing for
    // this trip until fuel arrives from the hose, a reserve or a recovery.
    var returning=player.guideFuel!=null && player.fuel<=player.guideFuel;
    var low=p3LowTank() || (home.low && !home.unknown);
    var guide=!p3.pumpLearned && !player.refueling && player.fuel<maxFuel && (low||returning);
    player.guideFuel=guide?player.fuel:null;
    if (player.refueling) return pumpCue();
    if (guide) p3Guide='fuel';
    // Only the lesson gets a waypoint. Later trips keep the fuel gauge
    // and the route, winch and rescue warnings below.
    if (p3Town() && player.y+PLAYER_H<=SKY_ROWS*TILE+3) {
      if (!guide) return '';
      return playerOnPumpPad()?'Stop here for free fuel':'Park on the stripes for free fuel';
    }
    if (!guide && !low && !home.low) return '';
    var below = player.y >= SKY_ROWS*TILE+2;
    var reason = home.unknown ? 'Route unknown' : 'Low fuel';
    if (below && p3.recall) {
      if (p3.hold>0) return reason+'   ·   Winch ready in '+Math.ceil(p3.hold)+' s';
      return reason+(isMobile?'   ·   Tap Return':'   ·   U to winch home');
    }
    if (below && teleporters>0 && !isMobile) return reason+'   ·   T to teleport home';
    if (home.unknown) return 'Route unknown   ·   Journal → Get home';
    if (!home.needed) return 'Low fuel   ·   Head for the pumps';
    var cost = '~'+home.percent+'% '+(home.digging?'via a cut':'to pumps');
    if (home.shortfall && !p3Town()) return cost+'   ·   Journal → Get home';
    return 'Head home   ·   '+cost;
  }
  function p3HullCue(hull,atStore) {
    if(hull===100)return atStore&&player.repairedUntil>p3.played?'Hull repaired  ·  100%':'';
    if(atStore&&hullRepairing())return 'Repairing hull  ·  '+hull+'%';
    if(!p3.hints||lunarAltitude()>28||siphon.dump)return '';
    if(atStore)return 'Stop here for free hull repair';
    // Give active tools and a dry tank their own instructions. A full
    // tank is a common first stop when bringing a damaged rig home.
    if(p4Fan.touchArmed||p4Fan.power>.04||p3Jet.armed||siphon.equipped||siphon.passenger)return '';
    if(playerOnPumpPad()&&player.fuel>=maxFuel)return 'Tank full  ·  ← Red store for hull repair';
    if(pumpCue())return '';
    var tip='Park at the red store for free hull repair';
    if(player.y+PLAYER_H>DECK_ROW*TILE+2)
      return player.hullHintUntil>p3.played||hull<30?tip:'';
    var dx=(nearestTownStationCol()+.5)*TILE-player.x-PLAYER_W/2;
    if(Math.abs(dx)<=SHOP_HALF_W)return 'Land here for free hull repair';
    return dx<0?'←  '+tip:tip+'  →';
  }
  function p3Cue() {
    var alt=lunarAltitude();
    if(alt>28){
      // A flight limit is part of the instruments, even with tips off.
      if(!lunarLaunchReady()){
        if(alt>=lunarCeiling()-14){
          p3Guide='lift';
          return 'Only Tier '+shop.booster.length+' can escape the atmosphere.';
        }
        if(player.liftCutoff)return 'Release thrust, then press again to brake.';
        return '';
      }
      if(!p3.hints)return '';
      if(alt>95)return '←  '+lunarRegion(lunarDestination())+'  →   /   '+Math.max(1,Math.ceil(LUNAR_CROSSING-alt))+' m to orbit';
      return alt>62?'A faint signal overhead. Keep climbing.':'';
    }
    if(isMobile&&p4Fan.touchArmed)return 'Drag to blow air · Tap Air to stow';
    if(!isMobile&&p4Fan.power>.04)return 'Air hose    ·    Aim with the mouse    ·    Release Shift to stop';
    if(siphon.dump)return 'Dumping load';
    if(siphon.passenger)return p3Name(siphon.passenger.id)+' aboard   ·   '+(bathsOpenForTrade()?(isMobile?'Tap Baths in town':'V  Bring to the baths'):upgrades.scoopLevel?'Dump to release':'Fit the Scoop to release');
    if(p3Jet.armed&&!upgrades.scoopLevel&&!siphonTotal())return siphonShopHint();
    if(p3Jet.armed)return isMobile?(!siphonTotal()?'Tap Scoop to fill the jet':'Drag to spray · Tap Jet to stow'):
      (p3Jet.cooling?'Snow cannon':'Hydrojet')+'    /    Hold to spray • X to stow'+(p3.pump>=2?(p3Jet.cooling?' • C thaw':' • C chill'):'');
    if(siphon.equipped)return isMobile?'Tap Scoop again to drill':
      'Scoop on   ·   F to drill   ·   Right click to dump and launch';
    if(!p3.hints)return '';
    var pad=pumpCue();
    if(pad)return pad;
    var down=(player.y+PLAYER_H)/TILE-SKY_ROWS;
    var haul=cargo.length||oilGallons;
    if(atStoreCounter()){
      var enter=isMobile?'Tap Store':gpConnected?'Y':'E';
      if(haul)return isMobile?'Tap Sell ore at the store':enter+'   Sell at the store';
      return isMobile?'Tap Store to browse parts':enter+'   Station Store';
    }
    var clue=typeof valleyCue==='function' && valleyCue();
    if(clue)return isMobile?clue.replace(/^M +/,'Journal → '):clue;
    for(var i=0;i<hollowsSites.length;i++){
      var site=hollowsSites[i];
      if(site.awake>.87 && !site.touched)return site.note;
    }
    if(drilling&&!millOpenForTrade()){
      var vein=world[drilling.r]&&world[drilling.r][drilling.c];
      if(vein&&cargoUnitValue(vein)>0)return oreQuote(vein);
    }
    if(!p3.oreSales&&!p3.oldTown&&!haul&&!tutorialDone&&!ONBOARD_SKIP){
      if(down<.3&&p3Town()){
        var atCut=Math.abs((player.x+PLAYER_W/2)/TILE-(sluiceShaftCol()+.5))<.55;
        if(!atCut)return '';
        p3Guide='dig';
        return isMobile||gpConnected?'Hold ↓ to dig · ↑ to fly':'Hold S to dig    ·    A / D to drive    ·    Space to fly';
      }
      if(down>0&&down<3.8)return isMobile?'Keep holding ↓ to drill':'Keep holding S to drill';
    }
    if(down>188&&down<201&&!upgrades.heatLevel)return 'Ice at 200 m    ·    Fit a heated drill in town for $'+shop.heat[0];
    if(down>253&&down<274&&upgrades.shieldLevel<2)return 'Heat at 270 m    ·    Fit a heat shield or keep a way home';
    if(!p3Town())return '';
    if(isMobile && p3.played<15 && !tutorialDone && !ONBOARD_SKIP && player.y<SKY_ROWS*TILE)return 'Tap Air, then drag to blow snow';
    if(valley&&valley.line&&p3.recall&&p3.hold>5)return (isMobile?'Journal → ':'M    ')+'Ride your line back to '+valley.line.d+' m';
    if(!p3.recall&&depthRecord>=80&&money>=420&&bathsOpenForTrade()&&storeAvailable('recall'))return p3.shells?'Fit a rescue winch at the store':'Earn a shell at the baths for a rescue winch';
    if(isMobile && p3.played<38 && bathsOpenForTrade() && bathGuests.some(function(g){return !g.paid;}))return 'A guest is waiting at Baths';
    if(upgrades.drillLevel===1&&money>=shop.drill[1])return drillModel(2).name+'    ·    $'+shop.drill[1]+' at the store';
    if(millOpenForTrade()&&paydirtUsed()&&!paydirtStored()&&down<=0 &&
       (!paydirt.pending || paydirt.pending.status!=='ready'))return sluiceGuide();
    return '';
  }
  // Recompute the bearing each frame. Both services use the centre of
  // their actual parking area, even at the edge of a zoomed phone view.
  function drawServiceGuide() {
    if (!p3 || !p3.hints || p3Watch || p3Pane || bathFading || lunarActive || player.refueling ||
        onboardingObscured() || itemWheel.open || mobileLandscapeBlocked) return;
    var repair=p3Guide==='hull';
    if(repair ? player.hull>=getMaxHull()||atStoreCounter() : p3.pumpLearned||player.fuel>=maxFuel)return;
    var pad=repair?getShopDoorRect():pumpPadRect();
    var tx=(pad.x+pad.w/2-cam.x)*worldScale;
    var ty=(DECK_ROW*TILE-cam.y)*worldScale;
    var px=(player.x+PLAYER_W/2-cam.x)*worldScale;
    var py=(player.y+PLAYER_H-cam.y)*worldScale;
    var left=18, top=70, bottom=viewH-consoleHeight(true)-24;
    var right=isMobile?DPAD_CX-DPAD_SIZE*.91-18:viewW-18;
    var map=p3El.minimap;
    var mapLeft=map && !map.hidden?viewW-parseFloat(map.style.width)-45:viewW;
    var mapBottom=map && !map.hidden?parseFloat(map.style.height)+70:0;
    // The store already has its own wrench sign and lighted sill. Hand
    // off to those as soon as they are visible beyond the steering pad.
    if(repair && tx>=left && tx<=right && ty>=top && ty<=bottom+10)return;
    // Keep the sign over the canopy when there's headroom. On short
    // screens the open space inside the bay is a better fit.
    var roof=ty-(PUMP_CANOPY+17)*worldScale-8;
    var y=roof>=110 && (tx<mapLeft || roof>mapBottom+50)?roof:ty-10;
    if (Math.abs(px-tx)<36*worldScale && Math.abs(py-ty)<PLAYER_H*worldScale)
      y=Math.min(y,py-PLAYER_H*worldScale-10);
    if (!repair && tx>=left && tx<=right && y>=110 && ty<=bottom+10 &&
        (tx<mapLeft || y>mapBottom+50)) {
      drawServiceArrow(tx,y,Math.PI/2,false);
      return;
    }
    // Intersect the bearing from the tracks with the visible play area.
    // Reserve the upper-right corner for the survey and the right edge
    // for the steering pad, including on a zoomed-in phone.
    var dx=tx-px,dy=ty-py;
    var kx=dx>0?(right-px)/dx:dx<0?(left-px)/dx:Infinity;
    var ky=dy>0?(bottom-py)/dy:dy<0?(top-py)/dy:Infinity;
    var k=Math.max(0,Math.min(1,kx,ky));
    if (dx>0 && px+k*dx>mapLeft && py+k*dy<mapBottom+16)
      k=Math.max(0,(mapLeft-px)/dx);
    drawServiceArrow(px+k*dx,py+k*dy,Math.atan2(dy,dx),repair);
  }

  function drawServiceArrow(x,y,angle,repair) {
    var ux=Math.cos(angle),uy=Math.sin(angle);
    var lift=combatReduceMotion?0:2+2*Math.sin(performance.now()*.005);
    ctx.save();
    // The legend stays upright when the pointer turns.
    var offset=37+18*Math.abs(ux);
    var bx=Math.round(Math.max(34,Math.min(viewW-34,x-ux*offset)));
    var by=Math.round(y-uy*offset);
    ctx.fillStyle='#152226';ctx.lineWidth=3;ctx.strokeStyle=BLD.outline;
    roundRect(ctx,bx-30,by-11,60,22,4,true,true);
    ctx.strokeStyle=repair?'#93e4d1':'#e9b765';ctx.lineWidth=1;ctx.stroke();
    if (repair) {
      ctx.fillStyle='#93e4d1';
      drawRepairWrench(bx-17,by);
    } else {
      ctx.fillStyle='#ffce76';
      ctx.fillRect(bx-23,by-6,8,12);ctx.fillRect(bx-24,by+5,10,2);
      ctx.fillStyle='#152226';ctx.fillRect(bx-21,by-4,4,3);
      ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(bx-15,by);ctx.lineTo(bx-13,by);
      ctx.lineTo(bx-13,by+4);ctx.lineTo(bx-11,by+4);ctx.lineTo(bx-11,by-3);
      ctx.lineTo(bx-14,by-6);ctx.stroke();
    }
    ctx.font='bold 12px '+UI_FONT;ctx.fillStyle='#fff0cf';
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(repair?'HULL':'FUEL',bx+9,by+1);
    ctx.translate(Math.round(x-ux*lift),Math.round(y-uy*lift));
    ctx.rotate(angle);ctx.lineJoin='round';
    ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-14,-12);ctx.lineTo(-14,-5);
    ctx.lineTo(-23,-5);ctx.lineTo(-23,5);ctx.lineTo(-14,5);ctx.lineTo(-14,12);ctx.closePath();
    ctx.strokeStyle=BLD.outline;ctx.lineWidth=4;ctx.stroke();
    ctx.fillStyle=repair?'#72caba':'#ffc14e';ctx.fill();
    ctx.fillStyle=repair?'#c5fff0':'#ffedaa';ctx.beginPath();ctx.moveTo(-2,0);ctx.lineTo(-13,-9);
    ctx.lineTo(-13,-4);ctx.lineTo(-22,-4);ctx.lineTo(-22,0);ctx.fill();
    ctx.restore();
  }
  function p3BathHud() {
    if (typeof bathDeskSync === 'function') bathDeskSync(false);
    var a = p3El, temp = bathThermalTemperature(), ready = bathCanServe();
    var guest = p3InviteCandidate(), guide = bathGuide();
    var enough = bathWater >= BATH_MIN_WATER;
    p3Text(a.stock, a.cash.textContent);
    a.count.parentNode.title='Choose mineral treatments';
    bathVentSync();
    p3Text(a.litres, Math.floor(bathWater / 100) + ' L');
    p3Text(a.heat, bathWater ? temp.toFixed(1) + '°C' : 'Cold');
    p3Lit(a.litres, enough); p3Lit(a.heat, ready);
    a.heat.classList.toggle('hot', temp > 48);
    a.level.style.width = Math.min(100, bathWater / 100) + '%';
    a.needle.style.left = Math.max(1, Math.min(99, (temp - 10) * 2)) + '%';
    var cue = guide.text;
    if (guide.action === 'bell' && guest) cue = 'The next guest will come in shortly. Ring the bell to invite them now.';
    if (guide.action === 'bell' && !guest) cue = 'The bath is ready. Try stirring the water with the paddle.';
    var hint = typeof bathPointHint === 'function' && !bathNoticeT && !guide.action ? bathPointHint() : '';
    if (hint) cue = hint;
    var phase = hearthHand.rack ? 'Fuel rack' : hearthHand.silos ? 'Liquid tanks' :
      bathSpecial ? {brush:'Brush',paddle:'Paddle',poker:'Fire poker'}[bathSpecial] :
      bathTool.mode==='claw' ? 'Claw' : bathTool.mode==='hose' ? (bathTool.shower?'Shower':'Hose') :
      hearthHand.tools ? 'Tools' : !enough ? 'Fill the bath' : temp>48 ? 'Cool the bath' :
      !ready ? (guide.lit?'Heating the water':'Light the boiler') :
      bathGuests.some(function(g){return !g.paid&&!g.revisit;}) ? 'Bath time' :
      bathGuests.some(function(g){return g.revisit&&!g.paid;}) ? 'Free play' : 'Ready for guests';
    if (hint) phase='Around the room';
    if (bathStarFlash && hearthToolTime-bathStarFlash.at<3.4 && !bathNoticeT && !hearthHand.silos && !hearthHand.rack) {
      phase='Bath tricks   '+bathStarsText();
      cue=p3Name(bathStarFlash.id)+' lit a star! '+bathTricks[bathStarFlash.index][1]+
        (bathHouse.stars===31?' completes the set.':' added to the guest book.');
    }
    // Reuse the guidance line for a payment so the transient prize never
    // covers the bucket, a guest, or a tank that's about to be tapped.
    if (p3Loot && p3Loot.n && performance.now()-p3Loot.t<3800 && !bathNoticeT &&
        !hearthHand.silos && !hearthHand.rack && !bathTool.mode && !bathSpecial) {
      phase='Soak complete';
      cue=p3Loot.name+' paid $'+(p3Loot.n*BATH_VISIT.pay)+' and left '+
        (p3Loot.n===1?'a pearl shell.':p3Loot.n+' pearl shells.');
    }
    if (bathDesk && !bathNoticeT) {
      phase = bathDesk === 'guests' ? 'Guest book' : 'Workshop';
      cue = bathDesk === 'guests' ? 'Keep a friend after a soak or invite a past visitor back to play.' :
        bathDesk === 'stones' ? 'Spend shells or materials to unlock a treatment permanently.' :
        bathDesk === 'supply' ? 'The tap and hose share your water reserves.' :
        'Tap the room to try your new equipment. You can move it by hand.';
    }
    p3Text(a.phase, phase);
    p3Text(a.teach, cue);
    a.steam.classList.toggle('tray', hearthHand.rack || hearthHand.silos);
    a.bell.hidden = !guest;
    if (guest) p3Text(a.bell.querySelector('span'), 'Invite ' + p3Name(guest.id));
    p3Text(a.guestlist, bathGuests.map(function (g) {
      return p3Name(g.s.id) + '  ' + bathGuestStatus(g);
    }).join('\n') || '$' + BATH_VISIT.pay + ' + 1 shell per guest');
  }
  function p3Refresh(){
    if (!p3||!player||introPhase!=='done'){if(p3UI)p3UI.hidden=true;return;}
    if(!p3UI)p3Build();
    if(cargoManifestOpen)return; // The cargo hold owns the desk until closed.
    var hide=gameWon||gameOver||ledgerOpen||shopState!=='closed'||itemWheel.open||mobileLandscapeBlocked||bathFading;
    if(isMobile && hide && !p3UI.hidden)releaseFieldTouch();
    if(p3UI.hidden!==hide)p3UI.hidden=hide;
    if(storePreviewPending&&!hide&&!gamePaused){
      storePreviewPending=false;
      storeVisit();
    }
    if(!hide && p3Pane==='exhaust')storeExhaustFrame();
    sluiceStationRefresh();
    if(hide || p3Pane) return;
    var now=performance.now();if(now-p3LastHud<87)return;p3LastHud=now;
    var a=p3El;
    // Let the instruments recede as the flight leaves the valley. The
    // pause control and the touch pad remain usable throughout the climb.
    var retreat=!bathMode && !combatReduceMotion && lunarLaunchReady()?lunarEase((lunarAltitude()-116)/12):0;
    if (retreat || a.game.style.opacity) a.game.style.opacity=retreat?String(1-retreat):'';
    if (a.game.inert!==(retreat>.88)) a.game.inert=retreat>.88;
    if (!bathMode && a.lodge) a.lodge.hidden=true;
    a.bath.hidden=!bathsOpenForTrade();
    a.wash.hidden=!millOpenForTrade();
    var atStore=atStoreCounter();
    a.rig.hidden=!atStore;
    a.count.parentNode.disabled=!bathMode&&!atStore;
    a.shells.hidden=!bathMode&&!bathsOpenForTrade()&&!p3.shells;
    a.outdoors.hidden=bathMode;a.warm.hidden=!bathMode;
    var height=Math.max(52,Math.round(consoleHeight()));
    if(p3UI.style.getPropertyValue('--rail')!==height+'px') p3UI.style.setProperty('--rail',height+'px');
    p3UI.className=(bathMode?'inside ':'')+(p3Watch&&!bathMode?'watch ':'')+(isMobile?'mobile':'');
    p3Text(a.cash,'$'+money.toLocaleString('en-US'));p3Text(a.count,p3.shells);
    if(bathMode){p3BathHud();return;}
    watchHud();
    valleyMini(a.minimap);
    if(isMobile){
      p3Lit(a.air,p4Fan.touchArmed);
      var closer=zoomMode==='in';
      if(a.zoom.dataset.mode!==zoomMode){
        a.zoom.dataset.mode=zoomMode;
        a.zoom.innerHTML=p3Icon(closer?'wide':'zoom');
        a.zoom.title=closer?'Zoom out':'Zoom in';
      }
      var eyeLabel=p3Watch?'Show instruments':'Hide instruments';
      if(a.hide.title!==eyeLabel)a.hide.title=eyeLabel;
    }
    a.count.parentNode.title='Shed shells unlock special tools';
    var mins=Math.floor(timeOfDay*1440)%1440;
    p3Text(a.clock,'Day '+p3.day+'  ·  '+('0'+Math.floor(mins/60)).slice(-2)+':'+('0'+mins%60).slice(-2));
    var wind=p4WindSpeed(), speed=Math.round(Math.abs(wind)*3.6/TILE);
    p3Text(a.wind,(speed?(wind<0?'← ':'→ ')+speed+' km/h':'Calm'));
    a.wind.classList.toggle('gust',surfaceWind.pulse>0);
    var sym=weather.pcp>.04?(rain.climate.kind==='snow'?'snow':'weather'):computeSunY(timeOfDay)>0?'sun':'moon';
    if(a.sun.dataset.symbol!==sym){a.sun.dataset.symbol=sym;a.sun.innerHTML=p3Icon(sym);}
    var fuel=Math.round(player.fuel/maxFuel*100),hull=hullPercent();
    p3Text(a.fuel,fuel+'%'); p3Text(a.hull,hull+'%');
    a.fbar.style.width=fuel+'%';a.hbar.style.width=hull+'%';
    // The descent often extends well beyond a single climb on diesel.
    // Keep usable fuel visible. A charged winch makes that trip optional.
    var winched=p3.recall&&p3.hold<=0&&player.y>SKY_ROWS*TILE+2;
    p3Guide='';
    var home=winched?{needed:0,low:p3LowTank(),unknown:false}:fuelHomeReading(),warn=p3FuelCue(home);
    var tripLabel=winched?(isMobile?'Tap Return to winch home with cargo':'U to winch home with cargo'):home.unknown?'Return route unknown':home.needed>0 ?
      'About '+home.percent+'% to the depot'+(home.digging?' with digging':'')+
      (reserveFuel?' after reserves':''):'';
    a.homeFuel.hidden=home.unknown || home.needed<1 || lunarAltitude()>28;
    if(!a.homeFuel.hidden)a.homeFuel.style.left=Math.min(100,home.percent)+'%';
    a.fuel.parentNode.title=tripLabel;
    var low=home.low||p3LowTank();
    p3Lit(a.fbar,low);p3Lit(a.fuel,low);
    p3Lit(a.hbar,hull<30);p3Lit(a.hull,hull<30);
    var d=Math.floor((player.y+PLAYER_H-SKY_ROWS*TILE+.1)/TILE);
    p3Text(a.depth.firstChild,d<-1?'Altitude':'Depth');p3Text(a.depth.lastChild,(d<-1?-d:Math.max(0,d))+' m');
    var used=cargoUsed();
    var bulk=paydirtUsed(),limit=paydirtCapacity(),total=siphonTotal();
    p3SupplyReadings(a,bulk,limit,total);
    p3Text(a.load,used+' / '+maxCargo);
    var loadValue=cargo.reduce(function(n,unit){return n+cargoUnitValue(unit);},0);
    p3Text(a.load.previousElementSibling,'Cargo'+(loadValue&&loadValue<10000&&viewW>800?'  '+cargoPrice(loadValue):''));
    a.cargo.title=used+' / '+maxCargo+' ore slots'+(millOpenForTrade()?'  ·  '+bulk+' / '+limit+' scoops':'');
    p3Lit(a.rig,!!(cargo.length||oilGallons));
    p3Text(a.rig.querySelector('span'),cargo.length||oilGallons?'Sell ore':'Store');
    p3Lit(a.cargo,used>=maxCargo);
    var waiting=bathGuests.filter(function(g){return !g.paid;}).length;
    p3Lit(a.bath,waiting>0);p3Text(a.bath.querySelector('span'),'Baths'+(waiting?(isMobile?' ':' · ')+waiting:''));
    p3Lit(a.scoop,siphon.equipped);p3Lit(a.jet,p3Jet.armed);p3Lit(a.cold,p3Jet.cooling);
    a.scoop.hidden=!upgrades.scoopLevel&&!atStoreCounter()&&!total&&!siphon.passenger&&!p3Jet.armed&&!(player.waterFrac>.02);
    p3Text(a.scoop.querySelector('span'),upgrades.scoopLevel?'Scoop':'Scoop $'+shop.scoop[0]);
    a.scoop.title=upgrades.scoopLevel?(siphon.equipped?'Switch back to the drill':'Swap the drill for the Scoop'):siphonShopHint();
    a.gate.hidden=!millOpenForTrade()||!p3AtGate()||!p3.cistern;
    p3Text(a.gate.querySelector('span'),(p3Gate?'Close':isMobile?'Gate':'Spillway')+(isMobile?'\n':' ')+Math.ceil(p3.cistern/100)+' L');
    p3Lit(a.gate,p3Gate);
    a.jet.hidden=!p3.pump;a.cold.hidden=!(p3.pump>=2 && p3Jet.armed);
    a.line.hidden=!p3.recall||d<1;a.line.disabled=p3.hold>0;
    a.dump.hidden=!upgrades.scoopLevel||!(total||siphon.passenger);
    a.tank.hidden=!(total||siphon.equipped||p3Jet.armed);
    var tank=liquidCatalog[siphon.selected];
    p3Text(a.tank.querySelector('span'), tank.name+(isMobile?'\n':' ')+p3Litres(siphon.tank[siphon.selected])+' L');
    var bearing=p3.signal?pearlBearing():'';a.tip.hidden=!bearing;
    p3Text(a.tip.querySelector('span'),bearing);
    // A low tank takes priority on the way home. Once the rig actually
    // stops for repair, show its progress before resuming fuel directions.
    var repair=p3HullCue(hull,atStore);
    if(repair&&(!warn||(atStore&&Math.abs(player.vx)<=5))){
      p3Guide='hull';
      warn=repair;
    }
    var str=warn||p3Cue();a.cue.hidden=!str;p3Text(a.instruction,str);
    a.lift.hidden=p3Guide!=='lift';
    a.cue.classList.toggle('lift-limit',!a.lift.hidden);
    if(!a.lift.hidden){
      p3Text(a.lift,'Lift engines '+upgrades.boosterLevel+'/'+shop.booster.length);
      a.lift.style.setProperty('--lift',100*upgrades.boosterLevel/shop.booster.length+'%');
    }
    a.skip.hidden=p3Guide!=='dig';
    a.cue.classList.toggle('opening',!a.skip.hidden);
    a.cue.classList.toggle('fuel-warning',p3Guide!=='hull'&&(!!warn||p3Guide==='fuel'));
    a.cue.classList.toggle('hull-guide',p3Guide==='hull');
    if(isMobile && str)a.tip.hidden=true;
  }
