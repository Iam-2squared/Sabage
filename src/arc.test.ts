import {describe,it,expect} from 'vitest';
import {arcPoint,arcIntervals,arcSphere,groundDistance} from './arc';
import {direction,Simulation} from './simulation';
describe('shallow game arc',()=>{
  it('drops only slightly with distance and has a natural ground intersection',()=>{
    const o={x:0,y:1.72,z:0},r=direction(0);
    expect(arcPoint(o,r,50).y).toBeCloseTo(1.6575);
    expect(arcPoint(o,r,100).y).toBeCloseTo(1.47);
    expect(arcPoint(o,r,200).y).toBeCloseTo(.72);
    expect(groundDistance(o,r)).toBeGreaterThan(240);
    expect(arcPoint(o,r,groundDistance(o,r)).y).toBeCloseTo(0);
  });
  it('intersects a wall on the falling path and does not pass through its roof',()=>{
    const o={x:0,y:1.72,z:0},r=direction(0);
    expect(arcIntervals(o,r,{min:{x:-1,y:0,z:-151},max:{x:1,y:1.3,z:-149}},300)[0][0]).toBe(149);
    expect(arcIntervals(o,r,{min:{x:-1,y:0,z:-151},max:{x:1,y:1,z:-149}},300)).toEqual([]);
  });
  it('hits a snowball far beyond 125m, misses high targets when the shot drops, and can hit them with a higher aim',()=>{
    const s=new Simulation(1,true),a=s.joinOnline(),b=s.joinOnline();
    s.obstacles=[];s.crystals=[];a.x=0;a.z=80;b.x=0;b.z=-80;
    const o={x:0,y:1.72,z:80};
    expect(s.traceBullet(o,direction(0),a.id).actor?.id).toBe(b.id);
    const levelHead={...o,y:2.38};
    expect(s.traceBullet(levelHead,direction(0),a.id).headshot).toBe(false);
    expect(s.traceBullet(levelHead,direction(0,.004),a.id).headshot).toBe(true);
    s.obstacles=[{x:0,z:0,width:3,depth:2,height:3}];
    expect(s.traceBullet(o,direction(0),a.id).actor).toBeNull();
    expect(s.traceBullet(o,direction(0),a.id).distance).toBeCloseTo(79);
  });
  it('handles rising and falling trajectories and vertical rays without a global march',()=>{
    const o={x:0,y:2,z:0},r=direction(0,.2);
    const limit=groundDistance(o,r);
    expect(Number.isFinite(limit)).toBe(true);
    expect(arcPoint(o,r,limit).y).toBeCloseTo(0);
    const t=arcSphere(o,{x:0,y:1,z:0},{x:0,y:4,z:0},.35,groundDistance(o,{x:0,y:1,z:0}));
    expect(t).toBeCloseTo(1.65,2);
  });
});
