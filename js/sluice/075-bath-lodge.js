  /* ---- The bathhouse keeper's book. All purchases and guest identities
     belong to the valley. Leaving the building never resets the workshop. ---- */
  var bathHouse = null, bathDesk = '', bathSpecial = '', bathLanding = false;
  var bathHand = { id:null, target:'', x:0, y:0, vx:0, vy:0, tx:0, ty:0, show:false };
  var bathDefaults = { board:754, raft:1310, bucket:1410, jets:1120, duck:1280, cold:1445, falls:1020, current:1110 };
  // One painted star per physical trick. The house keeps its inlay even
  // when the book eventually retires an old visitor from its 120 entries.
  var bathTricks=[
    ['dives','Springboard','Drop a guest onto the striped end of the board.'],
    ['rings','Bell strike','Toss a guest at the hanging bell. Release before impact.'],
    ['bubbles','Bubble lift','Install bubble jets in Build. Tap the nozzle under a guest.'],
    ['skips','Water skip','Look for “Skips on water”. Toss that guest low across the tub.'],
    ['cannonballs','Cannonball','Drop a heavy guest beside a floating friend.']
  ];
  var bathStarFlash=null, bathTricksOpen=false;
  function bathStarLight(g,key) {
    if (!bathHouse) return;
    var index=bathTricks.findIndex(function(entry){return entry[0]===key;});
    if(index<0 || (bathHouse.stars & (1<<index)))return;
    bathHouse.stars |= 1<<index;
    if(!bathMode || typeof hearthToolTime==='undefined')return;
    bathStarFlash={index:index,at:hearthToolTime,id:g.s.id};
    if(typeof sfxPlay==='function'&&key!=='rings')sfxPlay('ui-confirm',{gain:.26,rate:1.12});
  }
  function bathStarsText(){
    var n=0;
    for(var i=0;i<bathTricks.length;i++)if(bathHouse.stars & (1<<i))n++;
    return n+' / '+bathTricks.length;
  }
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
    duck:['Rubber ducky','Bobs on the water. Just for decoration.'],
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
      bathHouse.gear[k]={on:f?!!f.on:k==='board'||k==='bucket'||k==='duck',x:f && isFinite(f.x)?bathLimit(f.x,730,1600):bathDefaults[k]};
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
    bathStarFlash=null; bathTricksOpen=false;
    bathHouse.stars=Number.isInteger(old.stars)?old.stars&31:0;
    // Only saves older than the mosaic need to infer it from the book.
    // Newer records include tricks the guests performed unaided.
    if(!Number.isInteger(old.stars))bathTricks.forEach(function(t,i){
      if(bathHouse.ledger.some(function(id){return bathHouse.records[id][t[0]]>0;}))
        bathHouse.stars |= 1<<i;
    });
    bathDesk=bathSpecial=bathDockStatus='';bathBookRefresh=0;
    bathHand.welcome=0; bathHand.id=null; bathHand.show=false; bathHand.target='';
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
  // The cabinet and the purchase use the same quote. Water is sold by the
  // 50 L delivery. Coal can top off the last space without a two-piece fee.
  function bathDelivery(k) {
    if(k==='water'&&bathWaterCount()<25000)return {quantity:50,price:15};
    if(k==='coal'){
      var room=FORGE_RESERVE.coal-forgeCount('coal');
      if(room>0)return room===1?{quantity:1,price:12}:{quantity:2,price:25};
    }
    return {quantity:0,price:0};
  }
  function bathRestock(k) {
    if(k!=='water'&&k!=='coal')return;
    var isWater=k==='water',order=bathDelivery(k);
    if(!order.quantity)return bathRoomNote(isWater?'There is already plenty of water in reserve.':'The coal bin is full.');
    if(money<order.price)return bathRoomNote('Short $'+(order.price-money)+'. '+(isWater?
      'Scoop water with F and bring it back in your tank.':'Mine coal or sell ore in town.'));
    if(isWater){
      // Match the rig deposit order. Top up existing water first, then
      // use empty tanks. Other liquids keep their own storage and heat.
      var left=order.quantity*100;
      for(var pass=0;pass<2&&left;pass++){
        for(var i=0;i<BATH_SILO_COUNT&&left;i++){
          var tank=bathSiloTank(i);
          if(pass===0?tank.type!==0:tank.count>0)continue;
          left-=bathSiloPut(i,0,left,BATH_LIQUID_AMBIENT);
        }
      }
      if(left)bathSiloQueue(0,left,BATH_LIQUID_AMBIENT);
    }else if(!forgeGive('coal',order.quantity))return;
    money-=order.price;sfxPlay('ui-confirm');saveNow('bath-supply');
    bathRoomNote(isWater?'50 L of spring water delivered.':
      order.quantity===1?'One piece of coal delivered.':'Two pieces of coal delivered.');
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
  bathLanding = bathPreview;
  function bathLandingTick() {
    if(!bathLanding || introPhase!=='done'||bathFading||gamePaused||!player||!p3||!ENABLE_BATH)return;
    bathLanding=false;
    if(!bathMode&&p3Town())p3Welcome();
  }
