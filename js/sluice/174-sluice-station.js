  var sluiceStationOpen = false;
  var sluiceStationSelected = null;
  var sluiceStationDOM = null;
  var sluiceStationSignature = '';
  var sluiceStationLast = null;

  function sluiceStationNear() {
    return player && Math.abs(player.x - stationCenterCol() * TILE) < TILE * 26 &&
      player.y > (SKY_ROWS - 14) * TILE && player.y < (SKY_ROWS + 3) * TILE;
  }
  function sluiceStationCanOpen() {
    return introPhase === 'done' && !gamePaused && !mobileLandscapeBlocked && millOpenForTrade() &&
      !gameOver && !gameWon && !shopOpen && shopState === 'closed' &&
      !bathMode && !ledgerOpen && !cargoManifestOpen && !itemWheel.open &&
      !seamCreditsOn && !seamExtractTiles && sluiceStationNear();
  }
  function isPointOnSluice(x, y) {
    var hx = sluiceAnchorX(), ground = DECK_ROW * TILE;
    var dx = x - hx;
    if (y > ground + 8 || dx < -12 || dx > 414) return false;
    var top = dx < 113 ? -138 : dx < 360 ? sluiceLip(dx) - 9 : -50;
    return y >= ground + top;
  }
  function sluiceStationText(id, text) {
    var el = document.getElementById(id);
    if (el && el.textContent !== text) el.textContent = text;
  }
  function setupSluiceStation() {
    if (sluiceStationDOM) return;
    var area = canvas.parentNode;
    var panel = document.createElement('section');
    panel.id = 'gm-sluice-panel'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'gm-sluice-title');
    panel.innerHTML = `
      <div class="wash-console">
        <div class="wash-title">
          <h2 id="gm-sluice-title"><svg class="wash-badge" viewBox="0 0 30 30" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" d="M2 8l13 7.2L28 8M2 15l13 7.2L28 15M2 22l13 7.2L28 22"/><path fill="currentColor" d="M15 0l6 5-6 5-6-5Z"/></svg>The sluice</h2>
          <div class="wash-bank" id="gm-sluice-storage"></div>
          <button type="button" id="wash-log">Finds</button>
          <button type="button" id="gm-sluice-close">Leave<span class="wash-esc">　[Esc]</span></button>
        </div>
        <div class="wash-glass">
          <canvas id="gm-sluice-machine" aria-label="Drag to aim the water jet at the material flowing over the brass traps."></canvas>
          <div id="gm-sluice-progress" role="progressbar" aria-label="Wash progress"><i></i></div>
        </div>
        <div class="wash-ticker"><i class="wash-led"></i>
          <strong id="gm-sluice-status" aria-live="polite"></strong>
          <span id="gm-sluice-instruction"></span>
          <button type="button" id="gm-sluice-retry" hidden>Rewash</button>
        </div>
        <div class="wash-controls">
          <button type="button" id="gm-sluice-materials" title="Choose material">
            <div><strong id="wash-material"></strong><span id="wash-count"></span></div><i>⌄</i>
          </button>
          <label class="wash-control"><span class="wash-dial">Flow<output id="wash-flow-val"></output></span>
            <input type="range" min="0" max="100" id="wash-flow" aria-label="Water flow"></label>
          <label class="wash-control"><span class="wash-dial">Riffles<output id="wash-lift-val"></output></span>
            <input type="range" min="0" max="100" id="wash-lift" aria-label="Riffle height"></label>
          <button type="button" id="gm-sluice-action"></button>
        </div>
      </div>
      <section id="wash-book" hidden><div class="wash-journal">
        <header><strong id="wash-list-title">Finds</strong><button type="button" id="wash-book-close">Back</button></header>
        <div id="wash-list"></div>
      </div></section>`;
    area.appendChild(panel);
    function get(id) { return document.getElementById(id); }
    var machine = get('gm-sluice-machine');
    sluiceStationDOM = { panel:panel, machine:machine, bar:get('gm-sluice-progress'), book:get('wash-book'), console:panel.querySelector('.wash-console') };
    var dom = sluiceStationDOM;
    get('gm-sluice-close').addEventListener('click', sluiceStationToggle);
    get('gm-sluice-action').addEventListener('click',sluiceStationAction);
    get('gm-sluice-retry').addEventListener('click',function(){
      paydirtRetry(); sfxPlay('ui-confirm'); sluiceStationRefresh();
      dom.panel.focus({preventScroll:true});
    });
    get('gm-sluice-materials').addEventListener('click',function(){ washLog(true); });
    get('wash-log').addEventListener('click',function(){washLog(false);});
    get('wash-book-close').addEventListener('click',washLogClose);
    dom.book.addEventListener('click',function(e){ if(e.target===dom.book)washLogClose(); });
    ['flow','lift'].forEach(function(key){
      var slider=get('wash-'+key);
      slider.addEventListener('input',function(){
        paydirt[key] = Number(slider.value);
        sluiceStationSyncKnobs(); sluiceStationRefresh();
      });
      slider.addEventListener('change',function(){ paydirt.revision++; });
    });
    panel.tabIndex = -1;
    panel.addEventListener('keydown', function (e) {
      if (gamePaused || mobileLandscapeBlocked) return;
      e.stopPropagation();
      var key = e.key.toLowerCase();
      if(key==='escape' || key==='p'){
        e.preventDefault();
        if(e.repeat)return;
        if (!dom.book.hidden) washLogClose(); else sluiceStationToggle();
        return;
      }
      if(dom.book.hidden && (key===' ' || key==='enter') && e.target.tagName!=='BUTTON'){
        e.preventDefault();if(!e.repeat)sluiceStationAction();return;
      }
      if (dom.book.hidden && key==='r' && !get('gm-sluice-retry').hidden){
        e.preventDefault();if(!e.repeat)get('gm-sluice-retry').click();return;
      }
      if (e.key !== 'Tab') return;
      var controls = Array.prototype.filter.call((dom.book.hidden ? dom.console : dom.book).querySelectorAll('button,input'), function (el) {
        return !el.disabled && el.getClientRects().length;
      });
      var at = controls.indexOf(document.activeElement);
      if ((e.shiftKey && at <= 0) || (!e.shiftKey && (at < 0 || at === controls.length - 1))) {
        e.preventDefault(); controls[e.shiftKey ? controls.length - 1 : 0].focus();
      }
    });
    ['pointerdown', 'mousedown', 'touchstart', 'wheel'].forEach(function (name) {
      panel.addEventListener(name, function (e) { e.stopPropagation(); }, { passive: true });
    });
    // Use the actual painted scale, including the letterbox on short
    // phones. Working on the steel below the channel must leave the water
    // itself available for aiming. The sliders duplicate both drag controls.
    function washPoint(e) {
      var box=machine.getBoundingClientRect(), k=Math.max(.01,Math.min(box.width/1200,box.height/480));
      return {x:600+(e.clientX-box.left-box.width*.5)/k,y:240+(e.clientY-box.top-box.height*.5)/k,k:k};
    }
    function spot(e) {
      var pt=washPoint(e),x=pt.x,y=pt.y,r=e.pointerType==='touch'?22/pt.k:0;
      if (Math.hypot(x-45,y-180)<Math.max(36,r) || Math.hypot(x-45,y-286)<Math.max(36,r))return 'pump';
      if (!paydirt.pending && Math.abs(x-177)<Math.max(75,r) && y>Math.min(15,56-r) && y<Math.min(156,Math.max(98,56+r)))return 'hopper';
      if (paydirt.pending && paydirt.pending.status==='ready' && x>357&&x<724&&Math.abs(y-405)<Math.max(28,r))return 'drawer';
      if (x>106&&x<972&&y>washFloor(x)+4&&y<washFloor(x)+Math.max(27,4+2*r))return 'bar';
      return null;
    }
    function aim(e) {
      if (!washBed || !sluiceStationOpen || gamePaused || mobileLandscapeBlocked) return;
      var grip=washBed.grip;
      if(grip && grip.id===e.pointerId) {
        var dy=(grip.y-e.clientY)/Math.max(.32,washPoint(e).k);
        paydirt[grip.key]=Math.round(washClamp(grip.value+dy*.72,0,100));
        sluiceStationSyncKnobs(); sluiceStationRefresh(); return;
      }
      if(!washBed.jet){
        var hot=spot(e);
        if(washBed.hot!==hot){
          washBed.hot=hot;
          machine.style.cursor=hot==='pump'||hot==='bar'?'ns-resize':hot?'pointer':'crosshair';
        }
        return;
      }
      if(washBed.jet.id!==e.pointerId)return;
      washBed.jet.x=washClamp(washPoint(e).x,114,953);
    }
    function release(e) {
      if(!washBed)return;
      if(washBed.jet && (e.type==='blur'||washBed.jet.id===e.pointerId))washBed.jet=null;
      if(washBed.grip && (e.type==='blur'||washBed.grip.id===e.pointerId)){
        washBed.grip=null;paydirt.revision++;
      }
      washBed.hot=null;machine.style.cursor='crosshair';
    }
    machine.addEventListener('pointerdown',function(e){
      if(!washBed || washBed.jet || !sluiceStationOpen || gamePaused || mobileLandscapeBlocked || e.button!==0)return;
      e.preventDefault();
      if (washBed.grip) return;
      var hot=spot(e);
      if(hot==='hopper'||hot==='drawer'){sluiceStationAction();washBed.hot=null;return;}
      try { machine.setPointerCapture(e.pointerId); } catch (err) { return; }
      if(hot){
        var key=hot==='pump'?'flow':'lift';
        washBed.hot=hot;
        washBed.grip={id:e.pointerId,key:key,value:paydirt[key],y:e.clientY};
        sfxPlay('ui-open',{gain:.24,rate:1.4});return;
      }
      washBed.jet={id:e.pointerId}; aim(e);
      sfxPlay('jello-slap',{gain:.21,rate:1.3});
    });
    machine.addEventListener('pointermove',aim);
    machine.addEventListener('pointerleave',function(){
      if(washBed && !washBed.grip){washBed.hot=null;machine.style.cursor='crosshair';}
    });
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(k){machine.addEventListener(k,release);});
    function stopMachineTouch() {
      if(sluiceStationOpen) release({type:'blur'});
    }
    window.addEventListener('blur',stopMachineTouch);
    window.addEventListener('orientationchange',stopMachineTouch);
    window.addEventListener('resize',stopMachineTouch);
    document.addEventListener('visibilitychange',function(){ if(document.hidden)stopMachineTouch(); });
  }
  function washLogClose(){
    var d=sluiceStationDOM;
    d.book.hidden=true; d.console.inert=false;d.refreshReceipt=null;
    d.panel.focus({preventScroll:true});
  }
  function washLog(materials) {
    var d=sluiceStationDOM,list=document.getElementById('wash-list');
    d.console.inert=true;
    d.book.hidden=false; list.replaceChildren();
    sluiceStationText('wash-list-title',materials?'In storage':'Finds');
    function add(tag,text){
      var el=document.createElement(tag);el.textContent=text;list.appendChild(el);return el;
    }
    function row(text,count,target) {
      var line=document.createElement('div'),n=document.createElement('strong');
      line.textContent=text;n.textContent=count;line.appendChild(n);
      (target||list).appendChild(line);
    }
    if(materials) {
      add('p','The store pays $'+EARTH_OFFER+' per fresh scoop. Here, every scoop holds one grain of gold or a rarer find. The sluice runs while you mine.');
      PAYDIRT_TYPES.forEach(function(type) {
        var n=paydirt.stored[type.id]||0;
        if(!n&&!paydirt.discovered[type.id])return;
        var btn=add('button',''),label=document.createElement('span'),q=document.createElement('span');
        btn.setAttribute('data-material',type.id);
        btn.setAttribute('aria-pressed',String(type.id===sluiceStationSelected));
        label.textContent=type.name+'   ·   '+type.depth;
        var price=document.createElement('small');
        price.textContent='Placer gold   $'+type.loot[0].value+' / grain';
        label.appendChild(price);btn.appendChild(label);
        q.textContent=n.toLocaleString()+' scoop'+(n===1?'':'s');btn.appendChild(q);
        var tail=paydirt.tailings[type.id];
        if(tail&&washSum(tail)) {
          var left=document.createElement('small');
          left.textContent=tail[3]+tail[4]?'Specimen in tailings':washSum(tail).toLocaleString()+' in tailings';
          q.appendChild(left);
        }
        btn.addEventListener('click',function(){
          sluiceStationSelected=type.id;sluiceStationLast=null;
          washLogClose(); sluiceStationRefresh();
        });
      });
      add('p','Drill dirt or stone and return here to refill. Missed pieces stay in their original pile as tailings.');
    } else {
      var p=paydirt.pending || sluiceStationLast;
      if(p) {
        // The pump keeps running with Finds open. Refresh just the receipt
        // so the player can keep scrolling through their specimens.
        var title=add('h3',''),receipt=add('section','');
        d.refreshReceipt=function(){
          title.textContent=(paydirt.pending?'In the drawer':'Last sale')+'  ·  $'+p.value.toLocaleString();
          receipt.replaceChildren();
          p.results.forEach(function(g){
            row(g.label+' × '+g.count.toLocaleString(),'$'+(g.count*g.value).toLocaleString(),receipt);
          });
        };
        d.refreshReceipt();
      }
      add('h3','Specimens');
      var known=Object.keys(paydirt.finds);
      known.forEach(function(k){
        var f=paydirt.finds[k];
        row(paydirtLoot(k).name+'  ·  '+paydirtType(f.firstMaterial).name,'× '+f.count);
      });
      if (!known.length) add('p','Your rare finds will appear here after you cash out.');
      add('h3','Washed earth');
      var total=0;
      PAYDIRT_TYPES.forEach(function(type){
        var n=paydirt.washed[type.id];
        if(n){row(type.name,n.toLocaleString()+' scoop'+(n===1?'':'s'));total+=n;}
      });
      if(!total)add('p','No stockpiles processed yet.');
      add('h3','Working the sluice');
      add('p','Hold and drag on the channel to free the gold inside the brown clods. Fast water feeds more rock, but the current can carry gold over the brass riffles. Lower the flow or raise the riffles to catch more.');
      add('p','You can also operate the machine directly. Tap the hopper to start a wash, drag the red wheel or steel rail up and down, then tap the drawer to sell.');
      add('p','The pump recirculates its own water. Each catch adds 3 L to the spillway tank when sold, until full. '+(isMobile?'Tap Gate':'Press Y')+' near the sluice or mine to release it over the starting shaft.');
      add('p','Missed pieces land in the tailings. Rewash them for free or sell what you caught. Leftovers return to storage. The sluice keeps running while you mine.');
    }
    list.scrollTop=0;
    document.getElementById('wash-book-close').focus({preventScroll:true});
  }
  function sluiceStationSelect() {
    if (paydirt.pending) {sluiceStationSelected=paydirt.pending.typeId;return;}
    // Offer the most promising fresh pile before another pass over a few
    // leftovers. Only a known escaped specimen takes priority over new dirt.
    var best=PAYDIRT_TYPES[0],rank=0,value=0;
    PAYDIRT_TYPES.forEach(function(type){
      var n=paydirt.stored[type.id]||0,tail=paydirt.tailings[type.id];
      if(!n)return;
      var priority=tail&&tail[3]+tail[4]?3:n>(tail?washSum(tail):0)?2:1;
      var estimate=n*type.loot[0].value;
      if(priority>rank || (priority===rank && estimate>value)) {
        best=type;rank=priority;value=estimate;
      }
    });
    sluiceStationSelected=best.id;
  }
  function sluiceStationAction() {
    if (gamePaused || mobileLandscapeBlocked || !sluiceStationOpen || !millOpenForTrade() || !sluiceStationDOM.book.hidden) return;
    if (paydirt.pending) {
      if (paydirt.pending.status !== 'ready') return;
      sluiceStationLast=paydirtClaim();
      sfxPlay(sluiceStationLast.value ? 'sell-total' : 'ui-open');
      sluiceStationSelect();
    } else {
      sluiceStationLast=null;
      if (paydirt.stored[sluiceStationSelected]) paydirtStart(sluiceStationSelected);
      else washBed.practice=2.5;
      sfxPlay('ui-confirm');
    }
    sluiceStationDOM.panel.focus({preventScroll:true});
    sluiceStationSignature='';sluiceStationRefresh();
  }
  var sluiceStationRedraw = false;
  function sluiceStationToggle() {
    if (!sluiceStationOpen && !millOpenForTrade()) {
      showMsg(millClosedHint());
      return false;
    }
    if (!sluiceStationOpen && !sluiceStationCanOpen()) return false;
    setupSluiceStation();
    sluiceStationOpen = !sluiceStationOpen;
    sluiceStationDOM.panel.hidden = !sluiceStationOpen;
    cargoManifestClearInput();
    siphonStop(); siphon.equipped = false;
    surfaceSlimeGrabEnd(undefined, true);
    if (sluiceStationOpen) {
      paydirtDeposit(); sluiceStationSelect(); sluiceStationLast=null;
      if (!washBed) { washBed=washCreate(); sluiceStationLast=null; }
      canvas.inert = true;
      canvas.parentNode.style.touchAction = 'auto';
      // The loop draws the world behind the panel once. Drawing it here, inside
      // the tap and on top of this frame's own, stalled the browser.
      sluiceStationRedraw = true;
      washLogClose();
      sluiceStationSignature = ''; sluiceStationSyncKnobs(); sluiceStationRefresh(); sluiceStationPaint();
      sfxPlay('ui-open');
    } else {
      canvas.inert = false;
      canvas.parentNode.style.touchAction = gamePaused ? 'auto' : '';
      if (washBed) washBed.jet=washBed.grip=washBed.hot=null;
      sfxLoop('fuel-fill',{gain:0,ramp:.11});
      saveNow('sluice-close');
      canvas.focus({ preventScroll: true });
    }
    syncViewportKeys();
    return sluiceStationOpen;
  }
  function sluiceStationSyncKnobs() {
    ['flow','lift'].forEach(function(k){
      var el=document.getElementById('wash-'+k);
      if(Number(el.value)!==paydirt[k])el.value=paydirt[k];
      sluiceStationText('wash-'+k+'-val',k==='flow'?Math.round((95+3.5*paydirt.flow)*(13+.31*paydirt.flow)/240)+' L/s':(5.2+paydirt[k]*.15).toFixed(1)+' mm');
    });
  }
  function sluiceStationRefresh() {
    if (!sluiceStationOpen) return;
    var type = paydirtType(sluiceStationSelected) || PAYDIRT_TYPES[0], p = paydirt.pending;
    var sig=[paydirt.revision,type.id,p?p.status:'',p?p.revision:0,paydirt.flow,paydirt.lift].join('/');
    if (sig === sluiceStationSignature) return;
    sluiceStationSignature=sig;
    if (sluiceStationDOM.refreshReceipt) sluiceStationDOM.refreshReceipt();
    var running=p && p.status==='washing', ready=p && p.status==='ready';
    var count=p?p.count:paydirt.stored[type.id]||0, caught=p?washSum(p.pan):0, missed=count-caught;
    var action=document.getElementById('gm-sluice-action'),retry=document.getElementById('gm-sluice-retry');
    document.getElementById('gm-sluice-materials').disabled=!!p;
    sluiceStationText('wash-material',type.label);
    sluiceStationText('wash-count',count.toLocaleString()+' scoop'+(count===1?'':'s')+(p?'':' stored'));
    sluiceStationText('gm-sluice-storage','$'+money.toLocaleString());
    action.disabled=!!running;
    action.textContent=running?'Washing…':ready?(p.value?'Sell for $'+p.value.toLocaleString():'Return to storage'):count?'Wash '+count.toLocaleString()+' scoop'+(count===1?'':'s'):'Run gravel';
    retry.hidden=!(ready&&missed);
    if (!retry.hidden)retry.textContent='Rewash '+missed.toLocaleString();
    var head='Ready',help='Placer gold pays $'+type.loot[0].value+' a grain. Aim the jet or leave the sluice running while you dig.';
    if(p) {
      head=caught.toLocaleString()+' / '+p.count.toLocaleString()+' caught  ·  $'+p.value.toLocaleString();
      if (ready) {
        help=missed?'If you sell, the rest goes back into storage.':'All caught. Your drawer is ready.';
        if(p.pan[3]<p.load[3]||p.pan[4]<p.load[4])help='A specimen slipped through. Rewash the tailings to catch it.';
        else if(p.rare)help=p.results[0].label+' found! Open Finds to inspect.';
        else if (missed && paydirt.lift<14)help='Raise the riffles and rewash.';
        else if(missed && paydirt.flow>55)help='Try rewashing with less flow.';
      } else if(paydirt.lift<14) help='Raise the riffles to catch the gold.';
      else if(paydirt.flow>=64) help='High flow can carry gold over the riffles.';
      else help='Hold and drag the jet over clods to break them apart.';
    } else {
      if(sluiceStationLast)head=sluiceStationLast.value?'Sold for $'+sluiceStationLast.value.toLocaleString():'Returned to storage';
      var tail=paydirt.tailings[type.id];
      if (tail && washSum(tail))help='Your leftovers are in this load. Try less flow to catch more.';
      if(!count)help=paydirtStored()?'Select a stocked material to keep washing.':'Dig dirt or stone for gold. Run free gravel anytime.';
      if(sluiceStationLast && sluiceStationLast.value && p3 && p3.cistern)
        help=(count?'Next up, '+type.label.toLowerCase()+'. ':'')+(isMobile?'Tap Gate':'Press Y')+' at the starting shaft to release '+Math.ceil(p3.cistern/100)+' L.';
      if(tail && tail[3]+tail[4])help='A specimen is still in this load. Try washing with less flow.';
    }
    sluiceStationText('gm-sluice-status',head);
    sluiceStationText('gm-sluice-instruction',help);
  }
  function sluiceStationPaint() {
    if (!sluiceStationOpen || !sluiceStationDOM) return;
    var d=sluiceStationDOM,surface=d.machine,bounds=surface.getBoundingClientRect();
    var scale=Math.min(2,window.devicePixelRatio||1,2000/Math.max(1,bounds.width));
    var w=Math.max(1,Math.round(bounds.width*scale)),h=Math.max(1,Math.round(bounds.height*scale));
    if(surface.width!==w||surface.height!==h){surface.width=w;surface.height=h;}
    var draw=surface.getContext('2d');draw.setTransform(1,0,0,1,0,0);
    var p=paydirt.pending;
    paydirtDrawMachine(draw,{x:0,y:0,w:w,h:h},{quantity:p?p.count:paydirt.stored[sluiceStationSelected]});
    d.bar.hidden=!p;
    if(p){
      var val=Math.round(p.progress*100);
      if(d.bar.getAttribute('aria-valuenow')!==String(val)){
        d.bar.setAttribute('aria-valuenow',val);d.bar.firstChild.style.width=val+'%';
      }
    }
    if (washBed && !(washBed.nextSound > washBed.time)) {
      washBed.nextSound=washBed.time+.1;
      var jet=washBed.jet?1:0,flow=washBed.flow;
      sfxLoop('fuel-fill',{gain:.044+.087*flow+.055*jet,pitch:.74+.3*flow+.16*jet,filter:670+670*flow+560*jet,ramp:.11});
    }
  }
  function sluiceStationFrame() {
    sluiceStationRefresh(); sluiceStationPaint();
  }
