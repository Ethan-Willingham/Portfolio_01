  // Each flint plate follows the fold across its neighbours. The warm
  // split running through the dark glass is the fault a charge can open.
  function deepFlint(g,r,c,x,y){
    var h=tileHash01(r,c,6),t=7+h*14;
    g.fillStyle='#14131d';g.fillRect(x,y,32,32);
    var above=world[r-1][c]?.type!=='barrier';
    hollowPoly(g,[x,y+2,x+21,y,x+31,y+13,x+14,y+t,x+3,y+28],h<.47?'#38313e':'#302f3c');
    hollowPoly(g,[x+15,y+t,x+32,y+12,x+31,y+29,x+8,y+31],'#242532');
    if(above){
      hollowLine(g,x,y+2,x+22,y+1,'#9e8a76',2);
      hollowLine(g,x+22,y+1,x+32,y+2,'#686177',1);
    }
    hollowLine(g,x,y+16,x+15,y+t,'#c47d50',1.3);
    hollowLine(g,x+15,y+t,x+32,y+16,'#855541',1.6);
    hollowLine(g,x+15,y+t,x+5+h*14,y+29,'#846156',.9);
    if(h<.4)hollowLine(g,x+11,y+t,x+17,y+t,'#ffe1aa',1);
  }

  // A split ammonite in the shell limestone. Build curved chambers
  // between successive turns of the logarithmic spiral, then suture the
  // dividing walls. The canvases are made lazily, once per valley.
  function deepShellPrint(g,rnd){
    g.translate(0,-365);g.rotate(-.44);
    var end=4.64*Math.PI;
    function at(a,scale){
      var r=323*Math.exp((a-end)*.168)*scale;
      return [r*Math.cos(a),r*Math.sin(a)];
    }
    for(var j=0;j<59;j++){
      var hi=end-j*.255,lo=hi-.251;
      if(hi<.01)break;
      var inner=at(hi,.354),outer=at(hi,1),a=at(lo,.355),b=at(lo,1);
      var col=4+Math.floor(rnd()*9),s=hi/end;
      var grad=g.createLinearGradient(inner[0],inner[1],outer[0],outer[1]);
      grad.addColorStop(0,'#583325');grad.addColorStop(.22,'#86533b');
      grad.addColorStop(.43,'hsl('+ (20+col)+',45%,'+(32+col*s)+'%)');
      grad.addColorStop(.82,'#835238');grad.addColorStop(1,'#edb975');
      g.fillStyle=grad;g.beginPath();g.moveTo(inner[0],inner[1]);
      var f=at(hi+.14,.68);
      g.quadraticCurveTo(f[0],f[1],outer[0],outer[1]);
      var edge=at(hi-.12,1.045);
      g.quadraticCurveTo(edge[0],edge[1],b[0],b[1]);
      f=at(lo+.14,.68);g.quadraticCurveTo(f[0],f[1],a[0],a[1]);
      g.closePath();g.fill();g.strokeStyle='#4f3228';g.lineWidth=.5+2*s;g.stroke();
      g.beginPath();g.moveTo(...a);g.quadraticCurveTo(...f,...b);
      g.strokeStyle='#ffd78c99';g.lineWidth=.45+1.2*s;g.stroke();
      for(var k=0;k<30;k++){
        var p=at(hi-rnd()*.24,.35+rnd()*.64);
        hollowDisk(g,p[0],p[1],.3+rnd()*1.9*s,rnd()<.5?'#381e1755':'#ffe9984a');
      }
    }
  }
  function deepIcePrint(g,rnd){
    g.translate(0,-700);
    for(var i=0;i<61;i++){
      var x=rnd()*1440-720,y=170*rnd()-90,len=135+345*rnd()+.28*Math.abs(x);
      var w=16+rnd()*44,drift=65+len*.12;
      var grad=g.createLinearGradient(x,y,x+drift,y+len);
      grad.addColorStop(0,'#0e1e37');grad.addColorStop(.65,'#1a566a');grad.addColorStop(1,'#6cc7de');
      g.globalAlpha=.3+rnd()*.6;
      hollowPoly(g,[x-w,y,x+w,y,x+w*.48+drift,y+len*.85,x+drift,y+len,x-w*.34+drift,y+len*.76],grad);
      hollowPoly(g,[x-w,y,x-w*.24,y,x+drift,y+len,x-w*.34+drift,y+len*.76],'#05102f55');
      hollowLine(g,x-w,y,x-w*.34+drift,y+len*.76,'#a7f6ff52',1.6);
      hollowLine(g,x-w*.34+drift,y+len*.76,x+drift,y+len,'#99f5ff',1.5);
      for(var j=0;j<7;j++){
        var t=.36+.52*rnd();
        hollowLine(g,x-w*.18+drift*t,y+t*len,x+drift*t+w*.27,y+t*len-5,'#cdf9ff42',.6+rnd()*2);
      }
    }
  }
  function deepNightPrint(g,rnd){
    g.translate(0,-800);
    // The forest is upside down. Sky streaks disappear behind the
    // silhouettes and the two halves of the stony rim.
    for(var k=0;k<4;k++){
      var tone=['#633650','#482942','#251932','#16142b'][k];
      for(var x=-810;x<810;x+=6){
        var edge=Math.abs(x)/760,h=110+edge*295-k*35+Math.sin(x*.013+k)*31+Math.cos(x*.023-k)*14;
        g.fillStyle=tone;g.fillRect(x,-70,7,h+70);
        if(rnd()>.34)continue;
        var stem=39+rnd()*88+13*k;
        hollowLine(g,x,h-14,x,h+stem,tone,2);
        for(var i=0;i<13;i++){
          var y=h+stem*i*.075,w=(1-i*.073)*stem*(rnd()*.16+.14);
          var left=w*(.87+.35*rnd()),right=w*(.95+.3*rnd());
          hollowPoly(g,[x-left,y,x-left*.66,y+5,x-left*.7,y+2,x,y+stem*.21,
            x+right*.85,y+1,x+right*.7,y+4,x+right,y-1,x,y+stem*.045],tone);
        }
      }
    }
  }
  function deepIceBank(g,rnd){
    // Receding blue pillars below the spill lip. Break the silhouette
    // into translucent plates of different heights and grain.
    for(var i=0;i<4;i++){
      var col=['#123754','#154969','#0f3955','#092035'][i];
      for(var x=-760;x<785;){
        var w=19+rnd()*65,y=-70-(4-i)*64-(rnd()*.34+.12)*Math.abs(x)-81*rnd(),k=42+90*rnd();
        hollowPoly(g,[x,0,x-k,y+42,x+w*.4-k,y,x+w-k,y+28,x+w,0],col);
        hollowPoly(g,[x-k,y+42,x+w*.4-k,y,x+w-k,y+28,x+w*.32-k,y+57],'#80daec30');
        hollowPoly(g,[x-k,y+42,x+w*.32-k,y+57,x+w*.2,0,x,0],'#5fcee726');
        hollowLine(g,x-k,y+42,x+w*.4-k,y,'#a8f7fc79',1.4);
        x+=w-2;
      }
    }
    // Bake the blue haze into the same fading layer as the pillars.
    var veil=g.createLinearGradient(0,-504,0,0);
    veil.addColorStop(0,'#0a223600');veil.addColorStop(1,biomeBgColor('glacier'));
    g.fillStyle=veil;g.fillRect(-770,-504,1540,504);
  }
  function deepShellBank(g,rnd){
    for(var k=0;k<3;k++){
      var tone=['#553429','#3e2521','#2e1b19'][k];
      for(var x=-840;x<=840;){
        var h=-96+k*34-(.09+.12*rnd())*Math.abs(x)+Math.sin(x*.017)*30;
        var w=34+rnd()*100;
        hollowPoly(g,[x-7,8,x-10,h+24,x+w*.3,h,x+w,h+27,x+w+19,8],tone);
        for(var j=0;j<16;j++){
          var u=x+w*rnd(),y=h+9+Math.abs(u-x-w*.3)*.27+rnd()*38;
          var r=1+5*rnd();
          hollowDisk(g,u,y,r,k===0?'#9f6442':'#6c4230');
          hollowDisk(g,u,y+1,r*.81,tone);
        }
        x+=w;
      }
    }
  }
  function deepWall(g,v){
    var t=v.time,cy=(cam.y+screenH*.5)/32-SKY_ROWS;
    var left=cam.x,top=cam.y,right=left+screenW,bottom=top+screenH;
    g.save();
    var ry=(550+SKY_ROWS)*32;
    g.beginPath();g.rect(left,ry,screenW,650*32);g.clip();
    // Crossing a rib reveals bands in the back wall. Keep parallax
    // local to the wall. The chambers stay fixed to the diggable ledges.
    var xs=Math.floor(left*.84/420),ys=Math.floor(top*.91/176);
    for(var j=ys;j<=Math.ceil(bottom*.91/176)+1;j++){
      for(var i=xs-1;i<=Math.ceil(right*.84/420);i++){
        var z=tileHash01(j,i,1247),x=i*420+left*.16,y=j*176+top*.09;
        var d=y/32-SKY_ROWS;
        if(d<550 || d>990)continue;
        // Let the passing ribs thin out at both ends of the wall.
        var strength=Math.min(1,(d-550)/6,(990-d)/8);
        g.globalAlpha=strength;
        var ice=d>760;
        for(var n=0;n<5;n++){
          var h=y+36*n+z*22,x0=x+z*80,dy=ice?172:Math.sin(i+j)*28;
          var l=ice?77:374;
          hollowPoly(g,[x0,h,x0+l*.58,h+dy*.38-9,x0+l,h+dy,x0+l*.45,h+dy*.5+17],
            ice?(n%2?'#25608a35':'#42779928'):(n%2?'#b7805122':'#150d1433'));
        }
        if(!ice&&z>.67){
          g.save();g.translate(x+240*z,y);g.rotate(z*5);g.globalAlpha=.25*strength;
          var s=50+160*tileHash01(j,i,593);
          g.drawImage(valleyPrint(7,720,730,deepShellPrint),-s*.5,-s*.5,s,s);
          g.restore();
        }
      }
    }
    g.globalAlpha=1;
    if(cy<760){
      var nx=281.5*32,ny=(SKY_ROWS+662)*32;
      if(nx+870>left&&nx-870<right&&ny>top-50&&ny-880<bottom){
        g.save();g.translate(nx,ny);
        hollowGlow(g,0,-168,690,'#bf7134',.46);
        [[-394,-85,325,.4],[334,-104,374,-1.8],[10,-185,490,.45],[-205,-50,124,1]].forEach(function(a){
          g.save();g.translate(a[0],a[1]);g.rotate(a[3]);var size=a[2];
          g.drawImage(valleyPrint(7,720,730,deepShellPrint),-size*.5,-size*.5,size,size);
          g.restore();
        });
        g.drawImage(valleyPrint(10,1680,355,deepShellBank,98),-840,-317);
        for(var j=0;j<68;j++){
          var p=(t*.048+j*.137)%1,u=Math.sin(j*13.6)*650+14*Math.cos(t*.48+j);
          g.globalAlpha=Math.sin(p*Math.PI);
          hollowDisk(g,u,-p*500,1.1+(j%3)*.6,'#ffcf7b');
        }
        g.restore();
      }
    }
    if(cy>720&&cy<1020){
      var ix=361*32,iy=(885+SKY_ROWS)*32;
      if(ix+890>left&&ix-890<right&&iy>top-100&&iy-800<bottom){
        g.save();g.translate(ix,iy);
        hollowGlow(g,-260,-320,590,'#36cfea',.35);
        g.drawImage(valleyPrint(8,1440,800,deepIcePrint,128),-720,-800);
        g.drawImage(valleyPrint(11,1540,700,deepIceBank,120),-770,-551);
        g.globalCompositeOperation='lighter';
        for(var j=0;j<34;j++){
          var u=(j*93%1200)-620,p=(t*.49+j*.18)%1;
          g.globalAlpha=.32*Math.sin(p*Math.PI);
          hollowLine(g,u,-430+p*460,u+2,-442+p*460,'#9fefff',1.4);
        }
        g.restore();
      }
    }
    if(cy>960){
      g.save();g.beginPath();g.rect(left,(990+SKY_ROWS)*32,screenW,210*32);g.clip();
      var sx=331.5*32,sy=(1169+SKY_ROWS)*32;
      var gain=Math.max(0,Math.min(1,(cy-1090)/64));
      if(gain>.01&&Math.abs(sx-left-screenW*.5)<screenW*.5+900){
        hollowGlow(g,sx,sy+107,1110,'#84324a',.58*gain);
        hollowGlow(g,sx,sy-174,630,'#f57052',.37*gain);
        hollowGlow(g,sx,sy-174,241,'#ff915a',.82*gain);
        hollowDisk(g,sx,sy-174,71,'#ffefd1');
        hollowDisk(g,sx-16,sy-159,68,'#ce5864');
      }
      for(var j=0;j<186;j++){
        var n=tileHash01(j,814,138),z=tileHash01(j,338,347),speed=j<16?1.2:.037;
        var x=left+((n*1800-left*(.14+.25*z))%1800+1800)%1800;
        var y=top+((z*1250-top*.31-t*speed*91)%1250+1250)%1250;
        var rise=(y-(990+SKY_ROWS)*32)/(6*TILE);
        if(rise<=0)continue;
        g.globalAlpha=(.55+.38*Math.cos(t*(1+z)+j))*Math.min(1,rise);
        if(j<16)hollowLine(g,x,y,x-14,y+87,'#fead9748',1.6);
        hollowDisk(g,x,y,j<16?2:.5+n,'#fff2d8');
        if(n>.975)hollowGlow(g,x,y,21,'#ff9780',.58);
      }
      g.globalAlpha=1;
      if(cy>1105&&cy<1185&&Math.abs(sx-left-screenW*.5)<screenW*.5+900)
        g.drawImage(valleyPrint(9,1620,800,deepNightPrint,144),sx-810,sy-512);
      if(cy>1142&&Math.abs(sx-left-screenW*.5)<screenW*.5+390){
        for(var j=0;j<61;j++){
          var u=(j*.653+t*(.12+(j%6)*.017))%1;
          var x=sx+(24+u*122)*Math.sin(j*32.78+.8*t+u*3),y=sy+350-u*546;
          g.globalAlpha=.75*Math.sin(u*Math.PI);
          if(j%5===1)hollowGlow(g,x,y,18,'#ffb377',.54);
          hollowDisk(g,x,y,1.2+(j%5)*.5,j%3?'#ffe7af':'#ff937a');
        }
      }
      g.restore();
    }
    g.restore();
  }
  function deepFrost(g){
    var x0=Math.max(0,Math.floor(cam.x/32)),x1=Math.min(COLS,Math.ceil((cam.x+screenW)/32));
    var y0=Math.max(SKY_ROWS+760,Math.floor(cam.y/32)-2),y1=Math.min(SKY_ROWS+990,Math.ceil((cam.y+screenH)/32));
    g.save();
    for(var r=y0;r<y1;r++)for(var c=x0;c<x1;c++){
      if(!world[r][c]||world[r+1][c]||world[r][c].type==='bedrock'||!lightArr[(r+1)*COLS+c])continue;
      var x=c*32,y=(r+1)*32-1;
      for(var i=0;i<5;i++){
        var u=tileHash01(r,c,3010+i),h=3+u*u*27;
        var p=x+i*6+2;
        hollowPoly(g,[p-4,y-2,p+4,y-2,p-1,y+h],'#88c2d77d');
        hollowLine(g,p+3,y-2,p-1,y+h-1,'#c9faffaf',1);
      }
    }
    g.restore();
  }
  function deepTail(g,v){
    if(combatReduceMotion||player.y>SKY_ROWS*TILE+10)return;
    var px=player.x+11,py=player.y+12;
    g.save();g.globalCompositeOperation='lighter';
    var speed=Math.max(0,Math.min(1,player.vy/475));
    var u=Math.min(1,v.trail*.8);
    hollowGlow(g,px,py,92,'#ff9857',.45*u);
    for(var i=0;i<46;i++){
      var f=(v.time*(.6+i%5*.19)+i*.64)%1;
      var w=4+f*36,x=px+w*Math.sin(i*38.1+f*2),y=py-f*(35+330*speed);
      g.globalAlpha=u*(1-f)*.88;
      hollowLine(g,x,y,x+3*Math.cos(i*4),y-(4+speed*32),i%3?'#ffe585':'#ff7d90',1.7);
    }
    g.restore();
  }
