  /* ---- Wall rail and the keeper's cabinet. The room continues in view. ---- */
  var bathSymbols={
    star:'M12 1l2.7 7.9L23 12l-8.3 2.7L12 23l-2.7-8.3L1 12l8.3-3.1z',
    board:'M3 7h18v3H3zM6 11v8m-3 0h6M13 15q2 2 4 0t4 0M13 19q2 2 4 0t4 0',
    raft:'M3 8h18l-2 6H5zM5 11h14M3 18q2 2 5 0t5 0 5 0 4 0M8 8v6m8-6v6',
    jets:'M4 20v-3h16v3zM6 13a2 2 0 1 0 0-4 2 2 0 1 0 0 4M16 11a3 3 0 1 0 0-6 3 3 0 1 0 0 6M9 4v.1M11 14v.1M18 14v.1',
    bucket:'M4 8h16l-3 13H7zM6 14h12M6 8a6 6 0 0 1 12 0M5 11h14',
    cold:'M3 11h18l-3 9H6zM12 2v6M9 3l6 4m0-4L9 7M6 15h12',
    falls:'M3 4h11v4H3zm1 10h17l-2 6H6zM8 8v4m4-4v5m4-7q4 2 4 6',
    current:'M12 3a9 9 0 1 0 .1 0M12 3v18M3 12h18M6 6l12 12M18 6L6 18',
    stone:'M3 9l5-6h8l5 6-9 12zM3 9h18M8 3l1 6 3 12 3-12 1-6',
    water:'M12 2C8 8 5 10 5 14a7 7 0 0 0 14 0c0-4-3-6-7-12M9 14q0 3 3 3',
    coal:'M3 12l4-7 9-1 5 8-3 7-10 1zM3 12l7-2 6-6m-6 6 2 6 6 3m-6-3-4 4',
    close:'M6 6l12 12M18 6L6 18'
  };
  function bathSymbol(k) {
    var art={
      duck:'<path fill="#ffda33" d="M6 12C2 4 12 1 14 7q.6 2-.8 4.5Q18 14 21 10c2 7-2 11-9 11-8 0-10-5-6-9z"/><path fill="#ff832b" d="M6 8 1 9q1 4 6 2z"/><circle fill="#251c24" cx="8" cy="7.8" r=".8"/><path fill="#f3a322" stroke="#b8751b" d="M10 15q1-2 4-1t4 0q-2 5-7 3z"/>',
      brush:'<path fill="#f5c47d" d="M5 12h14l1 9H4z"/><path fill="none" stroke="#774134" d="m8 16-1 5m5-5v5m4-5 1 5"/><path fill="#b97745" d="M8 10V7a4 4 0 0 1 8 0v3l5 1 1 4H2l1-4z"/><path fill="none" stroke="#ffe699" d="M5 12h14"/><circle fill="#86e6ec" cx="19" cy="5" r="3"/>',
      paddle:'<path fill="#bd7241" d="M2 21l1-7 5-5 3 1 8-8 3 3-8 8 1 3-5 5-7 1z"/><path stroke="#ffe299" d="M5 19 20 4"/><path stroke="#8ae5dc" d="M4 14l6 6M17 2l5 5"/>',
      build:'<path fill="#f2bc71" d="M4 9v12h16V9l-8-6z"/><path fill="#bc6640" d="m1 10 11-9 11 9-2 3-9-7-9 7z"/><path fill="#15656c" d="M9 21v-6a3 3 0 0 1 6 0v6z"/><path stroke="#fff7c7" d="M6 13v4m12-4v4"/>',
      guests:'<path fill="#a85839" d="M2 5h20v17H2z"/><path fill="#fff0c3" d="M12 6Q8 3 3 4v15q5-1 9 1 4-2 9-1V4q-5-1-9 2v14"/><path stroke="#95533a" d="M6 9h3m-3 3h3m7 0h2m-2 3h2"/><path fill="#4fcac0" d="M14 4h4v6l-2-1-2 1z"/>'
    };
    if(art[k])return '<svg viewBox="0 0 24 24" aria-hidden="true" stroke="#47271c" stroke-width="1.25" stroke-linejoin="round" stroke-linecap="round">'+art[k]+'</svg>';
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+bathSymbols[k]+'"/></svg>';
  }
  function bathWallBuild(root) {
    var box=document.createElement('div');box.id='banya-wall';box.hidden=true;
    var bar='<div id="banya-rail" aria-label="Bathhouse">';
    ['brush','paddle','build','guests'].forEach(function(k,i){
      bar+='<button type="button" data-lodge="'+k+'" aria-pressed="false" title="'+['Scrub the shell (R)','Make waves (D)','Build and stock the baths (G)','Guest book (J)'][i]+'">'+bathSymbol(k)+'<span>'+['Brush','Paddle','Build','Guests'][i]+'</span></button>';
    });
    box.innerHTML=bar+'</div><div id="banya-desk" hidden aria-label="Bathhouse cabinet"></div>';
    root.appendChild(box);
    p3El.lodge=box;p3El.bench=box.lastElementChild;
    box.addEventListener('click',function(e){
      var b=e.target.closest('[data-lodge]');if(!b||b.disabled)return;
      e.stopPropagation();e.preventDefault();
      bathDeskAction(b.dataset.lodge);
      if(e.detail || !bathDesk)canvas.focus({preventScroll:true});
    });
    box.addEventListener('wheel',function(e){e.stopPropagation();},{passive:true});
  }
  function bathDeskAction(key) {
    if(!bathMode||gamePaused||bathFading||!bathHouse||bathHand.id!==null||hearthPress||hearthDrag||bathTool.pointer!==null)return;
    var a=key.split('-'),k=a[1];
    bathDockStatus='';
    if(['brush','paddle','poker','guests','build','close'].indexOf(key)>=0) {
      var same=bathSpecial===key || (key==='guests'&&bathDesk==='guests') || (key==='build'&&bathDesk&&bathDesk!=='guests');
      bathToolReset();hearthCancelDrag();hearthHand.tools=hearthHand.silos=hearthHand.rack=false;hearthHand.mode='hand';
      bathHand.show=false; bathNoticeT=0;bathDesk='';bathSpecial='';
      if(key!=='guests'||same)bathTricksOpen=false;
      if(!same&&key!=='close'){
        if(key==='build'||key==='guests')bathDesk=key==='build'?'toys':'guests';
        else bathSpecial=key;
      }
      sfxPlay(bathDesk?'ui-open':'ui-click');
    }else if(key==='tricks'){bathTricksOpen=!bathTricksOpen;sfxPlay('ui-click');}
    else if(a[0]==='tab'){bathDesk=k;sfxPlay('ui-click');}
    else if(a[0]==='fit')bathChangeGear(k);
    else if(a[0]==='stone')bathChooseStone(k,a[2]);
    else if(a[0]==='supply')bathRestock(k);
    else if(a[0]==='gate')bathLoftGate(k);
    else if(key==='stay'){
      bathHouse.hold=!bathHouse.hold;
      if(!bathHouse.hold)bathGuests.forEach(bathSendHome);
      saveNow('bath-stay');
    }else if(a[0]==='home'){
      bathSendHome(bathGuests.find(function(g){return g.s.id===+k;})); saveNow('bath-home');
    }else if(a[0]==='call'){
      if(bathRecall(+k,true)){
        bathDesk=''; bathSetNotice(p3Name(+k)+' is back to play. Send friends home in Guests.');saveNow('bath-reunion');
      }else bathRoomNote('Both places are taken. Send a friend home first.');
    }else if(key==='invite'){p3Invite();}
    bathDeskSync(true);
  }
  function bathBtn(action,label,isOn,disabled) {
    return '<button type="button" data-lodge="'+action+'"'+(action==='close'?' aria-label="Close"':'')+(isOn?' class="on"':'')+(disabled?' disabled':'')+'>'+label+'</button>';
  }
  function bathDeskContent() {
    var guest=bathDesk==='guests';
    var title=guest?'Guest book':'Bathhouse workshop';
    var h='<div class="bn-heading"><b>'+title+'</b>'+bathBtn('close',bathSymbol('close')+'<span>Close</span>')+'</div>';
    if(!guest){
      h+='<div class="bn-tabs">';
      ['toys','pools','stones','supply'].forEach(function(page,i){
        h+=bathBtn('tab-'+page,['Play','Pools','Minerals','Stock'][i],bathDesk===page);
      });h+='</div>';
    }
    h+='<div class="bn-list">';
    function row(icon,t,desc,controls,active){
      h+='<div class="bn-row'+(active?' fitted':'')+'"><i>'+icon+'</i><div><b>'+t+'</b><div>'+desc+'</div></div><aside>'+controls+'</aside></div>';
    }
    if(guest){
      var keep=bathHouse.hold;
      row(bathSymbol('guests'),'Stay after soaking','Friends can play until you leave. They pay only once.',bathBtn('stay',keep?'On':'Off',keep),keep);
      var next=p3InviteCandidate();
      if(next)row('<em style="--h:'+Math.round(bathLimit(next.hue,0,360))+'"></em>',p3Name(next.id),'Waiting outside',bathBtn('invite','Invite'));
      var stars='';
      bathTricks.forEach(function(t,i){
        stars+='<span class="'+((bathHouse.stars & (1<<i))?'lit':'')+'">'+bathSymbol('star')+'</span>';
      });
      h+='<div class="bn-row bn-tricks"><div><b>Bath tricks  '+bathStarsText()+'</b><div class="bn-stars">'+stars+'</div></div>'+
        bathBtn('tricks',bathTricksOpen?'Hide tricks':'See tricks',bathTricksOpen)+'</div>';
      if(bathTricksOpen)bathTricks.forEach(function(t,i){
        var earned=!!(bathHouse.stars & (1<<i));
        row(bathSymbol('star'),t[1]+(earned?' <span>Discovered</span>':''),t[2],'',earned);
      });
      var ids=bathGuests.map(function(g){return g.s.id;}).concat(bathHouse.ledger.slice().reverse());
      var duty=new Set();
      if(typeof watch!=='undefined'&&watch)watch.towers.forEach(function(t){
        if(!t.crew)return;
        duty.add(t.crew.id);
        var face='<em style="--h:'+Math.round(t.crew.hue)+'"></em>';
        row(face,p3Name(t.crew.id)+' <span>On watch</span>','Release from the tower to call back.','',true);
      });
      var departed=[],present=0;
      if(p3.archive)p3.archive.slice().reverse().forEach(function(r){if(r.id)ids.push(r.id);});
      ids.filter(function(id,i){return ids.indexOf(id)===i;}).forEach(function(id){
        if(duty.has(id))return;
        var g=bathGuests.find(function(x){return x.s.id===id;}),record=bathHouse.records[id]||{},body=bathResident(id);
        if(!g&&!body){
          if(departed.length<4)departed.push(p3Name(id));
          return;
        }
        present++;
        var who=g||{s:{id:id}}, desc=bathTrait(who);
        var badge=g?(g.paid?'Leaving':g.revisit?'Playing':bathMood(g)):(record.visits||1)+((record.visits||1)===1?' visit':' visits');
        if(record.comfortC)desc+=' · Likes '+Math.round(record.comfortC)+'°C';
        if(record.bond>=15&&record.buddy){
          var buddy=bathResident(record.buddy), pair=record.bond>=30&&body&&!bathGuests.length&&buddy;
          var nearby=buddy||bathGuests.some(function(other){return other.s.id===record.buddy;});
          var relation=pair?'Returns with ':record.bond>=30?'Friends with ':nearby?'Befriending ':'Met ';
          desc+='<br>'+relation+p3Name(record.buddy);
        }
        var tricks=[];
        if(record.dives)tricks.push(record.dives+(record.dives===1?' board jump':' board jumps'));
        if(record.bubbles)tricks.push(record.bubbles+(record.bubbles===1?' bubble lift':' bubble lifts'));
        if(record.skips)tricks.push(record.skips+(record.skips===1?' skip':' skips'));
        if(record.cannonballs)tricks.push(record.cannonballs+(record.cannonballs===1?' cannonball':' cannonballs'));
        if(record.rings)tricks.push(record.rings+(record.rings===1?' bell strike':' bell strikes'));
        if(tricks.length)desc+='<br>'+tricks.join(' · ');
        if(record.affinity>12)desc+='<br>Follows your hand';
        if(record.brushTrust>0.25)desc+='<br>Enjoys a scrub';
        var hue=Math.round(bathLimit(g?g.s.hue:body.surfaceSlime.hue,0,360));
        var face='<em style="--h:'+hue+'"></em>';
        row(face,p3Name(id)+' <span>'+badge+'</span>',desc,
          g?(g.revisit&&!g.paid?bathBtn('home-'+id,'Home'):''):bathBtn('call-'+id,'Call back',false,bathGuests.length>=2),!!g);
      });
      if(!present&&!next)h+='<p>'+(bathCanServe()?'The water is ready. No visitors in line.':'Warm at least 40 L to 30–48°C to welcome guests.')+'</p>';
      if(departed.length)h+='<p>Back in the sky · '+departed.join(' · ')+'</p>';
    }else if(bathDesk==='supply'){
      var water=bathDelivery('water'),coal=bathDelivery('coal');
      row(bathSymbol('water'),'Spring water',water.quantity?'50 L for the tap, pools or hose.':'At least 250 L in reserve.',
        bathBtn('supply-water',water.quantity?'$'+water.price:'Full',false,!water.quantity));
      row(bathSymbol('coal'),'Boiler coal',coal.quantity?(coal.quantity===1?'One piece':'Two pieces')+' for the firebox.':'The coal bin is full.',
        bathBtn('supply-coal',coal.quantity?'$'+coal.price:'Full',false,!coal.quantity));
      h+='<p>Or collect water and fuel in the valley. Each new guest pays $'+BATH_VISIT.pay+' and a shell.</p>';
    }else if(bathDesk==='stones'){
      h+='<p>Fit once, then switch for free. Choose one water treatment at a time.</p>';
      Object.keys(bathStones).forEach(function(k,i){
        var d=bathStones[k],active=bathUpgrade(k)||bathHouse.blend===k, have=bathStoneSupply(k,false);
        var unit=k==='salt'?'1 L brine':(d[2]==='amethyst'?'1 amethyst':'1 '+d[2]);
        var buy=bathHouse.bought[k]?bathBtn('stone-'+k,active?'Remove':'Fit',active):
          bathBtn('stone-'+k+'-ore',unit,false,!have)+bathBtn('stone-'+k+'-shell',d[3]+(d[3]===1?' shell':' shells'),false,p3.shells<d[3]);
        row('<span style="color:'+['#a2e2f8','#ffb85f','#ca93ff','#ffffff','#fe9867','#ffd867','#9affc8'][i]+'">'+bathSymbol('stone')+'</span>',d[0],d[1],buy,active);
      });
    }else{
      (bathDesk==='toys'?['duck','board','bucket','jets','raft']:['cold','falls','current']).forEach(function(k){
        var desc=bathGears[k], f=bathFixture(k),pool=k==='cold'||k==='falls', actions=bathBtn('fit-'+k,f.on?'Remove':'Install',f.on);
        if(f.on&&pool)actions+=bathBtn('gate-'+k,bathLofts[k].open?'Shut gate':bathLofts[k].count>0?'Drain':'Fill');
        var detail=f.on&&pool?(bathLofts[k].count/100).toFixed(1)+' L · '+Math.round(bathLofts[k].temp)+'°C · Drag the rim to move.':desc[1];
        row(bathSymbol(k),desc[0],detail,actions,f.on);
      });
    }
    return h+'</div><p class="bn-status" role="status">'+(bathDockStatus && hearthToolTime<bathDockUntil?bathDockStatus:
      guest?(bathHouse.stars===31?'All five stars are in the guest book.':'Help a guest do a trick to light a star.'):
      bathDesk==='stones'?p3.shells+(p3.shells===1?' shell':' shells')+' · Shiny ore stays in your cargo.':
      bathDesk==='supply'?'$'+money+' · '+Math.floor(bathWaterCount()/100)+' L · '+forgeCount('coal')+' coal':
      bathDesk==='pools'?'Each pool draws up to 10 L from storage.':'Install or remove any toy for free.')+'</p>';
  }
  function bathDeskSync(force) {
    if(typeof p3El==='undefined'||!p3El.lodge)return;
    var root=p3El.lodge,desk=p3El.bench;
    root.hidden=!bathMode||bathFading||gamePaused||hearthHand.rack||hearthHand.silos||!bathHouse;
    if(root.hidden)return;
    var active=bathSpecial||(bathDesk==='guests'?'guests':bathDesk?'build':'');
    if(root.dataset.active!==active){
      root.dataset.active=active;
      root.firstElementChild.querySelectorAll('button').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.lodge===active?'true':'false');});
    }
    if(!bathDesk){desk.hidden=true;desk.dataset.page='';return;}
    if(!force&&(hearthToolTime<bathBookRefresh || desk.querySelector('button:active')))return;
    bathBookRefresh=hearthToolTime+0.6;
    var html=bathDeskContent();
    if(desk._last!==html){
      var old=desk.querySelector('.bn-list'),scroll=old&&desk.dataset.page===bathDesk?old.scrollTop:0;
      var focus=desk.contains(document.activeElement)?document.activeElement.dataset.lodge:'';
      desk.innerHTML=html;desk._last=html;desk.querySelector('.bn-list').scrollTop=scroll;
      if(force && bathTricksOpen && bathDesk==='guests' && desk.dataset.page==='guests' && !desk._tricks)
        desk.querySelector('.bn-list').scrollTop=desk.querySelector('.bn-tricks').offsetTop - desk.querySelector('.bn-list').offsetTop;
      desk._tricks=bathTricksOpen;
      if(focus){
        var next=desk.querySelector('[data-lodge="'+focus+'"]');
        if(next)next.focus({preventScroll:true});
      }
    }
    if(desk.dataset.page!==bathDesk)desk.querySelector('.bn-list').scrollTop=0;
    desk.dataset.page=bathDesk;desk.hidden=false;
  }
