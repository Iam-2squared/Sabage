import * as THREE from 'three';
import { DISTRICTS } from './arena-layout';
import type { Obstacle } from './simulation';
function random(seed:number){let n=seed>>>0;return()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};}
function canvas(size:number){const c=document.createElement('canvas');c.width=c.height=size;return c;}
function texture(c:HTMLCanvasElement){const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t;}
export function surfaceTexture(){
  const c=canvas(128),ctx=c.getContext('2d')!,r=random(42),img=ctx.createImageData(128,128);
  for(let i=0;i<img.data.length;i+=4){const v=228+Math.floor(r()*27);img.data[i]=img.data[i+1]=img.data[i+2]=v;img.data[i+3]=255;}
  ctx.putImageData(img,0,0);const t=texture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;return t;
}
/** Painted snow terrain, district pads and soft contact shadows: no geometry
 * added to the collision field and no z-fighting with the base plane. */
export function snowTexture(obstacles:readonly Obstacle[]){
  const size=1024,c=canvas(size),ctx=c.getContext('2d')!,r=random(310),img=ctx.createImageData(size,size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4,n=(r()-.5)*7+Math.sin(x*.019+y*.008)*3+Math.sin(y*.037-x*.012)*2;
    img.data[i]=218+n;img.data[i+1]=232+n;img.data[i+2]=239+n;img.data[i+3]=255;
  }
  ctx.putImageData(img,0,0);
  const p=(v:number)=>size*(v+100)/200,sc=size/200;
  for(const d of DISTRICTS){
    const x=p(d.x-d.w/2),y=p(d.z-d.d/2),w=d.w*sc,h=d.d*sc;
    ctx.fillStyle='rgba(101,143,165,.14)';ctx.fillRect(x,y,w,h);
    ctx.strokeStyle='rgba(114,158,177,.45)';ctx.lineWidth=1.8;ctx.setLineDash([12,8]);ctx.strokeRect(x+4,y+4,w-8,h-8);ctx.setLineDash([]);
    ctx.fillStyle='rgba(63,105,125,.58)';ctx.font='bold 12px sans-serif';ctx.fillText(d.name,x+8,y+17);
  }
  // Wind streaks and small snow grains provide detail without a distracting grid.
  ctx.lineCap='round';
  for(let i=0;i<1100;i++){
    const x=r()*size,y=r()*size,l=2+r()*13;
    ctx.strokeStyle=i%3?'rgba(255,255,255,.22)':'rgba(108,153,173,.10)';ctx.lineWidth=.5+r();
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+l,y+l*.22);ctx.stroke();
  }
  const seen=new Set<string>();
  for(const b of obstacles.filter(b=>b.kind!=='ice')){
    const key=b.x+','+b.z;if(b.kind==='terrace'&&seen.has(key))continue;seen.add(key);
    const x=p(b.x-b.width/2),y=p(b.z-b.depth/2),w=b.width*sc,h=b.depth*sc;
    ctx.save();ctx.shadowColor='rgba(42,78,100,.33)';ctx.shadowBlur=9;ctx.shadowOffsetX=4;ctx.shadowOffsetY=5;
    ctx.fillStyle='rgba(77,114,134,.25)';ctx.fillRect(x,y,w,h);ctx.restore();
  }
  return texture(c);
}
export function skyDome(){
  const material=new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,depthTest:false,
    uniforms:{},
    vertexShader:'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec3 v;void main(){vec3 d=normalize(v);float t=smoothstep(-.06,.85,d.y);vec3 c=mix(vec3(.70,.81,.86),vec3(.24,.49,.67),t);float glow=pow(max(0.,dot(d,normalize(vec3(-.6,.48,.5)))),24.);c=mix(c,vec3(.98,.96,.86),glow*.55);gl_FragColor=vec4(c,1.);}'
  });
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(220,24,12),material);
  mesh.name='arctic-sky';mesh.renderOrder=-100;mesh.frustumCulled=false;return mesh;
}
