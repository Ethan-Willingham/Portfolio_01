  // Reentry, in the rig's frame of travel. The hot layer follows the
  // blunt nose, peels away at the shoulders and rolls into two wakes.
  // Drive the entire flow from flight time, independent of the frame rate.
  function drawLunarPlasma(time,heat,quiet) {
    if (!(heat>0)) return;
    var h=Math.min(1,heat), length=24+94*h;
    var intensity=ctx.globalAlpha*lunarEase(h*1.65)*(quiet?0.66:1);
    var t=time*(quiet?0.64:1);
    ctx.save();

    // Diffuse light extends a little below the shock. Keep a dark channel
    // behind the cab so its drill, chimney and silhouette stay readable.
    ctx.globalAlpha=intensity;
    ctx.save();
    ctx.translate(0,10); ctx.scale(1,.66);
    lunarGlow(0,0,24+16*h,'#ff5025',.28+.17*h);
    lunarGlow(0,5,22,'#ffae3a',.58);
    ctx.restore();

    function plume(length,base,core,flame,tip) {
      var g=ctx.createLinearGradient(0,16,0,-length);
      g.addColorStop(0,base); g.addColorStop(.2,core);
      g.addColorStop(.58,flame); g.addColorStop(1,tip);
      return g;
    }
    var haze=plume(length,'#ffb164','#ff501baa','#e9286155','#f9369200');
    var shell=plume(length,'#fff8ad','#ff9921','#fc462ca8','#ff2a7100');
    var lining=plume(length*.74,'#fffbe4','#ffde63','#ff662978','#ff674800');
    var flare=plume(length*.86,'#ffe5aa','#ffcd67cc','#ff71317a','#ff316a00');

    for (var side=-1;side<=1;side+=2) {
      ctx.save();
      ctx.scale(side,1);
      ctx.globalAlpha=intensity;
      ctx.save();
      ctx.translate(16,-14); ctx.scale(1,2);
      lunarGlow(0,0,12+9*h,'#ff4427',.52*h);
      ctx.restore();

      // Wave phase travels up the wake. The outer tongues have more room
      // to turn than the fast, narrow yellow core hugging the body.
      var phase=t*18+side*2.1;
      for (var band=0;band<4;band++) {
        var width=band===0?11:band===1?6:band===2?2.65:2;
        var offset=band===0 ? 2 : band===1 ? .15 : band===2 ? -1.2 : 3.2;
        ctx.fillStyle=band===0?haze:band===1?shell:band===2?lining:flare;
        ctx.globalAlpha=intensity*(band===0 ? .42*h : band===1 ? .91 : band===2 ? .88 : .78*h);
        ctx.beginPath();
        for (var i=0;i<=64;i++) {
          var q=1-Math.abs(i-32)/32;
          var a=phase-14*q+band*q*.77;
          var roll=Math.sin(a)+.46*Math.sin(1.67*a+side);
          var center=14.4+Math.min(1,q*7)*offset+
            h*(Math.sin(q*5.2)*3.9+q*roll*6.2);
          var spread=width*(.55+.45*h)*(1-q)*Math.min(1,q*6)*
            (1+Math.sin(q*4.7)*.35+.3*roll+q*.36*Math.sin(2.43*a+band));
          var x=center+(i<32?spread:-spread), y=10-(length+6)*q;
          if (!i) ctx.moveTo(x,y);
          else ctx.lineTo(x,y);
        }
        ctx.closePath(); ctx.fill();
      }

      // Slivers of the incandescent sheet curl outward and detach.
      for (i=0;i<6;i++) {
        var seed=tileHash01(i,side,492);
        q=(t*(1.14+seed*.54)+(i+.3*seed)/6)%1;
        x=14+q*(12+10*seed)+1.8*Math.sin(phase-8*q);
        y=7-q*length*.87;
        var curl=side*3.5*Math.sin(phase*.53+i)+3;
        var tip=length*(.07+.15*seed)*Math.sin(q*Math.PI);
        ctx.globalAlpha=intensity*h*.64*Math.sin(q*Math.PI);
        ctx.fillStyle=seed<.5?'#ff7144':'#ff5373';
        ctx.beginPath(); ctx.moveTo(x,y);
        ctx.bezierCurveTo(x+1,y-.5*tip,x+curl*2,y-.62*tip,x+curl,y-tip);
        ctx.bezierCurveTo(x+curl*1.6,y-.63*tip,x-.8,y-.6*tip,x,y);
        ctx.fill();
      }

      // Fragments leave the shoulders with the flow, accelerating as
      // they strip away. Fade both ends of each flight before recycling.
      if (!quiet) for (i=0;i<26;i++) {
        var v=tileHash01(i,side,538), fan=tileHash01(i,side,519);
        q=(time*(1.55+.95*v)+tileHash01(i,side,554))%1;
        x=13+7*fan+(fan*35-10)*q+2*q*Math.sin(phase*.5+i);
        y=10-length*(q*.6+q*q*.4)*(.61+.56*v);
        var size=(.61+v*.79)*(1-q*.5);
        var tail=(1+8*v*v)*(.5+h*.5);
        ctx.globalAlpha=intensity*h*lunarEase(q*11)*(1-q*q);
        ctx.fillStyle=v>.75?'#fff7ba':fan>.5?'#ff9653':'#ff6557';
        ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x+size,y);
        ctx.lineTo(x-(fan-.3)*tail*.37,y+tail); ctx.fill();
      }
      ctx.restore();
    }

    // A single continuous bow across the treads. Broad amber outer skin
    // and a pale, almost white pressure line just inside its leading edge.
    for (var layer=0;layer<3;layer++) {
      var r=layer===0?19:layer===1?17.1:15.6;
      var width0=(layer===0?7:layer===1?5:2.2)*(.58+.42*h);
      var color=layer===0?'#fc4a2e':layer===1?'#ffad2c':'#fffbd6';
      var arc=ctx.createLinearGradient(0,-18,0,14);
      arc.addColorStop(0,color+'00'); arc.addColorStop(.53,color+'98'); arc.addColorStop(1,color);
      ctx.globalAlpha=intensity*(layer===0 ? .55*h : 1);
      ctx.fillStyle=arc;
      ctx.beginPath();
      ctx.moveTo(-r-6,-18);
      ctx.bezierCurveTo(-r,5,-r+1,r,0,r);
      ctx.bezierCurveTo(r-1,r,r,5,r+6,-18);
      ctx.bezierCurveTo(13,-3,16,r-width0,0,r-width0);
      ctx.bezierCurveTo(-16,r-width0,-13,-3,-r-6,-18);
      ctx.fill();
    }
    ctx.restore();
  }
