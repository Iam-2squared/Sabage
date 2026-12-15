import * as THREE from 'three';
import { type WeaponType, SNOWBALLS,MELT_BASE, BUILDING_SITES, buildingPoint, buildingSize, STOREY_HEIGHT, LIGHTHOUSE, type Obstacle } from './simulation';

type Rect=[number,number,number,number];
const EPS=1e-7;
function subtract(a:Rect,b:Rect):Rect[]{
  const x0=Math.max(a[0],b[0]),x1=Math.min(a[1],b[1]);
  const y0=Math.max(a[2],b[2]),y1=Math.min(a[3],b[3]);
  if(x1-x0<=EPS||y1-y0<=EPS)return [a];
  const parts:Rect[]=[[a[0],x0,a[2],a[3]],[x1,a[1],a[2],a[3]],[x0,x1,a[2],y0],[x0,x1,y1,a[3]]];
  return parts.filter(r=>r[1]-r[0]>EPS&&r[3]-r[2]>EPS);
}
/** Mesh the exterior of a union of axis-aligned solids. Remove internal faces
 * and elect one owner for each overlapping coplanar patch. Static geometry
 * keeps one draw per material while preserving the original collision boxes. */
export function solidSurface(boxes:readonly Obstacle[],color:(o:Obstacle,i:number)=>number, style:'legacy'|'ice'|'industrial'|'snow'='legacy'):THREE.BufferGeometry{
  const bounds=boxes.map(b=>({min:[b.x-b.width/2,b.bottom??0,b.z-b.depth/2],max:[b.x+b.width/2,b.height,b.z+b.depth/2]}));
  const positions:number[]=[],normals:number[]=[],uv:number[]=[],colors:number[]=[];
  for(let i=0;i<bounds.length;i++){
    const a=bounds[i],c=new THREE.Color(color(boxes[i],i));
    for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
      const u=(axis+1)%3,v=(axis+2)%3,plane=sign>0?a.max[axis]:a.min[axis];
      let patches:Rect[]=[[a.min[u],a.max[u],a.min[v],a.max[v]]];
      for(let j=0;j<bounds.length&&patches.length;j++){
        if(i===j)continue;
        const b=bounds[j];
        // A neighbor occupying the outward half-space hides this face.
        // Equal outward planes are assigned to the first box only.
        const covers=sign>0
          ? b.min[axis]<=plane+EPS&&(b.max[axis]>plane+EPS||(j<i&&Math.abs(b.max[axis]-plane)<=EPS))
          : b.max[axis]>=plane-EPS&&(b.min[axis]<plane-EPS||(j<i&&Math.abs(b.min[axis]-plane)<=EPS));
        if(covers)patches=patches.flatMap(r=>subtract(r,[b.min[u],b.max[u],b.min[v],b.max[v]]));
      }
      for(const r of patches){
        const points=[[r[0],r[2]],[r[1],r[2]],[r[1],r[3]],[r[0],r[3]]];
        // Broad ice faces get asymmetric planar facets. Boundary vertices,
        // walking surfaces and all manufactured solids retain exact bounds.
        const sculpt=style==='ice'&&axis!==1&&r[1]-r[0]>1.4&&r[3]-r[2]>1.4;
        const seed=Math.sin(i*12.71+axis*4.31+sign*2.39+r[0]*.63+r[2]*.18);
        if(sculpt)points.push([r[0]+(r[1]-r[0])*(.47+.16*seed),r[2]+(r[3]-r[2])*(.53-.19*seed)]);
        const order=sculpt?(sign>0?[0,1,4,1,2,4,2,3,4,3,0,4]:[0,4,1,1,4,2,2,4,3,3,4,0]):(sign>0?[0,1,2,0,2,3]:[0,2,1,0,3,2]);
        for(const k of order){
          const p=[0,0,0],n=[0,0,0];
          p[axis]=plane-(sculpt&&k===4?sign*Math.min(.18,(a.max[axis]-a.min[axis])*.12):0);p[u]=points[k][0];p[v]=points[k][1];n[axis]=sign;
          positions.push(...p);normals.push(...n);
          if(style==='legacy')uv.push((p[u]-a.min[u])/(a.max[u]-a.min[u]),(p[v]-a.min[v])/(a.max[v]-a.min[v]));
          else if(axis===1)uv.push(p[0]/8,p[2]/8);
          else uv.push(p[axis===0?2:0]/(style==='industrial'?5:10),p[1]/(style==='industrial'?3:8));
          const b=boxes[i],depth=Math.max(0,Math.min(1,(p[1]-(b.bottom??0))/Math.max(.01,b.height-(b.bottom??0))));
          const shade=style==='legacy'?1:axis===1?(sign>0?1.13:.58):style==='ice'?.70+depth*.30:style==='industrial'?.82+depth*.16:.92;
          // Stronger material separation without the same tiling across the whole world.
          const tint=style==='ice'&&axis!==1?(k===4&&sculpt?.72+.12*seed:.92+.08*Math.cos(p[1]*.32+p[0]*.13+p[2]*.17)):1;
          colors.push(c.r*shade*tint,c.g*shade,c.b*shade);
        }
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  if(style==='ice')g.computeVertexNormals();
  g.computeBoundingSphere();return g;
}

/** A continuous snow silhouette: blend only the necks of the original
 * three spherical regions, with a subtle broadening near the settled base.
 * The collision model remains the original SNOWBALLS in simulation.ts. */
export function snowmanGeometry():THREE.LatheGeometry{
  // A rounded base and three visibly distinct snowballs. The shared hit
  // spheres define the actual silhouette, not an unrelated tapered mound.
  const top=SNOWBALLS[2].y+SNOWBALLS[2].radius;
  const heights=new Set<number>([0,.06,.12,.18,.24,.32,.40,.48,.54,top]);
  for(const ball of SNOWBALLS){
    for(let i=0;i<=18;i++){
      const y=ball.y-ball.radius*Math.cos(Math.PI*i/18);
      if(y>0&&y<top)heights.add(y);
    }
  }
  for(let i=0;i<SNOWBALLS.length-1;i++){
    const a=SNOWBALLS[i],b=SNOWBALLS[i+1];
    heights.add((b.y*b.y-a.y*a.y+a.radius*a.radius-b.radius*b.radius)/(2*(b.y-a.y)));
  }
  const profile=[new THREE.Vector2(0,0)];
  for(const y of [...heights].sort((a,b)=>a-b)){
    const r=Math.max(...SNOWBALLS.map(b=>Math.sqrt(Math.max(0,b.radius*b.radius-(y-b.y)**2))),Math.sqrt(Math.max(0,MELT_BASE.radius**2-((y-MELT_BASE.y)/MELT_BASE.verticalScale)**2)));
    profile.push(new THREE.Vector2(y===top?0:r,y));
  }
  const geometry=new THREE.LatheGeometry(profile,24),p=geometry.getAttribute('position');
  // Soft irregular skirt: slight lobes only at the melted lower edge.
  for(let i=0;i<p.count;i++){const y=p.getY(i);if(y>.48)continue;const x=p.getX(i),z=p.getZ(i),a=Math.atan2(z,x),k=1+(.022*Math.sin(5*a)+.015*Math.cos(3*a))*(1-y/.48);p.setXYZ(i,x*k,y,z*k);}
  p.needsUpdate=true;geometry.computeVertexNormals();return geometry;
}

/** Rounded snow walls with the original 2.7m-wide open mouth. The square
 * footprint and interior stay close to the original simple collision hull;
 * corner rounding and the continuous roof are presentation-only. */
export function shelterWallGeometry():THREE.ExtrudeGeometry{
  // In XY before rotation, the entrance lies along +Y (world +Z).
  const s=new THREE.Shape();
  s.moveTo(-1.35,3.15);s.lineTo(-2.70,3.15);s.quadraticCurveTo(-3.15,3.15,-3.15,2.70);
  s.lineTo(-3.15,-2.70);s.quadraticCurveTo(-3.15,-3.15,-2.70,-3.15);
  s.lineTo(2.70,-3.15);s.quadraticCurveTo(3.15,-3.15,3.15,-2.70);
  s.lineTo(3.15,2.70);s.quadraticCurveTo(3.15,3.15,2.70,3.15);
  s.lineTo(1.35,3.15);s.lineTo(1.35,2.45);s.lineTo(2.25,2.45);
  s.quadraticCurveTo(2.45,2.45,2.45,2.25);s.lineTo(2.45,-2.25);
  s.quadraticCurveTo(2.45,-2.45,2.25,-2.45);s.lineTo(-2.25,-2.45);
  s.quadraticCurveTo(-2.45,-2.45,-2.45,-2.25);s.lineTo(-2.45,2.25);
  s.quadraticCurveTo(-2.45,2.45,-2.25,2.45);s.lineTo(-1.35,2.45);s.closePath();
  const g=new THREE.ExtrudeGeometry(s,{depth:3.45,bevelEnabled:false,curveSegments:6});
  g.rotateX(Math.PI/2);g.translate(0,3.45,0);
  // Smooth vertical corner normals without averaging horizontal end faces.
  const p=g.getAttribute('position'),n=g.getAttribute('normal');
  const sums=new Map<string,THREE.Vector3>();
  const key=(i:number)=>Math.round(p.getX(i)*1e5)+':'+Math.round(p.getZ(i)*1e5);
  for(let i=0;i<p.count;i++){
    if(Math.abs(n.getY(i))>.5)continue;
    const k=key(i),sum=sums.get(k)??new THREE.Vector3();
    sum.add(new THREE.Vector3(n.getX(i),0,n.getZ(i)));sums.set(k,sum);
  }
  for(let i=0;i<p.count;i++){
    if(Math.abs(n.getY(i))>.5)continue;
    const v=sums.get(key(i))!.clone().normalize();n.setXYZ(i,v.x,v.y,v.z);
  }
  n.needsUpdate=true;return g;
}

/** Smooth rounded-square dome. A flat underside leaves the same headroom as
 * the stepped collision roof. One shared mesh for all ten shelters. */
export function shelterRoofGeometry():THREE.LatheGeometry{
  const points=[new THREE.Vector2(0,3.45),new THREE.Vector2(3.22,3.45)];
  // Quarter ellipse with a rounded-square footprint that becomes rounder
  // near the apex, rather than a stack of visible box courses.
  for(let i=0;i<=14;i++){
    const t=i/14*Math.PI/2;
    points.push(new THREE.Vector2(3.3*Math.cos(t),3.46+2.04*Math.sin(t)));
  }
  const g=new THREE.LatheGeometry(points,40);
  const p=g.getAttribute('position');
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),z=p.getZ(i),r=Math.hypot(x,z);
    if(r<1e-6)continue;
    const power=2+10*Math.max(0,1-(p.getY(i)-3.45)/2.05);
    const scale=1/Math.pow(Math.pow(Math.abs(x/r),power)+Math.pow(Math.abs(z/r),power),1/power);
    p.setXYZ(i,x*scale,p.getY(i),z*scale);
  }
  p.needsUpdate=true;g.computeVertexNormals();
  // Reconcile the duplicated longitude seam after the deformation.
  const n=g.getAttribute('normal'),stride=points.length;
  for(let j=0;j<stride;j++){
    const a=j,b=40*stride+j;
    const normal=new THREE.Vector3(n.getX(a)+n.getX(b),n.getY(a)+n.getY(b),n.getZ(a)+n.getZ(b)).normalize();
    n.setXYZ(a,normal.x,normal.y,normal.z);n.setXYZ(b,normal.x,normal.y,normal.z);
  }
  n.needsUpdate=true;return g;
}

