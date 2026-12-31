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
    siphon.tank[0]=WASH_CAPACITY;
    money=1850; sluicePreviewLoad();
    zoomMode='out';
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
    if (paydirt.water<WASH_CAPACITY && !siphon.tank[0] && !paydirt.pending) {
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
    } else if (paydirt.water<WASH_CAPACITY) {
      var moved=Math.min(WASH_CAPACITY-paydirt.water,siphon.tank[0]);
      if (!moved || siphon.dump) {showMsg(sluiceGuide());return;}
      siphon.tank[0]-=moved; paydirt.water+=moved; paydirt.revision++;
      sfxPlay('water-fill',{gain:.24+.31*Math.sqrt(moved/WASH_CAPACITY),rate:.93}); saveNow('sluice-fill');
    } else if (!washBed || !washBed.ready) {
      if (washBed && washBed.error) {
        washRetire(washBed);washBed=null;
        showMsg('Trying WebGPU water again.');
      } else showMsg('Starting water.');
    } else if (!washBed.feeding && !washBed.rinse && !washBed.clean && !washBed.lifting) {
      if (washBed.fed<washBed.feedList.length) return;
      if (!paydirtUsed() && !paydirtStored()) {
        if (p) {sluiceCleanOut();return;}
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
      button.addEventListener(type,function(e){washHatchRelease('gate:'+e.pointerId);});
    });
    button.addEventListener('keydown',function(e){
      if (e.key!=='Enter' && e.key!==' ') return;
      e.preventDefault();e.stopPropagation();
      if (!e.repeat) press('gate-key');
    });
    button.addEventListener('blur',function(){washHatchRelease('gate-key');});
    button.addEventListener('click',function(e){
      e.preventDefault();e.stopPropagation();
      // Assistive technology can activate a button without a pointer.
      if (!e.detail && !e.pointerType) {
        if (washBed && washBed.feeding==='assist') washHatchRelease('assist');
        else press('assist');
      }
    });
  }
  function setupSluiceStation(area) {
    var panel=document.createElement('div');
    panel.id='gm-sluice-panel'; panel.hidden=true;
    panel.setAttribute('role','group'); panel.setAttribute('aria-label','Sluice platform');
    panel.innerHTML='<div class="hc-group">'+
      '<div id="gm-sluice-status"><small></small><b></b></div>'+
      '<button type="button" id="gm-sluice-action" class="lit" aria-keyshortcuts="p"><span></span><kbd>P</kbd></button>'+
      '<div id="gm-sluice-flow"></div>'+
      '<button data-hc="sluice-clean" id="gm-sluice-clean" aria-keyshortcuts="Shift+P" title="Clean the current load · Shift + P">Clean out</button>'+
      '<button data-hc="tray" id="gm-sluice-add" title="Fit another tray below the last one"></button>'+
      '<button data-hc="sluice-finds" id="gm-sluice-finds" aria-expanded="false">Finds</button></div>'+
      '<div id="gm-sluice-log" hidden></div>';
    area.appendChild(panel);
    sluiceStationDOM={panel:panel,title:panel.querySelector('small'),detail:panel.querySelector('b'),
      action:panel.querySelector('#gm-sluice-action'),add:panel.querySelector('#gm-sluice-add'),
      flow:panel.querySelector('#gm-sluice-flow'),clean:panel.querySelector('#gm-sluice-clean'),
      finds:panel.querySelector('#gm-sluice-finds'),log:panel.querySelector('#gm-sluice-log')};
    setupSluiceFlow(sluiceStationDOM.flow);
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
  function sluiceStationRefresh() {
    var d=sluiceStationDOM;
    if (!d) return;
    var on=sluiceStationCanOpen() && !p3Watch;
    if (d.panel.hidden===on) {
      d.panel.hidden=!on;
      if (!on) {washHatchRelease();sluiceWheel=null;d.flow.stopDrag();d.log.hidden=true;sluiceFinds(false);}
    }
    if (!on) return;
    d.panel.classList.toggle('low',viewH<500);
    var p=paydirt.pending, ready=p && p.status==='ready';
    var n=paydirtUsed()+paydirtStored(), full=paydirt.water===WASH_CAPACITY;
    var cost=sluiceUpgradeCost();
    var b=washBed, error=full && b && b.error;
    var starting=full && !(b && b.ready), pouring=p && b && b.fed<b.feedList.length;
    var turning=b && (b.rinse || b.lifting || b.clean);
    var motion=b && b.clean ? (b.clean.close>=0?'Resetting':'Tipping') : 'Draining';
    var label=ready?'Collect $'+p.value.toLocaleString():!full?'Fill tank':
      error?'Retry water':starting?'Starting water':turning?motion:pouring?'Restoring':
      b.feeding?'Dumping':n && washRigMouth()<WASH_LEFT+8?'Roll right':n?'Hold to dump':p?'Clean out':sluicePreview?'Hold to dump':'Bin empty';
    d.action.classList.toggle('feeding',!!(b && b.feeding));
    var level=b && b.feeding ? Math.round(100*n/(n+b.released)) : -1;
    if (level!==d.level) {
      d.level=level;
      d.action.style.setProperty('--remaining',Math.max(0,level)+'%');
    }
    p3Text(d.action.firstChild,label);
    d.action.disabled=!!(full && !ready && !error && (starting || pouring || turning || (!n && !p && !sluicePreview)));
    var supply=full && !error && !ready && !turning;
    p3Text(d.title,supply ? n.toLocaleString()+(n===1?' scoop left':' scoops left') :
      paydirt.trays+' trays  ·  '+(full?'30 L':Number((paydirt.water/100).toFixed(1))+' / 30 L'));
    p3Text(d.detail,ready?washCount(p,true)+' / '+washCount(p,false)+' caught':
      error?'WebGPU required':starting?'Tank full':p?(b.clean?washCount(p,true)+' in pan':washSum(b.caught)+' in grooves'):
      full ? (!paydirt.valve?'Valve closed':n?'Water running':'Drill for earth') : siphon.tank[0] ? Math.ceil(siphon.tank[0]/100)+' L aboard' :
      upgrades.scoopLevel ? 'Scoop pond water' : 'Scoop $'+shop.scoop[0]+' at store');
    sluiceFlowRefresh(d.flow,full,!!error,!!turning);
    d.clean.hidden=!supply || !p || !n;
    d.clean.disabled=!!(pouring || starting || (b && b.feeding));
    d.add.hidden=!!p || paydirt.trays>=5;
    d.add.disabled=money<cost || !!(b && b.feeding);
    p3Text(d.add,'+ Tray  $'+cost.toLocaleString());
    if (!d.log.hidden) sluiceFinds(false);
  }
