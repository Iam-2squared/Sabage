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
export function solidSurface(boxes:readonly Obstacle[],color:(o:Obstacle,i:number)=>number):THREE.BufferGeometry{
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
          uv.push((p[u]-a.min[u])/(a.max[u]-a.min[u]),(p[v]-a.min[v])/(a.max[v]-a.min[v]));
          colors.push(c.r,c.g,c.b);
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
