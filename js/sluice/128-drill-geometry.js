  // A cut has two boundaries in the drill's coordinate frame. At a
  // given v the material is missing between the back of the supporting
  // ledge and the face reached by the teeth. The mouths of side cuts
  // start in open air. Keep this geometry out of the save and out of the
  // terrain chunk cache, which changes only when a whole tile is removed.
  var drillOpenCells = new WeakMap();

  function drillGrain(r, c) {
    var grain = [];
    for (var g = 0; g <= 16; g++) grain.push(2 * tileHash01(r, c, 863 + g) - 1);
    return grain;
  }

  function drillLedge(s, v) {
    if (s.dy !== 1 || s.moon) return -6;
    var g = s.grain[v < 0 ? 3 : 13], t = Math.abs(v);
    var lip = 6.3 + .84 * g;
    if (t <= lip) return -6;
    if (t < lip + .5) return -6 + (t - lip) * 13;
    if (t < 9) return .5 + (t - lip - .5) * (1.7 + .48 * g) / (8.5 - lip);
    if (t < 12) return 2.2 + .48 * g + (t - 9) * (.72 + .17 * g);
    return 4.36 + .99 * g + (t - 12) * (.79 - .12 * g);
  }

  // One sample per half pixel. The front in both the artwork and the
  // material solvers is composed of the very same line segments.
  function drillProfile(s, f, advance) {
    var front = drillFront(s, f, advance), far = [], near = [];
    for (var i = 0; i <= 64; i++) {
      var j = Math.min(15, i >> 2), t = i * .25 - j;
      // Stagger where a bedding plane gives way on a steep flank.
      // Interpolation weights never depend on stroke progress, so
      // these notches cannot travel or grow back during the cut.
      if (!s.soil && (j < 4 || j >= 12)) {
        t += s.grain[(j + 7) % 17] * .21 * (1 - Math.abs(t * 2 - 1));
      }
      var u = front[j] + (front[j + 1] - front[j]) * t;
      if (s.soil) {
        // Round just the joins in loose earth. Keep stone facets sharp.
        var k = t < .5 ? j : j + 1;
        if (k > 0 && k < 16) {
          var w = .5 - Math.abs(i * .25 - k);
          u += (front[k - 1] + front[k + 1] - 2 * front[k]) * .5 * w * w;
        }
      }
      far.push(u);
      near.push(drillLedge(s, i * .5 - 16));
    }
    return {far:far, near:near};
  }

  function drillBoreGeometry(r, c) {
    var tile = world[r] && world[r][c], bore = tile && tile.bore;
    if (!bore) return null;
    var cached = drillOpenCells.get(bore);
    if (cached) return cached;
    var rows = new Uint32Array(TILE), profiles = [];
    var grain = drillGrain(r, c);
    for (var dir in bore.faces) {
      var dx = dir === 'r' ? 1 : dir === 'l' ? -1 : 0;
      var dy = dir === 'd' ? 1 : dir === 'u' ? -1 : 0;
      var soil = tile.type === 'dirt' &&
        !(dy === 1 && r === DECK_ROW && c === sluiceShaftCol() && !tile.shiny);
      var p = drillProfile({grain:grain, soil:soil, dy:dy}, bore.faces[dir], 0);
      p.dx = dx; p.dy = dy;
      p.x = (c + .5 - dx * .5) * TILE;
      p.y = (r + .5 - dy * .5) * TILE;
      profiles.push(p);
      for (var j = 0; j < TILE; j++) {
        var start = Math.max(0, Math.ceil(p.near[2 * j + 1] - .5));
        var end = Math.min(TILE, Math.ceil(p.far[2 * j + 1] - .5));
        if (end <= start) continue;
        if (dx) {
          var mask = 0xffffffff >>> (TILE - end + start);
          rows[dx > 0 ? j : 31 - j] |= mask << (dx > 0 ? start : TILE - end);
        } else {
          var bit = 1 << (dy > 0 ? 31 - j : j);
          for (var i = start; i < end; i++) rows[dy > 0 ? i : 31 - i] |= bit;
        }
      }
    }
    cached = {rows:rows, profiles:profiles};
    drillOpenCells.set(bore, cached);
    return cached;
  }

  function drillBoreRows(r, c) {
    var cell = drillBoreGeometry(r, c);
    return cell && cell.rows;
  }

  function drillBoreOpenAt(r, c, x, y) {
    var rows = drillBoreRows(r, c);
    if (!rows) return false;
    var i = Math.floor(x) - c * TILE, j = Math.floor(y) - r * TILE;
    return i >= 0 && i < TILE && j >= 0 && j < TILE && !!(rows[j] & (1 << i));
  }

  // Clockwise winding keeps intersecting tunnels open with a nonzero
  // fill. Close each strip where the two banks touch, never across rock.
  function drillBorePath(r, c, apron) {
    var cell = drillBoreGeometry(r, c);
    if (!cell) return null;
    var key = apron ? 'mouth' : 'path', limit = apron ? -6 : 0;
    if (cell[key]) return cell[key];
    var path = new Path2D();
    for (var n = 0; n < cell.profiles.length; n++) {
      var p = cell.profiles[n], first = -1;
      for (var i = 0; i <= 65; i++) {
        var low = Math.max(limit, p.near[i]);
        if (i <= 64 && p.far[i] > low) {
          if (first < 0) {
            first = i;
            path.moveTo(p.x + p.dx * low - p.dy * (i / 2 - 16), p.y + p.dy * low + p.dx * (i / 2 - 16));
          }
          path.lineTo(p.x + p.dx * p.far[i] - p.dy * (i / 2 - 16), p.y + p.dy * p.far[i] + p.dx * (i / 2 - 16));
        } else if (first >= 0) {
          for (var j = i - 1; j >= first; j--) {
            var u = Math.max(limit, p.near[j]), v = j / 2 - 16;
            path.lineTo(p.x + p.dx * u - p.dy * v, p.y + p.dy * u + p.dx * v);
          }
          path.closePath();
          first = -1;
        }
      }
    }
    return cell[key] = path;
  }

  // Wake resting material only as the mask advances. No work for the
  // full world's uncut rock or for a recoiling head on the same pixels.
  function drillBoreChanged(r, c) {
    var b = world[r][c].bore, old = drillOpenCells.get(b);
    drillOpenCells.delete(b);
    var rows = drillBoreRows(r, c);
    for (var i = 0; i < TILE; i++) {
      if (rows[i] === (old ? old.rows[i] : 0)) continue;
      if (typeof liquidDrillBoreChanged === 'function') liquidDrillBoreChanged(r, c);
      if (typeof smokeDrillBoreChanged === 'function') smokeDrillBoreChanged(r, c);
      if (typeof slimeDrillBoreChanged === 'function') slimeDrillBoreChanged(r, c);
      if (typeof snowDrillBoreChanged === 'function') snowDrillBoreChanged(r, c);
      return;
    }
    if (old) drillOpenCells.get(b).rows = old.rows;
  }
