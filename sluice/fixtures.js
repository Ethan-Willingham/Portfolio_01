// Hand-painted mine works. Bake the timber, rock and metal once. Animate the
// moving leaves, wheel, oil lamp, slats and captured nuggets in world space.
var {drawCatcher, drawGate} = (() => {
  const ink = '#1a1619', pitch = 36 / 277, tau = Math.PI * 2;
  let c, seed;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  function path(a) {
    c.beginPath(); c.moveTo(a[0],a[1]);
    for (let i=2; i<a.length; i+=2) c.lineTo(a[i],a[i+1]);
  }
  function line(fill, w, ...a) {
    path(a); c.strokeStyle = fill; c.lineWidth = w; c.stroke();
  }
  function shape(fill,a,w=0,edge=ink) {
    path(a); c.closePath(); c.fillStyle=fill; c.fill();
    if (w) { c.lineWidth=w; c.strokeStyle=edge; c.stroke(); }
  }
  function box(x,y,w,h,col) { c.fillStyle=col; c.fillRect(x,y,w,h); }
  function disc(x,y,r,col,w=0,edge=ink) {
    c.beginPath(); c.arc(x,y,r,0,tau);
    c.fillStyle=col; c.fill();
    if(w){c.lineWidth=w; c.strokeStyle=edge; c.stroke();}
  }
  function grad(x0,y0,x1,y1,...colors) {
    const g=c.createLinearGradient(x0,y0,x1,y1);
    colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
    return g;
  }
  function glow(x,y,r,color) {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color); g.addColorStop(1,'rgba(255,125,15,0)');
    box(x-r,y-r,2*r,2*r,g);
  }
  function bolt(x,y,s=1) {
    disc(x+.4*s,y+.9*s,2.7*s,'#281713');
    disc(x,y,1.85*s,'#91603d');
    line('#ffd989',.95*s,x-s,y-.55*s,x+.37*s,y-1.18*s);
  }
  // The grain runs down each cut board, including braces.
  function timber(x,y,X,Y,h,lit=1) {
    c.save(); c.translate(x,y); c.rotate(Math.atan2(Y-y,X-x));
    const w=Math.hypot(Y-y,X-x);
    c.translate(0,-h/2);
    const [a,b,d,e]=[
      ['#754532','#4c2b23','#382322','#a16339'],
      ['#c57a42','#9b512b','#74402b','#efaa5b'],
      ['#f6af52','#ca7530','#aa5221','#ffe895']
    ][lit];
    shape(grad(0,0,0,h,a,b,d),[0,.5,w*.4,-.2,w,0,w,h-.25,w*.6,h+.24,2,h,0,h*.8],1.65);
    line(e,1.1,1,.9,w*.47,.8,w*.8,1.15,w-1,.61);
    for (let j=0; j<w*h/38; j++) {
      const u=rnd()*w,v=1+rnd()*(h-2),l=Math.min((w-u)*.9,5+rnd()*30);
      line(rnd()>.38?'#32181970':'#ffcd8454',.26+rnd()*.71,u,v,u+l*.53,v+rnd()*.9-.52,u+l,v+.28);
    }
    for (let i=0; i<w/48; i++) {
      const u=4+rnd()*(w-12), v=2+rnd()*(h-4);
      shape('#32181a91',[u-4,v,u,v-1.2,u+6,v+.16,u+2,v+.28,u+.6,v+1.1]);
    }
    c.restore();
  }
  function cache(x,y,w,h,fn) {
    let cv;
    return () => {
      if (!cv) {
        cv=document.createElement('canvas');
        cv.width=w*3; cv.height=h*3;
        const dest=c;
        c=cv.getContext('2d');
        c.scale(3,3); c.translate(-x,-y); c.lineJoin='round'; c.lineCap='round';
        seed=137;
        fn();
        c=dest;
      }
      c.drawImage(cv,x,y,w,h);
    };
  }
  function flecks(x,y,w,h,count) {
    for (let j=0;j<count;j++){
      const a=x+rnd()*w,b=y+rnd()*h,s=.28+rnd()*1.32;
      line(rnd()>.35?'#29121572':'#ffe9a95e',.3+rnd()*.6,a,b,a+s,b+s*.27);
    }
  }
  function roof() {
    // Two mismatched patches of galvanized iron.
    for(let section=0;section<2;section++) {
      c.save();
      c.transform(1,section?.024:-.055,-.56,1,section?174:46,section?-139:-127);
      const h=section?45:38;
      const n=section?14:15;
      shape('#392323',[0,3,10*n,1,10*n,h+4,0,h+5],2);
      for (let j=0;j<n;j++) {
        const x=j*10,m=h-1+rnd()*3.6;
        const base= ['#ac5731','#88442c','#ac6142','#9b5337','#845040','#686574','#9e8777','#887b78','#8c4b33'][Math.floor(rnd()*9)];
        shape(base,[x,1,x+10.4,0,x+10,m-1.3,x+3,m,x,m-.5],.6,'#311e1c');
        shape('#37222381',[x+7,0,x+10,0,x+10,m,x+8,m,x+7,m-13]);
        line('#eeb07b',.84,x+.75,.9,x+1.2,m*.42,x+.9,m-1);
        for(let z=0;z<15;z++) {
          const ax=x+1+rnd()*8, y=rnd()*(m-4);
          const col=['#ce7441ad','#8c402a87','#49485c68','#e1bfa555','#4a2d2662'][z%5];
          shape(col,[ax,y,ax+1.5,y+1.2,ax+1,Math.min(m-2,y+3+rnd()*18),ax-.45,y+3+rnd()*2]);
        }
        if(j%2===0)bolt(x+5,m-4,.48);
      }
      line('#3c2626',2.7,0,.3,n*10,0);
      line('#efaf6d',1,1,-.6,n*10-1,-1.2);
      c.restore();
    }
  }
  function pipe() {
    // Brass pump elbow drops into the far end of the sluice.
    for(const [dx,dy,w,color] of [
      [0,0,22,'#25191a'],[0,0,18,'#8c441b'],[-.5,-1,15,'#c8761b'],[-1.5,-3,10,'#e89925'],
      [-3,-4,3.4,'#ffd16a'],[-5,-5.5,1.3,'#fff5b2']
    ]) {
      c.beginPath();
      c.moveTo(291,dy-13); c.lineTo(247+dx,dy-13);
      c.quadraticCurveTo(226+dx,dy-13,226+dx,7+dy);
      c.lineTo(226+dx,31);
      c.lineWidth=w; c.strokeStyle=color; c.stroke();
    }
    const band=grad(0,-25,0,0,'#83421b','#ffdf88','#de8725','#7d3a18');
    for (const x of [248,273,284]) {
      shape(band,[x,-26,x+6,-26,x+6,-1,x,0],1.4);
      line('#f9bc56',.68,x+1,-22,x+1,-4);
      bolt(x+3,-10,.54);
    }
    shape(grad(211,0,240,0,'#8e4b1e','#ffd873','#ad5822'),[214,10,238,10,238,17,214,17],1.8);
    bolt(227,13,.75);
  }
  const shed = cache(-5,-151,327,274,()=>{
    // A dark inner shed with recesses between the planks.
    shape(grad(55,-37,287,-37,'#17161c','#a25e28','#2f1f20'),[67,-92,277,-108,280,25,189,26,73,17],2);
    for (let i=0;i<19;i++) {
      const x=71+i*11;
      box(x,-91,10.1,100+pitch*x,['#b77a473a','#3216205a','#3b181184','#190e113d'][i%4]);
      line('#1c1013a8',.83,x,-95,x+.36,8+pitch*x);
      for (let k=0;k<15;k++){
        const s=x+rnd()*11, v=-80+rnd()*77;
        line('#1c101345',.47,s,v,s+1,v+6+rnd()*20);
      }
    }
    glow(152,-29,91,'#ff9911f8');
    timber(61,-60,281,-63,9,0);
    timber(68,1,289,19,13,1);
    timber(76,-8,140,-84,11,1);
    timber(233,-1,183,-81,10,1);
    timber(114,-84,63,12,8,0);
    timber(72,-91,71,21,16,0);
    timber(234,-85,242,21,14,0);
    timber(24,95,98,36,12,0);
    timber(38,37,114,100,12,0);
    timber(130,94,233,33,12,1);
    timber(165,43,255,106,12,0);
    timber(43,103,50,15,15,1);
    timber(115,32,119,105,13,1);
    timber(195,40,193,102,14,1);
    timber(252,40,260,107,18,1);
    timber(29,-82,300,-94,15,2);
    timber(64,-29,25,-79,10,1);
    timber(66,-24,109,-82,13,2);
    timber(266,-20,301,-91,11,1);
    timber(267,-22,203,-81,11,1);
    timber(60,-86,63,14,17,1);
    timber(264,-91,266,46,17,1);
    for (const [x,y] of [[63,-29],[69,-69],[60,-74],[265,-69],[267,-27],[47,68],[116,83],[193,81],[258,89]])bolt(x,y);
    timber(17,-89,309,-101,13,1);
    timber(11,-85,72,-87,9,1);
    flecks(63,-69,210,72,540);
    roof();
    pipe();
    // Cast shadow under the tray.
    shape('#1b1216a1',[6,21,279,56,267,95,37,53]);
    line('#211412',2.4,154,-82,154,-57);
    line('#e59137',.8,155,-81,155,-58);
  });
  const tray=cache(-5,-14,322,138,()=>{
    c.save();
    c.transform(1,pitch,0,1,0,0);
    // Raised back rail, riffles, and heavy weathered side plate.
    shape('#4d2c21',[1,0,13,-6,279,-6,277,22,260,37,3,36],2);
    shape('#f1b258',[3,.5,12,-6,281,-6,278,-2,15,-1]);
    shape(grad(0,0,0,20,'#271b1e','#7d441e','#52291a'),[6,0,278,-1,264,17,2,18]);
    for (let k=0;k<10;k++) {
      const x=21+25*k;
      shape('#c07b36',[x,-1,x+6,-1,x-5,19,x-12,19],1.2);
      line('#ffe189',1.5,x+.5,.3,x-9,17);
      line('#6d381e',2,x+5,0,x-5,17);
    }
    timber(4,30,271,30,18,1);
    shape(grad(0,14,0,33,'#bc682f','#793822','#873f27','#5c2e22'),[1,14,271,14,278,30,5,33],1.7);
    flecks(7,16,263,15,660);
    line('#ffe49a',1.7,3,15,271,15);
    for(const x of [4,54,112,170,230,260]){
      shape('#be733a',[x,14,x+9,13,x+11,34,x+3,34],1.4);
      line('#e8a254',1.1,x+1,15,x+3,32);
      bolt(x+5,18.5,.82); bolt(x+7,29.5,.81);
    }
    c.restore();
    // Two bedrock footings, deliberately faceted.
    for(const [x,y,u] of [[24,102,49],[85,104,57],[174,103,52],[224,106,69],[256,98,50]]){
      shape('#373336',[x,y,x+6,y-15,x+u*.41,y-24,x+u*.85,y-17,x+u,y+1,x+35,y+6],1.3);
      shape('#65514b',[x+1,y,x+6,y-15,x+u*.41,y-24,x+u*.62,y-20,x+u*.34,y-15,x+12,y-2]);
      line('#a47756',1.3,x+7,y-15,x+u*.42,y-23,x+u*.52,y-20);
      shape('#242329',[x+15,y,x+u*.58,y-6,x+u*.73,y-18,x+u,y+1,x+23,y+4]);
    }
  });
  const lamp=cache(-20,-24,40,48,()=>{
    disc(0,-14,5.6,'#371d0f',2);
    disc(0,-14,3.2,'#f5a12a');
    shape('#4c2617',[-12,-8,-6,-15,5,-15,12,-8,10,-6,-10,-6],1.7);
    line('#ffd071',1.3,-9,-9,-4,-13,5,-13);
    shape(grad(0,-8,0,14,'#ffd171','#fffce3','#fff8a6','#ff9b21'),[-7,-7,7,-7,9,7,6,12,-6,12,-9,7],1.1);
    for (const s of [-1,1])line('#4f2714',1.5,6*s,-7,6.8*s,7,5*s,12);
    line('#8d4417',.91,-8,0,8,0);
    line('#8d4417',1,-9,7,9,7);
    shape('#4d2513',[-8,12,8,12,11,16,-10,16],1.5);
    line('#fca636',1.5,-7,13,8,13);
    disc(-1,4,3.3,'#fffdeb');
  });
  function glint(x,y,s) {
    shape('#fffacf',[x-s*.6,y,x-s*.1,y-s*.13,x,y-s,x+s*.1,y-s*.13,x+s*.58,y,x+s*.1,y+s*.13,x,y+s,x-s*.1,y+s*.13]);
  }
  function nugget(x,y,size) {
    c.save(); c.translate(x,y); c.scale(size,size);
    shape('#d77a05',[-7,-1,-5,-5,1,-6,6,-4,7,1,4,4,-3,4],1.1,'#532707');
    shape('#ffcf1e',[-7,-1,-4,-5,1,-6,5,-3,2,2,-3,3]);
    shape('#fff699',[-7,-1,-4,-5,1,-6,2,-4,-3,-3,-4,1]);
    shape('#ffae00',[2,-4,5,-3,2,2,0,-1]);
    c.restore();
  }
  function drawCatcher(ctx,x,y,t,collected,pulse=0,flow=0) {
    c=ctx;c.save();c.translate(x,y);
    shed();
    const flicker=.06*Math.sin(t*4.1)+.025*Math.sin(t*15.6);
    c.save(); c.translate(154,-58);c.rotate(.04*Math.sin(t*1.73));c.translate(0,18);
    c.globalCompositeOperation='lighter';
    glow(0,1,71,'rgba(248,124,21,'+(.32+flicker+.16*pulse)+')');
    c.globalCompositeOperation='source-over';
    lamp();
    glow(0,3,23,'#ffef8158');
    c.restore();
    tray();
    c.save();c.transform(1,pitch,0,1,0,0);
    c.lineCap='round';
    if (flow>.001) {
      c.save(); c.globalAlpha*=Math.min(1,flow);
      box(4,0,263,14,'#138d9d68');
      for(let i=0;i<26;i++){
        const u=(i*91+t*(96+15*(i%4)))%243, v=1.1+((i*37)%12);
        line(i%2?'#eefdfbde':'#47d5e9ce',1,u,v,u+6+i%12,v+.32);
      }
      c.restore();
    }
    if(pulse>.001) {
      c.globalCompositeOperation='lighter'; c.globalAlpha*=Math.min(1,pulse);
      glow(104,5,122,'#ffae2c91');glow(199,5,106,'#ffae2c7a');
      c.globalAlpha=1;c.globalCompositeOperation='source-over';
    }
    const n=Math.min(40,Math.max(0,Math.floor(collected)));
    for(let j=0;j<n;j++){
      const row=Math.floor(j/10),slot=(j*3+1)%10;
      const a=17+slot*25+(row%2?5:-2), b=9-row*3.5;
      nugget(a,b,(1.07-.16*Math.sin(j*9))*(1+(j===n-1?pulse*.5:0)));
      const blink=Math.max(0,Math.sin(t*2.26+j*4.24))**22;
      if(blink>.04)glint(a-3,b-4,blink*10);
    }
    if (pulse>.01) {
      for(let i=0;i<12;i++) glint(17+(i*57)%234,-6-(1-pulse)*(10+(i*17)%30),pulse*(i%5+3));
    }
    c.restore(); c.restore();
  }
  const gateFrame=cache(-84,-65,168,95,()=>{
    for (const s of [-1,1]) {
      c.save();c.scale(s,1);
      timber(44,-19,45,19,11);
      timber(72,-12,70,15,10,0);
      timber(38,5,78,5,19,1);
      timber(38,-6,78,-6,10,1);
      shape('#4d4140',[36,-11,48,-11,49,17,39,20,36,18],1.9);
      line('#d79e68',1.4,37,-10,38,17);
      shape('#734438',[66,-11,75,-11,75,16,67,17],1.3);
      for (const x of [42,71]){bolt(x,-6,.8);bolt(x,11,.8)}
      c.restore();
    }
    timber(56,-47,56,-10,11,1);
    shape('#a43823',[39,-19,73,-19,77,-10,36,-10],1.6);
    line('#fa8d42',1.25,40,-17,72,-17);
    for (const x of [43,69])bolt(x,-14,.73);
  });
  const gateLeaf=cache(-4,-14,47,36,()=>{
    shape('#52312b',[.5,-6,40,-6,40,9,1,9],1.9);
    box(1,-6,38,11,grad(0,-6,0,5,'#ee5e34','#ba2c1c','#6a221e'));
    for (let j=0;j<3;j++) {
      const x=7+j*12;
      shape('#ffcd67',[x,-6,x+5,-6,x,5,x-5,5]);
    }
    flecks(2,-5,36,10,74);
    line('#ff9957',1.2,2,-5.4,39,-5.4);
    line('#382321',1.3,3,6,40,6);
    shape('#bf5829',[0,-8,5,-8,5,9,0,10],1.4);bolt(2.5,1,.69);
  });
  const handwheel=cache(-24,-24,48,48,()=>{
    for (let k=0;k<6;k++) {
      c.rotate(tau/6);
      line(ink,5.3,0,0,0,-13);
      line('#d28a2d',3,0,0,0,-14);
      line('#ffe491',1,-.57,-4,-.57,-14);
    }
    for(const [w,color] of [[7.4,ink],[4.5,'#ed9f34'],[1.6,'#ffdf79']]){
      c.beginPath();c.arc(0,0,14,0,tau);c.strokeStyle=color;c.lineWidth=w;c.stroke();
    }
    disc(0,0,5.7,'#c87123',1.8);
    bolt(0,0,1.2);
    disc(0,-14,4.9,'#a82017',1.6);
    disc(-1,-15,2,'#ff9163');
  });
  function drawGate(ctx,x,y,t,opening,flow=0){
    c=ctx;c.save();c.translate(x,y);
    const k=Math.max(0, Math.min(1,opening));
    c.save(); c.beginPath(); c.rect(-42,-12,84,30);c.clip();
    for(const s of [-1,1]){c.save();c.scale(s,1);c.translate(39*k,0);gateLeaf();c.restore();}
    c.restore();
    gateFrame();
    c.translate(56,-37);
    if (flow>.01) glow(0,0,28,'rgba(252,192,50,'+(.18+.12*Math.sin(t*6))+')');
    c.rotate(k*tau*1.75);
    handwheel();
    c.restore();
  }
  return { drawCatcher, drawGate };
})();
