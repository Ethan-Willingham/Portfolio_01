  // A distant pair of landmarks. These belong to the far bank behind
  // the mine, like the forest on the ridge. Only the near trees can fall.
  function valleyPrint(key,w,h,draw,fade){
    var sheet=valley.cache.get(key);
    if(sheet)return sheet;
    sheet=document.createElement('canvas');sheet.width=w;sheet.height=h;
    var g=sheet.getContext('2d');
    g.translate(w/2,h);
    draw(g,hollowSeed(713297+key*971));
    // Underground prints can be exposed on any side by a new shaft.
    if(fade)featherCaveArt(g,0,0,w,h,function(x,y){
      return Math.min(x,w-x,y,h-y)/fade;
    });
    valley.cache.set(key,sheet);
    return sheet;
  }
  function valleyRidge(g,rnd){
    function spur(x,y,w,h,a,shade){
      g.save();g.translate(x,y);g.rotate(a);
      var lip=.22+rnd()*.3,tx=w*(rnd()-.5),ty=-h+h*lip;
      var ice=g.createLinearGradient(0,-h,0,0);
      ice.addColorStop(0,'#cbf2f2');ice.addColorStop(.41,'#70bace');ice.addColorStop(1,'#203953');
      hollowPoly(g,[-w,0,-.68*w,ty,tx,-h,.7*w,ty-6,w,0],ice);
      hollowPoly(g,[-w,0,-w*.68,ty,tx,-h,-.16*w,ty+8,-.38*w,0],'#d4f3ee76');
      hollowPoly(g,[tx,-h,.7*w,ty-6,w,0,-.38*w,0,.04*w,ty+12],'#0e3a5c77');
      hollowPoly(g,[-w*.68,ty,tx,-h,.7*w,ty-6,.04*w,ty+12],'#c4f3ef70');
      for(var i=0;i<45;i++){
        var u=rnd()-.5,v=-rnd()*h*.67,k=u*w*1.48;
        hollowLine(g,k,v,k+u*2,v-2-rnd()*14,i%2?'#ddffff44':'#19304733',.5+rnd());
      }
      hollowLine(g,tx,-h,-.68*w,ty,'#f0ffff',1.7);
      hollowLine(g,.04*w,ty+12,-.16*w,-8,'#a9f6ffaf',1.2);
      for(i=0;i<3;i++){
        var d=-h*(.13+.14*i+rnd()*.12);
        hollowPoly(g,[-.68*w,d,w*.37,d+h*.084,-.45*w,d+2],'#25517877');
      }
      if(shade)hollowPoly(g,[-w,0,-.68*w,ty,tx,-h,.7*w,ty-6,w,0],'#20455a58');
      g.restore();
    }
    for(var i=0;i<25;i++)spur((rnd()-.5)*382,3,7+rnd()*27,32+rnd()*63,(rnd()-.5)*.52,true);
    for(var a of [[-114,8,18,124,-.35],[-75,7,37,179,-.22],[-36,10,29,213,-.065],[22,4,21,160,.05],[62,6,32,132,.22],[98,9,15,95,.45]])spur.apply(null,a);
    for(i=0;i<45;i++)spur((rnd()-.5)*373,7,5+rnd()*11,16+rnd()*38,(rnd()-.5)*1.15,i%3);
    for(i=0;i<540;i++){
      var x=rnd()*466-233,y=-rnd()*22*(1-Math.abs(x)/233);
      g.fillStyle=['#163543','#2b4b4e','#345154','#65a4a1'][i%4];g.fillRect(x,y,3+rnd()*12,3+rnd()*9);
    }
  }

  // Wind-torn fan of very old wood. Forks take their grain and their leaf
  // colours from the parent, leaving sky visible through the crown.
  function valleyTree(g,rnd){
    var tips=[];
    function bough(x,y,a,len,w,depth){
      var t=a+(rnd()-.5)*.55;
      var tx=x+Math.sin(t)*len,ty=y-Math.cos(t)*len;
      var mx=x+Math.sin(a)*len*.58,my=y-Math.cos(a)*len*.58;
      var lx=Math.cos(a)*w,ly=Math.sin(a)*w,ux=Math.cos(t)*w*.57,uy=Math.sin(t)*w*.57;
      hollowPoly(g,[x-lx,y-ly,mx-lx*.8,my-ly*.8,tx-ux,ty-uy,tx+ux,ty+uy,mx+lx*.8,my+ly*.8,x+lx,y+ly],'#2e2425');
      for(var i=0;i<Math.ceil(w*1.5);i++){
        var s=rnd()*1.7-.85;
        var color=s>.42?'#bc7842':s>.12?'#71422a':i%2?'#55322a':'#402b28';
        hollowLine(g,x+lx*s,y+ly*s,mx+.75*lx*s,my+.75*ly*s,color,1+rnd()*2);
        hollowLine(g,mx+.75*lx*s,my+.75*ly*s,tx+ux*s,ty+uy*s,color,1+rnd()*2);
      }
      if(depth<1){tips.push([tx,ty]);return}
      bough(tx,ty,t*.83-.3-rnd()*.54,len*(.57+rnd()*.28),w*.6,depth-1);
      bough(tx,ty,t*.83+.22+rnd()*.64,len*(.57+rnd()*.24),w*.68,depth-1);
    }
    bough(-12,9,.14,88,23,6);bough(6,-27,.81,81,10,5);bough(-7,-39,-1.14,66,9,5);
    for(var j=0;j<22;j++){
      var a=(rnd()-.5)*277;
      hollowPoly(g,[-14,-39,a*.42,-9,a,2,4,5,16,-33],j%2?'#402b28':'#32232a');
    }
    tips.sort(function(a,b){return b[1]-a[1]});
    for(var p of tips){
      var hue=rnd(),r=6+rnd()*22;
      for(var i=0;i<59;i++){
        var s=rnd()*Math.PI*2,d=Math.sqrt(rnd()),x=p[0]+Math.cos(s)*d*r,y=p[1]+Math.sin(s)*d*r*.63;
        var z=Math.floor(Math.min(5,Math.max(0,(p[1]-y)/r*3+2*hue+2*rnd()+.65)));
        g.fillStyle=['#35272b','#663527','#923e22','#ba5923','#df822e','#fab646'][z];
        g.fillRect(Math.floor(x),Math.floor(y),2+rnd()*5,2+rnd()*3);
      }
      if(rnd()<.13){
        var end=p[1]+21+rnd()*41;
        hollowLine(g,p[0],p[1]+3,p[0],end,'#744025',1);
        hollowGlow(g,p[0],end,14,'#ffbc54',.7);
        hollowDisk(g,p[0],end,2,'#ffeaa4');
      }
    }
  }

  function valleyVault(g,rnd,east){
    g.save();g.translate(0,-192);
    var sky=g.createRadialGradient(0,-270,55,0,-270,725);
    sky.addColorStop(0,east?'#6c3820':'#194c67');
    sky.addColorStop(.58,east?'#351b19':'#102838');
    sky.addColorStop(1,'#08141b00');
    g.fillStyle=sky;g.fillRect(-864,-832,1728,1024);
    if(!east){
      for(var j=0;j<3;j++){
        for(var i=0;i<62;i++){
          var x=rnd()*1320-660,h=40+Math.pow(rnd(),2)*445,w=12+rnd()*94;
          var a=(rnd()-.5)*.26;
          g.save();g.translate(x,j?25:-658);g.rotate(a+(j?0:Math.PI));
          g.globalAlpha=.14+.24*rnd();
          hollowPoly(g,[-w,0,-w*.45,-.75*h,0,-h,w*.28,-h*.68,w,0],['#225069','#236082','#0b202f'][j]);
          hollowPoly(g,[-w,0,-w*.45,-.75*h,0,-h,-w*.24,0],'#649fb343');
          g.restore();
        }
      }
    }else{
      for(var i=0;i<72;i++){
        var x=(rnd()-.5)*1350,k=(rnd()-.5)*480,size=rnd()*56+5;
        for(var l=0;l<3;l++){
          g.beginPath();g.moveTo(x+k,-695);
          g.bezierCurveTo(x-k,-454,x+k,-254,x+k*.36,80);
          g.strokeStyle=l===0?'#1e1116a6':l===1?'#63301b62':'#d3834132';
          g.lineWidth=size*[1,.61,.055][l];g.stroke();x-=size*.08;
        }
      }
    }
    for(var i=0;i<1250;i++){
      var x=rnd()*1264-632,y=rnd()*-525;
      g.fillStyle=east?'#ffc35c45':'#98eaff49';g.fillRect(x,y,rnd()*2.4,1+rnd()*1.25);
    }
    g.restore();
    // Taper the print into any feeder shafts the player opens.
    g.globalCompositeOperation='destination-in';
    var fade=g.createRadialGradient(0,-464,472,0,-464,800);
    fade.addColorStop(0,'#fff');fade.addColorStop(1,'#fff0');
    g.fillStyle=fade;g.fillRect(-864,-1024,1728,1024);
    fade=g.createLinearGradient(0,-1024,0,0);
    fade.addColorStop(0,'#fff0');fade.addColorStop(.15,'#fff');
    fade.addColorStop(.84,'#fff');fade.addColorStop(1,'#fff0');
    g.fillStyle=fade;g.fillRect(-864,-1024,1728,1024);
  }

  function valleyPendant(g,p,t){
    var x=p.tx||p.x,y=p.ty||p.y+p.len;
    if(x<cam.x-185||x>cam.x+screenW+185)return;
    var k=p.wake/2.5,m=.5+.5*Math.sin(t*1.8+p.phase),col=p.kind?'#ff9931':'#43caff';
    if(p.wake){
      var age=2.5-p.wake;
      for(var i=0;i<3;i++){
        var u=age-i*.19;
        if(u<=0||u>1.48)continue;
        g.save();g.globalAlpha=.48*Math.pow(1-u/1.48,2);
        hollowArc(g,x,y,19+u*156,0,Math.PI*2,col,1.6);g.restore();
      }
    }
    g.save();g.translate(x,y);g.rotate(-Math.atan2(x-p.x,y-p.y));
    if(!p.kind){
      var L=p.len,r=14+Math.sin(p.phase)*4;
      var ice=g.createLinearGradient(0,-L,0,14);
      ice.addColorStop(0,'#143649');ice.addColorStop(.79,'#2e819c');ice.addColorStop(1,'#aef8ff');
      hollowPoly(g,[-r*2.4,-L,-r*.55,-132,-r,-41,-r*.92,-8,0,14,r,-9,r*.6,-128,r*2,-L],ice);
      hollowPoly(g,[-r*2,-L,-r*.55,-132,-r,-41,0,-13,r*.1,-132],'#a6f6ff52');
      hollowPoly(g,[r*1.8,-L,r*.6,-128,r,-9,0,-13,2,-72],'#04203799');
      hollowLine(g,-r*.55,-132,-r,-41,'#8ef4f9',1);
      hollowPoly(g,[-r,-41,0,-13,r,-9,0,14,-r*.92,-8],'#0e6489be');
      hollowPoly(g,[-r,-41,0,-13,0,14,-r*.92,-8],'#8bffffaa');
      hollowPoly(g,[r*.56,-86,r,-9,0,14,3,-9],'#d5ffff86');
      for(var j=0;j<5;j++){
        var yj=-49-j*8;
        hollowLine(g,-r*.71,yj,r*.58,yj-7,'#bfffff63',.9);
      }
      hollowGlow(g,0,-7,86+12*m,col,.4+.11*m+k*.5);
      hollowGlow(g,0,0,22,'#eaffff',.6+k*.3);
      hollowLine(g,-1,-14,0,11,'#edfffc',1.6);
    }else{
      var L=p.len;
      for(var i=0;i<6;i++){
        g.beginPath();g.moveTo(0,-9);
        g.bezierCurveTo(-25*Math.sin(p.phase),-154,55*Math.cos(p.phase),-240,i*5-15,-L);
        g.lineWidth=i===0?14:i===1?8:i===2?2:1;
        g.strokeStyle=['#28121a','#6d331f','#9f4e24','#ab6325','#e28339','#582619'][i];g.stroke();
      }
      for(i=0;i<13;i++){
        var s=i%2?1:-1,h=24+18*i+Math.sin(p.phase+5*i)*9;
        var u=h/L,v=1-u;
        var a=-75*v*v*u*Math.sin(p.phase)+165*v*u*u*Math.cos(p.phase);
        var w=s*(11+6*Math.sin(p.phase+3.61*i));
        hollowPoly(g,[a,-h,a+w,-h-4,a+1.36*w,-h+10,a+w*.4,-h+8],i%3?'#955022':'#cb7d33');
      }
      hollowGlow(g,0,0,102,col,.54+.19*m+.4*k);
      for(var j=-1;j<=1;j++){
        g.save();g.rotate(j*.34+Math.sin(p.phase+t)*.08);
        var pod=g.createLinearGradient(0,-23,0,23);
        pod.addColorStop(0,'#702b15');pod.addColorStop(.53,j?'#f38812':'#ffdd65');pod.addColorStop(1,'#fa993a');
        g.beginPath();g.moveTo(0,-24);g.bezierCurveTo(-9,-6,-13,14,0,23);
        g.bezierCurveTo(13,14,9,-9,0,-24);g.fillStyle=pod;g.fill();
        g.strokeStyle='#924817';g.lineWidth=1.1;g.stroke();g.restore();
      }
      hollowGlow(g,0,8,32,'#ffbd49',.88);
      hollowPoly(g,[0,-9,-4,8,0,20,4,8],'#fff3ad');
      hollowLine(g,1,21,-2,32,'#ffb144',1);
    }
    g.restore();
  }

  function valleyBackground(){
    var v=valley;if(!v||bathMode||lunarActive)return;
    if(cam.y<(SKY_ROWS+550)*TILE) {belowWall();valleyBloom();}
    if(cam.y+screenH>(SKY_ROWS+550)*TILE)deepWall(ctx,v);
    var g=ctx,t=v.time;
    for(var i=0;i<2;i++){
      var a=v.sites[i],x=(a.x+.5)*32,y=(a.d+SKY_ROWS)*32,sy=SKY_ROWS*TILE;
      if(cam.x>x+885||cam.x+screenW<x-885)continue;
      if(cam.y<sy+20&&cam.y+screenH>sy-350){
        g.save();g.translate(x,sy);
        g.drawImage(valleyPrint(i,650,412,i?valleyTree:valleyRidge),-325,-412);
        for(var j=0;j<19;j++){
          var u=(j*17.27+t*.09)%1,f=146*Math.sin(j*5.65)+u*32,b=i?-155+u*160:-13-u*88;
          g.globalAlpha=Math.sin(u*Math.PI);
          hollowGlow(g,f,b,10,i?'#ffb434':'#96f6ff',.58);
          hollowDisk(g,f,b,1.15,i?'#fff4a4':'#edffff');
        }
        g.restore();
      }
      if(cam.y>y+192||cam.y+screenH<y-832)continue;
      g.save();g.translate(x,y);
      var paper=valleyPrint(i+2,1728,1024,function(c,rnd){valleyVault(c,rnd,i)});
      g.drawImage(paper,-864,-832);
      for(var j=0;j<155;j++){
        var u=(j*.7381+t*(.017+.012*Math.cos(j)))%1;
        var f=650*Math.sin(j*35.95)+14*Math.sin(j+u*10),b=-524*(i?u:1-u);
        var k=.5+.5*Math.sin(j*13.2+t*2.7);
        g.globalAlpha=Math.sin(u*Math.PI)*k;
        if(j%4===0)hollowGlow(g,f,b,15,i?'#ff8831':'#68e0ff',.52);
        hollowDisk(g,f,b,1+k*.68,i?'#ffca65':'#c6fdff');
      }
      g.restore();
      for(var p of v.gems)if(p.kind===i)valleyPendant(g,p,t);
    }
  }

  // Bright flecks on exposed faces only. The lower inlet is readable in
  // either direction, even if the player has cut a new way through it.
  function valleyForeground(){
    var v=valley;if(!v||bathMode||lunarActive)return;
    if(v.trail>0)deepTail(ctx,v);
    if(cam.y>(SKY_ROWS+550)*TILE){
      if(cam.y<(SKY_ROWS+990)*TILE&&cam.y+screenH>(SKY_ROWS+760)*TILE)deepFrost(ctx);
      return;
    }
    belowEdge();
    if(cam.y+screenH<390*TILE)return;
    var g=ctx,t=v.time,c0=Math.floor(cam.x/32),c1=Math.ceil((cam.x+screenW)/32);
    g.save();
    for(var c=Math.max(c0,216);c<=Math.min(c1,591);c++){
      if(c>320&&c<434)continue;
      var east=c>410;
      var d=east?Math.round(445+20*Math.sin(c*.055)+16*Math.cos(c*.11)):
        Math.round(c>299?403-(c-314)*.51:411+3*Math.sin(c*.095));
      for(var i=-7;i<=7;i++){
        var r=SKY_ROWS+d+i,y=(r+.5)*32;
        if(y<cam.y-22||y>cam.y+screenH+22||!world[r][c]||!litRingHit(r,c,1))continue;
        var z=tileHash01(c,r,675);
        if(z<.46&&Math.abs(i)>1)continue;
        var x=(c+.12+z*.75)*32,f=y+z*19-11,k=.55+.45*Math.sin(t*1.9+z*6+c*.31);
        hollowGlow(g,x,f,19,east?'#f87322':'#57eecc',.45*k);
        for(var j=0;j<4;j++){
          var X=x+8*Math.cos(j*2+z*15),Y=f+9*Math.sin(j*3+z*47);
          hollowLine(g,X,Y,X+1+3*k,Y-(1+k),east?'#ffd284':'#9cffdc',1.3);
        }
      }
    }
    g.restore();
  }

  // The light at the bottom of the eastern inlet is almost still from
  // a distance. Individual fronds fold away from a passing hull or jet.
  function valleyBloom(){
    var x=510.5*TILE,y=(SKY_ROWS+476)*TILE;
    if(cam.x>x+760||cam.x+screenW<x-760||cam.y>y+250||cam.y+screenH<y-1550)return;
    var t=valley.time,g=ctx,dx=player.x+11-x,dy=player.y+12-y;
    g.save();g.translate(x,y);
    var wall=valleyPrint(4,1536,1800,function(c,rnd){
      c.translate(0,-250);c.scale(1,1.7);
      var f=c.createRadialGradient(0,-395,80,0,-395,745);
      f.addColorStop(0,'#522650');f.addColorStop(.48,'#241529');f.addColorStop(.75,'#351129d0');f.addColorStop(1,'#43172900');
      c.fillStyle=f;c.fillRect(-768,-912,1536,1062);
      for(var i=0;i<98;i++){
        var a=rnd()*Math.PI*2,r=90+rnd()*520;
        c.save();c.translate(Math.sin(a)*r,-346+Math.cos(a)*r);
        c.rotate(-a+rnd()*.8);
        c.globalAlpha=.12+.5*rnd();
        var w=22+rnd()*56,h=41+rnd()*171;
        hollowPoly(c,[0,0,-w,-h*.62,6,-h,w,-h*.54],'#220f20');
        hollowPoly(c,[0,0,6,-h,w,-h*.54],'#8e4a7354');
        hollowLine(c,-w,-h*.62,6,-h,'#cf729956',2);
        c.restore();
      }
      for(var i=0;i<1700;i++){
        var a=rnd()*Math.PI*2,r=rnd()*570;
        c.fillStyle='#ffcdf844';c.fillRect(r*Math.sin(a),-335+r*Math.cos(a),1+rnd()*2,1);
      }
    },144);
    g.drawImage(wall,-768,-1550);
    hollowGlow(g,0,-132,369,'#b853f5',.31);
    var base=Math.min(30,8+Math.hypot(dx,dy)*.012);
    for(var i=0;i<53;i++){
      var q=i*2.39,f=.52+.48*Math.cos(q*1.9);
      var h=98+219*f+46*Math.cos(q*3.62),u=182*Math.sin(q)*(.6+f*.4);
      var sx=base*Math.sin(q),a=t*(.7+f*.5)+q;
      var vx=u+19*Math.sin(a),vy=-h+16*Math.sin(a*.73);
      var near=Math.max(0,1-Math.hypot(dx-vx,dy-vy)/166);
      var bend=near*(vx-dx)*1.3+hollowSpray(x+vx,y+vy,72)*48*Math.cos(p3Jet.angle);
      vx+=bend;vy+=near*41;
      var k=.5+.5*Math.sin(a+2);
      for(var j=0;j<2;j++){
        g.beginPath();g.moveTo(sx-2*j,76+17*Math.sin(q*4)+9*Math.cos(q*7));
        g.bezierCurveTo(sx,-65,vx+44*Math.cos(q),vy+58,vx-2*j,vy);
        g.strokeStyle=j?'#f597ff82':'#471855';g.lineWidth=j?1.5:5+f*5;g.stroke();
      }
      hollowGlow(g,vx,vy,27+near*32,'#ef70ff',.41+.45*k);
      g.save();g.translate(vx,vy);g.rotate(-.6*Math.cos(q)+.14*Math.sin(a));
      g.beginPath();g.ellipse(0,0,3+k*1.3,6+k*3,0,0,2*Math.PI);
      g.fillStyle=near>.1?'#fff5df':'#fdadeb';g.fill();
      hollowDisk(g,0,-2,1.6,'#ffffdf');g.restore();
    }
    for(var i=0;i<112;i++){
      var u=(t*.063+i*.377)%1,gain=Math.sin(Math.PI*u);
      var X=Math.sin(i*29)*222+24*Math.sin(t+i*.2),Y=-118-u*1010;
      g.globalAlpha=.72*gain;
      if(i%4===0)hollowGlow(g,X,Y,22,'#ff94ef',.64);
      hollowDisk(g,X,Y,1+gain,'#ffc9ff');
    }
    g.restore();
  }
