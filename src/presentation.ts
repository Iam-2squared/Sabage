import {Simulation, type Actor, type PlayerInput} from './simulation';

type Frame={elapsed:number;receivedAt:number;actors:Map<number,Actor>};
const DELAY=.1, MAX_LEAD=.12, STALE=.22;
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const separation=(a:Actor,b:Actor)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const angle=(a:number,b:number,t:number)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;
const pose=(latest:Actor,a:Actor,b:Actor,t:number):Actor=>({...latest,x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),z:mix(a.z,b.z,t),yaw:angle(a.yaw,b.yaw,t),vy:mix(a.vy,b.vy,t),jumpSerial:(t>=1?b:a).jumpSerial,landSerial:(t>=1?b:a).landSerial});

/** The server stays authoritative. This buffer is exclusively for drawing:
 * remote actors interpolate at display cadence, self predicts against the same
 * collision map, and short corrections absorb network/tick jitter. */
export class OnlinePresentation {
  private frames:Frame[]=[];
  private clock:number|null=null;
  private selfPose:Actor|null=null;
  private lastSelf:Actor|null=null;
  reset(){this.frames=[];this.clock=null;this.selfPose=null;this.lastSelf=null;}
  accept(actors:readonly Actor[],elapsed:number,receivedAt:number){
    if(!Number.isFinite(elapsed)||!Number.isFinite(receivedAt))return;
    const previous=this.frames.at(-1);
    if(previous&&elapsed<=previous.elapsed){
      if(elapsed===previous.elapsed)return;
      this.reset();
    }else if(previous&&elapsed-previous.elapsed>.5){this.reset();}
    this.frames.push({elapsed,receivedAt,actors:new Map(actors.map(a=>[a.id,{...a}]))});
    if(this.frames.length>12)this.frames.shift();
  }
  sample(sim:Simulation,self:number,now:number,dt:number,input:PlayerInput):{actors:Actor[];elapsed:number}{
    const latest=this.frames.at(-1);
    if(!latest)return {actors:sim.actors,elapsed:sim.elapsed};
    dt=Math.max(0,Math.min(.05,dt));
    const age=Math.max(0,(now-latest.receivedAt)/1000);
    const desired=latest.elapsed+Math.min(age,DELAY)-DELAY;
    if(this.clock===null||this.clock<desired-.4||this.clock>latest.elapsed)this.clock=desired;
    else this.clock=Math.min(latest.elapsed,this.clock+dt*Math.max(.85,Math.min(1.15,1+(desired-this.clock)*4)));
    while(this.frames.length>2&&this.frames[1].elapsed<=this.clock)this.frames.shift();
    let a=this.frames[0],b=this.frames[0];
    for(const f of this.frames){b=f;if(f.elapsed>=this.clock)break;a=f;}
    const t=b.elapsed>a.elapsed?Math.max(0,Math.min(1,(this.clock-a.elapsed)/(b.elapsed-a.elapsed))):1;
    const actors:Actor[]=[];
    for(const current of latest.actors.values()){
      if(current.id===self){
        const discontinuity=!this.lastSelf||this.lastSelf.id!==self||this.lastSelf.alive!==current.alive||separation(this.lastSelf,current)>3;
        const target={...current};
        const fresh=age<=STALE;
        const movement={...input,jump:false,shoot:false};
        // Only a short, collision-checked visual lead. A stalled connection
        // cannot make the local player run indefinitely or award any hit.
        if(current.alive&&fresh)sim.advanceOnlineMotion(target,Math.min(MAX_LEAD,.025+age),movement);
        if(discontinuity||!this.selfPose||!current.alive||separation(this.selfPose,target)>2.5){
          this.selfPose={...current};
        }else{
          const p=this.selfPose;
          if(fresh)sim.advanceOnlineMotion(p,dt,movement);
          const k=1-Math.exp(-16*dt);
          sim.move(p,(target.x-p.x)*k,(target.z-p.z)*k,false);
          // Vertical prediction follows server velocity; never award a local jump.
          p.y=mix(p.y,target.y,k);p.vy=target.vy;
          const floor=sim.supportHeight({...p,y:Math.max(p.y,target.y)});
          p.y=Math.max(p.y,floor);
        }
        const p=this.selfPose;
        const rendered={...current,sneaking:fresh?target.sneaking:current.sneaking,x:p.x,y:p.y,z:p.z,vy:p.vy,yaw:current.alive?input.yaw:current.yaw};
        this.lastSelf=current;actors.unshift(rendered);
      }else{
        const before=a.actors.get(current.id),after=b.actors.get(current.id);
        // Death and respawn are immediate, never interpolate across a teleport.
        actors.push(!before||!after||before.alive!==current.alive||after.alive!==current.alive||separation(before,after)>3||separation(after,current)>3?{...current}:pose(current,before,after,t));
      }
    }
    return {actors,elapsed:latest.elapsed+Math.min(age,MAX_LEAD)};
  }
}
