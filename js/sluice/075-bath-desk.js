  /* ---- Wall rail and the keeper's cabinet. The room continues in view. ---- */
  var bathSymbols={
    brush:'M4 9h16l2 5H2z M6 14l-1 6m5-6v6m4-6v6m4-6 1 6M8 9V6q4-5 8 0v3',
    paddle:'M2 20l2 2 6-2 4-5-5-5-5 4z M11.5 12.5l9-9m-2-2 4 4 M5 18l5-5',
    build:'M3 11l9-8 9 8M6 10v10h12V10M9 14h6m-3-3v6',
    guests:'M12 6Q9 3 4 4v15q5-1 8 1 4-2 8-1V4q-5-1-8 2v14M6.5 9h3m5 0h3m-11 4h3m5 0h3',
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
      bathDeskAction(b.dataset.lodge);canvas.focus({preventScroll:true});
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
      if(!same&&key!=='close'){
        if(key==='build'||key==='guests')bathDesk=key==='build'?'toys':'guests';
        else bathSpecial=key;
      }
      sfxPlay(bathDesk?'ui-open':'ui-click');
    }else if(a[0]==='tab'){bathDesk=k;sfxPlay('ui-click');}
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
    var guest=bathDesk==='guests', n=0;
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
      h+='<div class="bn-row'+(active?' fitted':'')+'"><i>'+icon+'</i><div><b>'+t+'</b><div>'+desc+'</div></div><aside>'+controls+'</aside></div>';n++;
    }
    if(guest){
      var keep=bathHouse.hold;
      row(bathSymbol('guests'),'Stay after soaking','Friends can play until you leave. They pay only once.',bathBtn('stay',keep?'On':'Off',keep),keep);
      var next=p3InviteCandidate();
      if(next)row(bathSymbol('water'),p3Name(next.id),'Waiting outside',bathBtn('invite','Invite'));
      var ids=bathGuests.map(function(g){return g.s.id;}).concat(bathHouse.ledger.slice().reverse());
      if(p3.archive)p3.archive.slice().reverse().forEach(function(r){if(r.id)ids.push(r.id);});
      ids.filter(function(id,i){return ids.indexOf(id)===i;}).forEach(function(id){
        var g=bathGuests.find(function(x){return x.s.id===id;}),record=bathHouse.records[id]||{},body=bathResident(id);
        if(!g&&!body)return;
        var who=g||{s:{id:id}}, desc=bathTrait(who);
        var badge=g?(g.paid?'Leaving':g.revisit?'Playing':bathMood(g)):(record.visits||1)+((record.visits||1)===1?' visit':' visits');
        if(record.comfortC)desc+=' · '+Math.round(record.comfortC)+'°C';
        if(record.bond>=15&&record.buddy)desc+=(record.bond>=30?'<br>Returns with ':'<br>Befriending ')+p3Name(record.buddy);
        var tricks=[];
        if(record.dives)tricks.push(record.dives+(record.dives===1?' board jump':' board jumps'));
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
      if(n===1)h+='<p>Look for a falling star. Your first visitor will be here soon.</p>';
    }else if(bathDesk==='supply'){
      row(bathSymbol('water'),'Spring water','50 L for the tap, pools or hose.',bathBtn('supply-water','$15'));
      row(bathSymbol('coal'),'Boiler coal','Two pieces for the firebox.',bathBtn('supply-coal','$25'));
      h+='<p>Or collect water and fuel in the valley. Each warm soak earns $75 and a shell.</p>';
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
      (bathDesk==='toys'?['board','bucket','jets','raft']:['cold','falls','current']).forEach(function(k){
        var desc=bathGears[k], f=bathFixture(k),pool=k==='cold'||k==='falls', actions=bathBtn('fit-'+k,f.on?'Remove':'Install',f.on);
        if(f.on&&pool)actions+=bathBtn('gate-'+k,bathLofts[k].open?'Shut gate':bathLofts[k].count>0?'Drain':'Fill');
        var detail=f.on&&pool?(bathLofts[k].count/100).toFixed(1)+' L · '+Math.round(bathLofts[k].temp)+'°C · Drag the rim to move.':desc[1];
        row(bathSymbol(k),desc[0],detail,actions,f.on);
      });
    }
    return h+'</div><p class="bn-status" role="status">'+(bathDockStatus && hearthToolTime<bathDockUntil?bathDockStatus:
      guest?'Try tossing a guest at the brass bell above the sign.':
      bathDesk==='stones'?p3.shells+' shells · Ordinary ore only':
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
      desk.innerHTML=html;desk._last=html;desk.querySelector('.bn-list').scrollTop=scroll;
    }
    if(desk.dataset.page!==bathDesk)desk.querySelector('.bn-list').scrollTop=0;
    desk.dataset.page=bathDesk;desk.hidden=false;
  }