/** One opaque static cliff mesh. The playable boundary stays straight at
 * ground level; higher up, the facade recedes into
 * the inaccessible ice mass. Irregular bands replace stretched box faces. */
export function glacierCliffs(ice:readonly Obstacle[]):THREE.BufferGeometry{
  const p:number[]=[],uv:number[]=[],col:number[]=[];
  const palette=[new THREE.Color(0x416f98),new THREE.Color(0x609ec5),new THREE.Color(0x93c9df),new THREE.Color(0xe4f0f7)];
  const bands=[0,5,12,22,34,48,65,82,105,130,155,180,205,240];
  const N=48;
  for(let side=0;side<4;side++){
    const edge=ice.filter(o=>side<2?(side===0?o.x< -86:o.x>86):(side===2?o.z< -86:o.z>86));
    if(!edge.length)continue;
    const vertex=(i:number,j:number)=>{
      const t=-86+172*i/N;
      const near=edge.reduce((a,b)=>Math.abs((side<2?a.z:a.x)-t)<Math.abs((side<2?b.z:b.x)-t)?a:b);
      const peak=near.height+5*Math.sin(i*1.73+side);
      const h=j===bands.length-1?peak:Math.min(bands[j],peak-(bands.length-1-j)*.12);
      const rough=Math.sin(i*1.77+j*.67+side)*.5+Math.cos(i*.49-j*1.23)*.5;
      // No protrusion into playable space; exact wall through the 5m base,
      // continuous corners, increasingly pronounced relief higher up.
      const inset=i===0||i===N||h<=5?0:Math.min(23,(h-5)*.38)*(.48+.46*rough);
      const a=(side%2?1:-1)*(86+inset);
      const xyz=side<2?[a,h,t]:[t,h,a];
      const c=palette[Math.min(3,Math.floor((h+12)/63))].clone();
      c.lerp(palette[Math.min(3,Math.floor((h+12)/63)+1)],.22+.17*rough);
      c.multiplyScalar(.82+.15*rough+.07*Math.sin(j*2.2+i*.47));
      return {xyz,c,uv:[t/14,h/10]};
    };
    for(let i=0;i<N;i++)for(let j=0;j<bands.length-1;j++){
      const a=vertex(i,j),b=vertex(i+1,j),c=vertex(i+1,j+1),d=vertex(i,j+1);
      // inward normals; flip the opposing sides.
      const verts=side===0||side===3?[a,c,b,a,d,c]:[a,b,c,a,c,d];
      for(const v of verts){p.push(...v.xyz);uv.push(...v.uv);col.push(v.c.r,v.c.g,v.c.b);}
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.computeVertexNormals();g.computeBoundingSphere();return g;
}

/** A single low-cost ground colour mesh: wind-sculpted drifts, packed paths
 * and darker district footprints. Geometry remains flat for exact movement. */
export function snowGround():THREE.PlaneGeometry{
  const g=new THREE.PlaneGeometry(172,172,48,48);g.rotateX(-Math.PI/2);
  const pos=g.getAttribute('position'),c:number[]=[];
  const white=new THREE.Color(0xe7f2f8),packed=new THREE.Color(0xb2cad9);
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),z=pos.getZ(i);
    const wind=.5+.5*Math.sin(x*.18+Math.cos(z*.16)*1.7);
    const lanes=Math.max(Math.exp(-((x/5)**2)),Math.exp(-((z/5)**2))*.55);
    const near=Math.max(0,1-Math.min(Math.abs(x-38),Math.abs(x+43))/16)*Math.max(0,1-Math.min(Math.abs(z-42),Math.abs(z+43))/18);
    const colour=white.clone().lerp(packed,Math.min(.85,.09+.23*wind+.36*lanes+.23*near));
    c.push(colour.r,colour.g,colour.b);
  }
  g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));return g;
}

