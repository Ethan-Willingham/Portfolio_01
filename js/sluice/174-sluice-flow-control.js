  // The valve meters the shared water inlet. Its setting survives the
  // temporary shutoff during cleanout and does not change the game clock.
  var sluiceFlowSave=0, sluiceFlowTickAt=0;
  function sluiceSetFlow(n) {
    var b=washBed;
    if (!Number.isFinite(n) || !paydirt ||
        (b && (b.error || b.rinse || b.lifting || b.clean)) ||
        p3Watch || !sluiceStationCanOpen()) return false;
    var next=washClamp(Math.round(n),0,150), old=paydirt.valve;
    if (next===old) return true;
    paydirt.valve=next;
    if (!next && paydirt.running) {
      paydirt.running=false;
      washHatchRelease();
    }
    paydirt.revision++;
    sluiceStationRefresh();
    // Soft detents at the engraved marks, with no snapping or input lag.
    var now=performance.now();
    if (Math.floor(next/25)!==Math.floor(old/25) && now>=sluiceFlowTickAt) {
      sluiceFlowTickAt=now+65;
      sfxPlay('metal-latch',{gain:.12,rate:1.1+next*.002});
      if (typeof _hapPulse==='function') _hapPulse(.04,.14,16);
    }
    // A long drag may produce hundreds of samples. Save its final setting.
    clearTimeout(sluiceFlowSave);
    var owner=paydirt;
    sluiceFlowSave=setTimeout(function(){
      if (paydirt===owner) saveNow('sluice-flow');
    },350);
    return true;
  }
  function setupSluiceFlow(flow) {
    flow.innerHTML='<input id="gm-sluice-valve" type="range" min="0" max="150" step="1" value="50" '+
      'aria-label="Sluice water flow" aria-keyshortcuts="[ ]" title="Set water flow · Drag or use [ and ] · 0 to 150%">'+
      '<span class="gm-flow-label" aria-hidden="true">'+p3Icon('burst')+'<small>Valve</small><span class="gm-flow-rate"></span><b>50%</b></span>'+
      '<span class="gm-flow-track" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>';
    var valve=flow.firstElementChild, track=flow.lastElementChild, pointer=null, offset=0;
    // The full control accepts a touch, even with a second thumb feeding
    // the hopper. Capture the drag so it can finish outside the panel.
    function stop() {
      if (pointer===null) return;
      var id=pointer;
      pointer=null;
      flow.classList.remove('dragging');
      if (valve.hasPointerCapture(id)) valve.releasePointerCapture(id);
    }
    function drag(e) {
      if (e.pointerId!==pointer) return;
      e.stopPropagation();
      var box=track.getBoundingClientRect();
      if (!box.width || !sluiceSetFlow((e.clientX-offset-box.left)*150/box.width)) stop();
    }
    valve.addEventListener('pointerdown',function(e){
      if (e.button!==0 || pointer!==null || valve.disabled) return;
      e.preventDefault();
      if (document.activeElement===valve) valve.blur();
      pointer=e.pointerId;
      valve.setPointerCapture(pointer);
      flow.classList.add('dragging');
      var box=track.getBoundingClientRect();
      var dx=e.clientX-box.left-box.width*paydirt.valve/150;
      offset=Math.abs(dx)<=7 ? dx : 0;
      drag(e);
    });
    valve.addEventListener('pointermove',drag);
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(type){
      valve.addEventListener(type,function(e){
        if (e.pointerId!==pointer) return;
        if (type==='pointerup') drag(e);
        stop();
      });
    });
    window.addEventListener('blur',stop);
    valve.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();valve.blur();});
    // Tab access retains native range semantics. Pointer input never
    // takes the arrow keys away from the rig.
    valve.addEventListener('keydown',function(e){
      if (/^(Arrow(Left|Right|Up|Down)|Page(Up|Down)|Home|End)$/.test(e.key)) e.stopPropagation();
    });
    valve.addEventListener('input',function(){
      if (!sluiceSetFlow(valve.valueAsNumber)) valve.value=paydirt.valve;
    });
    flow.meter=flow.querySelector('.gm-flow-rate');
    flow.stopDrag=stop;
  }
  function sluiceFlowRefresh(flow,error,turning) {
    var valve=flow.firstElementChild, disabled=error || turning;
    if (disabled) flow.stopDrag();
    if (valve.disabled!==disabled) valve.disabled=disabled;
    var n=paydirt.valve;
    // Give a rate to aim for before starting. Under load read the actual
    // inlet, which may be limited by the water returning from the trays.
    var live=paydirt.running && !turning && washBed && washBed.ready;
    var target=window.WSSWaterFeed ? window.WSSWaterFeed.machineRate*n/100*WASH_SPEED*30/WASH_RESERVE : 0;
    var rate=live ? washBed.litresPerSec : target;
    if (flow.rate!==rate || flow.live!==live || flow.level!==n) {
      flow.rate=rate;flow.live=live;
      p3Text(flow.meter,(live?'':'~')+rate.toFixed(1)+' L/s');
      valve.setAttribute('aria-valuetext',n+' percent, '+(live?'flowing at ':'set for ')+rate.toFixed(1)+' litres per second');
    }
    if (flow.level===n) return;
    flow.level=n;
    valve.value=n;
    flow.style.setProperty('--flow',n*100/150+'%');
    p3Text(flow.querySelector('b'),n+'%');
  }

  // Drag to set the wheel and tap to operate the separate water switch.
  var sluiceWheel=null;
  function sluiceWheelHit(x,y) {
    return sluiceStationCanOpen() &&
      Math.hypot(x-sluiceAnchorX()-35,y-sluiceTop()-4)<Math.max(11,19/worldScale);
  }
  function sluiceWheelStart(wx,wy,id,y) {
    if (!sluiceWheelHit(wx,wy)) return false;
    if (!sluiceWheel) sluiceWheel={id:id,y:y,level:paydirt.valve,moved:false};
    return true;
  }
  function sluiceWheelMove(y) {
    var w=sluiceWheel,dy=w.y-y;
    if (Math.abs(dy)>3) w.moved=true;
    if (w.moved) sluiceSetFlow(w.level+dy);
  }
  function sluiceFieldEnd(id,cancel) {
    sluiceRelease('field:'+id);
    if (!sluiceWheel || sluiceWheel.id!==id) return;
    var w=sluiceWheel;
    sluiceWheel=null;
    if (!cancel && !w.moved) sluiceToggleWater();
  }
