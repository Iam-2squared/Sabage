import type { Actor,Shot,Vec3 } from './simulation';
type Label={node:HTMLSpanElement;id:number;anchor:Vec3;age:number;lane:number};
type Project=(p:Vec3)=>{x:number;y:number}|null;
/** A bounded 2D overlay: no new WebGL textures or draw calls. */
export class DamageLabels{
  private items:Label[]=[];
  constructor(private root:HTMLElement){}
  clear(){for(const item of this.items)item.node.remove();this.items=[];}
  add(shots:readonly Shot[],self:number){
    for(const s of shots){
      if(s.shooterId!==self||s.hitId===null||!s.hitHead||!Number.isFinite(s.damage)||s.damage!<=0)continue;
      if(this.items.length>=12)this.items.shift()!.node.remove();
      const node=document.createElement('span');
      node.className='damage-number '+((s.shieldDamage??0)>0?'shield-damage':'hp-damage');
      node.textContent=String(Math.round(s.damage!));
      node.dataset.target=String(s.hitId);this.root.append(node);
      const lane=this.items.filter(i=>i.id===s.hitId).length%3;
      this.items.push({node,id:s.hitId,anchor:{...s.hitHead},age:0,lane});
    }
  }
  update(dt:number,actors:readonly Actor[],project:Project){
    for(let i=this.items.length-1;i>=0;i--){
      const item=this.items[i];item.age+=Math.max(0,dt);
      if(item.age>=.9){item.node.remove();this.items.splice(i,1);continue;}
      const target=actors.find(a=>a.id===item.id);
      if(target?.alive)item.anchor={x:target.x,y:target.y+2.95,z:target.z};
      const pos=project(item.anchor);item.node.hidden=!pos;
      if(!pos)continue;
      const x=pos.x+(item.lane===1?-13:item.lane===2?13:0),y=pos.y-item.age*30-item.lane*8-(target?.displayName?22:0);
      item.node.style.transform=`translate(${x}px,${y}px) translate(-50%,-100%)`;
      item.node.style.opacity=String(Math.min(1,(.9-item.age)/.24));
    }
  }
}
