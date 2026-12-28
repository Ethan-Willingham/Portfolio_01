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
    return introPhase === 'done' && !gamePaused && !mobileLandscapeBlocked &&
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
    var entry = document.createElement('button');
    entry.id = 'gm-sluice-btn'; entry.type = 'button'; entry.hidden = true;
    entry.textContent = 'Sluice [P]';
    entry.addEventListener('click', function (e) { e.stopPropagation(); sluiceStationToggle(); });
    area.appendChild(entry);
    var panel = document.createElement('section');
    panel.id = 'gm-sluice-panel'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'gm-sluice-title');
    var style = document.createElement('style');
    style.textContent = `
      #gm-sluice-panel {
        --brass:#f3c166;--ivory:#fff0cd;--dim:#abbbba;--blue:#73d8e3;
        --mono:var(--font-mono,monospace);--face:var(--font-body,system-ui);
        --gutter:clamp(10px,2vw,32px);
        display:flex;flex-direction:column;justify-content:center;align-items:stretch;
        background:radial-gradient(ellipse at 50% 70%, #29313a 0%, #101619 76%);
        color:var(--ivory);overflow:hidden;padding:0;
        font:14px/1.3 var(--face);user-select:none;-webkit-user-select:none;
      }
      #gm-sluice-panel .wash-console {
        position:relative;display:flex;flex-direction:column;min-height:0;width:100%;
        max-height:100%;padding:0;
        box-shadow:0 0 60px #0009;isolation:isolate;
        background:linear-gradient(#252e32,#141a1f);border-block:2px solid #445056;
      }
      #gm-sluice-panel .wash-title {
        display:flex;align-items:center;gap:clamp(8px,1.5vw,32px);
        padding:clamp(8px,1.4vh,20px) var(--gutter);border-bottom:2px solid #0c1114;
        background:linear-gradient(#263034,#181e23);flex-shrink:0;
      }
      #gm-sluice-panel #gm-sluice-title {white-space:nowrap;color:var(--ivory);font:bold clamp(15px,1.65vw,28px)/1.15 var(--face);margin:0;}
      #gm-sluice-panel .wash-badge {height:1.05em;width:1.05em;vertical-align:-.14em;margin-right:.5em;color:var(--brass)}
      #gm-sluice-panel .wash-bank {margin-left:auto;color:var(--brass);font:bold clamp(14px,1.3vw,23px)/1.2 var(--mono);white-space:nowrap}
      #gm-sluice-panel button {
        appearance:none;min-width:44px;margin:0;min-height:44px;padding:9px 14px;border:1px solid #526066;
        font:600 clamp(12px,1vw,16px)/1.25 var(--face);border-radius:4px;
        color:#e2e6da;background:linear-gradient(#334148,#232b30);cursor:pointer;
        touch-action:manipulation;box-shadow:inset 0 1px #ffffff14,0 2px #090c0f;
      }
      #gm-sluice-panel button:hover {filter:brightness(1.18)}
      #gm-sluice-panel button:active {transform:translateY(1px);box-shadow:none}
      #gm-sluice-panel button:disabled {opacity:.62;cursor:default;filter:none}
      #gm-sluice-panel :focus-visible {outline:2px solid var(--blue);outline-offset:-2px}
      #gm-sluice-panel .wash-glass {width:100%;aspect-ratio:5/2;min-height:0;flex:0 1 auto;position:relative;background:#0e161b}
      #gm-sluice-machine {width:100%;height:100%;display:block;touch-action:none;cursor:crosshair;position:absolute;inset:0}
      #gm-sluice-progress {position:absolute;bottom:0;left:0;right:0;height:4px;background:#0a1011;margin:0}
      #gm-sluice-progress i {display:block;background:var(--blue);width:0;height:100%;box-shadow:0 0 8px #6dcedaaa}
      #gm-sluice-panel .wash-ticker {display:flex;align-items:center;background:#0c1215;color:#c3d3d1;font:clamp(12px,1.02vw,17px)/1.3 var(--mono);padding:9px var(--gutter);gap:16px;min-height:40px;flex-shrink:0;border-bottom:1px solid #424848}
      #gm-sluice-panel .wash-led {flex-shrink:0;width:.62em;height:.62em;border-radius:50%;background:#94e5bd;box-shadow:0 0 8px #69ce9f99}
      #gm-sluice-panel #gm-sluice-status {font-weight:bold;color:var(--brass);white-space:nowrap}
      #gm-sluice-panel #gm-sluice-instruction {flex:1;min-width:0}
      #gm-sluice-panel .wash-controls {display:grid;grid-template-columns:1fr 1fr 1fr 1.06fr;align-items:stretch;gap:2vw;padding:clamp(12px,2vh,26px) var(--gutter);flex-shrink:0}
      #gm-sluice-panel .wash-control {min-width:0;display:flex;flex-direction:column;justify-content:center;gap:6px;position:relative}
      #gm-sluice-panel .wash-dial {display:flex;justify-content:space-between;gap:5px;align-items:baseline;font:bold clamp(12px,1.1vw,18px)/1.2 var(--face);color:#fcf1d8}
      #gm-sluice-panel output {font:clamp(12px,1.04vw,17px)/1.35 var(--mono);font-variant-numeric:tabular-nums;color:var(--brass)}
      #gm-sluice-panel input {margin:0;display:block;width:100%;height:44px;accent-color:var(--brass);cursor:pointer;touch-action:none}
      #gm-sluice-panel #wash-flow {accent-color:var(--blue)}
      #gm-sluice-panel #wash-flow-val {color:var(--blue)}
      #gm-sluice-panel #gm-sluice-materials {display:flex;align-items:center;justify-content:space-between;text-align:left;gap:6px}
      #gm-sluice-panel #gm-sluice-materials span {display:block;font:clamp(11px,.9vw,15px)/1.3 var(--mono);font-weight:400;color:#c4c9bf;margin-top:3px}
      #gm-sluice-panel #gm-sluice-materials strong {font:bold clamp(13px,1.18vw,20px)/1.23 var(--face)}
      #gm-sluice-panel #gm-sluice-materials i {font-size:20px;font-style:normal}
      #gm-sluice-panel #gm-sluice-action {
        background:linear-gradient(#ffda84,#e7a644);border:1px solid #ffdb96;
        font-weight:800;font-size:clamp(15px,1.3vw,22px);color:#261a0b;text-shadow:0 1px #fff3;
        box-shadow:inset 0 1px #fff7,0 3px #774525;
      }
      #gm-sluice-panel #gm-sluice-action:disabled {background:#202628;border-color:#586064;color:var(--blue);opacity:1;text-shadow:none;box-shadow:inset 0 0 6px #0006}
      #gm-sluice-panel #gm-sluice-retry {color:var(--brass);margin-left:auto;white-space:nowrap;padding:6px 14px}
      #gm-sluice-panel #wash-book {position:absolute;inset:0;z-index:2;background:#0b1116b8;display:grid;place-items:center;padding:8px}
      #gm-sluice-panel .wash-journal {background:#182128;box-shadow:0 12px 48px #0009;width:min(580px,100%);max-height:100%;min-height:0;display:flex;flex-direction:column;border:1px solid #72786f}
      #gm-sluice-panel .wash-journal header {display:flex;align-items:center;justify-content:space-between;padding:10px 17px;border-bottom:1px solid #3a4247;flex-shrink:0}
      #gm-sluice-panel .wash-journal header strong {font-size:18px}
      #gm-sluice-panel #wash-list {padding:12px 17px 17px;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y}
      #gm-sluice-panel #wash-list button {display:flex;margin:6px 0;width:100%;justify-content:space-between}
      #gm-sluice-panel #wash-list button[aria-pressed=true] {border-color:var(--brass);color:var(--brass)}
      #gm-sluice-panel #wash-list div {display:flex;justify-content:space-between;gap:12px;font:14px/1.65 var(--mono);padding:3px 0}
      #gm-sluice-panel #wash-list p {color:#c4d1d4;font:14px/1.55 var(--face);margin:8px 0}
      #gm-sluice-panel #wash-list h3 {font:600 15px/1.2 var(--face);margin:16px 0 6px;color:var(--brass)}
      @media (max-width:850px),(max-height:540px) {
        #gm-sluice-panel {--gutter:10px}
        #gm-sluice-panel button {padding:5px 8px}
        #gm-sluice-panel .wash-title {padding-block:2px;gap:9px}
        #gm-sluice-panel .wash-controls {gap:12px;padding-block:4px 6px}
        #gm-sluice-panel .wash-ticker {padding-block:2px;gap:9px;font-size:11px;min-height:27px}
        #gm-sluice-panel #gm-sluice-retry {padding:4px 6px;font-size:11px}
        /* Put the sliding surface directly under its label. The clear
           space above the track stays inside the 44px native input. */
        #gm-sluice-panel .wash-control {gap:0;min-height:52px}
        #gm-sluice-panel .wash-dial {position:absolute;top:1px;inset-inline:0;pointer-events:none}
        #gm-sluice-panel input {position:absolute;bottom:0;left:0}
        #gm-sluice-panel .wash-dial,#gm-sluice-panel output {font-size:11px}
        #gm-sluice-panel .wash-journal header {padding:3px 12px}
        #gm-sluice-panel #wash-list {padding:4px 12px 12px}
        #gm-sluice-panel #wash-list button {align-items:center;gap:6px;text-align:left}
        #gm-sluice-panel #wash-list button span {flex-shrink:0}
        #gm-sluice-panel .wash-esc {display:none}
        #gm-sluice-panel #gm-sluice-materials i {font-size:14px}
        #gm-sluice-panel #gm-sluice-materials strong {font-size:12px}
        #gm-sluice-panel #gm-sluice-materials span {font-size:10px}
        #gm-sluice-panel #gm-sluice-action {font-size:13px}
      }
      @media (max-width:620px){
        #gm-sluice-panel {--gutter:6px}
        #gm-sluice-panel .wash-controls {gap:6px}
        #gm-sluice-panel .wash-title,#gm-sluice-panel .wash-ticker {gap:7px}
        #gm-sluice-panel .wash-bank {font-size:12px}
        #gm-sluice-panel .wash-dial {gap:1px}
        #gm-sluice-panel #gm-sluice-action {font-size:12px;padding-inline:4px}
        #gm-sluice-panel #gm-sluice-materials i, #gm-sluice-panel .wash-led {display:none}
      }
      @media (max-width:490px) and (min-height:390px){
        #gm-sluice-panel .wash-controls {grid-template-columns:1fr 1fr;gap:11px}
        #gm-sluice-panel .wash-title {flex-wrap:wrap}
        #gm-sluice-panel .wash-ticker {flex-wrap:wrap}
        #gm-sluice-panel #gm-sluice-instruction {flex-basis:100%}
      }
    `;
    document.head.appendChild(style);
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
    sluiceStationDOM = { panel:panel, entry:entry, machine:machine, bar:get('gm-sluice-progress'), book:get('wash-book'), console:panel.querySelector('.wash-console') };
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
    d.book.hidden=true; d.console.inert=false;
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
    function row(text,count) {
      var line=add('div',text),n=document.createElement('strong');n.textContent=count;line.appendChild(n);
    }
    if(materials) {
      add('p','Choose a stockpile. The pump recirculates its own water.');
      PAYDIRT_TYPES.forEach(function(type) {
        var n=paydirt.stored[type.id]||0;
        if(!n&&!paydirt.discovered[type.id])return;
        var btn=add('button',type.name+'   ·   '+type.depth), q=document.createElement('span');
        btn.setAttribute('data-material',type.id);
        btn.setAttribute('aria-pressed',String(type.id===sluiceStationSelected));
        q.textContent=n.toLocaleString()+' scoop'+(n===1?'':'s');btn.appendChild(q);
        btn.addEventListener('click',function(){
          sluiceStationSelected=type.id;sluiceStationLast=null;
          washLogClose(); sluiceStationRefresh();
        });
      });
      add('p','Drill dirt or stone and return here to refill. Different layers hold different treasures.');
    } else {
      var p=paydirt.pending || sluiceStationLast;
      if(p) {
        add('h3',(paydirt.pending?'In the drawer':'Last sale')+'  ·  $'+p.value.toLocaleString());
        p.results.forEach(function(g){row(g.label+' × '+g.count,'$'+(g.count*g.value).toLocaleString());});
      }
      add('h3','Specimens');
      var known=Object.keys(paydirt.finds);
      known.forEach(function(k){row(paydirtLoot(k).name,'× '+paydirt.finds[k].count);});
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
      add('p','Each scoop sold sends 3 L of wash water to the tank. '+(isMobile?'Tap Gate':'Press Y')+' near the sluice or the mine to release it over the starting shaft.');
      add('p','Missed pieces land in the tailings. Rewash them for free or sell what you caught. Leftovers return to storage. The sluice keeps running while you mine.');
    }
    list.scrollTop=0;
    document.getElementById('wash-book-close').focus({preventScroll:true});
  }
  function sluiceStationSelect() {
    if (paydirt.pending) sluiceStationSelected=paydirt.pending.typeId;
    else if (!sluiceStationSelected || !paydirt.stored[sluiceStationSelected]) {
      var stocked = PAYDIRT_TYPES.filter(function (type) { return paydirt.stored[type.id] > 0; });
      sluiceStationSelected = (stocked[0] || PAYDIRT_TYPES[0]).id;
    }
  }
  function sluiceStationAction() {
    if (gamePaused || mobileLandscapeBlocked || !sluiceStationOpen || !sluiceStationDOM.book.hidden) return;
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
  function sluiceStationToggle() {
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
      render();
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
    sluiceStationSyncButton();
    syncViewportKeys();
    return sluiceStationOpen;
  }
  function sluiceStationSyncButton() {
    if (!sluiceStationDOM) return;
    var show = !sluiceStationOpen && sluiceStationCanOpen();
    sluiceStationDOM.entry.hidden = !show;
    if (!show) return;
    var pending = paydirt.pending;
    var text = pending ? (pending.status === 'ready' ? 'Pan ready  [P]' : 'Washing  [P]') :
      'Sluice  [P]' + (paydirtStored() + paydirtUsed() ? ' · ' + (paydirtStored() + paydirtUsed()).toLocaleString() : '');
    if (sluiceStationDOM.entry.textContent !== text) sluiceStationDOM.entry.textContent = text;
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
    var head='Ready',help='Drag on the channel to aim the jet. Gold settles behind the riffles.';
    if(p) {
      head=caught.toLocaleString()+' / '+p.count.toLocaleString()+' caught  ·  $'+p.value.toLocaleString();
      if (ready) {
        help=missed?'If you sell, the rest goes back into storage.':p.rare?p.results[0].label+' found! Open Finds to inspect.':'All caught. Your drawer is ready.';
        if (missed && paydirt.lift<14)help='Raise the riffles and rewash.';
        else if(missed && paydirt.flow>55)help='Try rewashing with less flow.';
      } else if(paydirt.lift<14) help='Raise the riffles to catch the gold.';
      else if(paydirt.flow>=64) help='High flow can carry gold over the riffles.';
      else help='Hold and drag the jet over clods to break them apart.';
    } else {
      if(sluiceStationLast)head=sluiceStationLast.value?'Sold for $'+sluiceStationLast.value.toLocaleString():'Returned to storage';
      if (paydirt.tailings[type.id] && washSum(paydirt.tailings[type.id]))help='Your leftovers are in this load. Try less flow to catch more.';
      if(!count)help=paydirtStored()?'Select a stocked material to keep washing.':'Dig dirt or stone for gold. Run free gravel anytime.';
      if(sluiceStationLast && sluiceStationLast.value && p3 && p3.cistern)
        help='Spillway charged. '+(isMobile?'Tap Gate':'Press Y')+' outside to send '+Math.ceil(p3.cistern/100)+' L down the shaft.';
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
