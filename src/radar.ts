import type { Actor } from './simulation';
export const RADAR_RANGE = 45;
export type RadarDot = {id:number;x:number;y:number;rear:boolean;far:boolean};
/** Camera-relative lower half diamond. Self is at its bottom vertex. Rear contacts stay on the sloping edges and retain their dimmed state. */
export function radarDots(self:Actor, actors:readonly Actor[],yaw:number):RadarDot[]{
  if(!self.alive)return [];
  const s=Math.sin(yaw),c=Math.cos(yaw);
  return actors.filter(a=>a.alive&&a.id!==self.id).map(a=>{
    const dx=a.x-self.x,dz=a.z-self.z,right=dx*c-dz*s,forward=-dx*s-dz*c;
    const distance=Math.hypot(right,forward),rear=forward<0;
    const depth=8+67*Math.min(1,distance/RADAR_RANGE);
    const edge=Math.max(0,depth*82/80-5);
    const angle=Math.atan2(right,forward);
    const lateral=Math.max(-1,Math.min(1,angle/(Math.PI/2)));
    return {id:a.id,x:90+edge*lateral,y:85-depth,rear,far:distance>RADAR_RANGE};
  });
}
export class Radar {
  private readonly nodes=new Map<number,SVGCircleElement>();
  constructor(private readonly layer:SVGGElement){}
  update(self:Actor,actors:readonly Actor[],yaw:number){
    const dots=radarDots(self,actors,yaw),ids=new Set(dots.map(d=>d.id));
    for(const[id,node]of this.nodes)if(!ids.has(id)){node.remove();this.nodes.delete(id);}
    for(const d of dots){
      let node=this.nodes.get(d.id);
      if(!node){node=document.createElementNS('http://www.w3.org/2000/svg','circle');node.setAttribute('data-actor',String(d.id));node.setAttribute('r','3.5');node.setAttribute('fill','#ff565f');this.layer.append(node);this.nodes.set(d.id,node);}
      const attrs={cx:d.x.toFixed(2),cy:d.y.toFixed(2),opacity:d.far||d.rear?'0.72':'1','data-rear':String(d.rear),'data-far':String(d.far)};
      for(const [name,value] of Object.entries(attrs))if(node.getAttribute(name)!==value)node.setAttribute(name,value);
    }
  }
}
