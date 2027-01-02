// Fire room stock survives sales; dev supplies never debit saved resources.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

function fixture() {
  const math = Object.create(Math);
  math.random = () => 0.99;
  const notices = [], saves = [], cleared = [];
  const s = {
    document:{documentElement:{hasAttribute:()=>false}}, location:{search:''},
    gameWon:false, gameOver:false, lunarActive:false, sluiceStationOpen:false,
    nearStore:true, playerInShopEntryArea:() => s.nearStore,
    p3Pane:'', p3Open:page => { s.p3Pane=page; }, miningReset(){}, siphonAvailable:()=>true,
    PAYDIRT_TYPES:[], cargoUnitSlots:()=>1, ledgerOreList:()=>Object.keys(s.ORES),
    Math: math, window: {}, ENABLE_BATH: true, cargo: [], money: 0, oilGallons: 0, devMode: false,
    liquidCatalog: [{}], siphon: { tank: [0, 0, 0, 0, 0] }, bathMode: true, bathFading: false, gamePaused: false,
    bathRoomReady: true, bathFloorsOwned: [true, false, false, false, false],
    hearthRoomSave: () => ({ resources: s.forgeResourcesSave() }),
    ORES: { coal: { value: 5 }, iron: { value: 35 }, copper: { value: 12 }, stone: { value: 0 } },
    LIQUID_OIL_VALUE: 18,
    cargoType: u => (u && u.type) || u, cargoShiny: u => !!(u && u.shiny),
    cargoUnitValue(u) { return s.ORES[s.cargoType(u)].value * (s.cargoShiny(u) ? 3 : 1); },
    showMsg: text => notices.push(text), saveNow: why => saves.push(why), sfxPlay() {},
    TILE: 32, SKY_ROWS: 0, TOTAL_ROWS: 1, COLS: 1, world: [[{ type: 'stone' }]],
    player: { x: 1000, y: 1000 }, PLAYER_W: 22, PLAYER_H: 26,
    markTerrainCleared: (r, c) => cleared.push([r, c]),
    liquidSampleCircle: () => ({wet:0}), buildExplosion: () => ({}), bombFire() {},
    spawnMineBreak() {}, sfxPanAt: () => 0, jelloBombShove() {}, explosions: []
  };
  vm.createContext(s);
  for (const name of ['060-shop-logic', '061-store', '074-bath-service', '074-bath-silos',
    '077-hearth-materials', '079-forge-resources', '297-cargo-manifest', '313-counter']) {
    vm.runInContext(fs.readFileSync('js/sluice/' + name + '.js', 'utf8'), s);
  }
  s.p3 = {oreSales:s.BATH_TRADE};
  s.cargoManifestClearInput = () => {};
  s.bathDrainFloor = () => {};
  s.bathThermalSave = () => ({});
  s.paydirtCollect = () => {};
  s.showMsg = text => notices.push(text);
  return { s, notices, saves, cleared };
}
const freshStock = { coal: 0, methaneice: 0, amber: 0, sulfur: 0, copper: 0, malachite: 0, iron: 0, flint: 0, steel: 1 };
const units = (type, n, shiny = false) => Array.from({ length: n }, () => ({ type, shiny }));
const plain = value => JSON.parse(JSON.stringify(value));

// The counter sells exactly what the player approves. Only a separate
// bath visit can reserve regular coal for the boiler.
for (const path of ['manual', 'auto', 'counter']) {
  const { s, notices, saves } = fixture();
  s.cargo = [...units('coal', 26), ...units('iron', 10), ...units('coal', 1, true), ...units('iron', 1, true), ...units('copper', 2)];
  assert(s.forgeStockCargo());
  assert.equal(s.forgeStockCargo(), false, 'a repeated visit reserves only once');
  assert.deepEqual(plain(s.forgeStock), { ...freshStock, coal: 6 });
  assert.equal(s.cargo.filter(s.cargoShiny).length, 2);
  const quote = plain(s.cargo);
  s.bathMode = false;
  if (path==='counter') s.storeVisit();
  else s.sellCargo(path==='auto');
  assert.equal(s.p3Pane, 'counter');
  assert.equal(s.money, 0);
  assert.deepEqual(plain(s.cargo), quote, 'a quote alone cannot sell the haul');
  s.storeAction('sell');
  const expected = 20 * 5 + 10 * 35 + 3 * 5 + 3 * 35 + 2 * 12;
  assert.equal(s.cargo.length, 0, 'excess and shiny stock remain saleable');
  assert.equal(s.storeTicket.total, expected);
  assert.equal(s.money, expected);
  assert.equal(s.p3.oreSales, s.BATH_TRADE + expected);
  assert.deepEqual(plain(s.forgeStock), { ...freshStock, coal: 6 });
  s.storeAction('sell');
  assert.equal(s.money, expected, 'one receipt cannot pay twice');
  assert.equal(saves.filter(n => n==='ore-sale').length, 1);
  assert.equal(notices.filter(n => n.startsWith('Stored ')).length, 1);
  console.log('PASS bounded stock and confirmed store sale through ' + path);
}

