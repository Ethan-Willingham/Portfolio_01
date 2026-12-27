// One world unit is one pixel at 1440 × 900. The tracked body rocks on
// suspension while the drill and rocket bells stay on separate gimbals.
function drawRig(ctx, x, y, angle, thrust, cutting, time, speed, wet) {
  const {sin, cos, abs, PI} = Math;
  const t = time || 0, jet = Math.max(0, Math.min(1, thrust || 0));
  const ink = '#181a22', iron = '#353643', brass = '#cc7027', glint = '#ffdc83';
  const facing = cos(angle) < -0.00001 ? -1 : 1;
  const aim = Math.atan2(sin(angle), cos(angle) * facing);
  const roll = aim * .31 + jet * .022*sin(11*t) + (cutting ? .016*sin(79*t) : 0);
  const kick = cutting ? .55 + .55*sin(t*94) : 0;
  const run = Math.min(1, Math.abs(speed || 0)/130);

  function path(points, fill, stroke, w = 1.5) {
    ctx.beginPath();
    ctx.moveTo(points[0],points[1]);
    for (let i=2; i<points.length; i+=2) ctx.lineTo(points[i],points[i+1]);
    if (fill) { ctx.closePath(); ctx.fillStyle=fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle=stroke; ctx.lineWidth=w; ctx.stroke(); }
  }
  const line = (a,c,w) => path(a,null,c,w);
  function dot(cx,cy,r,color,edge,w=1) {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2*PI); ctx.fillStyle=color; ctx.fill();
    if(edge){ctx.lineWidth=w;ctx.strokeStyle=edge;ctx.stroke();}
  }
  function gradient(x0,y0,x1,y1,...colors) {
    const g=ctx.createLinearGradient(x0,y0,x1,y1);
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
    return g;
  }
  function glow(cx,cy,r,color) {
    const g=ctx.createRadialGradient(cx,cy,0,cx,cy,r);
    g.addColorStop(0,color); g.addColorStop(1,'rgba(255,148,22,0)');
    ctx.fillStyle=g; ctx.fillRect(cx-r,cy-r,2*r,2*r);
  }

  ctx.save();
  ctx.lineJoin='round'; ctx.lineCap='round';
  ctx.translate(x,y); ctx.scale(facing,1);
  ctx.translate(-kick*cos(aim),-kick*sin(aim));
  ctx.save();
  ctx.translate(0,3); ctx.rotate(roll);
  ctx.fillStyle='rgba(5,11,18,.38)';
  ctx.beginPath(); ctx.ellipse(-1,3,28,19,0,0,2*PI); ctx.fill();
  ctx.restore();

  // Twin jets. The flame edges have different wave speeds so they never lock.
  if (jet > .015) for (let i=0;i<2;i++) {
    const spread=Math.max(0,Math.min(1,(aim-1.28)*3.6));
    const dx=i ? 15+4*spread : -18, dy=14;
    ctx.save();
    ctx.translate(dx*cos(roll)-dy*sin(roll),dy*cos(roll)+dx*sin(roll));
    ctx.rotate(.08*run + (i?-.06-.28*spread:.06));
    const hz=t*49 + i*3.2, off=sin(hz*.52)*1.9;
    const h=(4+33*jet)*(1+.11*sin(hz)+.06*cos(hz*1.7));
    glow(0,10+h*.37,9+h*.64,wet?'#4af9ff7a':'#ff752a92');
    path([-4,6,4,6,3,10+.45*h,5,12+.31*h,off+.5,10+h,off-2,9+.72*h,-4,12+.78*h,-3,9+.38*h,-5,9+.48*h],
      gradient(0,8,0,11+h,wet?'#d8ffff':'#ffdf62',wet?'#31cada':'#ff6812',wet?'#28d2fb10':'#fc471822'));
    path([-2.7,8,2.7,8,2,9+.45*h,off,11+.77*h,-1,9+.48*h,-2,10+.57*h],
      gradient(0,8,0,11+h,'#fffff6',wet?'#96ffff':'#ffce49'));
    for (let j=0;j<4;j++){
      const p=(t*3.8+j*.25+i*.33)%1;
      dot(sin(j*91+hz*.26)*(3+p*5),9+h*(.33+p),1.1-.9*p,wet?'#baffff':'#ffb534');
    }
    path([-3,0,3,0,5,8,-5,8],brass,ink,1.9);
    line([-4,6,3.5,6],glint,1.4);
    ctx.restore();
  }

  // Drill motor behind the cab and a tapered screw with travelling helical flutes.
  ctx.save(); ctx.rotate(aim);
  ctx.translate(cutting ? 1.8+.7*sin(103*t) : 0,0);
  path([7,-9,22,-9,26,-7,26,7,21,9,7,9],'#991e14',ink,2.4);
  path([18,-10,23,-10,24,10,18,10],'#e74b20',ink,1.4);
  path([22,-7,34,-7,34,7,22,7],gradient(0,-7,0,7,brass,glint,brass,ink),ink,1.8);
  line([25,-6,25,6],ink,1.4);
  if(cutting)glow(49,0,19,'#ffbd3870');
  path([29,-10.5,55,0,29,10.5],gradient(0,-9,0,9,'#c65e16','#ffcf38','#ffe890','#c37512','#84380d'),ink,2.7);
  const phase=(t*(cutting ? 4.8 : .65))%1;
  for(let n=3;n>=0;n--){
    const p=(n+phase)/4, u=29+23*p, r=(1-p)*9.1+1;
    const v=1.45*(1-.66*p);
    const band=[u-1,-r,u+1,-r*.83,u+2.3,-r*.35,u+2.6,r*.25,u+1.7,r*.79,u,r];
    line(band,'#62330c',v*2.6);
    line(band,'#ffac18',v*1.5);
    line([u-.9,-r,u+1.1,-r*.8,u+2.2,-r*.42],'#fffaad',v);
  }
  path([27,-11.3,30,-11.3,30,11.3,27,11.3],gradient(0,-11,0,11,'#ffcc4b','#ffd04b','#bc570a','#ffbd23'),ink,1.5);
  line([30,-9,30,-5],'#fff9af',1.6);
  path([49,-2.2,55,0,49,.2],'#fff5ae');
  ctx.restore();

  ctx.rotate(roll);
  // Running gear, including the exposed return run and moving track pads.
  ctx.save(); ctx.translate(2,15.2);
  line([-14,0,14,0],ink,15);
  line([-14,0,14,0],'#82523b',10);
  ctx.save(); ctx.lineCap='butt';
  ctx.beginPath();ctx.roundRect(-20,-6,40,12,6);
  ctx.setLineDash([2.15,1.7]);
  ctx.lineDashOffset=run>.015 ? -(t*43 % 3.85) : 0;
  ctx.strokeStyle='#bb8961';ctx.lineWidth=2.15;ctx.stroke();
  ctx.restore();
  for (const s of [-14,-5,5,14]) {
    const r=abs(s)>10?4.7:3;
    dot(s,0,r,'#cd8b47',ink,1.35);dot(s,0,r*.61,'#5f4639',ink,.8);
    const spin=run>.01?t*14:0;
    dot(s+cos(spin)*.66,sin(spin)*.7,1.1,glint);
  }
  ctx.restore();
  ctx.translate(0,.25*sin(8*t)+run*.43*sin(29*t));

  // Fuel canister and its curled feed line.
  line([-15,7,-20,12,-25,10,-26,5],ink,4.8);
  line([-15,7,-20,12,-25,10,-26,5],brass,2.4);
  path([-27,-9,-26,-12,-22,-12,-21,-9,-21,6,-27,6],brass,ink,2);
  path([-29,-6,-27,-9,-21,-9,-19,-6,-19,5,-29,5],
    gradient(-29,0,-19,0,'#904317','#ffd850','#f9a521','#b85a10'),ink,1.65);
  for(const k of [-6,3])line([-29,k,-19,k],'#834617',1.5);
  line([-27,-7,-23,-7],glint,1.4);
  line([-27,-4,-27,1],'#fff6b7',1.2);

  // Pressed steel cab. Painted facets provide a hand-printed silhouette.
  path([-21,9,-18,-18,-14,-21,9,-21,15,-18,23,0,24,8,-8,11,-14,10],
    '#f44320',ink,2.7);
  path([-20,8,-18,-8,-15,1,14,0,20,-3,23,7,11,5,-4,10],'#c72c16');
  path([-16,-17,9,-20,14,-18,19,-6,11,-16,-16,-14],'#ff9253');
  line([-18,-16,-14,-20,8,-20,13,-18],'#ffad60',1.65);
  line([-18,-14,-19,-1],'#ff8238',1.5);
  path([-11,-15,9,-16,15,-1,-13,1],gradient(0,-15,0,1,'#ffaf26','#ffe070','#ffb03d'),ink,2);
  line([-10,-13,7,-14],'#fff4aa',1.3);
  // Miner in profile with a broad-brimmed helmet and a throttle.
  const nod=.32*sin(5*t)+(cutting ? .34*cos(t*62) : 0);
  ctx.save();ctx.translate(0,nod);
  path([-5,0,-4,-5,-1,-7,2,-6,5,-3,7,-5,8,-4,6,-1,3,-2,3,0],ink);
  dot(.5,-8.1,2.95,ink);
  line([-3.3,-9.1,5,-9.7],ink,1.45);
  dot(2.7,-7.8,1.1,ink);
  ctx.restore();
  line([9,-1,8,-5],ink,1.1);dot(8,-5,1,ink);
  path([-11,2,15,0,16,6,-12,8],'#ff4c20','#852513',.9);
  line([-8,3.1,-3,2.8],'#551f1b',1.2);
  line([-.5,2.6,11,1.4],'#ff9253',1);
  path([13,4,19,1,21,7,17,8],'#932719');
  const marks=[[-15,-13],[-17,6],[12,-16],[18,4],[-7,7]];
  for(const [a,b] of marks){dot(a,b,1.15,'#642520');dot(a-.3,b-.45,.58,glint);}
  path([-16,-17,-10,-18,-12,-16,-14,-16],'#ff9b52');
  path([-18,2,-15,6,-18,5],'#792c24');
  path([6,7,9,5,9,6],'#812512');
  path([-13,3,-10,2,-12,5],'#9b3021');
  path([14,-11,17,-6,15,-7],'#af3120');

  // Amber running lights and a small roof beacon.
  glow(20,-4,10,'#ffcb4277');dot(20,-4,2.4,'#fffac9',ink,1.25);
  line([-10,-22,-4,-22],ink,2.6);
  const beacon=.5+.5*sin(6*t);
  dot(-7,-24,2.25,'#ff9215',ink,1.5);
  glow(-7,-24,7+beacon*4,'#ff791aa8');
  dot(-7,-24,1+beacon*.7,'#fff49a');
  if(wet){
    line([-18,-16,-14,-20,9,-20],'#c0fcff',1.1);
    line([-26,-7,-21,-7],'#b4ffff',1);
    line([13,-16,18,-6],'#5bdcfc',1.25);
  }
  ctx.restore();
}
