  // Only the curved back of the shell has value. The dark underside flashes
  // polished copper as the plate rolls about its long axis on the way in.
  function watchDrawPlate(p,t){
    var roll=Math.cos(p.a*1.23);
    ctx.scale(1,.36+.64*Math.abs(roll));
    watchPlate('M-7 1Q-5 -4 2 -4L6 -2L7 1L4 3L-4 3Z',roll<0?'#723821':'#b85d28','#251716',1.3);
    watchPlate('M-7 1Q-5 -4 2 -4L6 -2L1 -2Q-2 -2 -7 1Z','#ffdf94');
    watchPlate('M-6 1Q-1 -2 6 -.5L4 1L-5 2Z',roll<0?'#b87441':'#f2ad53');
    watchPlate('M-3 .2L-2 2M0 -.4L1 2M3 -.6L4 1.5',null,'#582e20',.78);
    if(t>.12&&t<.36){
      var k=Math.sin((t-.12)*Math.PI/.24);
      ctx.translate(2,-3);ctx.scale(k,k);
      watchPlate('M-3.8 0L-.8 -.8L0 -4.3L.7 -.8L4 0L.7 .65L0 4.3L-.7 .65Z','#fff9c5');
    }
  }

  function watchDrawBreak(f){
    var age=f.age,t=age-f.split,press=Math.min(1,age/f.split);
    var g=ctx;
    g.save();g.globalAlpha=1;
    if(t<0){
      g.save();g.translate(f.x,f.y);
      // Pinch along the cutter axis, even when striking upwards into a roof.
      var theta=Math.atan2(f.ay,f.ax);
      if(!f.quiet){
        if(f.drill){
          g.translate(f.ax*press*3,f.ay*press*3);
          g.rotate(theta);g.scale(1-.36*press,1+.17*press);g.rotate(-theta);
        }else{
          g.translate(f.nx*5*press,f.ny*5*press);
          g.rotate(press*Math.PI*f.dir);
        }
      }
      g.rotate(f.angle);g.scale(WATCH_ROACH_SCALE,WATCH_ROACH_SCALE*f.dir);
      watchRoach(f.time+age,f.phase,0,0,f.drill&&!f.dim?1-press*.7:0,true,press);
      if(f.drill){
        g.translate(0,4);
        watchPlate('M-8 -2L-3 -1L-4 1L-1 2L1 5M-4 1L2 0L4 -3',null,f.dim?'#b37c4b':'#ffebac',1.1);
      }
      g.restore();
    }

    // The short fan of sparks starts on the drum's contact side.
    if(f.drill&&!f.dim&&f.wet<.55&&age<.155){
      var z=age/.155,k=Math.sin(z*Math.PI);
      g.save();g.translate(f.x-6*f.ax,f.y-6*f.ay);
      g.rotate(Math.atan2(f.ay,f.ax));g.scale(.4+.84*k,.4+k);
      g.globalAlpha=k;
      watchPlate('M-2 3L-3 -6L0 -3L4 -11L2 -3L12 -8L3 0L6 3L1 2L.5 6Z','#ec722c');
      watchPlate('M-1 4L-1.8 -4L.6 -1L2 -6L1 -1L8 -4L2 .6L3 2L0 1Z','#fff3ad');
      g.restore();
    }
    if(t>=0){
      for(var i=f.parts.length-1;i>=0;i--){
        var p=f.parts[i],q=t/p.life;
        if(q>=1)continue;
        if(!i&&f.paid)continue;
        g.save();g.globalAlpha=Math.min(1,4*(1-q));
        if(!i){
          var take=f.collect?watchEaseIn(.33,.69,t):0;
          var tx=player.renderX+PLAYER_W/2,ty=player.renderY+PLAYER_H/2;
          g.translate(p.x+(tx-p.x)*take,p.y+(ty-p.y)*take);
          g.rotate(p.a+take*3.1);
          var size=1-.77*take;
          g.scale(size,size);
          watchDrawPlate(p,f.dim?0:t);
        }else if(p.hot){
          var streak=(1-q)*.044;
          watchStroke(g,p.x-p.u*streak,p.y-p.v*streak,p.x,p.y,'#dc6c32',1.45);
          watchStroke(g,p.x-p.u*streak*.66,p.y-p.v*streak*.66,p.x,p.y,'#ffeb99',.84);
        }else{
          g.translate(p.x,p.y);g.rotate(p.a);
          if(i===1){
            // The head shield tumbles away with one limp feeler.
            watchPlate('M2 0Q8 -4 11 0',null,'#36211b',1);
            watchPlate('M-4 -2Q1 -5 4 0L1 2L-4 2Z','#4b2b20','#180f12',1);
            watchPlate('M-3 -2Q0 -4 3 -1L0 -1Z','#c89259');
          }else if(i===2||i===3){
            watchPlate('M-5 1Q-4 -2 2 -3L1 -1L5 1L0 2Z','#75402a','#221514',1.1);
            watchPlate('M-4 0L-2 -2L2 -3L-1 -1Z','#daa16a');
          }else{
            g.scale(p.r,p.r);
            watchPlate('M-1.4 -.2L.3 -1L1.3 .1L.3 1Z',i%3?'#854328':'#e09748','#3c221d',.65);
          }
        }
        g.restore();
      }
    }
    g.restore();
  }
