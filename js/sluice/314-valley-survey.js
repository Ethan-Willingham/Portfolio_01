  /* ---- Valley survey. Both instruments use metres, one square per block. ---- */
  function valleyMini(button){
    var hide=!valley||lunarActive||!lightArr;
    if(button.hidden!==hide)button.hidden=hide;
    if(hide||p3Watch||gamePaused)return;
    var m=valley.mini;
    if(!m)m=valley.mini={el:button.querySelector('canvas'),label:button.querySelector('span')};
    var x=(player.x+PLAYER_W/2)/TILE,y=(player.y+PLAYER_H/2)/TILE-SKY_ROWS;
    if(m.vw!==viewW||m.vh!==viewH){
      m.vw=viewW;m.vh=viewH;
      // Leave the full outer ring of the steering pad touchable.
      var room=isMobile?Math.floor(DPAD_CY-DPAD_SIZE*.91-65):viewH*.18;
      var height=Math.round(Math.min(148,Math.max(44,Math.min(viewW*.106,viewH*.17,room))));
      button.style.height=height+'px';
      button.style.width=Math.max(98,Math.round(height*1.82))+'px';
      button.style.right=room<44?Math.ceil(viewW-DPAD_CX+DPAD_SIZE*.91+6)+'px':'';
      m.w=0;
    }
    // Reuse the last image while parked. A new cut can arrive even if
    // the tracks never move, for instance when a thrown charge goes off.
    var now=performance.now();
    if(m.w&&m.rev===lightRev&&Math.abs(m.px-x)<.12&&Math.abs(m.py-y)<.12&&
        m.line===valley.line&&m.anchor===valley.anchor&&now-m.last<1000)return;
    if(!m.w){
      m.w=m.el.clientWidth;m.h=m.el.clientHeight;
      if(!m.w||!m.h)return;
    }
    m.px=x;m.py=y;m.rev=lightRev;m.line=valley.line;m.anchor=valley.anchor;m.last=now;
    m.scale=Math.min(m.w/Math.min(82,Math.max(50,Math.round(m.w/2.8))),m.h/Math.max(1,-y)/2.6);
    var hw=m.w/(2*m.scale),hh=m.h/(2*m.scale);
    m.x=hw>=COLS/2?COLS/2:Math.min(COLS-hw,Math.max(hw,x));m.y=Math.min(1200-hh,y);
    var delta=Math.floor(x)-DECK_CENTER_COL;
    p3Text(m.label,delta?Math.abs(delta)+' m '+(delta<0?'W':'E'):'Town');
    valleyPaint(m,true);
  }

  // The grid records connected air even beyond the headlamp. Require
  // the saved visit too, except for a cut the player made and the surface.
  function valleyCell(c,d){
    var r=SKY_ROWS+d,cell=world[r][c],seen=valley.tiles[(d>>3)*80+(c>>3)];
    if(!cell){
      if(!lightArr[r*COLS+c])return '';
      if(terrainClearedKinds[r+':'+c])return 'cut';
      return seen?'air':'';
    }
    if(!d||seen&&litRingHit(r,c,1))return cell.type;
    return '';
  }
  function valleyCellName(c,d){
    if(d<0)return '';
    for(var i=0;i<surfacePonds.length;i++)if(d<rainLakeDepth(surfacePonds[i],c))return 'Lake bed';
    var key=valleyCell(c,d);
    return key==='cut'?'Tunnel':key==='air'?'Cave':ORES[key]?ORES[key].label:'Unexplored';
  }

  // Scan just the local window for the dashboard. While the desk is open
  // the mine stands still, so record its runs once and reuse them on pan.
  function valleySurvey(c0,c1,d0,d1){
    var runs=[],open=[];
    for(var d=d0;d<d1;d++){
      var row=world[d+SKY_ROWS],c=c0;
      while(c<c1){
        if(d>=400&&row[c]&&row[c].type==='bedrock'){
          var start=c++;
          while(c<c1&&row[c]&&row[c].type==='bedrock')c++;
          runs.push({x:start,d:d,n:c-start,key:'bedrock'});
          continue;
        }
        var key=valleyCell(c,d);
        if(key){
          var list=key==='air'||key==='cut'?open:runs,last=list[list.length-1];
          if(last&&last.d===d&&last.x+last.n===c&&last.key===key)last.n++;
          else list.push({x:c,d:d,n:1,key:key});
        }
        c++;
      }
    }
    return runs.concat(open);
  }

  // A small printing plate for the uncharted rock. No ore, cavern or
  // mineral-pocket data goes into the grain, even at maximum magnification.
  function valleyGrain(){
    var tile=document.createElement('canvas'),rand=hollowSeed(73426);
    tile.width=256;tile.height=128;
    var g=tile.getContext('2d');
    for(var row=-2;row<24;row++){
      var phase=rand()*6.28,thick=1+Math.floor(rand()*4);
      g.fillStyle=row%3?'#090d182b':'#d7bea410';
      for(var x=0;x<256;x++){
        var fold=4*Math.sin(x*Math.PI/64)+2*Math.sin(x*Math.PI/32+phase);
        g.fillRect(x,Math.round(row*6+fold+rand()*.6),1,thick);
      }
    }
    for(var i=0;i<1500;i++){
      g.fillStyle=i%3?'#0b0e1c25':'#ffe7bb13';
      g.fillRect(rand()*256|0,rand()*128|0,1+(rand()*3|0),1);
    }
    return tile;
  }

  // A pixel skyline for the paper map. Distant ridges repeat, the
  // foreground uses the actual stand of trees, foundations and town.
  function valleyRidgePrint(){
    var el=document.createElement('canvas'),rand=hollowSeed(4576);
    el.width=768;el.height=96;
    var g=el.getContext('2d');
    for(var j=0;j<3;j++){
      var step=96>>j,last=20;
      for(var x=0;x<el.width;x+=step){
        var peak=step*(.25+rand()*.5)|0,h=(72-j*23)*(.57+.43*rand())|0;
        var foot=x+step===el.width?20:h*.3*(.8+rand()*.6)|0;
        for(var k=0;k<step;k++){
          var left=k<peak;
          var a=left?last+(h-last)*k/peak:h+(foot-h)*(k-peak)/(step-peak);
          var y=96-Math.floor(a+Math.sin(k*.53)*1.1+rand()*1.6);
          g.fillStyle=(left?['#6b97a9','#477786','#285460']:['#53798f','#375f71','#244853'])[j];
          g.fillRect(x+k,y,1,96-y);
          if(!j&&a>h*.76&&h>42){
            g.fillStyle=left?'#e4eee6':'#b4ced8';
            g.fillRect(x+k,y,1,Math.max(0,Math.floor((a-h*.76)*.8+rand()*3-2)));
          }
        }
        last=foot;
      }
    }
    for(var i=0;i<420;i++){
      var u=rand()*768|0,t=rand()*11+2|0;
      g.fillStyle=i<240?'#214550':'#183a42';
      for(var b=0;b<t;b++){var w=b*.24|0;g.fillRect(u-w,96-t+b,2*w+1,1);}
    }
    return el;
  }

  function valleySky(g,left,right,z,horizon){
    if(!valley.ridgePrint)valley.ridgePrint=valleyRidgePrint();
    var sky=g.createLinearGradient(0,horizon-Math.max(48,24*z),0,horizon);
    sky.addColorStop(0,'#254d6a');sky.addColorStop(.55,'#6596ae');sky.addColorStop(1,'#c7d7c2');
    g.fillStyle=sky;g.fillRect(0,0,g.canvas.width,horizon);
    g.save();g.translate(-left*z,horizon);g.scale(z,z);
    var skyZoom=Math.max(1,Math.min(5,1.45/z));
    for(var x=Math.floor(Math.max(0,left)/128)*128;x<Math.min(COLS,right);x+=128)
      g.drawImage(valley.ridgePrint,x,-16*skyZoom,128,16*skyZoom);
    if(z>1.2){
      for(var i=0;i<TREES.length;i++){
        var t=TREES[i],a=t.x/TILE,s=t.spr;
        if(!t.st&&a>=left-3&&a<=right+3)g.drawImage(s.cv,a-s.ax/TILE,-s.ay/TILE,s.cv.width/TILE,s.cv.height/TILE);
      }
    }
    // Miniature elevations in quarter-metre pixels.
    function box(x,y,w,h,ink){g.fillStyle=ink;g.fillRect(x,-y-h,w,h);}
    var iron='#152731',red='#b45532',glint='#f8d184',snow='#edf1da';
    g.scale(.25,.25);
    var mill=sluiceFootingLeft()*4;
    // The pines and yellow birches flanking the town road.
    var home=(stationCenterCol()+.5)*4;
    [-101,-98,-59,-38,-32,-27,-12,-9,8,25,28,53,57,68,74,106,129].forEach(function(dx,i){
      var px=home+dx,ht=[18,10,12,12,20,11,10,14,11,14,11,12,17,14,8,15,15][i];
      box(px,0,1,ht-2,'#392f2c');
      if(i%4===1||i===6||i===10){
        box(px-2,3,5,ht-5,'#aa5f27');box(px-1,4,3,ht-4,'#d49236');box(px-2,6,2,ht-7,'#f1bd5b');
      }else for(var b=0;b<3;b++){
        var wide=b+1;
        for(var band=0;band<wide+3;band++){
          var wing=Math.min(wide,band);
          box(px-wing,ht-b*3-band,wing*2+1,1,'#113236');
          if(wing)box(px-wing,ht-b*3-band,wing,1,'#2b594c');
        }
      }
    });
    box(mill+3,0,2,34,iron);box(mill+41,0,2,29,iron);
    box(mill,29,23,9,iron);box(mill+1,31,21,6,'#577581');box(mill,37,23,1,snow);
    for(i=0;i<3;i++){
      for(var k=0;k<39;k++){
        var step=(i%2?38-k:k)>>3;
        box(mill+4+k,22-i*8-step,1,3,iron);box(mill+4+k,24-i*8-step,1,1,'#99b4b3');
      }
    }
    var shop=home,pump=(pumpPadRect().x/TILE+1)*4;
    box(shop-9,0,18,15,iron);box(shop-8,1,16,13,red);box(shop-10,14,20,2,snow);
    for(i=-7;i<=7;i+=2)box(shop+i,1,1,13,'#823b26');
    box(shop-10,7,20,2,iron);box(shop-6,10,12,2,glint);box(shop-2,0,4,6,iron);
    box(shop-7,3,3,3,glint);box(shop+4,3,3,3,glint);box(shop-6,16,1,5,iron);box(shop-5,18,4,3,red);
    box(shop-10,8,20,1,snow);box(shop-2,1,1,4,'#5a3627');
    box(shop+17,0,4,3,iron);box(shop+18,3,2,8,'#492e27');box(shop+18,1,2,1,glint);
    box(pump-9,10,18,3,red);box(pump-9,13,18,1,snow);
    for(i=-1;i<=1;i+=2){
      box(pump+i*7,0,1,10,iron);box(pump+i*4-2,0,4,6,iron);box(pump+i*4-1,3,2,2,glint);
    }
    if(ENABLE_BATH&&banyaX>=0){
      var bath=banyaX*4/TILE;
      box(bath,0,20,23,iron);box(bath+1,1,18,21,'#915639');box(bath+3,23,3,6,iron);
      for(i=0;i<3;i++){
        box(bath-1,6+i*8,22,1,snow);
        for(k=2;k<19;k+=5)box(bath+k,2+i*8,2,3,glint);
      }
      box(bath+8,0,5,7,iron);
    }
    g.restore();
  }

  function valleyPaint(m,mini){
    var el=m.el,w=m.w,h=m.h,z=m.scale,dpr=Math.min(2,window.devicePixelRatio||1);
    var width=Math.round(w*dpr),height=Math.round(h*dpr);
    if(el.width!==width||el.height!==height){el.width=width;el.height=height;}
    var g=el.getContext('2d'),left=m.x-w/(2*z),top=m.y-h/(2*z);
    var right=left+w/z,bottom=top+h/z;
    function X(c){return Math.round((c-left)*z)}
    function Y(d){return Math.round((d-top)*z)}
    g.setTransform(width/w,0,0,height/h,0,0);g.imageSmoothingEnabled=false;
    g.fillStyle='#0c171e';g.fillRect(0,0,w,h);
    var horizon=Y(0),layers=TOWN_LAYERS[0];
    var tints=['#362831','#283137','#202936','#203d48','#46292b','#38222c','#44322a','#18334e','#292142'];
    g.save();
    g.beginPath();g.rect(X(0),0,X(COLS)-X(0),Y(1200));g.clip();
    if(horizon>0)valleySky(g,left,right,z,horizon);
    for(var i=0;i<layers.length;i++){
      var layer=layers[i],y=Y(layer.minDepth),end=Y(layer.maxDepth);
      if(y>h||end<0)continue;
      g.fillStyle=tints[i];g.fillRect(0,y,w,end-y);
    }
    if(bottom>0){
      if(!valley.grain)valley.grain=valleyGrain();
      g.save();
      g.beginPath();g.rect(0,horizon,w,h-horizon);g.clip();
      var unit=Math.max(.55,z/5);
      g.translate(X(0),horizon);g.scale(unit,unit);
      g.fillStyle=g.createPattern(valley.grain,'repeat');
      g.fillRect((0-X(0))/unit,-horizon/unit,w/unit,h/unit);
      g.restore();
      if(top<9){
        var soil=g.createLinearGradient(0,horizon,0,Y(9));
        soil.addColorStop(0,'#8d5b39');soil.addColorStop(1,'#733c2300');
        g.fillStyle=soil;g.fillRect(0,horizon,w,Y(9)-horizon);
      }
    }
    var runs;
    if(mini)runs=valleySurvey(Math.max(0,Math.floor(left)),Math.min(COLS,Math.ceil(right)),Math.max(0,Math.floor(top)),Math.min(1200,Math.ceil(bottom)));
    else runs=m.runs||(m.runs=valleySurvey(0,COLS,0,1200));
    var colors={air:'#85dac4',cut:'#ffd692',foundation:'#7f8185',bedrock:'#0d1923',stone:'#737985',dirt:'#a16d48'};
    for(var j=0;j<runs.length;j++){
      var r=runs[j],key=r.key;
      if(r.x>right||r.x+r.n<left||r.d+1<top||r.d>bottom)continue;
      var x=X(r.x),rw=X(r.x+r.n)-x,rh=Y(r.d+1)-Y(r.d);y=Y(r.d);
      var passage=key==='air'||key==='cut';
      g.fillStyle=colors[key]||(ORES[key]&&ORES[key].color)||'#786555';
      if(passage){
        var pad=Math.max(0,(2-z)/2);
        g.fillRect(x-pad,y-pad,Math.max(1,rw)+2*pad,Math.max(1,rh)+2*pad);
      }else{
        g.fillRect(x,y,rw,rh);
        if(r.d===0){
          g.fillStyle=key==='foundation'?'#b1b1a6':'#a5c46f';
          g.fillRect(x,y,rw,Math.max(1,z*.25));
        }
        if(z>=6&&key!=='bedrock'){
          g.fillStyle='#140f1945';g.fillRect(x,y+rh-1,rw,1);
          for(var c=r.x;c<r.x+r.n;c++){
            var offset=tileHash01(r.d,c,30);
            g.fillStyle=colors[key]?'#170f1940':'#fff0bd';
            g.fillRect(X(c+.12+.26*offset),Y(r.d+.25+.38*offset),Math.ceil(z*.35),Math.ceil(z*.16));
          }
        }
      }
    }
    if(top<18&&bottom>0)surfacePonds.forEach(function(lake){
      // Draw the basin outline even if the player has drained the lake.
      for(var c=lake.cL;c<=lake.cR;c++){
        var base=Y(rainLakeDepth(lake,c)),dw=X(c+1)-X(c);
        g.fillStyle='#456678';g.fillRect(X(c),horizon,dw,base-horizon);
        if(!lake.rainFed||lake.rainCount||lake.filled){
          g.fillStyle='#488cc5';g.fillRect(X(c),horizon,dw,base-horizon);
          g.fillStyle='#92e6f2';g.fillRect(X(c),horizon,dw,Math.max(1,z*.23));
        }
      }
    });
    g.restore();

    // Keep the rulers and pins at reading size, independent of magnification.
    if(!mini){
      var ticks=[1,2,5,10,20,50,100,200,400,600];
      var step=ticks.find(function(n){return n*z>=48;})||600;
      g.font='12px "Commit Mono",monospace';g.textBaseline='middle';
      var startX=Math.max(0,X(0)),endX=Math.min(w,X(COLS));
      for(var d=Math.max(0,Math.ceil(top/step)*step);d<=Math.min(bottom,1200);d+=step){
        y=Y(d);
        if(y<9||y>h-12)continue;
        hollowLine(g,startX,y+.5,endX,y+.5,'#d4e1d420',1);
        var edge=startX>65?startX-3:55;
        if(y>h-44&&edge<step*z+84)continue;
        g.fillStyle='#0c171ed9';g.fillRect(edge-54,y-9,54,18);
        g.textAlign='right';g.fillStyle='#ccdcd4';g.fillText(d+' m',edge-5,y+1);
      }
      if(startX>155){
        var names=['Topsoil','Subsoil','Deep crust','Permafrost','Magma','Mantle','Coquina','Glacier','Starfall'];
        g.textAlign='left';g.fillStyle='#a1b9b6';
        for(i=0;i<layers.length;i++){
          layer=layers[i];
          y=Y((layer.minDepth+layer.maxDepth)/2);
          if(y>12&&y<h-12&&(layer.maxDepth-layer.minDepth)*z>19)g.fillText(names[i],endX+14,y);
        }
      }
      var length=step;
      g.fillStyle='#101b22e8';g.fillRect(10,h-35,length*z+18,29);
      g.fillStyle='#d7e6da';g.textAlign='center';g.fillText(length+' m',19+length*z*.5,h-25);
      g.fillRect(19,h-14,length*z,1);g.fillRect(19,h-18,1,5);g.fillRect(18+length*z,h-18,1,5);
    }
    var rigX=X((player.x+PLAYER_W/2)/TILE),rigY=Y((player.y+PLAYER_H/2)/TILE-SKY_ROWS);
    var occupied=[],radius=mini?5:9;
    function pin(c,d,label,ink,above){
      var px=X(c+.5),py=Y(d);
      if(px<0||py<0||px>w||py>h)return;
      var size=mini?3:5;
      if(!above){
        hollowDisk(g,px,py,size+1,'#101c23');
        hollowPoly(g,[px-size,py,px,py-size,px+size,py,px,py+size],ink);
      }
      if(mini)return;
      g.font='bold 12px "Commit Mono",monospace';
      var half=Math.ceil(g.measureText(label).width/2)+8;
      var lx=Math.min(w-half-4,Math.max(half+4,px));
      var ly=above?Math.max(14,py-16-Math.min(10*z,horizon-30)):py<40?py+21:py-21;
      if(above&&z<1.5){
        ly=14;
        if(c!==DECK_CENTER_COL)lx=px+(c<DECK_CENTER_COL?-1:1)*Math.max(0,half+31-Math.abs(w/2-px));
      }
      if(Math.abs(lx-rigX)<half+radius&&Math.abs(ly-rigY)<radius+12)ly=py+26;
      if(lx<half||lx>w-half||ly>h-12||occupied.some(function(a){return Math.abs(a.x-lx)<a.hw+half+4&&Math.abs(a.y-ly)<25;}))return;
      occupied.push({x:lx,y:ly,hw:half});
      if(above)hollowLine(g,lx,ly+11,px,py-Math.min(3*z,py-ly-12),'#e4efe3a6',1);
      g.fillStyle='#102027ed';g.beginPath();g.roundRect(lx-half,ly-11,half*2,22,4);g.fill();
      g.fillStyle=ink;g.textAlign='center';g.fillText(label,lx,ly+1);
    }
    if(!mini&&horizon>=30&&horizon<=h+4){
      if(z>=5.7){
        pin(stationCenterCol(),0,'Store','#ffe2aa',true);
        pin(sluiceFootingLeft()+5,0,'Sluice','#e9f2df',true);
        pin(pumpPadRect().x/TILE+.5,0,'Fuel','#ffe2aa',true);
        if(ENABLE_BATH&&banyaX>=0)pin(banyaX/TILE+2,0,'Baths','#e9f2df',true);
      }else pin(DECK_CENTER_COL,0,'Town','#ffe2aa',true);
      pin(93,0,'West ridge','#91dafa',true);pin(550,0,'East grove','#ffbd76',true);
    }
    var routes=mini?valley.sites:m.routes;
    routes.forEach(function(s){if(!mini||valley.found[s.key])pin(s.x,s.d,s.label,s.color);});
    if(mini&&m.anchor)pin(m.anchor.x,m.anchor.d,'','#fab364');
    if(mini&&m.line)pin(m.line.x,m.line.d,'','#ffe19a');
    hollowsSites.forEach(function(s){if(s.visited)pin(s.c,s.depth-2,s.name,s.pal[2]);});
    if(seamComplete)pin(DECK_CENTER_COL,398,'The Break','#e3bbff');
    if(rigX>=0&&rigX<=w&&rigY>=0&&rigY<=h){
      hollowDisk(g,rigX,rigY,radius+2,'#101c23');
      hollowDisk(g,rigX,rigY,radius,'#ffca64');
      hollowDisk(g,rigX,rigY,radius*.72,'#17242a');
      hollowDisk(g,rigX,rigY,radius*.42,'#fff2bb');
    }
  }
