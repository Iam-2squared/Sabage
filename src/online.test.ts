import {describe,it,expect} from 'vitest';
import {Simulation,IDLE_INPUT} from './simulation';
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
