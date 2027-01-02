  /* A cold casting starts as ordinary beads against the mould. Its first
     lift records their rest coordinates. The same beads still own the iron
     mass, heat, collision rows and art. There is no duplicate item in cargo. */
  var carryBodies=[], carryRack=null, carryGhost=null, carryGrip=null, carryHover=null;
  var carryPending=null, carrySerial=0, carryMessage='', carryMessageTime=0;
  var carryChange=0, carrySaveDelay=0, carryNear=null, carrySeams=[], carryNoteTime=0;
  var carryJointGrid=new Map();
  var CARRY_JOIN=13.8, CARRY_COOL=325;
  function carryReset() {
    carryPicked=carryHoverCache=null;carryScan=0;carryJointGrid.clear();
    carryBodies.length=carrySeams.length=0;carryRack=carryGhost=carryGrip=carryHover=carryPending=carryNear=null;
    carrySerial=carryChange=carrySaveDelay=carryMessageTime=carryNoteTime=0;
  }
  function carryNotice(msg,time) {carryMessage=msg;carryMessageTime=time||2.2;}
  function carryChanged() {carryChange++;carrySaveDelay=.45;}
  function carryOpen(x,y,u,v) {
    var n=Math.ceil(Math.hypot(u-x,v-y));
    for(var k=1;k<n;k++) if (liquidWorldSolidAt(x+(u-x)*k/n,y+(v-y)*k/n,true)) return false;
    return true;
  }
  // Union neighbours touching the same piece. A short seam may bridge
  // the spacing of the wetting layer, but never through a tooth of rock.
  // Only bridge distinct islands, using the shortest available bond.
  function carryCluster(start,allowHot) {
    if (start.body) return {parts:start.body.parts,links:start.body.links,body:start.body};
    var list=[start], seen=new Map([[start,0]]), parent=[0], gaps=[], links=[];
    function root(i) {
      while (i!==parent[i]) {parent[i]=parent[parent[i]]; i=parent[i];}
      return i;
    }
    function unite(a,b) {
      var i=root(a),j=root(b);
      if (i===j) return false;
      if (i>j) parent[i]=j;else parent[j]=i;
      return true;
    }
    var grid=castMelt.fixed,h=CAST_MELT_H, hot=false;
    for (var i=0;i<list.length;i++) {
      var p=list[i];
      hot=hot||p.temp>=CARRY_COOL;
      var L=Math.floor((p.x-CARRY_JOIN)/h),R=Math.floor((p.x+CARRY_JOIN)/h);
      var T=Math.floor((p.y-CARRY_JOIN)/h),B=Math.floor((p.y+CARRY_JOIN)/h);
      for (var r=T;r<=B;r++)for (var c=L;c<=R;c++){
        for (var q=grid.get(c+r*1048576);q;q=q.next) {
          if (q.body || !q.solid || q===p) continue;
          var j=seen.get(q);
          if (j!==undefined && (j<i || root(i)===root(j))) continue;
          var dx=q.x-p.x,dy=q.y-p.y,d=dx*dx+dy*dy;
          if (d>CARRY_JOIN*CARRY_JOIN || !carryOpen(p.x,p.y,q.x,q.y)) continue;
          if (j===undefined) {
            j=list.length; seen.set(q,j);list.push(q);parent.push(j);
          }
          if (d<=9.6) unite(i,j);
          else gaps.push({i:i,j:j,d:d});
        }
      }
    }
    if (hot && !allowHot) return null;
    gaps.sort(function(a,b){return a.d-b.d;});
    for (var k=0;k<gaps.length;k++) {
      var g=gaps[k];
      if (unite(g.i,g.j)) links.push(g.i,g.j);
      if (links.length>=2*(list.length-1)) break;
    }
    return {parts:list,links:links};
  }
  function carryMake(parts,links,angle) {
    var b={id:++carrySerial,parts:parts,links:links,local:[],radius:0,x:0,y:0,vx:0,vy:0,
      angle:angle||0,omega:0,sleep:true,cargoCount:0,stowed:false,fluid:null};
    var i,p;
    for(i=0;i<parts.length;i++){p=parts[i];b.x+=p.x;b.y+=p.y;p.body=b;}
    b.x/=parts.length;b.y/=parts.length;
    var co=Math.cos(b.angle),si=Math.sin(b.angle);
    for(i=0;i<parts.length;i++){
      var dx=parts[i].x-b.x,dy=parts[i].y-b.y;
      b.local.push(co*dx+si*dy,co*dy-si*dx);
      b.radius=Math.max(b.radius,Math.hypot(dx,dy));
    }
    carryBodies.push(b);
    return b;
  }
  function carryProject(b) {
    var co=Math.cos(b.angle),si=Math.sin(b.angle);
    for(var i=0;i<b.parts.length;i++){
      var p=b.parts[i],dx=b.local[i*2],dy=b.local[i*2+1];
      p.x=p.px=b.x+co*dx-si*dy;p.y=p.py=b.y+si*dx+co*dy;
      p.vx=p.vy=0;
    }
  }
  function carryIndex() {
    var m=castMelt;
    m.fixed.clear();
    for(var i=0;i<m.particles.length;i++) {
      var p=m.particles[i];
      if (p.solid && !(p.body && p.body.stowed)) castMeltIndex(m.fixed,p);
    }
    m.revision++;castRebuildTiles();
  }
  function carryWelds() {
    var n=0;carryJointGrid.clear();
    for(var i=0;i<carryBodies.length;i++){
      var b=carryBodies[i];
      if(b.stowed)continue;
      for(var k=0;k<b.links.length;k+=2){
        var p=b.parts[b.links[k]],q=b.parts[b.links[k+1]];
        var length=Math.ceil(Math.hypot(q.x-p.x,q.y-p.y)/2);
        for(var j=1;j<length;j++){
          var v=carrySeams[n]||(carrySeams[n]={solid:true});
          v.x=p.x+(q.x-p.x)*j/length;v.y=p.y+(q.y-p.y)*j/length;v.body=b;n++;
          castMeltIndex(carryJointGrid,v);
        }
      }
    }
    carrySeams.length=n;
    return n;
  }
  function carryOtherSolid(b,x,y,radius) {
    var h=CAST_MELT_H, grid=castMelt.fixed, d2=radius*radius;
    var y0=Math.floor((y-radius)/h),y1=Math.floor((y+radius)/h);
    var x0=Math.floor((x-radius)/h),x1=Math.floor((x+radius)/h);
    for (var r=y0;r<=y1;r++) for (var c=x0;c<=x1;c++) {
      var key=c+r*1048576;
      for (var seam=carryJointGrid.size && carryJointGrid.get(key);seam;seam=seam.next) {
        if (seam.body===b)continue;
        var sx=seam.x-x,sy=seam.y-y;
        if (sx*sx+sy*sy<d2)return seam.body;
      }
      for (var q=grid.get(key);q;q=q.next) {
        if(q.body===b)continue;
        var dx=q.x-x,dy=q.y-y;
        if(dx*dx+dy*dy<d2)return q.body||true;
      }
    }
    return false;
  }
  function carryWake(x,y,radius,except) {
    for (var i=0;i<carryBodies.length;i++) {
      var b=carryBodies[i];
      if (b===except || b.stowed || !b.sleep) continue;
      if (Math.abs(b.x-x)>b.radius+radius+5 || Math.abs(b.y-y)>b.radius+radius+5) continue;
      b.sleep=false;b.lifted=false;
    }
  }
  function carryDig(r,c) {
    if (carryBodies.length) carryWake((c+.5)*TILE,(r+.5)*TILE,TILE*.75,null);
  }
  // Removing part of a cold casting with the magnet returns that piece
  // to the material solver. Its surviving connected fragments can be
  // lifted independently. They cannot retain a hidden second copy.
  function carryBreak(b) {
    if (!b || b.stowed) return;
    if (b.cargoCount) carryFluidSettle(b);
    if (b.cargoCount) return;
    if(carryGrip && carryGrip.body===b) carryGrip=null;
    var index=carryBodies.indexOf(b);
    if (index<0)return;
    carryBodies.splice(index,1);
    for(var i=0;i<b.parts.length;i++) b.parts[i].body=null;
    carryHover=carryNear=null;carryChanged();
  }
  function carrySave() {
    if(!carryBodies.length)return [];
    var indices=new Map();
    for(var k=0;k<castMelt.particles.length;k++)indices.set(castMelt.particles[k],k);
    return carryBodies.map(function(b){
      return {id:b.id,x:b.x,y:b.y,vx:b.vx,vy:b.vy,a:b.angle,w:b.omega,rest:b.sleep,packed:b.stowed,
        ids:b.parts.map(function(p){return indices.get(p);}),links:b.links.slice(),
        local:b.local.slice(),load:carryFluidSave(b)};
    });
  }
  function carryRestore(list) {
    carryReset();
    if (!Array.isArray(list))return;
    var used=new Set();
    list.forEach(function(data) {
      if (!data || !Array.isArray(data.ids) || !data.ids.length || !Array.isArray(data.links) ||
          !Array.isArray(data.local) || data.local.length!==data.ids.length*2 ||
          ![data.x,data.y,data.vx,data.vy,data.a,data.w].every(Number.isFinite) ||
          data.x<0 || data.x>COLS*TILE || data.y < -400*TILE || data.y>TOTAL_ROWS*TILE ||
          data.ids.length>CAST_MELT_MAX || data.links.length%2 || data.links.length>data.ids.length*2) return;
      var parts=[],unique=new Set(),co=Math.cos(data.a),si=Math.sin(data.a);
      for(var i=0;i<data.ids.length;i++) {
        var index=data.ids[i],p=castMelt.particles[index],x=data.local[2*i],y=data.local[2*i+1];
        if (!Number.isInteger(index) || !p || !p.solid || used.has(p) || unique.has(p) ||
            !Number.isFinite(x+y) || Math.abs(p.x-data.x-co*x+si*y)>.1 || Math.abs(p.y-data.y-si*x-co*y)>.1) return;
        parts.push(p);unique.add(p);
      }
      for(var j=0;j<data.links.length;j++) {
        if(!Number.isInteger(data.links[j]) || data.links[j]<0 || data.links[j]>=parts.length)return;
      }
      parts.forEach(function(p){used.add(p);});
      var b=carryMake(parts,data.links.slice(),data.a);
      if (Number.isSafeInteger(data.id) && data.id>=b.id && data.id<1e9) b.id=carrySerial=data.id;
      b.local=data.local.slice();b.x=data.x;b.y=data.y;
      b.vx=Math.max(-600,Math.min(600,data.vx));b.vy=Math.max(-600,Math.min(600,data.vy));
      b.omega=Math.max(-6,Math.min(6,data.w));b.sleep=!!data.rest;b.lifted=!b.sleep;b.stowed=!!data.packed && !carryRack;
      if (b.stowed)carryRack=b;
      carryProject(b);
      carryFluidRestore(b,Array.isArray(data.load)?data.load:[]);
    });
    if(carryBodies.length)carryIndex();
  }
