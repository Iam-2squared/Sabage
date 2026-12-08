import type { Obstacle } from './simulation';
export const ARENA_HALF=86;
export const ICE_HEIGHT=22;
export const ICE_THICKNESS=14;
export const DISTRICTS=[
  {x:-9,z:65,w:52,d:32,name:'NORTH / ICE YARD'},
  {x:-28,z:-64,w:52,d:32,name:'SOUTH / CONTAINER YARD'},
  {x:-38,z:24,w:35,d:28,name:'WEST / RUINS'},
  {x:39,z:-37,w:35,d:28,name:'EAST / RUINS'}
] as const;
export function footprintOverlap(a:Obstacle,b:Obstacle,clearance=0):boolean{
  return Math.abs(a.x-b.x)<(a.width+b.width)/2+clearance-1e-6 &&
    Math.abs(a.z-b.z)<(a.depth+b.depth)/2+clearance-1e-6;
}
export function isNested(a:Obstacle,b:Obstacle):boolean{
  return a.kind==='terrace'&&b.kind==='terrace'&&a.x===b.x&&a.z===b.z&&
    ((a.width>b.width&&a.depth>b.depth&&a.height<b.height)||(b.width>a.width&&b.depth>a.depth&&b.height<a.height));
}
/** Deterministic layout, shared by the authoritative Worker and client. */
export function buildArena(scattered:readonly Obstacle[]):Obstacle[]{
  const o:Obstacle[]=[];
  function add(x:number,z:number,width:number,depth:number,height:number,kind:Obstacle['kind']='cover'){
    const b={x,z,width,depth,height,kind};
    if(Math.abs(x)+width/2>82||Math.abs(z)+depth/2>82||o.some(a=>footprintOverlap(a,b,1.7)))return false;
    o.push(b);return true;
  }
  for(const [x,z] of [[-72,-28],[72,32],[0,0]]){
    const levels=x===0?[[20,.75],[14,3],[8,5.6]]:[[20,.75],[15,3],[10,5.6],[5.5,8.2],[2.5,11.5]];
    for(const [size,height] of levels)o.push({x,z,width:size,depth:size,height,kind:'terrace'});
  }
  for(let row=0;row<4;row++)for(let col=0;col<6;col++)
    add(-30+col*8+(row%2?1:0),53+row*8,col%3===0?5:3.8,row%2?3.5:4.8,[1.05,2.7,3.5,1.65,2.3][(row*2+col)%5],'dense');
  for(let row=0;row<4;row++)for(let col=0;col<6;col++)
    add(-49+col*8+(row%2?1:0),-52-row*8,col%2?4.5:3.2,row%2?3.1:4.4,[3.6,1.3,2.1,4.2,1.7,2.9][(row+col)%6],'cargo');
  for(const [cx,cz] of [[-38,24],[39,-37]])for(let row=0;row<3;row++)for(let col=0;col<4;col++)
    add(cx-12+col*8,cz-8+row*8,col%2?2:5.4,col%2?5.4:2,[2.6,3.3,1.2,4.2][(row+col)%4],'ruin');
  for(const b of scattered)add(b.x,b.z,b.width,b.depth,b.height);
  const fillers=[
    [-76,76,3,5,1.4],[76,76,5,3,2.8],[76,-76,3,5,3.8],[44,76,5,3,1.4],[44,-76,3,5,2.8],[-76,44,5,3,3.8],[-76,-76,3,5,1.4],[76,-20,5,3,2.8],[-56,60,3,5,3.8],[76,-48,5,3,1.4],[-76,-52,3,5,2.8],[64,56,5,3,3.8],[16,-76,3,5,1.4],[-76,-4,5,3,2.8]
  ];
  for(const [x,z,w,d,h] of fillers)add(x,z,w,d,h);
  // Four exact, non-overlapping collision strips, including corners. The visual
  // glacier is a single connected shell; no coplanar or intersecting wall boxes.
  const a=ARENA_HALF,t=ICE_THICKNESS;
  for(const sign of [-1,1]){
    o.push({x:sign*(a+t/2),z:0,width:t,depth:2*a,height:ICE_HEIGHT,kind:'ice'});
    o.push({x:0,z:sign*(a+t/2),width:2*(a+t),depth:t,height:ICE_HEIGHT,kind:'ice'});
  }
  return o;
}