/** Flat, opaque surface artwork: roadway, lane markings, facility apron and
 * architectural trim. All detail is kept in one mesh and out of player hulls. */
export function arenaArt():THREE.BufferGeometry{
  const positions:number[]=[],colors:number[]=[];
  const tri=(a:number[],b:number[],c:number[],color:number)=>{
    const tint=new THREE.Color(color);
    positions.push(...a,...b,...c);for(let i=0;i<3;i++)colors.push(tint.r,tint.g,tint.b);
  };
  const quad=(a:number[],b:number[],c:number[],d:number[],color:number)=>{tri(a,b,c,color);tri(a,c,d,color);};
  const rect=(x:number,z:number,w:number,d:number,color:number,y=.016)=>{
    quad([x-w/2,y,z-d/2],[x-w/2,y,z+d/2],[x+w/2,y,z+d/2],[x+w/2,y,z-d/2],color);
  };
  // Orthogonal service loop and straight approaches. Tile the union of
  // the rectangles exactly once: no crossed strips, overlapping joints,
  // diagonal seams or floating road ends. River crossings are real bridges.
  const roads=[[-70,70,-32,-26],[-70,70,26,32],
    [-32,-26,-26,-5.5],[-32,-26,5.5,26],[26,32,-26,-5.5],[26,32,5.5,26],
    [-62,-56,-43,-32],[-69,-56,-46,-40],
    [26,32,-66,-32],[29,46,-69,-63],
    [-32,-26,32,66],[-46,-29,63,69],
    [56,62,32,43],[56,69,40,46]];
  const inner=roads.map(([x0,x1,z0,z1])=>[x0+.55,x1-.55,z0+.55,z1-.55]);
  const xs=[...new Set([...roads,...inner].flatMap(r=>r.slice(0,2)))].sort((a,b)=>a-b);
  const zs=[...new Set([...roads,...inner].flatMap(r=>r.slice(2)))].sort((a,b)=>a-b);
  const contains=(r:number[],x:number,z:number)=>x>r[0]&&x<r[1]&&z>r[2]&&z<r[3];
  for(let i=1;i<xs.length;i++)for(let j=1;j<zs.length;j++){
    const x=(xs[i]+xs[i-1])/2,z=(zs[j]+zs[j-1])/2;
    if(!roads.some(r=>contains(r,x,z)))continue;
    rect(x,z,xs[i]-xs[i-1],zs[j]-zs[j-1],inner.some(r=>contains(r,x,z))?0xa7bdcb:0xc2d4df,.016);
  }
  // Small directional markers only at the bridge approaches.
  for(const x of [-29,29])for(const z of [-10,10])for(let i=0;i<3;i++)rect(x,z+(i-1)*.65,3.6,.20,0xdde8eb,.018);
  // Varied architectural panel bands and distinct accent colours, painted on
  // actual outer wall faces. No fake doors or panels across playable gaps.
  const accent=[0x3aa6bc,0x78a6bd,0xc49755,0x7d94c8];
  BUILDING_SITES.forEach((site,index)=>{
    const sx=Math.sign(site.x),sz=Math.sign(site.z);
    for(let n=0;n<4;n++){
      const q=buildingSize(n),y=n*STOREY_HEIGHT,top=(n+1)*STOREY_HEIGHT;
      // narrow colored fascia lies on slab edge, below the walking surface.
      for(const axis of ['x','z'] as const){
        const point=(a:number,h:number)=>{
          const p=axis==='x'?buildingPoint(site,q+.006,a):buildingPoint(site,a,q+.006);
          return [p.x,h,p.z];
        };
        quad(point(.8,top-.30),point(q-.8,top-.30),point(q-.8,top-.10),point(.8,top-.10),accent[index]);
      }
      // Painted wall bands on the two small uninterrupted near-corner piers.
      for(const axis of ['x','z'] as const){
        const point=(a:number,h:number)=>{
          const p=axis==='x'?buildingPoint(site,q+.256,a):buildingPoint(site,a,q+.256);
          return [p.x,h,p.z];
        };
        quad(point(.4,y+.22),point(2.1,y+.22),point(2.1,y+3.65),point(.4,y+3.65),0x405e75);
        // diagonal accent blade, set into the facade rather than a box.
        quad(point(.5,y+.45),point(1.0,y+.45),point(2.0,y+3.4),point(1.5,y+3.4),accent[index]);
      }
    }
  });
  // Lighthouse circular helipad-like snow clearing, ring has no collision.
  const l=LIGHTHOUSE;
  for(let i=0;i<40;i++){
    const a=i*Math.PI/20,b=(i+1)*Math.PI/20;
    const p=(t:number,r:number)=>[l.x+Math.cos(t)*r,.019,l.z+Math.sin(t)*r];
    quad(p(a,7.1),p(a,7.45),p(b,7.45),p(b,7.1),i%4===0?0xd3b46d:0x8ca6b5);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();g.computeBoundingSphere();return g;
}

/** One batch of non-interactive surface signs, applied only to the solid
 * facade piers. Canvas atlas generated once; no downloads. */
export function facilitySigns():{geometry:THREE.BufferGeometry,texture:THREE.CanvasTexture}{
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
  const ctx=canvas.getContext('2d')!;
  const names=['AURORA','CRYO LAB','FORGE','RELAY'];
  const accent=['#56c6d2','#93c0d9','#e3b670','#a6b8ec'];
  for(let i=0;i<4;i++){
    const x=(i%2)*256,y=Math.floor(i/2)*256;
    ctx.fillStyle='#243c50';ctx.fillRect(x,y,256,256);
    ctx.fillStyle=accent[i];ctx.fillRect(x+8,y+8,240,8);ctx.fillRect(x+8,y+240,240,8);
    ctx.font='bold 105px sans-serif';ctx.fillStyle='#e9f4f7';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('0'+(i+1),x+128,y+96);
    ctx.font='bold 30px sans-serif';ctx.fillText(names[i],x+128,y+178);
    ctx.font='16px sans-serif';ctx.fillStyle=accent[i];ctx.fillText('GLACIER OPERATIONS',x+128,y+215);
  }
  const pos:number[]=[],uv:number[]=[];
  BUILDING_SITES.forEach((site,i)=>{
    const a=site.axis==='x'?'z':'x',q=buildingSize(0);
    const point=(along:number,y:number)=>{
      const p=a==='x'?buildingPoint(site,q+.257,along):buildingPoint(site,along,q+.257);return [p.x,y,p.z];
    };
    const coords=[point(.55,1.15),point(2.05,1.15),point(2.05,2.65),point(.55,2.65)];
    const u=(i%2)*.5,v=1-Math.floor(i/2)*.5;
    const tex=[[u+.008,v-.492],[u+.492,v-.492],[u+.492,v-.008],[u+.008,v-.008]];
    // orient type correctly on the two opposing faces.
    const flip=a==='x'?site.x>0:site.z<0;
    for(const k of [0,1,2,0,2,3]){pos.push(...coords[k]);uv.push(...tex[flip?[1,0,3,2][k]:k]);}
  });
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.computeVertexNormals();
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=2;
  return {geometry,texture};
}

/** Roof-mounted curved ducts, antenna masts and angled industrial supports.
 * Ducts sit on the existing solid roof equipment, not in movement lanes.
 * All geometry is baked together and no dynamic physics is introduced. */
export function roofDetails():THREE.BufferGeometry{
  const p:number[]=[],c:number[]=[];
  const append=(g:THREE.BufferGeometry,color:number)=>{
    const a=g.index?g.toNonIndexed():g;
    const pos=a.getAttribute('position'),t=new THREE.Color(color);
    for(let i=0;i<pos.count;i++){p.push(pos.getX(i),pos.getY(i),pos.getZ(i));c.push(t.r,t.g,t.b);}
    if(a!==g)a.dispose();g.dispose();
  };
  BUILDING_SITES.forEach((site,i)=>{
    const q=buildingSize(3),y=4*STOREY_HEIGHT+1.9,plant=site.interior?q*.83:q*.35,pos=buildingPoint(site,plant,plant);
    // Rounded vent and curved exhaust terminal, confined to inaccessible
    // decorative equipment on the roof. No additional walkable surface.
    const vent=new THREE.CylinderGeometry(.7,.85,.5,10);vent.translate(pos.x,y+.23,pos.z);append(vent,0x435e74);
    const hood=new THREE.CylinderGeometry(.97,.78,.18,10);hood.translate(pos.x,y+.55,pos.z);append(hood,0x98b8c8);
    const pipe=new THREE.TorusGeometry(.52,.17,5,9,Math.PI/2);pipe.rotateY(i*Math.PI/2);pipe.translate(pos.x+.85,y+.34,pos.z);append(pipe,0x718a9d);
    const pole=new THREE.CylinderGeometry(.045,.075,1.5,6);pole.translate(pos.x-.9,y+.75,pos.z+.6);append(pole,0xc5d9e4);
    const tip=new THREE.SphereGeometry(.12,6,4);tip.translate(pos.x-.9,y+1.5,pos.z+.6);append(tip,0xd7aa58);
  });
  const l=LIGHTHOUSE;
  const beacon=new THREE.CylinderGeometry(.85,1.15,.65,12);beacon.translate(l.x,l.deck+5.5+.325,l.z);append(beacon,0xe1b96a);
  const cap=new THREE.ConeGeometry(1.2,.65,12);cap.translate(l.x,l.deck+6.15+.325,l.z);append(cap,0x3e5366);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));g.computeVertexNormals();g.computeBoundingSphere();return g;
}

