import {weaponIcons} from './weapon-icons';
import './style.css';
import { Controls } from './controls';
import { GameRenderer } from './renderer';
import { BattleAudio } from './audio';
import { OnlineClient, type RankingEntry } from './online-client';
import type {ChatMessage} from './chat';
import { Simulation, IDLE_INPUT, type Actor, type KillEvent, type WeaponType } from './simulation';
import { Radar } from './radar';
import { DamageLabels } from './damage-labels';
import { NameLabels } from './name-labels';
import { OnlinePresentation } from './presentation';

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Screen = 'start' | 'battle' | 'result';

function boot() {
  const renderer = new GameRenderer(element('world'));
  const controls = new Controls(element('app'));
  const damageLabels=new DamageLabels(element('damage-numbers'));
  const nameLabels=new NameLabels(element('player-names'));
  const radar = new Radar(document.querySelector<SVGGElement>('#radar-dots')!);
  const online = !import.meta.env.DEV || new URLSearchParams(location.search).has('online');
  const client = online ? new OnlineClient() : null;
  let simulation = new Simulation();
  const presentation=new OnlinePresentation();
  let lastSnapshot = 0, nextSend=0;
  let connecting=false;
  let lobbyTimer:ReturnType<typeof setInterval>|undefined,lobbyGeneration=0,lobbyLoading=false,lobbyNames:string[]=[];
  const lobbyPanel=element('lobby-social'),lobbyList=element('lobby-names');
  const lobbyCount=element('lobby-count'),lobbyStatus=element('lobby-status');
  const lobbyChatLog=element('lobby-chat-log'),lobbyChatStatus=element('lobby-chat-status');
  let lobbyChatKey='';
  function fillChatList(list:HTMLElement,history:ChatMessage[]){
    list.replaceChildren();
    for(const message of history){
      const li=document.createElement('li'),name=document.createElement('b'),body=document.createElement('span');
      name.textContent=message.name;body.textContent=message.text;li.append(name,document.createTextNode(' '),body);list.append(li);
    }
    list.scrollTop=list.scrollHeight;
  }
  function renderLobbyChat(history:ChatMessage[],status=''){
    history=history.slice(-1);
    const key=JSON.stringify(history);
    if(key!==lobbyChatKey){lobbyChatKey=key;fillChatList(lobbyChatLog,history);}
    lobbyChatStatus.textContent=status||(history.length?'':'まだ発言はありません');
  }
  function renderLobbyNames(){
    const scroll=lobbyList.scrollTop;
    lobbyList.replaceChildren();
    for(const name of lobbyNames){
      const li=document.createElement('li');li.textContent=name;li.title=name;lobbyList.append(li);
    }
    lobbyList.scrollTop=scroll;
  }
  function stopLobbyPresence(){
    if(lobbyTimer!==undefined)clearInterval(lobbyTimer);lobbyTimer=undefined;lobbyGeneration++;lobbyLoading=false;lobbyNames=[];
    lobbyPanel.hidden=true;lobbyCount.textContent='—';lobbyStatus.textContent='取得中…';renderLobbyNames();renderLobbyChat([],'取得中…');
  }
  async function refreshLobby(){
    if(!client?.member||screen!=='start'||document.hidden||lobbyLoading)return;
    const generation=lobbyGeneration;lobbyLoading=true;
    try{
      const {names,chat}=await client.presence();if(generation!==lobbyGeneration||screen!=='start'||!client.member)return;
      names.sort((a,b)=>a.localeCompare(b,'ja'));
      if(JSON.stringify(names)!==JSON.stringify(lobbyNames)){lobbyNames=names;renderLobbyNames();}
      lobbyCount.textContent=String(names.length);
      lobbyStatus.textContent=names.length?'':'現在対戦中のプレイヤーはいません';renderLobbyChat(chat);
    }catch{if(generation===lobbyGeneration){lobbyNames=[];lobbyCount.textContent='—';lobbyStatus.textContent='接続状況を取得できません';renderLobbyNames();renderLobbyChat([],'チャットを取得できません');}}
    finally{if(generation===lobbyGeneration)lobbyLoading=false;}
  }
  function syncLobbyPresence(){
    if(!client?.member||screen!=='start'){stopLobbyPresence();return;}
    lobbyPanel.hidden=false;
    if(lobbyTimer===undefined){void refreshLobby();lobbyTimer=setInterval(()=>void refreshLobby(),3000);}
  }
  let ranking:RankingEntry[]=[];
  let rankingKey='';
  const playersToggle=element<HTMLButtonElement>('players-toggle');
  const playersPanel=element('online-players');
  const playerList=element('online-player-list');
  const playersPrev=element<HTMLButtonElement>('players-prev'),playersNext=element<HTMLButtonElement>('players-next');
  const pageSize=5;
  let playersPage=0,playersKey='';
  function closePlayers(){
    playersPanel.hidden=true;playersToggle.setAttribute('aria-expanded','false');
    playersPage=0;playersKey='';playerList.replaceChildren();
  }
  function renderPlayers(){
    if(!client||playersPanel.hidden)return;
    const snap=client.snapshot;
    // Use the authenticated connected actors from the latest server snapshot,
    // not the ranking (which includes offline players) or visual interpolation.
    const members=(snap?.actors??[]).filter(a=>typeof a.displayName==='string')
      .map(a=>({id:a.id,name:a.displayName!,self:a.id===snap?.self}))
      .sort((a,b)=>Number(b.self)-Number(a.self)||a.name.localeCompare(b.name,'ja')||a.id-b.id);
    const pages=Math.max(1,Math.ceil(members.length/pageSize));
    playersPage=Math.min(playersPage,pages-1);
    const key=JSON.stringify([playersPage,members]);
    if(key===playersKey)return;playersKey=key;
    playerList.replaceChildren();
    for(const member of members.slice(playersPage*pageSize,(playersPage+1)*pageSize)){
      const li=document.createElement('li'),name=document.createElement('span');
      name.textContent=member.name;name.title=member.name;li.append(name);
      if(member.self){li.className='self';const self=document.createElement('small');self.textContent='YOU';li.append(self);}
      playerList.append(li);
    }
    if(!members.length){const li=document.createElement('li');li.textContent='接続情報を取得中…';playerList.append(li);}
    element('online-player-pages').hidden=pages<=1;
    element('players-page').textContent=(playersPage+1)+' / '+pages;
    playersPrev.disabled=playersPage===0;playersNext.disabled=playersPage>=pages-1;
  }
  if(client){
    playersToggle.disabled=false;playersToggle.setAttribute('aria-label','接続中のプレイヤー一覧を表示');
    playersToggle.addEventListener('click',()=>{
      if(playersPanel.hidden){playersPanel.hidden=false;playersToggle.setAttribute('aria-expanded','true');renderPlayers();}
      else closePlayers();
    });
    playersPrev.addEventListener('click',()=>{if(playersPage>0){playersPage--;renderPlayers();}});
    playersNext.addEventListener('click',()=>{if(!playersNext.disabled){playersPage++;renderPlayers();}});
    document.addEventListener('pointerdown',e=>{if(!playersPanel.hidden&&e.target instanceof Node&&!element('presence').contains(e.target))closePlayers();},true);
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!playersPanel.hidden)closePlayers();});
  }
  let feedKey='',observing=false,skipDeathId:number|undefined,followTarget:Actor|undefined,observedDeathId:number|undefined;
  function renderKillFeed(feed:KillEvent[]){
    const key=JSON.stringify(feed);if(key===feedKey)return;feedKey=key;
    const list=element('kill-feed-list');list.replaceChildren();
    element('kill-feed').hidden=!client||feed.length===0;
    for(const event of feed.slice(-5).reverse()){
      const li=document.createElement('li'),killer=document.createElement('span'),arrow=document.createElement('span'),victim=document.createElement('span');
      killer.className='feed-killer';killer.textContent=event.killerName;killer.title=event.killerName;
      arrow.className='feed-arrow';arrow.textContent='›';arrow.setAttribute('aria-label','がキル');
      victim.className='feed-victim';victim.textContent=event.victimName;victim.title=event.victimName;
      li.append(killer,arrow,victim);list.append(li);
    }
  }
  function resetSpectating(){
    observing=false;skipDeathId=undefined;followTarget=undefined;observedDeathId=undefined;
    element('killcam').hidden=true;element<HTMLButtonElement>('killcam-skip').disabled=false;
    element('battle-screen').classList.remove('spectating');
  }
  function updateSpectating(){
    const self=simulation.player,death=self.death;
    if(self.alive){
      if(observing){resetSpectating();controls.setEnabled(!chatEditing);damageKick=0;damageLabels.clear();nameLabels.clear();}
      return;
    }
    if(!observing){observing=true;controls.setEnabled(false);damageLabels.clear();nameLabels.clear();}
    element('battle-screen').classList.add('spectating');
    if(!death){element('killcam').hidden=true;return;}
    if(observedDeathId!==death.event.id){observedDeathId=death.event.id;skipDeathId=undefined;followTarget=undefined;element<HTMLButtonElement>('killcam-skip').disabled=false;}
    const killer=simulation.actors.find(a=>a.id===death.event.killerId);
    if(killer)followTarget=killer;
    element('killcam').hidden=false;
    element('killcam-name').textContent=death.event.killerName;
    element('killcam-countdown').textContent=skipDeathId===death.event.id?'RESPAWNING…':killer?'復活まで '+Math.max(0,Math.ceil(death.respawnAt-simulation.elapsed))+'秒':'観戦対象が退出 · 復活まで '+Math.max(0,Math.ceil(death.respawnAt-simulation.elapsed))+'秒';
  }
  element<HTMLButtonElement>('killcam-skip').addEventListener('click',()=>{
    if(!client||!observing||!simulation.actors.length||simulation.player.alive||!simulation.player.death)return;
    skipDeathId=simulation.player.death.event.id;
    element<HTMLButtonElement>('killcam-skip').disabled=true;
    client.send({...IDLE_INPUT,scoped:false,skipDeathId});
  });
  function renderRanking(kills:number){
    const key=JSON.stringify([ranking,kills,client?.member?.name]);if(key===rankingKey)return;rankingKey=key;
    const list=element('ranking-list');list.replaceChildren();
    for(const r of ranking){const li=document.createElement('li');if(r.self)li.className='self';const rank=document.createElement('span'),name=document.createElement('span'),score=document.createElement('strong');rank.textContent=String(r.rank);name.textContent=r.name;score.textContent=String(r.kills);li.append(rank,name,score);list.append(li);}
    element('ranking-own').textContent='YOU · '+(client?.member?.name??'')+'  '+kills;
  }
  let screen: Screen = 'start';
  let firstPerson=false;
  let selectedWeapon:WeaponType='assault';
  const weaponOrder:readonly WeaponType[]=['assault','pump','sniper','rocket'];
  const weaponSlots=[...document.querySelectorAll<HTMLButtonElement>('[data-weapon]')];
  const cooldownRings=weaponSlots.map(button=>{
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('aria-hidden','true');svg.classList.add('weapon-cooldown');
    const path=document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d','M50 5 H89 Q95 5 95 11 V89 Q95 95 89 95 H11 Q5 95 5 89 V11 Q5 5 11 5 H50');
    path.setAttribute('pathLength','100');path.setAttribute('stroke-dasharray','0 100');
    svg.append(path);button.append(svg);return {button,path};
  });
  function showWeaponCooldown(now:number){
    const state=client?client.snapshot?.fireCooldown:simulation.actors.length?simulation.fireCooldown(simulation.player.id):undefined;
    const waiting=!!state&&Number.isFinite(state.remaining)&&state.remaining>0&&Number.isFinite(state.duration)&&state.duration>0;
    // Interpolate at most one snapshot interval. Never show ready until the
    // authoritative cooldown is actually zero, even across a stalled socket.
    const elapsed=client?Math.max(0,Math.min(.05,(now-client.snapshotReceivedAt)/1000)):0;
    const remaining=waiting?Math.max(.001,state!.remaining-elapsed):0;
    const progress=waiting?Math.min(99.9,Math.max(0,100*(1-remaining/state!.duration))):0;
    for(const {button,path} of cooldownRings){
      button.classList.toggle('cooling',waiting);
      path.setAttribute('stroke-dasharray',progress.toFixed(1)+' 100');
    }
  }
  function selectWeapon(weapon:WeaponType){
    if(selectedWeapon!==weapon)controls.setScopeAllowed(weapon==='sniper');
    selectedWeapon=weapon;
    for(const button of weaponSlots)button.setAttribute('aria-pressed',String(button.dataset.weapon===weapon));
  }
  for(const button of weaponSlots){
    const weapon=button.dataset.weapon as WeaponType;
    button.querySelector('img')!.src=weaponIcons[weapon];
    // Non-primary touch pointers do not reliably synthesize a click while
    // another finger owns the joystick. Select immediately on pointerdown.
    let lastTouch=-Infinity;
    const choose=()=>{if(screen==='battle'&&!observing)selectWeapon(weapon);};
    button.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;
      event.preventDefault();event.stopPropagation();
      if(event.pointerType!=='mouse')lastTouch=performance.now();
      choose();
    });
    button.addEventListener('click',event=>{
      event.stopPropagation();
      if(event.detail!==0&&(performance.now()-lastTouch<750||event instanceof PointerEvent&&event.pointerType&&event.pointerType!=='mouse'))return;
      choose();
    });
  }
  document.addEventListener('keydown',e=>{
    if(screen!=='battle'||observing||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable]'))return;
    const weapon=({'Digit1':'assault','Digit2':'pump','Digit3':'sniper','Digit4':'rocket'} as const)[e.code as 'Digit1'|'Digit2'|'Digit3'|'Digit4'];
    if(weapon){e.preventDefault();selectWeapon(weapon);}
  });
  // Wheel events are handled immediately, including pointer-locked mouse
  // input. One step per vertical event, no animation gate or debounce.
  element('app').addEventListener('wheel',e=>{
    if(screen!=='battle'||observing||chatEditing||e.ctrlKey||e.metaKey||e.altKey||!Number.isFinite(e.deltaY)||e.deltaY===0||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
    if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable],#online-players,#arena-chat-form'))return;
    if(client&&!playersPanel.hidden)return;
    e.preventDefault();
    const index=weaponOrder.indexOf(selectedWeapon),step=e.deltaY>0?1:-1;
    selectWeapon(weaponOrder[(index+step+weaponOrder.length)%weaponOrder.length]);
  },{passive:false});
  const chatForm=element<HTMLFormElement>('arena-chat-form'),chatInput=element<HTMLInputElement>('chat-input');
  const chatLog=element('arena-chat-log'),chatStatus=element('chat-status');
  let chatEditing=false,chatComposing=false,chatHadMouseLock=false,chatKey='',chatStatusTimer:ReturnType<typeof setTimeout>|undefined;
  function renderChat(){
    const history=screen==='battle'?(client?.chat??[]):[];
    const key=JSON.stringify(history);if(key===chatKey)return;chatKey=key;
    chatLog.hidden=!history.length;fillChatList(chatLog,history);
  }
  function showChatStatus(message:string){
    chatStatus.textContent=message;chatStatus.hidden=false;
    if(chatStatusTimer!==undefined)clearTimeout(chatStatusTimer);
    chatStatusTimer=setTimeout(()=>{chatStatus.hidden=true;},2500);
  }
  function updateChatViewport(){
    const v=window.visualViewport;
    chatForm.style.setProperty('--keyboard-offset',chatEditing&&v?Math.max(0,innerHeight-v.height-v.offsetTop)+'px':'0px');
  }
  function closeChat(resumeMouse=false){
    const relock=resumeMouse&&chatHadMouseLock&&screen==='battle'&&!observing;
    chatInput.blur();chatEditing=false;chatComposing=false;chatHadMouseLock=false;chatForm.classList.remove('editing');updateChatViewport();
    if(relock)controls.requestMouseLock();
  }
  if(client){
    element('battle-screen').classList.add('chat-enabled');
    chatForm.hidden=false;
    client.onChat=renderChat;client.onChatError=showChatStatus;
    chatInput.addEventListener('focus',()=>{
      if(screen!=='battle')return;
      chatHadMouseLock=document.pointerLockElement===element('app');
      chatEditing=true;controls.setEnabled(false);chatForm.classList.add('editing');closePlayers();updateChatViewport();
    });
    chatInput.addEventListener('blur',()=>{
      chatEditing=false;chatComposing=false;chatHadMouseLock=false;chatForm.classList.remove('editing');updateChatViewport();
      controls.setEnabled(screen==='battle'&&!observing);
    });
    window.visualViewport?.addEventListener('resize',updateChatViewport);
    window.visualViewport?.addEventListener('scroll',updateChatViewport);
    element('chat-send').addEventListener('pointerdown',e=>{if(document.activeElement===chatInput)e.preventDefault();});
    chatForm.addEventListener('submit',e=>{
      e.preventDefault();if(screen!=='battle'||chatComposing)return;
      if(!chatInput.value.trim()){chatInput.focus();return;}
      if(client.sendChat(chatInput.value)){chatInput.value='';chatStatus.hidden=true;closeChat(true);}
      else showChatStatus('送信できません。少し間隔を空けてください');
    });
    chatInput.addEventListener('compositionstart',()=>{chatComposing=true;});
    chatInput.addEventListener('compositionend',()=>{chatComposing=false;});
    chatInput.addEventListener('keydown',e=>{
      e.stopPropagation();
      // IME confirmation is not a send; the next Enter submits.
      if(e.isComposing||chatComposing||e.keyCode===229)return;
      if(e.key==='Escape'){e.preventDefault();closeChat(true);}
      if(e.key==='Enter'){e.preventDefault();if(!e.repeat)chatForm.requestSubmit();}
    });
    document.addEventListener('keydown',e=>{
      if(e.code==='KeyT'&&!e.isComposing&&!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&screen==='battle'&&!chatEditing&&!(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable]'))){
        e.preventDefault();chatInput.focus({preventScroll:true});
      }
    });
  }
  const viewToggle=element<HTMLButtonElement>('view-toggle');
  // Apply on touch-down, like FIRE/SCOPE, rather than waiting for Safari's
  // synthesized click. The next normal render uses the existing predicted pose.
  // No network round trip, extra render, camera animation or simulation reset.
  function switchView(){
    if(screen!=='battle'||observing)return;
    firstPerson=!firstPerson;
    viewToggle.textContent=firstPerson?'FPS':'TPS';
    viewToggle.setAttribute('aria-pressed',String(firstPerson));
    viewToggle.setAttribute('aria-label',firstPerson?'三人称視点に切り替え':'一人称視点に切り替え');
    if(!playersPanel.hidden)closePlayers();
  }
  let touchViewAt=-Infinity;
  viewToggle.addEventListener('pointerdown',event=>{
    if(event.pointerType==='mouse'||event.button!==0)return;
    event.preventDefault();event.stopPropagation();
    touchViewAt=performance.now();
    switchView();
  });
  viewToggle.addEventListener('click',event=>{
    // A compatibility click from the same touch must not toggle twice.
    // Keyboard and real mouse activation still work.
    if(event.detail!==0&&performance.now()-touchViewAt<750)return;
    if(event instanceof PointerEvent&&event.pointerType&&event.pointerType!=='mouse')return;
    switchView();
  });
  let lastTime = performance.now();
  let hitUntil = 0;
  let damageUntil = 0;
  let oldHp = 100, oldShield = 0;
  const audio = new BattleAudio();
  let damageKick = 0, lastDamageEffect = -Infinity;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const viewPitch = () => Math.max(-0.85, Math.min(0.95, controls.pitch + (reducedMotion.matches ? 0 : Math.sin(damageKick * 19) * damageKick * 0.014)));
  const viewYaw = () => controls.yaw + (reducedMotion.matches ? 0 : Math.sin(damageKick * 31) * damageKick * 0.012);

  function setScreen(next: Screen) {
    screen = next;
    if(next!=='battle')for(const {button,path} of cooldownRings){button.classList.remove('cooling');path.setAttribute('stroke-dasharray','0 100');}
    closeChat();chatInput.value='';chatStatus.hidden=true;renderChat();
    closePlayers();
    presentation.reset();resetSpectating();renderKillFeed([]);
    damageLabels.clear();nameLabels.clear();
    for (const name of ['start', 'battle', 'result']) element(`${name}-screen`).hidden = next !== name;
    controls.setEnabled(next === 'battle');
    element('world').style.visibility=next==='start'?'hidden':'';
    syncLobbyPresence();
  }

  function start(event?: MouseEvent) {
    const desktopClick = !!event && (event as PointerEvent).pointerType !== 'touch' && matchMedia('(any-pointer: fine)').matches;
    if(client){
      if(desktopClick && client.member && !connecting) controls.requestMouseLock();
      void startOnline(); return;
    }
    audio.unlock();
    simulation = new Simulation();
    damageKick = 0;
    lastDamageEffect = -Infinity;
    document.querySelector('.health-panel')?.classList.remove('damage-shake');
    controls.reset();
    controls.pitch = -0.055;
    oldHp = 100; oldShield = 0;
    hitUntil = damageUntil = 0;
    element('hit').textContent = '';
    setScreen('battle');
    if (desktopClick) controls.requestMouseLock();
    renderer.render(simulation, controls.yaw, controls.pitch, 0,0,false,undefined,simulation.actors,simulation.elapsed,firstPerson);
    updateHud(performance.now());
    lastTime = performance.now();
  }

  function showResult() {
    const result = simulation.result;
    if (!result) return;
    setScreen('result');
    element('result-title').textContent = result.won ? 'VICTORY' : 'DEFEAT';
    element('result-title').style.color = result.won ? 'var(--acid)' : '#e9f2ed';
    element('result-jp').textContent = result.won ? '最後のひと玉。' : '次は、最後のひと玉へ。';
    element('rank').textContent = `#${result.rank}`;
    element('rematch').focus({ preventScroll: true });
  }

  async function startOnline() {
    if (!client?.member || connecting) return;
    connecting=true; audio.unlock(); controls.reset(); element<HTMLButtonElement>('start').disabled=true;
    element('login-message').textContent='接続中…';
    try{
      await client.connect();
      simulation=new Simulation(2831,true);
      lastSnapshot=-1;nextSend=0;oldHp=100;oldShield=0;damageKick=0;
      controls.pitch=-0.055;setScreen('battle');element('login-message').textContent='';
    }catch{controls.releaseMouseLock();element('login-message').textContent='接続できませんでした。ページを再読み込みしてからSTARTを押してください。';}
    finally{connecting=false;element<HTMLButtonElement>('start').disabled=!client.member;}
  }

  function home() {
    client?.close();
    simulation = new Simulation(2831,!!client);
    if(client){simulation.joinOnline();}
    controls.reset();
    setScreen('start');
  }

  function updateHud(now: number) {
    const player = simulation.player;
    element('alive').textContent = String(client ? simulation.actors.length : simulation.aliveCount);
    element('hp').textContent = String(Math.max(0, Math.ceil(player.hp)));
    element('shield').textContent = String(Math.ceil(player.shield));
    element('shield-fill').style.width = `${player.shield}%`;
    if (player.shield > oldShield) audio.play('pickup');
    element('health-fill').style.width = `${Math.max(0, player.hp)}%`;
    element('health-fill').style.background = player.hp < 30 ? '#f06458' : '#70d94b';
    element('fire').dataset.shotsFired = String(player.shotsFired);
    element('scope-mask').hidden = !controls.scoped;
    element('battle-screen').classList.toggle('scoped', controls.scoped);
    if(client){renderPlayers();renderRanking(player.kills);element('respawn-message').hidden=player.alive||!!player.death;}else{
    const remaining = Math.ceil(simulation.zoneNextIn);
    element('zone-time').textContent = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
    element('zone-label').textContent = simulation.safeRadius <= 0 ? '安全地帯 消失' : simulation.zoneShrinking ? '安全地帯 縮小中' : '安全地帯 縮小まで';
    }
    const outside = !client && Math.hypot(player.x, player.z) > simulation.safeRadius;
    element('zone-warning').hidden = !outside;
    let playedFire=false;
    for (const shot of simulation.shots) {
      if (shot.shooterId === player.id) {
        if(!playedFire){audio.play('fire');playedFire=true;}
        if (shot.hitId !== null) audio.play('hit');
      }
      if (shot.shooterId === player.id && shot.hitId !== null) {
        element('hit').textContent = shot.headshot ? 'HEADSHOT' : 'HIT';
        hitUntil = now + 260;
      }
    }
    if (player.hp < oldHp || player.shield < oldShield) {
      damageUntil = now + 180;
      const bulletHit = simulation.shots.some(shot => shot.hitId === player.id);
      if (bulletHit || now - lastDamageEffect > 450) {
        lastDamageEffect = now; damageKick = 1;
        const panel = document.querySelector<HTMLElement>('.health-panel');
        if (panel) { panel.classList.remove('damage-shake'); void panel.offsetWidth; panel.classList.add('damage-shake'); }
        audio.play('damage');
      }
    }
    if (now - lastDamageEffect > 260) document.querySelector('.health-panel')?.classList.remove('damage-shake');
    oldHp = player.hp; oldShield = player.shield;
    if (now > hitUntil) element('hit').textContent = '';
    element('damage-vignette').style.opacity = String(now < damageUntil ? 0.9 : outside ? 0.35 : 0);
  }

  if(client){
    const form=element<HTMLFormElement>('kgs-login'),startButton=element<HTMLButtonElement>('start');
    const cohort=element<HTMLSelectElement>('cohort'),attendance=element<HTMLSelectElement>('attendance');
    const numbers=()=>{attendance.replaceChildren(new Option('選択してください',''));const max=cohort.value==='202612'?42:40;for(let i=1;i<=max;i++)attendance.add(new Option(i+'番',String(i)));if(cohort.value==='202511')attendance.add(new Option('99番','99'));};
    cohort.addEventListener('change',numbers);numbers();
    element('legacy-zone').hidden=true;element('kill-ranking').hidden=false;
    const authUi=()=>{element('app').classList.remove('auth-pending');element('app').classList.toggle('auth-required',!client.member);form.hidden=!!client.member;startButton.hidden=!client.member;element('signed-in').hidden=!client.member;element('account-name').textContent=client.member?client.member.name:'';syncLobbyPresence();};
    startButton.hidden=true;
    void client.session().then(()=>{authUi();element('login-message').textContent=client.member?'':'KGSアカウントでログイン';}).catch(()=>{authUi();element('login-message').textContent='認証サーバーに接続できません。';});
    form.addEventListener('submit',async e=>{
      e.preventDefault();const btn=form.querySelector('button')!;btn.disabled=true;btn.textContent='認証中…';element('login-message').textContent='ログインしています…';
      const pin=element<HTMLInputElement>('pin');
      try{await client.login(cohort.value,Number(attendance.value),pin.value);element('login-message').textContent='';authUi();}
      catch{element('login-message').textContent='ログインできません。番号・PINを確認してください。';}
      finally{pin.value='';btn.disabled=false;btn.textContent='KGS LOGIN ↗';}
    });
    element('logout').addEventListener('click',async()=>{try{await client.logout();home();authUi();element('login-message').textContent='KGSアカウントでログイン';}catch{element('login-message').textContent='ログアウトに失敗しました。再試行してください。';}});
    element('leave-online').hidden=false;element('leave-online').addEventListener('click',()=>{home();authUi();});
    client.onDisconnect=()=>{if(screen==='battle'){home();authUi();element('login-message').textContent='接続が切れました。STARTで再接続してください。';}};
  }else{
    element('app').classList.remove('auth-pending');element('start').hidden=false;element('login-message').textContent='';
    element('player-label').textContent='ALIVE';element('online-label').textContent='SOLO / BOT';element('version').textContent='DEV';
  }
  element('start').addEventListener('click', start);
  element('rematch').addEventListener('click', start);
  element('back').addEventListener('click', home);
  document.addEventListener('visibilitychange', () => { lastTime = performance.now();if(!document.hidden)void refreshLobby(); });
  renderer.canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    controls.setEnabled(false);
    element('fatal').hidden = false;
    element('fatal').textContent = '3D表示が中断されました。ページを再読み込みしてください。';
  });

  function frame(now: number) {
    const dt = document.hidden ? 0 : Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    if (screen === 'battle') {
      // Update the camera before reading the centre ray: swipes affect this shot immediately.
      damageKick *= Math.exp(-12 * dt);
      if(!client&&simulation.actors.length) renderer.updateCamera(simulation, viewYaw(), viewPitch(), controls.scoped,undefined,firstPerson);
      if(client){
        const snap=client.snapshot;
        if(snap&&snap.seq!==lastSnapshot){lastSnapshot=snap.seq;simulation.actors=[...snap.actors].sort((a,b)=>Number(b.id===snap.self)-Number(a.id===snap.self)).map(a=>({...a,isPlayer:a.id===snap.self}));simulation.crystals=snap.crystals;simulation.elapsed=snap.elapsed;simulation.shots=snap.shots;presentation.accept(simulation.actors,snap.elapsed,client.snapshotReceivedAt);ranking=snap.ranking??[];renderKillFeed(snap.killFeed??[]);updateHud(now);}
        showWeaponCooldown(now);
        if(simulation.actors.length)updateSpectating();
        if(now>=nextSend){nextSend=now+50;client.send(observing?{...IDLE_INPUT,scoped:false,skipDeathId}:{moveX:controls.moveX,moveZ:controls.moveY,yaw:controls.yaw,pitch:viewPitch(),shoot:controls.firing,sprint:controls.sprint,sneak:controls.sneaking,jump:controls.consumeJump(),scoped:controls.scoped,firstPerson,weapon:selectedWeapon});}
        if(simulation.actors.length){
          const hits=client.drainHits();
          const visual=presentation.sample(simulation,simulation.player.id,now,dt,observing?{...IDLE_INPUT,yaw:simulation.player.yaw}:{...IDLE_INPUT,moveX:controls.moveX,moveZ:controls.moveY,yaw:controls.yaw,pitch:controls.pitch,sprint:controls.sprint,sneak:controls.sneaking});
          const self=visual.actors[0]??simulation.player;
          if(!observing)self.weapon=selectedWeapon;
          if(!observing){damageLabels.add(hits,self.id);radar.update(self,visual.actors,controls.yaw);}
          element('scope-mask').hidden=observing||!controls.scoped;element('battle-screen').classList.toggle('scoped',!observing&&controls.scoped);
          const target=observing?visual.actors.find(a=>a.id===followTarget?.id)??followTarget??self:undefined;
          renderer.render(simulation,target?.yaw??viewYaw(),target?-0.12:viewPitch(),dt,0,!observing&&controls.scoped,target,visual.actors,visual.elapsed,!observing&&firstPerson);
          if(!observing){nameLabels.update(visual.actors,self.id,controls.scoped||firstPerson,a=>renderer.projectName(simulation,a));damageLabels.update(dt,visual.actors,p=>renderer.projectHead(p));}
          simulation.shots=[];
        }
        requestAnimationFrame(frame);return;
      }
      const aim = renderer.getAim();
      const jump = dt > 0 && controls.consumeJump();
      const wasGrounded = simulation.isGrounded(simulation.player);
      simulation.update(dt, { moveX: controls.moveX, moveZ: controls.moveY, yaw: controls.yaw, pitch: controls.pitch,
        shoot: controls.firing, sprint: controls.sprint, sneak:controls.sneaking, jump, weapon:selectedWeapon,
        aimOrigin: aim.origin, aimDirection: aim.direction });
      if (jump && wasGrounded && simulation.player.vy > 0) audio.play('jump');
      updateHud(now);
      showWeaponCooldown(now);
      damageLabels.add(simulation.shots,simulation.player.id);
      radar.update(simulation.player,simulation.actors,controls.yaw);
      if (simulation.result) showResult();
      renderer.render(simulation, viewYaw(), viewPitch(), dt, 0, controls.scoped,undefined,simulation.actors,simulation.elapsed,firstPerson);
      if(screen==='battle')nameLabels.update(simulation.actors,simulation.player.id,controls.scoped||firstPerson,a=>renderer.projectName(simulation,a));
      damageLabels.update(dt,simulation.actors,p=>renderer.projectHead(p));
    } // Lobby uses static SVG artwork; no WebGL draws while waiting.
    requestAnimationFrame(frame);
  }
  home();
  requestAnimationFrame(frame);

  // Development-only seam for repeatable browser checks. Vite removes it from production.
  if (import.meta.env.DEV) {
    Object.assign(window, { __SABAGE__: { get simulation() { return simulation; }, controls, renderer, start, showResult, home } });
  }
}

try { boot(); } catch (error) {
  console.error(error);
  element('fatal').hidden = false;
  element('fatal').textContent = '3D表示を開始できませんでした。WebGL対応ブラウザでページを再読み込みしてください。';
}