{
  const { s, notices } = fixture();
  s.bathMode = false;
  s.p3.oreSales = s.BATH_TRADE - 10;
  s.cargo = units('coal',2);
  assert.equal(s.forgeStockCargo(),false);
  assert.equal(s.forgeReserveNeeded(s.cargo[0]),0);
  s.forgeStoneSinceFlint = 11;
  assert.equal(s.forgeStoneDrop('stone'),false);
  assert.equal(s.forgeStoneSinceFlint,11);
  s.nearStore = false;
  s.storeVisit();
  s.storeAction('sell');
  assert.equal(s.money,0);
  assert.equal(s.cargo.length,2);
  assert.equal(s.storeTicket,null);
  s.nearStore = true;
  s.storeVisit();
  s.storeAction('sell');
  assert.equal(s.storeTicket.opened,'bath');
  assert.equal(s.money,10);
  assert.equal(s.p3.oreSales,s.BATH_TRADE);
  assert.equal(s.forgeStoneDrop('stone'),true);
  s.cargo=[...units('coal',2), ...units('coal',1,true)];
  s.storeVisit();
  s.storeAction('sell');
  assert.equal(s.money,35,'coal sells at full value even with an empty boiler bin');
  assert.equal(s.forgeStock.coal,0);
  assert.equal(notices.length,0);
  console.log('PASS full coal value at the store, no remote sale and no early flint');
}

{
  const { s } = fixture();
  s.bathMode = false;
  s.p3.oreSales = s.BATH_TRADE - 16;
  s.cargo = [...units('coal', 2), ...units('coal', 1, true)];
  s.oilGallons = 1;
  s.storePrice = () => {}; // DOM repaint only.
  s.storeVisit();
  s.storeAction('keep-coal:regular');
  s.storeAction('sell');
  assert.deepEqual(plain(s.cargo), units('coal', 2), 'ordinary coal selected for later use stays aboard');
  assert.equal(s.money, 15 + s.LIQUID_OIL_VALUE);
  assert.equal(s.p3.oreSales, s.BATH_TRADE - 1, 'only the premium ore counts toward reopening');
  assert.equal(s.forgeStockCargo(), false);
  s.storeVisit();
  s.storeAction('sell');
  assert.equal(s.storeTicket.opened, 'bath');
  assert.equal(s.money, 25 + s.LIQUID_OIL_VALUE);
  assert.equal(s.cargo.length, 0);
  console.log('PASS separate sale of shiny coal, kept regular coal and oil');
}

{
  const { s } = fixture();
  s.forgeGive('coal', 23);
  s.cargo = [...units('coal', 2), ...units('iron', 1), ...units('iron', 1, true), 'iron'];
  assert.equal(s.forgeCount('iron'), 2, 'old string cargo is accepted, shiny cargo is protected');
  const before = JSON.stringify({ stock: s.forgeStock, cargo: s.cargo });
  assert.equal(s.forgeTake('iron', 3), false);
  assert.equal(JSON.stringify({ stock: s.forgeStock, cargo: s.cargo }), before, 'failed recipe spends nothing');
  assert.equal(s.forgeTake('iron', 2), true);
  assert.equal(s.forgeCount('iron'), 0);
  assert.equal(s.cargo.filter(s.cargoShiny).length, 1);
  assert.equal(s.forgeTake('coal', 25), true, 'stock and cargo form one atomic supply');
  assert.equal(s.forgeCount('coal'), 0);
  s.forgeGive('coal', 25);
  assert.equal(s.forgeCount('coal'), 25, 'returning physical fuel above the auto-reserve cap loses nothing');
  s.cargo.push(...units('coal', 2)); s.forgeStockCargo();
  assert.equal(s.forgeStock.coal, 25, 'automatic reservation stops above its cap');
  assert.equal(s.forgeCount('coal'), 27);
  for (const amount of [-1, 1.5, Infinity, NaN]) assert.equal(s.forgeTake('coal', amount), false);
  assert.equal(s.forgeGive('__proto__', 1), false);
  console.log('PASS atomic recipes, protected shiny ore, legacy cargo and lossless refunds');
}

