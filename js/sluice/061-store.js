  // Record trade separately from cash. Buying a part, losing the rig or
  // earning money elsewhere must never close or reopen a town building.
  var MILL_TRADE = 150, BATH_TRADE = 450;
  function millOpenForTrade() {
    return !!(p3 && (p3.oldTown || p3.oreSales >= MILL_TRADE));
  }
  var bathPreview=document.documentElement.hasAttribute('data-bathhouse')||/[?&]banya=1(?:&|$)/.test(location.search);
  function bathsOpenForTrade() {
    return !!(ENABLE_BATH && (bathPreview || (p3 && (p3.oldTown || p3.oreSales >= BATH_TRADE))));
  }
  function oreQuote(unit) {
    var n=oreSlots(unit.type);
    return (unit.shiny?'Shiny ':'')+ORES[unit.type].label+'  ·  '+cargoPrice(cargoUnitValue(unit))+(n>1?'  ·  '+n+' slots':'');
  }
  function storeBalance(target) {
    return cargoPrice(Math.max(0,target-(p3.oreSales||0)));
  }
  function millClosedHint() {
    return 'Sluice closed. The store needs another '+storeBalance(MILL_TRADE)+' in ore sales to reopen it.';
  }
  function bathsClosedHint() {
    return 'Bathhouse closed. The store needs another '+storeBalance(BATH_TRADE)+' in ore sales to reopen it.';
  }
  function atStoreCounter() {
    return !!player && !bathMode && !lunarActive && !gameOver && !gameWon && playerInShopEntryArea();
  }

  // The workshop uses the same stretch of road as the counter. Both the
  // instruments and the service lights follow the actual repair condition.
  function hullPercent() {
    var max = getMaxHull();
    if (player.hull >= max) return 100;
    return Math.max(player.hull > 0 ? 1 : 0, Math.min(99, Math.round(100 * player.hull / max)));
  }
  function hullRepairing() {
    return player.hull > 0 && player.hull < getMaxHull() && Math.abs(player.vx) <= 5 && atStoreCounter();
  }
  function finishHullRepair() {
    player.hull = getMaxHull();
    player.hullHintUntil = 0;
    player.repairedUntil = p3.played + 2;
    sfxPlay('metal-latch', {gain:.55, rate:1.16});
    saveNow('hull-repair');
  }
  function hullRepairTick(dt) {
    if (player.hull >= getMaxHull()) {
      player.hullHintUntil = 0;
      return;
    }
    player.repairedUntil = 0;
    // Teach the trip home once per damaged hull, even on a resumed save.
    // These two timestamps stay on the live rig, outside the save format.
    if (!player.hullHintUntil) player.hullHintUntil = p3.played + 5;
    if (!hullRepairing()) return;
    player.hull += dt * getMaxHull() * .4;
    if (player.hull >= getMaxHull()) finishHullRepair();
  }
