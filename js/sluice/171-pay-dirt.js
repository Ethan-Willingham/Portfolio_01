  /* ---- Bulk earth and the level-one sluice economy ---- */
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
  function paydirtReset() {
    washBed = null;
    paydirt = { held: {}, stored: {}, tailings: {}, discovered: {}, flow:48, lift:56, washed: {}, finds: {},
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
  function paydirtDeposit() {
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
      elapsed:0, progress:1, duration:0, revision:0};
    washResults(p);
    return p;
  }
  function paydirtStart(id,count) {
    var type = paydirtType(id);
    if (!type || !paydirt || paydirt.pending || !millOpenForTrade()) return null;
    var available = paydirt.stored[id] || 0, first = paydirt.rollCounts[id] || 0;
    count = Math.min(available, count == null ? available : paydirtSafeCount(count,available));
    if (!count) return null;
    // Unrecovered pieces still belong to this stockpile and keep their
    // original identity. Fresh scoops alone advance the mineral sequence.
    var load = washEmpty(), remaining=count, tail=paydirt.tailings[id];
    if (tail) for (var j=0;j<load.length;j++) {
      load[j]=Math.min(tail[j],remaining);
      remaining-=load[j]; tail[j]-=load[j];
    }
    for (var i = 0; i < remaining; i++) {
      var inclusion = paydirtRoll(type, first+i);
      load[Math.max(0,type.loot.indexOf(inclusion))]++;
    }
    paydirt.stored[id] -= count;
    paydirt.rollCounts[id] = first+remaining;
    paydirt.pending = washBatch(id,count,load,washEmpty());
    washFeed(paydirt.pending);
    paydirt.revision++;
    saveNow('sluice-start');
    return paydirt.pending;
  }
  function paydirtRetry() {
    if (!millOpenForTrade()) return;
    var p = paydirt.pending;
    if (!p || p.status !== 'ready' || washSum(p.pan) === p.count) return;
    washFeed(p);
    paydirt.revision++;
    saveNow('sluice-rerun');
  }
  function paydirtClaim() {
    if (!millOpenForTrade()) return null;
    var p = paydirt.pending;
    if (!p || p.status !== 'ready') return null;
    if (washBed) washBed.flashes.length=0;
    paydirt.pending = null;
    money += p.value;
    var n=washSum(p.pan),id=p.typeId;
    if (typeof p3WaterCredit==='function') p3WaterCredit(n*300);
    paydirt.washed[id] = (paydirt.washed[id] || 0) + n;
    if (n < p.count) {
      var tail = paydirt.tailings[id] || (paydirt.tailings[id] = washEmpty());
      for (var i=0;i<tail.length;i++) tail[i] += p.load[i] - p.pan[i];
      paydirt.stored[id] = (paydirt.stored[id] || 0) + p.count-n;
    }
    p.results.forEach(function (item) {
      if (item.ore) for (var j=0;j<item.count;j++) ledgerRecordOre(item.ore,false);
      if (item.rarity === 'rare' || item.rarity === 'exceptional') {
        var rec = paydirt.finds[item.id];
        if (!rec) rec = paydirt.finds[item.id] = {count:0,firstMaterial:p.typeId};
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
    if (Number.isFinite(saved.flow)) paydirt.flow = washClamp(saved.flow,0,100);
    if (Number.isFinite(saved.lift)) paydirt.lift = washClamp(saved.lift,0,100);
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
    var p = saved.pending, t = p && paydirtType(p.typeId);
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
    paydirt.pending = washBatch(t.id,n,load,pan,legacy?1:2);
    if (p.status !== 'ready' && washSum(pan) < n) washFeed(paydirt.pending);
  }

  // Inlet and return tank. Local coordinates are in the machine's 1200 x
  // 480 cutaway. Each of the 88 cells spans ten units along the incline.
  var washBed = null;
  function washFloor(x) { return 177 + (x - 95) * 0.164; }
  function washCreate() {
    var b = {
      time:0, lag:0, wheel:0, flow:paydirt ? paydirt.flow/100 : .48, lift:paydirt ? paydirt.lift/100 : .56,
      first:new Int16Array(64), next:new Int16Array(600), occupied:new Float32Array(88),
      h:new Float32Array(88), v:new Float32Array(88), q:new Float32Array(89),
      rocks:[], drops:[], flashes:[], queue:[], issued:0, done:0, feedTime:0,
      jet:null, nozzle:600, tick:0, rattle:0, sound:0, hose:0, splat:0,
      practice:0, active:0, fade:0, spill:0
    };
    b.h.fill(25); b.v.fill(250);
    return b;
  }
  function washFeed(p) {
    var b = washBed || (washBed = washCreate());
    b.queue.length = 0; b.issued = b.done = b.feedTime = 0;
    b.rocks = b.rocks.filter(function(g) { return g.item < 0; });
    b.hardness = paydirtType(p.typeId).kind === 'stone' ? 1.22 : 1;
    // Feed individual grains through 100 scoops, then divide each mineral
    // into even packs. A 101st scoop used to halve the number of particles
    // and shorten the wash. Keep scarce specimens separate for normal hauls.
    var remaining = p.count - washSum(p.pan);
    for (var i = 0; i < p.load.length; i++) {
      var n=p.load[i]-p.pan[i];
      var packs=Math.min(n,Math.ceil(100*n/remaining));
      if (i>=3) packs=Math.max(packs,Math.min(n,8));
      for (var slot=0;slot<packs;slot++) {
        b.queue.push({item:i,n:Math.floor((slot+1)*n/packs)-Math.floor(slot*n/packs)});
      }
    }
    for (var j=b.queue.length - 1;j>0;j--) {
      var k = Math.floor(Math.random()*(j+1)), swap = b.queue[k];
      b.queue[k] = b.queue[j]; b.queue[j] = swap;
    }
    // Throughput follows scoop count, independent of the particle budget.
    // A full late-game bin takes about 19 s to feed at normal flow.
    var scoops=Math.min(100,remaining);
    b.active = 1.45 + .53*Math.sqrt(scoops) + .054*scoops +
      Math.min(12,1.65*Math.log2(remaining/scoops));
    b.practice = 0;
    p.status = 'washing'; p.elapsed = p.progress = 0;
    p.duration = b.active / (.52 + b.flow) + 4.3; p.revision++;
  }
  function washDrop(b,x,y,vx,vy,size,life,kind) {
    if (!sluiceStationOpen || b.drops.length >= 950) return;
    b.drops.push({x:x,y:y,u:vx,v:vy,r:size,t:life,max:life,k:kind});
  }
  function washFroth(b,x,y,u,n) {
    if (!sluiceStationOpen) return;
    for(var j=0;j<n;j++) washDrop(b,x,y,u*(.3+Math.random()*.65)+(Math.random()-.5)*115,-30-110*Math.random(),.6+Math.random()*1.55,.16+Math.random()*.28,1);
  }
  // Finite-volume, one-way discharge with local free-surface gradients.
  // A blade shortens the open water column above it. Upstream cells fill
  // until the raised head overtops the blade. Bed drag damps the waves.
  function washWater(b,dt) {
    var f = b.flow, speed = 95 + f * 350, lip = 5.2 + b.lift * 15;
    var depth = 13 + 31 * f, h = b.h, v = b.v, q = b.q;
    q[0] = speed * depth;
    for (var i = 0; i < 88; i++) {
      var dh = h[i] - (i < 87 ? h[i+1] : depth);
      var gate = (i+1)%10 === 0;
      var head = Math.max(.8,h[i]-(gate ? lip*.78 : 0)-Math.min(9,b.occupied[i]));
      v[i] = washClamp(v[i] + dt*((speed-v[i])*6 + dh*84), 22, 590);
      q[i+1] = Math.min(head * v[i], h[i]*9 / dt);
    }
    if (b.jet) {
      var cell = washClamp(Math.floor((b.jet.x-95)/10),0,87);
      var dir = b.jet.x < b.nozzle ? -1 : 1;
      for (i=Math.max(0,cell-3); i<=Math.min(87,cell+3); i++) {
        var w = 1-Math.abs(i-cell)/4;
        v[i] = washClamp(v[i]+dt*w*(dir*510+200*(i-cell)),12,600);
        h[i] += dt*w*46;
      }
    }
    for(i=0;i<88;i++) h[i] = washClamp(h[i]+dt*(q[i]-q[i+1])*.1,2,99);
    b.spill += dt*(q[88]/125);
    b.wheel += dt*(.15 + q[88]/8400);
  }
  function washRock(b, item, n) {
    var heavy = item >= 0, r = heavy ? 5.8+Math.random()*2 + (item>=3 ? 3 : 0) : 1.8+Math.pow(Math.random(),1.6)*5.1;
    b.rocks.push({
      item:item,n:n,x:159+Math.random()*39,y:75+Math.random()*11,u:10+100*Math.random(),v:12,
      r:r,age:0,density:heavy ? .74+Math.random()*.61 : .12+Math.random()*.18,
      rot:Math.random()*6.28, spin:Math.random()*9-4.5,wet:false,
      tint:Math.floor(Math.random()*5), crust:heavy ? (.24 + 1.58*Math.random())*b.hardness : 0
    });
  }
  function washResolve(b,p,g,caught) {
    if (g.item < 0 || !p || p.status !== 'washing') return;
    b.done++;
    if (!caught) return;
    p.pan[g.item] += g.n; p.revision++;
    washResults(p);
    b.flashes.push({x:g.x,y:g.y,slot:p.pan[g.item]-g.n,n:g.n,age:0,v:g.n*washPrice(p,g.item),item:g.item});
    if (sluiceStationOpen && b.sound <= 0) {
      sfxPlay(g.item >= 3 ? 'ore-pickup' : 'sell-tick', {pan:(g.x-600)/640, gain:.49,rate:1.07+Math.random()*.25});
      b.sound=.065;
    }
  }
  // A one-dimensional cell list gives each pair one collision check.
  // The apparent rock diameter includes some depth into the channel.
  // Only the overlapping volume obstructs water or transmits an impulse.
  function washContacts(b) {
    var bins=b.first, next=b.next, grains=b.rocks;
    bins.fill(-1); b.occupied.fill(0);
    for(var i=0;i<grains.length;i++) {
      var g=grains[i];
      if(g.x>=975) continue;
      var cell=Math.floor(g.x/16);
      if(g.wet) b.occupied[washClamp(Math.floor((g.x-95)/10),0,87)] += g.r*.38;
      for(var j=cell-1;j<=cell+1;j++) {
        for(var k=bins[j];k>=0;k=next[k]) {
          var other=grains[k], dx=g.x-other.x, dy=g.y-other.y;
          var size=.72*(g.r+other.r), dist=dx*dx+dy*dy;
          if(dist>=size*size || dist<.001)continue;
          dist=Math.sqrt(dist); dx/=dist;dy/=dist;
          var share=other.r*other.r/(other.r*other.r+g.r*g.r);
          var speed=(g.u-other.u)*dx+(g.v-other.v)*dy;
          var impulse=Math.min(94,21*(size-dist)-Math.min(speed,0)*1.05);
          g.u+=dx*share*impulse; other.u-=dx*(1-share)*impulse;
          g.v+=dy*share*impulse; other.v-=dy*(1-share)*impulse;
          g.spin+=dy*.022*impulse;other.spin-=dy*.022*impulse;
        }
      }
      next[i]=bins[cell]; bins[cell]=i;
    }
  }
  function washRockStep(b,p,g,dt) {
    g.age += dt;
    var heavy = g.item >= 0 && g.crust <= 0;
    var i = washClamp(Math.floor((g.x-95)*.1),0,87);
    var lift = 5.2 + b.lift*15;
    var floor = washFloor(g.x), surface = floor-b.h[i], speed=b.v[i];
    var wet = g.x < 975 && g.y+g.r > surface;
    if (wet && !g.wet) washFroth(b,g.x,surface,g.u,heavy ? 6 : 2);
    g.wet = wet;
    if (wet) {
      var immersed = washClamp((g.y+g.r-surface)/(2*g.r),0,1);
      var path = (g.x-95)%100;
      if (g.crust > 0) {
        var blast = b.jet && Math.abs(g.x-b.jet.x)<64 ? 6 : 0;
        g.crust -= dt*immersed*(.08+speed*.005+blast+b.lift*.23);
        if (g.crust <= 0) {
          washFroth(b,g.x,g.y,g.u,8);
          g.v += 58;
          g.u *= .72;
        }
      }
      var wake = Math.max(0,1-Math.abs(path-89)/29);
      var grav = heavy ? 790*g.density : -70;
      var drag = heavy ? 5.8 : 12;
      var lateral = heavy ? .89 : 1.09;
      // Turbulent eddy above the upstream heel. Its upward force rises
      // quadratically with discharge. Fine gravel is readily suspended.
      var agitation = speed*speed*(heavy ? .0093/g.density : .013)*wake;
      g.u += (speed*lateral-g.u)*drag*dt*immersed;
      g.v += dt*(980 + immersed*(grav-980-g.v*drag-agitation));
      g.v += Math.sin(g.age*21+g.tint*3)*dt*145;
      g.spin += dt*(g.u*.06 - g.spin)*3;
      if (b.jet) {
        var vx = g.x-b.jet.x, falloff = Math.max(0,1-Math.abs(vx)/58);
        var angle = washClamp((b.jet.x-b.nozzle)/135,-1,1);
        g.v += dt*6400*falloff;
        g.u += dt*2600*falloff*(angle+vx/40);
      }
    } else g.v += 980*dt;
    g.rot += dt*g.spin;
    g.u = washClamp(g.u,-340,650); g.v = washClamp(g.v,-340,690);
    var ox = g.x;
    g.x += dt*g.u; g.y += dt*g.v;
    if (g.x < 101+g.r) { g.x = 101+g.r; g.u=Math.abs(g.u)*.6; }
    if (g.x < 975) {
      floor = washFloor(g.x);
      if (g.y + g.r > floor) {
        g.y = floor-g.r;
        g.v = g.u*.164-Math.abs(g.v)*.23;
        g.u *= .96;
      }
      var tooth = 95 + 100*(1+Math.floor((ox-95)/100));
      if (g.x >= tooth-g.r && tooth <= 895 && g.y+g.r > washFloor(tooth)-lift) {
        var penetration = g.y+g.r - washFloor(tooth) + lift;
        if (heavy && penetration > 4.5 && g.u > 0) {
          washResolve(b,p,g,true);
          return false;
        }
        g.y = washFloor(tooth)-lift-g.r;
        g.v = -50-Math.abs(g.u)*.14;
        g.spin -= 15;
        washFroth(b,g.x,g.y,g.u,3);
      }
    }
    if (g.y > 428 || g.x > 1195 || g.age > 11.5) {
      washResolve(b,p,g,false);
      return false;
    }
    return true;
  }
  function washStep(b,p,dt) {
    b.time += dt; b.sound -= dt; b.rattle -= dt;
    b.flow += dt*6*(paydirt.flow/100-b.flow);
    b.lift += dt*7*(paydirt.lift/100-b.lift);
    b.nozzle += dt*10*((b.jet ? b.jet.x : 611) - b.nozzle);
    washContacts(b);
    washWater(b,dt);
    var running = p && p.status === 'washing';
    if (running) {
      p.elapsed += dt;
      b.feedTime += dt*(.52 + 1.0*b.flow);
      var target = Math.ceil(b.queue.length*Math.min(1,b.feedTime/b.active));
      while (b.issued < target) {
        var pack=b.queue[b.issued++];
        washRock(b,pack.item,pack.n);
      }
    } else if (b.practice > 0) b.practice -= dt;
    var pouring = running ? b.feedTime <= b.active : b.practice > 0;
    b.fade += dt*14*((pouring ? 1 : 0)-b.fade);
    if (pouring) {
      b.tick += dt*(running ? Math.min(125,55+b.queue.length*1.2) : 85);
      while (b.tick >= 1) { b.tick--; if (b.rocks.length < 470) washRock(b,-1,0); }
      if (sluiceStationOpen && b.rattle <= 0) {
        sfxPlay('ore-pickup',{gain:.12,rate:.62+Math.random()*.17,pan:-.5});
        b.rattle = .29;
      }
    }
    for (var i=b.rocks.length-1;i>=0;i--) {
      if (!washRockStep(b,p,b.rocks[i],dt)) b.rocks.splice(i,1);
    }
    if (running) {
      p.progress = .5 * (Math.min(1,b.feedTime/b.active) + b.done/b.queue.length);
      if (b.done >= b.queue.length && b.feedTime >= b.active) {
        p.status = 'ready'; p.progress = 1; paydirt.revision++;
        if (!sluiceStationOpen) showMsg('Sluice ready  [P]');
        saveNow('sluice-ready');
      }
    }
    for (i=b.flashes.length-1;i>=0;i--) {
      b.flashes[i].age+=dt;
      if (b.flashes[i].age>1.15) b.flashes.splice(i,1);
    }
    if (!sluiceStationOpen) return;
    // Discharge falls freely into the basin. Its launch velocity follows
    // the last cell of the bed, so the wheel's impact point moves.
    while (b.spill >= 1) {
      b.spill--;
      washDrop(b,972,319-Math.random()*b.h[87],b.v[87]*(.42+Math.random()*.55),50+Math.random()*20,2+Math.random()*2.8,.65,2);
    }
    b.splat += dt*(12+35*b.flow);
    while (b.splat >= 1) {
      b.splat--;
      washFroth(b,126+Math.random()*43,164-b.h[5],140,2);
      washFroth(b,1022+Math.random()*97,404,50,2);
      var z = Math.floor(1+Math.random()*8);
      washFroth(b,95+100*z,washFloor(95+100*z)-b.h[z*10-1],b.v[z*10],2);
    }
    if (b.jet) {
      b.hose += dt*90;
      while (b.hose >= 1) {
        b.hose--;
        var tx = b.jet.x, ci = washClamp(Math.floor((tx-95)*.1),0,87);
        washFroth(b,tx,washFloor(tx)-b.h[ci],70,5);
      }
    }
    for(i=b.drops.length-1;i>=0;i--) {
      var d = b.drops[i];
      d.v += dt*915; d.x+=dt*d.u; d.y+=dt*d.v; d.t-=dt;
      if (d.t<=0 || d.y>412 || (d.x<975 && d.y>washFloor(d.x))) b.drops.splice(i,1);
    }
  }
  function paydirtAdvance(dt) {
    var p = paydirt && paydirt.pending;
    if ((!p || p.status !== 'washing') && !sluiceStationOpen) return false;
    if (!Number.isFinite(dt) || dt<=0 || !paydirt || !millOpenForTrade()) return false;
    var b = washBed || (washBed=washCreate());
    b.lag += Math.min(dt,.1);
    while (b.lag >= 1/120) {
      washStep(b,p,1/120);
      b.lag -= 1/120;
    }
    if (!sluiceStationOpen) { b.spill=0; b.drops.length=0; }
    return p && p.status==='ready';
  }
