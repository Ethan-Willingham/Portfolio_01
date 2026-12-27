  // Keep both the silhouette and the two exhausts legible at the wide zoom.
  // Each burn is two opposed, canted nozzles, aligned to the sprung cab.
  function drawRigBurn(p,time,power,reverse,coast,room) {
    if (power<.03) return;
    ctx.save();
    var k=power,angle=p.bodyTiltRender||0;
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
        ctx.globalAlpha=k*(1-q)*.7;
        ctx.fillStyle=main;
        ctx.fillRect((tileHash01(i,sign,116)-.5)*(3+6*q),q*len,.72,1.85);
      }
      if (reverse) {
        ctx.globalAlpha=k;
        ctx.fillStyle='#281b17';ctx.fillRect(-3,-2,6,3);
        ctx.fillStyle='#9a7755';ctx.fillRect(-2,-2,4,1);
        ctx.fillStyle='#c6faff';ctx.fillRect(-1.7,0,3.4,.9);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawDiveJets(p,t) {
    drawRigBurn(p,t,p.divePower,true,0,32);
  }

  // Nearby flecks of ice describe the rig's arc around the limb. They
  // share one continuous clock across ascent and arrival.
  function lunarSlipstream(w,h,time,t,amount) {
    if (amount<=0 || combatReduceMotion) return;
    var bank=lunarEase(t/1.26);
    ctx.save();
    ctx.translate(w*.5,h*.5);
    ctx.rotate(bank*1.45);
    var box=Math.hypot(w,h);
    for(var i=0;i<86;i++){
      var z=tileHash01(i,8,4),rate=.18+z*z*.63;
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

  // The camera rounds the eastern limb in a single shot. In the first
  // frame the planets use exactly the same centres as the last ascent
  // frame. At the other end the range flattens into the playable skyline.
  function drawLunarOrbit(w,h,t,clock,alt,offset) {
    var climb=lunarEase(t/1.65), bend=lunarEase((t-.26)/1.24);
    var roll=lunarEase((t-.82)/1.34);
    var sweep=Math.sin(climb*Math.PI);
    ctx.save();
    ctx.imageSmoothingEnabled=false;
    drawLunarStars(w,h,clock,.19*(1-climb));
    lunarSlipstream(w,h,clock,t,(.68+.32*sweep)*(1-lunarEase((t-.48)/1.25)));
    if (!lunarDisc) lunarDisc=buildLunarDisc(true);
    if (!lunarEarth) lunarEarth=buildLunarEarth(true);
    var homeSize=Math.min(w*.43,h*.41);
    var ed=homeSize*(1+.24*(1-climb));
    var longitude=offset/(LUNAR_COLS*TILE);
    var drift=Math.sin(longitude*Math.PI*2);
    var ex=w*(.8-.095*climb+.078*sweep)-drift*10*climb;
    var ey=h*(1.015-.777*climb)+Math.min(.12*h,alt*.038)*climb;
    if (lunarPrism() && climb>.5) {
      ctx.save();ctx.globalAlpha*=lunarEase((climb-.5)*2);
      lunarProject(w,h,clock,drift);ctx.restore();
    }
    ctx.drawImage(lunarEarth,Math.round(ex-ed*.5),Math.round(ey-ed*.5),ed,ed);
    var radius=Math.min(h*.32,w*.28)+h*(.34*climb+2.34*roll);
    var x=w*(.374-.175*sweep+.11*roll);
    var top=h*(.244+.34*bend+.036*roll)-Math.min(h*.32,w*.28)*(1-bend);
    var y=top+radius;
    // Descent replaces the disc with terrain before its pixels become
    // larger than the mountain silhouettes. The rim uses the same plates.
    if (t<1.86) {
      var size=radius*256/126;
      ctx.save(); ctx.globalAlpha*=1-lunarEase((t-1.54)/.32);
      ctx.drawImage(lunarDisc,x-size*.5,y-size*.5,size,size);
      ctx.restore();
    }
    var visible=lunarEase((t-.77)/.85);
    var glint=lunarEase((t-1)/.61)*(1-lunarEase((t-1.92)/.61));
    var match=lunarEase((t-1.78)/.81);
    drawLunarHorizon(w,h,x,y,radius,clock,visible,glint,{
      mix:match,farX:drift*50,nearX:longitude*1024,
      farY:h*.306+alt*.15,nearY:h*.343+alt*.27
    });
    ctx.restore();
  }

  function drawLunarPass(w,h,e,alt,offset) {
    var t=e.elapsed, sky=e.skyTime+t;
    // A short dissolve without the rolling horizon for reduced motion.
    if (e.quiet) {
      drawLunarSky(w,h,offset,0,sky);
      ctx.save(); ctx.globalAlpha=1-lunarEase(t/2.85);
      drawLunarApproach(w,h,1,sky);ctx.restore();
      return;
    }
    if (t<2.6) drawLunarOrbit(w,h,t,sky,alt,offset);
    else drawLunarSky(w,h,offset,alt,sky);
  }

  // Track the real rig, including its drill, as the camera dives to meet
  // the surface. The same camera as ordinary play takes over at touchdown.
  function lunarArrivalCamera(w,h,e,scale,focus) {
    var t=e.elapsed, x=w*.5, y=focus;
    if (e.quiet) return {x:x,y:y,scale:scale};
    var drift=lunarEase(t/1.32), brake=lunarEase((t-1.38)/2.17);
    var arc=Math.sin(drift*Math.PI);
    var settle=lunarEase((t-2.19)/1.36);
    var track=.5+(e.x-.5)*(1-drift)+.067*arc+.027*(drift-brake);
    var height=e.y*(1-drift)+.255*drift;
    var zoom=e.zoom*(1-drift)+Math.max(scale*.83,Math.min(3.5,h/238))*drift;
    zoom=zoom*(1-settle)+scale*settle;
    return {x:w*track,y:(h*height+13*zoom)*(1-brake)+focus*brake,scale:zoom};
  }