/** All character detail is one vertex-colored instanced accessory mesh.
 * Original snow body and collision regions remain unchanged. */
export function snowmanAccessories():THREE.BufferGeometry{
  const pieces:{g:THREE.BufferGeometry,color:number}[]=[];
  const put=(g:THREE.BufferGeometry,color:number,x=0,y=0,z=0)=>{g.translate(x,y,z);pieces.push({g,color});};
  const branch=(a:number[],b:number[],r1:number,r2:number)=>{
    const from=new THREE.Vector3(...a),to=new THREE.Vector3(...b),delta=to.clone().sub(from);
    const g=new THREE.CylinderGeometry(r2,r1,delta.length(),5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize()));
    g.translate(...from.add(to).multiplyScalar(.5).toArray());pieces.push({g,color:0x65452d});
  };
  // Tall slightly flared black silk hat with the broad curved brim of a
  // traditional snowman. The body and the head are already rounder.
  const brim=new THREE.LatheGeometry([
    new THREE.Vector2(0,0),new THREE.Vector2(.31,0),new THREE.Vector2(.47,-.04),
    new THREE.Vector2(.52,-.01),new THREE.Vector2(.51,.035),new THREE.Vector2(.31,.065),new THREE.Vector2(0,.065)
  ],24);put(brim,0x171b20,0,2.94,0);
  put(new THREE.CylinderGeometry(.36,.29,.58,20),0x1c2027,0,3.25,0);
  put(new THREE.CylinderGeometry(.308,.31,.085,20),0x30333a,0,3.015,0);
  // A wide fabric collar at the actual neck and the hanging end beside the
  // buttons, matching the classic red scarf silhouette.
  const scarf=new THREE.CylinderGeometry(.365,.395,.22,20,1,true);put(scarf,0xb82827,0,2.23,0);
  const tail=new THREE.BoxGeometry(.20,.55,.105);tail.rotateZ(-.20);put(tail,0xc6312d,.29,1.96,-.43);
  const fringe=new THREE.BoxGeometry(.22,.085,.11);fringe.rotateZ(-.20);put(fringe,0xc6312d,.345,1.70,-.43);
  const front=(y:number,x=0)=>{
    const r=Math.max(...SNOWBALLS.map(b=>Math.sqrt(Math.max(0,b.radius*b.radius-(y-b.y)**2-x*x))));
    return -r;
  };
  for(const x of [-.145,.145])put(new THREE.SphereGeometry(.076,10,7),0x1b2025,x,2.69,front(2.69,x)-.008);
  const nose=new THREE.ConeGeometry(.083,.29,12);nose.rotateX(-Math.PI/2);put(nose,0xe98b32,0,2.57,front(2.57)-.115);
  for(let i=0;i<5;i++){
    const x=(i-2)*.072,y=2.47+Math.abs(i-2)*.027;
    put(new THREE.SphereGeometry(.032,6,5),0x282b30,x,y,front(y,x)-.012);
  }
  for(const y of [1.99,1.76,1.53,1.09,.79,.49])put(new THREE.SphereGeometry(.084,9,6),0x20242a,0,y,front(y)-.025);
  // Both twig arms bend forward, with the left supporting the front and
  // the right wrapped around the grip. Keep the body silhouette clear.
  branch([-.47,1.94,-.04],[-.64,1.83,-.40],.045,.032);
  branch([-.64,1.83,-.40],[.29,1.74,-1.03],.032,.017);
  branch([.29,1.74,-1.03],[.46,1.86,-1.04],.017,.008);
  branch([.29,1.74,-1.03],[.42,1.67,-1.13],.017,.008);
  branch([.47,1.94,-.04],[.68,1.94,-.42],.043,.029);
  branch([.68,1.94,-.42],[.48,1.69,-.78],.029,.018);
  branch([.48,1.69,-.78],[.39,1.79,-.88],.018,.008);
  branch([.48,1.69,-.78],[.56,1.84,-.88],.018,.008);
  return mergeColored(pieces);
}
function mergeColored(pieces:{g:THREE.BufferGeometry,color:number}[]):THREE.BufferGeometry{
  const p:number[]=[],c:number[]=[],n:number[]=[];
  for(const {g,color} of pieces){
    const a=g.index?g.toNonIndexed():g,pos=a.getAttribute('position'),normal=a.getAttribute('normal'),t=new THREE.Color(color);
    for(let i=0;i<pos.count;i++){p.push(pos.getX(i),pos.getY(i),pos.getZ(i));c.push(t.r,t.g,t.b);n.push(normal.getX(i),normal.getY(i),normal.getZ(i));}
    if(a!==g)a.dispose();g.dispose();
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));g.computeBoundingSphere();return g;
}
export function snowmanGun(weapon:WeaponType='assault'):THREE.BufferGeometry{
  const pieces:{g:THREE.BufferGeometry,color:number}[]=[];
  const put=(g:THREE.BufferGeometry,color:number,x:number,y:number,z:number)=>{g.translate(x,y,z);pieces.push({g,color});};
  if(weapon==='rocket'){
    // Stylised game prop: bevelled rings, layered olive housing and painted shark motif.
    const tube=(front:number,rear:number,len:number,color:number,z:number)=>{const g=new THREE.CylinderGeometry(front,rear,len,16);g.rotateX(-Math.PI/2);put(g,color,0,0,z);};
    const box=(w:number,h:number,d:number,color:number,x:number,y:number,z:number)=>put(new THREE.BoxGeometry(w,h,d),color,x,y,z);
    const ring=(r:number,width:number,color:number,z:number)=>{const g=new THREE.TorusGeometry(r,width,5,16);put(g,color,0,0,z);};
    const oval=(x:number,y:number,z:number,sx:number,sy:number,sz:number,color:number)=>{const g=new THREE.SphereGeometry(1,10,6);g.scale(sx,sy,sz);put(g,color,x,y,z);};
    tube(.151,.172,.78,0x747d57,.16);
    tube(.175,.159,.37,0x4b5745,-.41);
    tube(.176,.176,.21,0x333b3d,.48);
    tube(.19,.177,.12,0x242e31,.61);
    tube(.175,.19,.065,0x78817a,.69);
    for(const z of [.39,.22,-.08,-.35,-.53])ring(z<-.3?.174:.163,.012,0x969d8c,z);
    tube(.231,.174,.18,0x343e40,-.62);
    tube(.228,.228,.055,0x727c77,-.735);
    ring(.218,.018,0x222a2d,-.77);
    tube(.106,.106,.14,0x444c50,-.81);
    tube(.18,.10,.17,0x954137,-.94);
    tube(.174,.18,.27,0xb83c36,-1.16);
    tube(.055,.174,.18,0xcf5146,-1.385);
    tube(.045,.055,.05,0x343a40,-1.50);
    ring(.125,.012,0x697278,-1.02);
    for(const side of [-1,1]){
      box(.035,.14,.53,0x38463b,side*.153,.035,-.14);
      for(let i=0;i<5;i++)box(.024,.105,.022,0x838b75,side*.18,.035,-.34+i*.07);
      for(const z of [.06,-.39])oval(side*.174,.072,z,.013,.024,.024,0x9aa29c);
      // Shark paint is decorative geometry, slightly proud of the red shell.
      oval(side*.164,-.025,-1.18,.018,.072,.145,0x292831);
      oval(side*.151,.075,-1.29,.024,.032,.063,0xf3eee3);
      oval(side*.172,.073,-1.305,.009,.018,.021,0x27292b);
      for(let i=0;i<5;i++){
        const z=-1.285+i*.043;
        for(const row of [-1,1]){
          const tooth=new THREE.BufferGeometry();
          const x=side*.185,y=row*.047-.025;
          tooth.setAttribute('position',new THREE.Float32BufferAttribute([x,y,z-.014,x,y,z+.014,x,y-row*.038,z,x,y,z-.014,x,y-row*.038,z,x,y,z+.014],3));
          tooth.computeVertexNormals();pieces.push({g:tooth,color:0xf3eee3});
        }
      }
    }
    box(.15,.085,.38,0x2b3437,0,.18,-.14);
    for(let i=0;i<6;i++)box(.17,.025,.028,0x606a65,0,.23,-.29+i*.06);
    const grip=new THREE.BoxGeometry(.12,.26,.15);grip.rotateX(-.22);put(grip,0x3f4a40,0,-.22,-.02);
    const frontGrip=new THREE.BoxGeometry(.11,.24,.14);frontGrip.rotateX(.12);put(frontGrip,0x66734f,0,-.22,-.40);
    for(let i=0;i<4;i++)box(.124,.018,.153,0x323e35,0,-.15-i*.042,-.02);
    box(.14,.035,.20,0x242d30,0,-.105,-.15);
    box(.14,.095,.028,0x242d30,0,-.15,-.25);
    return mergeColored(pieces);
  }
  const length=weapon==='sniper'?1.0:weapon==='pump'?.78:.66;
  const color=weapon==='assault'?0xb6a17d:weapon==='pump'?0x7e8054:0x50656a;
  put(new THREE.BoxGeometry(.16,.20,length),color,0,0,-.10);
  put(new THREE.BoxGeometry(.14,.12,.25),0x354353,0,.10,-.18);
  if(weapon==='assault')put(new THREE.BoxGeometry(.13,.26,.16),0x354353,0,-.17,-.20);
  if(weapon==='pump')put(new THREE.BoxGeometry(.20,.18,.32),0x414a4d,0,-.03,-.39);
  if(weapon==='sniper'){const scope=new THREE.CylinderGeometry(.065,.065,.38,8);scope.rotateX(Math.PI/2);put(scope,0x273746,0,.20,-.22);}
  const barrel=new THREE.CylinderGeometry(.045,.052,.24,8);barrel.rotateX(Math.PI/2);put(barrel,0x24313b,0,.01,-length/2-.20);
  put(new THREE.BoxGeometry(.10,.19,.13),0x664a34,0,-.14,.06);
  return mergeColored(pieces);
}

