  // Mining has one live readout. Cargo holds the itemised record (I).
  // No per-tile toast queue, and no backlog to play after a charge.
  var miningFind = null, miningWarning = null, miningDirty = false;
  var miningMode = '', miningHalfWidth = 0, miningViewW = 0;

  function miningReset() {
    miningFind = miningWarning = null;
    miningDirty = false;
    if (p3El.finds) {
      p3El.finds.hidden = true;
      p3El.finds.replaceChildren();
    }
  }

  function miningOre(unit) {
    var type = cargoType(unit), shiny = cargoShiny(unit), value = cargoUnitValue(unit);
    var same = miningFind && miningFind.art === type && miningFind.shiny === shiny && !miningFind.more;
    miningFind = {
      art: type, label: (shiny ? 'Shiny ' : '') + ORES[type].label, shiny: shiny,
      count: same ? miningFind.count + 1 : 1, value: same ? miningFind.value + value : value,
      left: shiny ? 2.7 : mineTier({type:type}).tier === 'rare' ? 2.2 : 1.65
    };
    miningDirty = true;
  }

  // Use only the units the charge actually added. A shiny vein is always
  // featured. For equal grades use the most valuable specimen in the cut.
  function miningBlast(units) {
    var best = units[0], total = 0, i;
    for (i = 0; i < units.length; i++) {
      var u = units[i];
      total += cargoUnitValue(u);
      if (cargoShiny(u) !== cargoShiny(best) ? cargoShiny(u) : cargoUnitValue(u) > cargoUnitValue(best)) best = u;
    }
    miningFind = null;
    miningOre(best);
    var count = 0;
    for (i = 0; i < units.length; i++) {
      if (cargoType(units[i]) === miningFind.art && cargoShiny(units[i]) === miningFind.shiny) count++;
    }
    miningFind.count = count;
    miningFind.more = units.length - count;
    miningFind.value = total;
    if (miningFind.more) miningFind.left = 2.7;
  }

  function miningEarth(type, first) {
    // The Sluice counter already tracks each scoop. Only introduce a new
    // stratum once, and never displace an ore find to do it.
    if (!first || miningFind) return;
    miningFind = { art:type.kind, bulk:type, label:type.name, detail:'Wash at the sluice', left:2.2 };
    miningDirty = true;
  }

  function miningFlint() {
    var count = miningFind && miningFind.art === 'flint' ? miningFind.count + 1 : 1;
    miningFind = { art:'flint', count:count, label:'Flint', detail:'Boiler striker', left:2.1 };
    miningDirty = true;
  }

  function miningNotice(text, key) {
    if (miningWarning && miningWarning.label === text) return;
    miningWarning = { label:text, key:key || 'block', left:2.3 };
    miningDirty = true;
  }

  function miningCore() {
    miningReset();
    miningFind = { art:'greatseam', label:'Core sample', value:SEAM_REWARD, reward:true, left:3 };
    miningDirty = true;
  }

  // Render the actual mineral art once, without the surrounding wall. Use
  // the ledger's sample coordinates so the same vein is recognisable in I.
  function miningSample(row) {
    var type = row.art;
    var sample = document.createElement('canvas');
    sample.width = sample.height = TILE;
    var old = ctx;
    try {
      ctx = sample.getContext('2d');
      if (row.bulk) {
        var layer = getLayerForRegion(row.bulk.minDepth, playerTownIndex());
        var pal = materialPalette(type, cacheLayerName(layer, type));
        var ramp = { out: pal.bot, shadow: pal.mid, base: pal.top, light: pal.hi || pal.warm };
        // Loose soil in a low heap, or three coarse pieces of broken stone.
        var size = type === 'stone' ? 7 : 4;
        for (var j = 0; j < (type === 'stone' ? 3 : 10); j++) {
          var x = j ? 6 + j * 11 % 21 : 16;
          drawOreGrain(x, j ? 16 + (j * 3) % 8 : 12, j ? size - 1 : size, ramp, 1, 2, j);
        }
      } else if (type === 'flint') {
        var flint = { out:'#141a22', shadow:'#263648', base:'#5d7489', light:'#b0c4c8', shine:'#eaf1e0' };
        drawOreShard(16, 15, 13, 6, -0.7, flint, 1, 1, 12);
        drawOreShard(19, 21, 9, 3, -0.34, flint, 1, 1, 14);
      } else {
        var i = ledgerOreList().indexOf(type), r = 4001 + i * 37, c = 4007 + i * 53;
        if (!drawEarlyOreAtlas(0, 0, r, c, type)) drawEarlyOreBase(0, 0, r, c, type);
      }
    } finally { ctx = old; }
    return sample;
  }

  function miningPart(el, tag, text) {
    var part = document.createElement(tag);
    part.textContent = text;
    el.appendChild(part);
  }

  function miningDraw(el) {
    miningViewW = viewW;
    var previousArt = el.firstElementChild;
    var find = miningMode === 'off' ? null : miningFind;
    el.replaceChildren();
    el.hidden = !find && !miningWarning;
    el.classList.toggle('precious', !!(find && (find.shiny || find.reward)));
    if (find) {
      // A warning takes priority on a narrow screen. Give the whole ore
      // count and value there, keeping the individual names in the hold.
      if (miningWarning && viewW < 610 && find.value && !find.reward) {
        miningPart(el, 'b', '+' + (find.count + (find.more || 0)) + ' ore');
      } else {
        var key = find.bulk ? find.bulk.id : find.art;
        var art = previousArt && previousArt.dataset.sample === key ? previousArt : miningSample(find);
        art.dataset.sample = key;
        art.setAttribute('aria-hidden', 'true');
        el.appendChild(art);
        if (find.count && (!find.more || find.count > 1)) miningPart(el, 'b', '+' + find.count);
        miningPart(el, 'span', find.label);
        if (find.more) miningPart(el, 'em', '+' + find.more + ' more');
      }
      if (find.value) {
        var price = (find.reward ? '+$' : '$') + find.value.toLocaleString('en-US');
        miningPart(el, 'strong', price + (find.more ? ' total' : ''));
      }
      if (find.detail && !miningWarning) miningPart(el, 'em', find.detail);
    }
    if (miningWarning) {
      var warning = miningWarning.label;
      if (find) warning = warning.replace('. Sell at the store.', '').replace(' lost. Cargo full.', ' lost.');
      miningPart(el, 'i', warning);
    }
    miningDirty = false;
    miningHalfWidth = 0;
  }

  // The panel line stays within the existing instrument strip. Players who
  // prefer a label by the drill get one outlined line in CSS pixels. Fall
  // back to the panel when the sky controls, a tool or the rig need the room.
  function miningPosition(el) {
    var byRig = miningMode === 'rig' && !miningWarning && !radioMsg.panelA;
    if (byRig) {
      if (!miningHalfWidth) miningHalfWidth = Math.ceil(el.offsetWidth / 2);
      var x = Math.round((player.x + PLAYER_W / 2 - cam.x) * worldScale);
      var y = Math.round((player.y - cam.y) * worldScale - Math.max(26, TILE * worldScale * 0.9));
      var edge = isMobile ? DPAD_CX - DPAD_SIZE * 0.9 : viewW;
      byRig = x - miningHalfWidth > 8 && x + miningHalfWidth < edge - 8 &&
        y >= 72 && y < viewH - consoleHeight() - 78 && !(drilling && drilling.dirVec === 'u');
      if (byRig) {
        if (el.style.left !== x + 'px') el.style.left = x + 'px';
        if (el.style.top !== y + 'px') el.style.top = y + 'px';
      }
    }
    if (!byRig && el.style.left) {
      el.style.removeProperty('left');
      el.style.removeProperty('top');
    }
    el.classList.toggle('by-rig', !!byRig);
  }

  function miningAge(dt) {
    if (miningFind && (miningFind.left -= dt) <= 0) { miningFind = null; miningDirty = true; }
    if (miningWarning && (miningWarning.left -= dt) <= 0) { miningWarning = null; miningDirty = true; }
  }

  function miningTick(dt) {
    var el = p3El.finds;
    if (!el && p3El.outdoors) {
      el = p3El.finds = document.createElement('div');
      el.id = 'hc-finds';
      el.hidden = true;
      el.setAttribute('role', 'status');
      el.setAttribute('aria-atomic', 'true');
      p3El.outdoors.appendChild(el);
    }
    if (!el || (!miningFind && !miningWarning)) return;
    if (gameOver || gameWon || bathMode || bathFading || seamCreditsOn || p3Watch) {
      miningReset();
      return;
    }
    if (shopState !== 'closed' || ledgerOpen || cargoManifestOpen || itemWheel.open) return;
    if (miningMode !== window.SluiceOptions.finds) {
      miningMode = window.SluiceOptions.finds;
      miningDirty = true;
    }
    miningAge(dt);
    if (miningDirty || miningViewW !== viewW) miningDraw(el);
    if (el.hidden) return;
    if (miningMode === 'rig' || el.style.left) miningPosition(el);
    var remaining = Math.max(miningFind && miningMode !== 'off' ? miningFind.left : 0,
      miningWarning ? miningWarning.left : 0);
    el.classList.toggle('fading', remaining < 0.2);
  }
