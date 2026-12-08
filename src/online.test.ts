import {describe,it,expect} from 'vitest';
import {Simulation,IDLE_INPUT,circleTouchesObstacle,rayObstacle} from './simulation';
describe('continuous online arena',()=>{
  it('joins only real players, never shrinks or ends, respawns and preserves kills',()=>{
    const s=new Simulation(4,true);expect(s.actors).toHaveLength(0);
    const a=s.joinOnline(7),b=s.joinOnline();s.obstacles=[];s.crystals=[];
    a.x=0;a.z=0;b.x=0;b.z=-5;b.hp=26;
    s.stepOnline(0.1,new Map([[a.id,{...IDLE_INPUT,shoot:true,scoped:true}]]));
    for(let i=0;i<6;i++)s.stepOnline(0.1,new Map([[a.id,{...IDLE_INPUT,shoot:true,scoped:true}]]));
    expect(a.kills).toBe(8);expect(b.alive).toBe(false);expect(s.result).toBeNull();
    for(let i=0;i<20;i++)s.stepOnline(0.1,new Map());
    expect(b.alive).toBe(true);expect(b.hp).toBe(100);expect(b.shield).toBe(0);
    expect(Math.hypot(b.x,b.z+5)).toBeGreaterThan(1);
    for(let i=0;i<1900;i++)s.stepOnline(0.1,new Map());
    expect(s.safeRadius).toBe(64);expect(s.result).toBeNull();expect(a.kills).toBe(8);
    s.leaveOnline(a.id);expect(s.actors).toHaveLength(1);
  });
});

describe('expanded arena',()=>{
  it('uses the same 96 obstacles on every online client and server and keeps spawns clear',()=>{
    const a=new Simulation(1,true),b=new Simulation(2,true);
    expect(a.obstacles).toHaveLength(96);expect(a.obstacles).toEqual(b.obstacles);
    expect(Math.max(...a.obstacles.map(o=>o.height))).toBe(5);
    for(let i=0;i<20;i++){const p=a.joinOnline();expect(a.obstacles.some(o=>circleTouchesObstacle(p.x,p.z,.63,o))).toBe(false);}
    expect(a.crystals.every(c=>a.obstacles.every(o=>!circleTouchesObstacle(c.x,c.z,.9,o)))).toBe(true);
  });
  it('walks up a low step then jumps to a higher floor; solid cover stops rays',()=>{
    const sim=new Simulation(1,true),p=sim.joinOnline();
    sim.obstacles=[{x:0,z:-2,width:3,depth:2,height:.75},{x:0,z:-4,width:3,depth:2,height:2.1}];
    p.x=0;p.z=0;sim.crystals=[];
    for(let i=0;i<3;i++)sim.stepOnline(.1,new Map([[p.id,{...IDLE_INPUT,moveZ:1}]]));
    expect(p.y).toBeCloseTo(.75);
    for(let i=0;i<7;i++)sim.stepOnline(.1,new Map([[p.id,{...IDLE_INPUT,moveZ:1,jump:i===0}]]));
    expect(p.y).toBeCloseTo(2.1);
    expect(rayObstacle({x:0,y:1.7,z:0},{x:0,y:0,z:-1},sim.obstacles[1])).toBe(3);
  });
});
