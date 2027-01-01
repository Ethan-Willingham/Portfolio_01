  // Keep both the silhouette and the two exhausts legible at the wide zoom.
  // Each burn is two opposed, canted nozzles, aligned to the sprung cab.
  function drawRigBurn(p,time,power,reverse,coast,room) {
    if (power<.03) return;
    ctx.save();
    var k=power,angle=p.bodyTiltRender||0,opacity=ctx.globalAlpha;
    ctx.translate(p.renderX+11,p.renderY+14.56);
    ctx.rotate(angle);
    ctx.translate(0,reverse?-7:10);
    if (reverse) ctx.scale(1,-1);
    var length=Math.min(room,(reverse?27:22+coast*23)*(.3+.7*k));
    var quiet=combatReduceMotion || (window.SluiceOptions && window.SluiceOptions.lowFlash);
    var cool=reverse || !coast;
    var main=cool?'#4bdcfe':'#ffb153',tip=cool?'#4788ff':'#ef5732';
    for (var sign=-1;sign<=1;sign+=2) {
      var len=length*(quiet?1:.95+.05*Math.sin(time*54+sign)+.035*Math.sin(time*97));
      var hit=!reverse && p.wash && p.wash.jets[sign>0?1:0];
      if (hit && hit.power) len=Math.min(len,hit.dist);
      ctx.save(); ctx.translate(sign*(reverse?8:6),0);
      ctx.rotate(-sign*(reverse? 0.18:.045));
      lunarGlow(0,3,14*k+2,main,(quiet? 0.2:.42)*k);
      var spread=(reverse?2.25:2.75)*(.55+.45*k);
      var grad=ctx.createLinearGradient(0,0,0,len);
      grad.addColorStop(0,'#fffeda');grad.addColorStop(.14,'#fffde5');
      grad.addColorStop(.37,main);grad.addColorStop(.8,tip+'66');grad.addColorStop(1,tip+'00');
      ctx.globalAlpha*=Math.min(1,2.5*k);
      ctx.fillStyle=grad;
      ctx.beginPath();ctx.moveTo(-spread,0);ctx.lineTo(-spread*1.2,len*.16);
      ctx.lineTo(-spread*.57,len*.61);ctx.lineTo(.2,len);ctx.lineTo(spread*.6,len*.61);
      ctx.lineTo(spread*1.15,len*.16);ctx.lineTo(spread,0);ctx.fill();
      ctx.fillStyle='#ffffee';
      ctx.beginPath();ctx.moveTo(-spread*.65,0);ctx.lineTo(0,len*.43);ctx.lineTo(spread*.65,0);ctx.fill();
      if (!quiet) for (var i=0;i<5;i++) {
        var q=(time*(1.3+i*.16)+tileHash01(i,sign,111))%1;
        ctx.globalAlpha=opacity*k*(1-q)*.7;
        ctx.fillStyle=main;
        ctx.fillRect((tileHash01(i,sign,116)-.5)*(3+6*q),q*len,.72,1.85);
      }
      if (reverse) {
        ctx.globalAlpha=opacity*k;
        ctx.fillStyle='#281b17';ctx.fillRect(-3,-2,6,3);
        ctx.fillStyle='#9a7755';ctx.fillRect(-2,-2,4,1);
        ctx.fillStyle='#c6faff';ctx.fillRect(-1.7,0,3.4,.9);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // The booster wake thins before the valley canvas gives way to the
  // flight camera. Carry the same pair of jets and pulse phase across.
  function drawLunarAscentBurn() {
    if (PERF_DISABLE_ROCKET) return;
    var mix=lunarEase(1-(LUNAR_CROSSING-lunarAltitude())/8);
    ctx.save();
    try {
      ctx.globalAlpha=1-mix;
      if (mix<1) drawRocketPlume();
      ctx.globalAlpha=mix;
      drawRigBurn(player,performance.now()/1000,.93*player.thrustSpool,false,1,46);
    } finally { ctx.restore(); }
  }

  // Reflected sunrise travels up the brass cab as it banks away from
  // the ridge. Track the suspension and facing with the drill mount.
  function lunarCabGlint(e) {
    if (e.quiet || (window.SluiceOptions && window.SluiceOptions.lowFlash)) return;
    var phase=(e.elapsed-1.34)/.92;
    if (phase<=0 || phase>=1) return;
    var f=lunarEase(phase), hot=Math.sin(Math.PI*phase);
    var point=cabWorldPoint(7.4+5.2*f,8.1-3.1*f);
    lunarGlow(point.x,point.y,10,'#ffae55',.35*hot);
    lunarGlow(point.x,point.y,2.8,'#ffe5a1',hot*hot);
  }

  function drawDiveJets(p,t) {
    drawRigBurn(p,t,p.divePower,true,0,32);
  }

  // Nearby flecks of ice describe the rig's arc around the limb. They
  // share one continuous clock across ascent and arrival.
  function lunarSlipstream(w,h,time,t,amount,steer,rig) {
    if (amount<=0 || combatReduceMotion) return;
    var bank=lunarEase(t/1.26);
    ctx.save();
    ctx.translate(w*.5,h*.5);
    ctx.rotate(bank*1.45+.25*(steer||0)*(1-bank));
    var box=Math.hypot(w,h);
    for(var i=0;i<86;i++){
      var z=tileHash01(i,8,4),rate=.18+z*z*.63;
      if (rig) {
        // World-anchored specks with a short exposure. A sideways push
        // carries them across the frame and a dead stop leaves pinpoints.
        var u=tileHash01(i,81,2)-rig.x*rate/650;
        var v=tileHash01(i,19,98)-rig.y*rate/650;
        var px=(u-Math.floor(u))*w-w*.5,py=(v-Math.floor(v))*h-h*.5;
        ctx.globalAlpha=amount*(.22+.63*z)*lunarEase(Math.hypot(px,py)/75);
        ctx.strokeStyle=i%11?'#b3dfff':'#ffe3b0';
        ctx.beginPath();ctx.moveTo(px,py);
        ctx.lineTo(px+rig.vx*rate*w*.00008,py+rig.vy*rate*h*.00008);ctx.stroke();
        ctx.fillStyle='#fff';ctx.fillRect(px-.8,py-.8,1.6,1.6);
        continue;
      }
      var y=((time*rate+tileHash01(i,19,98))%1-.5)*box;
      var x=(tileHash01(i,81,2)-.5)*box;
      var len=1+amount*rate*.045*h;
      ctx.globalAlpha=amount*(.14+.48*z)*Math.min(1,Math.abs(x)/90);
      ctx.fillStyle=i%11?'#9eccff':'#ffe3b0';
      ctx.fillRect(x,y,1,len);
      ctx.fillStyle='#fff';
      ctx.fillRect(x,y+len,1.5,2);
    }
    ctx.restore();
  }

  // A fast return heats the leading edge as the air thickens. Braking
  // early dissipates the glow. No heat or damage enters the mine.
  function drawLunarCoastWake() {
    if (!player.coastPeak || player.thrusting || player.vy<=100 || combatReduceMotion || PERF_DISABLE_ROCKET ||
        (window.SluiceOptions && window.SluiceOptions.lowFlash)) return;
    var depth=lunarCeiling()-lunarAltitude();
    var heat=.54*lunarEase((player.vy-100)/360)*lunarEase((depth+3)/8)*lunarEase((16-depth)/8);
    if (heat<.01) return;
    ctx.save();
    ctx.translate(player.renderX+PLAYER_W/2,player.renderY+PLAYER_H/2);
    ctx.rotate(-Math.atan2(player.vx,player.vy));
    drawLunarPlasma(performance.now()/1000,heat,false);
    ctx.restore();
  }

  // The camera rounds the eastern limb in a single shot. In the first
  // frame the planets use exactly the same centres as the last ascent
  // frame. At the other end the range flattens into the playable skyline.
  function drawLunarOrbit(w,h,t,clock,alt,offset) {
    var climb=lunarEase(t/2.08), bend=lunarEase(t/1.83);
    var roll=lunarEase((t-.82)/1.62);
    var sweep=Math.sin(climb*Math.PI);
    ctx.save();
    ctx.imageSmoothingEnabled=false;
    drawLunarStars(w,h,clock,.19*(1-climb));
    lunarSlipstream(w,h,clock,t,(.68+.32*sweep)*(1-lunarEase((t-.48)/1.25)),lunarBank);
    var homeSize=Math.min(w*.43,h*.41);
    var ed=homeSize*(1+.24*(1-climb));
    // Blend in the actual landing longitude only after basin selection.
    // Switching signals must not jump Earth across the sky.
    var longitude=offset/(LUNAR_COLS*TILE)*lunarEase((t-1.5)/1.06);
    var drift=Math.sin(longitude*Math.PI*2);
    var ex=w*(.8-.095*climb+.078*sweep-.025*lunarCourse*(1-climb))-drift*10*climb;
    var latitude=lunarEase(.5-.5*Math.cos(longitude*Math.PI*2));
    var ey=h*(1.015-.777*climb+.33*latitude)+Math.min(.12*h,alt*.038)*climb;
    if (lunarPrism() && climb>.5) {
      ctx.save();ctx.globalAlpha*=lunarEase((climb-.5)*2);
      lunarProject(w,h,clock,drift);ctx.restore();
    }
    drawLunarEarth(ex,ey,ed);
    // Continue the incoming velocity at the handoff, then pass close
    // enough that the near limb curves away under the wheels. The same
    // projected radius and centre drive the globe and both depth planes.
    var start=lunarArrivalRadius(w,h);
    var radius=start+h*(.098*t*(1-bend)+.54*bend+2.15*roll);
    var x=lunarArrivalX(w,h,lunarCourse)*(1-roll)+w*(.485*roll-.135*sweep);
    var top=(.35*h-start)*(1-bend)+h*(.593*bend+.027*roll-.064*t*(1-bend));
    var y=top+radius;
    var visible=lunarEase((t-.85)/.72);
    if (visible<1) {
      var phase=lunarEase(t/1.65);
      var turn=.14+(LUNAR_TURN-.14)*phase;
      drawLunarGlobe(x,y,radius,turn,-.105+.5*phase);
    }
    var glint=lunarEase((t-1.05)/.67)*(1-lunarEase((t-1.96)/.63));
    var match=lunarEase((t-1.64)/.95);
    drawLunarHorizon(w,h,x,y,radius,clock,visible,glint,{
      mix:match,farX:drift*50,nearX:longitude*1024,
      farY:h*.306+alt*.15,nearY:h*.343+alt*.27
    });
    ctx.restore();
  }

  function drawLunarPass(w,h,e,alt,offset) {
    var t=e.elapsed, sky=e.skyTime+t;
    // With reduced motion, hold each composition still on either side
    // of a brief fade through deep space, including the foreground rig.
    if (e.quiet) {
      if (t < LUNAR_LAND_TIME * .5) drawLunarApproach(w,h,1,sky);
      else drawLunarSky(w,h,offset,alt,sky);
      return;
    }
    if (t<2.6) drawLunarOrbit(w,h,t,sky,alt,offset);
    else drawLunarSky(w,h,offset,alt,sky);
  }

  // Track the real rig, including its drill, as the camera dives to meet
  // the surface. The same camera as ordinary play takes over at touchdown.
  function lunarArrivalCamera(w,h,e,scale,focus) {
    var t=e.elapsed, x=w*.5, y=focus;
    if (e.quiet) return t < LUNAR_LAND_TIME * .5 ?
      {x:w*e.x,y:h*e.y+13*e.zoom,scale:e.zoom} : {x:x,y:y,scale:scale};
    var drift=lunarEase(t/1.61), brake=lunarEase((t-1.35)/2.2);
    var arc=Math.sin(drift*Math.PI);
    var settle=lunarEase((t-2.19)/1.36);
    var track=.5+(e.x-.5)*(1-drift)+(.055+.012*e.dir)*arc+.012*e.dir*(drift-brake);
    // The launch frame already contains the original steering offset.
    // Only add the change until that frame has blended out completely.
    track+=.18*(lunarCourse-e.startCourse*(1-drift))*(1-settle);
    var height=e.y*(1-drift)+.243*drift;
    var zoom=e.zoom*(1-drift)+Math.max(scale*.83,Math.min(3.5,h/238))*drift;
    zoom=zoom*(1-settle)+scale*settle;
    track=Math.min(track,lunarRightLimit(w,zoom));
    return {x:w*track,y:(h*height+13*zoom)*(1-brake)+focus*brake,scale:zoom};
  }
