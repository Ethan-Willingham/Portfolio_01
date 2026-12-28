// The mine is a 6px solid mask. Water moves independently at a fixed time step.
// A pressure direction is cached for cells with a path to either outlet.
// Local collisions, gravity and neighboring particles determine the actual flow.
function mineWater(solid, onSplash) {
  const W=240,H=1260,N=W*H,step=6,max=4608;
  const distance=new Int32Array(N),queue=new Int32Array(N);
  const dx=new Float32Array(N),dy=new Float32Array(N);
  const cols=145,rows=757,head=new Int32Array(cols*rows),next=new Int32Array(max);
  const used=new Int32Array(max);
  const splashAt=new Float32Array(18*95);
  const X=new Float32Array(max),Y=new Float32Array(max),U=new Float32Array(max),V=new Float32Array(max);
  const oldX=new Float32Array(max),oldY=new Float32Array(max);
  const offs=[1,-1,W,-W,W+1,-W+1,W-1,-W-1];
  const sx=[1,-1,0,0,1,1,-1,-1],sy=[0,0,1,-1,1,-1,1,-1];
  let n=0,phase=0,feed=0,drained=0,portableFlow=0;
  let tray=null,visited=0,occupied=0,cursor=0,time=0;
  const key=(x,y)=>(x/step|0)+(y/step|0)*W;
  const bucket=(x,y)=>(x/10|0)+(y/10|0)*cols;
  const atExit=(x,y)=>x>1080&&y>=600&&y<=810;
  const atTray=(x,y)=>tray&&(x-tray.x)**2+(y-tray.y)**2<=36*36;
  function setSluice(point){
    if(tray?.x===point?.x&&tray?.y===point?.y)return;
    tray=point?{x:point.x,y:point.y}:null;
    portableFlow=0;
    reroute();
  }
  distance.fill(-1);
  function reroute(){
    // Reset just the previous connected component, not all nine screens.
    for(let j=0;j<visited;j++){
      const i=queue[j];distance[i]=-1;dx[i]=dy[i]=0;
    }
    visited=0;
    for(let y=100;y<135;y++)for(let x=180;x<W;x++){
      const i=y*W+x;
      if(!solid[i]){queue[visited++]=i;distance[i]=0;dx[i]=1}
    }
    if(tray){
      const cx=Math.floor(tray.x/step),cy=Math.floor(tray.y/step);
      for(let y=Math.max(0,cy-6);y<=Math.min(H-1,cy+6);y++){
        for(let x=Math.max(0,cx-6);x<=Math.min(W-1,cx+6);x++){
          const i=y*W+x,u=tray.x-x*step-3,v=tray.y-y*step-3;
          if(solid[i]||distance[i]>=0||u*u+v*v>36*36)continue;
          queue[visited++]=i;distance[i]=0;
          const d=Math.sqrt(u*u+v*v)||1;
          dx[i]=u/d;dy[i]=v/d;
        }
      }
    }
    // Both trays seed the same breadth-first search. All nearer neighbors
    // have already been processed when a cell's current is calculated.
    for(let j=0;j<visited;j++){
      const i=queue[j],col=i%W,d=distance[i];
      let fx=0,fy=0;
      for(let a=0;a<8;a++){
        const k=i+offs[a],x=sx[a],y=sy[a];
        if(col+x<0||col+x>=W||k<0||k>=N||solid[k])continue;
        if(a>=4&&(solid[i+x]||solid[i+W*y]))continue;
        if(distance[k]<0){distance[k]=d+1;queue[visited++]=k}
        else if(distance[k]===d-1){
          const h=a>=4?.69:1;fx+=h*(x+dx[k]*1.4);fy+=h*(y+dy[k]*1.4);
        }
      }
      if(d){const length=Math.sqrt(fx*fx+fy*fy)||1;dx[i]=fx/length;dy[i]=fy/length}
    }
  }
  // Each particle enters a fixed-size neighborhood list. No per-tick objects.
  function rebuild(){
    for(let j=0;j<occupied;j++)head[used[j]]=-1;
    occupied=0;
    for(let i=0;i<n;i++){
      const b=bucket(X[i],Y[i]);
      if(head[b]===-1)used[occupied++]=b;
      next[i]=head[b];head[b]=i;
    }
  }
  function near(x,y,r=24){
    let vx=0,vy=0,count=0;
    const left=Math.floor((x-r)*.1),right=Math.floor((x+r)*.1);
    for(let b=Math.floor((y-r)*.1)*cols;b<=Math.floor((y+r)*.1)*cols;b+=cols){
      for(let a=left;a<=right;a++){
        for(let i=head[b+a];i>=0;i=next[i]){
          const xx=X[i]-x,yy=Y[i]-y;
          if(xx*xx+yy*yy>r*r)continue;
          vx+=U[i];vy+=V[i];count++;
        }
      }
    }
    const k=key(x,y);
    return {count,u:vx/(count||1),v:vy/(count||1),dx:dx[k],dy:dy[k],distance:distance[k]};
  }
  // Share a fixed particle budget across the whole mine. At capacity sample
  // a rotating group, favoring still water in pockets with no drain.
  function slot(){
    if(n<max)return n++;
    let best=0,lowest=Infinity;
    for(let j=0;j<19;j++){
      const i=cursor;
      cursor=(cursor+1)%max;
      const cost=U[i]*U[i]+V[i]*V[i]+(distance[key(X[i],Y[i])]>=0?1200:0);
      if(cost<lowest){best=i;lowest=cost}
    }
    return best;
  }
  function fillPocket(left,top,right,bottom){
    for(let j=0, y=top;y<bottom;j++,y+=5.82){
      for(let x=left+(j%2)*3.34;x<right;x+=6.7){
        if(solid[key(x,y)])continue;
        const i=slot();
        X[i]=x;Y[i]=y;U[i]=V[i]=0;
      }
    }
    rebuild();
  }
  function simulate(dt,gate){
    time+=dt;
    // Gradually thin a very long falling stream before reaching capacity.
    feed+=gate*dt*Math.min(264,105+(max-n)*.08);
    const fade=Math.exp(-3.9*dt);
    drained*=fade;portableFlow*=fade;
    while(feed>=1){
      feed--;
      const x=220+(((phase++ * .61803398875)%1)-.5)*Math.max(10,60*gate);
      const k=key(x,281);
      if(solid[k])continue;
      // Stop compressing a flooded inlet until the player digs a way out.
      let count=0;
      const b=bucket(x,285);
      for(let row=b-cols;row<=b+cols;row+=cols)for(let u=row-1;u<=row+1;u++){
        for(let i=head[u];i>=0;i=next[i])count++;
      }
      if(count>=28)continue;
      const i=slot();
      X[i]=x;Y[i]=280+Math.random()*2;
      U[i]=20*(Math.random()-.5);V[i]=100+gate*96;
    }
    for(let i=0;i<n;i++){
      const x=oldX[i]=X[i],y=oldY[i]=Y[i],k=key(x,y);
      const route=distance[k]>=0;
      const drive=route ? (gate>0?420+gate*400:125) : 0;
      U[i]+=(dx[k]*drive-U[i]*1.85)*dt;
      V[i]+=(1260+dy[k]*drive*.5-V[i]*1.32)*dt;
      X[i]+=Math.max(-5,Math.min(5,U[i]*dt));Y[i]+=Math.max(-5,Math.min(5,V[i]*dt));
    }
    rebuild();
    for(let i=0;i<n;i++){
      const b=bucket(X[i],Y[i]);
      for(let row=b-cols;row<=b+cols;row+=cols)for(let u=row-1;u<=row+1;u++){
        for(let j=head[u];j>i;j=next[j]){
          const x=X[j]-X[i],y=Y[j]-Y[i],d2=x*x+y*y;
          if(d2>=81||d2<.00001)continue;
          const d=Math.sqrt(d2);
          const f=(6.65-d)*(d<6.65?.443:.008)/d;
          X[i]-=x*f;Y[i]-=y*f;X[j]+=x*f;Y[j]+=y*f;
          const du=(U[j]-U[i])*.031,dv=(V[j]-V[i])*.031;
          U[i]+=du;V[i]+=dv;U[j]-=du;V[j]-=dv;
        }
      }
    }
    for(let i=n-1;i>=0;i--){
      let x=X[i],y=Y[i],ox=oldX[i],oy=oldY[i];
      const upper=atExit(x,y),lower=atTray(x,y);
      if(upper||lower||y<269||y>H*step-10||x<12||x>W*step-12){
        if(upper)drained=Math.min(1,drained+.085);
        else if(lower)portableFlow=Math.min(1,portableFlow+.085);
        n--;X[i]=X[n];Y[i]=Y[n];U[i]=U[n];V[i]=V[n];continue
      }
      let vx=.86*(x-ox)/dt+U[i]*.14,vy=.86*(y-oy)/dt+V[i]*.14;
      const k=key(ox,oy);
      if(solid[key(x,oy)]){
        vx*=-.09;x=ox;
      }
      if(solid[key(x,y)]){
        // Coalesce nearby impacts, especially along the floor of a full pool.
        if(vy>192&&i%3===0){
          const zone=(x/80|0)+(oy/80|0)*18;
          if(time>splashAt[zone]){splashAt[zone]=time+.095;onSplash(x,oy,vx,vy)}
        }
        const dir=dx[k]||Math.sign(vx)|| (i%2?1:-1);
        if(vy>0)vx+=Math.min(110,vy*.45)*dir;
        vy*=-.035;y=oy;
      }
      if(solid[key(x,y)]){x=ox;y=oy}
      X[i]=x;Y[i]=y;U[i]=Math.max(-430,Math.min(430,vx));V[i]=Math.max(-420,Math.min(560,vy));
    }
    rebuild();
  }
  // Splat only the view plus a few rows for the bright surface gradient.
  // Anchor the texture to world pixels so it doesn't shimmer when panning.
  const bw=480,bh=288,field=new Float32Array(bw*bh);
  const film=document.createElement('canvas');film.width=bw;film.height=bh;
  const fg=film.getContext('2d'),pix=fg.createImageData(bw,bh),p=pix.data;
  function draw(g,cameraY=0){
    if(!n)return;
    const origin=Math.floor(cameraY/3)-4;
    field.fill(0);p.fill(0);
    let left=bw,right=0,top=bh,bottom=0;
    for(let i=0;i<n;i++){
      const y=Y[i]/3-origin;
      if(y<1||y>=bh-1)continue;
      const x=X[i]/3,m=x|0,v=y|0;
      if(m<left)left=m;if(m>right)right=m;if(v<top)top=v;if(v>bottom)bottom=v;
      for(let r=Math.max(0,v-2);r<=Math.min(bh-1,v+3);r++){
        const yy=1-(r-y)*(r-y)*.116;
        for(let c=m-2;c<=m+3;c++){
          const w=yy-(c-x)*(c-x)*.116;
          if(w>0&&c>=0&&c<bw)field[r*bw+c]+=w*w;
        }
      }
    }
    if(top>bottom)return;
    top=Math.max(1,top-3);bottom=Math.min(bh-2,bottom+3);
    left=Math.max(0,left-3);right=Math.min(bw-1,right+3);
    for(let r=top;r<=bottom;r++)for(let c=left;c<=right;c++){
      const i=r*bw+c,q=field[i];if(q<.14)continue;
      const j=i*4,edge=field[i+bw]-field[i-bw],spark=edge>.9&&q<1.34;
      let d=Math.min(1,q*.48);const a=Math.max(0,edge*.38);
      p[j]=spark?181:12+a*54;
      p[j+1]=spark?247:183-57*d+55*a;
      p[j+2]=spark?250:207-41*d+22*a;
      p[j+3]=Math.min(245,(q-.10)*1470);
    }
    fg.putImageData(pix,0,0);g.drawImage(film,0,origin*3,1440,bh*3);
    g.save();g.lineCap='round';
    for(let i=0;i<n;i+=3){
      if(Y[i]<cameraY-25||Y[i]>cameraY+865)continue;
      const x=X[i],y=Y[i],vx=U[i],vy=V[i],s=Math.abs(vx)+Math.abs(vy);
      if(s<46&&i%12)continue;
      if(vy>200&&i%5===0){
        g.strokeStyle='#ecffffc7';g.lineWidth=2.5;
        g.beginPath();g.moveTo(x,y);g.lineTo(x-vx*.038,y-vy*.039);g.stroke();
        continue;
      }
      g.strokeStyle=(i%4===0?'#e3fffccc':'#40eee993');
      g.lineWidth=i%4===0?1.65:2.2;
      g.beginPath();g.moveTo(x,y);g.lineTo(x-vx*.027-1.4,y-vy*.027);g.stroke();
    }
    g.restore();
  }
  function snapshot(){
    return {n,phase,feed,drained,portableFlow,cursor,x:X.slice(0,n),y:Y.slice(0,n),u:U.slice(0,n),v:V.slice(0,n)};
  }
  function restore(s){
    n=phase=feed=drained=portableFlow=cursor=time=0;
    splashAt.fill(0);
    if(s){
      n=s.n;phase=s.phase;feed=s.feed;drained=s.drained;
      portableFlow=s.portableFlow||0;cursor=s.cursor||0;
      X.set(s.x);Y.set(s.y);U.set(s.u);V.set(s.v);
    }
    rebuild();reroute();
  }
  head.fill(-1);
  return {simulate,fillPocket,reroute,near,setSluice,draw,snapshot,restore,
    get size(){return n},get flow(){return drained},get portableFlow(){return portableFlow},
    get linked(){return distance[key(220,288)]>=0}};
}
