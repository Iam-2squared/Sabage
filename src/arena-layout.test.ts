import {describe,it,expect} from 'vitest';
import {Simulation} from './simulation';
import {footprintOverlap,isNested,ARENA_HALF,ICE_HEIGHT} from './arena-layout';
import {coverGeometry,glacierGeometry} from './arena-geometry';
describe('polished map geometry',()=>{
  it('has no unintended intersections, preserves player-wide lanes and keeps every cover inside the perimeter',()=>{
    const o=new Simulation(4,true).obstacles;
    for(let i=0;i<o.length;i++)for(let j=i+1;j<o.length;j++){
      const a=o[i],b=o[j];if(isNested(a,b))continue;
      expect(footprintOverlap(a,b),JSON.stringify([a,b])).toBe(false);
      if(a.kind!=='ice'&&b.kind!=='ice')expect(footprintOverlap(a,b,1.7)).toBe(false);
    }
    for(const a of o.filter(b=>b.kind!=='ice'))expect(Math.max(Math.abs(a.x)+a.width/2,Math.abs(a.z)+a.depth/2)).toBeLessThanOrEqual(82);
  });
  it('draws unique, nondegenerate faces with no top hidden inside a taller terrace',()=>{
    const o=new Simulation(4,true).obstacles,g=coverGeometry(o);
    const p=g.getAttribute('position'),n=g.getAttribute('normal'),seen=new Set<string>();
    for(let i=0;i<p.count;i+=3){
      const verts=[0,1,2].map(j=>[p.getX(i+j),p.getY(i+j),p.getZ(i+j)]);
      const key=verts.map(v=>v.join(',')).sort().join(';');
      expect(seen.has(key)).toBe(false);seen.add(key);
      expect(verts.flat().every(Number.isFinite)).toBe(true);
      expect(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))).toBeGreaterThan(.9);
      if(n.getY(i)>.9){
        const [x,y,z]=verts.reduce((a,b)=>a.map((v,j)=>v+b[j]/3),[0,0,0]);
        expect(o.some(b=>b.kind!=='ice'&&b.height>y+.001&&Math.abs(x-b.x)<b.width/2-.001&&Math.abs(z-b.z)<b.depth/2-.001)).toBe(false);
      }
    }g.dispose();
  });
  it('glacier shell is continuous around all corners, stays outside playable ground and reaches above the collision height',()=>{
    const g=glacierGeometry(),p=g.getAttribute('position'),n=g.getAttribute('normal');
    let max=0;const counts=new Map<string,number>();
    for(let i=0;i<p.count;i+=3){
      const verts=[0,1,2].map(j=>[p.getX(i+j),p.getY(i+j),p.getZ(i+j)]);
      for(const [x,y,z] of verts){expect(Math.max(Math.abs(x),Math.abs(z))).toBeGreaterThanOrEqual(ARENA_HALF-.001);max=Math.max(max,y);}
      expect(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))).toBeGreaterThan(.9);
      for(let j=0;j<3;j++){const key=[verts[j].join(','),verts[(j+1)%3].join(',')].sort().join(';');counts.set(key,(counts.get(key)??0)+1);}
    }
    expect(max).toBeGreaterThan(ICE_HEIGHT+8);
    // Only the ground edges are open; all joints including the corners are shared.
    for(const [key,count] of counts){expect(count).toBeLessThanOrEqual(2);if(count===1)expect(key.split(';').every(v=>Number(v.split(',')[1])===0)).toBe(true);}
    g.dispose();
  });
});