/** Recessed panel reveals, shaped entry canopies and steel bracing. These
 * are static render accents fitted to existing facade solids, not new
 * gameplay cover or objects. Different silhouettes per facility. */
export function buildingDetails():THREE.BufferGeometry{
  const pieces:{g:THREE.BufferGeometry,color:number}[]=[];
  const colors=[0x4b91a9,0x91bac9,0xb69360,0x7d8fb2];
  const put=(g:THREE.BufferGeometry,color:number,x:number,y:number,z:number)=>{g.translate(x,y,z);pieces.push({g,color});};
  const beam=(a:THREE.Vector3,b:THREE.Vector3,width:number,color:number)=>{
    const delta=b.clone().sub(a),g=new THREE.BoxGeometry(width,delta.length(),width);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize()));g.translate(...a.clone().add(b).multiplyScalar(.5).toArray());pieces.push({g,color});
  };
  BUILDING_SITES.forEach((site,index)=>{
    const other=site.axis==='x'?'z':'x';
    for(let n=0;n<4;n++){
      const q=buildingSize(n),y=n*STOREY_HEIGHT;
      const vec=(along:number,h:number,depth=.29)=>{
        const p=other==='x'?buildingPoint(site,q+depth,along):buildingPoint(site,along,q+depth);
        return new THREE.Vector3(p.x,h,p.z);
      };
      // Window frames stand within solid jambs; open centres remain open.
      for(const center of n===0?[q*.5]:[q*.22,q*.5,q*.78]){
        const half=n===0?2.73:2.13;
        for(const sign of [-1,1])beam(vec(center+sign*half,y+.08),vec(center+sign*half,y+3.9),.16,0x405869);
        beam(vec(center-half,y+3.95),vec(center+half,y+3.95),.16,colors[index]);
      }
      // The two end piers get inset ribs and diagonal braces; no adornments
      // across doorways or within the stair flight.
      for(const along of [1, q-1]){
        beam(vec(along,y+.18,.30),vec(along,y+3.8,.30),.22,0x516d81);
      }
      if(index===0||index===2){
        beam(vec(.48,y+.3,.31),vec(2.0,y+3.6,.31),.13,colors[index]);
        beam(vec(q-.48,y+.3,.31),vec(q-2.0,y+3.6,.31),.13,colors[index]);
      }
      // Slender angled canopy above the window, confined to slab/header.
      const p=vec(q*.5,y+4.08,.55);
      const canopy=new THREE.BoxGeometry(other==='x'?.85:4.5,.16,other==='x'?4.5:.85);
      if(other==='x')canopy.rotateZ(Math.sign(site.x)*.13);else canopy.rotateX(-Math.sign(site.z)*.13);
      put(canopy,colors[index],p.x,p.y,p.z);
    }
  });
  return mergeColored(pieces);
}

