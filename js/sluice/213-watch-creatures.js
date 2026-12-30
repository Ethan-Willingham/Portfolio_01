  // The little creatures inside the shells. Body geometry stays in world
  // pixels, including the dark keys between the metal and the living parts.
  // Distance drives the two opposing leg tripods. Time only drives breathing,
  // feelers and sparks, so a stopped crawler never runs on the spot.
  var watchFoePaths = Object.create(null);
  function watchPlate(path, fill, edge, width) {
    var p = watchFoePaths[path];
    if (!p) p = watchFoePaths[path] = new Path2D(path);
    if (fill) { ctx.fillStyle = fill; ctx.fill(p); }
    if (edge) { ctx.lineWidth = width || 1; ctx.strokeStyle = edge; ctx.stroke(p); }
  }

  // Roaches run almost flush to the rock. A low shield hides the
  // head. The long feelers probe ahead independently even at a standstill.
  function watchRoach(t, phase, step, wind, impact, broken) {
    var edge='#140f11', flash=impact>.42;
    ctx.save();
    ctx.translate(1.5*wind-1.6*impact,5.1+Math.cos(phase*2)*step*.22);
    for(var side=-1;side<=1;side+=2){
      // Three pairs of short, swept legs. The hind pair trails the abdomen.
      for(var i=0;i<3;i++){
        var stroke=phase+((i===1)===(side===1)?Math.PI:0);
        var x=-6+i*5, foot=x-7+i*4+Math.sin(stroke)*step*2.4;
        var y=(side===1?5.7:4.4)-Math.max(0,Math.cos(stroke))*step*1.7;
        ctx.beginPath();ctx.moveTo(x,1);
        ctx.lineTo(x-2+i,side===1?1.7:2.35);ctx.lineTo(foot,y);
        ctx.lineTo(foot+(i===2?2:-2),y-.15);
        ctx.lineWidth=2.2;ctx.strokeStyle=edge;ctx.stroke();
        ctx.lineWidth=.95;ctx.strokeStyle=side===1?'#ac7a54':'#654532';ctx.stroke();
      }
    }
    ctx.translate(0,-wind*1.25);
    ctx.rotate(-.11*wind+.06*impact);
    for(var a=0;a<2;a++){
      var tip=27-a*3+1.5*Math.sin(t*2.8+a*2);
      var lift=-3.5-a*6+2.4*Math.sin(t*4.2-a*1.6)-wind*3;
      ctx.beginPath();ctx.moveTo(10,1);
      ctx.bezierCurveTo(15,-2-a*3,tip-7,lift-3,tip,lift);
      ctx.lineWidth=1.9;ctx.strokeStyle=edge;ctx.stroke();
      ctx.lineWidth=1;ctx.strokeStyle=wind>.35?'#ffc073':'#b38762';ctx.stroke();
    }
    // The wing covers are fuller across the back. Keep the tips of
    // the feet and feelers in place as the shell rises.
    ctx.translate(0,-.5);
    ctx.scale(1,1.17);
    // Short paired tail spurs, folded wing covers and a thin dorsal seam.
    watchPlate('M-10 1L-16 -1L-12 2L-16 3.8L-9 3Z','#684534',edge,1);
    watchPlate('M-13 1Q-9 -5.4 3 -4L9 0L4 3Q-7 5 -13 1Z',flash?'#dca570':'#35201c',edge,1.45);
    watchPlate('M-12 1Q-8 -5 3 -4L5 -1L0 1.3L-8 1.6Z',flash?'#ffe1a1':'#5d3827');
    watchPlate('M-11 -.3Q-6 -4.8 2 -4L.6 -3.1Q-6 -2.7 -11 -.3Z','#ae8060');
    watchPlate('M-11 1L3 -.35M-7 1L-6 3M-4 .7L-3 3M-1 .4L0 3',null,edge,.85);
    if(broken)watchPlate('M-5 -3L-2 -2L-4 0L-2 2',null,edge,1);
    // The head peeks out below the edge of the shield.
    watchPlate('M5 -1L10 -.8L12 2.1L9 3.5L5 2.5Z','#291b18',edge,1);
    watchPlate('M1 -4Q7 -5 10 -.3L7 2.8L1 2Z',flash?'#ffe1a1':'#412920',edge,1.2);
    watchPlate('M2 -3.8Q7 -4.7 9 -.5L6 -2.2L2 -2.6Z','#9f7250');
    watchPlate('M8 .4L10.3 .5L10 1.8L8.3 2Z',wind>.3?'#fff7b7':'#ecb669');
    if(wind>0){
      ctx.globalAlpha*=wind;
      watchPlate('M10 1L15 -1L12 1.5L14 4L10 3Z','#ffad4e');
      watchPlate('M0 -4L1 2M-4 -2L-3 2',null,'#ffb35e',1.4);
    }
    ctx.restore();
  }

  // The bow shock always points against the actual fall, independent of
  // which way the occupant turns. Taper the flame into separate hot scraps.
  function watchFoeEntry(t, vx, vy) {
    ctx.save();ctx.rotate(Math.atan2(vy,vx));
    var size=.95+.045*Math.sin(t*29);
    ctx.scale(size,size);
    var flicker=1+.13*Math.sin(t*13)+.1*Math.sin(t*23);
    ctx.scale(flicker,1);
    watchPlate('M12 -7Q18 2 10 10L-38 12L-26 7L-77 5L-48 .6L-79 -10L-33 -7L-53 -15Z','rgba(247,64,31,.24)');
    watchPlate('M-43 -11L4 -12Q20 0 5 12L-41 10L-27 6L-62 2L-36 -1L-52 -7L-21 -5Z','rgba(255,87,19,.75)');
    watchPlate('M-26 -8L4 -11Q21 0 6 11L-24 8L-15 5L-39 2L-22 0L-49 -5L-13 -4Z','#ffad36');
    watchPlate('M-9 -10L5 -10Q19 0 5 10L-10 7L-23 2L-6 2L-31 -4L-3 -5Z','#fff3aa');
    for (var i=0;i<13;i++) {
      var a=(t*(1.8+i%4*.33)+i*.645)%1;
      var y=(i%2?1:-1)*(6+i%7+a*7)+Math.sin(t*9+i*3)*1.8;
      ctx.fillStyle=a<.5?'#ffe694':'#ff7032';
      ctx.fillRect(-5-74*a,y,1+(1-a)*(i%5+2),1.3-a);
    }
    ctx.restore();
  }

  function watchDrawFoe(e,time) {
    var phase=(e.stride||0)*.44+(e.id%9)*.71;
    var t=time+(e.id%13)*.47;
    var step=Math.min(1,(Math.abs(e.vx)+Math.abs(e.vy))*.027);
    var fold=e.sky?1:0;
    var emerge=!fold&&e.spawn>0?Math.min(1,e.spawn/.9):0;
    var wind=e.wind>0?Math.max(0,1-e.wind/.55):0;
    var impact=Math.min(1,(e.hit||0)/.14);
    var broken=e.hp*2<=e.maxHp;
    var ang=Number.isFinite(e.angle)?e.angle:(e.dir<0?Math.PI:0);
    if (ang===0 && e.dir<0) ang=Math.PI;
    var facing=Math.cos(ang);
    ctx.save();ctx.translate(e.x,e.y);
    ctx.scale(WATCH_ROACH_SCALE,WATCH_ROACH_SCALE);
    ctx.lineJoin='round';ctx.lineCap='round';
    if (e.sky) watchFoeEntry(t,e.vx,e.vy);
    ctx.rotate(ang);
    if (facing<-.001 || (Math.abs(facing)<=.001 && e.dir<0)) ctx.scale(1,-1);
    if (!fold && Math.abs(e.vy)<135) {
      ctx.fillStyle='rgba(10,5,16,.42)';
      ctx.beginPath();ctx.ellipse(0,11,11,2.55,0,0,Math.PI*2);ctx.fill();
    }
    if (emerge) {
      var a = Math.max(0,1-emerge);
      // The gravel lifts and the eyes show first. No bright flash on spawn.
      ctx.fillStyle='rgba(16,7,18,.83)';
      ctx.beginPath();ctx.ellipse(-1,1,10+3*a,2.8+4.5*a,-.18,0,Math.PI*2);ctx.fill();
      for (var i=0;i<9;i++) {
        var f=(a*2+i*.65)%1;
        ctx.fillStyle=i%3?'#b4744a':'#ffc272';
        ctx.fillRect((i%2?1:-1)*(5+f*10),1-5*Math.sin(f*Math.PI)+i%4,2.4-f*2,2-f*1.6);
      }
      var rise=Math.min(1,.21+a*1.04);
      ctx.translate(-5*emerge,emerge);ctx.scale(.65+.35*rise,rise);
    }
    watchRoach(t,phase,step,wind,impact,broken);
    ctx.restore();
  }
