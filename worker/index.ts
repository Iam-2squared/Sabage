import {playGate} from './play-gate.mjs'
import {DurableObject} from 'cloudflare:workers';
import {Simulation,IDLE_INPUT,ARENA_MAP_VERSION,validWeapon,type Actor,type PlayerInput} from '../src/simulation';
import {CHAT_LIMIT,CHAT_INTERVAL,cleanChat,type ChatMessage} from '../src/chat';
import {PlayAnalytics,type PlaySession} from './play-analytics';
type Input=PlayerInput&{scoped?:boolean};
type Member={id:string;name:string};
type RankRow={member:string;name:string;kills:number};
type Peer={ws:WebSocket;actor:Actor;member:Member;token:string;expires:number;last:number;lastMessage:number;lastChat:number;verifyAt:number;input:Input;analytics?:PlaySession};
type Env={ARENA:DurableObjectNamespace;ASSETS:Fetcher;KGS_IDENTITY:Fetcher;KGS_SABAGE_INTEGRATION_SECRET:string;ANALYTICS?:D1Database};
const KGS='https://kgs01.yosuke-gw.workers.dev/api/integrations/sabage/';
const cookieName='__Host-sabage_session';
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const json=(value:unknown,status=200,headers:Record<string,string>={})=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
function token(req:Request){const value=(req.headers.get('Cookie')??'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)??'';return tokenPattern.test(value)?value:'';}
async function kgs(env:Env,op:string,body:unknown){
  if(!env.KGS_SABAGE_INTEGRATION_SECRET)throw Error('unavailable');
  const request=new Request(KGS+op,{method:'POST',headers:{'Authorization':'Bearer '+env.KGS_SABAGE_INTEGRATION_SECRET,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'manual'});
  const r=await env.KGS_IDENTITY.fetch(request);
  if(!r.ok){console.warn('KGS identity status',r.status);throw Error('identity');}
  return await r.json() as {token?:string;member:Member;expiresAt:string};
}
function validMember(m:Member){return typeof m?.id==='string'&&m.id.length>0&&m.id.length<=128&&typeof m.name==='string'&&m.name.length<=120;}
function sessionCookie(t:string,age:number){return cookieName+'='+t+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;}
function inputValue(v:unknown,lo:number,hi:number){return typeof v==='number'&&Number.isFinite(v)?Math.max(lo,Math.min(hi,v)):0;}
export function sanitizeInput(v:any):Input{return{moveX:inputValue(v?.moveX,-1,1),moveZ:inputValue(v?.moveZ,-1,1),yaw:inputValue(v?.yaw,-Math.PI*2,Math.PI*2),pitch:inputValue(v?.pitch,-0.85,0.95),weapon:validWeapon(v?.weapon),shoot:v?.shoot===true,sprint:v?.sprint===true,sneak:v?.sneak===true,jump:v?.jump===true,scoped:validWeapon(v?.weapon)==='sniper'&&v?.scoped===true,firstPerson:v?.firstPerson===true,skipDeathId:Number.isSafeInteger(v?.skipDeathId)&&v.skipDeathId>0?v.skipDeathId:undefined};}
const gameWorker = {async fetch(req:Request,env:Env):Promise<Response>{
  const url=new URL(req.url),p=url.pathname;
  if(!p.startsWith('/api/'))return env.ASSETS.fetch(req);
  if(req.method==='POST'||p==='/api/arena'){if(req.headers.get('Origin')!==url.origin)return json({error:'forbidden'},403);}
  let stage='route';
  try{
    if(p==='/api/login'&&req.method==='POST'){
      if(!req.headers.get('Content-Type')?.includes('application/json'))return json({error:'invalid'},400);
      stage='read-login';const length=Number(req.headers.get('Content-Length')??0);if(length>1024)return json({error:'invalid'},413);
      const reader=req.body?.getReader();if(!reader)return json({error:'invalid'},400);
      let size=0,raw='';const decoder=new TextDecoder();
      try{for(;;){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>1024){await reader.cancel();return json({error:'invalid'},413);}raw+=decoder.decode(next.value,{stream:true});}raw+=decoder.decode();}
      finally{reader.releaseLock();}
      const b=JSON.parse(raw);if(!/^20\d{2}(?:0[1-9]|[1-9][0-9])$/.test(b.cohortCode)||!Number.isInteger(b.attendanceNumber)||b.attendanceNumber<1||b.attendanceNumber>99||typeof b.accountPin!=='string'||!/^\d{4}$/.test(b.accountPin))return json({error:'invalid'},400);
      stage='attempt-id';const attemptId=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
      stage='identity-login';const r=await kgs(env,'login',{cohortCode:b.cohortCode,attendanceNumber:b.attendanceNumber,accountPin:b.accountPin,attemptId});
      if(!r.token||!tokenPattern.test(r.token)||!validMember(r.member))return json({error:'identity'},401);
      stage='session-cookie';return json({member:{name:r.member.name}},200,{'Set-Cookie':sessionCookie(r.token,604800)});
    }
    const t=token(req);
    if(!t)return json({error:'login required'},401);
    if(p==='/api/logout'&&req.method==='POST'){await kgs(env,'logout',{token:t});return json({ok:true},200,{'Set-Cookie':sessionCookie('',0)});}
    if(p==='/api/session'&&req.method==='GET'){const r=await kgs(env,'verify',{token:t});if(!validMember(r.member))return json({error:'identity'},401);return json({member:{name:r.member.name}});}
    // Same authenticated audience as the in-game presence list; never exposes
    // account IDs, session tokens, positions, or offline KGS members.
    if(p==='/api/presence'&&req.method==='GET'){
      if(req.headers.get('Sec-Fetch-Site')==='cross-site')return json({error:'forbidden'},403);
      const r=await kgs(env,'verify',{token:t});
      if(!validMember(r.member)||!Number.isFinite(Date.parse(r.expiresAt))||Date.parse(r.expiresAt)<=Date.now())return json({error:'identity'},401);
      return env.ARENA.get(env.ARENA.idFromName('arena-v2')).fetch(new Request('https://arena.internal/presence'));
    }
    if(p==='/api/arena'&&req.headers.get('Upgrade')?.toLowerCase()==='websocket'){
      if(url.searchParams.get('map')!==ARENA_MAP_VERSION)return json({error:'reload required'},409);
      const r=await kgs(env,'verify',{token:t});if(!validMember(r.member)||!Number.isFinite(Date.parse(r.expiresAt))||Date.parse(r.expiresAt)<=Date.now())return json({error:'identity'},401);
      const stub=env.ARENA.get(env.ARENA.idFromName('arena-v2'));
      const headers=new Headers(req.headers);
      for(const name of ['Cookie','Authorization'])headers.delete(name);
      headers.set('x-member-id',r.member.id);headers.set('x-member-name',encodeURIComponent(r.member.name));headers.set('x-token',t);headers.set('x-expires',r.expiresAt);
      return stub.fetch(new Request('https://arena.internal/connect',{headers}));
    }
    return json({error:'not found'},404);
  }catch(error){console.warn('Sabage request failed:',stage,error instanceof Error?error.name:'UnknownError');return json({error:'authentication failed'},401);}
}};
export class Arena extends DurableObject<Env>{
  private sim=new Simulation(Date.now(),true);
  private peers=new Map<string,Peer>();
  private timer:ReturnType<typeof setInterval>|null=null;
  private lastTick=Date.now();private seq=0;
  private leaders:RankRow[]=[];
  private analytics:PlayAnalytics;
  private chat:ChatMessage[]=[];private chatId=0;
  private sendChat(p:Peer,packet:unknown){try{p.ws.send(JSON.stringify(packet));}catch{this.remove(p);}}
  private receiveChat(p:Peer,value:unknown,now:number){
    if(p.expires<=now)return;
    const message=cleanChat(value);
    if(!message||now-p.lastChat<CHAT_INTERVAL){this.sendChat(p,{type:'chat-error',reason:message?'rate':'invalid'});return;}
    p.lastChat=now;
    this.chat.push({id:++this.chatId,name:p.member.name,text:message});
    if(this.chat.length>CHAT_LIMIT)this.chat.splice(0,this.chat.length-CHAT_LIMIT);
    const packet={type:'chat',messages:this.chat};
    for(const peer of this.peers.values())if(peer.expires>now)this.sendChat(peer,packet);
  }
  private refreshRanking(){this.leaders=this.ctx.storage.sql.exec<RankRow>('SELECT t.member,n.name,t.kills FROM totals t JOIN player_names n ON t.member=n.member ORDER BY t.kills DESC,t.member ASC LIMIT 5').toArray();}
  private saveName(member:Member){this.ctx.storage.sql.exec('INSERT INTO player_names(member,name) VALUES(?,?) ON CONFLICT(member) DO UPDATE SET name=excluded.name',member.id,member.name);this.refreshRanking();}
  constructor(ctx:DurableObjectState,env:Env){super(ctx,env);ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS totals (member TEXT PRIMARY KEY, kills INTEGER NOT NULL)');ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS player_names (member TEXT PRIMARY KEY,name TEXT NOT NULL)');this.refreshRanking();this.analytics=new PlayAnalytics(ctx,env.ANALYTICS);}
  async fetch(req:Request):Promise<Response>{
    this.analytics.sync(Date.now());
    if(new URL(req.url).pathname==='/presence'&&req.method==='GET'){
      const now=Date.now();return json({names:[...this.peers.values()].filter(p=>p.expires>now&&p.ws.readyState===WebSocket.OPEN).map(p=>p.member.name),chat:this.chat});
    }
    if(new URL(req.url).pathname!=='/connect'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return json({error:'not found'},404);
    const member={id:req.headers.get('x-member-id')??'',name:decodeURIComponent(req.headers.get('x-member-name')??'')};
    const t=req.headers.get('x-token')??'',expires=Date.parse(req.headers.get('x-expires')??'');
    if(!validMember(member)||!tokenPattern.test(t)||!Number.isFinite(expires)||expires<=Date.now())return json({error:'identity'},401);
    const old=this.peers.get(member.id);if(old)this.remove(old,4001);
    if(this.peers.size>=20)return json({error:'arena full'},503);
    const rows=this.ctx.storage.sql.exec<{kills:number}>('SELECT kills FROM totals WHERE member=?',member.id).toArray();
    this.ctx.storage.sql.exec('INSERT OR IGNORE INTO totals(member,kills) VALUES(?,0)',member.id);
    this.saveName(member);
    const actor=this.sim.joinOnline(rows[0]?.kills??0);
    actor.displayName=member.name;
    const pair=new WebSocketPair(),client=pair[0],ws=pair[1];ws.accept();
    const now=Date.now(),peer:Peer={ws,actor,member,token:t,expires,last:now,lastMessage:0,lastChat:-Infinity,verifyAt:now+120000,input:{...IDLE_INPUT}};
    this.peers.set(member.id,peer);
    peer.analytics=this.analytics.start(member.id,now,this.peers.size);
    ws.addEventListener('message',event=>{
      if(this.peers.get(member.id)!==peer)return;
      const now=Date.now();
      if(typeof event.data!=='string'||event.data.length>1024){this.remove(peer,1008);return;}
      try{
        const message=JSON.parse(event.data);
        if(message?.type==='chat'){this.receiveChat(peer,message.text,now);return;}
        if(now-peer.lastMessage<25)return;peer.lastMessage=now;
        const next=sanitizeInput(message);next.jump=next.jump||peer.input.jump;peer.input=next;peer.last=now;
      }catch{this.remove(peer,1008);}
    });
    ws.addEventListener('close',()=>this.remove(peer));ws.addEventListener('error',()=>this.remove(peer));
    if(!this.timer){this.lastTick=now;this.timer=setInterval(()=>this.tick(),50);}
    this.broadcast(peer,[]);
    if(this.chat.length)this.sendChat(peer,{type:'chat',messages:this.chat});
    return new Response(null,{status:101,webSocket:client} as ResponseInit);
  }
  private remove(p:Peer,code=1000){if(this.peers.get(p.member.id)!==p)return;this.peers.delete(p.member.id);this.analytics.checkpoint(p.analytics,Math.min(p.last,p.expires),Date.now(),true);this.sim.leaveOnline(p.actor.id);try{p.ws.close(code);}catch{}if(!this.peers.size){this.chat=[];if(this.timer){clearInterval(this.timer);this.timer=null;}}}
  private async recheck(p:Peer){try{const r=await kgs(this.env,'verify',{token:p.token});if(r.member.id!==p.member.id||!validMember(r.member)||!Number.isFinite(Date.parse(r.expiresAt))||Date.parse(r.expiresAt)<=Date.now())throw Error('expired');if(p.member.name!==r.member.name)this.saveName(r.member);p.member=r.member;p.actor.displayName=r.member.name;p.expires=Date.parse(r.expiresAt);}catch{this.remove(p,4003);}}
  private snapshotBody(shots:unknown[]){
    return JSON.stringify({type:'snapshot',seq:this.seq,actors:this.sim.actors,crystals:this.sim.crystals,elapsed:this.sim.elapsed,killFeed:this.sim.killFeed,shots}).slice(0,-1);
  }
  private broadcast(p:Peer,shots:unknown[],shared?:string){
    try{
      const body=shared??this.snapshotBody(shots);
      const ranking=JSON.stringify(this.leaders.map((r,i)=>({rank:i+1,name:r.name,kills:r.kills,self:r.member===p.member.id})));
      const cooldown=JSON.stringify(this.sim.fireCooldown(p.actor.id));
      p.ws.send(body+',"self":'+p.actor.id+',"ranking":'+ranking+',"fireCooldown":'+cooldown+'}');
    }catch{this.remove(p);}
  }
  private tick(){
    const now=Date.now(),dt=Math.min(0.1,(now-this.lastTick)/1000);this.lastTick=now;if(dt<=0)return;
    const inputs=new Map<number,Input>(),previous=new Map<number,number>();
    for(const p of this.peers.values()){
      if(now-p.last>15000||p.expires<=now){this.remove(p,4003);continue;}
      this.analytics.checkpoint(p.analytics,Math.min(p.last,p.expires),now);
      if(now>=p.verifyAt){p.verifyAt=now+120000;void this.recheck(p);}
      inputs.set(p.actor.id,now-p.last>350?{...IDLE_INPUT,yaw:p.actor.yaw}:p.input);previous.set(p.actor.id,p.actor.kills);
    }
    this.analytics.sync(now);
    if(!this.peers.size)return;
    this.sim.stepOnline(dt,inputs);this.seq++;
    let changed=false;
    for(const p of this.peers.values()){
      p.input.jump=false;
      if(p.actor.kills!==(previous.get(p.actor.id)??p.actor.kills)){
        this.ctx.storage.sql.exec('INSERT INTO totals(member,kills) VALUES(?,?) ON CONFLICT(member) DO UPDATE SET kills=excluded.kills',p.member.id,p.actor.kills);changed=true;
      }
    }
    if(changed)this.refreshRanking();
    const body=this.snapshotBody(this.sim.shots);
    for(const p of this.peers.values())this.broadcast(p,this.sim.shots,body);
  }
}
export default {fetch(req:Request,env:Env){return playGate(req,env,()=>gameWorker.fetch(req,env))}}
