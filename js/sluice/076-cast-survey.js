  // Probe a hypothetical still waterline from the bottom up, one 4 px
  // stratum at a time. Only count open cells connected BELOW the test line.
  // A gallery with no far wall ends the survey at the last closed stratum.
  // This readout never moves fluid, replaces the particle sim or grants a seal.
  var CAST_GAUGE_W=193, CAST_GAUGE_H=129;
  var castProbeMask=new Uint8Array(CAST_GAUGE_W*CAST_GAUGE_H);
  var castProbeQueue=new Int32Array(CAST_GAUGE_W*CAST_GAUGE_H);
  function castSurvey(x,y) {
    var w=CAST_GAUGE_W, h=CAST_GAUGE_H, mid=w>>1, step=4;
    x=Math.floor(x/step)*step+2; y=Math.floor(y/step)*step+2;
    var cy=y;
    while (liquidWorldSolidAt(x,cy) && cy>y-48) cy-=step;
    if (liquidWorldSolidAt(x,cy)) return null;
    while (cy<y+320 && !liquidWorldSolidAt(x,cy+step)) cy+=step;
    if (cy>=y+320) return null;
    var ox=x-mid*step, oy=cy-64*step, seed=64*w+mid;
    var M=castProbeMask, Q=castProbeQueue, n=0, head=0, rim=64;
    var total=0, sealed=0, shown=0, gaps=[], sides=0, left=mid, right=mid, bottom=64;
    var cellVolume=step*step/(LIQUID_CELL*LIQUID_PDELTA*LIQUID_CELL*LIQUID_PDELTA);
    M.fill(0);
    function mark(j) {
      if (M[j]) return M[j];
      var px=ox+(j%w)*step, py=oy+Math.floor(j/w)*step;
      return M[j]=liquidWorldSolidAt(px,py)?2:1;
    }
    function enqueue(j) {
      M[j]=3; Q[n++]=j;
    }
    function side(j,dx,dy,c,r) {
      var to=j+dx+dy*w;
      if (M[to]===3) return;
      if (mark(to)===1) { if (dy>=0 || r>rim) enqueue(to); return; }
      // Only check an actual wetted face. Metal in the air above a wall
      // cannot mask a missed strip farther down the cut.
      if (dy<0 && r===rim) return;
      var px=ox+step*(c+dx*.5), py=oy+step*(r+dy*.5);
      sides++;
      if (!castMeltLined(px,py,7)) gaps.push(px,py,dx,dy);
    }
    enqueue(seed);
    var edgeL=mid, edgeR=mid, safe=null;
    for (;rim>0;rim--) {
      var oldGaps=gaps.length, oldSides=sides, spanL=w, spanR=-1;
      var prevL=left,prevR=right,prevBottom=bottom,prevN=total;
      if (rim<64) {
        for (var c=edgeL;c<=edgeR;c++) {
          var j=rim*w+c;
          if (M[j+w]===3 && mark(j)===1) enqueue(j);
        }
        if (head===n) break;
      }
      var spills=false;
      while(head<n) {
        var k=Q[head++], r=Math.floor(k/w), col=k%w;
        if (col===0 || col===w-1 || r>=h-1) {spills=true;break;}
        if (r===rim) {spanL=Math.min(spanL,col);spanR=Math.max(spanR,col);}
        left=Math.min(left,col); right=Math.max(right,col);bottom=Math.max(bottom,r);
        side(k,-1,0,col,r);side(k,1,0,col,r);side(k,0,1,col,r);side(k,0,-1,col,r);
      }
      // A deep room may itself be sealed. Measure the excavated trough
      // first where its shoulders open into a much wider gallery.
      if (spills || (total>=32 && spanR-spanL>Math.max(44,(edgeR-edgeL)+26))) {
        gaps.length=oldGaps; sides=oldSides; left=prevL; right=prevR; bottom=prevBottom;
        for (var q=prevN;q<n;q++) M[Q[q]]=1;
        break;
      }
      edgeL=spanL; edgeR=spanR;
      total=n; shown=rim;
      if (!gaps.length) {
        sealed=n; safe={x:ox+step*spanL-2, y:oy+step*rim-2, end:ox+step*spanR+2};
      }
    }
    if (total<12) return null;
    // Leave one sample row of freeboard for the meniscus. The volume is
    // a guide. The actual load remains an integer number of particles.
    if (safe && sealed>128) {
      safe.y+=step;
      sealed=Math.max(0,sealed-Math.round((safe.end-safe.x)/step));
    }
    return {x:x,y:cy,top:oy+shown*step-2,volume:total*cellVolume,capacity:sealed*cellVolume,
      safe:safe,gaps:gaps,percent:Math.floor(100*(sides-gaps.length/4)/Math.max(1,sides)),
      left:ox+left*step-2,right:ox+right*step+2,bottom:oy+bottom*step+2,
      ox:ox,oy:oy,mask:M.slice(), held:[0,0]};
  }
  function castMeasure() {
    var t=castRig, a=castNozzle(), old=t.survey;
    var x=player.x+PLAYER_W/2, y=player.y+PLAYER_H/2;
    // Stay locked on the same sump while tracing its banks. Aiming
    // across the lip should not measure a neighbouring gallery.
    var px=x+a.dx*74;
    if (old && x>old.left-58 && x<old.right+58 && y>old.top-180 && y<old.bottom+25)
      px=old.x;
    var probe=castSurvey(px,y);
    // A rig that drove into the pool can aim through the far wall.
    // An elevated seed then sees the whole gallery. Prefer the trough
    // under the tracks, including when the magnet has just lifted a patch.
    if (!probe || probe.y<y || ((probe.top<y-96 || probe.volume>22000) && probe.y<y+32)) {
      var under=castSurvey(x,y);
      if (under && (!probe || under.y>probe.y)) probe=under;
      if (!probe || probe.y<y+24) {
        var beyond=castSurvey(x+t.side*76,y);
        if (beyond && (!probe || beyond.y>probe.y)) probe=beyond;
      }
    }
    if (probe && (probe.capacity<probe.volume || probe.gaps.length)) {
      // A seed over a shallow shelf can conceal storage in a deeper toe.
      var center=(probe.left+probe.right)/2;
      if (Math.abs(center-probe.x)>5) {
        var deeper=castSurvey(center,probe.top);
        if (deeper && deeper.y>probe.y && (deeper.volume>=probe.volume*.88 ||
            (deeper.left<=x && x<=deeper.right && deeper.top>probe.top))) probe=deeper;
      }
    }
    t.survey=probe;
    if (!probe || !castActive) return;
    for (var i=0; i<liquidCount; i++) {
      if (!castReleased[i]) continue;
      var c=Math.round((liquidX[i]-probe.ox)/4), r=Math.round((liquidY[i]-probe.oy)/4);
      if (c<0 || c>=CAST_GAUGE_W || liquidY[i]<probe.top-2) continue;
      var k=r*CAST_GAUGE_W+c, m=probe.mask;
      if (m[k]===3 || m[k-1]===3 || m[k+1]===3 || m[k+CAST_GAUGE_W]===3 || m[k-CAST_GAUGE_W]===3)
        probe.held[liquidType[i]-3]++;
    }
  }
  function castDrawGuide() {
    if (bathMode || lunarActive || deathSceneCapture || gameOver || !castRig.armed) return;
    var t=castRig, s=t.survey, a=castNozzle();
    ctx.save();
    if (s) {
      if (s.safe) {
        var q=s.safe;
        ctx.strokeStyle='rgba(10,30,27,.8)';ctx.lineWidth=3.6/worldScale;
        ctx.beginPath();ctx.setLineDash([4,3]);ctx.moveTo(q.x,q.y);ctx.lineTo(q.end,q.y);ctx.stroke();
        ctx.strokeStyle='#96ffe1';ctx.lineWidth=1.7/worldScale;ctx.stroke();
        ctx.setLineDash([]);ctx.beginPath();
        ctx.moveTo(q.x,q.y+3);ctx.lineTo(q.x,q.y-3);ctx.moveTo(q.end,q.y+3);ctx.lineTo(q.end,q.y-3);ctx.stroke();
      }
      var g=s.gaps;
      ctx.strokeStyle='rgba(41,19,15,.66)';ctx.lineWidth=3.4/worldScale;ctx.beginPath();
      for (var j=0;j<g.length;j+=4) {
        var x=g[j],y=g[j+1],dx=g[j+2],dy=g[j+3];
        ctx.moveTo(x-dy*1.2-dx,y+dx*1.2-dy);
        ctx.lineTo(x+dy*1.2-dx,y-dx*1.2-dy);
      }
      ctx.stroke();
      ctx.strokeStyle=t.pouring?'rgba(255,126,80,.5)':'#ff9777';
      ctx.lineWidth=1.7/worldScale;ctx.stroke();
    }
    if (t.mode==='recover') {
      var pick=castMagnet();
      ctx.beginPath();ctx.arc(pick.x,pick.y,14,0,Math.PI*2);
      ctx.strokeStyle='#c0ebec';ctx.lineWidth=1/worldScale;ctx.stroke();
    } else if (!t.pouring && castSpoutClear(a)) {
      var px=a.x,py=a.y,vx=a.vx,vy=a.vy;
      ctx.fillStyle=t.mode==='mineral'?liquidCatalog[t.type].color:'#ffdc91';
      for (var i=0;i<130;i++){
        vy+=(t.mode==='mineral'?LIQUID_GRAVITY*LIQUID_TIMESCALE*LIQUID_TIMESCALE:GRAVITY)/120;
        px+=vx/120;py+=vy/120;vx*=.999;vy*=.999;
        if (liquidWorldSolidAt(px,py)) break;
        if (i%4===0) {ctx.beginPath();ctx.arc(px,py,1.25/worldScale,0,Math.PI*2);ctx.fill();}
      }
      if (i<130) {
        ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=1.3/worldScale;
        ctx.beginPath();ctx.arc(px,py,4,0,Math.PI*2);ctx.stroke();
      }
    }
    ctx.restore();
  }
