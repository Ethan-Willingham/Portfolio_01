  // ====== MINE BREAK FX ====================================================
  // Block-break feedback ported from the mine-lab.html chooser. Subtle,
  // physical debris: angular rock chips that collide with the terrain via
  // solidAt(), bounce + settle, plus fine grit, a brief dust puff, and a
  // material-hued flash/ring reserved for high-value ore (the 'rare' tier,
  // value >= 800) so common mining (dirt/stone/low ore) stays debris-only.
  // Tier (soft/hard/ore/rare) is derived from the tile's ORES entry. The
  // 'hard' (stone) and 'ore' (low-value) tiers spawn chips/grit/dust like
  // 'soft', just faster/more; only 'rare' adds the bloom + sparks.
  // Drawn in world space in the entity pass (after explosions). Flat faces
  // keep the tiny chips legible; only the dust and rare-ore flash are soft.
  // Drill breaks add the splitting faces from 129 and a short local
  // release at the teeth. Blast breaks retain the original radial spray.
  var mineChips = [], mineGrit = [], mineDust = [], mineFlashes = [];
  function mineRand(a, b) { return a + Math.random() * (b - a); }
  function mineHexRGB(h) { var n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mineShade(h, amt) { var c = mineHexRGB(h), f = amt < 0 ? 0 : 255, t = Math.abs(amt);
    return 'rgb(' + Math.round(c[0] + (f - c[0]) * t) + ',' + Math.round(c[1] + (f - c[1]) * t) + ',' + Math.round(c[2] + (f - c[2]) * t) + ')'; }
  function mineRgba(h, a) { var c; if (h.charAt(0) === '#') c = mineHexRGB(h); else { var m = h.match(/(\d+)\D+(\d+)\D+(\d+)/); if (!m) return h; c = [+m[1], +m[2], +m[3]]; } return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function mineTier(tile) {
    var type = tile && tile.type, def = ORES[type], val = def ? def.value : 0, color = def ? def.color : '#6b4d34';
    if (type === 'dirt' || !def) return { tier:'soft', color:color, speed:42,  dust:1, grit:3, flash:0,    ring:0,   sparks:0 };
    if (val === 0)              return { tier:'hard', color:color, speed:68,  dust:1, grit:4, flash:0,    ring:0,   sparks:0 };
    if (val >= 800)             return { tier:'rare', color:color, speed:86,  dust:2, grit:6, flash:0.85, ring:1.0, sparks:3 };
    return                            { tier:'ore',  color:color, speed:68,  dust:1, grit:4, flash:0,    ring:0,   sparks:0 };
  }
  function spawnMineBreak(r, c, tile) {
    var P = mineTier(tile), cx = c * TILE + TILE / 2, cy = r * TILE + TILE / 2;
    // The hit releases the last cuttings on the same tick as breakHit.
    // Blasts, slimes and other callers keep the general-purpose effect.
    var cut = drillAnim.stroke, cutChips = 0;
    if (cut && cut.drill === drilling && drilling.r === r && drilling.c === c && drilling.timer <= 0) {
      throwCuttings(cut, 0, true);
      shedDrillChips(cut, true);
      if (cut.soil) return; // Loose earth peels back under the bit during travel.
      // The plates already carry the material. Add only small debris.
      cutChips = combatReduceMotion ? 1 : 2;
      P.grit = combatReduceMotion ? 0 : 2;
      P.dust = combatReduceMotion ? 0 : 1;
      if (P.tier === 'rare') {
        // Keep the mineral readable as it separates under the work light.
        P.ring = 0;
        P.flash = combatReduceMotion || (window.SluiceOptions && SluiceOptions.lowFlash) ? 0 : 0.14;
        P.sparks = P.flash ? 1 : 0;
        P.tint = cut.edge;
      }
    }
    var col = P.color, hi = mineShade(col, 0.26), lo = mineShade(col, -0.30);
    // Earth/stone fragments inherit the local stratum, including ice.
    var kind = tile && tile.type;
    if (kind === 'dirt' || kind === 'stone') {
      var pal = materialPalette(kind, cacheLayerName(getLayerAt(r, c), kind));
      col = pal.mid; hi = pal.top; lo = pal.bot;
    }
    var nChips = cutChips || (P.tier === 'rare' ? 11 : P.tier === 'soft' ? 7 : 9), i;
    for (i = 0; i < nChips; i++) {
      var fx = cx + mineRand(-TILE * 0.34, TILE * 0.34), fy = cy + mineRand(-TILE * 0.34, TILE * 0.34);
      var ang = Math.atan2(fy - cy, fx - cx) + mineRand(-0.8, 0.8), sp = P.speed * mineRand(0.4, 1.35);
      var cr = TILE * mineRand(0.045, 0.085) * (cutChips ? 0.77 : 1), pn = 4 + ((Math.random() * 2) | 0), elong = mineRand(0.8, 1.35), outline = [];
      for (var a2 = 0; a2 < pn; a2++) { var oa = (a2 / pn) * 6.2832 + mineRand(-0.18, 0.18), rr = cr * mineRand(0.75, 1.0);
        outline.push([Math.cos(oa) * rr * elong, Math.sin(oa) * rr / Math.sqrt(elong)]); }
      mineChips.push({ x:fx, y:fy, outline:outline, r:cr, rest:false,
        vx: Math.cos(ang) * sp + mineRand(-16, 16), vy: Math.sin(ang) * sp - mineRand(15, 48),
        rot: mineRand(0, 6.28), vrot: mineRand(-6, 6), t:0, maxT: mineRand(0.34, 0.54),
        base: col, hi: hi, lo: lo });
    }
    if (mineChips.length > 500) mineChips.splice(0, mineChips.length - 500);
    for (i = 0; i < P.grit; i++) { var ga = mineRand(0, 6.2832), gs = mineRand(25, 105);
      mineGrit.push({ x: cx + mineRand(-10, 10), y: cy + mineRand(-10, 10), vx: Math.cos(ga) * gs, vy: Math.sin(ga) * gs - mineRand(15, 60),
        t:0, maxT: mineRand(0.16, 0.28), size: 1, color: i % 3 === 0 ? hi : col, stuck:false }); }
    if (mineGrit.length > 400) mineGrit.splice(0, mineGrit.length - 400);
    for (i = 0; i < P.dust; i++) {
      mineDust.push({ x: cx + mineRand(-5, 5), y: cy + mineRand(-3, 3), vy: mineRand(-12, -22), delay:0,
        t:0, maxT: mineRand(0.18, 0.28), r: TILE * 0.12, r1: TILE * mineRand(0.25, 0.34), color: hi }); }
    if (mineDust.length > 80) mineDust.splice(0, mineDust.length - 80);
    if (combatReduceMotion || (window.SluiceOptions && SluiceOptions.lowFlash)) return;
    if (P.flash > 0) mineFlashes.push({ kind:'flash', x:cx, y:cy, t:0, maxT: 0.10 + P.flash * 0.05, r: TILE * (0.45 + P.flash * 0.55),
      color: P.tint || '#eafcff', strength: P.flash, delay:0 });
    if (P.ring > 0) mineFlashes.push({ kind:'ring', x:cx, y:cy, t:0, maxT: 0.16 + P.ring * 0.06, r0: TILE * 0.25, r1: TILE * (0.8 + P.ring * 0.7),
      color: P.tier === 'rare' ? '#bfefff' : mineShade(col, 0.45), width: 1 + P.ring, delay:0 });
    for (i = 0; i < P.sparks; i++) mineFlashes.push({ kind:'spark', x: cx + mineRand(-TILE * 0.4, TILE * 0.4), y: cy + mineRand(-TILE * 0.4, TILE * 0.4),
      delay: mineRand(0, 0.05), t:0, maxT: mineRand(0.35, 0.6), size: mineRand(2, 5), rot: mineRand(0, 1.57), color: '#dffaff' });
    if (mineFlashes.length > 120) mineFlashes.splice(0, mineFlashes.length - 120);
  }
  // Collision for the tracks still sees a solid cell until the last hit.
  // Cuttings get to fly out of that one cell before hitting other walls.
  function mineChipBlocked(p, x, y) {
    if (p.source && Math.floor(x / TILE) === p.source.c && Math.floor(y / TILE) === p.source.r) return false;
    var r = Math.floor(y / TILE), c = Math.floor(x / TILE);
    var tile = world[r] && world[r][c];
    if (tile && tile.bore) return !drillBoreOpenAt(r, c, x, y);
    return solidAt(x, y, 1, 1);
  }
  function mineCollide(p, dt, rest, frict, rad) {
    rad = rad || 1; p.vy += 760 * dt;
    var nx = p.x + p.vx * dt, ny = p.y + p.vy * dt, hit = false;
    if (mineChipBlocked(p, nx, p.y)) {
      var tx = tileAt(Math.floor(p.y / TILE), Math.floor(nx / TILE));
      nx = tx && tx.bore ? p.x : p.vx > 0 ? Math.floor(nx / TILE) * TILE - rad : (Math.floor(nx / TILE) + 1) * TILE + rad;
      p.vx = -p.vx * rest; p.vy *= frict; hit = true;
    }
    if (mineChipBlocked(p, nx, ny)) {
      var ty = tileAt(Math.floor(ny / TILE), Math.floor(nx / TILE));
      ny = ty && ty.bore ? p.y : p.vy > 0 ? Math.floor(ny / TILE) * TILE - rad : (Math.floor(ny / TILE) + 1) * TILE + rad;
      p.vy = -p.vy * rest; p.vx *= frict; hit = true;
    }
    p.x = nx; p.y = ny; return hit;
  }
  function updateMineFx(dt) {
    if (dt > 0.05) dt = 0.05;
    var i;
    for (i = mineChips.length - 1; i >= 0; i--) { var s = mineChips[i]; s.t += dt; if (s.t >= s.maxT) { mineChips.splice(i, 1); continue; }
      if (!s.rest) { var hit = mineCollide(s, dt, 0.4, 0.6, s.r); if (hit) s.vrot = s.vrot * 0.5 + s.vx * 0.03; s.rot += s.vrot * dt;
        if (Math.abs(s.vx) + Math.abs(s.vy) < 14 && mineChipBlocked(s, s.x, s.y + s.r + 2)) { s.rest = true; s.vx = 0; s.vy = 0; s.vrot = 0; } } }
    for (i = mineGrit.length - 1; i >= 0; i--) { var gr = mineGrit[i]; gr.t += dt; if (gr.t >= gr.maxT) { mineGrit.splice(i, 1); continue; }
      if (!gr.stuck) { mineCollide(gr, dt, 0.25, 0.5, 1); if (Math.abs(gr.vx) + Math.abs(gr.vy) < 12 && mineChipBlocked(gr, gr.x, gr.y + 2)) gr.stuck = true; } }
    for (i = mineDust.length - 1; i >= 0; i--) { var d = mineDust[i]; if (d.delay > 0) { d.delay -= dt; continue; } d.t += dt; if (d.t >= d.maxT) { mineDust.splice(i, 1); continue; }
      if (d.cutting) { d.x += d.vx * dt; d.vx *= Math.exp(-dt * 9); }
      d.y += d.vy * dt; d.vy *= Math.pow(0.4, dt); d.r += (d.r1 - d.r) * Math.min(1, dt * 4); }
    for (i = mineFlashes.length - 1; i >= 0; i--) { var f = mineFlashes[i]; if (f.delay > 0) { f.delay -= dt; continue; } f.t += dt; if (f.t >= f.maxT) mineFlashes.splice(i, 1); }
  }
  function drawMineFx() {
    if (!mineChips.length && !mineGrit.length && !mineDust.length && !mineFlashes.length) return;
    var i;
    for (i = 0; i < mineDust.length; i++) { var d = mineDust[i]; if (d.delay > 0) continue; var lifeD = Math.min(1, d.t / d.maxT);
      var da = Math.min(1, lifeD / 0.12) * (1 - lifeD) * (1 - lifeD) * (d.cutting ? 0.4 : 0.14);
      var gd = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.r); gd.addColorStop(0, mineRgba(d.color, da)); gd.addColorStop(1, mineRgba(d.color, 0));
      ctx.fillStyle = gd; ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.2832); ctx.fill(); }
    for (i = 0; i < mineChips.length; i++) { var s = mineChips[i], life = s.t / s.maxT, a = life > 0.7 ? 1 - (life - 0.7) / 0.3 : 1;
      var scc = Math.floor(s.x / TILE), sr0 = Math.floor(s.y / TILE);
      for (var rr = sr0; rr <= sr0 + 2; rr++) { if (solidAt(scc * TILE + 1, rr * TILE + 1, 1, 1)) { var syy = rr * TILE, prox = 1 - Math.max(0, (syy - s.y)) / (TILE * 1.4);
        if (prox > 0) { ctx.globalAlpha = a * 0.18 * prox; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(s.x, syy - 1.2, s.r * (0.85 + prox * 0.5), s.r * 0.34, 0, 0, 6.2832); ctx.fill(); } break; } }
      ctx.globalAlpha = a; ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot);
      var o = s.outline, cs = Math.cos(s.rot), sn = Math.sin(s.rot);
      ctx.beginPath(); ctx.moveTo(o[0][0], o[0][1]);
      for (var k = 1; k < o.length; k++) ctx.lineTo(o[k][0], o[k][1]);
      ctx.closePath(); ctx.fillStyle = s.base; ctx.fill();
      // Broad, solid fracture faces. Light stays above-left as a chip tumbles.
      for (var fci = 0; fci < o.length; fci++) {
        var cu = o[fci], nn = o[(fci + 1) % o.length];
        var ex = nn[0] - cu[0], ey = nn[1] - cu[1], el = Math.hypot(ex, ey) || 1;
        var light = (-(ey * cs + ex * sn) * 0.6 - (ey * sn - ex * cs) * 0.8) / el;
        if (light > -0.35 && light < 0.45) continue;
        ctx.fillStyle = light >= 0.45 ? s.hi : s.lo;
        ctx.beginPath(); ctx.moveTo(-s.r * 0.12, -s.r * 0.08);
        ctx.lineTo(cu[0], cu[1]); ctx.lineTo(nn[0], nn[1]); ctx.closePath(); ctx.fill();
      }
      ctx.restore(); }
    ctx.globalAlpha = 1;
    for (i = 0; i < mineGrit.length; i++) { var g2 = mineGrit[i], gritLife = g2.t / g2.maxT;
      ctx.globalAlpha = Math.min(1, (1 - gritLife) / 0.4);
      if (g2.cutting) { drawCutting(g2, gritLife); continue; }
      ctx.globalAlpha *= 0.75; ctx.fillStyle = g2.color;
      ctx.fillRect(Math.round(g2.x), Math.round(g2.y), g2.size, g2.size); }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    for (i = 0; i < mineFlashes.length; i++) { var f = mineFlashes[i]; if (f.delay > 0) continue; var ft = f.t / f.maxT;
      if (f.kind === 'ring') { var r2 = f.r0 + (f.r1 - f.r0) * (1 - Math.pow(1 - ft, 4)); ctx.globalAlpha = (1 - ft) * 0.8; ctx.strokeStyle = f.color; ctx.lineWidth = f.width * (1 - ft * 0.6); ctx.beginPath(); ctx.arc(f.x, f.y, r2, 0, 6.2832); ctx.stroke(); }
      else if (f.kind === 'spark') { var sa = Math.sin(ft * Math.PI), sz = f.size * (0.6 + sa * 0.6); ctx.globalAlpha = sa; ctx.strokeStyle = f.color; ctx.lineWidth = 1.4;
        ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.beginPath(); ctx.moveTo(-sz, 0); ctx.lineTo(sz, 0); ctx.moveTo(0, -sz); ctx.lineTo(0, sz); ctx.stroke(); ctx.restore(); }
      else { var br = f.r * (0.7 + ft * 0.5); var bg = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, br); bg.addColorStop(0, mineRgba(f.color, (1 - ft) * Math.min(1, f.strength * 1.2))); bg.addColorStop(1, mineRgba(f.color, 0));
        ctx.globalAlpha = 1; ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(f.x, f.y, br, 0, 6.2832); ctx.fill(); } }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }
  // ====== end MINE BREAK FX ===============================================

  function cacheLayerName(rowLayer, kind) {
    var layerName = materialLayer(rowLayer);
    if (layerName === 'magma' || layerName === 'mantle') {
      layerName = kind === 'stone' ? 'bedrock' : 'deepcrust';
    }
    return layerName;
  }

  // v25.63 — Permafrost no longer gets a per-tile ice overlay. It renders as
  // a cold palette (see TILE_MATERIALS.dirt/stone.permafrost) straight through
  // the same seamless world-coord wash + chunk detail field that topsoil uses,
  // so permafrost dirt and stone tile perfectly (the old drawPermafrostFrost
  // painted tile-local gradients + a bright top edge, which read as a grid).
  // Cave-ceiling icicles below are still drawn live.

  // Ice icicles hanging from a permafrost cave ceiling — a solid tile
  // with open space below. Drawn LIVE (after the terrain composite) so
  // they hang into the open cave without the void-erase pass clipping
  // them. Static geometry, hashed on (r,c).
  function drawPermafrostIcicles(tx, ty, r, c) {
    var n = 2 + ((tileHash01(r, c, 0x1D01) * 3) | 0);   // 2..4 icicles
    for (var i = 0; i < n; i++) {
      var ix = tx + 4 + ((tileHash01(r, c, 0x1D10 + i) * (TILE - 8)) | 0);
      var ilen = 6 + ((tileHash01(r, c, 0x1D20 + i) * 12) | 0);    // 6..17 px long
      var iw = 1 + (tileHash01(r, c, 0x1D30 + i) < 0.5 ? 0 : 1);   // root half-width 1..2
      for (var u = 0; u < ilen; u++) {
        var hw = Math.round(iw * (1 - u / ilen));
        for (var dx = -hw; dx <= hw; dx++) {
          ctx.fillStyle = (dx === -hw || dx === hw) ? '#7fa8c8'
                        : (dx < 0) ? '#dff1fb' : '#a9cfe6';
          ctx.fillRect(ix + dx, ty + TILE + u, 1, 1);
        }
      }
      ctx.fillStyle = '#ffffff';                                  // meltwater bead at the tip
      ctx.fillRect(ix, ty + TILE + ilen - 1, 1, 1);
    }
  }

  // ===== Magma / mantle crust (v25.63 overhaul) =====
  // The old magma decoration was a per-TILE vertical gradient plus a per-tile
  // hashed vein whose vertices were clamped inside one tile — so the rock
  // banded at every tile row and the "lava" read as a repeating grid of
  // identical orange hooks (it did NOT tile). The crust below is built the
  // same way dirt/stone tile seamlessly: everything is hashed on a WORLD grid,
  // independent of tile origin, so the cooled-basalt plates and the glowing
  // molten cracks flow continuously across tile (and chunk) boundaries. Shared
  // by the baked chunk (drawCachedLayerDecoration), the live redraw that covers
  // smooth void edges (140-render-maindraw), and the shatter FX — one look
  // everywhere. Callers need not clip; the function clips itself to the tile so
  // seams never bleed into an adjacent layer or ore tile.
  var MAGMA_PLATE = 34;    // crack-network cell size in world px
  var MAGMA_MOTTLE = 20;   // basalt-blotch grid in world px
  function magmaCrustNode(gr, gc) {
    return {
      x: gc * MAGMA_PLATE + (tileHash01(gr, gc, 0x51A1) - 0.5) * MAGMA_PLATE * 0.62,
      y: gr * MAGMA_PLATE + (tileHash01(gr, gc, 0x51A2) - 0.5) * MAGMA_PLATE * 0.62
    };
  }
  function magmaCrustSeam(a, b, gr, gc, salt, pass, hot) {
    // heat eased toward 0 (~h^1.8): most seams are dim hairline cracks, a few
    // run bright and molten — dark plates with a scatter of live veins, not a
    // uniform orange net.
    var h = tileHash01(gr, gc, salt);
    var heat = h * h * (1.7 - 0.7 * h);
    var mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
    var pxp = -(b.y - a.y), pyp = (b.x - a.x);
    var plen = Math.hypot(pxp, pyp) || 1;
    var jit = (tileHash01(gr, gc, salt ^ 0x1234) - 0.5) * 9;
    mx += pxp / plen * jit; my += pyp / plen * jit;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(mx, my, b.x, b.y);
    if (pass === 0) {
      ctx.strokeStyle = hot ? 'rgba(206,38,14,' + (0.02 + heat * 0.20).toFixed(3) + ')'
                            : 'rgba(230,60,18,' + (0.02 + heat * 0.19).toFixed(3) + ')';
      ctx.lineWidth = 2.4 + heat * 3.4;
      ctx.stroke();
    } else {
      ctx.strokeStyle = hot ? 'rgba(255,84,34,' + (0.07 + heat * 0.60).toFixed(3) + ')'
                            : 'rgba(255,116,42,' + (0.07 + heat * 0.60).toFixed(3) + ')';
      ctx.lineWidth = 1.0 + heat * 1.7;
      ctx.stroke();
      if (heat > 0.5) {
        ctx.strokeStyle = hot ? 'rgba(255,196,132,' + ((heat - 0.5) * 1.5).toFixed(3) + ')'
                              : 'rgba(255,230,156,' + ((heat - 0.5) * 1.5).toFixed(3) + ')';
        ctx.lineWidth = 0.6 + heat * 0.8;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx, my, b.x, b.y);
        ctx.stroke();
      }
    }
  }
  function drawMagmaCrust(tx, ty, r, c, hot) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(tx, ty, TILE, TILE);
    ctx.clip();
    // 1. Flat dark basalt base — no per-tile gradient, so no row banding.
    ctx.fillStyle = hot ? '#1f0806' : '#180a06';
    ctx.fillRect(tx, ty, TILE, TILE);
    // 2. World-grid basalt mottle so the plates are not a flat colour.
    var MOT = MAGMA_MOTTLE;
    var m0c = Math.floor((tx - MOT) / MOT), m1c = Math.floor((tx + TILE) / MOT);
    var m0r = Math.floor((ty - MOT) / MOT), m1r = Math.floor((ty + TILE) / MOT);
    for (var mr = m0r; mr <= m1r; mr++) {
      for (var mc = m0c; mc <= m1c; mc++) {
        var mh = tileHash01(mr, mc, 0x4113);
        var mxx = mc * MOT + MOT * 0.5 + (tileHash01(mr, mc, 0x4114) - 0.5) * MOT * 0.7;
        var myy = mr * MOT + MOT * 0.5 + (tileHash01(mr, mc, 0x4115) - 0.5) * MOT * 0.7;
        var mrad = MOT * 0.4 + tileHash01(mr, mc, 0x4116) * MOT * 0.42;
        ctx.fillStyle = mh > 0.5 ? (hot ? 'rgba(70,18,12,0.30)' : 'rgba(58,24,12,0.30)') : 'rgba(4,1,1,0.42)';
        ctx.beginPath();
        ctx.ellipse(mxx, myy, mrad, mrad * 0.78, mh * 6.2832, 0, 6.2832);
        ctx.fill();
      }
    }
    // 3. Glowing molten crack network on the world grid (flows across tiles).
    var g0c = Math.floor(tx / MAGMA_PLATE) - 1, g1c = Math.floor((tx + TILE) / MAGMA_PLATE) + 1;
    var g0r = Math.floor(ty / MAGMA_PLATE) - 1, g1r = Math.floor((ty + TILE) / MAGMA_PLATE) + 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (var pass = 0; pass < 2; pass++) {
      for (var gr = g0r; gr <= g1r; gr++) {
        for (var gc = g0c; gc <= g1c; gc++) {
          var n0 = magmaCrustNode(gr, gc);
          magmaCrustSeam(n0, magmaCrustNode(gr, gc + 1), gr, gc, 0x0077, pass, hot);
          magmaCrustSeam(n0, magmaCrustNode(gr + 1, gc), gr, gc, 0x0088, pass, hot);
          if (pass === 1) {
            var ph = tileHash01(gr, gc, 0xB10B);
            if (ph > 0.86) {
              var pr = 1.4 + (ph - 0.86) * 11;
              ctx.fillStyle = hot ? 'rgba(255,104,44,0.28)' : 'rgba(255,126,48,0.28)';
              ctx.beginPath();
              ctx.arc(n0.x, n0.y, pr, 0, 6.2832);
              ctx.fill();
              ctx.fillStyle = hot ? 'rgba(255,216,152,0.9)' : 'rgba(255,234,172,0.9)';
              ctx.beginPath();
              ctx.arc(n0.x, n0.y, pr * 0.4, 0, 6.2832);
              ctx.fill();
            }
          }
        }
      }
    }
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    ctx.restore();
  }

  function drawCachedLayerDecoration(tile, tx, ty, r, c, rowLayer) {
    if (!rowLayer || (tile.type !== 'dirt' && tile.type !== 'stone')) return;
    if (rowLayer.name === 'magma' || rowLayer.name === 'mantle') {
      drawMagmaCrust(tx, ty, r, c, rowLayer.name === 'mantle');
    } else if (rowLayer.name === 'crystal') {
      ctx.fillStyle = 'rgba(160,180,255,0.18)';
      ctx.fillRect(tx, ty, TILE, TILE);
      if (((r * 31 + c * 17) % 5) === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fillRect(tx + 8 + (c % 3) * 5, ty + 6 + (r % 3) * 5, 1.5, 1.5);
      }
    }
  }

  // Dirt belongs in the rounded corners where rock meets soil. Along a
  // mined face, carry the stone past the largest contour wobble instead.
  // drawSmoothVoids cuts the wash back to the same edge as the water.
  function addOpenStoneFaces(path, r, c) {
    var x = c * TILE, y = r * TILE, half = TILE / 2;
    var pad = Math.ceil(WOBBLE_AMP_LOW + WOBBLE_AMP_HIGH);
    if (r > SKY_ROWS && tileAt(r - 1, c) === null) path.rect(x, y - pad, TILE, half + pad);
    if (tileAt(r + 1, c) === null) path.rect(x, y + half, TILE, half + pad);
    if (tileAt(r, c - 1) === null) path.rect(x - pad, y, half + pad, TILE);
    if (tileAt(r, c + 1) === null) path.rect(x + half, y, half + pad, TILE);
  }

  function drawStoneDirtUnderlay(r, c, rowLayer) {
    var tx = c * TILE;
    var ty = r * TILE;
    drawMaterialTile('dirt', tx, ty, r, c, rowLayer);
    drawCachedLayerDecoration({ type: 'dirt' }, tx, ty, r, c, rowLayer);
  }

  function drawCachedTerrainBase(tile, r, c, rowLayer) {
    var tx = c * TILE;
    var ty = r * TILE;
    if (tile.type === 'dirt') {
      drawMaterialTile('dirt', tx, ty, r, c, rowLayer);
      drawCachedLayerDecoration(tile, tx, ty, r, c, rowLayer);
      drawSurfaceGrass(tx, ty, r, c);
    } else if (tile.type === 'stone') {
      drawMaterialTile('stone', tx, ty, r, c, rowLayer);
      drawCachedLayerDecoration(tile, tx, ty, r, c, rowLayer);
    } else if (ORES[tile.type] &&
               tile.type !== 'foundation' &&
               tile.type !== 'barrier' &&
               tile.type !== 'jello' &&
               tile.type !== 'bedrock') {
      var oreN = openBlockNeighbors(r, c, tile.type);
      var underKind = oreUnderlayKind(oreN) || 'dirt';
      if (underKind === 'stone') {
        drawStoneDirtUnderlay(r, c, rowLayer);
        return;
      }
      var layerName = cacheLayerName(rowLayer, underKind);
      var underN = materialNeighbors(r, c, underKind);
      drawMaterialWorldWash(underKind, tx, ty, r, c, layerName, underN);
      if (underKind === 'dirt') drawDirtMassDetail(tx, ty, r, c, layerName, underN);
      else drawStoneMassDetail(tx, ty, r, c, layerName, underN);
      drawTerrainBlend(underKind, tx, ty, layerName, underN);
      // v16.8 — apply the layer decoration (e.g. permafrost frost, magma
      // retint) to the ore's underlay too, so an ore tile no longer
      // punches an un-treated hole in the layer it sits in.
      drawCachedLayerDecoration({ type: 'dirt' }, tx, ty, r, c, rowLayer);
      if (underKind === 'dirt') drawSurfaceGrass(tx, ty, r, c);
    }
  }

  // ============================================================
  // CHUNK-LEVEL DETAIL FIELD
  // Renders clouds, clods, and chips ONCE across the chunk's world
  // bounds — each shape painted exactly once, eliminating the
  // brightness banding that came from per-tile overlap. Continuity
  // across tile boundaries is automatic because shapes span freely.
  // Continuity across CHUNK boundaries is imperfect (each chunk
  // renders into its own canvas, so a shape near a chunk edge gets
  // cut off by the receiving chunk not knowing about it) — but
  // chunks are 128px and shapes are ~10-50px, so the artifact is
  // rare and small.
  // ============================================================

  // Build a clip path covering all tiles whose effective rendering kind
  // matches `kind` in [r0..r1, c0..c1]. Includes ore tiles whose underlay
  // is `kind`. Returns null if no tiles match.
  function buildKindRectPath(kind, r0, r1, c0, c1) {
    var path = null;
    var any = false;
    for (var r = r0; r <= r1; r++) {
      for (var c = c0; c <= c1; c++) {
        var k = effectiveTerrainKindAtWorld(c * TILE + 1, r * TILE + 1);
        if (k !== kind) continue;
        if (!path) path = new Path2D();
        path.rect(c * TILE, r * TILE, TILE, TILE);
        any = true;
      }
    }
    return any ? path : null;
  }


  // Returns the effective rendering kind of the tile at (wx, wy):
  // 'dirt' or 'stone' for actual dirt/stone tiles, OR for ore tiles
  // (which render with a dirt or stone underlay depending on neighbors).
  // Returns null for empty space, walls, platforms, or other non-terrain.
  function effectiveTerrainKindAtWorld(wx, wy) {
    var r = Math.floor(wy / TILE);
    var c = Math.floor(wx / TILE);
    var t = getTileObj(r, c);
    if (!t) return null;
    if (t.type === 'dirt') return 'dirt';
    if (t.type === 'stone') return 'stone';
    // Ores render on a dirt or stone underlay — match drawCachedTerrainBase logic
    if (ORES[t.type] &&
        t.type !== 'foundation' &&
        t.type !== 'barrier' &&
        t.type !== 'jello' &&
        t.type !== 'bedrock') {
      var oreN = openBlockNeighbors(r, c, t.type);
      return oreUnderlayKind(oreN) || 'dirt';
    }
    return null;
  }

  // Pick layer name from a world-Y pixel coord (used to color shapes
  // that may straddle the layer-row boundaries at the cell level).
  function layerNameAtWorldY(wy) {
    var row = Math.floor(wy / TILE);
    var depth = row - SKY_ROWS;
    if (depth < 0 || row >= TOTAL_ROWS) return 'topsoil';
    var layer = getLayerForCam(depth);
    return layer ? layer.name : 'topsoil';
  }

  // Stone layer names get coerced to 'bedrock' for non-stone-distinct layers
  // (matches the existing per-tile coercion in drawMaterialTile).
  function stoneLayerNameAtWorldY(wy) {
    var ln = layerNameAtWorldY(wy);
    if (ln === 'magma' || ln === 'mantle') return 'bedrock';
    return ln;
  }

  // Iterate all cloud cells overlapping a chunk and paint each once,
  // restricted to cells whose center sits inside a tile of the given kind.
  // Cheap JS check — no GPU clip path needed.
  function drawChunkClouds(kind, rowStart, rowEnd, colStart, colEnd) {
    var wx0 = colStart * TILE;
    var wy0 = rowStart * TILE;
    var wx1 = (colEnd + 1) * TILE;
    var wy1 = (rowEnd + 1) * TILE;
    var cloudSize = kind === 'dirt' ? 126 : 164;
    var cloudReach = kind === 'dirt' ? 190 : 300;
    var minC = Math.floor((wx0 - cloudReach) / cloudSize);
    var maxC = Math.floor((wx1 + cloudReach - 1) / cloudSize);
    var minR = Math.floor((wy0 - cloudReach) / cloudSize);
    var maxR = Math.floor((wy1 + cloudReach - 1) / cloudSize);
    var saltA = kind === 'dirt' ? 0xD07C10 : 0x570A10;
    // For dirt, build a clip path covering all dirt tiles in this chunk
    // so the soft cloud blobs don't leak past the surface or into voids.
    // The clouds-per-chunk count is small (~5-10) so the clip cost is fine.
    // For stone, the caller already has the unified rounded stone clip active.
    var dirtClip = null;
    if (kind === 'dirt') {
      dirtClip = buildKindRectPath('dirt', rowStart, rowEnd, colStart, colEnd);
      if (!dirtClip) return;
      ctx.save();
      ctx.clip(dirtClip);
    }
    for (var gr = minR; gr <= maxR; gr++) {
      for (var gc = minC; gc <= maxC; gc++) {
        var h = tileHash01(gr, gc, saltA);
        if (h < 0.23) continue;
        var cx = gc * cloudSize + 14 + tileHash01(gr, gc, 0xA11CE) * (cloudSize - 28);
        var cy = gr * cloudSize + 12 + tileHash01(gr, gc, 0xA11CF) * (cloudSize - 24);
        if (kind === 'dirt' && effectiveTerrainKindAtWorld(cx, cy) !== 'dirt') continue;
        var rx = (kind === 'dirt' ? 35 : 52) + tileHash01(gr, gc, 0xA11D0) * (kind === 'dirt' ? 34 : 58);
        var ry = (kind === 'dirt' ? 18 : 30) + tileHash01(gr, gc, 0xA11D1) * (kind === 'dirt' ? 26 : 46);
        var hot = h > 0.64;
        var rot = tileHash01(gr, gc, 0xA11D2) * Math.PI;
        if (layerNameAtWorldY(cy) === 'permafrost') {
          // Frozen band: swap the warm/earthy stains for pale rime + blue shadow.
          if (hot) {
            if (kind === 'dirt') drawSoftEllipseBlob(cx, cy, rx, ry, rot, 200, 224, 236, 0.075, gr, gc, 0xC10D);
            else drawSoftEllipseBlob(cx, cy, rx, ry, rot, 226, 240, 250, 0.050, gr, gc, 0xC10D);
          } else {
            if (kind === 'dirt') drawSoftEllipseBlob(cx, cy, rx, ry, rot, 26, 34, 40, 0.100, gr, gc, 0xC10D);
            else drawSoftEllipseBlob(cx, cy, rx, ry, rot, 46, 72, 98, 0.070, gr, gc, 0xC10D);
          }
        } else if (hot) {
          if (kind === 'dirt') drawSoftEllipseBlob(cx, cy, rx, ry, rot, 196, 118, 62, 0.105, gr, gc, 0xC10D);
          else drawSoftEllipseBlob(cx, cy, rx, ry, rot, 235, 232, 210, 0.060, gr, gc, 0xC10D);
        } else {
          if (kind === 'dirt') drawSoftEllipseBlob(cx, cy, rx, ry, rot, 22, 12, 7, 0.125, gr, gc, 0xC10D);
          else drawSoftEllipseBlob(cx, cy, rx, ry, rot, 8, 10, 9, 0.085, gr, gc, 0xC10D);
        }
      }
    }
    if (dirtClip) ctx.restore();
  }

  function drawVoidDirtClouds(r, c) {
    var tx = c * TILE;
    var ty = r * TILE;
    var wx0 = tx;
    var wy0 = ty;
    var wx1 = tx + TILE;
    var wy1 = ty + TILE;
    var cloudSize = 126;
    var cloudReach = 190;
    var minC = Math.floor((wx0 - cloudReach) / cloudSize);
    var maxC = Math.floor((wx1 + cloudReach - 1) / cloudSize);
    var minR = Math.floor((wy0 - cloudReach) / cloudSize);
    var maxR = Math.floor((wy1 + cloudReach - 1) / cloudSize);
    for (var gr = minR; gr <= maxR; gr++) {
      for (var gc = minC; gc <= maxC; gc++) {
        var h = tileHash01(gr, gc, 0xD07C10);
        if (h < 0.23) continue;
        var cx = gc * cloudSize + 14 + tileHash01(gr, gc, 0xA11CE) * (cloudSize - 28);
        var cy = gr * cloudSize + 12 + tileHash01(gr, gc, 0xA11CF) * (cloudSize - 24);
        var rx = 35 + tileHash01(gr, gc, 0xA11D0) * 34;
        var ry = 18 + tileHash01(gr, gc, 0xA11D1) * 26;
        var hot = h > 0.64;
        var rot = tileHash01(gr, gc, 0xA11D2) * Math.PI;
        if (hot) drawSoftEllipseBlob(cx, cy, rx, ry, rot, 196, 118, 62, 0.105);
        else drawSoftEllipseBlob(cx, cy, rx, ry, rot, 22, 12, 7, 0.125);
      }
    }
  }

  // 'rgba(r,g,b,' plus an opacity to three places. A block paints hundreds of
  // specks in about fifty opacities, so keep the finished strings.
  var chunkTints = {};
  function chunkTint(base, alpha) {
    var kept = chunkTints[base] || (chunkTints[base] = []), step = Math.round(alpha * 1000);
    return kept[step] || (kept[step] = base + (step / 1000).toFixed(3) + ')');
  }

  // Iterate all clod cells (8px world grid) overlapping a chunk, paint each once.
  // part of parts: its share of the rows, so a block can be painted in turns.
  function drawChunkDirtClods(rowStart, rowEnd, colStart, colEnd, part, parts) {
    var wx0 = colStart * TILE;
    var wy0 = rowStart * TILE;
    var wx1 = (colEnd + 1) * TILE;
    var wy1 = (rowEnd + 1) * TILE;
    var clod = 8;
    var clodReach = 16;
    var minClodC = Math.floor((wx0 - clodReach) / clod);
    var maxClodC = Math.floor((wx1 + clodReach - 1) / clod);
    var minClodR = Math.floor((wy0 - clodReach) / clod);
    var maxClodR = Math.floor((wy1 + clodReach - 1) / clod);
    if (parts) {
      var clodRows = maxClodR - minClodR + 1, clodFirst = minClodR;
      minClodR = clodFirst + Math.floor(clodRows * part / parts); maxClodR = clodFirst + Math.floor(clodRows * (part + 1) / parts) - 1;
    }
    for (var cr = minClodR; cr <= maxClodR; cr++) {
      for (var cc = minClodC; cc <= maxClodC; cc++) {
        var cx = cc * clod + clod * 0.5 + (tileHash01(cr, cc, 0xD1A8) - 0.5) * 4.2;
        var cy = cr * clod + clod * 0.5 + (tileHash01(cr, cc, 0xD1A9) - 0.5) * 4.2;
        // Skip cells whose center isn't inside a dirt-rendering tile (includes ores w/ dirt underlay)
        if (effectiveTerrainKindAtWorld(cx, cy) !== 'dirt') continue;
        var h = tileHash01(cr, cc, 0xD1A7);
        var rx = 2.0 + tileHash01(cr, cc, 0xD1AA) * 3.6;
        var ry = 1.45 + tileHash01(cr, cc, 0xD1AB) * 2.8;
        var layerName = layerNameAtWorldY(cy);
        var lineTint = layerName === 'crystal' ? 'rgba(210,185,235,' : layerName === 'permafrost' ? 'rgba(30,40,46,' : 'rgba(32,17,9,';
        var hiTint = layerName === 'crystal' ? 'rgba(225,210,255,' : layerName === 'permafrost' ? 'rgba(214,236,245,' : 'rgba(230,145,78,';
        ctx.fillStyle = h > 0.72
          ? chunkTint(hiTint, 0.08 + tileHash01(cr, cc, 0xD1AC) * 0.045)
          : chunkTint(lineTint, 0.115 + tileHash01(cr, cc, 0xD1AD) * 0.070);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, tileHash01(cr, cc, 0xD1AE) * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Iterate all chip cells (15px world grid) overlapping a chunk, paint each once.
  // Caller has the unified rounded stone clip already active, so chips outside
  // the stone shape get clipped automatically by GPU. We don't add another clip.
  function drawChunkStoneChips(rowStart, rowEnd, colStart, colEnd, part, parts) {
    var wx0 = colStart * TILE;
    var wy0 = rowStart * TILE;
    var wx1 = (colEnd + 1) * TILE;
    var wy1 = (rowEnd + 1) * TILE;
    var chip = 15;
    var chipReach = 26;
    var minChipC = Math.floor((wx0 - chipReach) / chip);
    var maxChipC = Math.floor((wx1 + chipReach - 1) / chip);
    var minChipR = Math.floor((wy0 - chipReach) / chip);
    var maxChipR = Math.floor((wy1 + chipReach - 1) / chip);
    if (parts) {
      var chipRows = maxChipR - minChipR + 1, chipFirst = minChipR;
      minChipR = chipFirst + Math.floor(chipRows * part / parts); maxChipR = chipFirst + Math.floor(chipRows * (part + 1) / parts) - 1;
    }
    for (var pr = minChipR; pr <= maxChipR; pr++) {
      for (var pc = minChipC; pc <= maxChipC; pc++) {
        var cx = pc * chip + 4 + tileHash01(pr, pc, 0x51AC) * (chip - 8);
        var cy = pr * chip + 4 + tileHash01(pr, pc, 0x51AD) * (chip - 8);
        // No center-test here. The unified rounded stone path bulges OUTSIDE
        // literal stone tile rects to form the smooth "arch" seams between
        // adjacent tiles; chips whose centers land in those arches need to
        // render so the arch fill matches the chip-dense interior. The
        // caller already has the unified stone clip active, so the GPU
        // discards anything that lands outside the actual stone shape.
        var ph = tileHash01(pr, pc, 0x51AB);
        var rad = 5 + tileHash01(pr, pc, 0x51AE) * 7;
        var sides = 5 + Math.floor(tileHash01(pr, pc, 0x51AF) * 3);
        var rot = tileHash01(pr, pc, 0x51B0) * Math.PI * 2;
        var layerName = stoneLayerNameAtWorldY(cy);
        var coolHi = layerName === 'crystal' ? 'rgba(195,205,255,' : layerName === 'permafrost' ? 'rgba(233,245,252,' : 'rgba(245,245,225,';
        var coolLo = layerName === 'crystal' ? 'rgba(16,18,36,' : layerName === 'permafrost' ? 'rgba(64,96,124,' : 'rgba(7,9,8,';
        ctx.fillStyle = ph > 0.58
          ? chunkTint(coolHi, 0.045 + tileHash01(pr, pc, 0x51B1) * 0.030)
          : chunkTint(coolLo, 0.055 + tileHash01(pr, pc, 0x51B2) * 0.045);
        ctx.beginPath();
        for (var side = 0; side < sides; side++) {
          var a = rot + side / sides * Math.PI * 2;
          var rr = rad * (0.62 + tileHash01(pr * 9 + side, pc, 0x51B3) * 0.42);
          var px = cx + Math.cos(a) * rr;
          var py = cy + Math.sin(a) * rr * 0.74;
          if (side === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // One block of ground, in nine small turns. The turns paint the same things in
  // the same order as painting it whole, on the block's own canvas, so they can
  // be spread over frames (terrainAhead) or run one after the other.
  function terrainChunkJob(chunkR, chunkC, chunk) {
    var rowStart = chunkR * TERRAIN_CHUNK_TILES - 1, colStart = chunkC * TERRAIN_CHUNK_TILES - 1;
    chunk.job = { turn: 0, scale: chunk.scale || TERRAIN_CHUNK_RENDER_SCALE,
      drawX: chunkC * TERRAIN_CHUNK_PX - TERRAIN_CHUNK_PAD, drawY: chunkR * TERRAIN_CHUNK_PX - TERRAIN_CHUNK_PAD,
      r0: rowStart, r1: rowStart + TERRAIN_CHUNK_TILES + 1, c0: colStart, c1: colStart + TERRAIN_CHUNK_TILES + 1,
      wash: null, stone: null };
    chunk.touched = false;
    return chunk.job;
  }
  var TERRAIN_CHUNK_TURNS = 9;
  function terrainChunkTurn(chunk) {
    var J = chunk.job, oldCtx = ctx, canvas = chunk.canvas, scale = J.scale;
    var rowStart = J.r0, rowEnd = J.r1, colStart = J.c0, colEnd = J.c1, turn = J.turn++;
    ctx = chunk.ctx;
    if (!turn) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    }
    ctx.save();
    try {
      ctx.setTransform(scale, 0, 0, scale, -J.drawX * scale, -J.drawY * scale);
      ctx.beginPath();
      ctx.rect(J.drawX, J.drawY, canvas.width / scale, canvas.height / scale);
      ctx.clip();
      if (turn === 0) terrainChunkBase(J);
      // Chunk-level dirt detail field: clouds + clods, each painted exactly once.
      else if (turn === 1) { if (USE_CHUNK_DETAIL_FIELD) drawChunkClouds('dirt', rowStart, rowEnd, colStart, colEnd); }
      else if (turn < 5) { if (USE_CHUNK_DETAIL_FIELD) drawChunkDirtClods(rowStart, rowEnd, colStart, colEnd, turn - 2, 3); }
      else {
        if (turn === 5) {
          // Combine the exposed faces with the rounded mass for the wash only.
          // Keep the bevel on the original outline so tile joins never get stroked.
          J.stone = buildUnifiedStonePatchPath(rowStart - 1, rowEnd + 1, colStart - 1, colEnd + 1);
          if (J.stone) { drawStonePatchShadow(J.stone); J.wash.addPath(J.stone); }
        }
        if (J.stone) terrainChunkStone(J, turn);
        // v13.11: erases the chunk's cave voids to transparent (the parallax
        // wall now shows through from the underground-bg pass behind).
        if (turn === 8) drawSmoothVoids(rowStart, rowEnd, colStart, colEnd);
      }
    } finally {
      ctx.restore();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx = oldCtx;
    }
    if (J.turn < TERRAIN_CHUNK_TURNS) return false;
    chunk.job = null;
    chunk.dirty = !!chunk.touched;
    chunk.ready = true;
    chunk.paintVersion = (chunk.paintVersion || 0) + 1;
    return true;
  }
  // Pass 1: render dirt, ores, and layer decorations. Stone cells get a
  // dirt underlay first, so the rounded stone mask never exposes black
  // transparent corners inside the cached chunk.
  function terrainChunkBase(J) {
    J.wash = new Path2D();
    for (var r = J.r0; r <= J.r1; r++) {
      var rowDepth = r - SKY_ROWS;
      var rowLayer = (rowDepth >= 0 && r < TOTAL_ROWS) ? getLayerForCam(rowDepth) : null;
      for (var c = J.c0; c <= J.c1; c++) {
        var tile = getTileObj(r, c);
        if (!tile) continue;
        if (tile.type === 'stone') {
          drawStoneDirtUnderlay(r, c, rowLayer);
          addOpenStoneFaces(J.wash, r, c);
          continue;
        }
        drawCachedTerrainBase(tile, r, c, rowLayer);
      }
    }
  }
  // Everything inside the rounded stone outline: wash and clouds, chips in two
  // turns, then what sits on top.
  function terrainChunkStone(J, turn) {
    var rowStart = J.r0, rowEnd = J.r1, colStart = J.c0, colEnd = J.c1;
    ctx.save();
    ctx.clip(J.wash);
    if (turn === 5) {
      drawUnifiedStoneWash(rowStart - 1, rowEnd + 1, colStart - 1, colEnd + 1);
      if (!USE_CHUNK_DETAIL_FIELD) {
        for (var sr = rowStart - 1; sr <= rowEnd + 1; sr++) {
          var srowDepth = sr - SKY_ROWS;
          var srowLayer = (srowDepth >= 0 && sr < TOTAL_ROWS) ? getLayerForCam(srowDepth) : null;
          var slayerName = srowLayer ? srowLayer.name : 'topsoil';
          if (slayerName === 'magma' || slayerName === 'mantle') {
            slayerName = 'bedrock';
          }
          for (var sc = colStart - 1; sc <= colEnd + 1; sc++) {
            drawStoneMassDetail(sc * TILE, sr * TILE, sr, sc, slayerName, STONE_INTERIOR_NEIGHBORS);
          }
        }
      } else drawChunkClouds('stone', rowStart - 1, rowEnd + 1, colStart - 1, colEnd + 1);
    } else if (turn < 8) {
      // Chunk-level stone detail field: clouds + chips painted once each,
      // inside the unified rounded stone clip already active here.
      if (USE_CHUNK_DETAIL_FIELD) drawChunkStoneChips(rowStart - 1, rowEnd + 1, colStart - 1, colEnd + 1, turn - 6, 2);
    } else {
      // Layer decorations (permafrost overlay, magma veins, crystal sparkle)
      // for the actual stone tiles, painted after the wash so they sit on top.
      for (var dr2 = rowStart; dr2 <= rowEnd; dr2++) {
        var dRowDepth = dr2 - SKY_ROWS;
        var dRowLayer = (dRowDepth >= 0 && dr2 < TOTAL_ROWS) ? getLayerForCam(dRowDepth) : null;
        for (var dc2 = colStart; dc2 <= colEnd; dc2++) {
          var dTile = getTileObj(dr2, dc2);
          if (dTile && dTile.type === 'stone') {
            drawCachedLayerDecoration(dTile, dc2 * TILE, dr2 * TILE, dr2, dc2, dRowLayer);
          }
        }
      }
      drawStoneEdgeRim(rowStart - 1, rowEnd + 1, colStart - 1, colEnd + 1, J.stone);
    }
    ctx.restore();
  }
  // Whole and at once, or whatever turns are left of one already begun.
  function renderTerrainChunk(chunkR, chunkC, chunk) {
    if (!chunk.job || chunk.touched || chunk.job.scale !== (chunk.scale || TERRAIN_CHUNK_RENDER_SCALE)) terrainChunkJob(chunkR, chunkC, chunk);
    while (!terrainChunkTurn(chunk));
  }

  function trimTerrainChunkCache(visible) {
    var limit = terrainChunkCacheLimit();
    if (isMobile) {
      // Retain the visible chunks plus a row and column of motion. Never
      // evict the current view, even on a large tablet. Releasing cold
      // backing stores immediately keeps WebKit from holding both zooms.
      var side = Math.ceil((TERRAIN_CHUNK_PX + 2 * TERRAIN_CHUNK_PAD) * TERRAIN_CHUNK_RENDER_SCALE);
      var byBytes = Math.floor(16 * 1024 * 1024 / (4 * side * side));
      limit = Math.max((visible || 0) + 16, Math.min(limit, byBytes));
    }
    if (terrainChunkCount <= limit) return;
    var chunks = [];
    for (var key in terrainChunkCache) {
      if (Object.prototype.hasOwnProperty.call(terrainChunkCache, key)) {
        chunks.push({ key: key, lastUsed: terrainChunkCache[key].lastUsed || 0 });
      }
    }
    chunks.sort(function (a, b) { return a.lastUsed - b.lastUsed; });
    var removeCount = Math.max(0, terrainChunkCount - limit);
    for (var i = 0; i < removeCount; i++) {
      var old = terrainChunkCache[chunks[i].key];
      // The next new block paints over a canvas like this one. Making and
      // freeing them as the view moves is work for the graphics driver.
      if (terrainChunkSpare.length < 12) terrainChunkSpare.push(old); else if (isMobile) old.canvas.width = 0;
      if (old.redo) { terrainRedoDrop(old.redo); old.redo = null; }
      delete terrainChunkCache[chunks[i].key];
      terrainChunkCount--;
    }
  }
  var terrainChunkSpare = [];
  function terrainChunkNew(key) {
    var side = Math.ceil((TERRAIN_CHUNK_PX + TERRAIN_CHUNK_PAD * 2) * TERRAIN_CHUNK_RENDER_SCALE), spare = terrainChunkSpare.pop(), c = spare && spare.canvas;
    while (spare && c.width !== side) { if (isMobile) c.width = 0; spare = terrainChunkSpare.pop(); c = spare && spare.canvas; }
    if (!spare) { c = document.createElement('canvas'); c.width = c.height = side; }
    terrainChunkCount++;
    return terrainChunkCache[key] = { canvas: c, ctx: spare ? spare.ctx : c.getContext('2d'), dirty: true, touched: false, job: null,
      scale: TERRAIN_CHUNK_RENDER_SCALE, lastUsed: 0, ready: false, now: false, redo: null, waited: 0 };
  }

  /* ---- Painting out of sight ----
     A changed block keeps showing its picture while the new one is painted on a
     hidden canvas, a turn at a time, and then they trade places. The block with
     the hole in it can't wait, so that one is painted before the hole exists:
     while the drill is still at a tile, paint the ground as it will look
     without it. */
  function terrainRedoNew() {
    var side = Math.ceil((TERRAIN_CHUNK_PX + TERRAIN_CHUNK_PAD * 2) * TERRAIN_CHUNK_RENDER_SCALE), spare = terrainChunkSpare.pop(), c = spare && spare.canvas;
    while (spare && c.width !== side) { if (isMobile) c.width = 0; spare = terrainChunkSpare.pop(); c = spare && spare.canvas; }
    if (!spare) { c = document.createElement('canvas'); c.width = c.height = side; }
    return { canvas: c, ctx: spare ? spare.ctx : c.getContext('2d'), scale: TERRAIN_CHUNK_RENDER_SCALE,
      job: null, touched: false, dirty: true, ready: false, paintVersion: 0 };
  }
  function terrainRedoDrop(redo) {
    if (terrainChunkSpare.length < 12) terrainChunkSpare.push(redo); else if (isMobile) redo.canvas.width = 0;
  }
  function terrainRedoSwap(chunk, redo) {
    var c = chunk.canvas, g = chunk.ctx;
    chunk.canvas = redo.canvas; chunk.ctx = redo.ctx; chunk.scale = redo.scale;
    chunk.dirty = chunk.touched = chunk.now = false; chunk.redo = null; chunk.waited = 0;
    chunk.paintVersion = (chunk.paintVersion || 0) + 1;
    redo.canvas = c; redo.ctx = g;
    terrainRedoDrop(redo);
  }
  // One turn of a changed block. True once the new picture is up.
  function terrainRedoTurn(chunkR, chunkC, chunk) {
    var redo = chunk.redo;
    if (redo && redo.scale !== TERRAIN_CHUNK_RENDER_SCALE) { terrainRedoDrop(redo); redo = null; }
    if (!redo) redo = chunk.redo = terrainRedoNew();
    if (!redo.job || redo.touched) terrainChunkJob(chunkR, chunkC, redo);
    if (!terrainChunkTurn(redo)) return false;
    terrainRedoSwap(chunk, redo);
    return true;
  }

  var terrainCut = null, terrainCutLast = null;
  // The tile the drill is at, or the next one along while it moves up to it.
  function terrainCutTarget() {
    if (drilling) return terrainCutLast = { r: drilling.r, c: drilling.c, dir: drilling.dirVec };
    var L = terrainCutLast;
    if (!L || !(player.drillGlideT > 0) || L.dir !== player.drillGlideDir) return null;
    return { r: L.r + (L.dir === 'd' ? 1 : L.dir === 'u' ? -1 : 0), c: L.c + (L.dir === 'r' ? 1 : L.dir === 'l' ? -1 : 0), dir: L.dir };
  }
  function terrainCutDrop() {
    if (terrainCut) for (var i = 0; i < terrainCut.list.length; i++) if (terrainCut.list[i].redo) terrainRedoDrop(terrainCut.list[i].redo);
    terrainCut = null;
  }
  function terrainCutAim() {
    var at = terrainCutTarget();
    if (terrainCut && at && at.r === terrainCut.r && at.c === terrainCut.c && terrainCut.cache === terrainChunkCache && terrainCut.scale === TERRAIN_CHUNK_RENDER_SCALE) return;
    var tile = at && getTileObj(at.r, at.c);
    if (!tile || (!drilling && drillBlockReason(tile, at.r))) { if (!at || tile) terrainCutDrop(); return; }
    terrainCutDrop();
    var T = TERRAIN_CHUNK_TILES, kind = clearedKindForTile(at.r, at.c, tile), ownR = Math.floor(at.r / T), ownC = Math.floor(at.c / T), list = [];
    for (var cr = Math.floor((at.r - 1) / T); cr <= Math.floor((at.r + 1) / T); cr++) for (var cc = Math.floor((at.c - 1) / T); cc <= Math.floor((at.c + 1) / T); cc++) {
      var chunk = terrainChunkCache[terrainChunkKey(cr, cc)], own = cr === ownR && cc === ownC;
      if (!chunk || !chunk.ready || Math.abs(chunk.scale - TERRAIN_CHUNK_RENDER_SCALE) > 0.01) continue;
      var entry = { r: cr, c: cc, chunk: chunk, redo: null, done: false };
      if (own) list.unshift(entry); else list.push(entry);
    }
    terrainCut = { r: at.r, c: at.c, kind: kind, list: list, cache: terrainChunkCache, scale: TERRAIN_CHUNK_RENDER_SCALE };
  }
  // Paint one turn of a block as if the tile were already gone. Nothing else
  // runs in between, so nothing else can see the world like that.
  function terrainCutTurn(entry) {
    var cut = terrainCut, row = world[cut.r], tile = row[cut.c], key = terrainClearKey(cut.r, cut.c), had = terrainClearedKinds[key];
    if (!entry.redo) entry.redo = terrainRedoNew();
    row[cut.c] = null;
    if (cut.kind) terrainClearedKinds[key] = cut.kind;
    try {
      if (!entry.redo.job || entry.redo.touched) terrainChunkJob(entry.r, entry.c, entry.redo);
      entry.done = terrainChunkTurn(entry.redo);
    } finally {
      row[cut.c] = tile;
      if (had === undefined) delete terrainClearedKinds[key]; else terrainClearedKinds[key] = had;
    }
  }
  // Something else changed there: what has been painted no longer holds.
  function terrainCutTouched(chunk) {
    if (terrainCut) for (var i = 0; i < terrainCut.list.length; i++) if (terrainCut.list[i].chunk === chunk) {
      terrainCut.list[i].done = false;
      if (terrainCut.list[i].redo) terrainCut.list[i].redo.touched = true;
    }
  }
  // The tile broke. Hand over what is painted, before the blocks around it are
  // marked as changed.
  function terrainCutTake(r, c) {
    var cut = terrainCut;
    if (!cut || cut.r !== r || cut.c !== c || cut.cache !== terrainChunkCache || cut.scale !== TERRAIN_CHUNK_RENDER_SCALE ||
      (cut.kind || null) !== (terrainClearedKinds[terrainClearKey(r, c)] || null)) return null;
    terrainCut = null;
    return cut;
  }
  function terrainCutPlace(cut) {
    for (var i = 0; i < cut.list.length; i++) {
      var e = cut.list[i], redo = e.redo, chunk = e.chunk;
      if (!redo) continue;
      if (terrainChunkCache[terrainChunkKey(e.r, e.c)] !== chunk || redo.touched) { terrainRedoDrop(redo); continue; }
      if (chunk.redo) { terrainRedoDrop(chunk.redo); chunk.redo = null; }
      if (e.done) terrainRedoSwap(chunk, redo);
      else chunk.redo = redo; // its last turns see the real hole
    }
  }

  /* ---- The ground ahead ----
     A new block used to be painted when its edge came into view, all of it in
     that frame. Paint the ones the rig is heading for a turn or two at a time.
     Half a second ahead covers a flight across town. */
  var TERRAIN_AHEAD_MS = 0.7;
  function terrainAhead() {
    if (introPhase !== 'done') return;
    terrainCutAim();
    if (terrainChunkRebuildsThisFrame) return;
    var vx = player.vx || 0, vy = player.vy || 0, P = TERRAIN_CHUNK_PX, deadline = performance.now() + TERRAIN_AHEAD_MS;
    var c0 = Math.max(0, Math.floor((cam.x - 40 + Math.min(0, vx * 0.55)) / P)), c1 = Math.min(Math.floor((COLS * TILE - 1) / P), Math.floor((cam.x + screenW + 40 + Math.max(0, vx * 0.55)) / P));
    var r0 = Math.max(0, Math.floor((cam.y - 40 + Math.min(0, vy * 0.4)) / P)), r1 = Math.min(Math.floor((TOTAL_ROWS * TILE - 1) / P), Math.floor((cam.y + screenH + 40 + Math.max(0, vy * 0.4)) / P));
    do {
      // First the block that is about to have a hole in it.
      var cut = terrainCut, entry = null, i;
      if (cut && cut.list.length && !cut.list[0].done) { terrainCutTurn(cut.list[0]); continue; }
      // Then a changed one, the one waiting longest first.
      if (terrainWaiting.length) {
        var w = 0;
        for (i = 1; i < terrainWaiting.length; i++) if (terrainWaiting[i].chunk.waited > terrainWaiting[w].chunk.waited) w = i;
        if (terrainRedoTurn(terrainWaiting[w].r, terrainWaiting[w].c, terrainWaiting[w].chunk)) terrainWaiting.splice(w, 1);
        continue;
      }
      if (cut) for (i = 1; i < cut.list.length && !entry; i++) if (!cut.list[i].done) entry = cut.list[i];
      if (entry) { terrainCutTurn(entry); continue; }
      // Then new ones. Finish one already begun before starting another,
      // nearest first.
      var best = null, bestR = 0, bestC = 0, score = Infinity, midC = (cam.x + screenW / 2) / P - 0.5, midR = (cam.y + screenH / 2) / P - 0.5;
      for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) {
        var chunk = terrainChunkCache[terrainChunkKey(r, c)];
        if (chunk && chunk.ready) continue;
        var s = (chunk && chunk.job ? -1000 : 0) + Math.abs(c - midC) + Math.abs(r - midR);
        if (s < score) { score = s; best = chunk || true; bestR = r; bestC = c; }
      }
      if (!best) return;
      if (best === true) best = terrainChunkNew(terrainChunkKey(bestR, bestC));
      best.lastUsed = ++terrainChunkUseTick;
      if (!best.job || best.touched) terrainChunkJob(bestR, bestC, best);
      terrainChunkTurn(best);
    } while (performance.now() < deadline);
  }

  var TERRAIN_REDO_WAIT = 14, terrainWaiting = [];
  function getTerrainChunk(chunkR, chunkC) {
    var key = terrainChunkKey(chunkR, chunkC);
    var chunk = terrainChunkCache[key];
    var needsScale = chunk && Math.abs((chunk.scale || 1) - TERRAIN_CHUNK_RENDER_SCALE) > 0.01;
    if (!chunk) chunk = terrainChunkNew(key);
    chunk.lastUsed = ++terrainChunkUseTick;
    // Loading can prepare a complete view under its cover. Live zoom, resize,
    // mining and slime activation keep the ordinary bounded rebuild rate.
    var rebuildsLimit = introPhase !== 'done' && terrainWarmupFrames > 0 ? 80 : TERRAIN_CHUNK_REBUILDS_PER_FRAME;
    // In play a changed block can wait for its hidden copy (terrainAhead),
    // unless the hole is in it, or it has waited long enough.
    if (chunk.ready && chunk.dirty && !chunk.now && !needsScale && introPhase === 'done' && chunk.waited < TERRAIN_REDO_WAIT) {
      chunk.waited++;
      terrainWaiting.push({ r: chunkR, c: chunkC, chunk: chunk });
      return chunk;
    }
    if (chunk.dirty && chunk.redo && !needsScale && terrainChunkRebuildsThisFrame < rebuildsLimit) {
      while (!terrainRedoTurn(chunkR, chunkC, chunk));
      terrainChunkRebuildsThisFrame++;
      return chunk;
    }
    if ((chunk.dirty || needsScale) && terrainChunkRebuildsThisFrame < rebuildsLimit) {
      if (chunk.redo) { terrainRedoDrop(chunk.redo); chunk.redo = null; }
      if (needsScale) {
        var logicalSize = TERRAIN_CHUNK_PX + TERRAIN_CHUNK_PAD * 2;
        chunk.canvas.width = Math.ceil(logicalSize * TERRAIN_CHUNK_RENDER_SCALE);
        chunk.canvas.height = Math.ceil(logicalSize * TERRAIN_CHUNK_RENDER_SCALE);
        chunk.scale = TERRAIN_CHUNK_RENDER_SCALE;
        chunk.job = null;
      }
      renderTerrainChunk(chunkR, chunkC, chunk);
      chunk.now = false; chunk.waited = 0;
      terrainChunkRebuildsThisFrame++;
    }
    return chunk;
  }

  // Cache short runs of neighbouring chunks at their ORIGINAL bitmap scale.
  // The final draw keeps its own filtering and the fractional camera
  // transform. Integer cache scales permit an unfiltered, pixel-aligned copy;
  // fractional scales retain the direct path to avoid resampling their seams.
  var terrainBatches = {};
  var terrainBatchOwner = null;
  var terrainBatchCount = 0, terrainBatchBytes = 0, terrainBatchTick = 0;
  var terrainBatchRun = [null, null, null, null];
  var terrainBatchBuilds = 0, terrainBatchDraws = 0, terrainDirectDraws = 0;

  var terrainBatchBudget = (typeof isMobile !== 'undefined' && isMobile ? 6 : 32) * 1024 * 1024;

  function terrainBatchMakeRoom(bytes) {
    while (terrainBatchCount >= 24 || terrainBatchBytes + bytes > terrainBatchBudget) {
      var oldest = null, tick = terrainBatchTick - 1;
      for (var key in terrainBatches) if (terrainBatches[key].tick < tick) {
        oldest = key; tick = terrainBatches[key].tick;
      }
      // A large lit view may exceed the cache. Keep its resident strips and
      // draw the rest directly instead of evicting and rebuilding every frame.
      if (oldest === null) return false;
      if (isMobile) terrainBatches[oldest].canvas.width = 0;
      terrainBatchBytes -= terrainBatches[oldest].bytes;
      delete terrainBatches[oldest]; terrainBatchCount--;
    }
    return true;
  }

  function drawTerrainRun(cr, cc, count) {
    if (!count) return;
    var scale = terrainBatchRun[0].scale || 1;
    var source = (TERRAIN_CHUNK_PAD - 1) * scale;
    var side = (TERRAIN_CHUNK_PX + 2) * scale;
    var x = cc * TERRAIN_CHUNK_PX - 1, y = cr * TERRAIN_CHUNK_PX - 1;
    var batch = null, key, valid = false, i;
    if (count > 1 && scale === Math.floor(scale)) {
      key = cr + ':' + cc + ':' + count;
      batch = terrainBatches[key];
      if (batch && batch.scale !== scale) {
        if (isMobile) batch.canvas.width = 0;
        terrainBatchBytes -= batch.bytes; terrainBatchCount--;
        delete terrainBatches[key]; batch = null;
      }
      valid = !!batch && batch.scale === scale;
      if (valid) for (i = 0; i < count; i++) {
        if (batch.chunks[i] !== terrainBatchRun[i] || batch.versions[i] !== terrainBatchRun[i].paintVersion) {
          valid = false; break;
        }
      }
      // A cold view or mining burst uses the direct path while a bounded
      // number of strips is prepared. Never defer a changed tile's drawing.
      var width = (count * TERRAIN_CHUNK_PX + 2) * scale;
      if (!valid && terrainBatchBuilds < 2 && (batch || terrainBatchMakeRoom(width * side * 4))) {
        if (!batch) {
          var cv = document.createElement('canvas');
          cv.width = width; cv.height = side;
          batch = terrainBatches[key] = { canvas: cv, ctx: cv.getContext('2d'), scale: scale,
            chunks: [], versions: [], bytes: width * side * 4, tick: 0 };
          terrainBatchBytes += batch.bytes; terrainBatchCount++;
        }
        var g = batch.ctx;
        g.clearRect(0, 0, width, side);
        g.imageSmoothingEnabled = false;
        for (i = 0; i < count; i++) {
          var chunk = terrainBatchRun[i];
          g.drawImage(chunk.canvas, source, source, side, side, i * TERRAIN_CHUNK_PX * scale, 0, side, side);
          batch.chunks[i] = chunk; batch.versions[i] = chunk.paintVersion;
        }
        terrainBatchBuilds++;
        valid = true;
      }
    }
    if (valid) {
      batch.tick = terrainBatchTick;
      ctx.drawImage(batch.canvas, x, y, batch.canvas.width / scale, batch.canvas.height / scale);
      terrainBatchDraws++;
    } else {
      for (i = 0; i < count; i++) {
        ctx.drawImage(terrainBatchRun[i].canvas, source, source, side, side,
          x + i * TERRAIN_CHUNK_PX, y, TERRAIN_CHUNK_PX + 2, TERRAIN_CHUNK_PX + 2);
        terrainDirectDraws++;
      }
    }
  }

  function trimTerrainBatches() {
    // Bound both texture bytes and retained source-chunk references. These
    // caches also become invalid by identity when world/zoom caches reset.
    while (terrainBatchCount > 24 || terrainBatchBytes > terrainBatchBudget) {
      var oldest = null, tick = Infinity;
      for (var key in terrainBatches) if (terrainBatches[key].tick < tick) {
        oldest = key; tick = terrainBatches[key].tick;
      }
      if (oldest === null) break;
      if (isMobile) terrainBatches[oldest].canvas.width = 0;
      terrainBatchBytes -= terrainBatches[oldest].bytes;
      delete terrainBatches[oldest]; terrainBatchCount--;
    }
    for (var i = 0; i < 4; i++) terrainBatchRun[i] = null;
  }

  function drawTerrainChunks(startRow, endRow, startCol, endCol) {
    if (terrainBatchOwner !== terrainChunkCache) {
      terrainBatchOwner = terrainChunkCache;
      terrainBatches = {}; terrainBatchCount = terrainBatchBytes = 0;
    }
    terrainChunkRebuildsThisFrame = 0;
    terrainChunkPendingThisFrame = 0;
    terrainWaiting.length = 0;
    terrainBatchBuilds = terrainBatchDraws = terrainDirectDraws = 0;
    terrainBatchTick++;
    // A cut on a chunk corner can invalidate four chunks at once. Spend
    // the first rebuild on the block under the bit so stale rock never
    // shows through the opening as the last pieces come loose.
    var cut = drillAnim.stroke;
    if (cut && !cut.moon) {
      getTerrainChunk(Math.floor(cut.drill.r / TERRAIN_CHUNK_TILES), Math.floor(cut.drill.c / TERRAIN_CHUNK_TILES));
    }
    // There is no ground above row 0.
    var chunkR0 = Math.max(0, Math.floor((startRow - 1) / TERRAIN_CHUNK_TILES));
    var chunkR1 = Math.floor((endRow + 1) / TERRAIN_CHUNK_TILES);
    var chunkC0 = Math.floor((startCol - 1) / TERRAIN_CHUNK_TILES);
    var chunkC1 = Math.floor((endCol + 1) / TERRAIN_CHUNK_TILES);
    var oldSmoothing = ctx.imageSmoothingEnabled;
    var oldQuality = ctx.imageSmoothingQuality;
    ctx.imageSmoothingEnabled = true;
    // Enlarging with "high" runs a 16-sample filter for every pixel, which
    // cost 5 ms of GPU time a frame when zoomed in. Plain filtering takes
    // 0.3 ms and looks the same on this art (62 dB, at most 10 levels in 255).
    // Shrinking keeps "high": it reads a mipmap and is just as cheap.
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality =
      (dpr || 1) * (worldScale || 1) >= TERRAIN_CHUNK_RENDER_SCALE - 0.01 ? 'low' : 'high';
    for (var cr = chunkR0; cr <= chunkR1; cr++) {
      var runCount = 0, runStart = chunkC0;
      for (var cc = chunkC0; cc <= chunkC1; cc++) {
        if (runCount && cc % 4 === 0) {
          drawTerrainRun(cr, runStart, runCount); runCount = 0;
        }
        // Nothing shows under full dark. Its blocks still get painted, so that
        // opening a cave does not need them all at once, but in turns.
        var hidden = lightFogFullyCovers(cr * TERRAIN_CHUNK_TILES, (cr + 1) * TERRAIN_CHUNK_TILES - 1,
          cc * TERRAIN_CHUNK_TILES, (cc + 1) * TERRAIN_CHUNK_TILES - 1);
        if (hidden) {
          var resting = terrainChunkCache[terrainChunkKey(cr, cc)];
          if (resting) resting.lastUsed = ++terrainChunkUseTick;
          terrainHiddenChunks++;
          drawTerrainRun(cr, runStart, runCount); runCount = 0;
          continue;
        }
        var chunk = getTerrainChunk(cr, cc);
        if (!chunk.ready || chunk.dirty || Math.abs((chunk.scale || 1) - TERRAIN_CHUNK_RENDER_SCALE) > 0.01) terrainChunkPendingThisFrame++;
        if (!chunk.ready) {
          drawTerrainRun(cr, runStart, runCount); runCount = 0;
          continue;
        }
        if (!runCount) runStart = cc;
        if (runCount && terrainBatchRun[0].scale !== chunk.scale) {
          drawTerrainRun(cr, runStart, runCount); runCount = 0; runStart = cc;
        }
        terrainBatchRun[runCount++] = chunk;
      }
      drawTerrainRun(cr, runStart, runCount);
    }
    ctx.imageSmoothingEnabled = oldSmoothing;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = oldQuality;
    terrainAhead();
    var chunkCount = (chunkR1 - chunkR0 + 1) * (chunkC1 - chunkC0 + 1);
    terrainVisibleThisFrame = chunkCount - terrainHiddenChunks;
    trimTerrainChunkCache(chunkCount);
    trimTerrainBatches();
  }

