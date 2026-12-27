  /* ---- The bathhouse keeper's book. All purchases and guest identities
     belong to the valley. Leaving the building never resets the workshop. ---- */
  var bathHouse = null, bathDesk = '', bathSpecial = '', bathLanding = false;
  var bathHand = { id:null, target:'', x:0, y:0, vx:0, vy:0, tx:0, ty:0, show:false };
  var bathDefaults = { board:754, raft:1310, bucket:1410, jets:1120, cold:1445, falls:1020, current:1110 };
  var bathStones = {
    salt: ['Salt', 'Guests float higher in briny water.', 'brine', 1],
    amber: ['Amber', 'Slow, syrupy water resists motion.', 'amber', 2],
    amethyst: ['Amethyst', 'Reveal colors under the crust.', 'amethyst', 2],
    quartz: ['Quartz lamps', 'Faceted lamp shades scatter light.', 'amethyst', 3],
    copper: ['Copper coils', 'Transfer heat to the bath faster.', 'copper', 2],
    gold: ['Goldwork', 'Gild the rim and fittings.', 'gold', 4],
    rare: ['Star crystal', 'Reveal a rare luminous coat.', 'diamond', 5]
  };
  var bathGears = {
    board:['Springboard','Press and release, or drop a guest on it.'],
    bucket:['Tip bucket','Pull the cord. Drag the pail along the rail.'],
    raft:['Cedar raft','Drop a guest on it or flip it with the paddle.'],
    jets:['Bubble jets','Drag the nozzle or tap it for a burst.'],
    cold:['Cold plunge','Fill from reserves. Drop in a guest to cool off.'],
    falls:['Cascade','Fill the high pool. Open its gate to spill into the bath.'],
    current:['River pump','Tap the wheel to reverse the current.']
  };
  var bathDockStatus='', bathDockUntil=0, bathBookRefresh=0;
  function bathLimit(v,lo,hi) {return Math.max(lo,Math.min(hi,isFinite(v)?Number(v):lo));}
  function bathHouseInit(saved) {
    var old=saved||{};
    bathHouse={gear:{}, records:{}, bought:{}, enabled:{}, blend:'', ledger:[], hold:!!old.hold, reverse:!!old.reverse,
      legacyThrough:Number.isSafeInteger(old.legacyThrough)?old.legacyThrough:-1};
    Object.keys(bathDefaults).forEach(function(k){
      var f=old.gear && old.gear[k];
      bathHouse.gear[k]={on:f?!!f.on:k==='board'||k==='bucket',x:f && isFinite(f.x)?bathLimit(f.x,730,1600):bathDefaults[k]};
    });
    Object.keys(bathStones).forEach(function(k){
      bathHouse.bought[k]=!!(old.bought && old.bought[k]);
      bathHouse.enabled[k]=bathHouse.bought[k]&&!!(old.enabled&&old.enabled[k]);
    });
    if(['salt','amber','amethyst'].indexOf(old.blend)>=0 && bathHouse.bought[old.blend]) bathHouse.blend=old.blend;
    (old.ledger||[]).slice(-120).forEach(function(id){
      if(!Number.isSafeInteger(id) || id<0 || !old.records || !old.records[id] || bathHouse.records[id]) return;
      var r=old.records[id], copy={};
      Object.keys(r).forEach(function(k){ if(/^[a-zA-Z][a-zA-Z0-9]{0,25}$/.test(k)&&typeof r[k]==='number'&&isFinite(r[k])) copy[k]=r[k]; });
      bathHouse.records[id]=copy;bathHouse.ledger.push(id);
    });
    bathDesk=bathSpecial=bathDockStatus='';bathBookRefresh=0;
    bathHand.id=null; bathHand.show=false; bathHand.target='';
    if(typeof bathLoftReset==='function')bathLoftReset(old.loft);
    if(typeof bathPlayReset==='function')bathPlayReset();
    if(typeof bathBellReset==='function')bathBellReset();
    if(typeof bathPersonReset==='function')bathPersonReset();
    if(typeof bathWeatherReset==='function')bathWeatherReset();
    if(typeof hearthTendCancel==='function')hearthTendCancel();
  }
  function bathHouseSave(){
    if(!bathHouse)return null;
    return Object.assign({},bathHouse,{loft:bathLoftSave()});
  }
  function bathFixture(k){return bathHouse?bathHouse.gear[k]:{on:false,x:bathDefaults[k]};}
  function bathMemory(g){
    if(!bathHouse)bathHouseInit(null);
    var id=g.s.id, book=bathHouse;
    if(!book.records[id]){
      if(book.ledger.length>=120){
        var old=book.ledger.findIndex(function(n){return !bathGuests.some(function(guest){return guest.s.id===n;});});
        if(old>=0)delete book.records[book.ledger.splice(old,1)[0]];
      }
      book.ledger.push(id);
      book.records[id]={visits:0,dives:0,bubbles:0,bond:0,affinity:0,hue:g.s.hue||0};
    }
    return book.records[id];
  }
  function bathRecordVisit(g) {
    var m=bathMemory(g), a=bathHouse.ledger;
    m.visits=(m.visits||0)+1; m.hue=g.s.hue||0;
    var i=a.indexOf(g.s.id);if(i>=0)a.splice(i,1);a.push(g.s.id);
  }
  function bathUpgrade(k) {return !!(bathHouse && bathHouse.enabled[k]);}
  function bathMix() {
    var blend=bathHouse && bathHouse.blend;
    return {density:blend==='salt'?1.24:1,viscosity:blend==='amber'?2.25:1,
      amethyst:blend==='amethyst',rare:bathUpgrade('rare')};
  }
  function bathRoomNote(s) {
    bathDockStatus=s; bathDockUntil=hearthToolTime+4.5;
    if(!bathDesk)bathSetNotice(s);
  }
  function bathChangeGear(k) {
    var f=bathFixture(k), on=!f.on;
    if(k==='cold'||k==='falls'){
      if(!bathLoftSet(k,on))return;
    }
    f.on=on;
    bathRoomNote((on?'Installed ':'Put away ')+bathGears[k][0].toLowerCase()+'.');
    sfxPlay(on?'ui-confirm':'ui-click');saveNow('bath-install');
  }
  function bathStoneSupply(k,pay) {
    var ore=bathStones[k][2], idx;
    if(hearthDevSupplies())return true;
    if(ore==='brine'){
      if(bathLiquidCount(2)<100)return false;
      if(pay) {
        bathSiloReserve(2,Math.max(0,100-bathSilos.pending[2]));
        if(bathSilos.pending[2]<100)return false;
        bathSilos.pendingHeat[2]*=1-100/bathSilos.pending[2];bathSilos.pending[2]-=100;
      }
      return true;
    }
    if(forgeResourceKnown(ore))return pay?forgeTake(ore,1):forgeCount(ore)>0;
    idx=cargo.findIndex(function(u){return cargoType(u)===ore && !cargoShiny(u);});
    if(idx<0)return false;
    if(pay)cargo.splice(idx,1);
    return true;
  }
  function bathChooseStone(k,method) {
    var d=bathStones[k];if(!d)return;
    if(!bathHouse.bought[k]){
      if(method==='shell'){
        if(!p3||p3.shells<d[3])return bathRoomNote('Earn shells by finishing warm soaks.');
        p3.shells-=d[3];
      }else if(method!=='ore'||!bathStoneSupply(k,true))return bathRoomNote('Bring ordinary ore in the rig, or use shells.');
      bathHouse.bought[k]=true;
    }
    if(['salt','amber','amethyst'].indexOf(k)>=0)bathHouse.blend=bathHouse.blend===k?'':k;
    else bathHouse.enabled[k]=!bathHouse.enabled[k];
    bathRoomNote(bathUpgrade(k)||bathHouse.blend===k?d[1]:'Removed '+d[0].toLowerCase()+'.');
    sfxPlay('ui-confirm');saveNow('bath-inlay');
  }
  function bathRestock(k) {
    var isWater=k==='water',price=isWater?15:25;
    if(money<price)return bathRoomNote('Earn $75 from a warm bath, or bring supplies from town.');
    if(isWater){
      if(bathWaterCount()>=25000)return bathRoomNote('Your water reserve is already full.');
      bathSiloQueue(0,5000,20);
    }else{
      if(forgeCount('coal')>=24)return bathRoomNote('The coal bin is full.');
      forgeGive('coal',2);
    }
    money-=price;sfxPlay('ui-confirm');saveNow('bath-supply');
    bathRoomNote(isWater?'50 L of spring water delivered.':'Two pieces of coal delivered.');
  }
  function bathResident(id) {
    return jelloBodies.find(function(b){return b.surfaceSlime&&b.surfaceSlime.id===id;});
  }
  function bathRecall(id,withBuddy) {
    var b=bathResident(id);
    if(!b||bathGuests.length>=bathGuestCap||!ENABLE_JELLO)return false;
    var m=b.surfaceSlime;
    if(bathGuests.some(function(g){return g.s.id===id;}))return false;
    var s=skySlimeHydrate({id:id,x:b.cx,y:b.cy,r:m.radius,seed:m.seed,hue:m.hue,visit:'wander',bathed:true});
    if(!s||!bathGuestAccept(s))return false;
    // Move the existing identity out of the surface solver before saving.
    // A return visit has no new crust, shell award, or cash payment.
    jelloBodies.splice(jelloBodies.indexOf(b),1);jelloCount=jelloTotalPoints();
    var g=bathGuests[bathGuests.length-1];g.revisit=true;g.soak=BATH_VISIT.seconds;
    bathSkinInit(g);
    var memory=bathMemory(g);
    if(withBuddy && memory.bond>=30 && memory.buddy>0 && bathGuests.length<bathGuestCap)bathRecall(memory.buddy,false);
    return true;
  }
  function bathSendHome(g) {
    if(!g||!g.revisit||g.paid)return;
    if(bathTool.held===g)bathToolRelease(true);
    if(typeof bathPersonLeave==='function')bathPersonLeave(g);
    g.loft='';g.paid=true;g.s.bathed=true;g.served=true;
    bathBeginHop(g,bathGuestQueueX(g.slot),BATH_FLOORS[0].fr*TILE-g.s.r,1.1,95,'leave');
  }
  function bathLodgeLeave() {
    if(!bathHouse)return;
    bathGuests.forEach(bathSendHome);
    bathSpecial='';bathDesk='';bathHand.show=false;bathHand.id=null;
    if(typeof bathPlayCancel==='function')bathPlayCancel();
    if(typeof hearthTendCancel==='function')hearthTendCancel();
    if(typeof bathDeskSync==='function')bathDeskSync(true);
  }
  // The standalone Play file opens at the lodge. It keeps the full valley
  // available through Leave, and never moves a rig parked down a mine.
  try { bathLanding=!!(document.documentElement.hasAttribute('data-bathhouse')||/[?&]banya=1(?:&|$)/.test(location.search)); } catch(ignore){}
  function bathLandingTick() {
    if(!bathLanding || introPhase!=='done'||bathFading||gamePaused||!player||!p3||!ENABLE_BATH)return;
    bathLanding=false;
    if(!bathMode&&p3Town())p3Welcome();
  }
