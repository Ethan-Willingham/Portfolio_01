  function carryButtons() {
    return p3Btn('pack','Pack','cast','6','Pack one cooled casting on the rig')+
      p3Btn('tip-left','Tilt left','','[','Tilt left 15 degrees')+
      p3Btn('balance','Level','','0','Level the basin')+
      p3Btn('tip-right','Tilt right','',']','Tilt right 15 degrees')+
      '<div id="hc-vessel" hidden><b></b><span></span></div>';
  }
  function carryKey(e,k) {
    if (k==='6') { if(!e.repeat)carryAction('pack'); return true; }
    if (!carryGrip && !carryGhost)return false;
    if (k==='escape') {carryCancel();return true;}
    if (k==='[' || k===']' || k==='0') {
      carryAction(k==='0'?'balance':k==='['?'tip-left':'tip-right');return true;
    }
    return false;
  }
  function carryHUD(a) {
    var active=carryGrip||carryGhost, b=active?active.body:carryRack;
    a.inlet.classList.toggle('lifting',!!active);
    if(!castMelt.particles.length || !carryCanGrab())carryNear=null;
    else if(!active && !carryRack && (carryScan<=performance.now())) {
      carryScan=performance.now()+225;
      carryNear=carryNearest(player.x+PLAYER_W*.5,player.y+PLAYER_H*.5,205,true);
      if (carryPicked && (Math.hypot(carryPicked.x-player.x,carryPicked.y-player.y)>224 ||
          castMelt.particles.indexOf(carryPicked)<0)) carryPicked=null;
    }
    var ready=carryNear && carryNear.temp<CARRY_COOL;
    a.pack.hidden=(!active&&!carryRack&&(!ready || castRig.armed)) || (carryGrip && !!carryRack);
    a['tip-left'].hidden=a.balance.hidden=a['tip-right'].hidden=!active;
    a.vessel.hidden=!b || (!active && (castRig.armed || isMobile));
    if (!a.pack.hidden) {
      p3Text(a.pack.querySelector('span'),carryGhost?'Cancel':carryRack?'Place':'Pack');
      a.pack.title=carryGhost?'Keep this basin on the rig':carryRack?'Place the basin in open space':'Secure the selected or nearest piece to the rig';
      p3Lit(a.pack,!!carryRack);
    }
    if (active) {
      var deg=Math.round(Math.atan2(Math.sin(active.angle),Math.cos(active.angle))*180/Math.PI);
      p3Text(a.balance.querySelector('span'),deg===0?'Level':deg+'°');
    }
    if (b && !a.vessel.hidden) {
      var counts=carryFluidCounts(b), label='',main=0,types=0;
      for(var i=0;i<counts.length;i++) if(counts[i]){
        types++;if(counts[i]>counts[main])main=i;
        label+=(label?' · ':'')+liquidCatalog[i].name+' '+castLitres(counts[i]);
      }
      a.vessel.title=label||'Empty casting';
      p3Text(a.vessel.firstChild,b.cargoCount?(types>1?'Mixed':liquidCatalog[main].name)+' '+castLitres(b.cargoCount):'Empty');
      a.vessel.firstChild.style.color=b.cargoCount?liquidCatalog[main].color:'var(--t)';
      p3Text(a.vessel.lastChild,carryGhost?carryGhost.valid?'Clear':'Blocked':carryGrip?'Lifting':'On rig');
    }
  }
  function carryCue() {
    if(carryMessageTime>0)return carryMessage;
    if (carryGhost) return carryGhost.valid?'Release in open space to place the basin.':'Move the outline clear of rock and the rig.';
    if (carryGrip) return isMobile?'Tilt to pour. Drop on rig to pack.':'Drop on the rig to pack. [ and ] tilt. 0 levels.';
    if (carryRack && !castRig.armed && !siphonMounted() && !p3Jet.armed)
      return 'Basin on rig'+(carryRack.cargoCount?' · '+castLitres(carryRack.cargoCount):'')+' · '+(isMobile?'Tap Place':'6 to place');
    if (carryHover && !carryHover.rack && !carryCool(carryHover.parts))return 'Let the iron cool before lifting.';
    if (carryCanGrab() && carryNear && carryNear.temp<CARRY_COOL && !castRig.armed && (p3.hints || CARRY_YARD))
      return isMobile?'Drag an iron edge. Pack for travel.':'Drag an iron edge to lift. Press 6 to pack for travel.';
    return '';
  }
  function carryFieldNote() {
    return '<h4>Move a basin</h4><p>Stow your tools and drag a cold iron edge. The tongs lift the connected piece. Move slowly to keep the liquid inside. Tilt to pour or flick and release to throw. '+
      (isMobile?'Tap the tilt controls with a second finger.':'Use [ and ] to tilt and 0 to level.')+
      '</p><p>Drop it on the rig or choose Pack to secure one casting for travel. Use Place and release the outline in clear space. '+
      (isMobile?'You can also drag the bundle off the rig.':'6 packs or places a basin. Escape cancels placement.')+
      ' The mine remembers placed and packed basins.</p>';
  }
