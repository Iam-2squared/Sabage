import * as THREE from 'three';
import { SNOWBALLS, BUILDING_SITES, buildingPoint, buildingSize, STOREY_HEIGHT, LIGHTHOUSE, type Obstacle } from './simulation';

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
  const ribbon=(path:number[][],width:number,color:number,y:number)=>{
    for(let i=1;i<path.length;i++){
      const [x,z]=path[i-1],[u,v]=path[i],len=Math.hypot(u-x,v-z),dx=-(v-z)/len*width/2,dz=(u-x)/len*width/2;
      quad([x-dx,y,z-dz],[x+dx,y,z+dz],[u+dx,y,v+dz],[u-dx,y,v-dz],color);
    }
  };
  // A connected network of packed-snow service roads, not scattered props.
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const road=[[sx*60,sz*53],[sx*47,sz*38],[sx*28,sz*21],[sx*15,sz*12]];
    ribbon(road,7.6,0xa5b9c6,.013);
    ribbon(road,6.4,0x839eaf,.014);
    for(let i=1;i<road.length;i++){
      const [x,z]=road[i-1],[u,v]=road[i],len=Math.hypot(u-x,v-z);
      for(let j=2;j<len-1;j+=5){
        const t=j/len,dx=(u-x)/len,dz=(v-z)/len,px=x+(u-x)*t,pz=z+(v-z)*t;
        quad([px-dz*.12,.018,pz+dx*.12],[px+dz*.12,.018,pz-dx*.12],[px+dx*2+dz*.12,.018,pz+dz*2-dx*.12],[px+dx*2-dz*.12,.018,pz+dz*2+dx*.12],0xc9dce3);
      }
    }
  }
  // Broad central landing plaza, exposed snow border and directional markings.
  rect(0,10,26,12,0xa9bdc9,.013);rect(0,10,23,9,0x8ea8b9,.014);
  for(const x of [-10,10])for(let i=0;i<5;i++)rect(x,6+i*2,.25,1.05,0xe3eef3,.018);
  // Two real route entrances are highlighted with painted threshold strips.
  for(const x of [-72,72])for(let i=0;i<5;i++)rect(x+(i-2)*.8,x<0?-28:32,.45,3.2,0xd0b36f,.019);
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
    // Ground approach apron; striped loading thresholds are visible from sky.
    const p=buildingPoint(site,37,16);
    rect(p.x,p.z,5,11,0x9aafbc,.014);
    for(let i=0;i<5;i++)rect(p.x,p.z+(i-2)*1.6,4,.35,accent[index],.018);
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
    const a=site.axis==='x'?'z':'x',q=32;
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
    const q=buildingSize(3),y=4*STOREY_HEIGHT+1.9,pos=buildingPoint(site,q*.35,q*.35);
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
