import type { Actor } from './simulation';
type Project=(actor:Actor)=>{x:number;y:number}|null;
/** Reuse a single cheap DOM element per named, connected player. */
export class NameLabels{
  private nodes=new Map<number,HTMLSpanElement>();
  constructor(private root:HTMLElement){}
  clear(){this.root.replaceChildren();this.nodes.clear();}
  update(actors:readonly Actor[],self:number,scoped:boolean,project:Project){
    const ids=new Set<number>();
    for(const a of actors){
      if(!a.alive||!a.displayName||(a.id===self&&scoped))continue;
      ids.add(a.id);
      let node=this.nodes.get(a.id);
      if(!node){node=document.createElement('span');node.className='player-name';node.dataset.actor=String(a.id);this.root.append(node);this.nodes.set(a.id,node);}
      if(node.textContent!==a.displayName)node.textContent=a.displayName;
      node.classList.toggle('own-name',a.id===self);
      const pos=project(a);if(node.hidden!==!pos)node.hidden=!pos;
      if(pos){const transform=`translate(${pos.x}px,${pos.y}px) translate(-50%,-100%)`;if(node.style.transform!==transform)node.style.transform=transform;}
    }
    for(const [id,node]of this.nodes)if(!ids.has(id)){node.remove();this.nodes.delete(id);}
  }
}
