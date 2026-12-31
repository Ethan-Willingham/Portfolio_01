  // The wet face of every tray is the solver's floor, drawn at world
  // scale. Cache the steel and joinery, never the water or the cargo.
  var washArt=null;
  function washRackArt(count,open) {
    var ground=count*WASH_PITCH+68, sheet=document.createElement('canvas');
    sheet.width=416*3; sheet.height=(ground+64)*3;
    var c=sheet.getContext('2d');
    c.scale(3,3); c.translate(8,60);
    var ink='#211c23', shadow='#392728', oak='#985032', sun='#de9354', brass='#eab25e';
    function rect(x,y,w,h,fill) { c.fillStyle=fill; c.fillRect(x,y,w,h); }
    function disc(x,y,r,fill) { c.beginPath(); c.arc(x,y,r,0,6.284); c.fillStyle=fill; c.fill(); }
    function line(path,w,col) {
      c.strokeStyle=col; c.lineWidth=w; c.beginPath(); c.moveTo(path[0],path[1]);
      for (var i=2;i<path.length;i+=2) c.lineTo(path[i],path[i+1]);
      c.stroke();
    }
    function pin(x,y) {
      disc(x,y,1.7,ink);disc(x,y,1.05,'#be8956');rect(x-.7,y-.85,1,.85,'#ffdfa0');
    }
    function iron(x,y,w,h) {
      rect(x,y,w,h,ink);rect(x+1,y+1,w-2,h-2,'#536166');
      rect(x+1,y+1,w-2,1,'#a3abb0');rect(x+1,y+h-3,w-2,2,'#303441');
      rect(x+1,y+1,1,h-3,'#939395');
    }
    function girder(x,y,x2,y2,w) {
      var len=Math.hypot(x2-x,y2-y);
      c.save(); c.translate(x,y); c.rotate(Math.atan2(y2-y,x2-x)); c.translate(0,-w/2);
      rect(0,0,len,w,ink);rect(1,1,len-2,w-2,'#633725');
      rect(1,1,len-2,w*.41,'#86452a'); rect(1,1,len-2,1,'#b56a42');
      rect(2,w-2,len-4,1,shadow);
      for(var t=8;t<len-16;t+=25) rect(t,w*.55,10+t%7,.65,'#462725');
      c.restore();
    }
    function pipe(path,w) {
      c.lineJoin='round';
      line(path,w+3,ink);line(path,w,'#773925');line(path,w*.62,'#b56537');line(path,1.3,'#fac580');
    }
    // A pair of trestles, splayed feet and pinned knees. Sky shows
    // between the runs, including behind the two waterfall gaps.
    for (var n=0;n<2;n++) {
      var x=n?321:107, sign=n?-1:1;
      var top=n ? 72 : 7;
      girder(x,top,x,ground-5,11);
      girder(x,ground-62,x-40*sign,ground-4,9);
      for(var i=0;i<count;i++) {
        var tray=washGeometry(i), y=tray.y+(x-tray.x)*tray.dir*WASH_SLOPE+7;
        girder(x,y+29,x+36*sign,y+4*tray.dir*sign,7);
        iron(x-7,y+22,14,7);pin(x,y+25);
      }
      for (var m=0;m<=1;m++) {
        var foot=x-m*40*sign;
        rect(foot-15,ground-9,30,9,ink);
        rect(foot-14,ground-8,28,5,'#625652');rect(foot-14,ground-8,27,1.5,'#a38872');
        iron(foot-9,ground-15,18,8);pin(foot,ground-11);
      }
    }
    girder(46,7,46,ground-6,10);
    girder(45,14,98,45,8);
    girder(1,6,137,6,9);
    // Copper feed tank, a cutaway sight glass and the pipe down to
    // the impeller. The tall narrow glass is the live return column.
    pipe([11,-35,11,-51,27,-51,27,-42],5);
    pipe([11,-35,11,ground-32,26,ground-20],8);
    rect(8,14,6,ground-55,ink);rect(9,15,4,ground-57,'#203e48');
    for (var sy=15;sy<ground-34;sy+=46) iron(4,sy,14,6);
    pipe([34,-3,34,22,54,22],10);
    iron(47,14,7,16);
    rect(0,-44,43,44,ink);
    var copper=c.createLinearGradient(1,0,42,0);
    ['#683328','#d9894b','#f3b36d','#a25330','#542b27'].forEach(function(col,k) {copper.addColorStop(k/4,col);});
    rect(1,-43,41,42,copper);
    iron(-2,-45,47,6);iron(-2,-6,47,6);
    for (i=0;i<4;i++) {pin(4+11*i,-42);pin(4+11*i,-3);}
    rect(6,-39,29,33,ink);rect(8,-37,25,29,'#17313d');
    rect(9,-36,2,27,'#39565d');
    for(i=0;i<5;i++)rect(36,-12-i*5,3,1,'#f9d28e');
    // Open iron grate with amber approach lights and two painted corners.
    iron(46,0,89,9);
    for(i=50;i<133;i+=5)rect(i,1,3,5,'#141d24');
    for(i=0;i<2;i++){
      var post=i?133:48;
      iron(post-2,-8,4,16);
      rect(post-3,-10,6,6,ink);rect(post-2,-9,4,4,open?'#f5a52c':'#a24328');
      rect(post-1,-9,2,2,open?'#fff7af':'#ff7853');
      for(var patch=0;patch<3;patch++) line([post+(i?-1:1)*patch*5,6,post+(i?-1:1)*(patch*5+3),1],2,brass);
    }
    // Sump, pressure pump and drain pipe across the foundation.
    var sump=ground-26, end=count%2 ? 346 : 85;
    pipe([end,sump+14,30,sump+14],8);
    for (i=63;i<end;i+=62) iron(i,sump+8,7,12);
    rect(end-45,sump-1,89,18,ink);
    rect(end-44,sump,87,13,'#194453');
    iron(end-47,sump+6,93,10);
    for(i=-40;i<=40;i+=10) rect(end+i,sump+9,6,3,ink);
    for(i=-1;i<=1;i+=2) iron(end+39*i-3,sump-12,7,27);
    iron(3,ground-10,51,10);pin(9,ground-5);pin(47,ground-5);
    disc(29,ground-23,21,ink);disc(29,ground-23,19,'#945238');
    disc(29,ground-23,17,'#d78248');disc(29,ground-23,15,'#27262a');
    for(i=0;i<10;i++)pin(29+17.6*Math.cos(i*.628),ground-23+17.6*Math.sin(i*.628));
    for(i=0;i<count;i++) {
      var t=washGeometry(i);
      c.save(); c.translate(t.x,t.y); c.scale(t.dir,1);
      // The splashback catches overshoot from the tray above.
      if (i) {
        iron(-8,-43,8,50);rect(-3,-41,2,46,'#b6633c');
        for(var j=-39;j<4;j+=18)pin(-4,j);
        line([-1,-40,8,-45,20,-45],4,ink);
        line([-1,-40,8,-45,20,-45],1.7,'#d48848');
      }
      c.transform(1,WASH_SLOPE,0,1,0,0);
      var l=WASH_RUN;
      rect(0,-14,l,26,ink);
      rect(1,-13,l-2,13,'#3a302e');
      rect(1,-13,l-2,1.5,'#c77c4b');
      rect(1,-11,l-2,2,'#6f3b29');
      rect(1,-9,l-2,9,'#203139');
      rect(1,-7,l-2,6,'#29454b');
      for(j=0;j<6;j++) {
        var bx=48*j;
        rect(bx+1,1,47,9,j%2?oak:'#88452d');
        rect(bx+1,1,47,1.6,sun);
        rect(bx+1,8,47,2,'#603128');
        rect(bx+7+(j*7)%12,6,16,.75,'#532e28');rect(bx+30,4,12,.7,'#c76d42');
        rect(bx+14,7,9,.55,'#bd7040');
        iron(bx,-.5,6,13);pin(bx+3,5);
        rect(bx,-12,5,3,'#87817a');
      }
      for(j=82;j<=246;j+=82) {
        line([j-13,0,j,-2.34,j,0],2,'#c6813b');
        rect(j,-.5,13,2.5,ink);rect(j,1,13,1,'#f7ce6f');
        rect(j+1,3,11,5,'#342729');rect(j+2,4,9,2,'#84542e');
      }
      iron(l-5,-1,7,13);pin(l-1.5,5);
      c.restore();
    }
    return {sheet:sheet,count:count,open:open};
  }

  function drawWashRack(x,y) {
    var count=paydirt ? paydirt.trays : 3, open=millOpenForTrade();
    var b=washBed, ground=count*WASH_PITCH+68;
    if (!washArt || washArt.count!==count || washArt.open!==open) washArt=washRackArt(count,open);
    ctx.save();ctx.translate(x,y);
    var plate=weatherShadeStructure(washArt,washArt.sheet,x-8,y-60,416,ground+64);
    ctx.drawImage(plate,-8,-60,416,ground+64);
    var fill=b ? b.head/1500 : paydirt ? paydirt.water/WASH_CAPACITY : 0;
    if (fill) {
      ctx.fillStyle='#2b97bb'; ctx.fillRect(8,-8-29*fill,25,29*fill);
      ctx.fillStyle='#73e1ee'; ctx.fillRect(8,-8-29*fill,25,1.5);
    }
    ctx.fillStyle='#c1f1e960';ctx.fillRect(10,-36,2,27);
    for(var h=-34;h<-8;h+=5)ctx.fillRect(27,h,5,.8);
    if (b) drawWashWater(b);
    if (!open) {
      ctx.fillStyle='#2f2222';ctx.fillRect(47,-3,86,9);
      for (var stripe=48;stripe<127;stripe+=12) {
        ctx.beginPath();ctx.moveTo(stripe,-2);ctx.lineTo(stripe+5,5);
        ctx.strokeStyle='#ba6337';ctx.lineWidth=4;ctx.stroke();
      }
    }
    // A return stroke turns the flywheel. With no return flow it rests.
    ctx.save();ctx.translate(29,ground-23);
    ctx.rotate(b ? b.returned*.033 : 0);
    for (var j=0;j<6;j++) {
      ctx.rotate(Math.PI/3);
      ctx.fillStyle='#984833';ctx.fillRect(-2,0,4,14);
      ctx.fillStyle='#efaf5d';ctx.fillRect(-2,3,1,10);
    }
    ctx.fillStyle='#c27543';ctx.fillRect(-4,-4,8,8);
    ctx.fillStyle='#ffcd76';ctx.fillRect(-2,-2,4,4);
    ctx.restore();ctx.restore();
  }
  function drawWashWater(b) {
    var i,g;
    ctx.fillStyle='#80dbe4';
    for (i=0;i<b.pump.length;i++) {
      var point=b.pump[i];
      if (point>14 && point<b.sump-16) ctx.fillRect(9.5,point,3,4);
    }
    if (b.pump.length) {
      var end=b.trays.length%2 ? 346 : 85;
      ctx.fillStyle='#318ca0';ctx.fillRect(end-36,b.sump+2,72,4);
      ctx.fillStyle='#9ae9ee';ctx.fillRect(end-36,b.sump+2,72,1);
    }
    drawWashSurface(b);
    if (paydirt.pending) {
      for (i=0;i<b.catches.length;i++) {
        var saved=b.catches[i];
        if (!saved) continue;
        var tray=b.trays[Math.floor(i/3)],slot=82*(1+i%3);
        for (var m=0;m<Math.min(10,saved);m++) {
          var along=slot+2+(m*7)%9;
          ctx.fillStyle=m%3?'#ffbe37':'#fff5a6';
          ctx.fillRect(tray.x+tray.dir*along,tray.y+along*WASH_SLOPE+5.3-(m%3),1.65,1.5);
        }
      }
    }
    var stone=['#ffbd68','#bd6125','#f5d28a','#e98e3b','#a79c93','#746764','#dbc5ae','#efe3bb'];
    for(i=0;i<b.rocks.length;i++) {
      g=b.rocks[i];
      var r=g.r;
      if (g.item<0) {
        ctx.beginPath();ctx.arc(g.x,g.y,r+.28,0,6.284);
        ctx.fillStyle=stone[g.tint];ctx.fill();
        ctx.lineWidth=.6;ctx.strokeStyle='#633314';ctx.stroke();
        ctx.fillStyle='#fff0a28f';ctx.fillRect(g.x-.6,g.y-r,1.25,1);
      } else {
        ctx.fillStyle='#512f19';ctx.fillRect(g.x-r-.6,g.y-r-.6,2*r+1.2,2*r+1.2);
        ctx.fillStyle=g.item>=3?'#f59bf3':g.item?'#9dffcd':'#ffbe24';
        ctx.fillRect(g.x-r,g.y-r,2*r,2*r);
        ctx.fillStyle='#ffffbb'; ctx.fillRect(g.x-r,g.y-r,r*1.5,r*.9);
      }
    }
    for(i=0;i<b.flashes.length;i++) {
      var f=b.flashes[i], size=(1-f.age/.66)*6;
      ctx.fillStyle=f.item>=3?'#ffc2fb':'#ffec76';
      ctx.fillRect(f.x-size,f.y-size*2,2*size,1);
      ctx.fillRect(f.x,f.y-size*3,1,2*size);
    }
  }
  // Recover a water surface from the particles' local density. The short
  // kernel bridges neighbours but leaves holes and isolated spray in air.
  // Shade the gradient facing the sky so the glints follow real wavelets.
  function drawWashSurface(b) {
    var w=350,h=b.sump+44, field=washArt.surface;
    if (!field) {
      var plane=document.createElement('canvas');
      plane.width=w;plane.height=h;
      var pen=plane.getContext('2d');
      field=washArt.surface={pen:pen,pixels:pen.createImageData(w,h),mass:new Float32Array(w*h)};
    }
    var z=field.mass,pixels=field.pixels.data;
    z.fill(0);pixels.fill(0);
    for (var j=0;j<b.water.length;j++) {
      var g=b.water[j], x=g.x-42,y=g.y+24;
      var left=(x|0)-5,top=(y|0)-5;
      for (var row=top;row<top+11;row++) {
        var base=1-(row-y)*(row-y)/30;
        for (var col=left;col<left+11;col++) {
          var weight=base-(col-x)*(col-x)/30;
          if (weight>0) z[row*w+col]+=weight*weight;
        }
      }
    }
    for (var i=w;i<z.length-w;i++) {
      var mass=z[i];
      if (mass<.19) continue;
      var dy=z[i+w]-z[i-w],dx=z[i+1]-z[i-1];
      var light=Math.min(1,Math.max(0,.95*dy+.26*dx));
      var crest=Math.max(0,1-Math.abs(mass-.66)*1.52)*Math.min(1,light*1.68);
      var gloss=Math.max(0,Math.min(1,Math.abs(dx)*.95+dy*.4));
      var thin=Math.max(0,1-mass*.5);
      var foam=Math.min(1,crest+gloss*.25);
      var k=i*4;
      pixels[k]=20+19*thin+148*foam;
      pixels[k+1]=105+44*thin+32*light+68*foam;
      pixels[k+2]=137+36*thin+22*light+61*foam;
      pixels[k+3]=Math.min(222+32*foam,1150*(mass-.24));
    }
    field.pen.putImageData(field.pixels,0,0);
    ctx.imageSmoothingEnabled=true;
    ctx.drawImage(field.pen.canvas,42,-24);
    ctx.fillStyle='#d7ffffbf';
    for (var a=0;a<b.water.length;a+=3) {
      var drop=b.water[a];
      if (Math.abs(drop.v)<100 && z[Math.round(drop.x-42)+Math.round(drop.y+24)*w]>1.85) continue;
      ctx.fillRect(drop.x-1,drop.y-1.2,Math.abs(drop.v)>100?1:2.5,1.1);
    }
  }
