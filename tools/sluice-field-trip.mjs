// Opt-in offline playtest. Patch only the copy being packaged. Shipping
// sources and saves must never contain the loaner rig or prebuilt shafts.
export function fieldTrip(source, guide) {
  function change(before,after) {
    if(source.split(before).length!==2) throw Error('Review field trip hook '+before);
    source=source.replace(before,()=>after);
  }
  change('var drillBoresDirty = false;', 'SAVE_DISABLED = true;\n  var drillBoresDirty = false;');
  change('function saveWipe() {','function saveWipe() {\n    if(SAVE_DISABLED)return;');
  change("if (typeof valleyGenerate === 'function') valleyGenerate();",`
      valleyGenerate();
      for(var site of valley.sites){
        // Cut the survey shafts a few metres off the landing pad.
        var col=site.key==='sky'?330:site.x+(site.key==='bloom'?-5:3);
        for(var d=0;d<site.d-2;d++){
          world[SKY_ROWS+d][col]=null;
          valley.tiles[(d>>3)*80+(col>>3)]=1;
        }
        valley.rigged[site.key]=true;
      }`);
  change("if (typeof p3Reset === 'function') p3Reset();",`
    p3Reset();
    p3.oldTown=true;p3.played=90;p3.shells=6;p3.pump=3;p3.recall=1;
    siphon.capacity=38000;siphon.tank[0]=18000;siphon.selected=0;
    upgrades={drillLevel:7,fuelLevel:6,hullLevel:7,cargoLevel:7,heatLevel:1,shieldLevel:2,vertLevel:1,pumpLevel:2,boosterLevel:5};
    maxFuel=getMaxFuel();maxCargo=getMaxCargo();
    rigExhaustLoad({owned:['prismatic'],equipped:'prismatic'});
    tutorialDone=true;`);
  change("var a=valley.sites.filter(function(s){return valley.found[s.key]}).slice();",
    "var a=valley.sites.slice();");
  change("var notes=v.sites.filter(", "var notes=[].filter(");
  change("U from a ledge leaves a free line. Spend a shell to keep a discovery linked.",
    "Pick a cavern. Press U underground to come home. This trial resets on reload.");
  change("if(v.noteTime>0)return v.notice;",`if(p3Town()&&player.y<=SKY_ROWS*TILE)return 'Field trip    ·    M to pick a cavern    ·    U to return    ·    No saves';
    if(v.noteTime>0)return v.notice;`);
  change("title='Valley map';inner=valleyBook();","title='Field trip  /  No saves';inner=valleyBook();");
  if(guide){
    change('  function p3Reset() {',guide+'\n  function p3Reset() {');
    change("    // Dev harness (v24.108): ?pondtest=1", "    tourJump(0,true);\n    // Dev harness (v24.108): ?pondtest=1");
    change('    if(!p3UI)p3Build();','    if(!p3UI)p3Build();\n    if(!tourPanel)tourBuild();');
    change("    var k=e.key.toLowerCase();\n    if(p3Pane)", "    if(tourKey(e))return true;\n    var k=e.key.toLowerCase();\n    if(p3Pane)");
    change('var str=warn||p3Cue();','var str=warn||((p3Jet.armed||siphon.equipped||p4Fan.power>.04)?p3Cue():(p3.hints?tourHint():""));');
    change("    var here=valleyLocation();\n    if(op==='plant')",`    var stop=tourStops.findIndex(function(s){return s.key===op});
    if(stop>=0){tourJump(stop);return}
    var here=valleyLocation();
    if(op==='plant')`);
    change("!p3.recall||!ashore||!ok||(!ready&&!p3.shells)","!p3.recall||(!ashore&&s.key==='anchor')||!ok||(!ready&&!p3.shells)");
    change("Stand in town to ride a line from the surface.","Choose any cavern. Your amber root is available from town.");
    change("showMsg(site.label+'    ·    M for your map',false,{tag:'DISCOVERY',dur:3.2});","tourChoose(tourStops.findIndex(function(s){return s.key===key}));");
    change("    if (seamExtractTiles || !p3.recall || p3.hold>0 || bathMode || !siphonAvailable()) return;", "    if (!p3.recall || bathMode || !siphonAvailable()) return;");
    change("cam.snap=true; p3.hold=20;","cam.snap=true; p3.hold=0;tourChoose(7);");
  }
  return source;
}
