import * as THREE from 'three';
import { SNOWBALLS, type Obstacle } from './simulation';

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
        for(const k of (sign>0?[0,1,2,0,2,3]:[0,2,1,0,3,2])){
          const p=[0,0,0],n=[0,0,0];
          p[axis]=plane;p[u]=points[k][0];p[v]=points[k][1];n[axis]=sign;
          positions.push(...p);normals.push(...n);
          if(style==='legacy')uv.push((p[u]-a.min[u])/(a.max[u]-a.min[u]),(p[v]-a.min[v])/(a.max[v]-a.min[v]));
          else if(axis===1)uv.push(p[0]/8,p[2]/8);
          else uv.push(p[axis===0?2:0]/(style==='industrial'?5:10),p[1]/(style==='industrial'?3:8));
          const b=boxes[i],depth=Math.max(0,Math.min(1,(p[1]-(b.bottom??0))/Math.max(.01,b.height-(b.bottom??0))));
          const shade=style==='legacy'?1:axis===1?(sign>0?1.12:.52):style==='ice'?.72+depth*.27:style==='industrial'?.78+depth*.18:.92;
          colors.push(c.r*shade,c.g*shade,c.b*shade);
        }
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.computeBoundingSphere();return g;
}

/** A continuous snow silhouette: blend only the necks of the original
 * three spherical regions, with a subtle broadening near the settled base.
 * The collision model remains the original SNOWBALLS in simulation.ts. */
export function snowmanGeometry():THREE.LatheGeometry{
  const profile:THREE.Vector2[]=[new THREE.Vector2(0,0)];
  for(let i=0;i<=48;i++){
    const y=2.73*(.5-.5*Math.cos(Math.PI*i/48));
    const radii=SNOWBALLS.map(b=>Math.sqrt(Math.max(0,b.radius*b.radius-(y-b.y)**2)));
    // Replace the lower ball with a wide, settled snow mound whose underside
    // is flat on the ground. Upper lobes still follow the original silhouette.
    radii[0]=.76*Math.pow(Math.max(0,1-(y/1.31)**2),.8);
    let r=Math.max(...radii);
    for(let j=0;j<radii.length-1;j++){
      const a=radii[j],b=radii[j+1];
      if(a>0&&b>0){const blend=Math.max(0,.15-Math.abs(a-b));r=Math.max(r,Math.max(a,b)+blend*blend/.6);}
    }
    profile.push(new THREE.Vector2(i===48?0:r,y));
  }
  return new THREE.LatheGeometry(profile,16);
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
  const palette=[new THREE.Color(0x406e91),new THREE.Color(0x679bbd),new THREE.Color(0x9cc9e1),new THREE.Color(0xe0eef5)];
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
      const inset=i===0||i===N||h<=5?0:Math.min(10,(h-5)*.18)*(.50+.48*rough);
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
