// Field sluice. The center is the mounting point, with feet 30px below it.
// Cache the enamel, brass and folding frame shared by all deployed trays.
var drawFieldSluice = (() => {
  const ink = '#161a22', mint = '#79ffe0', brass = '#f8bb5a', light = '#e0fff1';
  const { sin, cos, PI } = Math;
  let c, frame;
  function shape(p,fill,edge,w=1.6) {
    c.beginPath();
    c.moveTo(p[0],p[1]);
    for (let i=2;i<p.length;i+=2) c.lineTo(p[i],p[i+1]);
    if(fill) { c.closePath(); c.fillStyle=fill; c.fill(); }
    if(edge) { c.strokeStyle=edge; c.lineWidth=w; c.stroke(); }
  }
  const stroke=(p,color,w)=>shape(p,null,color,w);
  function dot(x,y,r,color,edge,w=1) {
    c.beginPath(); c.arc(x,y,r,0,2*PI); c.fillStyle=color; c.fill();
    if(edge){c.lineWidth=w; c.strokeStyle=edge; c.stroke();}
  }
  function halo(x,y,r,color) {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color); g.addColorStop(1,'transparent');
    c.fillStyle=g; c.fillRect(x-r,y-r,r*2,r*2);
  }
  function enamel(y0,y1,...colors) {
    const g=c.createLinearGradient(0,y0,0,y1);
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
    return g;
  }
  function rivet(x,y,r=1.5) {
    dot(x,y,r,'#a46331',ink,1.2); dot(x-.25*r,y-.35*r,r*.53,'#ffe6a1');
  }
  function makeFrame() {
    const a=document.createElement('canvas');
    a.width=336; a.height=216;
    c=a.getContext('2d'); c.scale(3,3); c.translate(56,36);
    c.lineJoin=c.lineCap='round';
    // Two folding trestles, leather straps and riveted brass hinges.
    for(const side of [-1,1]) {
      c.save(); c.scale(side,1);
      shape([13,5,20,6,39,27,33,28],'#97623c',ink,2);
      stroke([18,9,34,25],'#644338',2);
      shape([32,5,39,6,18,28,10,28],'#cf8740',ink,2);
      stroke([33,7,14,26],'#ffcf76',1.7);
      stroke([35,8,18,25],'#854529',1.5);
      for(const x of [14,36]) {
        shape([x-5,25,x+4,25,x+7,29,x-6,29],'#393d44',ink);
        stroke([x-4,25,x+3,25],'#8ca39b',1.2);
      }
      rivet(25,16,3.4);
      c.restore();
    }
    // Lamp pole and a caged flame.
    stroke([38,-11,38,-26],ink,5); stroke([38,-11,38,-26],brass,2);
    shape([32,-19,33,-28,38,-32,43,-28,44,-19],'#a6602e',ink,2);
    shape([34,-20,34,-27,42,-27,42,-20],enamel(-27,-20,'#ff9f15','#fffda1','#ffc958'),ink,1.1);
    stroke([32,-27,44,-27],ink,2); stroke([34,-28,40,-28],brass,1);
    dot(38,-23,2.1,'#fffecb');
    // Raised back lip and open riffle bed.
    shape([-50,-13,-42,-21,42,-21,50,-13,41,5,-41,5],'#275459',ink,2.5);
    stroke([-48,-13,-41,-20,41,-20,48,-13],mint,1.9);
    shape([-46,-11,-40,-17,40,-17,46,-11,41,-3,-41,-3],enamel(-17,-3,'#122734','#21535a','#1a3038'),ink,1.4);
    for(let i=-4;i<=4;i++) {
      stroke([i*8,-16,i*9,-4],ink,3.4);
      stroke([i*8-.5,-16,i*9-.5,-4],'#bc8546',2);
      stroke([i*8-.5,-16,i*8.32-.5,-12],'#ffe197',1);
    }
    // Chipped sea-green faceplate, skid bar and folded corner guards.
    shape([-41,-2,41,-2,34,10,-33,10],'#433534',ink,2);
    shape([-48,-4,48,-4,39,7,-39,7],enamel(-4,7,'#468781','#2a585b','#1a333c'),ink,2);
    stroke([-44,-3,44,-3],mint,1.5);
    for(let i=0;i<38;i++){
      const u=36*sin(i*23), v=1+3*cos(i*19);
      stroke([u,v,u+1.5*sin(i*5),v+.23],i%3?'#11233588':'#95f2bd99',.54);
    }
    for (const side of [-1,1]) {
      c.save(); c.scale(side,1);
      shape([33,-4,47,-4,38,7,28,7],enamel(-4,7,'#ffd176','#a55225','#713424'),ink,1.5);
      rivet(37,1);
      shape([42,-5,46,-14,51,-13,48,-4],'#30796c',ink,1.6);
      stroke([47,-12,45,-6],mint,2.6);
      stroke([23,0,19,3,15,3],'#0e3239',3);
      stroke([23,0,19,3,15,3],mint,1.55);
      c.restore();
    }
    shape([-11,-5,11,-5,7,8,0,11,-7,8],'#9a582f',ink,2);
    shape([-9,-4,9,-4,6,6,0,9,-6,6],'#243738',brass,1.6);
    shape([0,-2,5,2,0,7,-5,2],'#ffb81e',ink,1.4);
    shape([-5,2,0,-2,2,0,0,4],'#fff5a3');
    return a;
  }
  return function drawFieldSluice(ctx,x,y,t,flow=0,pulse=0,gold=0) {
    if(!frame) frame=makeFrame();
    c=ctx; c.save(); c.translate(x,y); c.lineCap=c.lineJoin='round';
    halo(38,-23,26+sin(t*7),'#ff9f2666');
    halo(0,-7,56,'#39ffd527');
    c.drawImage(frame,-56,-36,112,72);
    halo(38,-23,13+sin(t*9)*1.5,'#ffd85988');
    if(flow>.01) {
      c.save(); c.globalAlpha*=flow;
      shape([-44,-11,-35,-14,34,-14,44,-11,41,-5,-41,-5],'#2bdad566');
      for(let i=0;i<12;i++) {
        const z=(t*1.35+i*.414)%1;
        const u=(i%2?-1:1)*(42-37*z), v=-12+6*z+1.3*sin(t*8+i*6.5);
        stroke([u,v,u+(i%2?4:-4),v-.8],i%3?mint:light,1.2);
      }
      c.restore();
    }
    for(let i=0;i<Math.min(18,gold);i++){
      const u=((i*5+4)%9-4)*8.5+(i>=9?2:0), v=-8.5-(i>=9?5:0)+sin(i*3.64);
      shape([u-4,v,u-2,v-3,u+2,v-3,u+4,v,u+2,v+3,u-2,v+2.5],'#f7a30b','#6e3814',1.1);
      shape([u-4,v,u-2,v-3,u+1,v-3,u-.5,v+2],'#ffe467');
      stroke([u-2.4,v-2,u,v-2.5],'#fffbc2',1.3);
    }
    halo(0,2,10+3*sin(t*3),'#ffbb2266');
    if(pulse>0) {
      c.globalAlpha*=pulse;
      halo(0,-8,55,'#ffdf54af');
      for(let i=0;i<9;i++) {
        const u=sin(i*8)*38, v=-10-(1-pulse)*(17+12*cos(i*4));
        const r=1.8+sin(i+t*12);
        shape([u-r,v,u-.6,v-.7,u,v-2*r,u+.6,v-.7,u+r,v,u+.6,v+.7,u,v+2*r,u-.6,v+.7],'#fffa99');
      }
    }
    c.restore();
  };
})();
