import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pathJoin } from 'node:path';
const runtime=mkdtempSync(pathJoin(tmpdir(),'sabage-mf-'));
execFileSync('npm',['install','--prefix',runtime,'--no-save','--package-lock=false','miniflare@4.20260730.0'],{stdio:'inherit'});
const {Miniflare,Response}=createRequire(pathJoin(runtime,'package.json'))('miniflare');
import { setTimeout as delay } from 'node:timers/promises';
import { randomBytes } from 'node:crypto';
const origin='https://sabage.example.test',secret=randomBytes(32).toString('hex');
const passes=[1,2].map(n=>['gp1_'+randomBytes(30).toString('base64url').slice(0,39),{id:'synthetic-'+n,name:'Test '+n}]);
const mockCode=`
const sessions=new Map(${JSON.stringify(passes)});
export default {async fetch(req,env){
  if(req.headers.get('Authorization')!=='Bearer '+env.SECRET)return new Response('forbidden',{status:404});
  const op=new URL(req.url).pathname.split('/').at(-1),body=await req.json();
  if(op==='logout'){sessions.delete(body.token);return Response.json({ok:true});}
  const member=sessions.get(body.token);
  return member?Response.json({member,expiresAt:new Date(Date.now()+60000).toISOString()}):new Response('expired',{status:401});
}};
`;
const mf=new Miniflare({workers:[
  {name:'sabage',modules:true,scriptPath:'.cloudflare/output/v1/workers/default/bundle/index.js',
  compatibilityDate:'2026-07-30',durableObjects:{ARENA:{className:'Arena',useSQLite:true}},
  d1Databases:{ANALYTICS:'sabage-analytics-local'},
  bindings:{KGS_SABAGE_INTEGRATION_SECRET:secret,SABAGE_SYNTHETIC_TEST:'1'},
  serviceBindings:{ASSETS:'kgs-mock',KGS_IDENTITY:'kgs-mock'}},
  {name:'kgs-mock',modules:true,script:mockCode,compatibilityDate:'2026-07-30',bindings:{SECRET:secret}}
]});
const dispatch=(p,opts={})=>mf.dispatchFetch(origin+p,opts);
const headers={Origin:origin,'Content-Type':'application/json'};
const clients=[];
async function login(n){
  const token=passes[n-1][0];
  const r=await dispatch('/api/kgs-play',{method:'POST',redirect:'manual',headers:{Origin:'https://kgs01.yosuke-gw.workers.dev','Content-Type':'application/x-www-form-urlencoded'},body:'token='+token});
  assert.equal(r.status,303);
  const cookie=r.headers.get('Set-Cookie');
  assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Lax/);assert.match(cookie,/Secure/);
  const session=cookie.split(';')[0];
  assert.deepEqual(await (await dispatch('/api/session',{headers:{Cookie:session}})).json(),{member:{name:'Test '+n}});
  return session;
}
async function join(cookie){
  const r=await dispatch('/api/arena?map=25',{headers:{Origin:origin,Upgrade:'websocket',Cookie:cookie}});
  assert.equal(r.status,101);
  const ws=r.webSocket;assert.ok(ws);const c={ws,snap:null,chat:[],errors:[]};clients.push(c);
  ws.accept();ws.addEventListener('message',e=>{const packet=JSON.parse(e.data);if(packet.type==='snapshot')c.snap=packet;else if(packet.type==='chat')c.chat=packet.messages;else if(packet.type==='chat-error')c.errors.push(packet.reason);});return c;
}
async function until(check,label){
  const start=Date.now();while(Date.now()-start<8000){if(check())return;await delay(25);}
  throw Error('Timeout: '+label);
}
const idle={moveX:0,moveZ:0,yaw:0,pitch:0,shoot:false,sprint:false,jump:false,scoped:true,firstPerson:true};
try{
  const db=await mf.getD1Database('ANALYTICS','sabage');
  const schema=readFileSync('analytics/schema.sql','utf8').split(';').map(s=>s.trim()).filter(Boolean);
  await db.batch(schema.map(s=>db.prepare(s)));
  const stats=()=>db.prepare('SELECT * FROM analytics_summary').first();
  const waitStats=async(check,label)=>{
    const start=Date.now();while(Date.now()-start<8000){const s=await stats();if(check(s))return s;await delay(100);}
    throw Error('Analytics timeout: '+label+' '+JSON.stringify(await stats()));
  };
  assert.equal((await stats()).recorded_sessions,0);
  assert.equal((await dispatch('/api/session')).status,401);
  assert.equal((await dispatch('/api/presence')).status,401);
  assert.equal((await dispatch('/api/arena?map=25',{headers:{Origin:origin,Upgrade:'websocket'}})).status,401);
  assert.equal((await dispatch('/api/kgs-play',{method:'POST',headers:{Origin:'https://other.test','Content-Type':'application/x-www-form-urlencoded'},body:'token='+passes[0][0]})).status,403);
  assert.equal((await dispatch('/api/login',{method:'POST',headers,body:'{}'})).status,401);
  assert.equal((await dispatch('/api/session',{headers:{Cookie:'__Host-sabage_session='+'A'.repeat(43)}})).status,401);
  const clock=await (await dispatch('/api/kgs-play/clock.js')).text();
  assert(!clock.includes('__name('));assert.match(clock,/location\.replace/);
  const c1=await login(1),c2=await login(2);
  assert.equal((await dispatch('/api/session',{headers:{Cookie:c1}})).status,200);
  assert.equal((await dispatch('/api/arena?map=20',{headers:{Origin:origin,Upgrade:'websocket',Cookie:c1}})).status,409);
  assert.deepEqual(await (await dispatch('/api/presence',{headers:{Cookie:c1}})).json(),{names:[],chat:[]});
  assert.equal((await stats()).recorded_sessions,0,'lobby visits do not count');
  const a=await join(c1),b=await join(c2);
  await until(()=>a.snap?.actors.length===2&&b.snap?.actors.length===2,'shared presence');
  const presence=await dispatch('/api/presence',{headers:{Cookie:c1}});assert.equal(presence.status,200);assert.equal(presence.headers.get('Cache-Control'),'no-store');assert.deepEqual((await presence.json()).names.sort(),['Test 1','Test 2']);
  assert.equal((await dispatch('/api/presence',{headers:{Cookie:c1,'Sec-Fetch-Site':'cross-site'}})).status,403);
  await waitStats(s=>s.recorded_sessions===2&&s.lifetime_unique_players===2&&s.peak_concurrent_players===2,'two players');
  assert.notEqual(a.snap.self,b.snap.self);
  assert.ok(Number.isFinite(a.snap.fireCooldown.remaining));assert.ok(Number.isFinite(a.snap.fireCooldown.duration));
  assert.deepEqual(a.snap.killFeed,[]);assert.deepEqual(b.snap.killFeed,[]);
  for(const c of [a,b]){assert.equal(c.snap.actors.find(x=>x.id===a.snap.self).displayName,'Test 1');assert.equal(c.snap.actors.find(x=>x.id===b.snap.self).displayName,'Test 2');}
  assert.deepEqual(a.snap.ranking.map(r=>[r.name,r.kills]),[['Test 1',0],['Test 2',0]]);
  assert.equal(a.snap.ranking.filter(r=>r.self).length,1);
  assert.equal(a.snap.ranking.find(r=>r.self).name,'Test 1');
  assert.equal(b.snap.ranking.find(r=>r.self).name,'Test 2');
  assert.ok(a.snap.ranking.every(r=>!('member' in r)));
  // Chat shares the authenticated socket but does not replace movement input.
  a.ws.send(JSON.stringify({type:'chat',text:'こんにちは <b>',name:'forged'}));
  await until(()=>b.chat.length===1&&a.chat.length===1,'chat broadcast');
  assert.equal(b.chat[0].name,'Test 1');assert.equal(b.chat[0].text,'こんにちは <b>');
  const lobby=await (await dispatch('/api/presence',{headers:{Cookie:c1}})).json();assert.deepEqual(lobby.chat,b.chat);assert.equal(lobby.names.length,2);
  assert.equal((await dispatch('/api/presence')).status,401);
  a.ws.send(JSON.stringify({type:'chat',text:'spam'}));
  await until(()=>a.errors.includes('rate'),'rate limit');
  b.ws.send(JSON.stringify({type:'chat',text:'a'.repeat(121)}));
  await until(()=>b.errors.includes('invalid'),'length validation');
  for(let i=0;i<4;i++){
    await delay(1250);
    a.ws.send(JSON.stringify(idle));b.ws.send(JSON.stringify(idle));
    b.ws.send(JSON.stringify({type:'chat',text:'msg '+i}));
    await until(()=>a.chat.at(-1)?.text==='msg '+i,'ordered chat');
  }
  assert.deepEqual(a.chat.map(m=>m.text),['msg 0','msg 1','msg 2','msg 3']);
  assert.deepEqual((await (await dispatch('/api/presence',{headers:{Cookie:c2}})).json()).chat,a.chat);
  const self=()=>a.snap.actors.find(x=>x.id===a.snap.self);
  const before=self().shotsFired;
  const fire=()=>a.ws.send(JSON.stringify({...idle,shoot:true,hp:999,shield:999,kills:999,x:999,z:999,displayName:'forged'}));
  fire();const firing=setInterval(fire,100);
  try{await until(()=>self().shotsFired>before,'server shot');}finally{clearInterval(firing);}
  assert.equal(a.snap.fireCooldown.duration,.17);assert.ok(a.snap.fireCooldown.remaining>0);
  assert.equal(self().displayName,'Test 1');
  assert.equal(self().hp,100);assert.notEqual(self().kills,999);assert.ok(Math.max(Math.abs(self().x),Math.abs(self().z))<86);
  await until(()=>b.snap.actors.find(x=>x.id===a.snap.self)?.shotsFired>before,'remote shot replication');
  a.ws.send(JSON.stringify(idle));b.ws.close();
  await until(()=>a.snap.actors.length===1,'disconnect count');
  assert.deepEqual(await (await dispatch('/api/presence',{headers:{Cookie:c1}})).json(),{names:['Test 1'],chat:a.chat});
  assert.equal(a.snap.ranking.length,2,'offline users retain ranking');
  a.ws.close();
  const again=await join(c1);await until(()=>again.snap?.actors.length===1,'reconnect');
  assert.equal(again.snap.actors[0].kills,0);
  assert.equal(again.snap.ranking.length,2);
  await waitStats(s=>s.recorded_sessions===3&&s.lifetime_unique_players===2&&s.today_unique_players===2&&s.repeat_player_percent===50,'dedup reconnect');
  again.ws.close();
  await waitStats(s=>s.total_play_hours>0,'duration');
  const rows=(await db.prepare('SELECT * FROM play_sessions').all()).results;
  assert.equal(new Set(rows.map(r=>r.player_key)).size,2);
  assert.ok(rows.every(r=>!r.player_key.includes('synthetic')&&r.ended_ms>=r.started_ms));
  assert.ok((await db.prepare('SELECT * FROM analytics_daily ORDER BY date_jst DESC LIMIT 1').first()).unique_players===2);
  const logout=await dispatch('/api/logout',{method:'POST',headers:{...headers,Cookie:c1},body:'{}'});assert.equal(logout.status,200);
  assert.equal((await dispatch('/api/session',{headers:{Cookie:c1}})).status,401);
  assert.equal((await dispatch('/api/arena?map=25',{headers:{Origin:origin,Upgrade:'websocket',Cookie:c1}})).status,401);
  console.log('PASS: real local Worker + SQLite Durable Object + two WebSocket clients; authentication, shared presence, shooting, spoof rejection, disconnect, reconnect, logout.');
}finally{for(const c of clients)try{c.ws.close();}catch{}await mf.dispose();rmSync(runtime,{recursive:true,force:true});}
