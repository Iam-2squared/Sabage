/** Pure cosmetic squash/stretch, independent of authoritative height,
 * velocity, hit regions and camera. A new jump interrupts any landing pose. */
export interface JumpPoseState {jump:number;land:number;alive:boolean;age:number;phase:'idle'|'takeoff'|'land'}
export interface JumpPoseInput {jumpSerial?:number;landSerial?:number;alive:boolean;vy:number}
export function updateJumpPose(previous:JumpPoseState|undefined,a:JumpPoseInput,dt:number):JumpPoseState{
  const jump=a.jumpSerial??0,land=a.landSerial??0;
  if(!previous||!a.alive||!previous.alive||jump<previous.jump||land<previous.land)
    return {jump,land,alive:a.alive,age:0,phase:'idle'};
  if(jump>previous.jump)return {jump,land,alive:true,age:0,phase:'takeoff'};
  if(land>previous.land)return {jump,land,alive:true,age:0,phase:'land'};
  const age=previous.age+Math.max(0,Math.min(dt,.1));
  const phase=age>=(previous.phase==='takeoff'?.27:.34)?'idle':previous.phase;
  return {jump,land,alive:true,age,phase};
}
function sample(keys:readonly (readonly [number,number])[],t:number):number{
  for(let i=1;i<keys.length;i++){
    const [end,y]=keys[i],[start,x]=keys[i-1];
    if(t<=end){const p=Math.max(0,(t-start)/(end-start)),e=p*p*(3-2*p);return x+(y-x)*e;}
  }return 1;
}
const TAKEOFF=[[0,.78],[.045,.74],[.13,1.18],[.21,1.11],[.27,1.045]] as const;
const LAND=[[0,.70],[.055,.64],[.18,1.07],[.34,1]] as const;
export function jumpVisualScale(state:JumpPoseState,vy:number):{x:number;y:number}{
  // Slight elongation in flight; a quick spring-like release on impact.
  const y=state.phase==='takeoff'?sample(TAKEOFF,state.age):state.phase==='land'?sample(LAND,state.age):1+Math.min(.08,Math.abs(vy)*.009);
  return {x:1/Math.sqrt(y),y};
}
