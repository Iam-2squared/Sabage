import {describe,it,expect} from 'vitest';
import {Simulation,IDLE_INPUT,circleTouchesObstacle} from './simulation';
import {OnlinePresentation} from './presentation';
const sprint={...IDLE_INPUT,moveZ:1,sprint:true};
function setup(){
  const s=new Simulation(1,true),a=s.joinOnline(),b=s.joinOnline();
  s.obstacles=[];s.crystals=[];a.x=a.y=a.z=0;b.x=4;b.y=0;b.z=0;
  return {s,a,b,p:new OnlinePresentation()};
}
describe('display-rate online movement',()=>{
  it('updates self and remote between 20Hz snapshots without modifying authoritative actors',()=>{
    const {s,a,b,p}=setup();p.accept(s.actors,0,0);
    const first=p.sample(s,a.id,0,0,sprint);
    expect(first.actors[0].z).toBe(0);
    let previous=first.actors[0].z,remotePrevious=0,remoteSteps=0;
    for(let i=1;i<=120;i++){
      const now=i*1000/60;
      if(i%3===0){s.stepOnline(.05,new Map([[a.id,sprint],[b.id,sprint]]));p.accept(s.actors,s.elapsed,now);}
      const authority=a.z,v=p.sample(s,a.id,now,1/60,sprint);
      expect(a.z).toBe(authority);
      expect(Math.abs(v.actors[0].z-previous)).toBeLessThan(.35);
      expect(v.actors[0].z).toBeLessThan(previous);
      if(i>12&&i%3!==0&&Math.abs(v.actors[1].z-remotePrevious)>.01)remoteSteps++;
      previous=v.actors[0].z;remotePrevious=v.actors[1].z;
    }
    expect(remoteSteps).toBeGreaterThan(50);
    expect(Math.abs(previous-a.z)).toBeLessThan(1);
  });
  it('predicts only against the real collision map and stops leading when packets stall',()=>{
    const {s,a,p}=setup();s.obstacles=[{x:0,z:-2,width:6,depth:1,height:4}];
    p.accept(s.actors,0,0);
    for(let i=0;i<60;i++){
      const now=i*1000/60;
      if(i>0&&i<20&&i%3===0){s.stepOnline(.05,new Map([[a.id,sprint]]));p.accept(s.actors,s.elapsed,now);}
      const v=p.sample(s,a.id,now,1/60,sprint).actors[0];
      expect(circleTouchesObstacle(v.x,v.z,.63,s.obstacles[0])).toBe(false);
      if(i>45)expect(Math.abs(v.z-a.z)).toBeLessThan(.05);
    }
  });
  it('death and respawn snap immediately rather than sliding across the arena',()=>{
    const {s,a,b,p}=setup();p.accept(s.actors,0,0);p.sample(s,a.id,0,0,sprint);
    a.alive=false;b.alive=false;p.accept(s.actors,.05,50);
    expect(p.sample(s,a.id,50,1/60,sprint).actors.every(x=>!x.alive)).toBe(true);
    a.alive=true;a.x=72;b.alive=true;b.x=-60;p.accept(s.actors,.1,100);
    const v=p.sample(s,a.id,100,1/60,sprint);
    expect(v.actors[0].x).toBe(72);expect(v.actors[1].x).toBe(-60);
    p.reset();expect(p.sample(s,a.id,100,0,sprint).actors).toBe(s.actors);
  });
  it('interpolates rotation along the short path across the angular seam',()=>{
    const {s,a,b,p}=setup();b.yaw=Math.PI-.1;p.accept(s.actors,0,0);
    b.yaw=-Math.PI+.1;p.accept(s.actors,.05,50);
    b.yaw=-Math.PI+.2;p.accept(s.actors,.1,100);
    p.sample(s,a.id,100,0,IDLE_INPUT);
    const v=p.sample(s,a.id,125,.025,IDLE_INPUT);
    expect(Math.abs(v.actors[1].yaw)).toBeGreaterThan(3);
  });
});
