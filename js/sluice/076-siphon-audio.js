  // One pressure voice at a time. Only material actually transferred
  // through the nozzle contributes. The store pump has its own loop.
  var siphonAudioFlow = 0, siphonAudioVoice = '', siphonAudioGap = 0;
  var siphonAudioImpactGap = 0;

  function siphonAudioTick(dt) {
    if (!(dt > 0)) return;
    dt = Math.min(0.1, dt);
    var quiet = gamePaused || gameOver || gameWon || shopOpen || shopState !== 'closed' ||
      ledgerOpen || cargoManifestOpen || bathMode || introPhase !== 'done' ||
      (typeof document !== 'undefined' && document.hidden);
    var jet = (p3Jet.armed && p3Jet.pointer !== null) || (typeof castRig !== 'undefined' && castRig.mode==='mineral' && castRig.pouring);
    var available = !quiet && (siphon.equipped || siphon.dump || jet) && siphonAvailable();
    var moving = available && siphon.flow > 0;
    var rate = jet ? 3350 : siphon.dump ? siphon.capacity / .6 : 6200;
    var transfer = moving ? Math.min(1, siphon.flow / Math.max(1, dt * rate)) : 0;
    siphonAudioFlow += (transfer - siphonAudioFlow) * (1 - Math.exp(-dt * (moving ? 12 : 24)));
    if (moving) {
      var fullness = Math.min(1, siphonTotal() / Math.max(1, siphon.capacity));
      var spray = jet || !!siphon.dump;
      var powder = jet ? (siphon.selected === 5 || (p3Jet.cooling && !siphon.selected && p3.pump >= 2)) :
        siphon.powderFlow > siphon.flow * (siphonAudioVoice === 'snow-flow' ? .34 : .66);
      var name = powder ? 'snow-flow' : spray ? 'water-pour' : 'water-siphon';
      if (siphonAudioVoice && siphonAudioVoice !== name) sfxStopLoop(siphonAudioVoice, 60);
      var load = Math.sqrt(siphonAudioFlow);
      sfxLoop(name, {
        gain: (.09 + .37 * load) * (spray ? 1 : siphon.power),
        pitch: (jet ? 1.13 : spray ? .84 : .91) + .14 * load + .065 * fullness,
        filter: (jet ? 2850 : spray ? 1960 : 980) + 1160 * load,
        pan: jet ? .25 * Math.cos(p3Jet.angle) : 0, ramp: .07
      });
      siphonAudioVoice = name;
      siphonAudioGap = .045;
    } else if (siphonAudioVoice && (!available || (siphonAudioGap -= dt) <= 0)) {
      // Bridge sparse extraction frames. A released tool still stops on
      // the first idle frame, even when the last parcel emptied the tank.
      sfxStopLoop(siphonAudioVoice, 75);
      siphonAudioVoice = '';
    }
    if (!available) siphonAudioFlow = 0;

    // Count edges rather than polling contact. At rest a body can touch the
    // floor thousands of times without making another sound. First seeing
    // a saved guest establishes its baseline; it never replays old bounces.
    siphonAudioImpactGap = Math.max(0, siphonAudioImpactGap - dt);
    var guests = typeof skySlimes !== 'undefined' ? skySlimes : [];
    var best = null, bestWeight = 0;
    for (var i = 0; i < guests.length; i++) {
      var s = guests[i], previous = s._audioBounces;
      s._audioBounces = s.bounces;
      if (previous === undefined || s.bounces <= previous || quiet || siphonAudioImpactGap > 0) continue;
      if (s.x + s.r < cam.x || s.x - s.r > cam.x + screenW ||
          s.y + s.r < cam.y || s.y - s.r > cam.y + screenH) continue;
      var speed = Math.hypot(s.vx, s.vy);
      if (speed < 38) continue;
      var dx = s.x - player.x - PLAYER_W * 0.5, dy = s.y - player.y - PLAYER_H * 0.5;
      var near = Math.max(0, 1 - Math.hypot(dx, dy) / (TILE * 14));
      var power = Math.min(1, (speed - 28) / 430), weight = power * near * near;
      if (weight > bestWeight) { best = s; bestWeight = weight; }
    }
    if (best && bestWeight > 0.02) {
      sfxPlay(best.wet > 0.2 ? 'jello-slap' : 'jello-wobble', {
        gain: 0.08 + bestWeight * 0.30,
        rate: 1.05 - (best.r - 22) * 0.026 + Math.min(4, best.bounces) * 0.014,
        pan: sfxPanAt(best.x)
      });
      siphonAudioImpactGap = 0.13;
    }
  }