/** Stylized architectural kit, merged into a single static draw. Chunky
 * chamfered cornices, wood/metal braces, pitched roofs and opaque windows
 * are designed around the actual fort hulls, not new floating obstacles. */
export function fortressArt():THREE.BufferGeometry{
  const pieces:{g:THREE.BufferGeometry,color:number}[]=[];
  const add=(g:THREE.BufferGeometry,color:number,x:number,y:number,z:number)=>{
    g.translate(x,y,z);pieces.push({g,color});
  };
  BUILDING_SITES.forEach((site,index)=>{
    const q=buildingSize(3),top=4*STOREY_HEIGHT;
    const hut=buildingPoint(site,q-5,5);
    const roofColor=[0x436b86,0x517e96,0x955542,0x596d91][index];
    // Closed triangular gable, overhang and ridge cap on the solid roof.
    const shape=new THREE.Shape();shape.moveTo(-3.45,0);shape.lineTo(3.45,0);shape.lineTo(0,1.65);shape.closePath();
    const roof=new THREE.ExtrudeGeometry(shape,{depth:6.9,bevelEnabled:false,steps:1});
    roof.translate(0,0,-3.45);if(index%2)roof.rotateY(Math.PI/2);
    add(roof,roofColor,hut.x,top+3.65,hut.z);
    add(new THREE.BoxGeometry(index%2?6.95:.18,.14,index%2?.18:6.95),0xd2e0e9,hut.x,top+5.31,hut.z);
    const other=site.axis==='x'?'z':'x';
    const panel=[0x749cb6,0x89b8cf,0xc38c62,0x829ec5][index];
    const dark=0x344d64;
    for(let n=0;n<4;n++){
      const size=buildingSize(n),y=n*STOREY_HEIGHT;
      const point=(a:number,depth:number)=>other==='x'?buildingPoint(site,size+depth,a):buildingPoint(site,a,size+depth);
      const box=(a:number,h:number,w:number,height:number,depth:number,offset:number,color:number)=>{
        const p=point(a,offset);
        add(new THREE.BoxGeometry(other==='x'?depth:w,height,other==='x'?w:depth),color,p.x,h,p.z);
      };
      // Large blocks of contrasting painted facade, real recessed opening
      // frames remain; opaque inset panels are confined to closed wall spans.
      for(const a of [size*.09,size*.36,size*.64,size*.91]){
        box(a,y+2.03,2.0,2.45,.16,.32,panel);
        box(a,y+2.25,1.33,1.53,.07,.45,0x7aabc3);
        box(a,y+2.15,.12,1.83,.10,.49,dark);
      }
      // Broad projecting fascia below the balcony walking surface.
      box(size/2,y+3.96,size,.36,.65,.25,roofColor);
      // Warm lamps above each actual main/upper balcony door.
      box(size/2,y+3.60,.82,.19,.20,.38,0xf2d6a1);
      // Chunky angled supports underneath the balcony ends, above headroom.
      for(const a of [1.5,size-1.5]){
        const p=point(a,.55),g=new THREE.BoxGeometry(other==='x'?1.2:.25,.22,other==='x'?.25:1.2);
        if(other==='x')g.rotateZ(Math.sign(site.x)*.40);else g.rotateX(-Math.sign(site.z)*.40);
        add(g,roofColor,p.x,y+3.55,p.z);
      }
    }
  });
  return mergeColored(pieces);
}
