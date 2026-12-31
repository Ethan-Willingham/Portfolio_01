  // A paid bath earns a guest's help even after they ride the wind home.
  // Keep their appearance and identity, never the live solver or a payout.
  function watchCrewRecord(s) {
    if (!s || !Number.isSafeInteger(s.id) || s.id < 1 || s.id >= Number.MAX_SAFE_INTEGER) return null;
    var seed = Number.isFinite(s.seed) ? Math.max(0, Math.min(1, s.seed)) : (s.id * 0.61803398875) % 1;
    var radius = Number.isFinite(s.r) ? s.r : s.radius;
    return {
      id: s.id, hue: Number.isFinite(s.hue) ? Math.max(0, Math.min(360, s.hue)) : Math.floor(seed * 360),
      seed: seed, r: Number.isFinite(radius) ? Math.max(22, Math.min(27, radius)) : 22 + 5 * seed
    };
  }

  function watchCrewRemember(s) {
    var guest = watchCrewRecord(s);
    if (!guest || !watch) return;
    var list = watch.roster;
    var previous = list.findIndex(function (g) { return g.id === guest.id; });
    if (previous >= 0) list.splice(previous, 1);
    list.push(guest);
    // Same history window as the lodge. Occupied towers keep their own crew.
    if (list.length > 120) list.splice(0, list.length - 120);
  }

  function watchCrewList() {
    if (!watch) return [];
    var taken = new Set(), live = new Map(), crew = [];
    watch.towers.forEach(function (t) { if (t.crew) taken.add(t.crew.id); });
    skySlimes.forEach(function (s) { taken.add(s.id); });
    if (siphon.passenger) taken.add(siphon.passenger.id);
    bathGuests.forEach(function (g) {
      if (!g.paid || !g.s.bathed || bathTool.held === g) taken.add(g.s.id);
      else live.set(g.s.id, g.s);
    });
    jelloBodies.forEach(function (b) {
      var m = b.surfaceSlime;
      if (!m) return;
      if (b._grabbed || b._carried || (surfaceSlimeGrip && surfaceSlimeGrip.body === b)) taken.add(m.id);
      // The starting dev residents can crew towers without a paid visit.
      else if (m.journey || (typeof devMode !== 'undefined' && devMode)) live.set(m.id, m);
    });
    function offer(s) {
      if (!s || taken.has(s.id)) return;
      var entry = watchCrewRecord(live.get(s.id) || s);
      if (entry) {
        taken.add(entry.id);
        crew.push(entry);
      }
    }
    for (var i = watch.roster.length - 1; i >= 0; i--) offer(watch.roster[i]);
    // Older saves stored the last paid guests in the shell ledger. A wild
    // cave slime has neither a bath record nor a journey and stays in the cave.
    var archive = p3 && p3.archive;
    if (archive) for (i = archive.length - 1; i >= 0; i--) offer(archive[i]);
    live.forEach(offer);
    return crew;
  }

  function watchCrewAssign(tower, guestId) {
    if (!tower || tower.crew || bathMode || bathFading) return false;
    var guest = watchCrewList().find(function (g) { return g.id === guestId; });
    if (!guest) return false;
    // Take ownership before the exit hop or the next surface solver update.
    // The caller saves the whole build, its cost and this move together.
    var inside = bathGuests.findIndex(function (g) { return g.s.id === guestId; });
    if (inside >= 0) bathGuests.splice(inside, 1);
    var body = bathResident(guestId);
    if (body) {
      jelloBodies.splice(jelloBodies.indexOf(body), 1);
      jelloCount = jelloTotalPoints();
    }
    var index = watch.roster.findIndex(function (g) { return g.id === guestId; });
    if (index >= 0) watch.roster.splice(index, 1);
    tower.crew = guest;
    return true;
  }

  function watchCrewRelease(tower) {
    var guest = watchCrewRecord(tower && tower.crew);
    if (!guest) return false;
    tower.crew = null;
    watchCrewRemember(guest);
    // Reuse the bath's collision-tested exit. With a crowded doorstep or a
    // full solver the guest stays available in the roster instead.
    if (ENABLE_JELLO && !bathResident(guest.id) &&
        !bathGuests.some(function (g) { return g.s.id === guest.id; })) {
      guest.bathed = true;
      bathReleaseGuest({ s: guest, slot: guest.id % 2 });
    }
    return true;
  }
