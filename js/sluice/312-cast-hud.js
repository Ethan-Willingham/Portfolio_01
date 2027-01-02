  function castButtons() {
    return p3Btn('cast','Cast','cast','3','Mount the crucible to line a basin')+
      p3Btn('smelt','Smelt','','E','Heat one iron with one coal')+
      p3Btn('decant','Fill','burst','4','Choose a mineral to pour from the Scoop')+
      p3Btn('recover','Reclaim','','5','Drag over cool iron to collect it')+
      '<div id="hc-assay" hidden><b></b><i></i><span></span></div>';
  }
  function castLitres(n) { return (n/100).toFixed(1)+' L'; }
  function castHUD(a) {
    var t=castRig, on=t.armed, m=t.mode, s=t.survey, carried=siphon.tank[3]+siphon.tank[4];
    a.cast.hidden=!on && (!upgrades.scoopLevel || (!carried && !t.charge && !t.scrap &&
      !castMelt.particles.length && !forgeCount('iron') && depthRecord<22));
    a.inlet.classList.toggle('casting',on);
    if (a.cast.getAttribute('aria-pressed')!==String(on)) a.cast.setAttribute('aria-pressed',String(on));
    p3Text(a.cast.querySelector('span'),on?'Stow':'Cast');
    a.cast.title=on?'Stow the crucible and drill':'Line a basin with molten iron';
    a.assay.hidden=a.smelt.hidden=!on;
    a.decant.hidden=!on || (!carried && m!=='mineral');
    a.recover.hidden=!on || (!castMelt.particles.length && m!=='recover');
    if (!on) return;
    var reheat=t.charge && t.heat<CAST_READY && !t.burn;
    var name=reheat?'Reheat':t.charge?'Iron':t.scrap?'Remelt':'Smelt';
    p3Text(a.smelt.querySelector('span'),m==='iron'?name:'Iron');
    a.smelt.title=m!=='iron'?'Switch to iron':reheat?'Reheat with one coal':t.charge?'Drag across the rock to pour':
      t.scrap?'Remelt scrap with one coal':'Smelt one iron with one coal';
    p3Lit(a.smelt,m==='iron');
    p3Lit(a.decant,m==='mineral');
    p3Lit(a.recover,m==='recover');
    var type=m==='mineral'?t.type:castNeedsBasin(siphon.selected)&&siphon.tank[siphon.selected]?siphon.selected:siphon.tank[3]?3:4;
    p3Text(a.decant.querySelector('span'),(m==='mineral'?'':'Fill ')+liquidCatalog[type].name);
    var gauge=m==='mineral'?castLitres(siphon.tank[type]):m==='recover'?'Scrap '+t.scrap:
      t.charge?castTemperature()+'°C  '+Math.ceil(100*t.charge/CAST_BATCH)+'%':t.scrap?t.scrap+' scrap':'1 iron + 1 coal';
    var readout=!s?'Find a bowl':s.capacity>0?'Holds ~'+castLitres(s.capacity):s.percent+'% lined';
    if (s && s.held[0]+s.held[1]) readout=castLitres(s.held[0]+s.held[1])+' / ~'+castLitres(s.capacity);
    a.assay.title=s?'Iron lining '+s.percent+'% · Nectar '+castLitres(s.held[0])+' · Lumen '+castLitres(s.held[1]):'Find a bowl below the rig';
    p3Text(a.assay.firstChild,gauge);p3Text(a.assay.lastChild,readout);
    a.assay.style.setProperty('--cast-level',(m==='mineral'?siphon.tank[type]/siphon.capacity:
      m==='recover'?t.scrap/CAST_BATCH:t.charge?t.heat<CAST_READY?t.heat:t.charge/CAST_BATCH:0)*100+'%');
    a.assay.style.setProperty('--cast-metal',m==='mineral'?liquidCatalog[type].color:t.heat>=CAST_READY?'#ffb451':'#ec7351');
  }
  function castCue() {
    var t=castRig, s=t.survey;
    if (t.hotHull>0) return 'Hot iron on the hull. Back away.';
    if (t.leak>0) return liquidCatalog[t.leakType].name+' is seeping into bare rock. Scoop it up.';
    var moving=carryCue();
    if (moving)return moving;
    if (!t.armed) {
      if (!siphon.equipped && !p3Jet.armed && !siphon.dump && (siphon.tank[3] || siphon.tank[4]))
        return isMobile?'Cast a basin or use the bath hose.':'Surface tanks refuse Nectar and Lumen. Press 3 to cast a basin.';
      return '';
    }
    if (t.timer>0) return t.tip;
    if (t.mode==='recover') return 'Drag over cold iron to reclaim it.';
    if (t.blocked>.3) return castMelt.particles.length>=CAST_MELT_MAX?'Reclaim old iron to make room.':'Blocked spout. Aim into open space.';
    if (t.mode==='mineral') {
      if (!siphon.tank[t.type]) return siphon.tank[7-t.type]?'Tap the empty chamber to switch minerals.':'Chamber empty. Stow and Scoop to refill.';
      if (!s || !s.capacity) return 'Bare rock leaks. Cast the floor and sides first.';
      return 'Drag to pour below the green line. Stow to Scoop.';
    }
    if (!t.charge) {
      if (castMelt.active.some(function(p){return !p.solid && Math.abs(p.x-player.x)<300 && Math.abs(p.y-player.y)<300;})) return 'Let the iron set before filling.';
      if (s && s.capacity && (siphon.tank[3]||siphon.tank[4])) return 'Fill to the green line. Red marks bare rock.';
      if (t.scrap) return 'Remelt reclaimed iron with one coal.';
      if (!forgeCount('iron')) return 'Mine ordinary iron at 22 to 158 m.';
      if (!forgeCount('coal')) return 'Mine coal at 2 to 70 m.';
      return s?'Smelt 1 iron with 1 coal. Sweep the red marks.':'Dig a bowl with two closed ends.';
    }
    if (t.heat<CAST_READY) return t.burn?'Heating iron. Aim at the red marks.':'Reheat the iron with 1 coal.';
    return t.pouring?'Sweep the stream along the walls and floor.':
      s && s.safe?'Green marks the safe level. Patch red gaps.':'Hold and drag along the red marks to pour.';
  }
  function castFieldNote() {
    return '<h4>Cast a basin</h4><p>Nectar and Lumen seep into bare rock. The surface tanks refuse both. Dig a shallow bowl with steps at each end. Fit the Scoop and keep one ordinary iron and one coal. Iron occurs at 22 to 158 m. Coal comes from 2 to 70 m or the boiler bin.</p>'+
      '<p>'+(isMobile?'Tap Cast, then Smelt.':'Press 3 for Cast and E to smelt.')+
      ' Sweep the stream over the floor and both sides. Red marks bare rock. Green marks the highest sealed level. Water flashes to steam on hot iron. Keep the rig clear.</p>'+
      '<p>Choose Fill and drag to pour the selected mineral. Stow and use the Scoop to take it back. Carry it to the bath hose. Reclaim cold iron to remelt it with coal. Cutting through the floor can drain the pool.</p>'+carryFieldNote();
  }
