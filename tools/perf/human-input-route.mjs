// Uneven control gestures through the real keyboard handler. No pose, velocity,
// camera, fuel, collision, or world writes during the route.
export async function humanInputRoute(send,seconds,kind='surface'){
  if(kind==='town')return townFlightRoute(send,seconds);
  if(kind==='flyover')return flyoverRoute(send,seconds);
  const gestures=kind==='mine'?[
    [2.8,['ArrowRight']],[.9,['ArrowDown']],[.58,['ArrowUp']],
    [1.5,['ArrowLeft','ArrowUp']],[1.65,['ArrowLeft']],[.85,['ArrowDown']],
    [.75,['ArrowUp']],[1.1,['ArrowRight','ArrowUp']],[1.55,['ArrowRight']],[.32,[]]
  ]:kind==='slimes'?[
    [.8,['ArrowRight']],[.12,['ArrowRight','ArrowUp']],[.55,['ArrowRight']],
    [.23,[]],[.46,['ArrowLeft']],[.9,['ArrowRight']],[.23,['ArrowLeft']],
    [.14,['ArrowUp']],[.47,['ArrowRight']],[.41,[]],[1.1,['ArrowLeft']],
    [.16,['ArrowLeft','ArrowUp']],[.72,['ArrowLeft']],[.31,[]],
    [.38,['ArrowRight']],[.61,['ArrowLeft']],[.18,['ArrowUp']],
    [.95,['ArrowRight']],[.26,[]],[.44,['ArrowLeft']],[.83,['ArrowRight']]
  ]:[
    [1.3,['ArrowRight']],[.75,['ArrowRight','ArrowUp']],[.28,['ArrowRight']],
    [.42,['ArrowRight','ArrowUp']],[.65,[]],[.31,['ArrowLeft']],
    [1.4,['ArrowRight','ArrowUp']],[.53,['ArrowRight']],[.9,[]],
    [2.1,['ArrowRight']],[.8,['ArrowUp']],[.38,['ArrowLeft','ArrowUp']],
    [1.6,['ArrowRight','ArrowUp']],[1.15,['ArrowRight']],[1.2,[]],
    [1.9,['ArrowDown']],[.4,['ArrowRight']],[1.3,['ArrowDown']],
    [1.7,['ArrowUp']],[.45,[]],[1.1,['ArrowUp','ArrowRight']],
    [.7,['ArrowLeft']],[.55,['ArrowLeft','ArrowUp']],[1.35,['ArrowLeft']],
    [1.6,['ArrowLeft','ArrowUp']],[.3,[]],[.85,['ArrowRight']],
    [1.4,['ArrowLeft']],[.6,['ArrowLeft','ArrowUp']],[.4,['ArrowLeft']],
    [.9,[]],[1.7,['ArrowDown']],[1.3,['ArrowUp']],[.22,[]],
    [1.25,['ArrowLeft','ArrowUp']],[.62,['ArrowLeft']],[.48,['ArrowRight']],
    [1.4,['ArrowLeft','ArrowUp']],[1.1,[]],[1.8,['ArrowLeft']],
    [.6,['ArrowUp']],[.25,[]],[1.2,['ArrowUp','ArrowRight']],
    [.8,['ArrowRight']],[.47,['ArrowUp','ArrowRight']],[1.3,[]]
  ];
  const virtual={ArrowLeft:37,ArrowRight:39,ArrowUp:38,ArrowDown:40};
  const started=performance.now(),log=[];let held=new Set(),index=0;
  async function set(next){
    for(const key of held)if(!next.has(key))await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:virtual[key]});
    for(const key of next)if(!held.has(key))await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code:key,windowsVirtualKeyCode:virtual[key]});
    held=next;
  }
  try{
    while(performance.now()-started<seconds*1000){
      const [duration,keys]=gestures[index++%gestures.length];
      const next=new Set(keys);
      if(kind==='slimes'){
        // Turn back after observing the rig approach a pen edge, as a player
        // would. Keep the irregular gesture timing and real collision response.
        const state=await send('Runtime.evaluate',{expression:'__audit.inputBounds()',returnByValue:true});
        const {x,left,right}=state.result.value;
        if(x<left){next.delete('ArrowLeft');next.add('ArrowRight');}
        else if(x>right){next.delete('ArrowRight');next.add('ArrowLeft');}
      }
      await set(next);log.push({atMs:performance.now()-started,keys:[...next]});
      await new Promise(r=>setTimeout(r,Math.max(0,Math.min(duration*1000,seconds*1000-(performance.now()-started)))));
    }
  }finally{await set(new Set());}
  return log;
}

