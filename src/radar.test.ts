import {describe,it,expect} from 'vitest';
import {radarDots} from './radar';
import type {Actor} from './simulation';
const actor=(id:number,x:number,z:number,alive=true):Actor=>({id,x,z,alive,isPlayer:id===1,y:0,vy:0,yaw:0,hp:100,shield:0,kills:0,shotsFired:0});
describe('radar projection',()=>{
 it('rotates with the view, distinguishes rear, clamps far contacts and omits self/dead',()=>{
 const me=actor(1,10,10),front=actor(2,10,-10),right=actor(3,30,10),behind=actor(4,10,30),far=actor(5,10,-100),dead=actor(6,10,0,false);
 const dots=radarDots(me,[me,front,right,behind,far,dead],0);
 expect(dots.map(d=>d.id)).toEqual([2,3,4,5]);
 expect(dots[0].x).toBe(90);expect(dots[0].y).toBeLessThan(78);
 expect(dots[1].x).toBeGreaterThan(90);expect(dots[2].rear).toBe(true);expect(dots[2].x).not.toBe(90);
 expect(dots[3].far).toBe(true);expect(dots[3].y).toBe(10);
 expect(radarDots(me,[front],Math.PI/2)[0].x).toBeGreaterThan(90);
 expect(radarDots({...me,alive:false},[front],0)).toEqual([]);
 for(let yaw=-Math.PI;yaw<=Math.PI;yaw+=.2)for(const dot of radarDots(me,[front,right,behind,far],yaw)){
   expect(dot.y).toBeGreaterThanOrEqual(10);expect(dot.y).toBeLessThan(85);
   expect(Math.hypot(dot.x-90,dot.y-5)).toBeLessThanOrEqual(76.000001);
 }
 });
});
