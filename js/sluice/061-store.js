  // Record trade separately from cash. Buying a part, losing the rig or
  // earning money elsewhere must never close or reopen a town building.
  var MILL_TRADE = 150, BATH_TRADE = 1000;
  function millOpenForTrade() {
    return !!(p3 && (p3.oldTown || p3.oreSales >= MILL_TRADE));
  }
  var bathPreview=document.documentElement.hasAttribute('data-bathhouse')||/[?&]banya=1(?:&|$)/.test(location.search);
  function bathsOpenForTrade() {
    return !!(ENABLE_BATH && (bathPreview || (p3 && (p3.oldTown || p3.legacyBath || p3.oreSales >= BATH_TRADE))));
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
    if (!ENABLE_BATH) return 'Turn on Banya bathhouse in Options.';
    return 'Bathhouse closed. The store needs another '+storeBalance(BATH_TRADE)+' in ore sales to reopen it.';
  }
  function atStoreCounter() {
    return !!player && !bathMode && !lunarActive && !gameOver && !gameWon && playerInShopEntryArea();
  }

  function hullPercent() {
    var max = getMaxHull();
    if (player.hull >= max) return 100;
    return Math.max(player.hull > 0 ? 1 : 0, Math.min(99, Math.round(100 * player.hull / max)));
  }
  // One dollar covers up to four missing points, even on a reinforced rig.
  function hullRepairPrice() {
    return Math.ceil(Math.max(0, getMaxHull() - player.hull) / 4);
  }
  function buyHullRepair() {
    if (p3Pane !== 'counter' || !atStoreCounter() || player.hull <= 0) return false;
    var price = hullRepairPrice();
    if (!price || money < price) return false;
    money -= price;
    player.hull = getMaxHull();
    p3Message = 'Hull repaired for ' + cargoPrice(price) + '.';
    sfxPlay('ui-confirm');
    saveNow('hull-repair');
    return true;
  }
