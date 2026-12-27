  // Pickups belong to the instruments. The tile still shatters where the
  // drill hits, but zoom, smoke, water and the light mask cannot touch type.
  // A row owns one material/grade and counts only successful transfers.
  var miningRows = [];
  var miningDirty = false, miningRight = false;

  function miningReset() {
    miningRows.length = 0;
    miningDirty = miningRight = false;
    if (p3El.finds) {
      p3El.finds.hidden = true;
      p3El.finds.replaceChildren();
    }
  }

  function miningAdd(key, label, art, rank, seconds, value, detail) {
    var row = miningRows.find(function (item) { return item.key === key; });
    if (!row) {
      row = { key: key, label: label, art: art, rank: rank, seconds: seconds,
        count: 0, value: 0, detail: detail, left: 0, node: null };
      miningRows.push(row);
      // A charge can hit nine tiles on one tick. Show the best finds first,
      // keeping equal ranks in collection order even as quantities update.
      miningRows.sort(function (a, b) { return b.rank - a.rank; });
    }
    row.count++;
    row.value += value || 0;
    row.left = row.seconds;
    miningDirty = true;
    return row;
  }

  function miningOre(unit) {
    var type = cargoType(unit), shiny = cargoShiny(unit), value = cargoUnitValue(unit);
    var rare = mineTier({ type: type }).tier === 'rare';
    var row = miningAdd(type + (shiny ? ':shiny' : ''), ORES[type].label, type,
      (shiny ? 100000 : 100) + value, shiny ? 4 : rare ? 3.3 : 2.6, value);
    row.shiny = shiny;
  }

  function miningEarth(type, first) {
    var row = miningAdd('bulk:' + type.id, type.name, type.kind, first ? 30 : 10,
      first ? 3.4 : 1.7, 0, first ? 'Wash at the surface sluice' : '');
    row.bulk = type;
  }

  function miningFlint() {
    miningAdd('flint', 'Flint', 'flint', 20000, 3.6, 0, 'Use with the boiler striker');
  }

  function miningNotice(text, key) {
    key = key || 'block';
    // Holding a blocked direction must not restart a warning every frame.
    var active = miningRows.findIndex(function (r) { return r.key === key; });
    if (active >= 0) {
      if (miningRows[active].label === text) return;
      miningRows.splice(active, 1);
    }
    miningAdd(key, text, 'warning', 1000000, 2.8);
  }

  function miningCore() {
    miningReset();
    miningAdd('core', 'Core sample', 'greatseam', 1, 4, SEAM_REWARD);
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

  function miningRowNode(row) {
    var el = document.createElement('div');
    el.className = 'hc-find' + (row.shiny || row.key === 'core' ? ' precious' : '') +
      (row.bulk && !row.detail ? ' rubble' : '') + (row.art === 'warning' ? ' blocked' : '');
    var icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    if (row.art === 'warning') {
      icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3 1 21h22ZM12 9v6m0 2v2"/></svg>';
    } else {
      icon.appendChild(miningSample(row));
    }
    el.appendChild(icon);
    if (row.art !== 'warning' && row.key !== 'core') {
      row.qty = document.createElement('b');
      el.appendChild(row.qty);
    }
    var name = document.createElement('span');
    if (row.shiny) {
      var grade = document.createElement('small');
      grade.textContent = 'Shiny';
      name.appendChild(grade);
    }
    name.append(row.label);
    if (row.detail) {
      var hint = document.createElement('small');
      hint.textContent = row.detail;
      name.appendChild(hint);
    }
    el.appendChild(name);
    if (row.value) {
      row.price = document.createElement('strong');
      el.appendChild(row.price);
    }
    return el;
  }

  function miningDraw(el, limit) {
    // Keep a running count in place, including its specimen. Never replay
    // the entrance animation for every scoop or rebuild a row per frame.
    var n = Math.min(limit, miningRows.length);
    // Remove retired rows first so the ones below them keep their place
    // in the DOM and don't replay their entrance on a neighbour's exit.
    for (var k = el.children.length - 1; k >= 0; k--) {
      var item = el.children[k];
      if (!miningRows.some(function (r, index) { return index < n && r.node === item; })) item.remove();
    }
    for (var i = 0; i < n; i++) {
      var row = miningRows[i];
      if (!row.node) row.node = miningRowNode(row);
      if (row.qty) p3Text(row.qty, '+' + row.count);
      if (row.price) p3Text(row.price, (row.key === 'core' ? '+$' : '$') + row.value.toLocaleString('en-US'));
      row.node.classList.toggle('fading', row.left <= 0.22);
      if (el.children[i] !== row.node) el.insertBefore(row.node, el.children[i] || null);
    }
    el.hidden = !n;
    miningDirty = false;
  }

  // Positions are in the same CSS pixels as the instrument rail, outside
  // the central drill path. The left side leaves room for the touch wheel.
  var miningTop = 0, miningLimit = 0, miningX = 0, miningWidth = 0;
  function miningTick(dt) {
    // Mount the live region empty alongside the instruments before the
    // first pickup. It inherits their visibility in menus and watch mode.
    var el = p3El.finds;
    if (!el && p3El.outdoors) {
      el = p3El.finds = document.createElement('div');
      el.id = 'hc-finds';
      el.hidden = true;
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.setAttribute('aria-atomic', 'false');
      p3El.outdoors.appendChild(el);
    }
    if (!el || !miningRows.length) return;
    if (gameOver || gameWon || bathMode || bathFading || seamCreditsOn || p3Watch) {
      miningReset();
      return;
    }
    if (shopState !== 'closed' || ledgerOpen || cargoManifestOpen || itemWheel.open) return;
    var short = viewH < 550 || viewW < 870;
    var width = short ? Math.max(214, Math.min(274, viewW * 0.40 - 8)) :
      Math.max(326, Math.min(390, viewW * 0.262));
    width = Math.min(viewW - 20, Math.round(width));
    var gap = short ? Math.min(viewW * 0.10, 104) : Math.min(viewW * 0.12, 240);
    var rigX = (player.x + PLAYER_W * 0.5 - cam.x) * worldScale;
    var rigY = (player.y + PLAYER_H * 0.5 - cam.y) * worldScale;
    var end = isMobile ? DPAD_CX - DPAD_SIZE * 0.9 - 8 : viewW - 10;
    var clearance = PLAYER_W * worldScale / 2 + 16;
    // The camera stops following at the map edges. Switch sides only when
    // needed, with a margin so the stack doesn't hop back and forth.
    var right = rigX < width + clearance + (miningRight ? 30 : 10);
    var x = right ? Math.min(viewW * 0.5 + gap, end - width) :
      Math.max(10, Math.min(viewW * 0.5 - gap, rigX - clearance) - width);
    x = Math.max(10, Math.round(x));
    var top = short ? 60 : Math.round(viewH * 0.28);
    var message = radioMsg.cur || radioMsg.show;
    if (message && radioMsg.panelA > 0) top = Math.max(top, 78 + radioMsgLayout(message.text).h);
    var bottom = Math.floor(viewH - consoleHeight() - (viewH <= 480 ? 62 : 132));
    var pitch = short ? 44 : 66;
    // When the rig and touch pad leave no full side lane, use only the
    // space above the cab. Never count down behind a radio warning.
    if (x < rigX + clearance && x + width > rigX - clearance) {
      bottom = Math.min(bottom, rigY - PLAYER_H * worldScale / 2 - 6);
    }
    var limit = Math.min(4, Math.floor((bottom - top + 4) / pitch));
    if (limit < 1 && message && radioMsg.panelA > 0) {
      el.hidden = true;
      return;
    }
    limit = Math.max(1, limit);
    if (miningX !== x || miningWidth !== width || miningTop !== top || miningLimit !== limit ||
        miningRight !== right || el.hidden || short !== el.classList.contains('compact')) {
      miningX = x; miningWidth = width;
      miningTop = top; miningRight = right; miningLimit = limit;
      el.style.left = x + 'px';
      el.style.width = width + 'px';
      el.style.top = top + 'px';
      el.classList.toggle('right', right);
      el.classList.toggle('compact', short);
      miningDirty = true;
    }
    miningAge(dt, limit);
    if (miningDirty) miningDraw(el, limit);
  }

  function miningAge(dt, limit) {
    // Only visible finds spend their reading time. A crowded charge gets a
    // quicker cadence. Overflow is bounded by the number of distinct items;
    // never throw away an unread name, count or value to make room.
    var busy = miningRows.length > limit;
    for (var i = Math.min(limit, miningRows.length) - 1; i >= 0; i--) {
      var row = miningRows[i], before = row.left;
      if (busy) row.left = Math.min(row.left, row.shiny ? 2.8 : 2.1);
      row.left -= dt;
      if (before > 0.22 && row.left <= 0.22) miningDirty = true;
      if (row.left <= 0) {
        miningRows.splice(i, 1);
        miningDirty = true;
      }
    }
  }
