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

  function cargoManifestClearInput(keepFlight) {
    for (var key in keys) {
      if (keepFlight===true && /^(Arrow(Up|Down|Left|Right)|[WwAaSsDd ]|Space|Spacebar)$/.test(key)) continue;
      keys[key] = false;
    }
    if (keepFlight!==true) {
      if (typeof releaseFieldTouch === 'function') releaseFieldTouch();
      dpad.left = dpad.right = dpad.up = dpad.down = false;
      dpadTouchId = null;
    }
    touch.active = false;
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

  function cargoName(row) {
    return (row.shiny ? 'Shiny ' : '') + row.label;
  }

  // Keep secondary figures off the face of the instrument. The tooltip and
  // accessible name include the per-piece price, weight or possible find.
  function cargoDescription(row) {
    var text = cargoName(row) + ', ' + cargoCount(row.quantity, row.bulk ? 'scoop' : 'piece');
    if (row.bulk) return text + ' · ' + row.depth + ' · ' + paydirtType(row.type).loot[3].name;
    if (row.shiny) text += ' · Shiny ×' + SHINY_VALUE_MULT;
    if (row.quantity > 1) text += ' · ' + cargoPrice(row.unitValue) + ' each';
    return text + ' · ' + cargoPrice(row.total) + ' · ' + cargoCount(row.slots, 'slot') +
      (row.reserve ? ' · ' + row.reserve + ' for the boiler' : '');
  }

  function cargoTray(rows, bulk, used, cap) {
    var title = bulk ? 'Bulk' : 'Ore';
    var gauge = '<div class="hold-gauge' + (used >= cap ? ' full' : '') +
      '" title="' + cargoCount(used, bulk ? 'scoop' : 'slot') + ' of ' + cargoNumber(cap) + '">' +
      '<h3>' + title + '</h3><div class="hold-meter" aria-hidden="true" style="--ticks:' + (bulk ? 24 : cap) + '">' +
      '<i class="' + (used ? 'loaded' : '') + '" style="width:' + Math.min(100, 100 * used / cap) + '%"></i></div>' +
      '<span><b>' + cargoNumber(used) + '</b>/' + cargoNumber(cap) + '</span></div>';
    var slots = '', count = 0;
    rows.forEach(function (r, i) {
      if (!!r.bulk !== bulk) return;
      var desc = cargoDescription(r);
      slots += '<button type="button" data-stack="' + i + '" aria-pressed="false" tabindex="-1" ' +
        'aria-label="' + desc + '"><canvas width="40" height="40" aria-hidden="true"></canvas>' +
        (r.quantity > 1 ? '<b class="hold-qty">' + cargoNumber(r.quantity) + '</b>' : '') + '</button>';
      count++;
    });
    // Finish the last row of wells. Each holds one stack of any weight.
    while (!count || count % 5) { slots += '<i aria-hidden="true"></i>'; count++; }
    return '<section class="hold-tray' + (bulk ? ' earth' : '') + '">' + gauge +
      '<div class="hold-grid">' + slots + '</div></section>';
  }

  function cargoDetails(row) {
    var value;
    if (row.bulk) value = cargoCount(row.quantity, 'scoop');
    else if (row.reserve) value = cargoPrice(row.total) + ' · ' + row.reserve + ' for the boiler';
    else value = (row.quantity > 1 ? cargoNumber(row.quantity) + ' × ' + cargoPrice(row.unitValue) + ' = ' : '') +
      '<b>' + cargoPrice(row.total) + '</b>';
    return '<h3>' + cargoName(row) + '</h3><div' + (row.bulk ? ' class="earth"' : '') + '>' + value + '</div>';
  }

  function cargoManifestSelect(index, focus, hover) {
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
      view.detail.title = target.getAttribute('aria-label');
      cargoDrawBench(view.bench, target.querySelector('canvas'), view.rows[index]);
    }
    if (focus) target.focus({preventScroll:true});
    if (hover) return;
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
    var sale = 'Pump sale ' + cargoPrice(summary.sale) + (reserves.length ?
      ' · ' + cargoPrice(summary.total) + ' ore · ' + reserves.join(' + ') + ' for the boiler' : '');
    var html = '<div id="hc-hold" role="dialog" aria-modal="true" aria-label="Cargo">' +
      '<canvas class="hold-iron" aria-hidden="true"></canvas>' +
      '<header><canvas class="hold-cart" width="48" height="36" aria-hidden="true"></canvas>' +
      '<canvas class="hold-title" width="67" height="16" aria-hidden="true"></canvas>' +
      '<canvas class="hold-creek" aria-hidden="true"></canvas>' +
      '<div class="hold-value" title="' + sale + '" aria-label="' + sale + '">' +
      '<canvas width="24" height="18" aria-hidden="true"></canvas>' + cargoPrice(summary.sale) + '</div>' +
      '<button type="button" id="hold-exit" aria-label="Close cargo" aria-keyshortcuts="Escape i"></button></header>' +
      '<div class="hold-body"><div class="hold-trays">' +
      cargoTray(rows, false, summary.slots, summary.capacity) +
      cargoTray(rows, true, summary.bulk, summary.bulkCapacity) + '</div>' +
      '<div class="hold-inspect"><div class="hold-scene"><canvas width="400" height="112" aria-hidden="true"></canvas></div>' +
      '<div class="hold-detail" aria-live="polite" aria-atomic="true">' +
      (rows.length ? '' : '<h3>Empty</h3>') + '</div></div></div></div>';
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
    cargoDrawLettering(desk.querySelector('.hold-title'), desk.querySelector('.hold-value canvas'));
    view.case = desk.querySelector('.hold-iron');
    view.creek = desk.querySelector('.hold-creek');
    view.quiet = window.matchMedia('(prefers-reduced-motion: reduce)');
    view.frame = 0;
    view.next = performance.now() + 125;
    cargoDrawCase(view.case);
    view.buttons.forEach(function (b, i) {
      cargoDrawSample(b.querySelector('canvas'), rows[i]);
    });
    cargoDrawCart(desk.querySelector('.hold-cart').getContext('2d'), view.buttons);
    if (rows.length) cargoManifestSelect(0, true);
    else { cargoDrawBench(view.bench, null, null); view.close.focus({preventScroll:true}); }
    desk.addEventListener('click', cargoManifestClick);
    desk.addEventListener('pointermove', cargoManifestHover);
  }

  function cargoManifestHover(e) {
    if (e.pointerType !== 'mouse' || (!e.movementX && !e.movementY) || gamePaused || mobileLandscapeBlocked) return;
    var b = e.target.closest('[data-stack]');
    if (!b || !cargoView || cargoView.index === Number(b.dataset.stack)) return;
    cargoManifestSelect(Number(b.dataset.stack), false, true);
    if (document.activeElement !== cargoView.close) b.focus({preventScroll:true});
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
      p3El.desk.removeEventListener('pointermove', cargoManifestHover);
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

  function cargoManifestFrame(time) {
    var view = cargoView;
    if (canvas.width !== view.width || canvas.height !== view.height) {
      view.width = canvas.width;
      view.height = canvas.height;
      render();
      cargoDrawCase(view.case);
      cargoManifestSelect(view.index, false);
    }
    // The little moving parts in the lid have their own clock. There is
    // no second animation loop or timer to outlive the inspector.
    if (time >= view.next && !view.quiet.matches && view.creek.paint) {
      view.next = time + 125;
      view.creek.paint(++view.frame);
    }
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
