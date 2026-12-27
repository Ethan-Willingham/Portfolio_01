// The mine is a 6px solid mask. Water moves independently at a fixed time step.
// A pressure direction is cached for cells with a path to the open outlet.
// Local collisions, gravity and neighboring particles determine the actual flow.
function mineWater(solid, onSplash) {
  const W=240,H=140,N=W*H,step=6, max=2250;
  const distance=new Int32Array(N),queue=new Int32Array(N);
  const dx=new Float32Array(N),dy=new Float32Array(N);
  const cols=145, rows=85, head=new Int32Array(cols*rows), next=new Int32Array(max);
  const X=new Float32Array(max),Y=new Float32Array(max),U=new Float32Array(max),V=new Float32Array(max);
  const oldX=new Float32Array(max),oldY=new Float32Array(max);
  const offs=[1,-1,W,-W,W+1,-W+1,W-1,-W-1];
  let n=0, phase=0, feed=0, drained=0, t=0;
  const key=(x,y)=>(x/step|0)+(y/step|0)*W;
  const bucket=(x,y)=>(x/10|0)+(y/10|0)*cols;
  let lift=0;
  const atExit=(x,y)=>x>1080&&y>=595-lift&&y<830-lift;
  function reroute(){
    distance.fill(-1);dx.fill(0);dy.fill(0);
    let last=0;
    for(let y=104-lift/6;y<=122-lift/6;y++){
      const i=y*W+180;
      if(!solid[i]){queue[last++]=i;distance[i]=0}
    }
    for(let j=0;j<last;j++){
      const i=queue[j];
      for(let a=0;a<8;a++){
        const k=i+offs[a];if(solid[k]||distance[k]>=0)continue;
        if(a>=4&&(solid[i+(a<6?1:-1)]||solid[i+(a%2?-W:W)]))continue;
        distance[k]=distance[i]+1;queue[last++]=k;
      }
    }
    for(let j=0;j<last;j++){
      const i=queue[j];
      if(!distance[i]){dx[i]=1;continue}
      let fx=0,fy=0,total=0;
      for(let a=0;a<8;a++){
        const k=i+offs[a];
        if(distance[k]!==distance[i]-1)continue;
        const x=k%W-i%W,y=(k/W|0)-(i/W|0);
        if(a>=4&&(solid[i+x]||solid[i+W*y]))continue;
        const h=a>=4?.69:1;fx+=h*(x+dx[k]*1.4);fy+=h*(y+dy[k]*1.4);total+=h;
      }
      if(total){const length=Math.hypot(fx,fy)||1;dx[i]=fx/length;dy[i]=fy/length}
    }
  }
  // Each particle enters a fixed-size neighborhood list. No per-tick objects.
  function rebuild(){
    head.fill(-1);
    for(let i=0;i<n;i++){
      const b=bucket(X[i],Y[i]);next[i]=head[b];head[b]=i;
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
  function fillPocket(left,top,right,bottom){
    for(let j=0, y=top;y<bottom;j++,y+=5.82){
      for(let x=left+(j%2)*3.34;x<right&&n<max;x+=6.7){
        if(solid[key(x,y)])continue;
        X[n]=x;Y[n]=y;U[n]=V[n]=0;n++;
      }
    }
    rebuild();
  }
  function simulate(dt,gate){
    t+=dt;feed+=gate*dt*264;
    drained*=Math.exp(-3.9*dt);
    while(feed>=1){
      feed--;
      const x=220+(((phase++ * .61803398875)%1)-.5)*Math.max(10,60*gate);
      if(n>=max)continue;
      const k=key(x,281);
      if(solid[k])continue;
      X[n]=x;Y[n]=280+Math.random()*2;
      U[n]=20*(Math.random()-.5);V[n]=100+gate*96;n++;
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
      if(atExit(x,y)||(lift&&x>979&&y>694)||y<269||y>830||x<12||x>1390){
        if(atExit(x,y))drained=Math.min(1,drained+.085);
        n--;X[i]=X[n];Y[i]=Y[n];U[i]=U[n];V[i]=V[n];continue
      }
      let vx=.86*(x-ox)/dt+U[i]*.14,vy=.86*(y-oy)/dt+V[i]*.14;
      const k=key(ox,oy);
      if(solid[key(x,oy)]){
        vx*=-.09;x=ox;
      }
      if(solid[key(x,y)]){
        if(vy>192&&i%3===0)onSplash(x,oy,vx,vy);
        const dir=dx[k]||Math.sign(vx)|| (i%2?1:-1);
        if(vy>0)vx+=Math.min(110,vy*.45)*dir;
        vy*=-.035;y=oy;
      }
      if(solid[key(x,y)]){x=ox;y=oy}
      X[i]=x;Y[i]=y;U[i]=Math.max(-430,Math.min(430,vx));V[i]=Math.max(-420,Math.min(560,vy));
    }
    rebuild();
  }
  // Splat a smooth density field. Its gradient picks out the bright surface.
  const bw=480,bh=280,field=new Float32Array(bw*bh);
  const film=document.createElement('canvas');film.width=bw;film.height=bh;
  const fg=film.getContext('2d'),pix=fg.createImageData(bw,bh),p=pix.data;
  function draw(g){
    if(!n)return;
    field.fill(0);p.fill(0);
    let left=480,right=0,top=280,bottom=0;
    for(let i=0;i<n;i++){
      const x=X[i]/3,y=Y[i]/3,m=x|0,v=y|0;
      if(m<left)left=m;if(m>right)right=m;if(v<top)top=v;if(v>bottom)bottom=v;
      for(let r=v-2;r<=v+3;r++){
        const yy=1-(r-y)*(r-y)*.116;
        for(let c=m-2;c<=m+3;c++){
          const w=yy-(c-x)*(c-x)*.116;
          if(w>0)field[r*bw+c]+=w*w;
        }
      }
    }
    for(let r=top-3;r<=bottom+3;r++)for(let c=left-3;c<=right+3;c++){
      const i=r*bw+c,q=field[i];if(q<.14)continue;
      const j=i*4,edge=field[i+bw]-field[i-bw],spark=edge>.9&&q<1.34;
      let d=Math.min(1,q*.48);const a=Math.max(0,edge*.38);
      p[j]=spark?181:12+a*54;
      p[j+1]=spark?247:183-57*d+55*a;
      p[j+2]=spark?250:207-41*d+22*a;
      p[j+3]=Math.min(245,(q-.10)*1470);
    }
    fg.putImageData(pix,0,0);g.drawImage(film,0,0,1440,840);
    g.save();g.lineCap='round';
    for(let i=0;i<n;i+=3){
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
  function snapshot(){return {n,phase,feed,drained,x:X.slice(0,n),y:Y.slice(0,n),u:U.slice(0,n),v:V.slice(0,n)}}
  function restore(s,raise=0){
    lift=raise;
    n=phase=feed=drained=0;
    if(s){n=s.n;phase=s.phase;feed=s.feed;drained=s.drained;X.set(s.x);Y.set(s.y);U.set(s.u);V.set(s.v)}
    rebuild();reroute();
  }
  head.fill(-1);
  return {simulate,fillPocket,reroute,near,draw,snapshot,restore,get size(){return n},get flow(){return drained},get linked(){return distance[key(220,288)]>=0}};
}
