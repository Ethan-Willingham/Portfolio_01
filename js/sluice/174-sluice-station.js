  // The sluice is a landing, with the same world controls as the fuel pad.
  // No modal owns input or stops the surface clock.
  var sluicePreview=/[?&]cascade=1(?:&|$)/.test(window.location.search);
  var sluiceStationDOM=null;
  function sluicePreviewLoad() {
    paydirt.held.topsoil=25; paydirt.held['river-gravel']=11;
    paydirt.discovered.topsoil=paydirt.discovered['river-gravel']=true;
    paydirt.revision++;
  }
  function sluicePreviewStart() {
    if (!sluicePreview || !SAVE_DISABLED) return;
    p3.oreSales=MILL_TRADE;
    upgrades.scoopLevel=1;
    siphon.tank[0]=WASH_CAPACITY+500;
    money=1850; sluicePreviewLoad();
    var deck=sluicePlatform();
    player.x=player.renderX=deck.x+deck.w*.5-PLAYER_W*.5;
    player.y=player.renderY=deck.y-PLAYER_H;
    player.vx=player.vy=0; player.onGround=true;
    cam.snap=true; updateCamera();
  }
  function sluiceStationCanOpen() {
    return introPhase==='done' && millOpenForTrade() && !mobileLandscapeBlocked &&
      !lunarActive && !p3Pane && !bathFading && !seamCreditsOn && !seamExtractTiles &&
      siphonAvailable() && playerOnSluicePlatform();
  }
  function sluiceAudible() {
    return !bathMode && !lunarActive && Math.abs(player.x-sluiceAnchorX()-200)<450 &&
      player.y<DECK_ROW*TILE+TILE && player.y>sluiceTop()-200;
  }
  function isPointOnSluice(x,y) {
    var local=x-sluiceAnchorX();
    return local>=0 && local<=395 && y<=DECK_ROW*TILE &&
      y>=sluiceTop()-(local<47 ? 52 : 0);
  }
  function sluiceGuide() {
    var deck=sluicePlatform();
    if (!millOpenForTrade() || !deck) return millClosedHint();
    if (paydirt.water<WASH_CAPACITY && !paydirt.running && !siphon.tank[0] && !(paydirt.pending && paydirt.pending.status==='ready')) {
      if (!upgrades.scoopLevel) return siphonShopHint();
      return (isMobile?'Tap Scoop':'F to scoop')+'  ·  Bring '+Math.ceil((WASH_CAPACITY-paydirt.water)/100)+' L of pond water to the high grate left of town.';
    }
    var dx=deck.x+deck.w*.5-player.x-PLAYER_W/2;
    return Math.abs(dx)<deck.w*.5 ? 'Land on the grate beside the high tank.' :
      'Fly '+Math.ceil(Math.abs(dx)/TILE)+' m '+(dx<0?'left':'right')+' and land beside the high tank.';
  }
  function sluiceUpgradeCost() { return paydirt.trays===3 ? 450 : 1200; }
  function sluiceAddTray() {
    if (!sluiceStationCanOpen() || paydirt.pending || (washBed && washBed.feeding) || paydirt.trays>=5) return;
    var cost=sluiceUpgradeCost();
    if (money<cost) {showMsg('Another tray costs $'+cost.toLocaleString()+'.');return;}
    money-=cost; paydirt.trays++; paydirt.revision++;
    // Raise the rack and its live contents together. The next tray fits
    // between the former outlet and the sump. No drain or free refill.
    if (washBed) {
      washBed.trays.push(washGeometry(paydirt.trays-1));
      washBed.sump+=WASH_PITCH;
      washBed.hits.push(0); washBed.caught.push(0);
      if (washBed.ready) washBed.model.setCascadeCount(paydirt.trays);
    }
    player.y=player.renderY=sluiceTop()-PLAYER_H;
    sfxPlay('ui-confirm'); saveNow('sluice-tray');
  }
  // Move water on the game clock. A press owns one operation, even when
  // the receiving tank fills before the player lets go.
  function sluiceRelease(owner) {
    if (sluiceTransfer && (owner==null || sluiceTransfer.owner===owner)) {
      var moved=sluiceTransfer.moved;
      sluiceTransfer=null;
      if (moved) saveNow('sluice-fill');
    }
    washHatchRelease(owner);
  }
  function sluiceTransferStep(dt) {
    if (!sluiceStationCanOpen() || siphon.dump) {sluiceRelease();return;}
    var t=sluiceTransfer;
    t.carry+=dt*3600;
    var moved=Math.min(Math.floor(t.carry),WASH_CAPACITY-paydirt.water,siphon.tank[0]);
    if (moved>0) {
      if (!t.moved) sfxPlay('water-fill',{gain:.50,rate:.93});
      t.carry-=moved;
      t.moved+=moved;
      siphon.tank[0]-=moved;
      paydirt.water+=moved;
      if (paydirt.water===WASH_CAPACITY) paydirt.spilled=false;
      if (washBed) washBed.head+=moved*WASH_UNIT;
      paydirt.revision++;
    }
    if (!siphon.tank[0] || paydirt.water===WASH_CAPACITY) sluiceRelease(t.owner);
  }
  function sluiceToggleWater() {
    var b=washBed;
    if (!sluiceStationCanOpen() || (b && (b.rinse || b.clean || b.lifting))) return;
    if (paydirt.water<WASH_CAPACITY && !paydirt.running) {showMsg('Hold to fill the sluice tank first.');return;}
    if (b && b.error) {
      washRetire(b);washBed=null;
      showMsg('Trying WebGPU water again.');
    } else {
      if (!paydirt.valve) {showMsg('Move the valve above 0% to start water.');return;}
      paydirt.running=!paydirt.running;
      if (!paydirt.running) washHatchRelease();
      paydirt.revision++;
      sfxPlay('metal-latch',{gain:.36,rate:paydirt.running?1.15:.9});
      saveNow('sluice-water');
    }
    sluiceStationRefresh();
  }
  function sluiceStationAction(owner) {
    if (!sluiceStationCanOpen()) {showMsg(sluiceGuide());return;}
    var p=paydirt.pending;
    if (p && p.status==='ready') {
      if (sluiceStationDOM && !sluiceStationDOM.log.hidden) sluiceFinds(true);
      if (washBed) washBed.pan=null;
      var result=paydirtClaim(), missed=washCount(result,false)-washCount(result,true);
      if (result.value) sfxPlay('sell-total');
      else sfxPlay('metal-latch',{gain:.23,rate:.74});
      if (sluicePreview && SAVE_DISABLED && !paydirtUsed()) sluicePreviewLoad();
      var rare=result.results.find(function(r){return r.rarity==='rare' || r.rarity==='exceptional';});
      showMsg('Pan  +$'+result.value.toLocaleString()+(rare?'  ·  '+rare.name:'')+
        (missed?'  ·  '+missed+' back in storage':''));
    } else if (paydirt.water<WASH_CAPACITY && !paydirt.running) {
      if (!siphon.tank[0] || siphon.dump) {showMsg(sluiceGuide());return;}
      if (owner && !sluiceTransfer) sluiceTransfer={owner:owner,carry:0,moved:0};
    } else if (washBed && washBed.error) {
      sluiceToggleWater();
    } else if (p && !paydirtUsed() && !paydirtStored()) {
      sluiceCleanOut();
    } else if (!paydirt.running) {
      sluiceToggleWater();
    } else if (!washBed || !washBed.ready) {
      showMsg('Starting water.');
    } else if (!washBed.feeding && !washBed.rinse && !washBed.clean && !washBed.lifting) {
      if (washBed.fed<washBed.feedList.length) return;
      if (!paydirtUsed() && !paydirtStored()) {
        if (!sluicePreview || !SAVE_DISABLED) {showMsg('Drill dirt or stone to fill your earth bin.');return;}
        sluicePreviewLoad();
      }
      if (owner) washHatchOpen(washBed,owner);
      else showMsg('Hold the dump button to open the hatches.');
    }
    sluiceStationRefresh();
  }
  function sluiceCleanOut() {
    var b=washBed,p=paydirt.pending;
    if (!sluiceStationCanOpen() || !b || !p || b.feeding) return;
    washLift(b,p);
    sluiceStationRefresh();
  }
  // Handle the whole press here. The HUD's normal click-on-release
  // would otherwise turn a long press into a second action on lift.
  function sluiceBindGate(button) {
    function press(owner) {
      if (!button.disabled && !sluiceStationDOM.panel.hidden) p3Action('wash',owner);
    }
    button.addEventListener('pointerdown',function(e){
      if (e.button!==0 || button.disabled) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      press('gate:'+e.pointerId);
    });
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(type){
      button.addEventListener(type,function(e){sluiceRelease('gate:'+e.pointerId);});
    });
    button.addEventListener('keydown',function(e){
      if (e.key!=='Enter' && e.key!==' ') return;
      e.preventDefault();e.stopPropagation();
      if (!e.repeat) press('gate-key');
    });
    button.addEventListener('blur',function(){sluiceRelease('gate-key');});
    button.addEventListener('click',function(e){
      e.preventDefault();e.stopPropagation();
      // Assistive technology can activate a button without a pointer.
      if (!e.detail && !e.pointerType) {
        if ((sluiceTransfer && sluiceTransfer.owner==='assist') ||
            (washBed && washBed.feeding==='assist')) sluiceRelease('assist');
        else press('assist');
      }
    });
  }
  function sluiceGauge(id,label,icon) {
    var name=id==='dirt'?label:label+' water tank';
    return '<div class="gm-gauge" id="gm-sluice-'+id+'" role="meter" aria-label="'+name+'">'+
      '<small>'+p3Icon(icon)+'<span>'+label+'</span></small><b></b><i><u></u></i></div>';
  }
  function sluiceReadGauge(g,value,capacity,unit) {
    if (g.reading===value && g.capacity===capacity) return;
    g.reading=value;g.capacity=capacity;
    var text=value+' / '+capacity+unit;
    g.classList.toggle('compact',text.length>12);
    p3Text(g.querySelector('b'),text);
    g.style.setProperty('--level',Math.min(100,value*100/capacity)+'%');
    g.setAttribute('aria-valuemax',capacity);
    g.setAttribute('aria-valuenow',value);
    g.setAttribute('aria-valuetext',unit?text:text+' scoops');
  }
  function setupSluiceStation(area) {
    var panel=document.createElement('div');
    panel.id='gm-sluice-panel'; panel.hidden=true;
    panel.setAttribute('role','group'); panel.setAttribute('aria-label','Sluice platform');
    panel.innerHTML='<div class="hc-group">'+
      '<div class="gm-pair gm-tanks">'+sluiceGauge('miner','Miner','burst')+
      '<button type="button" id="gm-sluice-transfer" title="Hold to move water from the miner to the sluice. Release to stop."><span></span><kbd>P</kbd>'+p3Icon('arrow')+'</button>'+
      sluiceGauge('tank','Sluice','burst')+'</div>'+
      '<div class="gm-pair gm-water"><div id="gm-sluice-flow"></div>'+
      '<button type="button" data-hc="sluice-run" id="gm-sluice-run"><span></span><kbd>P</kbd></button></div>'+
      '<div class="gm-pair gm-hopper">'+sluiceGauge('dirt','Dirt bin','scoop')+
      '<button type="button" id="gm-sluice-action"><span></span><kbd>P</kbd></button></div>'+
      '<div class="gm-pair gm-extras">'+
      '<button data-hc="sluice-clean" id="gm-sluice-clean" aria-keyshortcuts="Shift+P" title="Clean the current load · Shift + P">Clean out</button>'+
      '<button data-hc="tray" id="gm-sluice-add" title="Fit another tray below the last one"></button>'+
      '<button data-hc="sluice-finds" id="gm-sluice-finds" aria-expanded="false">Finds<small id="gm-sluice-status"></small></button></div></div>'+
      '<div id="gm-sluice-log" hidden></div>';
    area.appendChild(panel);
    function part(id) {return panel.querySelector('#gm-sluice-'+id);}
    sluiceStationDOM={panel:panel,status:part('status'),miner:part('miner'),tank:part('tank'),dirt:part('dirt'),
      transfer:part('transfer'),run:part('run'),action:part('action'),add:part('add'),flow:part('flow'),
      clean:part('clean'),finds:part('finds'),log:part('log')};
    setupSluiceFlow(sluiceStationDOM.flow);
    sluiceBindGate(sluiceStationDOM.transfer);
    sluiceBindGate(sluiceStationDOM.action);
  }
  function sluiceFinds(toggle) {
    var d=sluiceStationDOM;
    if (toggle) d.log.hidden=!d.log.hidden;
    d.finds.setAttribute('aria-expanded',String(!d.log.hidden));
    if (d.log.hidden) return;
    var p=paydirt.pending, lines=[];
    if (p) {
      if (p.status==='washing') {
        lines.push('Clean out tips the ribbed mats into the pan.\nLoose material returns to storage.');
      } else lines.push('In the pan');
      var catches={};
      p.results.forEach(function(row) {
        var entry=catches[row.label] || (catches[row.label]={n:0,value:0});
        entry.n+=row.count;entry.value+=row.count*row.value;
      });
      Object.keys(catches).forEach(function(name) {
        var row=catches[name];
        lines.push(row.n+' × '+name+'   $'+row.value.toLocaleString());
      });
      if (!p.results.length && p.status==='ready') lines.push('No catches yet');
    }
    lines.push('Specimens');
    var ids=Object.keys(paydirt.finds);
    if (!ids.length) lines.push('No specimens collected yet');
    ids.forEach(function(id) {lines.push(paydirt.finds[id].count+' × '+paydirtLoot(id).name);});
    p3Text(d.log,lines.join('\n'));
  }
  function sluiceButton(button,label,enabled,primary) {
    p3Text(button.firstChild,label);
    var disabled=!enabled;
    if (button.disabled!==disabled) button.disabled=disabled;
    if (button.classList.contains('lit')!==!!primary) {
      button.classList.toggle('lit',!!primary);
      if (primary) button.setAttribute('aria-keyshortcuts','P');
      else button.removeAttribute('aria-keyshortcuts');
    }
  }
  // Both the platform and the field instruments follow the sight glass.
  // Water out on the trays is still in the circuit, but not in this tank.
  function sluiceHeadLitres() {
    return washBed ?
      Math.round(washBed.head*WASH_CAPACITY/WASH_RESERVE/10)/10 : paydirt.water/100;
  }
  function sluiceStationRefresh() {
    var d=sluiceStationDOM;
    if (!d) return;
    var on=sluiceStationCanOpen() && !p3Watch;
    if (d.panel.hidden===on) {
      d.panel.hidden=!on;
      if (!on) {sluiceRelease();sluiceWheel=null;d.flow.stopDrag();d.log.hidden=true;sluiceFinds(false);}
    }
    if (!on) return;
    d.panel.classList.toggle('low',viewH<500);
    var p=paydirt.pending, ready=p && p.status==='ready';
    var held=paydirtUsed(),stored=paydirtStored(),n=held+stored,full=paydirt.water===WASH_CAPACITY;
    var charged=full || paydirt.running;
    var cost=sluiceUpgradeCost(),b=washBed,error=!!(charged && b && b.error);
    var starting=charged && !(b && b.ready), pouring=p && b && b.fed<b.feedList.length;
    var turning=b && (b.rinse || b.lifting || b.clean);
    var motion=b && b.clean ? (b.clean.close>=0?'Resetting':'Tipping') : 'Draining';
    var feeding=b && b.feeding, clean=p && !n && !ready;
    var running=paydirt.running && !error && !turning;
    var head=sluiceHeadLitres();
    var available=!!siphon.tank[0] && !siphon.dump;
    sluiceReadGauge(d.miner,siphon.tank[0]/100,siphon.capacity/100,' L');
    sluiceReadGauge(d.tank,head,WASH_CAPACITY/100,' L');
    if (!p || !d.stock || stored>d.stock) d.stock=stored;
    var reserve=!held && (stored || (p && d.stock));
    var source=reserve?'Stored dirt':'Dirt bin';
    if (d.dirt.getAttribute('aria-label')!==source) {
      d.dirt.setAttribute('aria-label',source);
      p3Text(d.dirt.querySelector('span'),reserve?'Stored':'Dirt bin');
    }
    sluiceReadGauge(d.dirt,reserve?stored:held,reserve?d.stock:paydirtCapacity(),'');
    var shortage=((WASH_CAPACITY-paydirt.water)/100).toFixed(2);
    var fillText=full ? (washGust()>.06 ? 'High wind' : head<30 ? (30-head).toFixed(1)+' L on trays' : 'Tank full') :
      paydirt.running ? shortage+' L lost' :
      paydirt.spilled && !sluiceTransfer ? (available?'Fill ':'Need ')+shortage+' L' :
      !available ? (upgrades.scoopLevel?'Scoop water':'Scoop $'+shop.scoop[0]) : sluiceTransfer?'Filling':'Hold to fill';
    var transferHint=paydirt.spilled ?
      (paydirt.running?'Stop water to refill. ':'Hold to refill. ')+shortage+' L missing from the circuit.' :
      'Hold to move water from the miner to the sluice. Release to stop.';
    if (d.transfer.title!==transferHint) d.transfer.title=transferHint;
    var canFill=!charged && available && !ready && !turning;
    sluiceButton(d.transfer,fillText,canFill,canFill);
    d.transfer.classList.toggle('feeding',!!sluiceTransfer);
    var canRun=charged && !turning && (error || paydirt.valve>0);
    var waterText=error?'Retry water':turning?'Paused':!paydirt.valve?'Set valve':running?'Stop water':
      paydirt.spilled?'Refill first':'Start water';
    sluiceButton(d.run,waterText,canRun,canRun && !running && !ready && (!clean || error));
    d.run.classList.toggle('running',!!running);
    d.flow.classList.toggle('closed',!paydirt.valve && full && !turning);
    sluiceFlowRefresh(d.flow,!!error,!!turning);
    var label=ready?'Collect $'+p.value.toLocaleString():turning?motion:pouring?'Restoring':
      starting && running?'Starting':feeding?'Dumping':clean?'Clean out':
      n && washRigMouth()<WASH_LEFT+8?'Roll right':n || sluicePreview?'Hold to dump':'Bin empty';
    var enabled=ready || (charged && !starting && !turning && !pouring &&
      (clean || (running && (n || sluicePreview))));
    sluiceButton(d.action,label,enabled,enabled);
    d.action.classList.toggle('feeding',!!feeding);
    p3Text(d.status,ready?washCount(p,true)+' caught':error?'No GPU':p && b ?
      (b.clean?washCount(p,true)+' in pan':washSum(b.caught)+' in grooves'):paydirt.trays+' trays');
    d.clean.hidden=!b || !!error || !!ready || !p || (charged && !n);
    d.clean.disabled=!!(pouring || starting || turning || feeding);
    d.add.hidden=!!p || paydirt.trays>=5;
    d.add.disabled=money<cost || !!(feeding || sluiceTransfer);
    p3Text(d.add,'+ Tray $'+cost.toLocaleString());
    if (!d.log.hidden) sluiceFinds(false);
  }
