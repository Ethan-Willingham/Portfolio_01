  // Seconds here describe the carriage (one newly cleared square), not
  // cutting speed. Cutting still uses DRILL_SPEED and the material's HP.
  // The slow heads also draw less fuel per second under load. Per metre
  // they still burn more than faster heads, so every upgrade adds reach.
  // The broad Tungsten drive unlocks at four. The original Rusty Drum
  // uses a rotary head too, with its own smaller cutter and lower power.
  var DRUM_TIER = 4;
  var DRILL_MODELS = [null,
    {name:'Rusty Drum',    radius:10.40, spin:15.8, load:1.00, travel:.240, pause:.030, fuel:.58, color:'#c88651',
      feature:'A steel drum with a worn shield and replaceable cutter blocks.'},
    {name:'Workshop Auger',radius:6.35, spin:17.8, load:.82,  travel:.220, pause:.028, fuel:.82, color:'#bdd2cc',
      feature:'The new gearing cuts coal and copper in half the time.'},
    {name:'Carbide Tooth', radius:6.55, spin:19.4, load:.74,  travel:.204, pause:.025, fuel:1, color:'#e5b55f',
      feature:'Carbide tips bite into tougher ore with less kickback.'},
    {name:'Tungsten Drum', radius:11.00, spin:16.6, load:1.04, travel:.190, pause:.022, fuel:1, color:'#ff9e59',
      feature:'A wide drum replaces the auger and cuts a rounded face in dense rock.'},
    {name:'Diamond Bore',  radius:11.20, spin:21.2, load:.55,  travel:.175, pause:.018, fuel:1, color:'#a9e5f4',
      feature:'Diamond cutters grind a wider tunnel face.'},
    {name:'Plasma Crown',  radius:11.40, spin:22.2, load:.36,  travel:.160, pause:.012, fuel:1, color:'#bbabff',
      feature:'A plasma edge cuts the hardest ore with little recoil.'},
    {name:'Void Helix',    radius:11.60, spin:23.4, load:.19,  travel:.145, pause:0,    fuel:.5,color:'#65f3d6',
      feature:'No pause between blocks. Uses half the drilling fuel.'}
  ];
  for (var drillIndex = 1; drillIndex < DRILL_MODELS.length; drillIndex++) {
    var drillSpec = DRILL_MODELS[drillIndex];
    drillSpec.auger = drillIndex > 1 && drillIndex < DRUM_TIER;
    drillSpec.speed = DRILL_SPEED[drillIndex];
    drillSpec.ores = [];
    for (var oreKey in ORES) {
      if (ORES[oreKey].reqDrill === drillIndex) drillSpec.ores.push(ORES[oreKey].label);
    }
  }
  function drillModel(level) {
    return DRILL_MODELS[Math.max(1, Math.min(DRILL_MODELS.length - 1, level | 0))];
  }
  function drillToothRadius(level) { return drillModel(level).radius; }

  // Distance from the cab pivot to the face at neutral hydraulic travel.
  var DRILL_STANDOFF = 23;
