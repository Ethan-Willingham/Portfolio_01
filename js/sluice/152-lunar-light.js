  // The projector takes its colours from the three sample lenses. Layer
  // the ribbons behind Earth and the peaks, with a slower veil above.
  var lunarVeil;
  function lunarProject(w,h,t,drift) {
    if (!lunarVeil) lunarVeil=lunarPlate(480,144);
    var g=lunarVeil.getContext('2d');
    g.clearRect(0,0,480,144);
    g.globalCompositeOperation='lighter';
    for (var n=0;n<3;n++) {
      var col=LUNAR_COLORS[3+n];
      var gradient=g.createLinearGradient(0,0,0,64);
      gradient.addColorStop(0,col+'00'); gradient.addColorStop(.64,col+'40');
      gradient.addColorStop(.89,col+'a8'); gradient.addColorStop(1,col+'00');
      g.fillStyle=gradient;
      for (var i=0;i<480;i++) {
        var a=i*.012+drift*.38;
        var fold=Math.sin(a*2+t*.49+n*.74+1.3*Math.sin(a*3-t*.31))+
          .37*Math.cos(a*6+.6*t+n*.25);
        var y=Math.round(30+24*fold+Math.sin(a-t*.21)*17+n*8);
        g.setTransform(1,0,.08,1,i-4,y-11);
        g.globalAlpha=(.46+.34*Math.cos(a*3-t*.4))*(.62+.38*tileHash01(i,n,731));
        g.fillRect(0,0,1.3,64);
      }
      g.resetTransform();
    }
    ctx.save(); ctx.globalCompositeOperation='lighter';
    ctx.drawImage(lunarVeil,0,0,w,h*.56); ctx.restore();
  }

  // The capsules landed at different angles. The old pressure doors and
  // spindles are still visible in the back wall after the pilots leave.
  function lunarGeode(x,y,pod,found) {
    var tint=LUNAR_COLORS[pod.kind], t=lunar.t;
    ctx.save(); ctx.translate(x,y-29);
    lunarGlow(0,0,128,tint,found? 0.095:.2);
    ctx.save();
    ctx.rotate((pod.kind-4)*.29);
    ctx.fillStyle='#0b101f'; ctx.beginPath(); ctx.arc(0,0,45,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='#434554';ctx.lineWidth=3;ctx.stroke();
    ctx.lineWidth=1;ctx.strokeStyle='#716451';
    ctx.beginPath();ctx.arc(0,0,39,0,Math.PI*2);ctx.stroke();
    for (var n=0;n<16;n++) {
      ctx.rotate(Math.PI/8);
      ctx.fillStyle=n%4?'#666476':'#b49262'; ctx.fillRect(-1,-44,2,3);
      if (n%2) { ctx.fillStyle='#292b3c';ctx.fillRect(-2,-38,4,12); }
    }
    ctx.fillStyle='#191d2e';ctx.beginPath();ctx.arc(0,0,28,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='#50505a';ctx.stroke();
    ctx.restore();
    ctx.save(); ctx.globalAlpha=found? 0.36:.86; ctx.strokeStyle=tint;ctx.lineWidth=1.4;
    for (var j=0;j<3;j++) {
      ctx.beginPath();ctx.arc(0,0,35,t*.34+j*2.094,t*.34+j*2.094+1.28);ctx.stroke();
    }
    lunarText('0'+(pod.kind-2),0,-6,16,tint,'center');
    ctx.restore();
    for (var i=0;i<28;i++) {
      var dx=tileHash01(i,pod.kind,832)*168-84;
      var dy=32-((tileHash01(i,5,42)*94+t*(4+i%4))%94);
      ctx.globalAlpha=.35+.26*Math.sin(i+t*1.5);
      ctx.fillStyle=tint;ctx.fillRect(dx+2*Math.sin(t+i),dy,1.5,1.5);
    }
    ctx.restore();
  }
  function lunarRescueFlare() {
    var m=lunar,p=m.rig;
    if (m.cheer<=0) return;
    var full=m.crew.length===3,elapsed=(full?8:2)-m.cheer;
    ctx.save();
    ctx.globalCompositeOperation='lighter';
    for (var i=0;i<(full?75:20);i++) {
      var age=elapsed-tileHash01(i,0,51)*(full?5.6:.4);
      if (age<=0 || age>1.55) continue;
      var d=(1-Math.exp(-age*2))*(40+90*tileHash01(i,4,71));
      var angle=tileHash01(i,8,72)*Math.PI*2;
      var x=p.x+11+Math.cos(angle)*d,y=p.y+10+Math.sin(angle)*d*.67-25*age;
      ctx.globalAlpha=Math.sin(age*2);
      ctx.fillStyle=LUNAR_COLORS[full?3+i%3:m.crew[m.crew.length-1].kind];
      ctx.fillRect(x-2,y,5,1);ctx.fillRect(x,y-2,1,5);
    }
    ctx.restore();
  }
