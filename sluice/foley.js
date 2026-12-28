// Procedural effects. Audio nodes are created on the first user gesture.
function makeSluiceAudio() {
  let ac, output, bus, noise, motor, gravel, thrust, hiss, stream, foam, rig, air;
  let muted = false, unavailable = false;
  const last = Object.create(null);
  const spacing = {gate:.09, rock:.062, free:.05, gold:.043, splash:.11,
    win:.8, reset:.25, click:.04, empty:.38, pickup:.18};
  const random = Math.random, tau = 2*Math.PI;
  const clamp = (v,min=0) => Math.max(min,Math.min(1,Number(v)||0));
  const pending = new WeakMap();
  function target(param, v, s=.045) {
    if (pending.get(param)===v) return;
    pending.set(param,v);
    param.setTargetAtTime(v,ac.currentTime,s);
  }
  function link(node, dest) { node.connect(dest); return node; }
  function gain(dest, v=0) {
    const n=link(ac.createGain(),dest);
    n.gain.value=v;
    return n;
  }
  function panNode(dest, p) {
    if (!ac.createStereoPanner) return dest;
    const n=link(ac.createStereoPanner(),dest);
    n.pan.value=clamp(p,-1);
    return n;
  }
  function filter(dest, kind, hz, q) {
    const n=link(ac.createBiquadFilter(),dest);
    n.type=kind;
    n.frequency.value=hz;
    n.Q.value=q;
    return n;
  }
  function loop(dest, buffer, type, hz, q, offset=0) {
    const amp=gain(dest), tone=filter(amp,type,hz,q);
    const src=link(ac.createBufferSource(),tone);
    src.buffer=buffer;
    src.loop=true;
    src.start(0,offset);
    return {level:amp.gain,rate:src.playbackRate,hz:tone.frequency};
  }
  function volume() {
    if (output) target(output.gain,muted || document.hidden ? 0 : .82,.012);
  }
  function init() {
    const Ctx=window.AudioContext || window.webkitAudioContext;
    ac=new Ctx({latencyHint:'interactive'});
    output=gain(ac.destination);
    const comp=link(ac.createDynamicsCompressor(),output);
    comp.threshold.value=-16;
    comp.knee.value=10;
    comp.ratio.value=4;
    comp.attack.value=.004;
    comp.release.value=.12;
    bus=filter(comp,'highpass',38,.7);
    rig=panNode(bus,0);

    // Short, seamless buffers. Unequal exhaust strokes keep the engine loping.
    const rate=24000, sample=seconds=>ac.createBuffer(1,seconds*rate,rate);
    noise=sample(3);
    const diesel=sample(1), spray=sample(3);
    const n=noise.getChannelData(0), d=diesel.getChannelData(0), w=spray.getChannelData(0);
    for (let i=0;i<n.length;i++) n[i]=random()*2-1;
    for (let i=0;i<d.length;i++) {
      const cycle=24*i/rate, j=Math.floor(cycle), f=cycle-j;
      const env=Math.sin(Math.PI*Math.min(1,f*12))*Math.exp(-3.6*f)*(j%3 ? .72 : 1);
      d[i]=env*(.7*Math.sin(tau*(3.4*f-.65*f*f))+.21*Math.sin(tau*7.2*f)+.33*n[i])
        +.085*Math.sin(tau*120*i/rate+.24*Math.sin(tau*7*i/rate));
    }
    // Tiny packets of rising, damped pressure around bubbles in the spill.
    for (let k=0;k<540;k++) {
      const pos=Math.floor(random()*w.length), hz=385+random()**2*2700, a=.06+random()*.23;
      for(let i=0;i<1120;i++) {
        const t=i/rate;
        w[(pos+i)%w.length]+=a*Math.min(t*600,1)*Math.exp(-115*t)*Math.sin(tau*hz*t*(1+3*t));
      }
    }
    motor=loop(rig,diesel,'lowpass',1160,.6);
    gravel=loop(rig,noise,'bandpass',1050,1.5,.13);
    thrust=loop(rig,noise,'lowpass',410,.78,.79);
    hiss=loop(rig,noise,'bandpass',2150,.85,1.37);
    stream=loop(panNode(bus,-.18),noise,'lowpass',1740,.73,1.94);
    foam=loop(panNode(bus,.16),spray,'lowpass',3500,.7);
    air=loop(bus,noise,'bandpass',435,.9,2.18);
    air.level.value=.029;
    document.addEventListener('visibilitychange',volume);
    volume();
  }
  function unlock() {
    if (unavailable || muted) return;
    if (!ac) {
      try { init(); }
      catch (_) { unavailable=true; return; }
    }
    if (ac.state!=='running') {
      try { ac.resume().catch(()=>{}); } catch (_) { /* Interrupted context */ }
    }
  }
  function setMuted(value) {
    muted=!!value;
    volume();
  }
  function tick(dt,cut,jet,water,wet,pan) {
    if(!air || unavailable || muted || document.hidden) return;
    cut=clamp(cut); jet=clamp(jet); water=clamp(water);
    if (rig.pan) target(rig.pan,clamp(pan,-1)*.68);
    target(motor.rate,.78+.42*cut+.13*jet,.095);
    target(motor.level,.27*cut+.025*jet);
    target(gravel.level,cut*(wet ? .06 : .11),.028);
    target(gravel.hz,wet?475:850+cut*600);
    target(thrust.level,.19*jet);
    target(thrust.hz,310+415*jet);
    target(hiss.level,jet*(wet ? .012 : .037));
    target(stream.level,.062*Math.sqrt(water));
    target(stream.hz,920+water*1660,.11);
    target(foam.level,.15*water+(wet ? .06 : 0));
    target(air.level,wet ? .006 : .029,.15);
  }
  function event(name,pan=0,amount=1) {
    if (!air || muted || unavailable || document.hidden || !Object.hasOwn(spacing,name)) return;
    const now=ac.currentTime;
    if(now-last[name]<spacing[name]) return;
    last[name]=now;
    const dest=panNode(bus,.72*clamp(pan,-1));
    const strength=clamp(amount), pitch=.95+.1*random();
    // Each impact has an independent envelope. The source disconnects when it ends.
    function hit(hz,end,vol,duration,delay=0,kind='sine',q=.85) {
      const time=now+delay, finish=time+duration;
      const amp=gain(dest), level=amp.gain;
      level.setValueAtTime(0,time);
      level.linearRampToValueAtTime(vol*strength,time+.002);
      level.exponentialRampToValueAtTime(.00001,finish);
      const burst=kind==='noise';
      const bp=burst && filter(amp,'bandpass',hz,q);
      const src=link(burst?ac.createBufferSource():ac.createOscillator(),bp||amp);
      if (burst) src.buffer=noise;
      else src.type=kind;
      const f=(bp||src).frequency;
      f.setValueAtTime(hz*pitch,time);
      f.exponentialRampToValueAtTime(end*pitch,finish);
      if(burst) src.start(time,random()*2);
      else src.start(time);
      src.stop(finish+.005);
    }
    const grit=(f,v,d,t=0)=>hit(f,.62*f,v,d,t,'noise',1.2);
    function coin(t,a) {
      const f=1360+random()*390;
      hit(f,f*.99,.095*a,.31,t);
      hit(f*2.43,f*2.4,.038*a,.15,t);
      hit(485,165,.095*a,.072,t,'triangle');
      grit(4900,.105*a,.047,t);
      hit(f*.79,f*.78,.045*a,.14,t+.054);
    }
    switch(name) {
      case 'gate': case 'reset':
        hit(175,53,.27,.2);
        grit(620,.32,.18);
        for(let i=0;i<4;i++) grit(1920+i*250,.115,.048,.026+i*.026);
        hit(325,269,.075,.2,.114,'triangle');
        break;
      case 'rock':
        grit(1700+random()*1850,.14,.075);
        hit(390+random()*155,131,.079,.066,0,'triangle');
        grit(960,.12,.07,.024);
        break;
      case 'free':
        grit(1300,.31,.115);
        hit(740,680,.115,.16,0,'triangle');
        hit(2210,2160,.041,.24,.016);
        break;
      case 'gold': coin(0,1.12); break;
      case 'splash':
        hit(610,2300,.24,.4,0,'noise',.65);
        for(let i=0;i<5;i++) hit(235+random()*580,1250+random()*1100,.04,.074,.025*i);
        break;
      case 'win':
        hit(166,63,.22,.35); grit(640,.26,.35);
        for(let i=0;i<11;i++) coin(.04+i*.044+random()*.04,.4+random()*.33);
        hit(422,392,.104,.6,.48,'triangle');
        break;
      case 'click': grit(2800,.13,.046); hit(475,214,.095,.06,0,'triangle'); break;
      case 'empty':
        hit(135,67,.16,.21,0,'triangle');
        hit(160,70,.12,.19,.113,'triangle'); grit(640,.2,.1,.12);
        break;
      case 'pickup':
        hit(515,1250,.215,.3,0,'noise',.55);
        hit(185,389,.14,.22,0,'triangle');
        hit(620,390,.08,.15,.13); grit(3600,.12,.067,.13);
        break;
    }
  }
  return {unlock,setMuted,tick,event};
}