{
  const { s } = fixture();
  s.forgeGive('coal', 3); s.forgeGive('iron', 2);
  s.cargo = [...units('coal', 2), ...units('iron', 2), ...units('coal', 1, true)];
  const before = JSON.stringify({ resources: s.forgeResourcesSave(), cargo: s.cargo });
  assert.equal(s.hearthHasTool('flint'), false);
  assert.equal(s.hearthHasTool('steel'), true, 'the boiler includes a reusable steel striker');
  s.devMode = true;
  assert.equal(s.hearthDevSupplies(), true);
  for (const type of ['coal', 'iron', 'flint']) {
    assert(s.forgeCount(type) > 100);
    assert(Number.isFinite(s.forgeCount(type)), 'virtual stock is finite');
    for (let i = 0; i < 100; i++) assert.equal(s.forgeTake(type, 10), true);
  }
  assert.equal(s.forgeCount('steel'), 1, 'dev mode keeps the real built-in striker in saved stock');
  assert.equal(s.hearthHasTool('flint'), true);
  assert.equal(s.hearthHasTool('steel'), true);
  assert.equal(s.hearthHasTool('coal'), false);
  assert.equal(s.forgeTake('steel', 1), true, 'dev tools do not require stored steel');
  for (const amount of [-1, 1.5, Infinity, NaN, '1']) assert.equal(s.forgeTake('coal', amount), false);
  assert.equal(s.forgeTake('__proto__', 1), false);
  assert.equal(JSON.stringify({ resources: s.forgeResourcesSave(), cargo: s.cargo }), before,
    'dev consumption leaves real stock, cargo, and save payload unchanged');
  s.forgeResourcesRestore(plain(s.forgeResourcesSave()));
  s.devMode = false;
  assert.equal(s.forgeCount('coal'), 5);
  assert.equal(s.forgeCount('iron'), 4);
  assert.equal(s.hearthHasTool('flint'), false);
  assert.equal(s.hearthHasTool('steel'), true);
  s.forgeGive('steel', 1);
  assert.equal(s.hearthHasTool('steel'), true, 'legacy crafted tools remain available in normal play');
  console.log('PASS unlimited dev fuel and tools without consuming or serializing virtual inventory');
}

{
  const { s } = fixture();
  s.bathSupplies[0] = 100; s.siphon.tank[0] = 120;
  assert.equal(s.bathWaterCount(), 220);
  const before = JSON.stringify({ supplies: s.bathSupplies, tank: s.siphon.tank });
  assert.equal(s.bathTakeWater(221), false);
  for (const amount of [-1, 1.5, Infinity, NaN, '1']) assert.equal(s.bathTakeWater(amount), false);
  assert.equal(JSON.stringify({ supplies: s.bathSupplies, tank: s.siphon.tank }), before,
    'insufficient or invalid water withdrawals spend nothing');
  assert.equal(s.bathTakeWater(200), true);
  assert.equal(s.bathSupplies[0], 0, 'recovered water is consumed first');
  assert.equal(s.siphon.tank[0], 20, 'the tank covers only the remainder');
  s.bathBasinCount = () => 0;
  assert.equal(s.bathAddWater(), true);
  assert.equal(s.bathPour, 20, 'the bath queues only available water');
  assert.equal(s.bathWaterCount(), 0);
  assert.equal(s.bathAddWater(), false);
  console.log('PASS normal water conservation and atomic bath transfers');
}

