  /* ---- Saving a little at a time ----
     A whole save is 20 to 30 ms of work on a fast computer and 100 or more on a
     budget phone, and in town there can be one every ten seconds. So saves made
     during play are worked out in slices, after a frame has been sent:
       names    which dug-out cells keep a label
       rows     the ground, a few rows at a time
       check    again, any row that changed meanwhile
       moment   one frame that notes everything else at the same instant
       lists    the long lists of snow and water, packed a stretch at a time
       write    one string to storage
     Leaving the page still saves at once (saveNow in 047), and replaces a job
     that is under way. Both write the same format. */
  var saveJob = null, saveAgain = '';
  var SAVE_SLICE_MS = 1.2;
  var saveSeenCells = [], saveKindGrid = new Uint8Array(0), saveRowDirty = new Uint8Array(0);

  function saveSoon(reason) {
    if (!saveReady(reason)) return false;
    if (saveJob) { saveAgain = reason; return true; }
    var cells = TOTAL_ROWS * WORLD_COLS;
    if (saveKindGrid.length !== cells) { saveKindGrid = new Uint8Array(cells); saveSeenCells = new Array(cells).fill(null); saveRowDirty = new Uint8Array(TOTAL_ROWS); }
    else { saveKindGrid.fill(0); saveRowDirty.fill(0); }
    var parked = lunarActive && lunar.parkedGrid && lunar.parkedGrid.source === world ? lunar.parkedGrid.encoded : null;
    saveJob = { reason: reason, at: performance.now(), work: 0, phase: parked ? 'moment' : 'names', world: world, grid: parked, names: null, n: 0, r: 0,
      rows: [], extra: [], pal: [], palOf: Object.create(null), hpOf: [], kinds: [], kindPal: [], top: Infinity, bottom: -Infinity, lists: [], text: '', marks: null };
    if (!saveJobTimer) saveJobTimer = setTimeout(saveJobAside, 300);
    return true;
  }
  // An open menu, a pause or a phone held upright stops the frames that carry a
  // save along. What was bought there must not wait for play to go on, so a
  // timer takes over whenever no frame has worked on it for a moment.
  var saveJobTimer = 0, saveJobFrameAt = 0;
  function saveJobAside() {
    var seen = saveJobFrameAt, idle = performance.now() - seen > 250;
    if (idle && !saveJob && saveAgain) { var again = saveAgain; saveAgain = ''; saveSoon(again); }
    if (idle && saveJob) {
      var until = performance.now() + 4;
      do saveJobStep(); while (saveJob && performance.now() < until);
      saveJobFrameAt = seen;
    }
    saveJobTimer = saveJob || saveAgain ? setTimeout(saveJobAside, idle && saveJob ? 16 : 300) : 0;
  }
  // The ground changed: one row, noted by invalidateTerrainAround.
  function saveNoteRow(r) { if (saveJob && r >= 0 && r < saveRowDirty.length) saveRowDirty[r] = 1; }

  function saveJobPal(J, key) {
    var i = J.palOf[key];
    if (i === undefined) { i = J.palOf[key] = J.pal.length; J.pal.push(key); }
    return i;
  }
  function saveJobName(J, name) {
    var kind = terrainClearedKinds[name], colon = name.indexOf(':'), r = +name.slice(0, colon), c = +name.slice(colon + 1);
    if (!kind || !(r >= 0 && r < TOTAL_ROWS && c >= 0 && c < WORLD_COLS) || r % 1 || c % 1) return;
    var k = J.kinds.indexOf(kind);
    if (k < 0) k = J.kinds.push(kind) - 1;
    saveKindGrid[r * WORLD_COLS + c] = k + 1;
  }
  // One row as runs of (palette index, length). now: read the labels as they are, not as they were noted.
  function saveJobRow(J, r, now) {
    var row = world[r], out = [], extra = null, run = -1, length = 0, flat = r * WORLD_COLS, lastCell = null, last = -1;
    for (var c = 0; c <= WORLD_COLS; c++) {
      var idx = -1;
      if (c < WORLD_COLS) {
        var cell = (row ? row[c] : null) || null, at = flat + c;
        saveSeenCells[at] = cell;
        if (!cell) {
          var kind = now ? terrainClearedKinds[r + ':' + c] : saveKindGrid[at] ? J.kinds[saveKindGrid[at] - 1] : null;
          idx = saveJobPal(J, 'air:' + (kind || ''));
        } else if (cell === lastCell) idx = last;
        else {
          var type = cell.type;
          idx = saveJobPal(J, type === 'jello' && cell.jellyType ? 'jello#' + cell.jellyType : type);
          if (J.hpOf[idx] === undefined) J.hpOf[idx] = ORES[type] ? ORES[type].hp : null;
          var worn = J.hpOf[idx] !== null && cell.hp !== J.hpOf[idx];
          if (worn || cell.shiny || cell.bore) {
            if (!extra) extra = { hpx: [], shx: [], bores: [] };
            if (worn) extra.hpx.push(at, cell.hp);
            if (cell.shiny) extra.shx.push(at);
            if (cell.bore) extra.bores.push(at, cell.bore);
          } else { lastCell = cell; last = idx; }
        }
      }
      if (idx === run) { length++; continue; }
      if (length) {
        out.push(run);
        while (length >= 128) { out.push((length & 127) | 128); length >>= 7; }
        out.push(length);
      }
      run = idx; length = 1;
    }
    J.rows[r] = String.fromCharCode.apply(null, out); J.extra[r] = extra;
  }
  function saveJobGrid(J) {
    var hpx = [], shx = [], bores = [];
    for (var r = 0; r < TOTAL_ROWS; r++) {
      var e = J.extra[r];
      if (e) { hpx.push.apply(hpx, e.hpx); shx.push.apply(shx, e.shx); bores.push.apply(bores, e.bores); }
    }
    var saved = { rows: TOTAL_ROWS, cols: WORLD_COLS, pal: J.pal, rle: btoa(J.rows.join('')), hpx: hpx, shx: shx };
    if (bores.length) saved.bores = bores;
    if (lunarActive) lunar.parkedGrid = { source: world, encoded: saved };
    return saved;
  }

  // creekPack (048), a stretch at a time: 32-bit floats as 15-bit characters.
  var savePackFloat = new Float32Array(1), savePackBits = new Uint32Array(savePackFloat.buffer);
  function saveListStart(a) { return { a: a, at: 0, bits: 0, tail: 0, buf: new Uint16Array(8192), used: 0, out: [] }; }
  function saveListStep(P, count) {
    var a = P.a, end = Math.min(a.length, P.at + count), bits = P.bits, tail = P.tail, buf = P.buf, used = P.used;
    for (var i = P.at; i < end; i++) {
      savePackFloat[0] = a[i];
      var word = savePackBits[0];
      for (var half = 0; half < 2; half++) {
        tail |= (half ? word >>> 16 : word & 65535) << bits; bits += 16;
        while (bits >= 15) {
          buf[used++] = 0x400 + (tail & 32767); tail >>>= 15; bits -= 15;
          if (used === buf.length) { P.out.push(String.fromCharCode.apply(null, buf)); used = 0; }
        }
      }
    }
    P.at = end; P.bits = bits; P.tail = tail; P.used = used;
    if (end < a.length) return false;
    if (bits) buf[P.used++] = 0x400 + tail;
    P.out.push(String.fromCharCode.apply(null, buf.subarray(0, P.used)));
    P.a = null;
    return true;
  }

  // One piece of work. False when the rest should wait for the next frame.
  function saveJobAdvance(J, fresh) {
    var i, r;
    if (J.phase === 'names') {
      if (!J.names) { J.names = Object.keys(terrainClearedKinds); return true; }
      for (i = 0; i < 200 && J.n < J.names.length; i++) saveJobName(J, J.names[J.n++]);
      if (J.n >= J.names.length) { J.names = null; J.phase = 'rows'; }
      return true;
    }
    if (J.phase === 'rows') {
      for (i = 0; i < 8 && J.r < TOTAL_ROWS; i++) saveJobRow(J, J.r++, false);
      if (J.r >= TOTAL_ROWS) { J.r = 0; J.phase = 'check'; }
      return true;
    }
    if (J.phase === 'check') {
      for (i = 0; i < 24 && J.r < TOTAL_ROWS; i++, J.r++) {
        var row = world[J.r], flat = J.r * WORLD_COLS;
        for (var c = 0; c < WORLD_COLS; c++) if (((row ? row[c] : null) || null) !== saveSeenCells[flat + c]) { saveJobRow(J, J.r, true); break; }
      }
      if (J.r >= TOTAL_ROWS) J.phase = 'moment';
      return true;
    }
    if (J.phase === 'moment') {
      if (!fresh) return false;
      if (!J.grid) {
        // A tile under the drill wears in place, near the rig.
        for (r = 0; r < TOTAL_ROWS; r++) if (saveRowDirty[r] || (r >= J.top && r <= J.bottom)) saveJobRow(J, r, true);
        J.grid = saveJobGrid(J);
      }
      var env = creekParticles(saveBuild(J.grid), function (a) {
        if (!a || a.length < 64) return a;
        // Lists are packed in one order and written in another, so number them.
        return '@@sluice-list-' + (J.lists.push(saveListStart(a)) - 1) + '@@';
      });
      J.text = JSON.stringify(env); J.marks = saveMarks(); J.phase = 'lists'; J.n = 0;
      return false;
    }
    if (J.phase === 'lists') {
      if (J.n >= J.lists.length) { J.phase = 'write'; return true; }
      if (saveListStep(J.lists[J.n], 1024)) J.n++;
      return true;
    }
    if (!fresh) return false;
    var parts = J.text.split(/"@@sluice-list-(\d+)@@"/), blob = parts[0];
    if (parts.length !== J.lists.length * 2 + 1) throw new Error('Save lists do not line up');
    for (i = 1; i < parts.length; i += 2) {
      var data = J.lists[+parts[i]].out.join('');
      blob += '{"count":' + saveListCount(data) + ',"data":"' + data + '"}' + parts[i + 1];
    }
    saveJob = null;
    saveWrite(blob, J.marks, J.reason, J.work);
    return false;
  }
  function saveListCount(data) { return Math.floor(data.length * 15 / 32); }

  // After a frame has been sent.
  function saveJobStep() {
    var J = saveJob, start, fresh = true;
    saveJobFrameAt = performance.now();
    if (!J) {
      if (saveAgain && saveCooldownT <= 8.5) { var again = saveAgain; saveAgain = ''; saveSoon(again); }
      return;
    }
    if (J.world !== world || gameOver || SAVE_DISABLED) { saveJob = null; if (J.world !== world) saveAgain = J.reason; return; }
    start = performance.now();
    var at = Math.floor(player.y / TILE);
    J.top = Math.min(J.top, at - 5); J.bottom = Math.max(J.bottom, at + 6);
    try {
      while (saveJob === J && saveJobAdvance(J, fresh) && performance.now() - start < SAVE_SLICE_MS) fresh = false;
    } catch (e) { saveJob = null; saveFailed(e); }
    J.work += performance.now() - start;
  }
