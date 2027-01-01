/* ============================================================================
   Sluice audio engine  —  SluiceAudio
   ----------------------------------------------------------------------------
   A standalone Web Audio subsystem, sibling to liquid-wgpu.js: its own file,
   its own global, loaded by sluice.html, and called into by the game. It is
   NOT part of the sluice.js IIFE bundle (kept separate so it never collides
   with the heavily-edited game bundle, same as the WebGPU solvers).

   Implements MUSIC_BIBLE.md §5:
     - bus graph + ducking
     - one sparse cue scheduler (towns, travel, underground)
     - depth-aware cue selection, combat layering, day/night treatment
     - depth + fast-fall lowpass filters
     - a small one-shot / SFX player

   Implements SFX_BIBLE.md §3/§5/§6/§8 + SFX_PROMPT_SYSTEM.md (the SFX pass):
     - IEZA buses: four gain groups under one sfxMaster — Effect + Zone
       (diegetic, routed through the depth lowpass) and Interface + Affect
       (non-diegetic, dry, NEVER depth-muffled)
     - SFX_MANIFEST: the full roster, kebab key -> assets/sfx/ file(s); pools
       are 'key_1.m4a'..'key_N.m4a'. A missing file skips silently, so dropping
       assets into assets/sfx/ lights them up with no code change.
     - playSfx(name, opts): pool one-shot player — round-robin-random (never
       the same variant twice in a row), ±3% pitch jitter (per-sound override)
       + ±2 dB volume jitter, ~24-voice cap with oldest-quietest stealing,
       optional runtime pan. opts = { bus, gain, rate, jitter, pan }.
     - createLoopVoice(name, busId): a parameter-driven continuous loop (the
       engine-RPM model, SFX_BIBLE §2.6) — handle.start(fadeS) / stop(fadeMs) /
       setPitch(rate, ramp) / setFilter(hz, ramp) / setGain(g, ramp), all
       zipper-free via setTargetAtTime. Drill grind, jetpack, fall-wind,
       lava-sizzle, the ambience beds.
     - sfxLoop(name, opts): the keyed per-frame loop drive over the above —
       the game calls it every frame the loop should sound (gain/pitch/filter
       in opts) and just stops calling otherwise; a shared watchdog fades +
       frees abandoned loops (the flight-pack contract for asset loops).
       rig-hum, rig-drive, jet-spin, bomb-fuse, lava-sizzle, fuel-fill.
     - flight(state): the synthesized FLIGHT pack (no assets); shared jet
       soft throttle and a fast release.
       Built lazily from oscillators + one shared noise
       loop on the first per-frame call from the flight integrator, then
       only gains/frequencies move; a watchdog silences it when the calls
       stop (shop open, tab hidden). Lives under sfxEffect, so the SFX
       slider / mute / depth lowpass gate it like any other Effect.
     - IEZA ducking (SFX_BIBLE §8): an Interface one-shot ducks Effect
       (-4 dB, 150 ms recover); an Affect one-shot ducks Effect AND the music
       (-6 dB, 400 ms recover). Gain envelopes on the buses, no sidechain.
     - sfxMaster is the future SFX slider (setSfxVolume); setVolume stays the
       master, so the existing pause-screen slider keeps working unchanged.

   Game-facing one-liners (the convenience API):
     SluiceAudio.playSfx('ui-confirm')              // any rostered one-shot
     SluiceAudio.playSfx('hull-hit', { pan: 0.4 })  // panned by screen X
     SluiceAudio.sfx.drill.start('stone')           // spin-up + material grind
     SluiceAudio.sfx.drill.setSpeed(0.7)            // grind pitch/filter by tier
     SluiceAudio.sfx.drill.setProgress(0.9)         // pitch rise near the break
     SluiceAudio.sfx.drill.breakHit('crystal')      // the juice moment + debris
     SluiceAudio.sfx.drill.bounce()                 // cannot penetrate
     SluiceAudio.sfx.drill.stop()                   // release = ear-rest reward
     SluiceAudio.sfx.ambience.setZone('deep')       // crossfade the Zone bed
     SluiceAudio.sfxLoop('rig-hum', { gain: 1 })    // per-frame loop drive (watchdogged)
     SluiceAudio.flight(state)                      // per-frame synthesized flight pack
     SluiceAudio.setSfxVolume(0.8)                  // the SFX slider gate

   Design (MUSIC_BIBLE / MUSIC_PROMPT_SYSTEM Architecture v2):
     towns      = warm themes with long quiet stretches between songs
     travel     = a cue pool with long silences (no immediate repeat)
     underground= depth and danger choose the NEXT cue, after a quiet gap;
                  crossing a boundary never interrupts the current song;
                  depth slowly muffles the score via a lowpass
     combat     = a tense layer fades in over the current bed, releases on end
     death      = hard duck + the solo-piano lament one-shot
     events     = short one-shots, tuned pickups

   SFX ships with the original procedural bank in assets/sfx/. Rebuild with
   tools/audio/build-sfx.py. AAC one-shots, seamless PCM loops, no runtime
   synthesis cost for the bank. Missing replacements still skip gracefully.

   Code style mirrors the game: var (not let/const), single IIFE, no deps.
   ========================================================================= */
