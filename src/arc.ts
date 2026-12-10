import type { Vec3 } from './simulation';
// Gameplay tuning: deliberately shallow arc, independent of real weapon physics.
export const ARC_DROP=0.000025;
export function arcPoint(origin:Vec3,ray:Vec3,t:number,drop=ARC_DROP):Vec3{
  return {x:origin.x+ray.x*t,y:origin.y+ray.y*t-drop*t*t,z:origin.z+ray.z*t};
}
type Bounds={min:Vec3;max:Vec3};
type Interval=[number,number];
/** Positive roots of the vertical parabola at the given height. */
function roots(origin:Vec3,ray:Vec3,h:number,drop=ARC_DROP):Interval|null{
  const disc=ray.y*ray.y+4*drop*(origin.y-h);
  if(disc<0)return null;
  const d=Math.sqrt(disc);
  return [(ray.y-d)/(2*drop),(ray.y+d)/(2*drop)];
}
export function groundDistance(origin:Vec3,ray:Vec3):number{
  return Math.max(0,roots(origin,ray,0)?.[1]??0);
}
/** Exact intersection intervals against a box, in trajectory parameter t.
 * Horizontal slabs are cheap; vertical bounds allow both rising and falling paths. */
export function arcIntervals(origin:Vec3,ray:Vec3,box:Bounds,limit:number,drop=ARC_DROP):Interval[]{
  let lo=0,hi=limit;
  for(const axis of ['x','z'] as const){
    const d=ray[axis],o=origin[axis],a=box.min[axis],b=box.max[axis];
    if(Math.abs(d)<1e-10){if(o<a||o>b)return [];}
    else{const t1=(a-o)/d,t2=(b-o)/d;lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2));if(lo>hi)return [];}
  }
  const bottom=roots(origin,ray,box.min.y,drop);if(!bottom)return [];
  lo=Math.max(lo,bottom[0]);hi=Math.min(hi,bottom[1]);if(lo>hi)return [];
  const top=roots(origin,ray,box.max.y,drop);
  if(!top||top[0]===top[1])return [[lo,hi]];
  const result:Interval[]=[];
  if(lo<=Math.min(hi,top[0]))result.push([lo,Math.min(hi,top[0])]);
  if(Math.max(lo,top[1])<=hi)result.push([Math.max(lo,top[1]),hi]);
  return result;
}
export function arcSphere(origin:Vec3,ray:Vec3,center:Vec3,r:number,limit:number,drop=ARC_DROP):number{
  const min={x:center.x-r,y:center.y-r,z:center.z-r},max={x:center.x+r,y:center.y+r,z:center.z+r};
  // Subdivide only the portion inside the sphere's tight bounding box,
  // not the entire flight. At 1m steps, chord error is <0.007mm.
  for(const [lo,hi] of arcIntervals(origin,ray,{min,max},limit,drop)){
    const n=Math.max(1,Math.ceil(hi-lo));
    for(let i=0;i<n;i++){
      const a=lo+(hi-lo)*i/n,b=lo+(hi-lo)*(i+1)/n,p=arcPoint(origin,ray,a,drop),q=arcPoint(origin,ray,b,drop);
      const x=p.x-center.x,y=p.y-center.y,z=p.z-center.z;
      const c=x*x+y*y+z*z-r*r;
      if(c<=0)return a;
      const dx=q.x-p.x,dy=q.y-p.y,dz=q.z-p.z,len2=dx*dx+dy*dy+dz*dz;
      if(len2===0)continue;
      const v=x*dx+y*dy+z*dz,disc=v*v-len2*c;
      if(disc>=0){const u=(-v-Math.sqrt(disc))/len2;if(u>=0&&u<=1)return a+(b-a)*u;}
    }
  }
  return Infinity;
}
