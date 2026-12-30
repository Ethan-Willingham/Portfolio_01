  // A finishing stroke has three parts. The teeth catch for a moment,
  // separate the wing covers, then spit the recoverable plate back to the cab.
  // Only the visual travels. The reward is already in the checkpoint.
  function watchBreak(e,source,x,y,amount){
    var drill=source==='drill',quiet=combatReduceMotion;
    var d=Math.hypot(e.x-x,e.y-y)||1;
    var nx=e.clinging?e.nx:0,ny=e.clinging?e.ny:-1;
    var ax=drill?(e.x-x)/d:nx,ay=drill?(e.y-y)/d:ny;
    var wet=drill?e.wet||0:1;
    var toe=e.clinging?e.toeOffset||0:0;
    var f={kind:'break',x:e.x+toe*nx,y:e.y+toe*ny,ax:ax,ay:ay,nx:nx,ny:ny,
      dir:e.dir,angle:e.angle,phase:(e.stride||0)*.44+(e.id%9)*.71,
      time:watchRun.time+(e.id%13)*.47,wet:wet,drill:drill,
      quiet:quiet,dim:quiet||!!(window.SluiceOptions&&window.SluiceOptions.lowFlash),
      age:0,life:1.22,left:1.22,split:drill?.082:.29,amount:amount,parts:[]};
    var seed=(e.id*69069+17)>>>0;
    function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;}
    // Pieces inherit the direction of the blow, but the rock deflects
    // the shell upwards on a floor or sideways in a narrow shaft.
    var count=quiet?3:drill?23:5;
    for(var i=0;i<count;i++){
      var plate=i===0,wing=i<4,hot=i>=4&&i<10&&!f.dim&&wet<.55;
      // Stagger the two dark wing tips and the lighter head shield so
      // they shear apart even when the cutter is parallel to the ground.
      var side=(i%2?1:-1)*(8+rand()*(wing?35:96));
      var push=hot?110+rand()*168:rand()*180-20;
      var lift=hot?rand()*183:32+rand()*95;
      if(i===0){push=48;lift=102;side=0;}
      if(i===1){push=24;lift=112;}
      if(i===2){push=142;lift=62;}
      if(i===3){push=89;lift=129;}
      var gain=(quiet?.38:1)*(1-.4*wet);
      var u=(ax*push-ay*side+nx*lift)*gain;
      var v=(ay*push+ax*side+ny*lift-(plate?94:22))*gain;
      var radius=plate?4.2:wing?2.6:hot?.35:.6+rand()*.85;
      f.parts.push({x:e.x-nx*3,y:e.y-ny*3,u:u,v:v,r:radius,
        a:e.angle,spin:(i%2?-1:1)*(9+rand()*14)*gain,hot:hot,
        life:plate?.82:hot?.095+rand()*.135:wing?.72+rand()*.18:.32+rand()*.35});
    }
    if(drill){
      watchRun.kick=quiet?0:.154;
      if(!quiet&&typeof _hapPulse==='function')_hapPulse(.45,.72,68);
      sfxPlay('enemy-hit',{gain:.73,rate:.79,pan:sfxPanAt(e.x)});
    }
    // Leave room for a finishing hit even during a volley of tower sparks.
    if(watchRun.fx.length>=112)watchRun.fx.shift();
    watchRun.fx.push(f);
  }

  function watchBreakStep(f,dt){
    var old=f.age;
    f.age+=dt;
    var t=f.age-f.split;
    if(t<=0)return;
    if(old<f.split&&f.drill)
      sfxPlay('drill-break-stone',{gain:.52-.22*f.wet,rate:1.39,pan:sfxPanAt(f.x)});
    // Clip every fragment against the changing mine, including newly cut
    // gaps. A wet casing sheds most of its momentum on the first bounce.
    var elapsed=Math.min(dt,t),steps=Math.max(1,Math.ceil(elapsed*120));
    var h=elapsed/steps, drag=Math.exp(-h*(.94+3.7*f.wet));
    for(var i=0;i<f.parts.length;i++){
      var p=f.parts[i];
      if(t>p.life)continue;
      for(var j=0;j<steps;j++){
        p.u*=drag;p.v=p.v*drag+(p.hot?280:645-360*f.wet)*h;
        var x=p.x+p.u*h,y=p.y+p.v*h;
        watchSlide(p,p.u*h,p.v*h,p.r);
        if(Math.abs(p.x-x)>.0001){p.u*=-.42;p.spin*=-.63;}
        if(Math.abs(p.y-y)>.0001){
          p.v=Math.abs(p.v)>32?-p.v*(.4-.21*f.wet):0;
          p.u*=.78;p.spin*=.57;
        }
        p.a+=p.spin*h;
      }
    }
    if(!f.paid&&t>=(f.drill?.69:.48)){
      f.paid=true;
      var cx=f.x,cy=f.y;
      if(f.collect){cx=player.x+PLAYER_W/2;cy=player.y+PLAYER_H/2;}
      watchFX('loot',cx,cy-16,0,-18,'#ffe3a1',.96,'+'+f.amount+(f.amount===1?' plate':' plates'));
      sfxPlay('ring-collect',{gain:.32,pan:sfxPanAt(cx),rate:1.15});
    }
    if(f.drill&&!f.paid&&t>=.33){
      var plate=f.parts[0],tx=player.x+PLAYER_W/2,ty=player.y+PLAYER_H/2;
      f.collect=!f.quiet&&Math.hypot(tx-plate.x,ty-plate.y)<128&&watchClear(plate.x,plate.y,tx,ty);
    }
  }