var SluiceAudio = (function () {
  'use strict';

  // ----- asset manifest: logical name -> file under assets/music/ -----------
  // Files are AAC .m4a (converted from the owner's WAVs with afconvert; no
  // ffmpeg on the box, so not Opus/webm yet, re-encode later if wanted). Any
  // file that is absent is skipped, and that cue is simply silent.
  // MUSIC lives in assets/music/; SFX lives in assets/sfx/ (SFX_MANIFEST below).
  var DIR = 'assets/music/';
  var MANIFEST = {
    // town themes (8 winners + town9 = town4 replacement; town id 0-7 -> townN, see TOWN_THEME)
    'town1': 'town1.m4a', 'town2': 'town2.m4a', 'town3': 'town3.m4a', 'town4': 'town4.m4a',
    'town5': 'town5.m4a', 'town6': 'town6.m4a', 'town7': 'town7.m4a', 'town8': 'town8.m4a',
    'town9': 'town9.m4a',
    // above-ground travel pool. Only 1-3 + 6 exist; travel4/travel5 were never
    // produced (no source WAVs), so they are commented out rather than 404-ing
    // on every boot. Uncomment them (+ re-add to TRAVEL_POOL) when the files land.
    'travel1': 'travel1.m4a', 'travel2': 'travel2.m4a', 'travel3': 'travel3.m4a',
    /* 'travel4': 'travel4.m4a', 'travel5': 'travel5.m4a', */ 'travel6': 'travel6.m4a',
    // underground cues (chosen by depth for the next music interval)
    'ug-l1': 'ug-l1.m4a', 'ug-l2': 'ug-l2.m4a', 'ug-l3': 'ug-l3.m4a', 'ug-l4': 'ug-l4.m4a',
    // combat layers
    'combat1': 'combat1.m4a', 'combat2': 'combat2.m4a',
    // List event-* cues only when their files ship. Desktop preloads
    // every event in this manifest on the first gesture.
    'death': 'death.m4a'
  };

  // ----- SFX manifest: logical name -> file(s) under assets/sfx/ -------------
  // The full roster from SFX_BIBLE.md §10 / SFX_PROMPT_SYSTEM.md §5. Same
  // graceful contract as the music manifest: every file that is absent is
  // skipped and that sound is simply silent, so the catalog ships ahead of the
  // assets and each .m4a lights up the moment it lands in assets/sfx/.
  //   b    IEZA bus (SFX_BIBLE §3): 'e' Effect | 'z' Zone | 'i' Interface | 'a' Affect
  //   ext  optional format override; PCM wav keeps loop boundaries gapless
  //   n    pool size (§5 anti-repetition): n 1 -> 'key.m4a'; n>1 -> 'key_1.m4a'..'key_N.m4a'
  //   loop true for continuous loops (played via createLoopVoice, §2.6)
  //   tread marks the rolling layers that recede together under a song
  //   g    base gain (pre-jitter), default 1
  //   j    pitch-jitter override (fraction; default SFX_PITCH_JITTER = ±3%)
  var SFX_DIR = 'assets/sfx/';
  var SFX_BANK_VERSION = '5';
  var SFX_MANIFEST = {
    // EFFECT — the drill flagship (SFX_BIBLE §6)
    'drill-wheel':          { b: 'e', n: 1, loop: true, ext: 'wav' },
    'drill-drum':           { b: 'e', n: 1, loop: true, ext: 'wav' },
    'drill-spinup':         { b: 'e', n: 1 },
    'drill-grind-dirt':     { b: 'e', n: 1, loop: true, ext: 'wav' },
    'drill-grind-stone':    { b: 'e', n: 1, loop: true, ext: 'wav' },
    'drill-grind-ice':      { b: 'e', n: 1, loop: true, ext: 'wav' },
    'drill-grind-crystal':  { b: 'e', n: 1, loop: true, ext: 'wav' },
    'drill-grind-metal':    { b: 'e', n: 1, loop: true, ext: 'wav' },
    'drill-grind-obsidian': { b: 'e', n: 1, loop: true, ext: 'wav' },
    'drill-break-dirt':     { b: 'e', n: 3 },
    'drill-break-stone':    { b: 'e', n: 3 },
    'drill-break-ice':      { b: 'e', n: 3 },
    'drill-break-crystal':  { b: 'e', n: 3 },
    'drill-break-metal':    { b: 'e', n: 3 },
    'drill-break-obsidian': { b: 'e', n: 3 },
    'drill-bounce':         { b: 'e', n: 3 },
    'debris':               { b: 'e', n: 4, g: 0.8 },
    // EFFECT — movement
    'footstep-dirt':        { b: 'e', n: 4, g: 0.7 },
    'footstep-grass':       { b: 'e', n: 4, g: 0.7 },
    'footstep-metal':       { b: 'e', n: 4, g: 0.7 },
    'jetpack-ignite':       { b: 'e', n: 1 },
    'jetpack-loop':         { b: 'e', n: 1, loop: true, ext: 'wav' },
    'jetpack-cutoff':       { b: 'e', n: 1 },
    'land-soft':            { b: 'e', n: 2, g: 0.8 },
    'land-hard':            { b: 'e', n: 2 },
    'land-damage':          { b: 'e', n: 2 },
    'fall-wind':            { b: 'z', n: 1, loop: true, ext: 'wav' },
    'rig-hum':              { b: 'e', n: 1, loop: true, ext: 'wav', g: 0.5 },
    // EFFECT — pickups, cargo, damage, tools
    'watch-bite':           { b: 'e', n: 2 },
    'watch-coil':           { b: 'e', n: 2 },
    'choir-return':         { b: 'e', n: 3 },
    'rock-chip':            { b: 'e', n: 4 },
    'auger-wood':           { b: 'e', n: 3 },
    'ore-pickup':           { b: 'e', n: 4 },
    'cargo-full':           { b: 'e', n: 1 },
    'bomb-bank':            { b: 'e', n: 3 },
    'bomb-knock':           { b: 'e', n: 3 },
    'rig-rupture':          { b: 'e', n: 1 },
    'bomb-throw':           { b: 'e', n: 2 },
    'bomb-fuse':            { b: 'e', n: 1, loop: true, ext: 'wav' },
    'bomb-small':           { b: 'e', n: 2 },
    'bomb-large':           { b: 'e', n: 2 },
    'rover-deploy':         { b: 'e', n: 2 },
    'rover-pop':            { b: 'e', n: 2 },
    'hull-hit':             { b: 'e', n: 3 },
    'teleport':             { b: 'e', n: 1 },
    // Water entry and exit, gated by hull contact and impact speed.
    'liquid-enter':         { b: 'e', n: 2 },
    'liquid-exit':          { b: 'e', n: 2 },
    'lava-sizzle':          { b: 'e', n: 1, loop: true, ext: 'wav' },
    'snow-flow':            { b: 'e', n: 1, loop: true, ext: 'wav' },
    'water-pour':           { b: 'e', n: 1, loop: true, ext: 'wav' },
    'water-siphon':         { b: 'e', n: 1, loop: true, ext: 'wav' },
    'water-sluice':         { b: 'e', n: 1, loop: true, ext: 'wav' },
    'hearth-fire':          { b: 'e', n: 1, loop: true, ext: 'wav' },
    'sluice-grit':          { b: 'e', n: 1, loop: true, ext: 'wav' },
    'hearth-bellows':       { b: 'e', n: 3 },
    'hearth-flint':         { b: 'e', n: 3 },
    'hearth-coal':          { b: 'e', n: 3 },
    'metal-latch':          { b: 'e', n: 3 },
    'hearth-rake':          { b: 'e', n: 1 },
    'sluice-hinge':         { b: 'e', n: 2 },
    'water-fill':           { b: 'e', n: 2 },
    'sluice-pan':           { b: 'e', n: 4 },
    'bath-bell':            { b: 'e', n: 1, ext: 'wav' },
    'jello-wobble':         { b: 'e', n: 3, g: 0.8 },
    'jello-churn':          { b: 'e', n: 5, g: 0.8 },
    'jello-slap':           { b: 'e', n: 6, g: 0.9 },
    // EFFECT — the rig movement voice (the player is a vehicle, not feet;
    // SFX_PROMPT_SYSTEM §5 Priority set — footstep-* stay reserved)
    'track-snow':           { b: 'e', n: 1, loop: true, ext: 'wav', tread: true },
    'track-gravel':         { b: 'e', n: 1, loop: true, ext: 'wav', tread: true },
    'air-hose':             { b: 'e', n: 1, loop: true, ext: 'wav' },
    'rig-drive':            { b: 'e', n: 1, loop: true, ext: 'wav', g: 0.7, tread: true },
    'jet-spin':             { b: 'e', n: 1, loop: true, ext: 'wav', g: 0.6 },
    // Retired: lateral flight uses the same engine voice as lift.
    'air-pulse':            { b: 'e', n: 6, g: 0.8 },
    // EFFECT — combat + the No Man's Zone course (085-combat.js /
    // 087-nmz-course.js). Auto-fire restraint: small, low-fatigue (§2.11);
    // the heavy receive stays 'hull-hit'.
    'turret-fire':          { b: 'e', n: 3, g: 0.7 },
    'enemy-hit':            { b: 'e', n: 3, g: 0.8 },
    'drone-down':           { b: 'e', n: 2 },
    'stinger-hit':          { b: 'e', n: 2, g: 0.8 },
    'missile-launch':       { b: 'e', n: 2 },
    'missile-hit':          { b: 'e', n: 2 },
    'flak-burst':           { b: 'e', n: 3, g: 0.9 },
    'obstacle-hit':         { b: 'e', n: 2 },
    'ring-collect':         { b: 'e', n: 2 },
    // ZONE — the ambience beds (SFX_BIBLE §7; depth crossfade, Stable Audio)
    'amb-snow':             { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-moon':             { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-banya':            { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-surface-day':      { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-surface-night':    { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-rain':             { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-storm':            { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-shallow':          { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-mid':              { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-deep':             { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-magma':            { b: 'z', n: 1, loop: true, ext: 'wav' },
    'amb-station':          { b: 'z', n: 1, loop: true, ext: 'wav' },
    // ZONE — the sparse emitter pool + surface one-shots (fired by the engine)
    'thunder':              { b: 'z', n: 3 },
    'amb-bird':             { b: 'z', n: 5 },
    'amb-oneshot-drip':     { b: 'z', n: 1 },
    'amb-oneshot-settle':   { b: 'z', n: 1 },
    'amb-oneshot-creak':    { b: 'z', n: 1 },
    'amb-oneshot-rockfall': { b: 'z', n: 1 },
    'amb-oneshot-groan':    { b: 'z', n: 1 },
    'amb-oneshot-pebble':   { b: 'z', n: 1 },
    'amb-oneshot-metal-tick': { b: 'z', n: 1 },
    'amb-oneshot-air-hiss': { b: 'z', n: 1 },
    // INTERFACE — restrained (SFX_BIBLE §2.11); dry, never depth-filtered
    'ui-click':             { b: 'i', n: 3 },
    'ui-open':              { b: 'i', n: 1, j: 0.01 },
    'ui-confirm':           { b: 'i', n: 1, j: 0.01 },
    'ui-denied':            { b: 'i', n: 1, j: 0.01 },
    'sell-tick':            { b: 'i', n: 4 },
    'fuel-fill':            { b: 'i', n: 1, loop: true, ext: 'wav' },
    'sell-total':           { b: 'i', n: 1, j: 0.01 },
    // AFFECT — emotional cues (always with a visual twin, SFX_BIBLE §13)
    'alert-fuel':           { b: 'a', n: 1, j: 0 },
    'alert-hull':           { b: 'a', n: 1, j: 0 },
    'danger-sting':         { b: 'a', n: 1, j: 0 },
    'depth-record':         { b: 'a', n: 1, j: 0 },
    'discovery':            { b: 'a', n: 1, j: 0 }
  };

  // town id -> which theme buffer it uses (8 winning town themes)
  var TOWN_THEME = { 0: 'town1', 1: 'town2', 2: 'town3', 3: 'town4', 4: 'town5', 5: 'town6', 6: 'town7', 7: 'town8' };
  // travel3 is parked in MANIFEST; adding it to the pool restores rotation.
  // travel4/travel5 omitted: never produced (commented out of MANIFEST); re-add here when the files land.
  var TRAVEL_POOL = ['travel1', 'travel2', /* 'travel3' decringed */ 'travel6'];
  // Seven town themes. Until towns exist to fly to, these cycle above ground with
  // long gaps (mode 'towns') so all of them are heard; mode 'town' (single,
  // by id) is kept for when the towns + No Man's Zone expansion ships.
  // town4 + town6 pulled from rotation (cringe opening riffs); town9 = town4 replacement (organ keeper).
  // Parked themes stay in MANIFEST for explicit town selection.
  var TOWN_POOL = ['town1', 'town2', 'town3', /* 'town4' decringed */ 'town5', /* 'town6' decringed */ 'town7', 'town8', 'town9'];
  var TOWN_GAP_MIN_S = 90, TOWN_GAP_MAX_S = 240;  // let the town ambience breathe

  // ----- tunables (MUSIC_BIBLE §5) ------------------------------------------
  var MASTER_HEADROOM = 0.6;      // ~ -6 dB
  var POOL_GAP_MIN_S  = 90;       // silence between travel cues (Minecraft cadence)
  var POOL_GAP_MAX_S  = 240;
  var DEPTH_LP_MIN_HZ = 5000;     // deepest = muffled
  var DEPTH_LP_MAX_HZ = 20000;    // surface = bright
  var FALL_LP_HZ      = 2500;     // muffled while plunging
  var DUCK_STD = { amt: 0.35, atk: 0.06, rel: 0.5 };
  var DUCK_HARD = { amt: 0.12, atk: 0.05, rel: 1.5 };
  // Underground depth and danger influence the next cue only. Songs finish
  // once, then leave room for the drill and ambience, even in the danger band.
  var UG_BANDS = ['ug-l1', 'ug-l2', 'ug-l3'];     // depth band index -> bed track
  // Band boundaries in rows below surface, aligned to biome gates (010-constants
  // LAYERS): l1 = surface..permafrost (<130, the bomb-gated barrier band),
  // l2 = fossil..deep crust (130..248), l3 = magma..mantle (248+, the heat zone).
  var UG_BAND_ROWS = [130, 248];
  var UG_BAND_HYST = 12;                          // rows of slack at each boundary so hovering doesn't flap
  var UG_DANGER = 'ug-l4';                         // danger override track
  var UG_GAP_MIN_S = 150, UG_GAP_MAX_S = 300;     // deeper trips get more breathing room
  var MUSIC_FADE_IN_S = 6, MUSIC_FADE_OUT_S = 8; // gentle cue edges, scheduled on the audio clock

  // ----- SFX tunables (SFX_BIBLE §5/§8) -------------------------------------
  var SFX_PITCH_JITTER  = 0.03;   // ±3% per-trigger playbackRate jitter (per-sound override via manifest j)
  var SFX_VOL_JITTER_DB = 2;      // ±2 dB per-trigger volume jitter
  var SFX_VOICE_CAP     = 24;     // one-shot voice cap; oldest-quietest stealing (§8)
  var SFX_LOAD_BATCH    = 6;      // concurrent fetch+decode jobs (batched, manifest order = priority)
  // IEZA ducking (§8): gain envelopes on the buses (no native sidechain).
  var DUCK_UI_FX  = { amt: 0.63, atk: 0.02, rel: 0.15 };  // Interface ducks Effect: -4 dB, 150 ms recover
  var DUCK_AFFECT = { amt: 0.50, atk: 0.03, rel: 0.40 };  // Affect ducks Effect + music: -6 dB, 400 ms recover
  // The sparse Zone emitter (§7): a faint one-shot every 8 to 15 s at -30 dB, pan ±0.4.
  var AMB_EMIT_MIN_S = 8, AMB_EMIT_MAX_S = 15, AMB_EMIT_GAIN = 0.135, AMB_EMIT_PAN = 0.4;
  var AMB_BED_GAIN = 0.44, AMB_CROSSFADE_S = 1.55;  // bed level + zone-to-zone crossfade

  // ----- state --------------------------------------------------------------
  var ctx = null, master, musicBus, musicDuck, depthFilter, fallFilter, nightLP, sfxBus, sfxFilter;
  var sfxMaster, sfxEffect, sfxZone, sfxInterface, sfxAffect;   // IEZA buses (built in ensure)
  var musicVol = 0.65, musicVolumeGate, sfxPaused = false, sfxPauseGate;
  var sfxVol = 1, ambienceVol = 1, roomSend, scoreFocus;
  // Keep a player's last opening in mind across short sessions. Pick the
  // first cue early so a slow connection never needs a second warm-up.
  var opening = TOWN_POOL[0];
  try {
    var previousTown = localStorage.getItem('sluice.lastTownCue');
    if (TOWN_POOL.indexOf(previousTown) >= 0) {
      var fresh = TOWN_POOL.filter(function (name) { return name !== previousTown; });
      opening = fresh[Math.floor(Math.random() * fresh.length)];
    }
  } catch (e) {}
  // Relative gain trims from the local masters' active passages. The
  // envelope, saved Music control and momentary ducking remain independent.
  var SCORE_TRIM = {
    town1:.69, town2:.59, town3:.61, town5:.59, town7:.62, town8:.55, town9:.52,
    travel1:.67, travel2:.75, travel6:.60, 'ug-l1':.56, 'ug-l2':.64, 'ug-l3':.58, 'ug-l4':.55
  };
  var listening = { play: false, scene: '', busy: false, pressure: false, nextAllowed: 0,
                    started: false, recovering: false, pauseAt: null, focus: -1 };
  var sfxBuffers = {};            // key -> [AudioBuffer, ...] (loaded pool variants only)
  var sfxLoadStarted = false;
  var sfxVoices = [];             // live one-shot voices, for the §8 voice cap
  var sfxLastPick = {};           // key -> last pool index (never the same twice in a row)
  var buffers = {};               // name -> AudioBuffer (present only once loaded)
  var disabled = false, loadStarted = false;
  var userGestured = false;       // true after the first real pointer/key gesture
  var trackRequested = {};        // name -> queued / loading / ready / failed
  var trackQueue = [], trackLoading = false, trackUsed = {}, trackClock = 0;
  var MUSIC_CACHE_LIMIT = 4, MUSIC_PREFETCH_S = 15;
  var enabled = true, masterVol = MASTER_HEADROOM;

  var music = {
    mode: null,                   // 'town' | 'towns' | 'travel' | 'underground' | null
    townId: null,
    timer: null, nextAt: 0, lastCue: null, nextCue: null, nextKey: null,
    current: null,                // one world-music cue, allowed to finish across contexts
    ugBand: -1, ugDanger: false,  // selection for the next underground cue
    combat: null,                 // combat layer voice
    oneShot: null,                // tracked music-bus one-shot (death sting / event cue) for the readout
    depthRows: 0,                 // last depth in rows below surface (drives the band)
    timeOfDay: 1                  // 0 night .. 1 day
  };

  // ===== availability / lazy init / iOS unlock ==============================
  function supported() {
    return typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  }

  var audioInactive = false;
  var touchAudio = typeof window !== 'undefined' && !!window.sluiceTouchScreen;
  if (touchAudio) {
    // A decoded cue can occupy tens of MB even when the file is only 2 MB.
    MUSIC_CACHE_LIMIT = 2;
    SFX_LOAD_BATCH = 3;
  }
  // iOS wants the device made inside a touch. Elsewhere it can be made early and
  // left silent. The first one of a visit opens the sound hardware, which froze
  // a fast computer for 160 ms, on the player's very first touch.
  var touchMakesDevice = touchAudio && typeof navigator !== 'undefined' && /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);
  var madeEarly = false;
  function resumeDevice() {
    if (touchAudio && !userGestured) return;
    if (audioInactive || !ctx || (ctx.state !== 'suspended' && ctx.state !== 'interrupted')) return;
    try {
      var resumed = ctx.resume();
      if (resumed && resumed.catch) resumed.catch(function () {});
    } catch (e) {}
  }
  var audioActivity = typeof DemoActivity !== 'undefined' && document.getElementById ?
    DemoActivity.create(document.getElementById('game-canvas') || document.body, { requireFocus: !touchAudio }) :
    {
      setInterval: function (fn, ms) { return setInterval(fn, ms); },
      clearInterval: function (id) { clearInterval(id); },
      setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
      clearTimeout: function (id) { clearTimeout(id); }
    };
  // The music asked for before the first gesture.
  function restartMusic() {
    if (music.mode) { var m = music.mode, id = music.townId; music.mode = null; setMusic(m, { townId: id }); }
  }
  function ensure(ahead) {
    // Do not queue resume promises on every frame before the first actual
    // touch in a mobile browser. Only prepare() may come early.
    if (touchAudio && !userGestured && !ahead) return null;
    if (ctx) {
      if (userGestured) loadAll();
      if (userGestured && madeEarly) { madeEarly = false; restartMusic(); }
      return ctx;
    }
    if (disabled || !supported()) { disabled = true; return null; }
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = enabled ? masterVol : 0;
      // Catch stacked explosions and pickups while preserving ordinary transients.
      var limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -6; limiter.knee.value = 6; limiter.ratio.value = 12;
      limiter.attack.value = 0.003; limiter.release.value = 0.18;
      // The compressor has an attack window. A transparent-until-loud soft
      // ceiling catches coincident starts in that window, before the device clips.
      var ceiling = ctx.createWaveShaper(), curve = new Float32Array(4097);
      for (var ci = 0; ci < curve.length; ci++) {
        var cv = ci / (curve.length - 1) * 2 - 1, ca = Math.abs(cv);
        curve[ci] = (cv < 0 ? -1 : 1) * (ca <= 0.7 ? ca : 0.7 + 0.25 * Math.tanh((ca - 0.7) / 0.25));
      }
      ceiling.curve = curve; ceiling.oversample = '2x';
      master.connect(limiter); limiter.connect(ceiling); ceiling.connect(ctx.destination);

      // SFX path (IEZA, SFX_BIBLE §3/§11): four buses under one sfxMaster.
      //   Effect -> depth filter -> sfxMaster. Zone has its own volume. Both use the pause gate.
      //   Interface + Affect (non-diegetic, dry, never depth-muffled) -> sfxMaster -> master
      sfxMaster = ctx.createGain(); sfxMaster.gain.value = sfxVol; sfxPauseGate = ctx.createGain(); sfxPauseGate.gain.value = sfxPaused ? 0 : 1;
      sfxMaster.connect(sfxPauseGate); sfxPauseGate.connect(master);
      sfxFilter = mkLP(DEPTH_LP_MAX_HZ); sfxFilter.connect(sfxMaster);
      sfxEffect    = ctx.createGain(); sfxEffect.connect(sfxFilter);
      sfxZone      = ctx.createGain(); sfxZone.gain.value = ambienceVol; sfxZone.connect(sfxPauseGate);
      makeRoom();
      sfxInterface = ctx.createGain(); sfxInterface.connect(sfxMaster);
      sfxAffect    = ctx.createGain(); sfxAffect.connect(sfxMaster);
      sfxBus = sfxEffect;          // legacy alias: pre-IEZA one-shots route to Effect

      // Music path: musicBus -> musicDuck -> depthFilter -> fallFilter -> nightLP -> master
      depthFilter = mkLP(DEPTH_LP_MAX_HZ);
      fallFilter  = mkLP(DEPTH_LP_MAX_HZ);
      nightLP     = mkLP(DEPTH_LP_MAX_HZ);
      musicDuck = ctx.createGain(); musicDuck.gain.value = 1;
      musicBus  = ctx.createGain();
      scoreFocus = ctx.createGain(); scoreFocus.connect(musicBus);
      musicVolumeGate = ctx.createGain(); musicVolumeGate.gain.value = musicVol;
      musicBus.connect(musicVolumeGate); musicVolumeGate.connect(musicDuck); musicDuck.connect(depthFilter);
      depthFilter.connect(fallFilter); fallFilter.connect(nightLP); nightLP.connect(master);

      // Warm one opening song. Further songs decode on demand, one at a time;
      // compressed file size badly understates their decoded PCM memory.
      if (userGestured) loadAll(); else if (!touchAudio) loadTrack(opening);
      // re-establish whatever context was requested before the gesture
      if (touchAudio && !userGestured) madeEarly = true; else restartMusic();
    } catch (e) { disabled = true; ctx = null; }
    if (ctx && audioInactive) ctx.suspend().catch(function () {});
    return ctx;
  }
  function mkLP(hz) { var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = hz; f.Q.value = 0.7; return f; }

  // Early reflections localize a strike. One shared short, dark, diffuse
  // tail makes a cleared chamber sound different from a tight bore without
  // modifying dry timing. No changing delay lengths or per-impact filters.
  var roomTail = null, roomWidth = .35;
  function makeRoom() {
    roomSend = ctx.createGain();
    var stoneLP = mkLP(2450);
    roomSend.connect(stoneLP);
    [[.019,.51,-.37], [.038,.34,.43], [.063,.21,-.16]].forEach(function (tap) {
      var echo = ctx.createDelay(.1), level = ctx.createGain();
      echo.delayTime.value = tap[0]; level.gain.value = tap[1];
      stoneLP.connect(echo); echo.connect(level);
      if (ctx.createStereoPanner) {
        var side = ctx.createStereoPanner(); side.pan.value = tap[2];
        level.connect(side); side.connect(sfxEffect);
      } else level.connect(sfxEffect);
    });
    if (ctx.createConvolver) {
      try {
        var n = Math.ceil(ctx.sampleRate * .49), ir = ctx.createBuffer(2, n, ctx.sampleRate), seed = 7381;
        for (var ch = 0; ch < 2; ch++) {
          var a = ir.getChannelData(ch), energy = 0;
          for (var i = 0; i < n; i++) {
            var t = i / ctx.sampleRate - .032;
            if (t < 0) continue;
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            var v = (seed / 2147483648 - 1) * Math.min(1, 42 * t) * Math.exp(-13 * t);
            a[i] = v; energy += v*v;
          }
          var scale = 1 / Math.sqrt(energy);
          for (i = 0; i < n; i++) a[i] *= scale;
        }
        var diffuse = ctx.createConvolver();
        diffuse.normalize = false; diffuse.buffer = ir;
        roomTail = ctx.createGain();
        stoneLP.connect(diffuse); diffuse.connect(roomTail); roomTail.connect(sfxEffect);
      } catch (e) { roomTail = null; }
    }
    tuneRoom();
  }
  function tuneRoom() {
    if (!roomSend) return;
    var level = roomLevel[amb.zone] || 0;
    var width = amb.zone === 'station' ? .18 : amb.zone === 'banya' ? .38 : roomWidth;
    fset(roomSend.gain, level * (.79 + .44 * width), .26);
    if (roomTail) fset(roomTail.gain, .28 + .98 * width, .35);
  }

  function unlock() {
    userGestured = true; ensure(); resumeDevice();
    // The ambient zone may have been selected before iOS let us create
    // the device. Rebuild that one pending loop on the first gesture.
    if (ctx && amb && amb.voice && !amb.voice.playing()) amb.voice.start(AMB_CROSSFADE_S);
    if (ctx && listening.play && !listening.started && music.mode) beginScore();
  }
  if (typeof window !== 'undefined') {
    ['pointerdown', 'touchstart', 'touchend', 'keydown'].forEach(function (ev) {
      window.addEventListener(ev, unlock, { passive: true, capture: true });
    });
  }

  // ===== asset loading (graceful: never throws, skips missing) ==============
  function loadTrack(name) {
    if (!ctx || typeof fetch === 'undefined' || !MANIFEST[name] || has(name) || trackRequested[name]) return;
    trackRequested[name] = 'queued'; trackQueue.push(name); pumpTracks();
  }
  function trimTracks() {
    var names = Object.keys(buffers);
    names.sort(function (a, b) { return (trackUsed[a] || 0) - (trackUsed[b] || 0); });
    var count = names.length;
    for (var i = 0; count > MUSIC_CACHE_LIMIT && i < names.length; i++) {
      var name = names[i];
      if (name === 'death' || name === music.nextCue ||
          (music.current && name === music.current.name) ||
          (music.combat && name === music.combat.name) ||
          (music.oneShot && name === music.oneShot.name)) continue;
      delete buffers[name]; delete trackRequested[name]; delete trackUsed[name]; count--;
    }
  }
  function pumpTracks() {
    if (trackLoading || !trackQueue.length) return;
    var name = trackQueue.shift(), finished = false;
    trackLoading = true; trackRequested[name] = 'loading';
    function done(buf) {
      if (finished) return; finished = true;
      if (buf) { buffers[name] = buf; trackUsed[name] = ++trackClock; }
      trackRequested[name] = buf ? 'ready' : 'failed'; trackLoading = false;
      if (buf && music.combatWanted === name) setCombat(true, name === 'combat2' ? 2 : 1);
      trimTracks(); pumpTracks();
    }
    fetch(DIR + MANIFEST[name]).then(function (r) {
      return r.ok ? r.arrayBuffer() : null;
    }).then(function (ab) {
      if (!ab) { done(null); return; }
      var result = ctx.decodeAudioData(ab, done, function () { done(null); });
      if (result && result.catch) result.catch(function () { done(null); });
    }).catch(function () { done(null); });
  }
  function loadAll() {
    if (loadStarted || !ctx || typeof fetch === 'undefined') return;
    loadStarted = true;
    loadAllSfx();
    if (!touchAudio) loadTrack(opening);
    else if (music.mode) prepareMusicCue();
    loadTrack('death');
    // Short event cues remain ready for immediate one-shots when supplied.
    if (!touchAudio) Object.keys(MANIFEST).filter(function (name) { return name.indexOf('event-') === 0; }).forEach(loadTrack);
  }
  function has(name) { return !!buffers[name]; }

  // SFX loader: same graceful contract, but BATCHED (the roster is ~120 files;
  // SFX_LOAD_BATCH jobs in flight at a time, in manifest order, so the common
  // Effect + Interface sounds decode first and the Zone beds trail, §11).
  function sfxFiles(key) {
    var d = SFX_MANIFEST[key], out = [], i;
    if (!d) return out;
    var ext = '.' + (d.ext || 'm4a');
    if ((d.n || 1) <= 1) out.push(key + ext);
    else for (i = 1; i <= d.n; i++) out.push(key + '_' + i + ext);
    return out;
  }
  var requestSfx = null;
  var waitingLoops = {};
  function wakeLoops(name) {
    var pending = waitingLoops[name];
    if (!pending) return;
    delete waitingLoops[name];
    pending.forEach(function (start) { start(); });
  }
  function loadAllSfx() {
    if (sfxLoadStarted || !ctx || typeof fetch === 'undefined') return;
    sfxLoadStarted = true;
    var queue = [], inFlight = 0;
    // Request only the current ambient bed and active machinery on phones.
    // Forward progress on short cues still uses the same bounded decoder queue.
    var queued = {};
    requestSfx = function (key) {
      var d = SFX_MANIFEST[key], n = queued[key] || 0;
      if (!d || n >= (d.n || 1)) return;
      var files = sfxFiles(key);
      queued[key] = files.length;
      // Fetch additional variations only for sounds the player actually uses.
      for (var i = files.length - 1; i >= n; i--) queue.unshift({ key: key, file: files[i] });
      pump();
    };
    // Playable on the first dig even on a cold phone. Load the initial
    // variant only, then ask for the remaining takes as that prop is used.
    var first = ['ui-click','ui-open','rig-drive','drill-wheel','drill-grind-dirt',
      'drill-spinup','drill-break-dirt','ui-confirm','land-soft','ore-pickup','rig-hum','jetpack-loop','alert-fuel','alert-hull'];
    if (amb.zone) first.unshift('amb-' + amb.zone);
    first.forEach(function (key) {
      if (!SFX_MANIFEST[key] || queued[key]) return;
      queued[key] = 1; queue.push({ key:key, file:sfxFiles(key)[0] });
    });
    // Keep small UI/warning cues ahead of machinery, with large beds last.
    var order = { i: 0, a: 1, e: 2, z: 3 };
    Object.keys(SFX_MANIFEST).sort(function (a, b) { return order[SFX_MANIFEST[a].b] - order[SFX_MANIFEST[b].b]; }).forEach(function (key) {
      // Leave dormant modes and expensive loops out of the initial transfer.
      if (touchAudio && (SFX_MANIFEST[key].loop ||
          /^(footstep-|turret-|enemy-|drone-|stinger-|missile-|flak-|obstacle-|ring-)/.test(key))) return;
      var files = sfxFiles(key);
      var from = queued[key] || 0;
      queued[key] = touchAudio ? 1 : files.length;
      for (var i = from; i < queued[key]; i++) queue.push({ key: key, file: files[i] });
    });
    function pump() {
      while (inFlight < SFX_LOAD_BATCH && queue.length) {
        (function (job) {
          inFlight++;
          var settled = false;
          function done() {
            // Some implementations reject the promise as well as invoking
            // the decode error callback. Release this queue slot once.
            if (!settled) { settled = true; inFlight--; pump(); }
          }
          fetch(SFX_DIR + job.file + '?v=' + SFX_BANK_VERSION).then(function (r) {
            return r.ok ? r.arrayBuffer() : null;        // missing -> skip
          }).then(function (ab) {
            if (!ab) { done(); return; }
            var result = ctx.decodeAudioData(ab, function (buf) {
              (sfxBuffers[job.key] = sfxBuffers[job.key] || []).push(buf);
              wakeLoops(job.key); done();
            }, done);
            if (result && result.catch) result.catch(done);
          }).catch(done);                                // swallow everything
        })(queue.shift());
      }
    }
    pump();
  }
  function sfxHas(name) { return !!(sfxBuffers[name] && sfxBuffers[name].length); }

  // ===== low-level helpers ==================================================
  function tnow() { return ctx ? ctx.currentTime : 0; }
  function ramp(param, v, t) {
    if (!param) return; var c = tnow();
    try {
      param.cancelScheduledValues(c);
      param.setValueAtTime(param.value, c);
      param.linearRampToValueAtTime(v, c + (t || 0.3));
    } catch (e) {}
  }
  function startLoop(name, gainVal) {
    if (!ctx || !has(name)) return null;
    var s = ctx.createBufferSource(); s.buffer = buffers[name]; s.loop = true;
    var g = ctx.createGain(); g.gain.value = (gainVal == null ? 1 : gainVal);
    s.connect(g); g.connect(musicBus);
    try { s.start(); } catch (e) {}
    return { src: s, gain: g, name: name, t0: tnow(), dur: buffers[name].duration, loop: true };
  }
  function stopVoice(v, fade) {
    if (!v || !ctx) return; fade = fade || 0.6;
    var g = v.gain.gain, c = tnow();
    try {
      g.cancelScheduledValues(c); g.setValueAtTime(g.value, c); g.linearRampToValueAtTime(0, c + fade);
      v.src.stop(c + fade + 0.05);
    } catch (e) {}
  }

  // The first few seconds belong to the player. Avoid dropping into a new
  // song in a menu or immediately on top of a warning, sale or explosion.
  // The quiet deadline follows the device clock, not a physics frame count.
  function beginScore() {
    if (!ctx || !music.mode || music.current || sfxPaused || audioInactive) return;
    listening.started = true;
    if (touchAudio) prepareMusicCue();
    var wait = listening.recovering ? 12 : 7;
    listening.recovering = false;
    queueMusic(wait);
  }
  function scoreLevel() {
    var mix = sfxPaused ? .32 : (listening.scene === 'desk' ? .72 :
      listening.pressure ? .60 : listening.busy ? .74 : listening.scene === 'moon' ? .77 : 1);
    if (!scoreFocus || listening.focus === mix) return;
    var attack = mix < listening.focus;
    listening.focus = mix;
    fset(scoreFocus.gain, mix, attack ? .43 : 1.9);
  }
  function listen(scene, busy, pressure) {
    listening.play = true;
    listening.scene = scene; listening.busy = !!busy; listening.pressure = !!pressure;
    scoreLevel();
    if (userGestured && !listening.started && music.mode) beginScore();
    else if (listening.started && music.mode && !music.current && music.timer === null &&
             !audioInactive && !sfxPaused && scene !== 'desk') {
      queueMusic(Math.max(2, music.nextAt - tnow()));
    }
  }
  function scoreHold(seconds) {
    listening.nextAllowed = Math.max(listening.nextAllowed, tnow() + seconds);
  }

  // ===== world music: one cue, a quiet gap, then a fresh context pick ========
  function stopMusic() {
    if (music.timer !== null) { audioActivity.clearTimeout(music.timer); music.timer = null; }
    music.nextAt = 0; music.nextCue = null; music.nextKey = null;
    if (music.current) {
      music.current.src.onended = null;
      stopVoice(music.current, 0.8); music.current = null;
    }
    music.ugBand = -1; music.ugDanger = false;
  }
  function queueMusic(gap) {
    if (music.timer !== null) audioActivity.clearTimeout(music.timer);
    music.nextAt = tnow() + gap;
    music.timer = audioActivity.setTimeout(playMusicCue, Math.max(0, (gap > MUSIC_PREFETCH_S ? gap - MUSIC_PREFETCH_S : gap) * 1000));
  }
  function prepareMusicCue() {
    var names, key = music.mode + ':' + music.townId;
    if (music.mode === 'underground') {
      music.ugBand = ugBandForRows(music.depthRows);
      key += ':' + music.ugBand + ':' + music.ugDanger;
      names = music.ugDanger ? [UG_DANGER] : [];
      names.push(UG_BANDS[music.ugBand]);
      for (var d = 1; d < UG_BANDS.length; d++) {
        if (music.ugBand - d >= 0) names.push(UG_BANDS[music.ugBand - d]);
        if (music.ugBand + d < UG_BANDS.length) names.push(UG_BANDS[music.ugBand + d]);
      }
    } else {
      names = music.mode === 'town' ? [TOWN_THEME[music.townId]] :
        (music.mode === 'travel' ? TRAVEL_POOL : TOWN_POOL);
    }
    if (music.nextKey !== key || !music.nextCue || trackRequested[music.nextCue] === 'failed') {
      var avail = names.filter(function (name) {
        return MANIFEST[name] && trackRequested[name] !== 'failed' && (typeof fetch !== 'undefined' || has(name));
      });
      if (music.mode !== 'underground') {
        if (avail.length > 1) avail = avail.filter(function (name) { return name !== music.lastCue; });
        // The opening cue can use the track warmed beneath the loading screen.
        if (!music.lastCue && music.mode === 'towns' && avail.indexOf(opening) >= 0) avail = [opening];
        var warm = !music.lastCue && avail.filter(has);
        if (warm && warm.length) avail = warm;
      }
      music.nextCue = avail.length ? avail[music.mode === 'underground' ? 0 : Math.floor(Math.random() * avail.length)] : null;
      music.nextKey = key;
    }
    loadTrack(music.nextCue);
    return has(music.nextCue) ? music.nextCue : null;
  }
  function playMusicCue() {
    music.timer = null;
    if (!music.mode || !ctx || music.current) return;
    // Timers can keep ticking while the AudioContext is suspended. Preserve
    // the quiet interval on its clock, and never pile up unheard sources.
    var remaining = music.nextAt - tnow();
    if (remaining > 0 || ctx.state !== 'running') {
      if (remaining <= MUSIC_PREFETCH_S && ctx.state === 'running') prepareMusicCue();
      music.timer = audioActivity.setTimeout(playMusicCue, Math.max(ctx.state === 'running' ? 1 : 1000, remaining * 1000));
      return;
    }
    if (sfxPaused || audioInactive || listening.scene === 'desk' || tnow() < listening.nextAllowed) {
      // No polling in a paused game. Resume or the next active scene wakes it.
      if (!sfxPaused && !audioInactive && listening.scene !== 'desk') queueMusic(listening.nextAllowed - tnow());
      return;
    }
    var name = prepareMusicCue();
    if (!name) { queueMusic(6); return; }               // retry as assets decode
    var s = ctx.createBufferSource(); s.buffer = buffers[name]; s.loop = false;
    var g = ctx.createGain(); g.gain.value = 0;
    s.connect(g);
    if (scoreFocus) {
      var trim = ctx.createGain(); trim.gain.value = SCORE_TRIM[name] || .64;
      g.connect(trim); trim.connect(scoreFocus);
    } else g.connect(musicBus);
    var at = tnow(), dur = s.buffer.duration;
    var fadeIn = Math.min(MUSIC_FADE_IN_S, dur / 4);
    var fadeOut = Math.min(MUSIC_FADE_OUT_S, dur / 4);
    var voice = { src: s, gain: g, name: name, mode: music.mode, t0: at, dur: dur, loop: false };
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(1, at + fadeIn);
    g.gain.setValueAtTime(1, at + dur - fadeOut);
    g.gain.linearRampToValueAtTime(0, at + dur);
    s.onended = function () {
      try { s.disconnect(); g.disconnect(); } catch (e) {}
      if (music.current !== voice) return;             // stopped / replaced elsewhere
      music.current = null;
      if (!music.mode) return;
      var min = TOWN_GAP_MIN_S, max = TOWN_GAP_MAX_S;
      if (music.mode === 'underground') { min = UG_GAP_MIN_S; max = UG_GAP_MAX_S; }
      else if (music.mode === 'travel') { min = POOL_GAP_MIN_S; max = POOL_GAP_MAX_S; }
      if (sfxPaused) listening.pauseAt = tnow();
      queueMusic(min + Math.random() * (max - min));
    };
    try { s.start(at); }
    catch (e) { s.onended = null; s.disconnect(); g.disconnect(); queueMusic(6); return; }
    if (music.mode === 'towns') {
      try { localStorage.setItem('sluice.lastTownCue', name); } catch (e) {}
    }
    music.current = voice; music.lastCue = name; music.nextCue = null; music.nextKey = null;
    trackUsed[name] = ++trackClock; trimTracks();
    setTimeOfDay(music.timeOfDay);
  }

  // ===== underground cue selection =========================================
  // depth (rows below surface) -> band index 0/1/2, with hysteresis so hovering
  // a boundary does not flap. Multi-band jumps (teleport/rover) resolve in one
  // call. ugBand < 0 means a fresh pick (entry, or after the danger track).
  function ugBandForRows(rows) {
    if (music.ugBand < 0) return rows >= UG_BAND_ROWS[1] ? 2 : (rows >= UG_BAND_ROWS[0] ? 1 : 0);
    var b = music.ugBand;
    while (b < UG_BAND_ROWS.length && rows >= UG_BAND_ROWS[b]) b++;            // descend past full boundaries
    while (b > 0 && rows < UG_BAND_ROWS[b - 1] - UG_BAND_HYST) b--;           // ascend past boundary + slack
    return b;
  }
  // the loaded track for a band, searching outward if that stem is missing so an
  // absent file never silences the bed (engine ethos: skip missing gracefully).
  function ugTrackForBand(b) {
    if (has(UG_BANDS[b])) return UG_BANDS[b];
    for (var d = 1; d < UG_BANDS.length; d++) {
      if (b - d >= 0 && has(UG_BANDS[b - d])) return UG_BANDS[b - d];
      if (b + d < UG_BANDS.length && has(UG_BANDS[b + d])) return UG_BANDS[b + d];
    }
    return null;
  }
  function rideDanger(on) {
    // The warning SFX remains immediate. The score never cancels a quiet gap
    // or restarts a song when fuel/hull crosses the warning threshold.
    music.ugDanger = !!on;
  }

  // ===== combat layer =======================================================
  function setCombat(on, which) {
    ensure();
    music.combatWanted = on ? (which === 2 ? 'combat2' : 'combat1') : null;
    if (on) {
      if (music.combat) return;
      loadTrack(music.combatWanted);
      music.combat = startLoop(which === 2 ? 'combat2' : 'combat1', 0);
      if (music.combat) ramp(music.combat.gain.gain, 1, 0.6);
      duck(0.4, 0.1, 0.6);
    } else if (music.combat) {
      stopVoice(music.combat, 0.8); music.combat = null;
    }
  }

  // ===== ducking ============================================================
  function duck(amount, atk, rel) {
    if (!ctx) return; var c = tnow();
    try {
      musicDuck.gain.cancelScheduledValues(c);
      musicDuck.gain.setValueAtTime(musicDuck.gain.value, c);
      musicDuck.gain.linearRampToValueAtTime(amount, c + (atk || 0.06));
      musicDuck.gain.linearRampToValueAtTime(1.0, c + (atk || 0.06) + (rel || 0.5));
    } catch (e) {}
  }
  // generic bus duck (SFX_BIBLE §8): same envelope shape, any GainNode.
  function duckGain(node, amount, atk, rel) {
    if (!ctx || !node) return; var c = tnow();
    try {
      node.gain.cancelScheduledValues(c);
      node.gain.setValueAtTime(node.gain.value, c);
      node.gain.linearRampToValueAtTime(amount, c + (atk || 0.02));
      node.gain.linearRampToValueAtTime(1.0, c + (atk || 0.02) + (rel || 0.15));
    } catch (e) {}
  }

  // ===== one-shots ==========================================================
  function playOne(name, opts) {
    if (!ctx || !has(name)) return null; opts = opts || {};
    var buf = buffers[name];
    var s = ctx.createBufferSource(); s.buffer = buf; s.loop = false;
    var g = ctx.createGain(); g.gain.value = (opts.gain == null ? 1 : opts.gain);
    if (opts.rate) s.playbackRate.value = opts.rate;
    s.connect(g); g.connect(opts.bus || sfxBus);
    try { s.start(); } catch (e) {}
    // Track music-bus one-shots (death sting, event cues) so the now-playing
    // readout can report them. Rapid SFX one-shots (sfxBus) stay untracked.
    if (opts.track) {
      var v = { name: name, src: s, gain: g, dur: (buf && buf.duration) || 0, t0: tnow(), loop: false };
      music.oneShot = v;
      s.onended = function () { if (music.oneShot === v) music.oneShot = null; };
    }
    return s;
  }

  // ===== SFX: IEZA pool player (SFX_BIBLE §3/§5/§8) =========================
  function sfxBusFor(id) {
    if (!ctx) return null;
    var c = String(id || 'e').charAt(0);
    return c === 'z' ? sfxZone : c === 'i' ? sfxInterface : c === 'a' ? sfxAffect : sfxEffect;
  }
  // Quiet tails give way before important warnings or the player's own
  // strikes. Never evict an alert to play another piece of flying gravel.
  function sfxSteal(priority) {
    if (sfxVoices.length < SFX_VOICE_CAP) return true;
    var best = -1, bestScore = Infinity, now = tnow();
    for (var i = 0; i < sfxVoices.length; i++) {
      var v = sfxVoices[i];
      if (v.priority > priority) continue;
      var age = Math.max(0, now - v.t0) / Math.max(.01, v.src.buffer.duration);
      var score = 2 * v.priority + Math.min(1, v.gain.gain.value) * (1 - Math.min(1, age));
      if (score < bestScore) { bestScore = score; best = i; }
    }
    if (best < 0) return false;
    stopVoice(sfxVoices.splice(best, 1)[0], .012);
    return true;
  }
  var lowPriority = /^(debris|rock-chip|bomb-knock|bomb-bank|jello-|sluice-pan|enemy-hit|footstep-|amb-)/;
  // The pool one-shot player. Round-robin-random variant pick (never the same
  // twice in a row, §5), pitch + volume jitter, IEZA routing, optional pan,
  // and the §8 ducking side-effects (Interface ducks Effect; Affect ducks
  // Effect + music). opts = { bus, gain, rate, jitter, pan }.
  var sfxLastAt = {}, sfxSpacing = {
    'ui-click':.056, 'ui-confirm':.09, 'ui-denied':.15, 'sell-tick':.033,
    'sell-total':.13, 'danger-sting':.55, 'watch-bite':.135, 'watch-coil':.07,
    'discovery':.46, 'bomb-small':.043, 'bomb-large':.059, 'bomb-knock':.04,
    'bomb-bank':.04, 'debris':.07, 'rock-chip':.078, 'sluice-pan':.055,
    'hearth-coal':.044, 'liquid-enter':.055, 'liquid-exit':.055, 'hull-hit':.1
  };
  function playSfx(name, opts) {
    if (!ensure() || sfxPaused || audioInactive) return null; opts = opts || {};
    var d = SFX_MANIFEST[name];
    if (!d) return playOne(name, opts);                  // legacy: music-manifest one-shots
    if (touchAudio && requestSfx) requestSfx(name);
    var pool = sfxBuffers[name];
    if (!pool || !pool.length) return null;              // not loaded (yet) -> silent skip
    var pick = 0;
    if (pool.length > 1) {
      var prior = sfxLastPick[name];
      pick = Math.floor(Math.random() * (pool.length - (prior == null ? 0 : 1)));
      if (prior != null && pick >= prior) pick++;
    }
    // Keep simultaneous debris, menu pointer repeats and chain detonations
    // from adding a wall of identical attacks. The first one is immediate.
    var time = tnow(), spacing = sfxSpacing[name];
    // A first discovery already rings on the pickup frame.
    if (name === 'ore-pickup' && time - sfxLastAt.discovery < .1) return null;
    // A simultaneous warning must stay intelligible over a landing and
    // its own damage feedback. Still show both warnings immediately.
    var offset = opts.delay || 0;
    if (name === 'alert-hull' && time - sfxLastAt['alert-fuel'] < .33) offset = .49;
    else if (name === 'alert-hull' && time - sfxLastAt['land-damage'] < .075) offset = .105;
    if (spacing && sfxLastAt[name] != null && time - sfxLastAt[name] < spacing) return null;
    var priority = d.b === 'a' || name === 'land-damage' ? 3 :
      d.b === 'i' || name === 'ore-pickup' || name === 'choir-return' ? 2 : lowPriority.test(name) ? 0 : 1;
    if (!sfxSteal(priority)) return null;
    sfxLastAt[name] = time;
    sfxLastPick[name] = pick;
    var s = ctx.createBufferSource(); s.buffer = pool[pick]; s.loop = false;
    var jit = (opts.jitter != null ? opts.jitter : (d.j != null ? d.j : SFX_PITCH_JITTER));
    try { s.playbackRate.value = (opts.rate || opts.pitch || 1) * (1 + (Math.random() * 2 - 1) * jit); } catch (e) {}
    var vol = (d.g != null ? d.g : 1) * (opts.gain != null ? opts.gain : 1);
    vol *= Math.pow(10, ((Math.random() * 2 - 1) * SFX_VOL_JITTER_DB) / 20);
    var g = ctx.createGain(); g.gain.value = vol;
    var out = g;
    if (opts.pan != null && ctx.createStereoPanner) {    // mono assets, runtime pan (§2.12)
      try {
        var p = ctx.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, opts.pan));
        g.connect(p); out = p;
      } catch (e) {}
    }
    s.connect(g); out.connect(sfxBusFor(opts.bus || d.b) || master);
    if (roomSend && (opts.bus || d.b) === 'e') out.connect(roomSend);
    try { s.start(time + offset); } catch (e) {}
    var v = { src:s, gain:g, name:name, t0:time + offset, priority:priority };
    sfxVoices.push(v);
    s.onended = function () {
      var i = sfxVoices.indexOf(v); if (i >= 0) sfxVoices.splice(i, 1);
      s.disconnect(); g.disconnect(); if (out !== g) out.disconnect();
    };
    var bc = String(opts.bus || d.b || 'e').charAt(0);   // §8 IEZA ducking
    if (bc === 'z' || !sfxVol || !enabled || !masterVol) return v;
    if ((opts.gain == null || opts.gain >= .4) &&
        (name === 'bomb-large' || name === 'bomb-small' || name === 'land-damage')) {
      var large = name === 'bomb-large';
      duck(large ? .48 : .70, .022, large ? 1.06 : .65);
      scoreHold(large ? 3.4 : 1.6);
    } else if (name === 'sell-total') {
      duck(.76, .045, .68); scoreHold(2.4);
    }
    if (bc === 'i' && name !== 'ui-click' && name !== 'sell-tick') {
      duckGain(sfxEffect, DUCK_UI_FX.amt, DUCK_UI_FX.atk, DUCK_UI_FX.rel);
    } else if (bc === 'a') {
      scoreHold(name === 'discovery' ? 3.2 : 2);
      duckGain(sfxEffect, DUCK_AFFECT.amt, DUCK_AFFECT.atk, DUCK_AFFECT.rel);
      duck(DUCK_AFFECT.amt, DUCK_AFFECT.atk, DUCK_AFFECT.rel);
    }
    return v;
  }

  // ===== SFX: looping voices (the engine-RPM model, SFX_BIBLE §2.6) =========
  // A continuous loop whose pitch, lowpass and gain the game drives live —
  // src -> lowpass -> gain -> IEZA bus, every param zipper-free via
  // setTargetAtTime. If the asset has not loaded yet, start() keeps retrying
  // quietly so a file landing mid-session lights up (graceful-skip ethos).
  function createLoopVoice(name, busId) {
    var src = null, filt = null, g = null, panner = null, curPan = null;
    var want = false;
    var curRate = 1, curHz = DEPTH_LP_MAX_HZ, curGain = 1, startFade = 0.08;
    function tc(s) { return Math.max(0.005, (s || 0.05) / 3); }   // ramp seconds -> time constant
    function build() {
      if (!src && requestSfx && !sfxHas(name)) requestSfx(name);
      if (src || !ctx || !sfxHas(name)) return !!src;
      var pool = sfxBuffers[name];
      src = ctx.createBufferSource();
      src.buffer = pool[Math.floor(Math.random() * pool.length)];
      src.loop = true;
      try { src.playbackRate.value = curRate; } catch (e) {}
      filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = curHz; filt.Q.value = 0.7;
      g = ctx.createGain(); g.gain.value = 0;
      src.connect(filt); filt.connect(g);
      if (curPan !== null && ctx.createStereoPanner) {
        panner = ctx.createStereoPanner(); panner.pan.value = curPan;
        g.connect(panner); panner.connect(sfxBusFor(busId) || master);
      } else g.connect(sfxBusFor(busId) || master);
      // Vary the start point without trimming the first attack of a one-shot.
      try { src.start(0, Math.random() * src.buffer.duration); } catch (e) {}
      try { g.gain.setTargetAtTime(curGain, tnow(), tc(startFade)); } catch (e) {}
      return true;
    }
    function ready() { if (want && !src) build(); }
    var h = {
      name: name,
      start: function (fadeS) {
        want = true; startFade = (fadeS == null ? 0.08 : fadeS);
        if (ensure() && !build()) {
          var pending = waitingLoops[name] || (waitingLoops[name] = new Set());
          pending.add(ready);
        }
        return h;
      },
      stop: function (fadeMs) {
        want = false;
        if (waitingLoops[name]) waitingLoops[name].delete(ready);
        if (src) {
          var f = (fadeMs == null ? 120 : fadeMs) / 1000, c = tnow();
          try {
            g.gain.cancelScheduledValues(c);
            g.gain.setValueAtTime(g.gain.value, c);
            g.gain.linearRampToValueAtTime(0, c + f);
            src.stop(c + f + 0.05);
          } catch (e) {}
          var oldSrc = src, oldFilt = filt, oldGain = g, oldPan = panner;
          oldSrc.onended = function () { oldSrc.disconnect(); oldFilt.disconnect(); oldGain.disconnect(); if (oldPan) oldPan.disconnect(); };
          panner = null; src = null; filt = null; g = null;
        }
        return h;
      },
      setPan: function (pan, rampS) {
        var target = Math.max(-.82, Math.min(.82, pan || 0));
        if (target === curPan) return h;
        curPan = target;
        if (panner) fset(panner.pan, target, rampS || .08);
        return h;
      },
      setPitch:  function (rate, rampS) { if (curRate === rate) return h; curRate = rate; if (src)  try { src.playbackRate.setTargetAtTime(rate, tnow(), tc(rampS)); } catch (e) {} return h; },
      setFilter: function (hz, rampS)   { if (curHz === hz) return h; curHz = hz; if (filt) try { filt.frequency.setTargetAtTime(hz, tnow(), tc(rampS)); } catch (e) {}    return h; },
      setGain:   function (v, rampS)    { if (curGain === v) return h; curGain = v; if (g)    try { g.gain.setTargetAtTime(v, tnow(), tc(rampS)); } catch (e) {}            return h; },
      playing:   function () { return !!src; }
    };
    return h;
  }

  // ===== SFX: keyed per-frame loop drive (SluiceAudio.sfxLoop) ==============
  // The flight-pack contract, generalized for ASSET loops: the game calls
  // sfxLoop('rig-hum', { gain, pitch, filter }) every frame the sound should
  // be audible, and simply STOPS CALLING when it should not. A shared
  // watchdog fades any loop that misses its per-frame calls (pause, shop,
  // tab-hide, death — the whole stuck-loop class at once) and frees the
  // source after a grace, so a game call site can never leak a loop.
  // opts.gain MULTIPLIES the manifest base gain (g); pitch/filter pass through.
  var SFXLOOP_FADE_MS = 250;       // silence after this long without a call
  var SFXLOOP_FREE_MS = 4000;      // then release the source (restartable)
  var sfxLoopReg = {};             // key -> { h, lastMs }
  var sfxLoopWatchT = null;
  function sfxLoopWatchdog() {
    var now = nowMs(), live = false, k, L, idle;
    for (k in sfxLoopReg) {
      L = sfxLoopReg[k]; idle = now - L.lastMs;
      if (idle > SFXLOOP_FREE_MS) { L.h.stop(150); delete sfxLoopReg[k]; continue; }
      if (idle > SFXLOOP_FADE_MS && !L.faded) { L.faded = true; L.h.setGain(0, 0.1); }
      live = true;
    }
    if (!live && sfxLoopWatchT) { audioActivity.clearInterval(sfxLoopWatchT); sfxLoopWatchT = null; }
  }
  function stopLoop(name, fadeMs) {
    var loop = sfxLoopReg[name];
    if (!loop || loop.faded) return;
    loop.faded = true;
    loop.h.setGain(0, (fadeMs || 60) / 1000);
  }
  // Follow the song's long fades so the treads never pump with individual
  // notes. Keep the full reduction even for quiet music, easing it out as
  // the Music control approaches mute. About -3 dB in gaps, -8 dB in song.
  function treadLevel() {
    var cue = music.current;
    var song = cue ? cue.gain.gain.value * clamp01(musicVolumeGate.gain.value / .25) : 0;
    return .70 - .30 * song;
  }
  function sfxLoopDrive(name, opts) {
    if (!ensure() || sfxPaused || audioInactive) return; opts = opts || {};
    var d = SFX_MANIFEST[name];
    if (!d || !d.loop) return;
    var L = sfxLoopReg[name];
    if (!L) {
      L = sfxLoopReg[name] = { h: createLoopVoice(name, d.b), lastMs: 0, faded: false };
      if (opts.pan != null) L.h.setPan(opts.pan);
      // Start filtered so the first link cannot click through at full brightness.
      if (d.tread && opts.filter != null) L.h.setFilter(opts.filter);
      L.h.setGain(0, 0.01);        // enter silent; the drive below sets the real level
      L.h.start(0.1);
      if (!sfxLoopWatchT) sfxLoopWatchT = audioActivity.setInterval(sfxLoopWatchdog, 120);
    } else if (!L.h.playing()) {
      L.h.start(0.1);              // freed by the watchdog (or asset late-loaded): rebuild
    }
    L.lastMs = nowMs(); L.faded = false;
    var base = (d.g != null ? d.g : 1);
    if (d.tread) base *= treadLevel();
    L.h.setGain(base * (opts.gain != null ? opts.gain : 1), opts.ramp || 0.12);
    if (opts.pan != null) L.h.setPan(opts.pan, opts.ramp);
    if (opts.pitch != null) L.h.setPitch(opts.pitch, opts.ramp || 0.12);
    if (opts.filter != null) L.h.setFilter(opts.filter, opts.ramp || 0.2);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () {  // instant cut on tab-hide
      if (!document.hidden) return;
      for (var k in sfxLoopReg) { try { sfxLoopReg[k].faded = true; sfxLoopReg[k].h.setGain(0, 0.05); } catch (e) {} }
    });
  }

  function stopActionSfx() {
    sfxDrill.stop();
    for (var key in sfxLoopReg) sfxLoopReg[key].h.stop(80);
    sfxLoopReg = {};
    if (sfxLoopWatchT) { audioActivity.clearInterval(sfxLoopWatchT); sfxLoopWatchT = null; }
    flightSilence(.055);
  }
  // The main pause gate stays closed. A deliberate level change can
  // audition one matching voice at that setting without starting gameplay
  // or consuming the next music cue. Dragging replaces the previous sample.
  var monitor = null;
  function stopPreview() {
    if (monitor) { stopVoice(monitor, .035); monitor = null; }
  }
  function previewLevel(key) {
    stopPreview();
    if (!sfxPaused || !ctx || audioInactive || !enabled || !masterVol || !userGestured) return;
    var location = key === 'ambvol', score = key === 'musicvol';
    if (score && (music.current || music.oneShot)) return;
    var clip = location ? 'amb-' + amb.zone : 'drill-break-stone';
    var name = music.nextCue && has(music.nextCue) ? music.nextCue : opening;
    var sound = score ? buffers[name] : sfxBuffers[clip] && sfxBuffers[clip][0];
    var level = location ? ambienceVol * AMB_BED_GAIN : score ? musicVol * (SCORE_TRIM[name] || .64) : .76 * sfxVol;
    if (!sound || !level) return;
    var length = Math.min(sound.duration, score ? 2.7 : location ? 1.75 : .45);
    var src = ctx.createBufferSource(), g = ctx.createGain(), at = tnow() + .018;
    src.buffer = sound; src.connect(g); g.connect(master);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + (score || location ? .14 : .002));
    g.gain.setValueAtTime(level, at + length * .74);
    g.gain.linearRampToValueAtTime(0, at + length);
    monitor = {src:src, gain:g};
    src.onended = function () {
      if (monitor && monitor.src === src) monitor = null;
      src.disconnect(); g.disconnect();
    };
    src.start(at, score ? Math.min(9, sound.duration - length) : 0, length);
  }
  function setPaused(on) {
    stopPreview();
    if (sfxPaused !== !!on) {
      if (on) {
        listening.pauseAt = tnow();
        if (music.timer !== null) { audioActivity.clearTimeout(music.timer); music.timer = null; }
      } else {
        if (!music.current && music.mode) {
          var held = Math.max(0, music.nextAt - (listening.pauseAt || 0));
          if (listening.started || !listening.play) queueMusic(Math.max(2, held));
        }
        listening.pauseAt = null;
      }
    }
    sfxPaused = !!on;
    scoreLevel();
    if (sfxPauseGate) ramp(sfxPauseGate.gain, sfxPaused ? 0 : 1, 0.06);
    if (sfxPaused) {
      stopActionSfx();
      // Don't let a long one-shot reappear if the player resumes quickly.
      sfxVoices.slice().forEach(function (v) { try { v.src.stop(tnow() + 0.07); } catch (e) {} });
    }
  }

  // ===== SFX: the drill facade (SFX_BIBLE §6, the flagship) =================
  // Wraps the loop-voice plumbing so the game wires the whole drill system in
  // one-liners. Spin-up on dig start; a material grind loop whose pitch +
  // lowpass follow drill speed (setSpeed) and rise toward the break
  // (setProgress); §6.2 long-grind fatigue (filter 1x -> 0.5x over 3..10 s,
  // -3 dB after 10 s, snapping back on release); material swaps crossfade two
  // loop voices; breakHit/bounce one-shots; debris just after the break.
  var DRILL_MATS = {
    dirt: 'dirt', earth: 'dirt', soil: 'dirt', grass: 'dirt', clay: 'dirt', sand: 'dirt',
    stone: 'stone', rock: 'stone', coal: 'stone', granite: 'stone',
    ice: 'ice', permafrost: 'ice', methaneice: 'ice', snow: 'ice',
    crystal: 'crystal', quartz: 'crystal', gem: 'crystal', emerald: 'crystal', ruby: 'crystal',
    sapphire: 'crystal', amethyst: 'crystal', tanzanite: 'crystal', diamond: 'crystal',
    amber: 'crystal', painite: 'crystal', unobtanium: 'crystal', peridot: 'crystal', greatseam: 'crystal',
    voidrock: 'obsidian', foundation: 'obsidian', sulfur: 'stone',
    metal: 'metal', ore: 'metal', iron: 'metal', copper: 'metal', silver: 'metal',
    gold: 'metal', platinum: 'metal', titanium: 'metal',
    bauxite: 'dirt', fossil: 'dirt', pyrite: 'metal', galena: 'metal',
    magnetite: 'metal', cobalt: 'metal', cinnabar: 'metal', uranium: 'metal',
    malachite: 'crystal', turquoise: 'crystal', jade: 'crystal', lapis: 'crystal',
    rhodochrosite: 'crystal', garnet: 'crystal', opal: 'crystal', topaz: 'crystal',
    obsidian: 'obsidian', basalt: 'obsidian', bedrock: 'obsidian', barrier: 'obsidian'
  };
  function drillMat(m) { return DRILL_MATS[String(m || '').toLowerCase()] || 'stone'; }
  // The drive stays coupled across the carriage travel. Only the material
  // comes off load between tiles. Never play another ignition on a seam.
  var drill = { voice:null, motor:null, mat:null, t0:0, speed:.5, progress:0, wet:0, bite:0, lastMs:0, watchT:null };
  function drillApply(rampS) {
    if (!drill.voice) return;
    var fatigue = clamp01((tnow() - drill.t0 - 3) / 9);
    var load = drill.progress, wet = drill.wet, speed = drill.speed;
    var bite = drill.bite, pressure = Math.sqrt(bite);
    var soft = drill.mat === 'dirt', glass = drill.mat === 'ice' || drill.mat === 'crystal';
    var drive = drill.motor.name === 'drill-wheel' ? 1 : .89;
    var force = (soft ? .56 : glass ? .53 : .64) * pressure;
    // Let the head run freely in air. Loading it pulls the bearing down
    // slightly, and contact opens up as the last of the face gives way.
    drill.motor.setPitch(drive * (1.01 + .22 * speed - .095 * bite + .034 * load), .12);
    drill.motor.setGain((.27 + .21 * pressure) * (1 - .21 * fatigue), rampS);
    drill.motor.setFilter(990 + 450 * speed + 570 * bite, .14);
    drill.voice.setPitch(.82 + speed * .23 + load * .104 - wet * .13, rampS);
    drill.voice.setFilter((2620 + speed * 1150 + load * 720) * (1 - .4 * fatigue) * (1 - .60 * wet), .16);
    drill.voice.setGain(force * (.77 + .23 * load) * (1 - fatigue * .25), rampS);
  }
  var sfxDrill = {
    start: function (material, head) {
      if (sfxPaused || audioInactive) return;
      drill.lastMs = nowMs();
      if (!drill.watchT) drill.watchT = audioActivity.setInterval(function () {
        if (!drill.voice || nowMs() - drill.lastMs <= 350) return;
        drill.voice.setGain(0, .09); drill.motor.setGain(0, .09);
      }, 100);
      var m = drillMat(material), drive = head === 'drum' ? 'drill-drum' : 'drill-wheel';
      if (!drill.motor || drill.motor.name !== drive) {
        if (drill.motor) drill.motor.stop(85);
        drill.motor = createLoopVoice(drive, 'e').setGain(0).start(.04);
        drill.t0 = tnow();
        playSfx('drill-spinup', {rate:head === 'drum' ? .84 : 1, gain:.70});
      }
      if (drill.voice && drill.mat === m) return;
      if (drill.voice) drill.voice.stop(72);
      drill.mat = m; drill.progress = drill.wet = drill.bite = 0;
      drill.voice = createLoopVoice('drill-grind-' + m, 'e').setGain(0).start(.045);
      drillApply(.055);
    },
    setSpeed: function (s) { drill.speed = clamp01(s || 0); drillApply(.12); },
    setProgress: function (p, wet, bite) {
      drill.lastMs = nowMs();
      drill.progress = clamp01(p || 0); drill.wet = clamp01(wet || 0);
      drill.bite = bite == null ? 1 : clamp01(bite || 0);
      drillApply(.052);
    },
    breakHit: function (material, timber) {
      var mat = drillMat(material);
      if (drill.voice) drill.voice.setGain(0, .032);
      if (drill.motor) drill.motor.setGain(.20, .085);
      drill.progress = 0;
      playSfx(timber ? 'auger-wood' : 'drill-break-' + mat,
        {rate:1 - .16 * drill.wet, gain:mat === 'dirt' ? .75 : .89, jitter:.056});
      if (!timber && mat !== 'dirt') {
        playSfx('debris', {delay:.045 + Math.random() * .05, gain:.74, pan:Math.random() * .44 - .22});
      }
    },
    bounce: function () { playSfx('drill-bounce', {gain:.73}); },
    stop: function () {
      if (drill.watchT) { audioActivity.clearInterval(drill.watchT); drill.watchT = null; }
      if (drill.voice) drill.voice.stop(63);
      if (drill.motor) drill.motor.stop(115);
      drill.voice = drill.motor = drill.mat = null;
      drill.wet = drill.progress = drill.bite = 0;
    }
  };

  // ===== SFX: the ambience facade (SFX_BIBLE §7, the Zone bed) ==============
  // setZone crossfades the depth/surface bed and runs the sparse one-shot
  // emitter for it (a faint drip/settle/creak every 8 to 15 s, panned).
  var AMB_EMIT = {
    'station':     ['amb-oneshot-metal-tick', 'amb-oneshot-creak'],
    'banya':       ['amb-oneshot-drip', 'amb-oneshot-metal-tick', 'amb-oneshot-creak'],
    'surface-day': ['amb-bird'],
    'shallow': ['amb-oneshot-drip', 'amb-oneshot-settle', 'amb-oneshot-pebble'],
    'mid':     ['amb-oneshot-drip', 'amb-oneshot-settle', 'amb-oneshot-creak', 'amb-oneshot-metal-tick'],
    'deep':    ['amb-oneshot-creak', 'amb-oneshot-rockfall', 'amb-oneshot-groan', 'amb-oneshot-air-hiss'],
    'magma':   ['amb-oneshot-rockfall', 'amb-oneshot-groan', 'amb-oneshot-air-hiss']
  };
  var roomLevel = { station:.062, banya:.13, shallow:.165, mid:.205, deep:.26, magma:.19 };
  var amb = { zone: null, voice: null, emitT: null };
  function ambScheduleEmit() {
    if (amb.emitT) { audioActivity.clearTimeout(amb.emitT); amb.emitT = null; }
    var pool = AMB_EMIT[amb.zone]; if (!pool) return;
    amb.emitT = audioActivity.setTimeout(function () {
      amb.emitT = null;
      var rainfall = sfxLoopReg['amb-rain'];
      if (sfxPaused || audioInactive || (amb.zone === 'surface-day' && rainfall && !rainfall.faded)) {
        ambScheduleEmit(); return;
      }
      var picks = pool.length > 1 ? pool.filter(function (k) { return k !== amb.last; }) : pool;
      amb.last = picks[Math.floor(Math.random() * picks.length)];
      playSfx(amb.last, {
        gain: AMB_EMIT_GAIN, pan: (Math.random() * 2 - 1) * AMB_EMIT_PAN
      });
      ambScheduleEmit();
    }, (AMB_EMIT_MIN_S + Math.random() * (AMB_EMIT_MAX_S - AMB_EMIT_MIN_S)) * 1000);
  }
  var sfxAmbience = {
    // zone: 'surface-day' | 'surface-night' | 'snow' | 'storm' | 'shallow' |
    //       'mid' | 'deep' | 'magma' | 'station' | null (accepts 'amb-' prefixed too)
    setZone: function (zone) {
      ensure();
      var z = zone ? String(zone).replace(/^amb-/, '') : null;
      if (z === amb.zone) return;
      amb.zone = z;
      tuneRoom();
      // Cancel a distant roll or sonar still on the way when leaving its scene.
      sfxVoices.forEach(function (v) {
        if (v.t0 <= tnow()) return;
        if ((v.name === 'thunder' && z !== 'storm') ||
            (v.name === 'choir-return' && !/^(shallow|mid|deep|magma)$/.test(z))) {
          try { v.src.stop(); } catch (e) {}
        }
      });
      if (amb.emitT) { audioActivity.clearTimeout(amb.emitT); amb.emitT = null; }
      if (amb.voice) { amb.voice.stop(AMB_CROSSFADE_S * 1000); amb.voice = null; }
      if (!z || !SFX_MANIFEST['amb-' + z]) return;
      amb.voice = createLoopVoice('amb-' + z, 'z');
      amb.voice.setGain(AMB_BED_GAIN, 0.05);
      amb.voice.start(AMB_CROSSFADE_S);
      ambScheduleEmit();
    },
    space: function (w) {
      if (roomWidth !== w) { roomWidth = w; tuneRoom(); }
    },
    zone: function () { return amb.zone; }
  };

  // ===== SFX: the flight pack (synthesized; SluiceAudio.flight) =============
  // One quiet jet for lift and lateral thrust, driven only by throttle.
  // Airspeed and climb rate never increase its volume or add another voice.
  // Coasting and free fall are silent: no wind, whistle, or vario layer.
  // The shared node graph is built once and ramps parameters each frame.
  // Collision cues own landings; the watchdog silences abandoned jet voices.
  var FLIGHT_ENGINE_GAIN = 0.13;  // restrained exhaust bed; speed never boosts this gain
  var FLIGHT_WATCHDOG_MS = 250;   // silence the pack after this long without a flight() call
  var fl = null;                  // the lazily built node bundle (null until the first call)
  var flightDead = false;         // construction threw once: stay silent, never retry

  function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  // zipper-free param drive, the createLoopVoice tc pattern (ramp seconds -> time constant)
  function fset(param, v, rampS) {
    if (!param) return;
    try { param.setTargetAtTime(v, tnow(), Math.max(0.005, (rampS || 0.06) / 3)); } catch (e) {}
  }
  // Build the pressure and exhaust from one noise source. Its slow
  // fluctuations have integer cycles so the pressure does not step at wrap.
  function flightBuild() {
    if (fl || flightDead || !ctx) return fl;
    try {
      var bus = ctx.createGain();
      bus.connect(sfxEffect);
      var n = ctx.sampleRate * 4, noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
      var samples = noiseBuf.getChannelData(0);
      for (var i = 0; i < n; i++) {
        var phase = 2 * Math.PI * i / n;
        samples[i] = (Math.random() * 2 - 1) * (.94 + .043 * Math.sin(phase * 9) +
          .034 * Math.sin(phase * 61) + .028 * Math.sin(phase * 147));
      }
      var noise = ctx.createBufferSource(); noise.buffer = noiseBuf; noise.loop = true;
      function pressure(hz, type) {
        var filter = mkLP(hz), gain = ctx.createGain();
        filter.type = type; gain.gain.value = 0;
        noise.connect(filter); filter.connect(gain); gain.connect(bus);
        return gain;
      }
      var throat = pressure(276, 'lowpass'), exhaust = pressure(670, 'bandpass');
      var bearing = ctx.createOscillator(), motor = ctx.createGain();
      bearing.type = 'sine'; bearing.frequency.value = 129; motor.gain.value = 0;
      bearing.connect(motor); motor.connect(bus);
      noise.start(); bearing.start();
      var fan = createLoopVoice('jetpack-loop', 'e').setGain(0).setFilter(1330);
      fl = { bus:bus, fan:fan, engNG:exhaust, bodyG:throat, engOsc:bearing, engOG:motor,
             muted:false, lastMs:nowMs(), watchT:audioActivity.setInterval(flightWatchdog, 100) };
    } catch (e) { fl = null; flightDead = true; }
    return fl;
  }
  function flightSilence(s) {
    if (!fl) return;
    fl.fan.setGain(0, s);
    fset(fl.engNG.gain, 0, s); fset(fl.engOG.gain, 0, s);
    fset(fl.bodyG.gain, 0, s); fset(fl.bus.gain, 0, s);
    fl.muted = true;
  }
  function flightWatchdog() {
    if (fl && !fl.muted && nowMs() - fl.lastMs > FLIGHT_WATCHDOG_MS) flightSilence(.078);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () { if (document.hidden) flightSilence(.05); });
  }

  function flightUpdate(st) {
    if (sfxPaused || audioInactive || !st || !ctx || disabled) return;
    if (!fl && !flightBuild()) return;
    var resumed = fl.muted, spool = clamp01(st.spool || 0);
    fl.lastMs = nowMs();
    if (resumed) { fl.muted = false; fset(fl.bus.gain, 1, .08); }
    if (!resumed && spool === fl.spool) return;
    var jetRamp = spool > 0 ? .084 : .015;
    fset(fl.engOsc.frequency, 112 + spool * 17, .11);
    if (spool && !fl.fan.playing()) fl.fan.start(.085);
    fl.fan.setGain(.155 * spool, jetRamp);
    fset(fl.engOG.gain, FLIGHT_ENGINE_GAIN * .061 * spool, jetRamp);
    fset(fl.engNG.gain, FLIGHT_ENGINE_GAIN * .24 * spool, jetRamp);
    fset(fl.bodyG.gain, FLIGHT_ENGINE_GAIN * .40 * spool, jetRamp);
    fl.spool = spool;
  }

  // ===== filters ============================================================
  function setDepthFilter(rows) {
    var hz = Math.max(DEPTH_LP_MIN_HZ, DEPTH_LP_MAX_HZ - rows * 100);
    if (depthFilter) depthFilter.frequency.setTargetAtTime(hz, tnow(), 4);
    ramp(sfxFilter && sfxFilter.frequency, hz, 0.25);
  }
  function setFall(on) { ramp(fallFilter && fallFilter.frequency, on ? FALL_LP_HZ : DEPTH_LP_MAX_HZ, on ? 0.15 : 0.25); }
  function setTimeOfDay(t01) {
    music.timeOfDay = Math.max(0, Math.min(1, t01));
    // Keep the treatment with the audible cue as the player crosses a boundary.
    var mode = music.current ? music.current.mode : music.mode;
    var surface = mode === 'town' || mode === 'towns' || mode === 'travel';
    ramp(nightLP && nightLP.frequency, surface ? 8000 + music.timeOfDay * 12000 : DEPTH_LP_MAX_HZ, 8);
    ramp(musicBus && musicBus.gain, surface ? 0.7 + music.timeOfDay * 0.3 : 1, 8);
  }

  // ===== music context selection ============================================
  function setMusic(mode, opts) {
    ensure(); opts = opts || {};
    music.mode = mode;
    music.townId = opts.townId == null ? 0 : opts.townId;
    if (!mode) { stopMusic(); return; }
    // Context is a suggestion for the NEXT song. Keep both the active cue and
    // the existing quiet deadline when entering/leaving the mine or a town.
    if (!music.current && music.timer === null) {
      if (!listening.play) queueMusic(0);
      else if (userGestured && !listening.started) beginScore();
      else if (listening.started) queueMusic(Math.max(0, music.nextAt - tnow()));
    }
  }

  // ===== now-playing reporter (for the in-game readout) =====================
  // Returns every currently-audible music voice with its position + length, so
  // the game can show what is playing (and ALL of them when layered, e.g. the
  // combat over a cue). Inaudible layers (gain ~0) and
  // finished one-shots (a travel/town cue mid-gap) are omitted.
  function reportVoice(v, out) {
    if (!v || !v.src) return;
    var dur = v.dur || 0, elapsed = tnow() - (v.t0 || 0);
    if (!v.loop && dur && elapsed >= dur) return;        // finished one-shot (silent gap)
    var g = 1; try { g = v.gain.gain.value; } catch (e) {}
    if (g <= 0.012) return;                              // inaudible (faded-out) layer
    var pos = dur ? (v.loop ? (elapsed % dur) : Math.min(elapsed, dur)) : elapsed;
    out.push({ name: v.name || '?', t: pos, dur: dur, loop: !!v.loop, gain: g });
  }
  function nowPlaying() {
    if (!ctx) return [];
    var out = [];
    reportVoice(music.current, out);
    reportVoice(music.combat, out);
    reportVoice(music.oneShot, out);
    return out;
  }

  // ===== public API =========================================================
  return {
    // Open the device under the loading cover. Playback and the SFX bank
    // still follow the usual game state and real input events.
    prepare: function () {
      if (ctx || disabled || !enabled || audioInactive || touchMakesDevice) return;
      // Prebuild the pressure source so the first thrust is immediate.
      if (ensure(true)) flightBuild();
    },
    unlock: unlock,
    isReady: function () { return !!ctx && !disabled; },
    isDisabled: function () { return disabled; },
    loadedCount: function () { return Object.keys(buffers).length; },

    setInactive: function (on) {
      audioInactive = !!on;
      if (!ctx) return;
      if (on) { stopPreview(); stopActionSfx(); ctx.suspend().catch(function () {}); }
      else resumeDevice();
    },
    setPaused: setPaused,
    previewLevel: previewLevel, stopPreview: stopPreview,
    listen: listen,
    setAmbienceVolume: function (v) { ambienceVol = clamp01(v); if (sfxZone) ramp(sfxZone.gain, ambienceVol, .18); },
    setMusicVolume: function (v) { musicVol = clamp01(v); if (musicVolumeGate) ramp(musicVolumeGate.gain, musicVol, 0.2); },
    setEnabled: function (on) { enabled = !!on; if (master) ramp(master.gain, enabled ? masterVol : 0, 0.3); },
    setVolume: function (v) { masterVol = Math.max(0, Math.min(1, v)); if (master && enabled) ramp(master.gain, masterVol, 0.2); },
    // Ambience is independently adjustable under the same master and pause gate.
    setSfxVolume: function (v) { sfxVol = Math.max(0, Math.min(1, v)); if (sfxMaster) ramp(sfxMaster.gain, sfxVol, 0.2); },

    // music context: 'town' (opts.townId), 'towns', 'travel', 'underground', or null
    setMusic: setMusic,
    // Real depth drives a slow filter drift and selection of the NEXT cue.
    setDepth: function (rows) { rows = Math.max(0, rows || 0); music.depthRows = rows; setDepthFilter(rows); music.ugBand = ugBandForRows(rows); },
    setDanger: rideDanger,                                // low fuel/hull -> true
    combat: setCombat,                                    // (on, which=1|2)
    setTimeOfDay: setTimeOfDay,                           // 0 night .. 1 day (above ground)
    fall: setFall,                                        // true while plunging
    duck: duck,
    death: function () {
      stopActionSfx(); sfxAmbience.setZone(null);
      stopMusic();
      music.combatWanted = null;
      if (music.combat) { stopVoice(music.combat, 0.4); music.combat = null; }
      music.mode = null;
      listening.started = false; listening.recovering = true;
      duck(DUCK_HARD.amt, DUCK_HARD.atk, DUCK_HARD.rel);
      playOne('death', { bus: musicBus, gain: .72, track: true });
    },
    // Leaving the death scene (respawn / restart): cut the death lament. It is a
    // tracked one-shot on the MUSIC bus, so setMusic() only layers the resumed
    // world track ON TOP of it — without this it keeps playing to the end of the
    // ~full clip. Safe no-op if the sting already ended (music.oneShot is null).
    revive: function () {
      if (music.oneShot) { stopVoice(music.oneShot, 0.3); music.oneShot = null; }
    },
    event: function (name, opts) {
      var map = { bigStrike: 'event-bigstrike', arrival: 'event-arrival', ui: 'event-ui' };
      var s = playOne(map[name] || name, opts);
      if (name !== 'ui') duck(DUCK_STD.amt, DUCK_STD.atk, DUCK_STD.rel);
      return s;
    },
    // ----- SFX (SFX_BIBLE §3/§5/§6/§8; see the banner up top for one-liners) --
    playSfx: playSfx,                                     // pool one-shot: (name, {bus,gain,rate,jitter,pan})
    createLoopVoice: createLoopVoice,                     // (name, busId) -> {start,stop,setPitch,setFilter,setGain,playing}
    stopActionSfx: stopActionSfx,
    stopLoop: stopLoop,
    sfxLoop: sfxLoopDrive,                                // per-frame keyed loop drive: (name, {gain,pitch,filter}); stop calling = silence
    flight: flightUpdate,                                 // per-frame synthesized flight pack (see the flight banner)
    sfx: {
      drill: sfxDrill,                                    // {start(material), setSpeed, setProgress, breakHit(material), bounce, stop}
      ambience: sfxAmbience                               // {setZone(zoneName), zone()}
    },
    sfxStatus: function () { return { loaded: Object.keys(sfxBuffers).length, expected: Object.keys(SFX_MANIFEST).length, voices: sfxVoices.length, loops: Object.keys(sfxLoopReg), drill: drill.mat, zone: amb.zone, paused: sfxPaused, musicVolume: musicVol, sfxVolume: sfxVol, ambienceVolume: ambienceVol, masterVolume: masterVol }; },
    sfxLoadedCount: function () { var n = 0, k; for (k in sfxBuffers) n += sfxBuffers[k].length; return n; },
    nowPlaying: nowPlaying,                               // -> [{name,t,dur,loop,gain}] audible music
    musicMode: function () { return music.mode; },        // 'town'|'towns'|'travel'|'underground'|null
    DUCK_STD: DUCK_STD, DUCK_HARD: DUCK_HARD
  };
})();
