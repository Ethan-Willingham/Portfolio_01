  /* ---- Bulk earth and the open-air sluice economy ---- */
  // A scoop is one cleared dirt/stone tile. The rig bin is separate from ore
  // cargo; a full bin discards new rubble without ever blocking the drill.
  // A material's rolls advance only when its stored scoops enter the hopper.
  // The saved seed, counters and pending pan make closing or reloading neutral.
  var PAYDIRT_ROLL_SCALE = 10000;
  var PAYDIRT_DEPTHS = [0, 60, 130, 200, 270, 340, 550, 760, 990, 1200];
  var PAYDIRT_TYPES = [];
  var paydirt = null;
  var paydirtFullNotified = false;

  function paydirtDefine(id, name, kind, band, ore, better, rareName, rareValue, exceptionalName, exceptionalValue, description) {
    var min = PAYDIRT_DEPTHS[band], max = PAYDIRT_DEPTHS[band + 1];
    var oreWeight = Math.round(600 / ((band + 1) * (band + 1)));
    // Deep gemstones have their own weight so their price can't swamp
    // the rest of a haul. Smaller, more frequent specimens let a player
    // see several discoveries in an ordinary shaft.
    var betterWeight = [40,40,40,32,24,10,10,10,10][band];
    var baseValue = [4,7,11,16,21,25,42,48,53][band] + (kind === 'stone' ? 2 : 0);
    var type = { id: id, name: name, label: name, kind: kind, minDepth: min, maxDepth: max,
      depth: min + '-' + (max - 1) + ' m', color: ORES[ore].color,
      description: description, loot: [
        { id: id + '-fines', name: 'Placer gold', rarity: 'common', value: baseValue, weight: PAYDIRT_ROLL_SCALE - oreWeight - betterWeight - 60 },
        { id: id + '-' + ore, name: ORES[ore].label, ore: ore, rarity: 'uncommon', value: ORES[ore].value, weight: oreWeight },
        { id: id + '-' + better, name: ORES[better].label, ore: better, rarity: 'uncommon', value: ORES[better].value, weight: betterWeight },
        { id: id + '-rare', name: rareName, rarity: 'rare', value: rareValue, weight: 50 },
        { id: id + '-exceptional', name: exceptionalName, rarity: 'exceptional', value: exceptionalValue, weight: 10 }
      ] };
    for (var i = 0; i < type.loot.length; i++) {
      type.loot[i].label = type.loot[i].name;
      type.loot[i].chance = type.loot[i].weight / PAYDIRT_ROLL_SCALE;
      type.loot[i].ore = type.loot[i].ore || null;
    }
    PAYDIRT_TYPES.push(type);
  }

  paydirtDefine('topsoil', 'Topsoil', 'dirt', 0, 'coal', 'malachite', 'Amber bee', 90, 'Sunwheel nugget', 250,
    'Loose surface earth. Small dark grains wash away to reveal copper minerals and ancient amber.');
  paydirtDefine('river-gravel', 'River gravel', 'stone', 0, 'copper', 'gold', 'River pearl', 100, 'Kingfisher sapphire', 320,
    'Rounded shallow stone. The screen breaks it into gravel before the water reaches the riffles.');
  paydirtDefine('red-clay', 'Red clay', 'dirt', 1, 'bauxite', 'amethyst', 'Red geode', 140, 'Copper rose', 420,
    'Iron-stained clay from below the roots, with occasional crystals caught in its seams.');
  paydirtDefine('shale', 'Shale', 'stone', 1, 'iron', 'magnetite', 'Fern impression', 160, 'Silver feather', 480,
    'Thin stone layers break apart under the screen. Fossil impressions sometimes survive the wash.');
  paydirtDefine('ochre-silt', 'Ochre silt', 'dirt', 2, 'silver', 'amber', 'Amber dragonfly', 260, 'Honeycomb gold', 720,
    'Dense golden silt from the old buried riverbeds. Silver and amber settle beneath the lighter earth.');
  paydirtDefine('quartz-gravel', 'Quartz gravel', 'stone', 2, 'cinnabar', 'jade', 'Twin quartz heart', 300, 'Velvet amethyst', 840,
    'Crushed quartz carries red and green mineral grains, with rare intact crystal clusters.');
  paydirtDefine('glacial-silt', 'Glacial silt', 'dirt', 3, 'cobalt', 'fossil', 'Icebound seed', 360, 'Blue star sapphire', 1000,
    'Fine earth held in the frozen layer. The wash releases blue minerals and traces of an older world.');
  paydirtDefine('froststone', 'Froststone grit', 'stone', 3, 'lapis', 'turquoise', 'Frost rose', 400, 'Sleeping trilobite', 1120,
    'Pale fractured stone from the permafrost, carrying blue mineral grains and frozen fossil pockets.');
  paydirtDefine('volcanic-ash', 'Volcanic ash', 'dirt', 4, 'obsidian', 'emerald', 'Glass tear', 480, 'Fire opal sun', 1400,
    'Dark earth beneath the hot crust. Most is ash; bright stones hide among its heavy grains.');
  paydirtDefine('basalt', 'Basalt grit', 'stone', 4, 'sulfur', 'peridot', 'Olivine cluster', 520, 'Ember ruby', 1520,
    'Dense volcanic stone is screened into dark grit. Green crystals and sulfur remain in the riffles.');
  paydirtDefine('mantle-dust', 'Mantle dust', 'dirt', 5, 'opal', 'painite', 'Prismatic seed', 600, 'Heartfire opal', 1800,
    'Pockets of loose earth in the mantle hold opal grains and the occasional impossible-looking crystal.');
  paydirtDefine('crystal-grit', 'Crystal grit', 'stone', 5, 'platinum', 'diamond', 'Star diamond', 720, 'Crown of the deep', 2400,
    'Hard glittering stone. Platinum, diamonds and rare crystal crowns settle here.');
  paydirtDefine('shell-marl', 'Shell marl', 'dirt', 6, 'fossil', 'opal', 'Gilded nautilus', 820, 'Opal conch', 2400,
    'Crush the ochre clay of an ancient seabed and tiny spirals appear in the pan.');
  paydirtDefine('coquina', 'Coquina', 'stone', 6, 'jade', 'diamond', 'Pearl fan', 900, 'Ivory reef', 2600,
    'A whole reef pressed into stone. Some of the shells still hold their pearls.');
  paydirtDefine('blue-flour', 'Blue rock flour', 'dirt', 7, 'methaneice', 'tanzanite', 'Frozen lightning', 1050, 'Glacier eye', 3100,
    'Glaciers ground these blue grains so fine that they drift in the current.');
  paydirtDefine('ice-grit', 'Ice grit', 'stone', 7, 'silver', 'diamond', 'Silver snowflake', 1100, 'Aurora diamond', 3400,
    'Veins of silver trace the fractures in this pale glacial stone.');
  paydirtDefine('star-dust', 'Star dust', 'dirt', 8, 'opal', 'painite', 'Meteor pearl', 1450, 'Midnight sun', 4200,
    'A thin dusting of indigo powder from the oldest impact in the valley.');
  paydirtDefine('impact-glass', 'Impact glass', 'stone', 8, 'platinum', 'painite', 'Comet tail', 1550, 'Starfall crown', 4600,
    'The impact fused the rock into red glass around flecks of platinum.');

  function paydirtType(id) {
    for (var i = 0; i < PAYDIRT_TYPES.length; i++) if (PAYDIRT_TYPES[i].id === id) return PAYDIRT_TYPES[i];
    return null;
  }
  function paydirtLoot(id) {
    for (var i = 0; i < PAYDIRT_TYPES.length; i++) {
      var pool = PAYDIRT_TYPES[i].loot;
      for (var j = 0; j < pool.length; j++) if (pool[j].id === id) return pool[j];
    }
    return null;
  }
  // A held input belongs to this landing, never to a saved valley.
  var sluiceTransfer=null;
  function paydirtReset() {
    sluiceTransfer=null;
    if (washBed) washRetire(washBed);
    washBed = null;
    paydirt = { held: {}, stored: {}, tailings: {}, discovered: {}, water:0, spilled:false, valve:50, running:false, trays:3, washed: {}, finds: {},
      seed: (Math.floor(Math.random() * 4294967296) >>> 0) || 1729,
      rollCounts: {}, pending: null, revision: 0 };
    paydirtFullNotified = false;
  }
  function paydirtCount(map) {
    var total = 0;
    for (var i = 0; i < PAYDIRT_TYPES.length; i++) total += map[PAYDIRT_TYPES[i].id] || 0;
    return total;
  }
  function paydirtUsed() { return paydirt ? paydirtCount(paydirt.held) : 0; }
  function paydirtStored() { return paydirt ? paydirtCount(paydirt.stored) : 0; }
  function paydirtCapacity(level) {
    if (level == null) level = typeof upgrades !== 'undefined' ? Number(upgrades.cargoLevel) || 1 : 1;
    // The stock bin covers a careful first tank. Loose earth can still
    // be sold straight from the rig, or saved for one big wash at home.
    return [36,54,80,112,164,240,360][Math.max(0,Math.min(6,(level|0)-1))];
  }
  function paydirtForTile(kind, r, c) {
    if (kind !== 'dirt' && kind !== 'stone') return null;
    var depth = Math.max(0, Math.floor(r) - SKY_ROWS), band = 0;
    for (var i = 1; i < PAYDIRT_DEPTHS.length - 1; i++) if (depth >= PAYDIRT_DEPTHS[i]) band = i;
    return PAYDIRT_TYPES[band * 2 + (kind === 'stone' ? 1 : 0)];
  }
  // The store buys only unwashed earth. Stored scoops include recovered
  // tailings, whose minerals have already been rolled and stay at the mill.
  var EARTH_OFFER = 2;
  function paydirtRawCount(id) {
    if (!paydirt) return 0;
    var count = 0;
    for (var i = 0; i < PAYDIRT_TYPES.length; i++) {
      var key = PAYDIRT_TYPES[i].id;
      if (id && key !== id) continue;
      var tail = paydirt.tailings[key];
      count += (paydirt.held[key] || 0) + (paydirt.stored[key] || 0) - (tail ? washSum(tail) : 0);
    }
    return count;
  }
  function paydirtSellRaw(id, count) {
    if (!millOpenForTrade() || !atStoreCounter()) return 0;
    if (!Number.isSafeInteger(count) || count < 1 || count > paydirtRawCount(id)) return 0;
    var remaining = count;
    // Mixed loads go shallowest first. Within a material, clear the rig
    // before spending any of the safe stockpile.
    for (var i = 0; remaining && i < PAYDIRT_TYPES.length; i++) {
      var key = PAYDIRT_TYPES[i].id;
      if (id && key !== id) continue;
      var take = Math.min(remaining, paydirtRawCount(key));
      if (!take) continue;
      var held = Math.min(take, paydirt.held[key] || 0);
      if (held) paydirt.held[key] -= held;
      if (take > held) paydirt.stored[key] -= take - held;
      remaining -= take;
    }
    if (paydirtUsed() < paydirtCapacity()) paydirtFullNotified = false;
    var amount = count * EARTH_OFFER;
    money += amount;
    paydirt.revision++;
    saveNow('earth-sale');
    return amount;
  }
  function paydirtFullNotice() {
    var text = 'Earth bin full. New dirt stays behind until you unload.';
    if (typeof miningNotice === 'function') miningNotice(text, 'bin');
    else showMsg(text, true);
  }
  function paydirtCollect(kind, r, c) {
    // Both drill cuts and charges land here. Before the sluice opens,
    // soil is just terrain, with no stored scoops or discovery notices.
    if (!millOpenForTrade()) return 0;
    var type = paydirtForTile(kind, r, c);
    if (!type || !paydirt) return 0;
    if (paydirtUsed() >= paydirtCapacity()) {
      if (!paydirtFullNotified) {
        paydirtFullNotified = true;
        paydirtFullNotice();
      }
      return 0;
    }
    paydirtFullNotified = false;
    paydirt.held[type.id] = (paydirt.held[type.id] || 0) + 1;
    paydirt.revision++;
    var first = !paydirt.discovered[type.id];
    if (first) paydirt.discovered[type.id] = true;
    if (typeof miningEarth === 'function') miningEarth(type, first);
    if (paydirtUsed() >= paydirtCapacity()) {
      paydirtFullNotified = true;
      paydirtFullNotice();
    }
    return 1;
  }
  function paydirtDeposit(silent) {
    if (!paydirt || !millOpenForTrade()) return 0;
    var moved = paydirtUsed();
    if (!moved) return 0;
    for (var i = 0; i < PAYDIRT_TYPES.length; i++) {
      var id = PAYDIRT_TYPES[i].id;
      paydirt.stored[id] = (paydirt.stored[id] || 0) + (paydirt.held[id] || 0);
    }
    paydirt.held = {};
    paydirtFullNotified = false;
    paydirt.revision++;
    if (silent) return moved;
    showMsg(moved.toLocaleString() + (moved === 1 ? ' scoop' : ' scoops') + ' delivered. Wash at the sluice or sell at the store.');
    saveNow('sluice-deposit');
    return moved;
  }
  function paydirtLoseHeld() {
    if (!paydirt || !paydirtUsed()) return;
    paydirt.held = {};
    paydirtFullNotified = false;
    paydirt.revision++;
  }
  // Stateless integer mixing gives each material its own permanent sequence.
  // Splitting a haul into different batch sizes consumes the same sequence.
  function paydirtRoll(type, index) {
    var h = paydirt.seed >>> 0;
    for (var i = 0; i < type.id.length; i++) h = Math.imul(h ^ type.id.charCodeAt(i), 16777619) >>> 0;
    h = (h + Math.imul((index + 1) >>> 0, 0x9e3779b9)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
    var roll = h / 4294967296 * PAYDIRT_ROLL_SCALE, total = 0;
    for (var j = 0; j < type.loot.length; j++) {
      total += type.loot[j].weight;
      if (roll < total) return type.loot[j];
    }
    return null;
  }
  // Each scoop contributes a heavy inclusion. A roll chooses what was in
  // the ground. Whether it falls into a trap is decided by the bed below.
  // The load and pan are counts by mineral. In-flight particles are part
  // of the uncollected load, so a reload can put them back at the inlet.
  function washEmpty() { return [0,0,0,0,0]; }
  function washSum(a) { return a.reduce(function (x,y) { return x+y; }, 0); }
  function washClamp(v,lo,hi) { return Math.min(hi, Math.max(lo,v)); }
  // Honour the prices of a pan already in the machine on an older save.
  // The catch animation, drawer and receipt always use the same quote.
  var PAYDIRT_OLD_PRICES = {
    topsoil:[5,5,45,450,1250], 'river-gravel':[7,12,200,500,1600],
    'red-clay':[9,25,280,700,2100], shale:[11,35,110,800,2400],
    'ochre-silt':[15,90,350,1300,3600], 'quartz-gravel':[17,140,240,1500,4200],
    'glacial-silt':[25,160,600,1800,5000], froststone:[27,320,200,2000,5600],
    'volcanic-ash':[40,280,900,2400,7000], basalt:[42,360,1100,2600,7600],
    'mantle-dust':[70,900,6000,3000,9000], 'crystal-grit':[72,2200,3000,3600,12000]
  };
  function washPrice(p,i) {
    return p.priceVersion===1 ? PAYDIRT_OLD_PRICES[p.typeId][i] : paydirtType(p.typeId).loot[i].value;
  }
  function washResults(p) {
    var type = paydirtType(p.typeId);
    p.results = []; p.value = 0; p.rare = false;
    for (var i = p.pan.length - 1; i >= 0; i--) {
      var q = p.pan[i], item = type.loot[i];
      if (!q) continue;
      var price = washPrice(p,i);
      p.value += q * price;
      if (i >= 3) p.rare = true;
      p.results.push({id:item.id, name:item.label, label:item.label, ore:item.ore,
        rarity:item.rarity, count:q, value:price});
    }
  }
  function washBatch(id, count, load, pan, priceVersion) {
    var p = {typeId:id, count:count, load:load, pan:pan, priceVersion:priceVersion||2, status:'ready',
      elapsed:0, progress:1, revision:0};
    washResults(p);
    return p;
  }
  // Keep each material's quote, roll counter and tailings separate even
  // when they fall through the same grate. Old single pans need no conversion.
  function washLots(p) { return [p].concat(p.more || []); }
  function washTotals(p) {
    washResults(p);
    if (p.more) p.more.forEach(function(lot) {
      washResults(lot);
      p.value += lot.value;
      p.rare = p.rare || lot.rare;
      p.results = p.results.concat(lot.results);
    });
  }
  function washCount(p, caught) {
    return washLots(p).reduce(function(n,lot) {
      return n+(caught ? washSum(lot.pan) : lot.count);
    },0);
  }
  function paydirtReserve(type,count,held) {
    var id=type.id;
    var source = held ? paydirt.held : paydirt.stored;
    var available = source[id] || 0, first = paydirt.rollCounts[id] || 0;
    count = Math.min(available, count == null ? available : paydirtSafeCount(count,available));
    if (!count) return null;
    // Unrecovered pieces still belong to this stockpile and keep their
    // original identity. Fresh scoops alone advance the mineral sequence.
    var load = washEmpty(), remaining=count, tail=!held && paydirt.tailings[id];
    if (tail) for (var j=0;j<load.length;j++) {
      load[j]=Math.min(tail[j],remaining);
      remaining-=load[j]; tail[j]-=load[j];
    }
    for (var i = 0; i < remaining; i++) {
      var inclusion = paydirtRoll(type, first+i);
      load[Math.max(0,type.loot.indexOf(inclusion))]++;
    }
    source[id] -= count;
    if (held) paydirtFullNotified=false;
    paydirt.rollCounts[id] = first+remaining;
    return washBatch(id,count,load,washEmpty());
  }
  // Bulk reservations for stored loads use the same mineral sequence.
  function paydirtStart(id,count,inlet) {
    if (!paydirt || paydirt.pending || !millOpenForTrade() || paydirt.water < WASH_CAPACITY) return null;
    var lots=[];
    PAYDIRT_TYPES.forEach(function(type) {
      if (id != null && type.id !== id) return;
      var lot=paydirtReserve(type,count);
      if (lot) lots.push(lot);
    });
    if (!lots.length) return null;
    var batch=paydirt.pending=lots.shift();
    if (lots.length) batch.more=lots;
    washFeed(batch,inlet);
    paydirt.revision++;
    saveNow('sluice-start');
    return paydirt.pending;
  }
  function paydirtRetry() {
    if (!millOpenForTrade()) return;
    var p = paydirt.pending;
    if (!p || p.status !== 'ready' || washCount(p,true) === washCount(p,false) || paydirt.water < WASH_CAPACITY) return;
    washLots(p).forEach(function(lot){delete lot.missed;});
    washFeed(p);
    paydirt.revision++;
    saveNow('sluice-rerun');
  }
  function paydirtClaim() {
    if (!millOpenForTrade()) return null;
    var p = paydirt.pending;
    if (!p || p.status !== 'ready') return null;
    paydirt.pending = null;
    money += p.value;
    washLots(p).forEach(function(lot) {
      var n=washSum(lot.pan),id=lot.typeId;
      if (typeof p3WaterCredit==='function') p3WaterCredit(n*300);
      paydirt.washed[id] = (paydirt.washed[id] || 0) + n;
      if (n < lot.count) {
        var tail = paydirt.tailings[id] || (paydirt.tailings[id] = washEmpty());
        for (var i=0;i<tail.length;i++) tail[i] += lot.load[i] - lot.pan[i];
        paydirt.stored[id] = (paydirt.stored[id] || 0) + lot.count-n;
      }
    });
    p.results.forEach(function (item) {
      if (item.ore) for (var j=0;j<item.count;j++) ledgerRecordOre(item.ore,false);
      if (item.rarity === 'rare' || item.rarity === 'exceptional') {
        var rec = paydirt.finds[item.id];
        if (!rec) rec = paydirt.finds[item.id] = {count:0,firstMaterial:item.id.replace(/-(rare|exceptional)$/, '')};
        rec.count += item.count;
      }
    });
    paydirt.revision++;
    saveNow('sluice-claim');
    return p;
  }
  function paydirtSave() { return paydirt ? JSON.parse(JSON.stringify(paydirt)) : null; }
  function paydirtSafeCount(v,max) {
    return Number.isFinite(v) ? washClamp(Math.floor(v),0,max) : 0;
  }
  function paydirtRestore(saved) {
    paydirtReset();
    if (!saved || typeof saved !== 'object') return;
    if (Number.isFinite(saved.seed)) paydirt.seed = saved.seed >>> 0;
    paydirt.water = paydirtSafeCount(saved.water,WASH_CAPACITY);
    if (Number.isInteger(saved.valve) && saved.valve>=0 && saved.valve<=150) paydirt.valve=saved.valve;
    // Before the separate start switch a charged loop ran automatically.
    paydirt.spilled=saved.spilled===true && paydirt.water<WASH_CAPACITY;
    paydirt.running = paydirt.valve>0 && ((paydirt.water===WASH_CAPACITY &&
      (saved.running===true || saved.running===undefined)) ||
      (paydirt.spilled && saved.running===true && paydirt.water>WASH_LOW));
    paydirt.trays = Math.max(3,paydirtSafeCount(saved.trays,5));
    PAYDIRT_TYPES.forEach(function (type) {
      var id = type.id;
      ['held','stored','washed','rollCounts'].forEach(function(key) {
        paydirt[key][id] = paydirtSafeCount(saved[key] && saved[key][id],100000000);
      });
      if(saved.tailings && Array.isArray(saved.tailings[id])) {
        var remaining = paydirt.stored[id], tail = paydirt.tailings[id] = washEmpty();
        for (var i=0;i<tail.length;i++) {
          tail[i] = paydirtSafeCount(saved.tailings[id][i],remaining);
          remaining -= tail[i];
        }
      }
      if ((saved.discovered && saved.discovered[id]) || paydirt.held[id] || paydirt.stored[id] || paydirt.washed[id]) paydirt.discovered[id] = true;
      type.loot.slice(3).forEach(function(item) {
        var find = saved.finds && saved.finds[item.id], n = paydirtSafeCount(find && find.count,100000000);
        if (n) paydirt.finds[item.id] = {count:n, firstMaterial:id};
      });
    });
    var p = saved.pending, batch=washRestoreLot(p);
    if (!batch) return;
    paydirt.pending=batch;
    if (Array.isArray(p.more)) {
      var seen = new Set([batch.typeId]);
      p.more.slice(0,PAYDIRT_TYPES.length-1).forEach(function(row) {
        var lot=washRestoreLot(row);
        if (!lot || seen.has(lot.typeId)) return;
        seen.add(lot.typeId);
        (batch.more || (batch.more=[])).push(lot);
      });
    }
    washTotals(batch);
    if (p.status !== 'ready' && washCount(batch,true)<washCount(batch,false)) {
      // A running pre-cascade mill already had a charged loop.
      if (saved.water==null) {paydirt.water=WASH_CAPACITY;paydirt.running=paydirt.valve>0;}
      if (paydirt.water===WASH_CAPACITY || paydirt.spilled) washFeed(batch);
      else batch.status='washing';
    }
  }
  function washRestoreLot(p) {
    var t=p && paydirtType(p.typeId);
    if (!t) return;
    var n = paydirtSafeCount(p.count,100000000), load = washEmpty(), pan = washEmpty();
    if (!n) return;
    var remain = n;
    if (Array.isArray(p.load)) {
      for (var i=0;i<load.length;i++) {
        load[i] = paydirtSafeCount(p.load[i],remain);
        pan[i] = paydirtSafeCount(p.pan && p.pan[i],load[i]);
        remain -= load[i];
      }
    } else if (Array.isArray(p.results)) {
      // Accept earlier, pre-sorted pans as a batch of those same minerals.
      t.loot.forEach(function(item,i) {
        var line = p.results.find(function(row) { return row && row.id === item.id; });
        load[i] = paydirtSafeCount(line && line.count,remain);
        if (p.status === 'ready') pan[i] = load[i];
        remain -= load[i];
      });
    }
    load[0] += remain;
    var legacy = PAYDIRT_OLD_PRICES[t.id] && (p.priceVersion==null || p.priceVersion===1);
    var lot=washBatch(t.id,n,load,pan,legacy?1:2);
    if (Array.isArray(p.missed)) {
      lot.missed=load.map(function(q,k) {return paydirtSafeCount(p.missed[k],q-pan[k]);});
    }
    return lot;
  }
