// Decorations in the far wall of a chamber. Nothing here participates in digging
// or water flow. Only the moving light, motes and lamp are drawn every frame.
var drawGrotto = (() => {
  const {sin,cos,PI} = Math, ink = '#0b0e17', cache = new Map();
  let g, seed;
  const random = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  function poly(color,p,width=0,edge=ink) {
    g.beginPath(); g.moveTo(p[0],p[1]);
    for(let i=2;i<p.length;i+=2)g.lineTo(p[i],p[i+1]);
    if(color){g.closePath();g.fillStyle=color;g.fill()}
    if(width){g.strokeStyle=edge;g.lineWidth=width;g.stroke()}
  }
  const line = (color,w,...p) => poly(null,p,w,color);
  function oval(x,y,a,b,color,angle=0) {
    g.beginPath();g.ellipse(x,y,a,b,angle,0,2*PI);g.fillStyle=color;g.fill();
  }
  function gradient(x,y,X,Y,...colors) {
    const c=g.createLinearGradient(x,y,X,Y);
    colors.forEach((color,i)=>c.addColorStop(i/(colors.length-1),color));
    return c;
  }
  function light(x,y,r,c) {
    const glow=g.createRadialGradient(x,y,0,x,y,r);
    glow.addColorStop(0,c);glow.addColorStop(1,c.slice(0,7)+'00');
    g.fillStyle=glow;g.fillRect(x-r,y-r,r*2,r*2);
  }
  function rock(x,y,w,h,lit) {
    g.save();g.translate(x,y);g.scale(w,h);
    const m=.21+random()*.48, v=.17+random()*.35;
    poly('#11141f',[0,0,.13,-.62,m,-1,.91,-.57,1,0,.4,.23]);
    poly('#222432',[0,0,.13,-.62,m,-1,m+.08,-v,.31,-.08]);
    poly(lit,[.04,-.19,.13,-.62,m,-1,.91,-.57,m+.04,-.7,.22,-.51]);
    poly('#090f1b8a',[.42,.04,m+.04,-.7,.88,-.52,.57,-.41]);
    g.restore();
  }
  function ledge(base,amount,lit) {
    for(let i=0;i<amount;i++){
      const x=random()*310-155;
      const fall=Math.max(0,Math.abs(x)-60);
      rock(x-10,base-.005*fall*fall+random()*13,8+random()*32,5+random()*18,lit);
    }
  }

  // Quartz grows from both lips of the geode. Each face catches a different
  // part of the cool light, with hairline fractures running across the prism.
  function quartz(x,y,h,w,angle) {
    g.save();g.translate(x,y);g.rotate(angle);
    const k=h-w*1.54;
    poly(gradient(0,-h,0,0,'#9cd6fb','#397bd6','#2d3575','#141629'),
      [-w*.8,2,-w,-k,.14*w,-h,w,-k+4,.72*w,0],1.5);
    poly('#2131738f',[-w,-k,.14*w,-h,w,-k+4,-.15*w,-k+7]);
    poly('#9fddfc',[.14*w,-h,w,-k+4,.23*w,-k+1]);
    poly('#6edfff99',[-w,-k,.14*w,-h,-.15*w,-k+7]);
    poly('#1c175c80',[-w,-k,-.15*w,-k+7,-w*.25,-3,-w*.8,0]);
    poly('#a1bfff47',[-.15*w,-k+7,.23*w,-k+1,.25*w,-13]);
    poly('#619dfa9a',[-w*.72,-h*.23,w*.7,-h*.54,.28*w,-h*.3]);
    line('#ade6ff',1.1,-w*.84,-k+1,.14*w,-h,w,-k+4);
    line('#acd1ffb3',.9,w-.3,-k+4,w*.88,-k*.44);
    line('#99a9ff9a',.8,-w*.82,-k*.48,-.2*w,-k*.51,.03*w,-k*.43,w*.69,-k*.54);
    g.restore();
  }
  function crystals() {
    light(-78,15,116,'#245dd786');light(76,-54,90,'#3f33d77c');
    ledge(76,38,'#384584');
    for(const p of [[-82,76,47,8,-1.07],[-94,80,100,12,-.32],[-64,78,69,11,.62],
        [-75,81,124,16,.12],[-60,82,56,11,-.31],[-98,74,41,8,.31],
        [59,-97,73,9,3.64],[85,-96,100,15,3.23],[101,-95,55,9,2.83],
        [59,-97,42,7,3.04],[88,-95,52,8,3.57],[35,91,58,9,-.28],
        [52,91,74,10,.48],[67,92,53,9,.99],[47,92,49,8,.13]])quartz(...p);
    ledge(90,47,'#405ea0');
    g.save();g.scale(1,-1);ledge(97,39,'#333964');g.restore();
    light(-72,27,48,'#5883ff4f');light(78,-48,50,'#5868ff43');
  }

  function plank(x,y,X,Y,w) {
    const l=Math.hypot(X-x,Y-y);
    g.save();g.translate(x,y);g.rotate(Math.atan2(Y-y,X-x));g.translate(0,-w/2);
    poly(gradient(0,0,0,w,'#915043','#5a322d','#2b1b24'),[0,0,l,0,l,w,2,w],1.9);
    line('#cd8562',1,1,.6,l*.64,1,l-2,.5);
    for(let i=0;i<l*.17;i++){
      const a=random()*l,b=random()*(w-3)+1;
      line(i%3?'#220d1980':'#f39e7772',random()+.3,a,b,Math.min(l,a+random()*31+4),b+.65);
    }
    for(const p of [6,l-6]){
      oval(p,w/2,2,2,ink);oval(p-.3,w/2-.6,.97,.97,'#cb9f87');
    }
    g.restore();
  }
  function cart() {
    g.save();g.translate(-45,39);g.rotate(-.037);
    // Pick left in a tub of shale.
    line(ink,7,-5,-13,29,-62);
    line('#966147',4,-5,-13,29,-62);
    poly('#685965',[6,-67,16,-68,28,-65,41,-56,47,-45,36,-54,24,-60],1.7);
    line('#b4a39c',1.2,6,-67,17,-67,27,-65,40,-56);
    for(let i=0;i<8;i++)rock(-41+i*9,-16,19,12+random()*14,'#555162');
    for(const a of [-21,21]){
      oval(a,7,10,10,ink);oval(a,7,8.3,8.3,'#827071');oval(a,7,6.5,6.5,'#252431');
      oval(a,7,3,3,'#645055');oval(a-1,6,1,1,'#c7a497');
    }
    poly(gradient(0,-25,0,3,'#a65138','#693638','#3a2530'),[-43,-25,41,-25,32,3,-32,3],2);
    poly('#2f1e2a8e',[-41,-23,-29,-23,-24,3,-32,3]);
    for(const v of [-1,1]){
      line(ink,8,25*v,-23,19*v,1);line('#685055',5,25*v,-23,19*v,1);
      for(let i=0;i<3;i++)oval((24-2*i)*v,-18+8*i,1.4,1.4,'#cb8c76');
    }
    for(let i=0;i<63;i++){
      const p=random()*57-28,q=random()*20-19;
      line(i%4?'#26111b6e':'#de886457',.9,p,q,p+random()*4,q-1);
    }
    poly('#564150',[-45,-27,44,-27,43,-22,-44,-22],1.5);
    line('#c59b89',1.7,-44,-26,43,-26);
    line('#33232b',5,-34,2,33,2);line('#a97d6e',1,-34,1,33,1);
    g.restore();
  }
  function adit() {
    // Receding braces mark a disused side drift beyond the cart.
    poly('#070b13',[-91,54,-75,-51,77,-53,87,47]);
    for(let j=1;j<4;j++){
      const s=j*.2;
      g.save();g.translate(32*(1-s),19*(1-s));g.scale(s,s);g.globalAlpha=s*.75;
      for(const d of [-1,1]){
        plank(91*d,51,85*d,-61,12);plank(85*d,-20,47*d,-61,10);
      }
      plank(-95,-60,95,-60,13);g.restore();
    }
    for(const d of [-1,1]){
      plank(102*d,67,94*d,-61,14);plank(93*d,-14,47*d,-59,10);
      plank(111*d,-11,116*d,58,8);
    }
    plank(-118,-55,116,-61,15);
    for(let i=0;i<2;i++){
      g.beginPath();g.moveTo(-108,-59+i*4);
      g.bezierCurveTo(-64,-31+i*7,-9,-47+i*8,27,-64);
      g.quadraticCurveTo(76,-29+i*13,111,-58);g.strokeStyle=ink;g.lineWidth=2;g.stroke();
    }
    ledge(72,38,'#544049');
    for(let i=-128;i<130;i+=23)plank(i,65,i+9,47,7);
    line(ink,7,-140,55,130,46);line('#695a62',2,-140,54,130,45);
    line(ink,8,-140,61,130,53);line('#9a7777',2,-140,59,130,51);
    light(28,-19,101,'#d4482438');cart();
    ledge(89,42,'#483a41');
  }
  function lamp(t) {
    g.save();g.translate(30,-58);g.rotate(.076*sin(t*1.44));g.translate(0,36);
    line('#060813',2,0,-36,0,-9);line('#a05742',.75,1,-35,1,-9);
    light(0,3,70+sin(t*3)*5,'#ff5d354e');
    light(0,3,27+sin(t*9)*2,'#ff704a80');
    poly('#593439',[-10,-4,-4,-11,4,-11,10,-4],1.5);
    poly(gradient(0,-5,0,9,'#ff8154','#fff3df','#ff7d58'),[-6,-4,6,-4,7,8,-7,8],1);
    for(const p of [-4,4])line('#672c28',1,p,-4,p,8);
    line('#692b27',1,-7,3,7,3);line(ink,4,-7,9,7,9);
    line('#d47456',1,-6,8,6,8);g.restore();
  }

  function root(x,y,X,Y,w) {
    // Each fork curls back toward its parent as it tapers.
    const segments=[];
    let a=x,b=y;
    for(let i=1;i<=8;i++){
      const u=i/8,m=x+(X-x)*u+sin(7*u+x)*4,n=y+(Y-y)*u+sin(6*u)*3;
      const d=w*(1.1-u);
      segments.push([a,b,m,n,d]);
      if(i===4&&w>3)root(m,n,m+random()*51-25,n+18+random()*15,w*.33);
      a=m;b=n;
    }
    for(const [a,b,m,n,d] of segments)line('#130f1c',d+2,a,b,m,n);
    for(const [a,b,m,n,d] of segments)line('#443043',d,a,b,m,n);
    for(const [a,b,m,n,d] of segments)line('#94637a',d*.17,a+d*.33,b,m+d*.33,n);
  }
  function cap(x,y,s,angle) {
    g.save();g.translate(x,y);g.rotate(angle);g.scale(s,s);
    light(0,-50,49,'#54ffc15a');
    g.beginPath();g.moveTo(-10,0);g.bezierCurveTo(-16,-16,5,-24,-6,-48);
    g.lineTo(5,-48);g.bezierCurveTo(13,-30,-6,-13,8,0);
    g.fillStyle=gradient(0,-42,0,0,'#dbd2ec','#73668f','#312842');g.fill();
    line('#88cfc4',1.6,-6,-8,0,-21,2,-31,1,-43);
    g.beginPath();g.moveTo(-32,-44);g.bezierCurveTo(-19,-80,11,-84,32,-44);
    g.bezierCurveTo(19,-37,-14,-37,-32,-44);
    g.fillStyle=gradient(0,-73,0,-41,'#86f0c2','#29a38f','#1d5e71','#5bd5ac');g.fill();
    oval(0,-44,32,6.4,'#9affcf');oval(0,-44,29,5.2,'#529c9f');
    for(let i=-8;i<=8;i++)line('#b9f1dc',1,i*.73,-46,i*3.5,-39-i*i*.067);
    oval(1,-44,5.5,2.5,'#b0f1c9');
    for(const [p,q,r] of [[-14,-62,3],[5,-66,4],[14,-58,2],[-19,-55,2],[-7,-57,1.4],[21,-55,1.6]])
      oval(p,q,r,r*.68,'#b9efd8',p*.03);
    g.restore();
  }
  function roots() {
    light(-73,18,113,'#1b876169');light(77,28,96,'#664b9c54');
    for(let j=0;j<15;j++)root(random()*210-105,-104,random()*210-105,-62+random()*56,1+random()*6);
    for(const p of [[-124,-84,-75,-46,11],[99,-93,124,15,10],[81,-99,42,-29,9],
        [46,-109,5,-72,10],[-104,-85,-138,8,7]])root(...p);
    for(let i=0;i<56;i++){
      const u=random()*208-104,v=-98+random()*24;
      oval(u,v,2+random()*7,3+random()*8,i%2?'#1d403f':'#1a3439',u*.14);
    }
    ledge(73,36,'#315053');
    for(const p of [[89,76,.88,.39],[59,84,1.08,-.22],[78,85,.56,-.25],[-96,70,.77,-.58],
      [-78,76,1.48,.23],[-55,76,.74,.52],[-91,83,.62,-.23],[-29,88,.38,.22]])cap(...p);
    for(let j=0;j<6;j++)root(-112,67+j*4,-12,90,3+random()*4);
    ledge(91,58,'#366063');
  }

  function bake(kind) {
    const image=document.createElement('canvas');
    image.width=660;image.height=400;g=image.getContext('2d');
    g.scale(2,2);g.translate(165,100);g.lineCap='round';g.lineJoin='round';seed=351;
    const hue=kind==='roots'?'#172431':kind==='adit'?'#2d212a':'#16213f';
    for(let j=0;j<23;j++){
      const u=random()*320-160,v=random()*210-100;
      poly(hue,[u,v,u+22,v-27,u+104,v-49,u+56,v-16]);
    }
    if(kind==='adit')adit();else if(kind==='roots')roots();else crystals();
    // Broken print marks keep the props at the same grain as the surrounding rock.
    for(let i=0;i<1700;i++){
      const a=random()*330-165,b=random()*200-100;
      line(i%3?'#090a143c':'#cde5ff15',.4+random(),a,b,a+random()*3,b-.5);
    }
    cache.set(kind,image);
  }
  return function drawGrotto(ctx,x,y,t,kind) {
    if(!cache.has(kind))bake(kind);
    g=ctx;g.save();g.translate(x,y);
    g.beginPath();g.roundRect(-163,-98,326,196,98);g.clip();
    g.drawImage(cache.get(kind),-165,-100,330,200);
    if(kind==='adit')lamp(t);
    if(kind==='roots'){
      light(-63,13,39+13*sin(t*1.68),'#77ffd337');
      light(49,36,30+10*cos(t*1.3),'#77ffd32a');
    }
    if(kind==='crystal'){
      for(const [a,b] of [[-60,-42],[-126,-15],[76,4],[31,-32],[86,25],[-22,26]]){
        const k=Math.max(0,sin(t*1.8+a*.3))**18;
        if(k<.05)continue;
        light(a,b,18*k,'#86ccff92');
        poly('#d3eeff',[a-5*k,b,a-k,b-k,a,b-8*k,a+k,b-k,a+5*k,b,a+k,b+k,a,b+8*k,a-k,b+k]);
      }
    }
    const tint=kind==='roots'?'#83fcca':kind==='adit'?'#efb2a5':'#99baff';
    const alpha=g.globalAlpha;
    for(let i=0;i<24;i++){
      const f=(t*(.052+i%6*.007)+i*.631)%1;
      const a=(i*83)%210-105+8*sin(t*.9+i),b=57-132*f;
      g.globalAlpha=alpha*sin(PI*f)*(.42+.31*sin(i+t*2));
      oval(a,b,.7+i%3*.24,1.3,tint);
    }
    g.restore();
  };
})();
