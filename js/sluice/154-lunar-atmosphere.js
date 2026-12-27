  // From the same point of light in the lunar sky to the curved blue
  // horizon below the pilot. The rig and the sky switch render targets
  // together at altitude, before the real valley emerges through cloud.
  function lunarReturnSky(m,f) {
    var w=viewW,h=viewH,t=f.t,clock=m.skyTime+m.t;
    var alt=LUNAR_SURFACE*TILE-m.camY;
    var longitude=(m.camX-(LUNAR_PAD+.5)*TILE)/(LUNAR_COLS*TILE);
    var drift=Math.sin(longitude*Math.PI*2);
    var depart=lunarEase(t/1.36),turn=lunarEase((t-.63)/1.84);
    drawLunarStars(w,h,clock,.38*depart);
    if (lunarPrism() && !turn) {
      ctx.save();ctx.globalAlpha*=1-depart;lunarProject(w,h,clock,drift);ctx.restore();
    }
    // Start on the exact live parallax, including at the far meridian.
    var diameter=Math.min(w*.43,h*.41);
    var x=w*.705-drift*10;
    var y=h*(.238+.33*lunarEase(.5-.5*Math.cos(longitude*Math.PI*2)))+
      Math.max(-.2*h,Math.min(h*.12,alt*.038));
    var q=Math.min(1.36,Math.max(0,(t-.41)/2.12));
    var r=diameter/2.6+h*(.38*q*q+1.53*Math.pow(q,5));
    var cx=x*(1-depart)+w*.781*depart-w*.423*lunarEase((t-1.28)/1.95);
    var top=(y-diameter/2.6)*(1-depart)+h*(.163*depart+.438*turn-.91*lunarEase((t-2.48)/1.55));
    var cy=top+r;
    if (t>0) lunarSlipstream(w,h,clock,Math.max(0,t-.66),.88*depart*(1-lunarEase((t-1.56)/.7)));
    if (t<2.46) {
      ctx.save();ctx.translate(cx,cy);ctx.rotate(.52*turn);
      drawLunarEarth(0,0,r*2.6);
      ctx.restore();
    }
    if (t>1.68) lunarEarthLimb(w,h,cx,cy,r,t);
    if (t<1.7) {
      if (!lunarRange) lunarRange=buildLunarRange(false);
      if (!lunarMare) lunarMare=buildLunarRange(true);
      var drop=h*1.02*depart;
      drawLunarBand(lunarRange,w,h,drift*50,h*.306+alt*.15+drop,LUNAR_BG.highlands[1]);
      drawLunarBand(lunarMare,w,h,longitude*1024,h*.343+alt*.27+drop,LUNAR_BG.basin[2]);
    }
  }

  // The atmosphere starts as a thin luminous edge on the spinning globe.
  // Follow the circle all the way through the frame. A shallow shell of
  // high clouds moves with the surface, close banks whip past the camera.
  function lunarEarthLimb(w,h,cx,cy,r,t) {
    var fade=lunarEase((t-1.68)/.78);
    var close=lunarEase((t-2.26)/1.16);
    var thick=Math.min(r*.34,h*(.09+.2*close));
    var alpha=ctx.globalAlpha;
    ctx.save();
    ctx.globalAlpha=alpha*fade;
    // Express both shells as ordinary radial fills. Nonzero inner radii
    // can compile a separate two-circle shader on the first reentry.
    var outer=r+thick*2.3, edge=r/outer, band=1-edge;
    var scatter=ctx.createRadialGradient(cx,cy,0,cx,cy,outer);
    scatter.addColorStop(edge,'#94e7ff');
    scatter.addColorStop(edge+.06*band,'#338dffc9');
    scatter.addColorStop(edge+.23*band,'#2764c888');
    scatter.addColorStop(edge+.62*band,'#26469332');
    scatter.addColorStop(1,'#17376d00');
    ctx.fillStyle=scatter;ctx.fillRect(0,0,w,h);
    // Keep the coast and cloud patterns of the globe visible through
    // the first blue haze. Fill the near field with long rolls of vapour.
    ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.clip();
    var depthBand=Math.min(1,h*.72/r);
    var sea=ctx.createRadialGradient(cx,cy,0,cx,cy,r);
    sea.addColorStop(1-depthBand,'#0a2864');sea.addColorStop(1-.54*depthBand,'#1458a0');
    sea.addColorStop(1-.15*depthBand,'#419bcd');sea.addColorStop(1-.033*depthBand,'#9ad9fb');sea.addColorStop(1,'#e5ffff');
    ctx.fillStyle=sea;ctx.fillRect(0,0,w,h);
    ctx.imageSmoothingEnabled=true;
    for(var i=0;t>2.03 && i<54;i++){
      var depth=tileHash01(i,83,121);
      var a=(tileHash01(i,81,121)-.5)*2.1;
      var dx=(a-.36*close)*w;
      var theta=dx/r;
      var gap=h*(.026+Math.pow(depth,2)*(.48+.48*close));
      var span=(.08+.46*tileHash01(i,82,121))*(.65+depth)*w*(1+.3*close);
      var sprite=lunarVapour(i);
      if (!sprite || Math.abs(theta)>1.26 || gap>r*.8) continue;
      ctx.save();
      ctx.translate(cx+(r-gap)*Math.sin(theta),cy-(r-gap)*Math.cos(theta));
      ctx.rotate(theta-.052);
      ctx.globalAlpha=alpha*fade*lunarEase((t-2.03)/.58)*(.24+.6*depth);
      var tall=span*(.063+.168*depth);
      ctx.drawImage(sprite,-span/2,-tall/2,span,tall);
      ctx.restore();
    }
    ctx.restore();
    // Light catches the last thin slice of air at the right of the bank.
    var sx=Math.min(.79*w,cx+.64*r), sy=cy-Math.sqrt(r*r-(sx-cx)*(sx-cx));
    var flare=fade*(1-lunarEase((t-2.57)/.84));
    if (flare>0) lunarHorizonSun(sx,sy-h*.012,h*.26,flare,window.SluiceOptions && window.SluiceOptions.lowFlash,false);
  }

  function lunarVapour(i) {
    // Use the valley's own weather sprites, already tinted to local light.
    var bank=cloudSprites && cloudSprites[i%3];
    if (!bank || !bank.length) return null;
    var s=bank[Math.floor(i/3)%bank.length];
    return s && s.ready?s.color:null;
  }

  function drawLunarAtmosphere(f) {
    if (f.quiet || f.t>=4.17) return;
    var cloud=lunarEase((f.t-3.22)/.83);
    ctx.save();
    ctx.imageSmoothingEnabled=false;
    ctx.globalAlpha=1-cloud;
    if (cloud<1) lunarReturnSky(lunar,f);
    ctx.restore();
  }

  function lunarAirRush(f) {
    var t=f.t,w=viewW,h=viewH;
    if (f.quiet || t<1.88 || t>4.92) return;
    var speed=lunarEase((t-1.88)/.8)*(1-lunarEase((t-3.76)/1.16));
    var quiet=window.SluiceOptions && window.SluiceOptions.lowFlash;
    ctx.save();
    ctx.setTransform(dpr,0,0,dpr,0,0);
    // Three staggered banks cross the camera at different depths. Their
    // edges leave a clear pocket around the vehicle at peak heating.
    if (t>2.97) {
      var mist=lunarEase((t-2.97)/.62)*(1-lunarEase((t-3.64)/.83));
      ctx.imageSmoothingEnabled=true;
      var fog=ctx.createLinearGradient(0,0,0,h);
      fog.addColorStop(0,'#6faedf');fog.addColorStop(.72,'#cae9ff');fog.addColorStop(1,'#fff3e2');
      ctx.globalAlpha=.32*mist;ctx.fillStyle=fog;ctx.fillRect(0,0,w,h);
      for(var i=0;i<15;i++){
        var at=3.22+i*.085, z=tileHash01(i,2,166);
        var dy=(t-at)*(.96+z*1.56);
        if(Math.abs(dy)>.9)continue;
        var sprite=lunarVapour(i+7);
        if (!sprite) continue;
        var span=w*(.77+.7*z), high=h*(.3+.55*z);
        var x=w*((i%2?.12:.97)-dy*.34), y=h*(.51-dy);
        ctx.globalAlpha=mist*(.29+.32*z);
        ctx.drawImage(sprite,x-span/2,y-high/2,span,high);
      }
    }
    if (!quiet) {
      ctx.translate(w/2,h/2);
      ctx.rotate(f.angle);
      ctx.fillStyle='#f1faff';
      var size=Math.hypot(w,h);
      for (var n=0;n<105;n++) {
        var q=tileHash01(n,63,18);
        var px=size*(tileHash01(n,79,18)-.5);
        var py=size*(.5-(tileHash01(n,28,18)+t*(.56+1.45*q))%1);
        ctx.globalAlpha=speed*(.055+.22*q)*lunarEase(Math.abs(px)/95);
        ctx.fillRect(px,py,.6+q,h*speed*(.012+.12*q*q));
      }
    }
    ctx.restore();
  }
