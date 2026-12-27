  // ===== Cargo manifest: inspect the current haul, without changing it =====
  // The console hatch and I open this page. It owns input and freezes the
  // mine while open; the pause overlay remains the owner on focus loss.
  var cargoManifestOpen = false;
  var cargoView = null;

  function cargoManifestCanOpen() {
    return !gamePaused && !mobileLandscapeBlocked && !p3Pane && !bathFading && !gameOver && !gameWon && !shopOpen &&
      shopState === 'closed' && !ledgerOpen && !itemWheel.open &&
      !(typeof sluiceStationOpen !== 'undefined' && sluiceStationOpen) &&
      !(typeof bathMode !== 'undefined' && bathMode) &&
      !seamCreditsOn && !seamExtractTiles && introPhase === 'done';
  }

  function cargoManifestClearInput() {
    for (var key in keys) keys[key] = false;
    dpad.left = dpad.right = dpad.up = dpad.down = false;
    touch.active = false;
    dpadTouchId = null;
    shopTapCandidate = null;
    shopDrag = null;
    restartConfirmT = 0;
    if (player) player.thrusting = false;
    if (itemWheel.open) closeItemWheel(false);
    var drill = drillSfx();
    try {
      if (drill && drill.stop) drill.stop();
      if (typeof SluiceAudio !== 'undefined' && SluiceAudio) {
        if (SluiceAudio.flight) SluiceAudio.flight({ spool: 0, climb: 0, fx: player ? player.fx : {}, dt: 0 });
        if (SluiceAudio.fall) SluiceAudio.fall(false);
      }
      // Re-arm the edge so a still-falling rig restores its filter on exit.
      if (typeof _audio !== 'undefined' && _audio) _audio.falling = false;
    } catch (e) { /* an audio device failure must not block the inspector */ }
    drillSfxActive = false;
    drillSfxMat = null;
    drillSfxStopT = 0;
  }

  function cargoManifestRows() {
    var groups = {}, rows = [];
    var oreOrder = ledgerOreList();
    for (var i = 0; i < cargo.length; i++) {
      var unit = cargo[i], type = cargoType(unit), shiny = cargoShiny(unit);
      var key = type + ':' + (shiny ? 'shiny' : 'regular');
      var row = groups[key];
      if (!row) {
        var def = ORES[type];
        row = groups[key] = { key: key, type: type, shiny: shiny,
          label: def ? def.label || type : 'Unknown mineral', quantity: 0,
          unitSlots: cargoUnitSlots(unit), slots: 0,
          unitValue: cargoUnitValue(unit), total: 0, reserve: 0,
          specimenIndex: Math.max(0, oreOrder.indexOf(type)) };
        rows.push(row);
      }
      row.quantity++;
      if (row.reserve < forgeReserveNeeded(unit)) row.reserve++;
      row.slots += cargoUnitSlots(unit);
      row.total += cargoUnitValue(unit);
    }
    rows.sort(function (a, b) {
      // The largest contribution to this haul is already on the scale at open.
      return b.total - a.total || a.specimenIndex - b.specimenIndex || Number(b.shiny) - Number(a.shiny);
    });
    // Unwashed material uses the bulk bin. It never takes mineral slots or
    // contributes a guessed sale price to the ore haul.
    for (var p = 0; p < PAYDIRT_TYPES.length; p++) {
      var material = PAYDIRT_TYPES[p], amount = paydirt.held[material.id] || 0;
      if (!amount) continue;
      rows.push({ key: 'bulk:' + material.id, type: material.id, bulk: true,
        label: material.label, quantity: amount, unitSlots: 0, slots: 0,
        unitValue: 0, total: 0, color: material.color, kind: material.kind,
        depth: material.depth, specimenIndex: p });
    }
    return rows;
  }

  function cargoManifestSummary(rows) {
    rows = rows || cargoManifestRows();
    var total = 0, withheld = 0;
    for (var i = 0; i < rows.length; i++) {
      total += rows[i].total;
      if (rows[i].reserve) withheld += rows[i].unitValue * rows[i].reserve;
    }
    return { quantity: cargo.length, slots: cargoUsed(), capacity: maxCargo, total: total, sale: total - withheld,
      bulk: paydirtUsed(), bulkCapacity: paydirtCapacity(), stored: paydirtStored() };
  }

  function cargoNumber(n) { return n.toLocaleString('en-US'); }
  function cargoPrice(n) { return '$' + cargoNumber(n); }
  function cargoCount(n, unit) { return cargoNumber(n) + ' ' + unit + (n === 1 ? '' : 's'); }

  function cargoTray(rows, bulk, used, cap) {
    var title = bulk ? 'Bulk bin' : 'Ore';
    var gauge = '<div class="hold-gauge' + (used >= cap ? ' full' : '') + '">' +
      p3Icon(bulk ? 'scoop' : 'prism') + '<h3>' + title + '</h3>' +
      '<div class="hold-meter" aria-hidden="true" style="--ticks:' + (bulk ? 30 : cap) + '">' +
      '<i style="width:' + Math.min(100, 100 * used / cap) + '%"></i></div>' +
      '<span><b>' + cargoNumber(used) + '</b> / ' + cargoNumber(cap) + (bulk ? ' scoops' : ' slots') + '</span></div>';
    var slots = '';
    rows.forEach(function (r, i) {
      if (!!r.bulk !== bulk) return;
      var name = (r.shiny ? 'Shiny ' : '') + r.label;
      var quantity = cargoCount(r.quantity, bulk ? 'scoop' : 'piece');
      slots += '<button type="button" data-stack="' + i + '" aria-pressed="false" tabindex="-1" ' +
        'aria-label="' + name + ', ' + quantity + (bulk ? '' : ', ' + cargoPrice(r.total)) + '">' +
        '<canvas width="40" height="40" aria-hidden="true"></canvas>' +
        '<span class="hold-qty">×' + cargoNumber(r.quantity) + '</span>' +
        '<span class="hold-name">' + name + '</span>' +
        (bulk ? '' : '<b class="hold-price">' + cargoPrice(r.total) + '</b>') + '</button>';
    });
    return '<section class="hold-tray' + (bulk ? ' earth' : '') + '">' + gauge +
      (slots ? '<div class="hold-grid">' + slots + '</div>' :
        '<p class="hold-vacant">' + (bulk ? 'Drill dirt or stone to fill the bin.' : 'Mine a mineral seam to collect ore.') + '</p>') + '</section>';
  }

  function cargoDetails(row) {
    function line(label, value) {
      return '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>';
    }
    var body, grade;
    if (row.bulk) {
      var material = paydirtType(row.type);
      grade = 'Unwashed';
      body = line('Quantity', cargoCount(row.quantity, 'scoop')) +
        line('Depth range', row.depth) + line('May yield', material.loot[3].name);
    } else {
      grade = row.shiny ? 'Shiny ×' + SHINY_VALUE_MULT : cargoCount(row.quantity, 'piece');
      var slots = cargoCount(row.slots, 'slot') + (row.quantity > 1 ? ' (' + row.unitSlots + ' each)' : '');
      body = line('Unit price', cargoPrice(row.unitValue)) +
        line('Space used', slots) +
        line('Stack value', cargoPrice(row.total));
    }
    return '<div class="hold-nameplate"><h3>' + row.label + '</h3><small>' + grade +
      '</small></div><dl>' + body + '</dl>';
  }

  function cargoManifestSelect(index, focus) {
    var view = cargoView;
    if (!view || !view.rows.length) return;
    index = Math.max(0, Math.min(view.rows.length - 1, index));
    var target = view.buttons[index];
    if (view.index !== index) {
      var old = view.buttons[view.index];
      if (old) { old.tabIndex = -1; old.setAttribute('aria-pressed', 'false'); }
      view.index = index;
      target.tabIndex = 0;
      target.setAttribute('aria-pressed', 'true');
      view.detail.innerHTML = cargoDetails(view.rows[index]);
      view.detail.scrollTop = 0;
      cargoDrawBench(view.bench, target.querySelector('canvas'), view.rows[index]);
    }
    if (focus) target.focus({preventScroll:true});
    // Keep the selected specimen visible without moving the page around the game.
    var item = target.getBoundingClientRect(), tray = view.trays.getBoundingClientRect();
    if (item.top === view.buttons[0].getBoundingClientRect().top) view.trays.scrollTop = 0;
    else if (item.top < tray.top) view.trays.scrollTop += item.top - tray.top - 4;
    else if (item.bottom > tray.bottom) view.trays.scrollTop += item.bottom - tray.bottom + 4;
  }

  function cargoManifestBuild() {
    var desk = p3El.desk, rows = cargoManifestRows(), summary = cargoManifestSummary(rows);
    var reserves = rows.filter(function (r) { return r.reserve; }).map(function (r) {
      return r.reserve + ' ' + r.label.toLowerCase();
    });
    var status = reserves.length ? 'Pump sale <b>' + cargoPrice(summary.sale) + '</b> · ' +
      reserves.join(' + ') + ' for the boiler' : 'Dock at the pump to sell ore and unload the bin.';
    var html = '<div id="hc-hold" class="hc-window" role="dialog" aria-modal="true" aria-labelledby="hold-title">' +
      '<header><canvas class="hold-cart" width="48" height="36" aria-hidden="true"></canvas>' +
      '<h2 id="hold-title">Cargo hold</h2><div class="hold-value"><small>Ore value</small><b>' + cargoPrice(summary.total) +
      '</b></div><button type="button" id="hold-exit" aria-label="Close cargo" aria-keyshortcuts="Escape i">' +
      p3Icon('close') + '</button></header><div class="hold-body' + (rows.length ? '' : ' vacant') + '">' +
      '<div class="hold-trays">' + cargoTray(rows, false, summary.slots, summary.capacity) +
      cargoTray(rows, true, summary.bulk, summary.bulkCapacity) + '</div>' +
      '<div class="hold-inspect"><div class="hold-scene"><canvas width="400" height="112" aria-hidden="true"></canvas></div>' +
      '<div class="hold-detail" aria-live="polite" aria-atomic="true">' +
      (rows.length ? '' : '<h3>Your hold is empty.</h3><p>Ore and bulk travel separately.</p>') +
      '</div></div></div><footer><div>' + p3Icon('pump') + '<span>' + status + '</span></div>' +
      '<div>' + p3Icon('mark') + '<span><b>' + cargoCount(summary.stored, 'scoop') + '</b> at the mill</span></div></footer></div>';
    desk.innerHTML = html;
    desk.hidden = false;
    p3El.game.hidden = true;
    p3UI.hidden = false;
    var view = cargoView = {
      rows:rows, index:-1, width:canvas.width, height:canvas.height,
      buttons:desk.querySelectorAll('[data-stack]'), trays:desk.querySelector('.hold-trays'),
      close:desk.querySelector('#hold-exit'), detail:desk.querySelector('.hold-detail'),
      bench:desk.querySelector('.hold-scene canvas')
    };
    cargoDrawCart(desk.querySelector('.hold-cart').getContext('2d'), rows.length > 0);
    view.buttons.forEach(function (b, i) {
      cargoDrawSample(b.querySelector('canvas'), rows[i]);
    });
    if (rows.length) cargoManifestSelect(0, true);
    else { cargoDrawBench(view.bench, null, null); view.close.focus({preventScroll:true}); }
    desk.addEventListener('click', cargoManifestClick);
  }

  function cargoManifestClick(e) {
    if (!cargoView || gamePaused || mobileLandscapeBlocked) return;
    if (e.target === p3El.desk || e.target.closest('#hold-exit')) { cargoManifestToggle(); return; }
    var b = e.target.closest('[data-stack]');
    if (b) {
      if (cargoView.index !== Number(b.dataset.stack)) sfxPlay('ui-click', {gain:0.4});
      cargoManifestSelect(Number(b.dataset.stack), true);
    }
  }

  function cargoManifestToggle() {
    if (!cargoManifestOpen && !cargoManifestCanOpen()) return false;
    cargoManifestOpen = !cargoManifestOpen;
    cargoManifestClearInput();
    canvas.style.cursor = '';
    if (cargoManifestOpen) {
      if (!p3UI) p3Build();
      canvas.parentNode.classList.add('inspecting-cargo');
      surfaceSlimeGrabEnd(undefined, true);
      p3Jet.pointer = null;
      siphonStop();
      cargoManifestBuild();
    } else {
      canvas.parentNode.classList.remove('inspecting-cargo');
      p3El.desk.removeEventListener('click', cargoManifestClick);
      p3El.desk.hidden = true;
      p3El.desk.innerHTML = '';
      p3El.game.hidden = false;
      p3LastHud = 0;
      cargoView = null;
      if (!gamePaused) canvas.focus({preventScroll:true});
      lastTime = performance.now();
      simDebt = 0;
    }
    sfxPlay('ui-click');
    return cargoManifestOpen;
  }

  function cargoManifestResize() {
    if (canvas.width === cargoView.width && canvas.height === cargoView.height) return;
    cargoView.width = canvas.width;
    cargoView.height = canvas.height;
    render();
    cargoManifestSelect(cargoView.index, false);
  }

  // Tab rotates between the selected stack and Close. Arrow keys and the
  // controller move within the trays, including across unequal row lengths.
  function cargoManifestInput(e) {
    var view = cargoView;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      var button = view.buttons[view.index];
      (button && document.activeElement === view.close ? button : view.close).focus({preventScroll:true});
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && p3El.desk.contains(e.target)) return;
    e.preventDefault();
    if (!e.repeat || e.key.indexOf('Arrow') === 0) cargoManifestKeyDown(e.key);
  }

  function cargoManifestKeyDown(key) {
    if (!cargoManifestOpen) return;
    if (key === 'Escape' || key === 'i' || key === 'I' || key === 'x' || key === 'X') {
      cargoManifestToggle();
      return;
    }
    var view = cargoView, buttons = view.buttons, at = view.index;
    if (!buttons.length) return;
    var dir = key === 'ArrowUp' || key === 'PageUp' ? -1 : 1;
    if (key === 'Home') at = 0;
    else if (key === 'End') at = buttons.length - 1;
    else if (key === 'ArrowLeft') at--;
    else if (key === 'ArrowRight') at++;
    else if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'PageUp' || key === 'PageDown') {
      var pos = buttons[at].getBoundingClientRect(), target = pos.left + pos.width / 2;
      var distance = key.indexOf('Page') === 0 ? view.trays.clientHeight : pos.height;
      var best = Infinity;
      for (var i = at + dir; buttons[i]; i += dir) {
        var box = buttons[i].getBoundingClientRect(), dy = (box.top - pos.top) * dir;
        if (dy <= 0) continue;
        var score = 4 * Math.abs(dy - distance) + Math.abs(box.left + box.width / 2 - target);
        if (score < best) { best = score; at = i; }
        if (dy > distance + pos.height) break;
      }
    } else return;
    cargoManifestSelect(at, true);
  }
