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
  function storeBearing() {
    var dx=(nearestTownStationCol()+.5)-(player.x+PLAYER_W/2)/TILE;
    return Math.abs(dx)<2.5?'Land by the red store':(dx>0?'→  ':'←  ')+'Red store  ·  '+Math.round(Math.abs(dx))+' m';
  }
