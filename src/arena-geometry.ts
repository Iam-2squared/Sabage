import * as THREE from 'three';
import type { Obstacle } from './simulation';
import { ARENA_HALF, ICE_HEIGHT } from './arena-layout';
type V=[number,number,number];
class Surface {
  positions:number[]=[]; colors:number[]=[]; uv:number[]=[];
  tri(a:V,b:V,c:V,color:number,shade=1){
    const col=new THREE.Color(color).multiplyScalar(shade);
    const n=new THREE.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]).cross(new THREE.Vector3(c[0]-a[0],c[1]-a[1],c[2]-a[2]));
    for(const v of [a,b,c]){
      this.positions.push(...v);this.colors.push(col.r,col.g,col.b);
      if(Math.abs(n.y)>Math.abs(n.x)+Math.abs(n.z))this.uv.push(v[0]/4,v[2]/4);
      else this.uv.push((Math.abs(n.x)>Math.abs(n.z)?v[2]:v[0])/4,v[1]/4);
    }
  }
  quad(a:V,b:V,c:V,d:V,col:number,shade=1){this.tri(a,b,c,col,shade);this.tri(a,c,d,col,shade);}
  geometry(){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.positions,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    g.computeVertexNormals();g.computeBoundingSphere();return g;
  }
}
function top(s:Surface,x1:number,x2:number,z1:number,z2:number,y:number,color:number){
  if(x2-x1<1e-6||z2-z1<1e-6)return;
  s.quad([x1,y,z1],[x1,y,z2],[x2,y,z2],[x2,y,z1],color);
}
/** Render only exposed surfaces of the nested terraces. The simulation may use
 * nested solid boxes for support/collision, but their shared volume is never drawn. */
export function coverGeometry(obstacles:readonly Obstacle[]){
  const s=new Surface(),blocks=obstacles.filter(o=>o.kind!=='ice');
  for(const [i,o] of blocks.entries()){
    const {x,z,width:w,depth:d,height:h}=o,x1=x-w/2,x2=x+w/2,z1=z-d/2,z2=z+d/2;
    const stack=blocks.filter(b=>o.kind==='terrace'&&b.kind==='terrace'&&b.x===x&&b.z===z).sort((a,b)=>a.height-b.height);
    const j=stack.indexOf(o),lower=j>0?stack[j-1]:null,upper=j>=0?stack[j+1]:null,base=lower?.height??0;
    const side=o.kind==='terrace'?0x527888:o.kind==='cargo'?0x567b83:o.kind==='dense'?0x79a2b6:o.kind==='ruin'?0x667b88:[0x688f9c,0x5c8291,0x7897a0][i%3];
    const snow=o.kind==='cargo'?0xc4d8de:o.kind==='ruin'?0xd2e3e8:0xe3f1f4;
    const corners:[[number,number],[number,number],[number,number],[number,number]]=[[x1,z1],[x2,z1],[x2,z2],[x1,z2]];
    // Segmented facade bands and vertical panel joints are geometry colors, not
    // overlapping decals. Each panel covers its exact share of the wall once.
    for(let face=0;face<4;face++){
      const a=corners[face],b=corners[(face+1)%4],len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const count=Math.max(1,Math.ceil(len/(o.kind==='cargo'?1.3:3.2)));
      const point=(t:number,y:number):V=>[a[0]+(b[0]-a[0])*t,y,a[1]+(b[1]-a[1])*t];
      const rim=Math.min(.16,(h-base)*.16),foot=Math.min(.12,(h-base)*.12);
      for(let k=0;k<count;k++){
        const t0=k/count,t1=(k+1)/count,edge=Math.min(.07/len,(t1-t0)*.12);
        const band=(u:number,v:number,y0:number,y1:number,c:number,shade:number)=>{if(v>u&&y1>y0)s.quad(point(v,y0),point(u,y0),point(u,y1),point(v,y1),c,shade);};
        band(t0,t1,base,base+foot,0x415e70,.96);
        band(t0,t0+edge,base+foot,h-rim,0x456675,.93);
        band(t0+edge,t1,base+foot,h-rim,side,.94+((i+k+face)%5)*.025);
        band(t0,t1,h-rim,h,snow,.92);
      }
    }
    if(upper){
      const ux1=upper.x-upper.width/2,ux2=upper.x+upper.width/2,uz1=upper.z-upper.depth/2,uz2=upper.z+upper.depth/2;
      top(s,x1,ux1,z1,z2,h,snow);top(s,ux2,x2,z1,z2,h,snow);
      top(s,ux1,ux2,z1,uz1,h,snow);top(s,ux1,ux2,uz2,z2,h,snow);
    }else top(s,x1,x2,z1,z2,h,snow);
  }
  return s.geometry();
}
/** One continuous faceted glacier shell. Exact inner wall matches collision;
 * the sculpted ridge grows outwards, never projects into playable ground. */
export function glacierGeometry(){
  const s=new Surface(),a=ARENA_HALF,n=18;
  const points:V[]=[];
  for(let side=0;side<4;side++)for(let i=0;i<n;i++){
    const q=-a+2*a*i/n;
    points.push(side===0?[q,0,-a]:side===1?[a,0,q]:side===2?[-q,0,a]:[-a,0,-q]);
  }
  const ring=(i:number,level:number):V=>{
    const p=points[i%points.length],k=i%points.length;
    const noise=.5+.5*Math.sin(k*2.31+1.2);
    if(level===0)return [p[0],0,p[2]];
    if(level===1)return [p[0],5+noise*3,p[2]];
    if(level===2)return [p[0],ICE_HEIGHT,p[2]];
    if(level===3){const r=1.07+noise*.035;return[p[0]*r,23+noise*11,p[2]*r];}
    return[p[0]*1.24,0,p[2]*1.24];
  };
  const palette=[0x6fa9c4,0x8fc3d7,0xa5d3e4,0x79b7d3,0xb9ddea];
  for(let i=0;i<points.length;i++)for(let l=0;l<4;l++){
    const a0=ring(i,l),b0=ring(i+1,l),c0=ring(i+1,l+1),d0=ring(i,l+1);
    const col=l===0?0x83b2c5:l===1?palette[i%5]:l===2?0xd2e8ef:0xa9cbd9;
    s.tri(a0,b0,c0,col,.91+((i*3+l)%5)*.035);s.tri(a0,c0,d0,col,.96+((i*7+l)%4)*.035);
  }
  return s.geometry();
}
