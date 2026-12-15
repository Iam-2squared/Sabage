import {describe,it,expect} from 'vitest';
import * as THREE from 'three';
import {solidSurface,snowmanGeometry,shelterWallGeometry,shelterRoofGeometry,glacierCliffs,snowGround,arenaArt,roofDetails,snowmanAccessories,snowmanGun,buildingDetails,fortressArt} from './scenery-geometry';
import {Simulation,SNOWBALLS,BODY_HEIGHT,rayObstacle,shelter} from './simulation';

function area(g:THREE.BufferGeometry){
  const p=g.getAttribute('position');let sum=0;
  for(let i=0;i<p.count;i+=3){
    const a=new THREE.Vector3().fromBufferAttribute(p,i),b=new THREE.Vector3().fromBufferAttribute(p,i+1),c=new THREE.Vector3().fromBufferAttribute(p,i+2);
    sum+=b.sub(a).cross(c.sub(a)).length()/2;
  }
  return sum;
}
describe('visual geometry',()=>{
  it('removes shared and overlapping coplanar faces without moving collision boundaries',()=>{
    const boxes=[{x:0,z:0,width:2,depth:2,height:2},{x:1,z:0,width:2,depth:2,height:2}];
    const g=solidSurface(boxes,()=>0xffffff);
    expect(area(g)).toBeCloseTo(32);
    const mesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    const ray=new THREE.Raycaster(new THREE.Vector3(.35,.73,-5),new THREE.Vector3(0,0,1));
    const hits=ray.intersectObject(mesh);
    expect(hits).toHaveLength(2);expect(hits[0].distance).toBe(4);expect(hits[1].distance).toBe(6);
    const duplicate=solidSurface([boxes[0],boxes[0]],()=>0xffffff);
    expect(area(duplicate)).toBeCloseTo(24);
    const adjacent=solidSurface([boxes[0],{...boxes[0],x:2}],()=>0xffffff);
    expect(area(adjacent)).toBeCloseTo(40);
  });
  it('renders a single perimeter face through the real overlapping ice seams',()=>{
    const ice=new Simulation(1,true).obstacles.filter(b=>b.kind==='ice');
    const mesh=new THREE.Mesh(solidSurface(ice,()=>0xffffff),new THREE.MeshBasicMaterial());
    for(const z of [-80,-64,-48,-32,-16,0,16,32,48,64,80]){
      const origin=new THREE.Vector3(0,10.123,z+.047);
      const d=new THREE.Vector3(-1,0,0);
      const hits=new THREE.Raycaster(origin,d).intersectObject(mesh);
      expect(hits).toHaveLength(1);
      expect(hits[0].distance).toBeCloseTo(Math.min(...ice.map(b=>rayObstacle(origin,d,b))));
    }
  });
  it('keeps the cliff base aligned, with finite bounded static relief and a continuous ground mesh',()=>{
    const ice=new Simulation(1,true).obstacles.filter(o=>o.kind==='ice');
    const g=glacierCliffs(ice),p=g.getAttribute('position');
    expect(p.count/3).toBeLessThan(5500);
    for(let i=0;i<p.count;i++){
      expect(Number.isFinite(p.getX(i)+p.getY(i)+p.getZ(i))).toBe(true);
      expect(Math.max(Math.abs(p.getX(i)),Math.abs(p.getZ(i)))).toBeGreaterThanOrEqual(86);
    }
    const mesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
    for(const z of [-80,-45,0,45,80]){
      const hits=new THREE.Raycaster(new THREE.Vector3(0,1.7,z+.1),new THREE.Vector3(-1,0,0)).intersectObject(mesh);
      expect(hits[0].distance).toBeCloseTo(86);
    }
    const ground=snowGround(),q=ground.getAttribute('position');
    expect(ground.getAttribute('color').count).toBe(q.count);
    expect(q.count).toBeLessThan(2500);
    for(let i=0;i<q.count;i++)expect(Math.abs(q.getY(i))).toBeLessThan(.001);
  });
  it('sculpts broad ice surfaces without shifting the top or outer footprint',()=>{
    const box={x:0,z:0,width:8,depth:6,bottom:5,height:9,kind:'floating' as const};
    const g=solidSurface([box],()=>0x83bada,'ice'),p=g.getAttribute('position');
    expect(p.count).toBeGreaterThan(36);
    expect(p.count).toBeLessThan(100);
    g.computeBoundingBox();expect(g.boundingBox!.min.toArray()).toEqual([-4,5,-3]);expect(g.boundingBox!.max.toArray()).toEqual([4,9,3]);
    const mesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial());
    const hit=new THREE.Raycaster(new THREE.Vector3(.2,10,.3),new THREE.Vector3(0,-1,0)).intersectObject(mesh);
    expect(hit[0].distance).toBeCloseTo(1);
  });
  it('keeps all world artwork and curved roof details in a small static geometry budget',()=>{
    for(const g of [arenaArt(),roofDetails(),buildingDetails(),fortressArt()]){
      const p=g.getAttribute('position'),c=g.getAttribute('color');
      expect(p.count).toBeGreaterThan(0);expect(p.count/3).toBeLessThan(3500);
      expect(c.count).toBe(p.count);
      for(let i=0;i<p.count;i++)expect(Number.isFinite(p.getX(i)+p.getY(i)+p.getZ(i))).toBe(true);
    }
  });
  it('batches the top hat, face, scarf, buttons, wooden arms and held gun into bounded meshes',()=>{
    const g=snowmanAccessories();g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeGreaterThan(3.5);
    expect(g.boundingBox!.min.x).toBeGreaterThan(-.8);
    expect(g.boundingBox!.max.x).toBeLessThan(.8);expect(g.boundingBox!.min.z).toBeLessThan(-1);
    expect(g.getAttribute('position').count/3).toBeLessThan(4000);
    expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count);
    const gun=snowmanGun();expect(gun.getAttribute('position').count/3).toBeLessThan(500);
  });
  it('builds three visibly rounded snow lobes directly from the new hit spheres',()=>{
    const g=snowmanGeometry();g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeCloseTo(0);expect(g.boundingBox!.max.y).toBeCloseTo(BODY_HEIGHT);
    expect(g.boundingBox!.max.x).toBeCloseTo(SNOWBALLS[0].radius);
    const p=g.getAttribute('position');let groundRadius=0;
    for(let i=0;i<p.count;i++)if(Math.abs(p.getY(i))<1e-6)groundRadius=Math.max(groundRadius,Math.hypot(p.getX(i),p.getZ(i)));
    expect(groundRadius).toBeGreaterThan(.65);expect(groundRadius).toBeLessThan(.85);
    expect(SNOWBALLS.map(b=>[b.y,b.radius,b.head])).toEqual([[.79,.87,false],[1.83,.57,false],[2.60,.43,true]]);
    expect(g.getAttribute('position').count).toBeLessThan(2100);
  });
  it('leaves a real shelter doorway and covered interior with smooth roof',()=>{
    const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
    const walls=new THREE.Mesh(shelterWallGeometry(),material),roof=new THREE.Mesh(shelterRoofGeometry(),material);
    const site={x:0,y:0,z:0,facing:0 as const},parts=shelter(site);
    for(const [origin,dir,open] of [
      [new THREE.Vector3(0,1.72,0),new THREE.Vector3(0,0,1),true],
      [new THREE.Vector3(0,1.72,0),new THREE.Vector3(0,0,-1),false],
      [new THREE.Vector3(0,1.72,0),new THREE.Vector3(0,1,0),false]
    ] as const){
      const hits=new THREE.Raycaster(origin,dir).intersectObjects([walls,roof]);
      expect(hits.length===0).toBe(open);
      if(!open)expect(hits[0].distance).toBeCloseTo(Math.min(...parts.map(b=>rayObstacle(origin,dir,b))),1);
    }
    roof.geometry.computeBoundingBox();expect(roof.geometry.boundingBox!.max.y).toBeCloseTo(5.5);
  });
});


describe('rocket visual prop',()=>{
  it('has finite bounded geometry and a distinct painted palette',()=>{
    const g=snowmanGun('rocket'),p=g.getAttribute('position'),c=g.getAttribute('color');
    expect(p.count).toBe(c.count);expect(p.count/3).toBeLessThan(6000);expect(p.count/3).toBeGreaterThan(1000);
    expect(Array.from(p.array).every(Number.isFinite)).toBe(true);
    g.computeBoundingBox();expect(g.boundingBox!.min.z).toBeLessThan(-1.4);expect(g.boundingBox!.max.z).toBeLessThan(.8);
    expect(Array.from(c.array).some(v=>v>.8)).toBe(true);g.dispose();
  });
});