{
  const { s } = fixture();
  s.bathSupplies[0] = 17; s.siphon.tank[0] = 23;
  const before = JSON.stringify({ supplies: s.bathSupplies, tank: s.siphon.tank });
  s.devMode = true;
  assert.equal(s.bathWaterCount(), s.BATH_MAX_WATER);
  for (let i = 0; i < 100; i++) assert.equal(s.bathTakeWater(200), true);
  for (const amount of [-1, 1.5, Infinity, NaN, '1']) assert.equal(s.bathTakeWater(amount), false);
  s.bathBasinCount = () => 0;
  assert.equal(s.bathAddWater(), true);
  assert.equal(s.bathPour, s.BATH_MAX_WATER);
  // The open tub can spill. BATH_MAX_WATER now sets the size of each dev pour.
  assert.equal(s.bathAddWater(), true);
  assert.equal(s.bathPour, 2 * s.BATH_MAX_WATER);
  const saved = s.bathServiceSave();
  assert.equal(saved.pour, 2 * s.BATH_MAX_WATER);
  assert.equal(saved.supplies[0], 17, 'saved water records real inventory');
  assert.equal(JSON.stringify({ supplies: s.bathSupplies, tank: s.siphon.tank }), before);
  assert(!JSON.stringify([saved.pour, saved.supplies, saved.silos]).includes('null'), 'save payload contains no non-finite virtual water');
  s.bathPour = 0;
  s.bathBasinCount = () => s.BATH_MAX_WATER - 123;
  assert.equal(s.bathAddWater(), true);
  assert.equal(s.bathPour, s.BATH_MAX_WATER, 'the dev pour is independent of existing basin water');
  s.devMode = false;
  assert.equal(s.bathWaterCount(), 40);
  assert.equal(s.bathTakeWater(200), false, 'normal costs resume immediately');
  console.log('PASS unlimited dev water, queued pours, preserved tank and finite serialization');
}

{
  const { s } = fixture();
  assert.equal(s.forgeStoneDrop('dirt'), false);
  assert.equal(s.forgeStoneDrop('iron'), false);
  assert.equal(s.forgeStoneSinceFlint, 0);
  for (let i = 0; i < 11; i++) assert.equal(s.forgeStoneDrop('stone'), false);
  const pending = plain(s.forgeResourcesSave());
  s.forgeResourcesRestore(pending);
  assert.equal(s.forgeStoneDrop('stone'), true, 'first flint guaranteed after twelve real stone breaks across a reload');
  assert.equal(s.forgeStock.flint, 1);
  s.Math.random = () => 0;
  assert.equal(s.forgeStoneDrop('stone'), true, 'ordinary random drop works');
  assert.equal(s.forgeStoneDrop('stone'), true);
  assert.equal(s.forgeStoneDrop('stone'), false, 'durable flint inventory stays bounded');
  assert.equal(s.forgeStock.flint, 3);
  s.forgeGive('steel', 1); s.forgeGive('coal', 31);
  const saved = plain(s.forgeResourcesSave());
  s.forgeResourcesReset();
  assert.equal(s.forgeCount('steel'), 1);
  s.forgeResourcesRestore(saved);
  assert.deepEqual(plain(s.forgeResourcesSave()), saved);
  s.forgeResourcesRestore();
  assert.deepEqual(plain(s.forgeStock), freshStock, 'older saves receive the built-in striker');
  s.forgeResourcesRestore({ stock: { coal: 6, iron: 7, flint: 1, steel: 0 }, stoneSinceFlint: 8 });
  assert.deepEqual(plain(s.forgeStock), { ...freshStock, coal: 6, iron: 7, flint: 1 }, 'migration preserves old stock and supplies the retired forge reward');
  const migrated = plain(s.forgeResourcesSave());
  s.forgeResourcesRestore(migrated);
  assert.deepEqual(plain(s.forgeResourcesSave()), migrated, 'repeated restores do not duplicate supplies');
  console.log('PASS bounded flint discovery, progress persistence and additive save defaults');
}

{
  const { s, cleared, saves } = fixture();
  s.forgeStoneSinceFlint = 11;
  s.detonateBomb({ size: 'small', r: 0, c: 0 });
  assert.equal(s.world[0][0], null);
  assert.equal(cleared.length, 1);
  assert.equal(s.forgeStock.flint, 1, 'the actual bomb destruction path collects stone flint');
  assert(saves.includes('forge-flint'));
  s.detonateBomb({ size: 'small', r: 0, c: 0 });
  assert.equal(s.forgeStock.flint, 1, 'already cleared terrain cannot grant a second drop');
  console.log('PASS actual bomb collection and no duplicate drops');
}

{
  const { s } = fixture();
  s.ENABLE_BATH = false;
  s.cargo = units('coal', 2);
  s.bathMode = false;
  s.sellCargo(false);
  s.storeAction('sell');
  assert.equal(s.money, 10, 'disabled bath does not reserve mining income');
  assert.equal(s.forgeStock.coal, 0);
  s.forgeStoneSinceFlint = 11;
  assert.equal(s.forgeStoneDrop('stone'), false);
  assert.equal(s.forgeStock.flint, 0);
  console.log('PASS feature toggle preserves ordinary mining and sale behavior');
}