// Follow a low flight corridor with real keys. Abort if fuel or hull runs out
// so a death screen or stranded rig cannot inflate the measured callback rate.
async function townFlightRoute(send,seconds){
  const virtual={ArrowLeft:37,ArrowRight:39,ArrowUp:38};
  const started=performance.now(),log=[];let held=new Set(),heading='ArrowRight';
  async function set(next){
    for(const key of held)if(!next.has(key))await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:virtual[key]});
    for(const key of next)if(!held.has(key))await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code:key,windowsVirtualKeyCode:virtual[key]});
    held=next;
  }
  try{
    while(performance.now()-started<seconds*1000){
      const s=(await send('Runtime.evaluate',{expression:'__audit.flyState()',returnByValue:true})).result.value;
      if(!(s.hull>0&&s.fuel>0))throw Error('Town flight stopped: hull or fuel exhausted');
      if(s.x>s.right)heading='ArrowLeft';else if(s.x<s.left)heading='ArrowRight';
      const keys=[heading];if(s.altitude-s.vy*.3<95)keys.push('ArrowUp');
      await set(new Set(keys));
      log.push({atMs:performance.now()-started,keys,x:s.x,altitude:s.altitude});
      await new Promise(r=>setTimeout(r,Math.max(0,Math.min(80,seconds*1000-(performance.now()-started)))));
    }
  }finally{await set(new Set());}
  return log;
}

// Flying the way a player crosses town: climbs of uneven length, glides, drops,
// short hops and the odd backtrack between the slime pen and the far end of the
// station deck. Each gesture reads the rig's position (__audit.flyState) to pick
// its heading and to stop climbing above a ceiling. Only keys are sent.
async function flyoverRoute(send,seconds){
  const steps=[
    [1.1,'climb'],[.6,'glide'],[.35,'drop'],[.9,'climb'],[1.4,'glide'],[.5,'hop'],[.8,'drop'],
    [2.2,'climb'],[.7,'glide'],[1.2,'drop'],[.45,'hop'],[.3,'glide'],[1.6,'rise'],[.9,'glide'],
    [1.5,'drop'],[.6,'climb'],[.25,'drop'],[.55,'climb'],[1.8,'glide'],[.4,'reverse'],[1.3,'climb'],
    [2.6,'drop'],[.7,'hop'],[1.1,'glide'],[2.4,'climb'],[.5,'glide'],[1.9,'drop'],[.35,'hop'],
    [.9,'climb'],[1.2,'glide'],[.6,'drop'],[1.7,'rise'],[.8,'glide'],[1.4,'drop'],[.5,'hop'],
    [1,'climb'],[2,'glide'],[1.6,'drop']
  ];
  const virtual={ArrowLeft:37,ArrowRight:39,ArrowUp:38,ArrowDown:40};
  const started=performance.now(),log=[];let held=new Set(),index=0,heading='ArrowRight';
  async function set(next){
    for(const key of held)if(!next.has(key))await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:virtual[key]});
    for(const key of next)if(!held.has(key))await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key,code:key,windowsVirtualKeyCode:virtual[key]});
    held=next;
  }
  try{
    while(performance.now()-started<seconds*1000){
      const [duration,action]=steps[index++%steps.length];
      const s=(await send('Runtime.evaluate',{expression:'__audit.flyState()',returnByValue:true})).result.value;
      if(s.x>s.right)heading='ArrowLeft';else if(s.x<s.left)heading='ArrowRight';
      const back=heading==='ArrowRight'?'ArrowLeft':'ArrowRight',high=s.altitude>s.ceiling;
      const keys=action==='climb'?(high?[heading]:['ArrowUp',heading]):action==='rise'?(high?[]:['ArrowUp']):
        action==='glide'?[heading]:action==='hop'?['ArrowUp',heading]:action==='reverse'?[back]:[];
      const next=new Set(keys);
      await set(next);
      log.push({atMs:performance.now()-started,action,keys:[...next],x:Math.round(s.x),altitude:Math.round(s.altitude)});
      await new Promise(r=>setTimeout(r,Math.max(0,Math.min(duration*1000,seconds*1000-(performance.now()-started)))));
    }
  }finally{await set(new Set());}
  return log;
}
