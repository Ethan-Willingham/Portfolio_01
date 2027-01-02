  // Four JS decimal strings per settled grain used more room than the terrain.
  // Snapshot the simulation's native 32-bit floats, in little endian order,
  // using 15 payload bits per UTF-16 unit. Avoid JSON escapes and surrogates.
  function creekPack(a) {
    if (!a || a.length < 64) return a;
    var raw = new DataView(new ArrayBuffer(a.length * 4));
    for (var i = 0; i < a.length; i++) raw.setFloat32(i*4, a[i], true);
    var buf = new Uint16Array(8192), out = [], index = 0, bits = 0, tail = 0;
    for (var j = 0; j < raw.byteLength; j++) {
      tail |= raw.getUint8(j) << bits; bits += 8;
      if (bits >= 15) {
        buf[index++] = 0x400+(tail & 32767); tail >>>= 15; bits -= 15;
        if (index === buf.length) { out.push(String.fromCharCode.apply(null, buf)); index = 0; }
      }
    }
    if (bits) buf[index++] = 0x400+tail;
    out.push(String.fromCharCode.apply(null, buf.subarray(0,index)));
    return { count:a.length, data:out.join('') };
  }
  function creekUnpack(a) {
    if (!a || Array.isArray(a)) return a;
    if (typeof a.data !== 'string' || a.count < 0 || a.count > 2400000 || a.data.length !== Math.ceil(a.count*32/15)) throw Error('Invalid particle block');
    var raw = new DataView(new ArrayBuffer(a.count*4)), index = 0, bits = 0, tail = 0;
    for (var i = 0; i < a.data.length; i++) {
      tail |= (a.data.charCodeAt(i) - 0x400) << bits; bits += 15;
      while (bits >= 8 && index < raw.byteLength) {
        raw.setUint8(index++, tail & 255); bits -= 8; tail >>>= 8;
      }
    }
    var result = new Array(a.count);
    for (var j = 0; j < a.count; j++) result[j]=raw.getFloat32(j*4,true);
    return result;
  }
  function creekParticles(env,codec) {
    if (env.rain && env.rain.enabled) {
      env.rain.water = codec(env.rain.water);
      if (env.rain.snow) env.rain.snow.particles = codec(env.rain.snow.particles);
    }
    if (env.casting) {
      env.casting.iron = codec(env.casting.iron);
      if (Array.isArray(env.casting.bodies)) env.casting.bodies.forEach(function(b){
        b.local=codec(b.local);b.load=codec(b.load);
        b.ids=codec(b.ids);b.links=codec(b.links);
      });
      var bins = env.casting.bins;
      if (bins) Object.keys(bins).forEach(function(k){ bins[k] = codec(bins[k]); });
    }
    var b = env.mineralLiquids && env.mineralLiquids.parked;
    if (b) Object.keys(b).forEach(function(k){ b[k] = codec(b[k]); });
    return env;
  }
  function creekWrite(key,blob) {
    try { localStorage.setItem(key,blob); }
    catch (e) {
      if (e.name !== 'QuotaExceededError') throw e;
      // A long-lived world may fit once but not twice. Replace the last
      // successful slot atomically, preserving it if the replacement fails.
      var other = key === SAVE_KEY_A ? SAVE_KEY_B : SAVE_KEY_A;
      var prev = localStorage.getItem(key), last = localStorage.getItem(other);
      if (!last) throw e;
      if (prev && JSON.parse(prev).n > JSON.parse(last).n) {
        var t = other; other = key; key = t;
      }
      localStorage.removeItem(key);
      localStorage.setItem(other,blob);
    }
  }
