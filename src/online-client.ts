import { ARENA_MAP_VERSION, type Actor, type Crystal, type Shot, type PlayerInput, type KillEvent, type FireCooldown } from './simulation';
import {CHAT_INTERVAL,cleanChat,readChat,type ChatMessage} from './chat';
type Member={name:string};
export type RankingEntry={rank:number;name:string;kills:number;self:boolean};
type Snapshot={fireCooldown?:FireCooldown;killFeed?:KillEvent[];ranking:RankingEntry[];seq:number;self:number;actors:Actor[];crystals:Crystal[];shots:Shot[];elapsed:number};
export class OnlineClient{
  member:Member|null=null; snapshot:Snapshot|null=null; snapshotReceivedAt=0; onDisconnect:()=>void=()=>{};
  chat:ChatMessage[]=[];onChat:()=>void=()=>{};onChatError:(reason:string)=>void=()=>{};
  private lastChat=-Infinity;
  private ws:WebSocket|null=null;
  sendChat(value:string):boolean{
    const message=cleanChat(value),now=performance.now();
    if(!message||now-this.lastChat<CHAT_INTERVAL+100||this.ws?.readyState!==WebSocket.OPEN||this.ws.bufferedAmount>=32768)return false;
    this.ws.send(JSON.stringify({type:'chat',text:message}));this.lastChat=now;return true;
  }
  private pendingHits:Shot[]=[];
  private lastHitSeq=-1;
  drainHits():Shot[]{return this.pendingHits.splice(0);}
  private async request(path:string,body?:unknown){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
    try{
      const res=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:controller.signal});
      if(!res.ok)throw new Error('Authentication or connection failed');
      return await res.json();
    }finally{clearTimeout(timer);}
  }
  async session(){try{const r=await this.request('session');this.member=r.member;}catch{this.member=null;}}
  async presence():Promise<{names:string[];chat:ChatMessage[]}>{const r=await this.request('presence');if(!Array.isArray(r.names)||r.names.length>20||r.names.some((n:unknown)=>typeof n!=='string'||n.length>120))throw Error('Invalid presence');const chat=readChat(r.chat??[]);if(!chat)throw Error('Invalid chat');return {names:r.names,chat};}
  async login(cohortCode:string,attendanceNumber:number,accountPin:string){const r=await this.request('login',{cohortCode,attendanceNumber,accountPin});this.member=r.member;}
  async logout(){this.close();await this.request('logout',{});this.member=null;}
  connect():Promise<void>{
    this.close();this.snapshot=null;
    return new Promise((resolve,reject)=>{
      const url=new URL('/api/arena?map='+ARENA_MAP_VERSION,location.href);url.protocol=url.protocol==='https:'?'wss:':'ws:';
      const ws=new WebSocket(url);this.ws=ws;
      let ready=false;
      const timer=setTimeout(()=>{if(!ready){this.close();reject(new Error('timeout'));}},10000);
      ws.onmessage=e=>{if(this.ws!==ws)return;try{const snap=JSON.parse(e.data);if(snap.type==='chat'){const history=readChat(snap.messages);if(history){this.chat=history;this.onChat();}return;}if(snap.type==='chat-error'){this.onChatError(snap.reason==='rate'?'少し間隔を空けてください':'送信できませんでした');return;}if(snap.type!=='snapshot')return;this.snapshot=snap;this.snapshotReceivedAt=performance.now();if(snap.seq!==this.lastHitSeq){this.lastHitSeq=snap.seq;for(const shot of snap.shots??[]){if(shot.shooterId===snap.self&&shot.hitId!==null&&shot.damage>0)this.pendingHits.push(shot);}if(this.pendingHits.length>24)this.pendingHits.splice(0,this.pendingHits.length-24);}if(!ready){ready=true;clearTimeout(timer);resolve();}}catch{ws.close();}};
      ws.onclose=()=>{clearTimeout(timer);if(this.ws!==ws)return;this.ws=null;if(!ready)reject(new Error('closed'));else this.onDisconnect();};
      ws.onerror=()=>{if(!ready){clearTimeout(timer);reject(new Error('connection'));ws.close();}};
    });
  }
  send(input:PlayerInput&{scoped:boolean}){if(this.ws?.readyState===WebSocket.OPEN&&this.ws.bufferedAmount<32768)this.ws.send(JSON.stringify(input));}
  close(){const ws=this.ws;this.ws=null;this.snapshot=null;this.snapshotReceivedAt=0;this.pendingHits=[];this.lastHitSeq=-1;this.chat=[];this.lastChat=-Infinity;ws?.close();}
}
