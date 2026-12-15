import { ARC_DROP, arcPoint, arcIntervals, arcSphere, groundDistance } from './arc';
/** The shared simulation owns all gameplay and hit validation. */
export interface Vec3 { x: number; y: number; z: number }
export interface Obstacle { x: number; z: number; width: number; depth: number; height: number; bottom?: number; finish?: 'command' | 'research' | 'warehouse' | 'trim' | 'roof' | 'beacon' | 'beaconBand' | 'lantern' | 'balcony' | 'accent' | 'brick' | 'timber' | 'bluePanel' | 'sandPanel' | 'roofTile'; kind?: 'ice' | 'terrace' | 'dense' | 'floating' | 'concrete' | 'metal' | 'container' | 'beam' | 'platform' | 'shelter' }
export interface Crystal { id: number; x: number; z: number }
export const KILLCAM_SECONDS = 5;
export const KILL_FEED_SECONDS = 8;
export interface KillEvent { id:number; killerId:number; victimId:number; killerName:string; victimName:string; at:number }
export interface DeathInfo { event:KillEvent; respawnAt:number }
export type WeaponType='assault'|'pump'|'sniper'|'rocket';
export const ROCKET_SPLASH_RADIUS=7;
export type FireCooldown={remaining:number;duration:number};
export const WEAPONS={assault:{interval:.17,body:26,head:52,pellets:1,range:Infinity,spread:0},pump:{interval:.85,body:32,head:44,pellets:5,range:28,spread:.055},sniper:{interval:1.35,body:85,head:150,pellets:1,range:Infinity,spread:0},rocket:{interval:2.4,body:110,head:110,pellets:1,range:Infinity,spread:0}} as const;
/** Pump damage is full through 5m, then drops sharply; other weapons are unchanged. */
export function pelletDamage(weapon:WeaponType,headshot:boolean,distance:number):number{
  const stats=WEAPONS[weapon],base=headshot?stats.head:stats.body;
  if(weapon!=='pump')return base;
  if(distance>=stats.range)return 0;
  const multiplier=distance<=5?1:distance<=20?1-.75*(distance-5)/15:.25*(1-(distance-20)/8);
  return Math.max(1,Math.round(base*multiplier));
}
export function validWeapon(v:unknown):WeaponType{return v==='pump'||v==='sniper'||v==='rocket'?v:'assault';}
export interface Actor {
  weapon?:WeaponType; sneaking?:boolean;
  /** Presentation event counters; no influence on physics or damage. */
  jumpSerial?:number; landSerial?:number;
  id: number; isPlayer: boolean; displayName?: string; x: number; z: number; yaw: number; y: number; vy: number;
  hp: number; shield: number; shotsFired: number; alive: boolean; kills: number; death?:DeathInfo;
}
export interface Shot { from: Vec3; to: Vec3; shooterId: number; hitId: number | null; headshot: boolean; damage?: number; shieldDamage?: number; hitHead?: Vec3; arcRise?: number; weapon?: WeaponType; impact?:boolean }
export interface PlayerInput {
  moveX: number; moveZ: number; yaw: number; pitch: number;
  shoot: boolean; sprint: boolean; sneak?:boolean; jump?: boolean; skipDeathId?:number; weapon?:WeaponType; firstPerson?:boolean;
  /** Optional camera centre ray. The muzzle still checks cover independently. */
  aimOrigin?: Vec3; aimDirection?: Vec3;
}
export interface Result { won: boolean; rank: number }
export const SNOWBALLS = [
  { y: .79, radius: .87, head: false },
  { y: 1.83, radius: .57, head: false },
  { y: 2.60, radius: .43, head: true },
] as const;
export const MAX_SHIELD = 100;
export const CRYSTAL_VALUE = 10;
export const CRYSTAL_INTERVAL = 10;
export const MAX_CRYSTALS = 90;
export const BODY_DAMAGE = 26;
export const HEAD_DAMAGE = 52;
export const WALK_SPEED = 6.3;
export const SPRINT_SPEED = 10.2;
export const SNEAK_SPEED = 3.2;
export const JUMP_SPEED = 11.8;
export const SNEAK_SCALE = .8;
export const MELT_BASE={y:.18,radius:.86,verticalScale:.38,head:false} as const;
const HIT_REGIONS=[...SNOWBALLS,MELT_BASE] as const;
export function postureScale(a:Actor):number{return a.sneaking?SNEAK_SCALE:1;}
export function movementSpeed(input:PlayerInput):number{return input.sneak?SNEAK_SPEED:input.sprint?SPRINT_SPEED:WALK_SPEED;}
export const MAP_HALF_SIZE = 74;
export const ONLINE_HALF_SIZE = 86;
export const ARENA_MAP_VERSION = '24';
export const TIER_HEIGHTS=[0,16,40] as const;
export const PARKOUR_STEPS=12;
export const PARKOUR_TOP=16;
export const BODY_HEIGHT=SNOWBALLS[2].y+SNOWBALLS[2].radius;
export const NAME_HEIGHT=3.70;
export const INITIAL_RADIUS = 64;
export const ZONE_DELAY = 18;
export const MATCH_SECONDS = 185;
export const IDLE_INPUT: PlayerInput = { moveX: 0, moveZ: 0, yaw: 0, pitch: 0, shoot: false, sprint: false };
export const BODY_RADIUS = .74;

interface Brain { cooldown: number; targetId: number; rethink: number; strafe: number; stuck: number }
export interface RayHit { distance: number; actor: Actor | null; headshot: boolean }

export function direction(yaw: number, pitch = 0): Vec3 {
  return { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
}
function normalise(v: Vec3): Vec3 {
  const d = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / d, y: v.y / d, z: v.z / d };
}
function at(origin: Vec3, ray: Vec3, distance: number): Vec3 {
  return { x: origin.x + ray.x * distance, y: origin.y + ray.y * distance, z: origin.z + ray.z * distance };
}
/** Distance to an individual snowball. Rays are expected to be normalised. */
export function raySphere(origin: Vec3, ray: Vec3, center: Vec3, radius: number): number {
  const x = origin.x - center.x, y = origin.y - center.y, z = origin.z - center.z;
  const b = x * ray.x + y * ray.y + z * ray.z;
  const c = x * x + y * y + z * z - radius * radius;
  const discriminant = b * b - c;
  if (discriminant < 0) return Infinity;
  const root = Math.sqrt(discriminant), near = -b - root, far = -b + root;
  return far < 0 ? Infinity : Math.max(0, near);
}
/** A slab intersection also handles rays parallel to a wall. */
export function rayObstacle(origin: Vec3, ray: Vec3, box: Obstacle): number {
  let near = 0, far = Infinity;
  const mins = [box.x - box.width / 2, box.bottom??0, box.z - box.depth / 2];
  const maxs = [box.x + box.width / 2, box.height, box.z + box.depth / 2];
  const starts = [origin.x, origin.y, origin.z], dirs = [ray.x, ray.y, ray.z];
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(dirs[axis]) < 1e-9) {
      if (starts[axis] < mins[axis] || starts[axis] > maxs[axis]) return Infinity;
    } else {
      let a = (mins[axis] - starts[axis]) / dirs[axis], b = (maxs[axis] - starts[axis]) / dirs[axis];
      if (a > b) [a, b] = [b, a];
      near = Math.max(near, a); far = Math.min(far, b);
      if (near > far) return Infinity;
    }
  }
  return far < 0 ? Infinity : near;
}

export function circleTouchesObstacle(x: number, z: number, radius: number, box: Obstacle): boolean {
  const nearestX = Math.max(box.x - box.width / 2, Math.min(x, box.x + box.width / 2));
  const nearestZ = Math.max(box.z - box.depth / 2, Math.min(z, box.z + box.depth / 2));
  return (x - nearestX) ** 2 + (z - nearestZ) ** 2 < radius ** 2;
}

/** Rectangular metal/concrete elements use identical visible and solid bounds. */
export function isArtificial(o:Obstacle):boolean {
  return o.kind==='concrete'||o.kind==='metal'||o.kind==='container'||o.kind==='beam'||o.kind==='platform'||o.kind==='shelter';
}
export function isParkour(o:Obstacle):boolean {return o.kind==='beam'||o.kind==='platform';}
function part(x:number,z:number,width:number,depth:number,bottom:number,height:number,kind:NonNullable<Obstacle['kind']>):Obstacle{
  return {x,z,width,depth,bottom,height,kind};
}
/** Four distinct industrial clusters: open warehouses and raised steel gantries.
 * Doorways and windows are actual gaps, never invisible collision planes. */
export function industrialDistricts():Obstacle[]{
  const out:Obstacle[]=[];
  for(const [x,z] of [[-65,-55],[65,55],[-65,55],[65,-55]]){
    const shed=x*z>0;
    if(shed){
      // Rear wall, side walls and a front opening under a lintel.
      out.push(part(x,z-5,12,.55,0,4.5,'concrete'),
        part(x-6,z,.55,9.4,0,4.5,'concrete'),
        part(x+6,z,.55,9.4,0,4.5,'concrete'),
        part(x-4,z+5,4,.55,0,4.5,'concrete'),
        part(x+4,z+5,4,.55,0,4.5,'concrete'),
        part(x,z+5,4,.55,3.5,4.5,'metal'),
        // Partial roof, leaving the front half open.
        part(x,z-2.5,12.55,5.55,4.5,4.85,'metal'));
    }else{
      // Walk-through gantry: four posts and four overhead cross members.
      for(const dx of [-5,5])for(const dz of [-4,4])
        out.push(part(x+dx,z+dz,.65,.65,0,5.3,'metal'));
      for(const dz of [-4,4])out.push(part(x,z+dz,10.65,.65,5.3,5.8,'metal'));
      for(const dx of [-5,5])out.push(part(x+dx,z,.65,7.35,5.3,5.8,'metal'));
      out.push(part(x,z,2.4,5.5,0,2.6,'container'));
    }
    // Freight containers and waist-high manufactured barriers, with open lanes.
    out.push(part(x-9,z+9,3,6,0,2.7,'container'),
      part(x+9,z-9,3,6,0,2.7,'container'),
      part(x,z+11,5,.65,0,1.15,'concrete'));
  }
  return out;
}
/** A sparse 16m second tier, not a continuous floor. Thin square-section
 * steel beams, rectangular plates, and junction pads are separate solid volumes. */
function tierPart(x:number,z:number,h:number,i:number,axis:'x'|'z',junction=false):Obstacle{
  const beam=!junction&&i%3===1;
  const size= junction?4.8:i%3===2?3.4:4.2;
  return part(x,z,beam?(axis==='x'?4.8:.9):size,
    beam?(axis==='z'?4.8:.9):(junction?4.8:i%3===2?2.5:size),
    h-(beam ? .42 : .55),h,beam?'beam':'platform');
}
/** Both existing fortress summits are entrances; the first two steps rise,
 * then the route stays on the same second-tier elevation. */
export function parkourRoute(side:-1|1):Obstacle[]{
  const z=side===-1?-28:32;
  return Array.from({length:PARKOUR_STEPS},(_,k)=>{
    const i=k+1;
    return tierPart(side*(72-6*i),z,Math.min(PARKOUR_TOP,11.5+2*i),i,'x',i===8||i===12);
  });
}
/** Center cross-link and two side loops. All nodes remain separated by
 * real gaps, with multiple routes and uninterrupted ground access below. */
export function secondTier():Obstacle[]{
  const out=[...parkourRoute(-1),...parkourRoute(1)];
  for(let i=1;i<10;i++)out.push(tierPart(0,-28+6*i,PARKOUR_TOP,i,'z'));
  for(const side of [-1,1] as const){
    const z0=side===-1?-28:32;
    for(let i=1;i<=10;i++)
      out.push(tierPart(side*24,z0-side*6*i,PARKOUR_TOP,i,'z',i===10));
    for(let i=1;i<4;i++)
      out.push(tierPart(side*(24-6*i),z0-side*60,PARKOUR_TOP,i,'x'));
  }
  return out;
}

/** Two independent, climbable extensions of the original second-tier routes.
 * Each ascent uses 5m jumps / 2m rises, then a long horizontal traverse.
 * All beams and platforms retain their real, finite collision volumes. */
export function upperRoute(side:-1|1):Obstacle[]{
  const z=side===-1?-28:32, highZ=z+side*30;
  const out:Obstacle[]=[];
  for(let i=1;i<=6;i++)out.push(tierPart(0,z+side*5*i,16+2*i,i,'z',i===6));
  for(let i=1;i<=5;i++)out.push(tierPart(side*6*i,highZ,28,i,'x',i===3||i===5));
  for(let i=1;i<=6;i++)out.push(tierPart(side*(30+5*i),highZ,28+2*i,i,'x',i===6));
  for(let i=1;i<=5;i++)out.push(tierPart(side*60,highZ-side*6*i,40,i,'z',i===3||i===5));
  for(let i=1;i<=5;i++)out.push(tierPart(side*(60-6*i),z,40,i,'x',i===5));
  return out;
}
export function upperTiers():Obstacle[]{return [...upperRoute(-1),...upperRoute(1)];}

/** Snow-block shelters with a stepped dome, solid side/rear walls and a real
 * open doorway. Axis-aligned roof courses and walls are rendered exactly as
 * their collision boxes. No damage immunity or invisible barriers. */
export type ShelterSite={x:number;z:number;y:number;facing:0|1|2|3};
export function shelter(site:ShelterSite):Obstacle[]{
  const {x,z,y,facing}=site,out:Obstacle[]=[];
  function block(dx:number,dz:number,w:number,d:number,lo:number,hi:number){
    const turns=[[dx,dz], [dz,-dx], [-dx,-dz], [-dz,dx]][facing];
    out.push(part(x+turns[0],z+turns[1],facing%2?d:w,facing%2?w:d,y+lo,y+hi,'shelter'));
  }
  if(y>0){
    block(0,0,7.2,7.2,-.55,0);
    // A narrow continuous entry bridge makes the shelter reachable on foot.
    // Jumping into the stepped roof would otherwise mantle onto its top.
    block(0,4.7,2.7,3.0,-.55,0);
  }
  block(0,-2.8,5.6,.7,0,3.45);
  for(const sign of [-1,1]){
    block(sign*2.8,0,.7,5.6,0,3.45);
    block(sign*2.25,2.8,1.8,.7,0,3.45);
  }
  block(0,0,6.6,6.6,3.45,3.95);
  block(0,0,5.1,5.1,3.95,4.55);
  block(0,0,3.4,3.4,4.55,5.1);
  block(0,0,1.7,1.7,5.1,5.5);
  return out;
}
export function upperShelterSites():ShelterSite[]{
  const out:ShelterSite[]=[];
  for(const side of [-1,1] as const){
    const z=side===-1?-28:32,highZ=z+side*30;
    out.push({x:side*24,z:z+side*7,y:16,facing:side===-1?0:2},
      {x:side*53,z:highZ-side*18,y:40,facing:side===-1?3:1});
  }
  return out;
}
export function groundShelterSites(existing:readonly Obstacle[]):ShelterSite[]{
  const sites:ShelterSite[]=[];
  for(const sx of [-1,1])for(const sz of [-1,1]){
    // Reserve a clear entrance and a walkable strip around the hut.
    search:for(const ax of [74,62,50,38,26,14])for(const az of [44,20,8,56,68,32]){
      const x=sx*ax,z=sz*az;
      if(existing.some(b=>(b.bottom??0)<6&&Math.abs(b.x-x)<b.width/2+4.5&&Math.abs(b.z-z)<b.depth/2+5.5))continue;
      if(sites.some(s=>Math.hypot(s.x-x,s.z-z)<12))continue;
      sites.push({x,z,y:0,facing:0});break search;
    }
  }
  return sites;
}

export const STOREY_HEIGHT=4.2;
export const BUILDING_SITES=[
  {id:'command',x:-66,z:-66,width:40,depth:40,storeys:4,axis:'x',start:6.5,dir:1,interior:true},
  {id:'research',x:66,z:-66,width:40,depth:40,storeys:4,axis:'z',start:19,dir:-1,interior:false},
  {id:'warehouse',x:-66,z:66,width:40,depth:40,storeys:4,axis:'z',start:5,dir:1,interior:false},
  {id:'command',x:66,z:66,width:40,depth:40,storeys:4,axis:'x',start:18,dir:-1,interior:true},
] as const;
export type BuildingSite=typeof BUILDING_SITES[number];
export function buildingSize(level:number):number{return 40-3*level;}
export function buildingPoint(site:BuildingSite,u:number,v:number){
  return {x:Math.sign(site.x)*(86-u),z:Math.sign(site.z)*(86-v)};
}
export function stairPoint(site:BuildingSite,normal:number,along:number){
  return site.axis==='x'?buildingPoint(site,normal,along):buildingPoint(site,along,normal);
}
export function stairNormal(site:BuildingSite,level:number):number{return site.interior?(level%2===0?10:20):buildingSize(level)+1.9;}
export function buildingStairs(site:BuildingSite,level:number):Obstacle[]{
  const y=level*STOREY_HEIGHT,out:Obstacle[]=[];
  const step=(along:number,length:number,top:number,width=3.4):Obstacle=>{
    const {x,z}=stairPoint(site,stairNormal(site,level),along);
    return {...part(x,z,site.axis==='x'?width:length,site.axis==='x'?length:width,Math.max(0,top-.35),top,'metal'),finish:'trim'};
  };
  if(level>0)out.push(step(site.start,1.6,y,3.8));
  for(let i=0;i<6;i++)out.push(step(site.start+site.dir*(1.5+i*1.4),1.4,y+(i+1)*.7));
  out.push(step(site.start+site.dir*11.1,3.8,y+STOREY_HEIGHT,3.8));
  return out;
}
export function largeBuilding(site:BuildingSite):Obstacle[]{
  const out:Obstacle[]=[];
  const add=(u:number,v:number,w:number,d:number,lo:number,hi:number,k:'concrete'|'metal',f:Obstacle['finish']=site.id)=>{
    const {x,z}=buildingPoint(site,u,v);out.push({...part(x,z,w,d,lo,hi,k),finish:f});
  };
  const face=(axis:'x'|'z',normal:number,along:number,length:number,thick:number,lo:number,hi:number,k:'concrete'|'metal',f:Obstacle['finish']=site.id)=>{
    if(length<=.001)return;
    if(axis==='x')add(normal,along,thick,length,lo,hi,k,f);else add(along,normal,length,thick,lo,hi,k,f);
  };
  const gaps=(axis:'x'|'z',q:number,openings:number[],half:number,y:number,top:number,sill=0)=>{
    let prev=0;
    for(const center of [...openings].sort((a,b)=>a-b)){
      const l=center-half,r=center+half;
      face(axis,q,(prev+l)/2,l-prev,.5,y,top,'concrete');
      face(axis,q,center,half*2,.5,y+3.9,top,'metal','accent');
      if(sill>0)face(axis,q,center,half*2,.5,y,y+sill,'concrete');
      prev=r;
    }
    face(axis,q,(prev+q)/2,q-prev,.5,y,top,'concrete');
  };
  for(let n=0;n<site.storeys;n++){
    const q=buildingSize(n),y=n*STOREY_HEIGHT,top=(n+1)*STOREY_HEIGHT;
    add(.25,q/2,.5,q,y,top,'concrete');
    // Differentiated real building massing: base plinths and interior
    // cover rooms. Keep main entrance, stairs and their landing corridors open.
    if(n===0){
      const skin=site.id==='warehouse'?'brick':site.id==='research'?'bluePanel':'sandPanel';
      add(1.05,q/2,1.1,q-2,y,y+1.05,'concrete',skin);
      add(q/2,1.05,q-2,1.1,y,y+1.05,'concrete',skin);
    }
    add(q/2,.25,q-.5,.5,y,top,'concrete');
    // One main ground entrance per building, with a second service door
    // only on exterior-stair sites. Upper stair landing doors remain usable.
    if(site.interior)gaps(site.axis,q,n===0?[]:[q*.5],2.1,y,top,2.15);
    else gaps(site.axis,q,n===0?[site.start]:[site.start,site.start+site.dir*11.1],2.1,y,top);
    const other=site.axis==='x'?'z':'x';
    if(n===0)gaps(other,q,[q*.5],2.6,y,top);
    else{
      // The middle balcony door remains; side windows have solid high sills
      // and cannot act as redundant player entrances.
      gaps(other,q,[q*.22,q*.5,q*.78],2,y,top);
      for(const along of [q*.22,q*.78])face(other,q,along,4,.5,y,y+2.15,'concrete');
    }
    const finish=n===3?'roof':'balcony';
    if(!site.interior)add(q/2,q/2,q,q,top-.35,top,'metal',finish);
    else{
      // Interior stairwell: four slabs enclose a true aperture, not a fake
      // hole drawn on a solid floor. Landing remains at the finished height.
      const lo=Math.min(site.start-1.2*site.dir,site.start+site.dir*9.5);
      const hi=Math.max(site.start-1.2*site.dir,site.start+site.dir*9.5);
      const slab=(u0:number,u1:number,v0:number,v1:number)=>{
        if(site.axis==='x')add((u0+u1)/2,(v0+v1)/2,u1-u0,v1-v0,top-.35,top,'metal',finish);
        else add((v0+v1)/2,(u0+u1)/2,v1-v0,u1-u0,top-.35,top,'metal',finish);
      };
      const normal=stairNormal(site,n),left=normal-2.65,right=normal+2.65;
      slab(0,left,0,q);slab(right,q,0,q);slab(left,right,0,lo);slab(left,right,hi,q);
      // Interior partitions and waist-high workstation cover away from the
      // stair core and the open corridor at normal=5.
      if(n<3){
        face(site.axis,q-3,q*.5,3.0,.65,y,y+1.25,'metal','accent');
        face(site.axis,q-4,q*.77,2.4,.65,y,y+1.10,'concrete','trim');
      }
    }
    face(other,q+1.25,q/2,q,2.5,top-.35,top,'metal','balcony');
    face(other,q+2.4,q/2,q,.2,top,top+.9,'metal','trim');
    for(const along of [1,q-1])face(other,q+.25,along,.65,.65,y,top,'metal','accent');
    if(!site.interior)add(q*.42,q*.42,1,1,y,y+1.15,'concrete','trim');
    // Each facility gets an actual interior partition cluster with a wide
    // gap. Kept in the rear half, away from the preserved stairs and approach.
    const roomNormal=site.interior?q-5:q-9,roomAlong=site.interior?q-5:site.dir===1?q-6:6;
    face(site.axis,roomNormal,roomAlong,6,.55,y,y+3.25,'concrete',site.id==='warehouse'?'brick':'bluePanel');
    face(other,roomAlong-3,roomNormal-2,4,.55,y,y+3.25,'concrete','timber');
    face(site.axis,roomNormal-4,roomAlong+1,2.6,1.4,y,y+1.15,'metal','trim');
    out.push(...buildingStairs(site,n));
  }
  const q=buildingSize(3),y=4*STOREY_HEIGHT;
  const plant=site.interior?q*.83:q*.35;
  add(plant,plant,4,3,y,y+1.6,'metal','accent');
  add(plant,plant,3.4,2.4,y+1.6,y+1.9,'metal','roof');
  // A larger rooftop penthouse, split from the stair well. The decorative
  // pitched roof rests on this collision hull and is not a walkable claim.
  const hut={u:q-5,v:5};
  add(hut.u,hut.v,6,6,y,y+3.3,'concrete',site.id==='warehouse'?'brick':'sandPanel');
  add(hut.u,hut.v,6.4,6.4,y+3.3,y+3.65,'metal','roofTile');
  return out;
}
export const LIGHTHOUSE={x:58,z:-18,deck:28.8,shaftHalf:4.8,ladderX:60.8,ladderZ:-18} as const;
export function atLighthouseLadder(a:Pick<Actor,'x'|'y'|'z'>):boolean{
  return Math.abs(a.x-LIGHTHOUSE.ladderX)<=1.1&&Math.abs(a.z-LIGHTHOUSE.ladderZ)<=1.25&&a.y>=-.001&&a.y<=LIGHTHOUSE.deck+.001;
}
export function lighthouse():Obstacle[]{
  const {x,z,deck}=LIGHTHOUSE,out:Obstacle[]=[];
  const add=(dx:number,dz:number,w:number,d:number,lo:number,hi:number,finish:Obstacle['finish']='beacon')=>out.push({...part(x+dx,z+dz,w,d,lo,hi,'concrete'),finish});
  for(let band=0;band<6;band++){
    const lo=band*4.8,hi=(band+1)*4.8,finish=band%2?'beaconBand':'beacon';
    for(const sign of [-1,1]){
      add(0,sign*4.8,7.8,.6,lo,hi,finish);
      if(sign===-1&&band===0){
        for(const dir of [-1,1])add(-4.8,dir*3,.6,2.4,lo,hi,finish);
        add(-4.8,0,.6,3.6,3.5,hi,finish);
      }else add(sign*4.8,0,.6,7.8,lo,hi,finish);
      for(const dir of [-1,1])add(sign*4.25,dir*4.25,1.1,1.1,lo,hi,finish);
    }
  }
  add(-2.2,0,7.6,12,deck-.35,deck,'balcony');
  add(5.1,0,1.8,12,deck-.35,deck,'balcony');
  for(const sign of [-1,1]){
    add(2.9,sign*3.8,2.6,4.4,deck-.35,deck,'balcony');
    add(sign*5.9,0,.2,12,deck,deck+.9,'trim');
    add(0,sign*5.9,12,.2,deck,deck+.9,'trim');
    for(const dir of [-1,1])add(sign*2.5,dir*2.5,.35,.35,deck,deck+3.9,'trim');
  }
  add(0,0,7,7,deck+3.9,deck+4.4,'roof');
  add(0,0,2.5,2.5,deck+4.4,deck+5.5,'lantern');
  return out;
}

/** Map 12: stepped corner forts and compact climbable lighthouse. */
export function glacierGround():Obstacle[]{
  const out:Obstacle[]=[];
  const add=(x:number,z:number,w:number,d:number,lo:number,hi:number,kind:NonNullable<Obstacle['kind']>)=>out.push(part(x,z,w,d,lo,hi,kind));
  // NW glacier cave: real tunnel, open at both ends, with stepped side ridges.
  for(const x of [-40,-28]){
    add(x,-39,4,22,0,6.8,'terrace');
    add(x+(x< -34?-3:3),-39,3,19,0,3.4,'terrace');
    add(x+(x< -34?-5:5),-39,2,15,0,1.0,'terrace');
  }
  add(-34,-39,16,22,5.2,6.8,'terrace');
  add(-34,-39,11,16,6.8,8.3,'terrace');
  // Four corner facilities replace the previous scattered buildings.
  for(const site of BUILDING_SITES)out.push(...largeBuilding(site));
  out.push(...lighthouse());
  for(const [x,z] of [[-23,3],[23,-3],[-6,23]])add(x,z,4,3,0,1.6,'dense');
  // E/W frozen river banks: intermittent cover and two walkable crossings.
  for(const x of [-61,-42,61]){
    add(x,-5,8,2.5,0,.75,'terrace');
    add(x,6,5,3,0,1.55,'terrace');
  }
  for(const x of [-29,29])add(x,0,5,11,0,.55,'metal');
  // SW snow ridge: nested, offset shelves and a saddle, no invisible slope.
  for(const [x,z] of [[-35,35],[-23,41]]){
    add(x,z,16,16,0,.8,'terrace');
    add(x,z,12,12,0,2.6,'terrace');
    add(x,z,7,7,0,4.5,'terrace');
    add(x,z,3,3,0,6.4,'terrace');
  }
  // Larger contiguous terrain features, rather than scattering little cubes.
  // Broad snow terraces form two climbable ridges beside the central lanes.
  for(const [x,z] of [[-35,17],[35,-17]]){
    add(x,z,17,12,0,.75,'terrace');
    add(x,z,12,9,0,2.25,'terrace');
    add(x,z,8,6,0,4.0,'terrace');
    add(x,z,4,3,0,5.5,'terrace');
  }
  // Two roofed passages at the north and south approaches, wide enough to
  // fight inside, with real solid roofs and open entrances at both ends.
  for(const [x,z] of [[10,-40],[-10,40]]){
    for(const dx of [-5,5]){
      add(x+dx,z,.8,14,0,4.2,'concrete');
      add(x+dx,z-5,1.2,1.2,0,4.2,'metal');
      add(x+dx,z+5,1.2,1.2,0,4.2,'metal');
    }
    add(x,z,10.8,14,4.2,4.8,'metal');
    add(x,z,9.8,13,4.8,5.05,'terrace');
    // Climbable end stairs, clear of the tunnel mouth.
    for(let j=0;j<3;j++)add(x+7+j*2.1,z,2.1,3,0,3.4-j*1.3,'terrace');
  }
  // Low, irregular cover on outer lanes (keeps navigation and spawning open).
  for(const [x,z,w,d,h] of [[-15,-65,8,4,2.1],[8,-67,4,6,1.5],[-13,66,5,7,2.4],[10,68,7,4,1.3],[-57,23,5,4,2.1],[-24,-72,6,3,1.3],[24,72,6,3,1.3]])add(x,z,w,d,0,h,'dense');
  return out;
}
export const FLOATING_ISLANDS=[
  {x:-24,z:-35,y:16,width:15,depth:17},
  {x:0,z:2,y:16,width:18,depth:17},
  {x:24,z:39,y:16,width:15,depth:17},
  {x:-53,z:-40,y:40,width:15,depth:17},
  {x:53,z:44,y:40,width:15,depth:17},
] as const;
/** Three solid, tapering courses per island: a snow-covered deck and
 * progressively narrower blue ice underside. No moving bodies or extra physics. */
export function floatingIslands():Obstacle[]{
  const out:Obstacle[]=[];
  for(const s of FLOATING_ISLANDS){
    out.push(part(s.x,s.z,s.width,s.depth,s.y-2,s.y,'floating'),
      part(s.x,s.z,s.width*.69,s.depth*.72,s.y-5,s.y-2,'floating'),
      part(s.x+(s.x>=0?1:-1),s.z+1,s.width*.36,s.depth*.40,s.y-8,s.y-5,'floating'),
      part(s.x+s.width*.43,s.z-s.depth*.12,s.width*.22,s.depth*.58,s.y-3.6,s.y,'floating'),
      part(s.x-s.width*.35,s.z+s.depth*.31,s.width*.33,s.depth*.29,s.y-4.2,s.y,'floating'),
      part(s.x-1,s.z-1,s.width*.17,s.depth*.18,s.y-10,s.y-6,'floating'));
  }
  return out;
}
export function floatingCover():Obstacle[]{
  return [part(-5,4,2.5,4,16,18.1,'concrete'),part(5,-3,3,2.5,16,17.5,'container'),
    part(-30,-40,2,3,16,17.5,'concrete'),part(30,44,2,3,16,17.5,'concrete'),
    part(-48,-46,2.5,3,40,42,'container'),part(48,50,2.5,3,40,42,'container')];
}

export class Simulation {
  actors: Actor[] = [];
  obstacles: Obstacle[] = [];
  private indexedObstacles:Obstacle[]|null=null;
  private indexedLength=-1;
  private obstacleCells=new Map<number,Obstacle[]>();
  /** Exact broad phase for the immutable online map. Keep original order and
   * expand each indexed box by the collision radius so boundary hits survive. */
  nearbyObstacles(x:number,z:number):readonly Obstacle[]{
    if(!this.online||this.obstacles.length<=48)return this.obstacles;
    if(this.indexedObstacles!==this.obstacles||this.indexedLength!==this.obstacles.length){
      this.indexedObstacles=this.obstacles;this.indexedLength=this.obstacles.length;this.obstacleCells.clear();
      for(const b of this.obstacles){
        const x0=Math.floor((b.x-b.width/2-BODY_RADIUS)/8),x1=Math.floor((b.x+b.width/2+BODY_RADIUS)/8);
        const z0=Math.floor((b.z-b.depth/2-BODY_RADIUS)/8),z1=Math.floor((b.z+b.depth/2+BODY_RADIUS)/8);
        for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){
          const key=i*65536+j;let cell=this.obstacleCells.get(key);
          if(!cell){cell=[];this.obstacleCells.set(key,cell);}cell.push(b);
        }
      }
    }
    return this.obstacleCells.get(Math.floor(x/8)*65536+Math.floor(z/8))??[];
  }
  crystals: Crystal[] = [];
  private crystalId = 0;
  private crystalRandomState = 1;
  private nextCrystalWave = CRYSTAL_INTERVAL;
  elapsed = 0;
  safeRadius = INITIAL_RADIUS;
  result: Result | null = null;
  /** Cleared once per update; includes bot shots for short lived tracers. */
  shots: Shot[] = [];
  private randomState: number;
  private brains: Brain[] = [];
  private playerCooldown = 0;
  private playerCooldownDuration=0;
  /** Read-only HUD state from the same clock that gates actual shots. */
  fireCooldown(id:number):FireCooldown{
    return this.online?{remaining:this.onlineCooldown.get(id)??0,duration:this.onlineCooldownDuration.get(id)??0}:{remaining:this.playerCooldown,duration:this.playerCooldownDuration};
  }
  get player(): Actor { return this.actors[0]; }
  get aliveCount(): number { return this.actors.filter(actor => actor.alive).length; }
  get zoneShrinking(): boolean { return this.elapsed >= ZONE_DELAY; }
  get zoneNextIn(): number { return Math.max(0, (this.zoneShrinking ? MATCH_SECONDS : ZONE_DELAY) - this.elapsed); }

  constructor(seed = Date.now(), readonly online = false) {
    this.randomState = seed >>> 0 || 1;
    this.crystalRandomState = (seed ^ 0x8ec2a6d5) >>> 0;
    const blocks: [number, number, number, number, number][] = [
      [-12, 16, 7, 3, 3], [12, 12, 4, 7, 3.5], [-6, -7, 5, 5, 2.4], [9, -15, 8, 2.5, 3],
      [-25, -5, 3, 10, 3.2], [29, -5, 6, 5, 2.8], [0, 40, 7, 3, 2.6], [-29, 28, 8, 3, 3],
      [30, 30, 4, 8, 3.8], [-19, -32, 8, 3, 2.5], [25, -32, 3, 9, 3], [-42, 7, 5, 6, 4],
      [44, 10, 7, 3, 3], [-40, -29, 4, 8, 3.2], [41, -27, 5, 6, 3], [-20, 45, 4, 5, 2.5],
      [21, 47, 6, 3, 2.8], [2, -45, 9, 3, 3], [-51, -9, 6, 3, 3], [52, -9, 3, 7, 3.5],
      [-9, 4, 3, 3, 1.25], [18, 0, 3, 3, 1.3], [-28, -19, 3, 3, 1.4], [36, 45, 4, 4, 2],
      [-5, 15, 3, 3, 1.0], [6, 33, 4, 4, 1.4], [-16, 34, 4, 3, 2.1], [19, 26, 3, 5, 1.6],
      [-7, 49, 4, 3, 2.3], [11, 53, 4, 4, 1.2], [-36, 17, 3, 4, 1.8], [39, 20, 4, 4, 1.4],
      [-16, -13, 4, 3, 1.2], [5, -3, 3, 3, 1.0], [15, -26, 4, 3, 2.3], [-9, -25, 3, 4, 1.5],
      [-35, -10, 3, 4, 2.0], [36, -13, 3, 3, 1.2], [-31, -40, 4, 4, 2.4], [13, -39, 3, 4, 1.4],
      [-16, -47, 4, 4, 1.7], [35, -43, 3, 3, 1.6], [-47, 24, 4, 4, 2.3], [51, 24, 3, 4, 1.5],
      [-39, 40, 4, 3, 1.3], [47, 38, 4, 4, 2.1], [-53, -23, 4, 4, 1.5], [50, -21, 3, 3, 1.3],
    ];
    // Preserve the development-only offline map; online uses the new ground layout.
    this.obstacles = online ? glacierGround() : blocks.map(([x, z, width, depth, height]) => ({ x, z, width, depth, height }));
    if (online) {
      // Two stacked fortresses: nested solid terraces form wide, continuous walkable ledges.
      for (const [x,z] of [[-72,-28],[72,32]]) {
        for(const [size,height] of [[20,.75],[15,3],[10,5.6],[5.5,8.2],[2.5,11.5]]) {
          this.obstacles.push({x,z,width:size,depth:size,height,kind:'terrace'});
        }
      }
      // Continuous ice perimeter: overlapping solid segments, taller irregular peaks
      // are rendered above them. The inner face is exactly at the movement boundary.
      for(let side=0;side<4;side++)for(let i=0;i<12;i++){
        const along=-88+i*16, thickness=12+((i*7+side*3)%5)*2;
        const height=180+((i*17+side*23)%66);
        const across=(ONLINE_HALF_SIZE+thickness/2)*(side%2?1:-1);
        this.obstacles.push(side<2
          ?{x:across,z:along,width:thickness,depth:16.5,height,kind:'ice'}
          :{x:along,z:across,width:16.5,depth:thickness,height,kind:'ice'});
      }
      this.obstacles.push(...secondTier(),...upperTiers(),...floatingIslands(),...floatingCover());
      const groundSites=groundShelterSites(this.obstacles);
      for(const site of [...groundSites,...upperShelterSites()])this.obstacles.push(...shelter(site));
      this.spawnCrystals(32); return;
    }
    this.addActor(0, 26, true);
    for (let i = 1; i < 20; i++) {
      let x = 0, z = 0;
      for (let attempt = 0; attempt < 500; attempt++) {
        const angle = this.random() * Math.PI * 2, radius = 14 + this.random() * 42;
        x = Math.sin(angle) * radius; z = Math.cos(angle) * radius;
        if (!this.blocked(x, z) && this.actors.every(a => Math.hypot(x - a.x, z - a.z) > (a.isPlayer ? 18 : 10))) break;
      }
      this.addActor(x, z, false);
    }
    this.spawnCrystals(32);
  }

  private random(): number {
    let t = this.randomState += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  private addActor(x: number, z: number, isPlayer: boolean): void {
    const id = this.actors.length;
    this.actors.push({ id, isPlayer, x, z, yaw: 0, y: 0, vy: 0, hp: 100, shield: 0, shotsFired: 0, alive: true, kills: 0 });
    this.brains.push({ cooldown: 4 + this.random() * 2, targetId: -1, rethink: this.random(), strafe: this.random() < 0.5 ? -1 : 1, stuck: 0 });
  }
  private blocked(x: number, z: number): boolean {
    return this.obstacles.some(box => circleTouchesObstacle(x, z, BODY_RADIUS, box));
  }
  private crystalRandom(): number {
    this.crystalRandomState = (Math.imul(this.crystalRandomState, 1664525) + 1013904223) >>> 0;
    return this.crystalRandomState / 4294967296;
  }

  private spawnCrystals(count: number): void {
    // Retire old/outside items to keep every wave fresh and bounded on mobile.
    this.crystals = this.crystals.filter(c => this.online ? Math.max(Math.abs(c.x),Math.abs(c.z)) < ONLINE_HALF_SIZE-1 : Math.hypot(c.x,c.z) <= this.safeRadius);
    const radius = this.online ? ONLINE_HALF_SIZE-2 : Math.max(0, this.safeRadius - 0.8);
    if (radius < 1) return;
    let added = 0;
    for (let i = 0; i < count * 100 && added < count; i++) {
      const angle = this.crystalRandom() * Math.PI * 2, distance = Math.sqrt(this.crystalRandom()) * radius;
      const x = this.online ? (this.crystalRandom()*2-1)*radius : Math.cos(angle)*distance;
      const z = this.online ? (this.crystalRandom()*2-1)*radius : Math.sin(angle)*distance;
      if (this.obstacles.some(b => (b.bottom??0)<1.8 && circleTouchesObstacle(x, z, 0.9, b))) continue;
      if (this.actors.some(a => a.alive && Math.hypot(a.x - x, a.z - z) < 2)) continue;
      if (this.crystals.some(c => Math.hypot(c.x - x, c.z - z) < 1.8)) continue;
      this.crystals.push({ id: ++this.crystalId, x, z }); added++;
      if (this.crystals.length > MAX_CRYSTALS) this.crystals.shift();
    }
  }

  private collectCrystals(): void {
    this.crystals = this.crystals.filter(c => {
      const actor = this.actors.find(a => a.alive && a.y < 0.75 && a.shield < MAX_SHIELD && Math.hypot(a.x - c.x, a.z - c.z) <= 1.25);
      if (!actor) return true;
      actor.shield = Math.min(MAX_SHIELD, actor.shield + CRYSTAL_VALUE);
      return false;
    });
  }

  /** Highest surface beneath the snowman's collision footprint. */
  supportHeight(actor: Actor): number {
    let top = 0;
    for (const b of this.nearbyObstacles(actor.x,actor.z)) {
      if (b.height <= actor.y + 0.001 && circleTouchesObstacle(actor.x, actor.z, BODY_RADIUS, b)) top = Math.max(top, b.height);
    }
    return top;
  }
  isGrounded(actor: Actor): boolean { return actor.vy === 0 && Math.abs(actor.y - this.supportHeight(actor)) < 0.001; }

  private setSneak(actor:Actor,wanted:boolean):void{
    if(wanted){actor.sneaking=true;return;}
    if(actor.sneaking&&this.nearbyObstacles(actor.x,actor.z).some(b=>b.height>actor.y+.001&&(b.bottom??0)<actor.y+BODY_HEIGHT-.001&&circleTouchesObstacle(actor.x,actor.z,BODY_RADIUS,b)))return;
    actor.sneaking=false;
  }

  private tryStep(actor: Actor, x: number, z: number, climb: boolean): boolean {
    const nearby=this.nearbyObstacles(x,z);
    if (this.online && nearby.some(b=>b.kind==='ice' && circleTouchesObstacle(x,z,BODY_RADIUS,b))) return false;
    const hits = nearby.filter(b => b.height > actor.y + 0.001 && (b.bottom??0)<actor.y+BODY_HEIGHT*postureScale(actor)-0.001 && circleTouchesObstacle(x, z, BODY_RADIUS, b));
    if (!hits.length) return true;
    const top = Math.max(...hits.map(b => b.height));
    const room = () => !nearby.some(b=>b.height>top+.001&&(b.bottom??0)<top+BODY_HEIGHT*postureScale(actor)-.001&&circleTouchesObstacle(x,z,BODY_RADIUS,b));
    // Online low steps can be walked onto; higher floors require a jump.
    if (this.online && climb && actor.isPlayer && this.isGrounded(actor) && top - actor.y <= 0.85 && room()) { actor.y = top; return true; }
    // A jump into a nearby wall mantles up to 4m.
    if (climb && actor.isPlayer && actor.vy > 0 && actor.y > this.supportHeight(actor) + 0.25 && top - actor.y <= 3.8 && room()) {
      actor.y = top; actor.vy = 0; return true;
    }
    return false;
  }

  private fall(actor: Actor, dt: number): void {
    const floor = this.supportHeight(actor);
    if (actor.vy === 0 && actor.y <= floor + 0.001) { actor.y = floor; return; }
    actor.vy -= 14 * dt;
    let next = actor.y + actor.vy * dt;
    if(actor.vy>0){
      for(const b of this.nearbyObstacles(actor.x,actor.z)){
        const bottom=b.bottom??0;
        if(bottom<=0||!circleTouchesObstacle(actor.x,actor.z,BODY_RADIUS,b))continue;
        const ceiling=bottom-BODY_HEIGHT*postureScale(actor);
        if(actor.y<=ceiling+.001&&next>ceiling){next=Math.max(actor.y,ceiling);actor.vy=0;}
      }
    }
    // Landing only resets vertical velocity: no fall damage, regardless of height.
    if (actor.vy <= 0 && next <= floor) {
      if(actor.vy< -1.5)actor.landSerial=(actor.landSerial??0)+1;
      actor.y = floor; actor.vy = 0;
    }
    else actor.y = Math.max(0, next);
  }

  /** Small movement steps prevent sprinting through narrow cover, and axis checks allow sliding. */
  move(actor: Actor, dx: number, dz: number, climb = false): void {
    const limit = this.online ? ONLINE_HALF_SIZE : MAP_HALF_SIZE;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
    for (let i = 0; i < steps; i++) {
      const x = Math.max(-limit + BODY_RADIUS, Math.min(limit - BODY_RADIUS, actor.x + dx / steps));
      if (this.tryStep(actor, x, actor.z, climb)) actor.x = x;
      const z = Math.max(-limit + BODY_RADIUS, Math.min(limit - BODY_RADIUS, actor.z + dz / steps));
      if (this.tryStep(actor, actor.x, z, climb)) actor.z = z;
    }
  }

  /** The nearest obstruction always wins, including cover in front of a head. */
  trace(origin: Vec3, ray: Vec3, excludeId: number, maxDistance = Infinity): RayHit {
    let hit: RayHit = { distance: maxDistance, actor: null, headshot: false };
    for (const obstacle of this.obstacles) {
      const distance = rayObstacle(origin, ray, obstacle);
      if (distance < hit.distance) hit = { distance, actor: null, headshot: false };
    }
    for (const actor of this.actors) {
      if (!actor.alive || actor.id === excludeId) continue;
      for (const ball of HIT_REGIONS) {
        const pose=postureScale(actor),v='verticalScale' in ball?ball.verticalScale:1;
        const transformed={x:ray.x,y:ray.y/(pose*v),z:ray.z};
        const length=Math.hypot(transformed.x,transformed.y,transformed.z);
        const distance=raySphere({x:origin.x,y:(origin.y-actor.y-ball.y*pose)/(pose*v),z:origin.z},normalise(transformed),{x:actor.x,y:0,z:actor.z},ball.radius)/length;
        if (distance < hit.distance) hit = { distance, actor, headshot: ball.head };
      }
    }
    // Shots aimed down must stop on the floor as well.
    if (ray.y < -1e-8) {
      const distance = -origin.y / ray.y;
      if (distance >= 0 && distance < hit.distance) hit = { distance, actor: null, headshot: false };
    }
    return hit;
  }
  /** Immediate gameplay hit resolution along a gently curved flight.
   * No arbitrary range cap; the ground and real geometry end the shot. */
  traceBullet(origin:Vec3,ray:Vec3,excludeId:number,maxDistance=Infinity):RayHit{
    let hit:RayHit={distance:Math.min(maxDistance,groundDistance(origin,ray)),actor:null,headshot:false};
    for(const b of this.obstacles){
      const min={x:b.x-b.width/2,y:b.bottom??0,z:b.z-b.depth/2},max={x:b.x+b.width/2,y:b.height,z:b.z+b.depth/2};
      const t=arcIntervals(origin,ray,{min,max},hit.distance)[0]?.[0]??Infinity;
      if(t<hit.distance)hit={distance:t,actor:null,headshot:false};
    }
    for(const a of this.actors){
      if(!a.alive||a.id===excludeId)continue;
      for(const ball of HIT_REGIONS){
        const pose=postureScale(a),v='verticalScale' in ball?ball.verticalScale:1;
        const t=arcSphere({x:origin.x,y:(origin.y-a.y-ball.y*pose)/(pose*v),z:origin.z},{x:ray.x,y:ray.y/(pose*v),z:ray.z},{x:a.x,y:0,z:a.z},ball.radius,hit.distance,ARC_DROP/(pose*v));
        if(t<hit.distance)hit={distance:t,actor:a,headshot:ball.head};
      }
    }
    return hit;
  }

  private damage(actor: Actor, amount: number, source?: Actor): void {
    if (!actor.alive || this.result) return;
    // Shield absorbs weapon damage first. Storm still costs HP directly.
    if (source) { const absorbed = Math.min(actor.shield, amount); actor.shield -= absorbed; amount -= absorbed; }
    actor.hp = Math.max(0, actor.hp - amount);
    if (actor.hp > 0) return;
    actor.alive = false;
    if (source && source.id !== actor.id) source.kills++;
    if (this.online) {
      if(source && source.id!==actor.id){
        const event:KillEvent={id:++this.killSerial,killerId:source.id,victimId:actor.id,killerName:source.displayName??'Player '+source.id,victimName:actor.displayName??'Player '+actor.id,at:this.elapsed};
        actor.death={event,respawnAt:this.elapsed+KILLCAM_SECONDS};
        this.respawnAt.set(actor.id,actor.death.respawnAt);
        this.recentKills=[...this.killFeed,event].slice(-5);
      }
      return;
    }
    if (actor.isPlayer) this.result = { won: false, rank: this.aliveCount + 1 };
    else if (this.player.alive && this.aliveCount === 1) this.result = { won: true, rank: 1 };
  }
  private fire(actor: Actor, ray: Vec3, aimOrigin?: Vec3): boolean {
    if (!actor.alive) return false;
    actor.shotsFired++;
    const from: Vec3 = { x: actor.x, y: 1.72*postureScale(actor) + actor.y, z: actor.z };
    let firingDirection = normalise(ray);
    if (aimOrigin) {
      const cameraHit = this.trace(aimOrigin, firingDirection, actor.id);
      // If the camera aims into empty sky, a finite convergence point is
      // needed for the shoulder offset. This does not limit bullet range.
      const target = at(aimOrigin, firingDirection, Number.isFinite(cameraHit.distance)?cameraHit.distance:300);
      firingDirection = normalise({ x: target.x - from.x, y: target.y - from.y, z: target.z - from.z });
    }
    const weapon=validWeapon(actor.weapon),stats=WEAPONS[weapon];
    // Arcade rocket: use the shared authoritative hit result and an occluded splash.
    // The moving trail is cosmetic, as for the existing instant-hit weapons.
    if(weapon==='rocket'){
      const limit=450,hit=this.trace(from,firingDirection,actor.id,limit),to=at(from,firingDirection,hit.distance);
      const shot:Shot={from,to,weapon,impact:hit.distance<limit,shooterId:actor.id,hitId:hit.actor?.id??null,headshot:false};
      this.shots.push(shot);
      if(!shot.impact)return true;
      const radius=ROCKET_SPLASH_RADIUS;
      const origin=at(from,firingDirection,Math.max(0,hit.distance-.03));
      for(const target of this.actors){
        if(!target.alive||target.id===actor.id)continue;
        const direct=target===hit.actor;
        const center={x:target.x,y:target.y+1.25*postureScale(target),z:target.z};
        const delta={x:center.x-origin.x,y:center.y-origin.y,z:center.z-origin.z};
        const distance=Math.hypot(delta.x,delta.y,delta.z);
        if(!direct){
          if(distance>=radius)continue;
          if(distance>.001&&this.obstacles.some(b=>rayObstacle(origin,normalise(delta),b)<distance))continue;
        }
        const amount=direct?stats.body:Math.max(1,Math.round(80*(1-distance/radius)));
        const hp=target.hp,shield=target.shield;
        this.damage(target,amount,actor);
        const feedback:Shot=direct?shot:{from:to,to,weapon,shooterId:actor.id,hitId:target.id,headshot:false,impact:false};
        feedback.hitHead={x:target.x,y:target.y+NAME_HEIGHT*postureScale(target),z:target.z};
        feedback.shieldDamage=shield-target.shield;feedback.damage=feedback.shieldDamage+hp-target.hp;
        if(!direct)this.shots.push(feedback);
      }
      return true;
    }
    // Resolve the entire volley before applying damage so a pellet cannot
    // travel through a target killed by another pellet from the same shot.
    const volley:{shot:Shot;target:Actor|null;distance:number}[]=[];
    for(let i=0;i<stats.pellets;i++){
    const angle=(i-1)*Math.PI/2,spread=i===0?0:stats.spread;
    const side={x:Math.cos(actor.yaw),y:0,z:-Math.sin(actor.yaw)};
    const pellet=normalise({x:firingDirection.x+side.x*Math.cos(angle)*spread,y:firingDirection.y+Math.sin(angle)*spread,z:firingDirection.z+side.z*Math.cos(angle)*spread});
    // Assault and pump resolve on a straight ray, sniper retains the
    // shallow game arc. Cap empty sky visuals, not normal arena engagements.
    const limit=Math.min(stats.range,450);
    const hit=weapon==='sniper'?this.traceBullet(from,pellet,actor.id,limit):this.trace(from,pellet,actor.id,limit);
    const shot:Shot={from,to:weapon==='sniper'?arcPoint(from,pellet,hit.distance):at(from,pellet,hit.distance),arcRise:weapon==='sniper'?ARC_DROP*hit.distance*hit.distance:0,weapon,impact:hit.distance<limit,shooterId:actor.id,hitId:hit.actor?.id??null,headshot:hit.headshot};
    volley.push({shot,target:hit.actor,distance:hit.distance});
    }
    for(const {shot,target,distance} of volley){
    if(target){
      const hp=target.hp,shield=target.shield;
      shot.hitHead={x:target.x,y:target.y+NAME_HEIGHT*postureScale(target),z:target.z};
      this.damage(target,pelletDamage(weapon,shot.headshot,distance),actor);
      shot.shieldDamage=shield-target.shield;
      shot.damage=shot.shieldDamage+hp-target.hp;
    }
    this.shots.push(shot);
    }
    return true;
  }

  update(dt: number, input: PlayerInput = IDLE_INPUT): void {
    this.shots = [];
    if (this.result || !Number.isFinite(dt) || dt <= 0) return;
    if (input.jump && this.player.alive && this.isGrounded(this.player)) { this.player.vy = JUMP_SPEED; this.player.jumpSerial=(this.player.jumpSerial??0)+1; }
    // Substeps keep firing, storm damage and collision stable under dropped frames.
    let remaining = Math.min(dt, 1);
    while (remaining > 1e-7 && !this.result) {
      const step = Math.min(remaining, 1 / 60);
      this.tick(step, input); remaining -= step;
    }
  }
  private tick(dt: number, input: PlayerInput): void {
    this.elapsed += dt;
    if (this.elapsed <= ZONE_DELAY) this.safeRadius = INITIAL_RADIUS;
    else if (this.elapsed <= 160) this.safeRadius = INITIAL_RADIUS + (6 - INITIAL_RADIUS) * ((this.elapsed - ZONE_DELAY) / (160 - ZONE_DELAY));
    else this.safeRadius = Math.max(0, 6 * (MATCH_SECONDS - this.elapsed) / (MATCH_SECONDS - 160));
    if (this.elapsed + 1e-7 >= this.nextCrystalWave) {
      this.spawnCrystals(12); this.nextCrystalWave += CRYSTAL_INTERVAL;
    }
    const player = this.player;
    player.yaw = input.yaw;
    player.weapon=validWeapon(input.weapon??player.weapon);
    this.setSneak(player,input.sneak===true);
    this.fall(player, dt);
    const magnitude = Math.hypot(input.moveX, input.moveZ), scale = magnitude > 1 ? 1 / magnitude : 1;
    const speed = movementSpeed({...input,sneak:player.sneaking});
    const forward = direction(input.yaw), right = { x: Math.cos(input.yaw), z: -Math.sin(input.yaw) };
    this.move(player, (right.x * input.moveX + forward.x * input.moveZ) * scale * speed * dt,
      (right.z * input.moveX + forward.z * input.moveZ) * scale * speed * dt, true);
    this.playerCooldown = Math.max(0, this.playerCooldown - dt);
    if (input.shoot && this.playerCooldown <= 0) {
      if (this.fire(player, input.aimDirection ?? direction(input.yaw, input.pitch), input.aimOrigin)) this.playerCooldown=this.playerCooldownDuration=WEAPONS[validWeapon(player.weapon)].interval;
    }
    for (const actor of this.actors) {
      if (this.result) break;
      if (!actor.alive || actor.isPlayer) continue;
      this.bot(actor, dt);
    }
    for (const actor of this.actors) {
      if (this.result) break;
      if (actor.alive && Math.hypot(actor.x, actor.z) > this.safeRadius) {
        const damageRate = this.elapsed >= MATCH_SECONDS ? 100 : 5 + this.elapsed / 12;
        this.damage(actor, damageRate * dt);
      }
    }
    this.collectCrystals();
    // At radius zero everyone is exposed, including the exact centre point.
    if (!this.result && this.elapsed >= MATCH_SECONDS) {
      for (const actor of this.actors) {
        if (this.result) break;
        if (actor.alive && Math.hypot(actor.x, actor.z) <= this.safeRadius) this.damage(actor, 100 * dt);
      }
    }
  }
  private nextOnlineId = 1;
  private onlineCooldown = new Map<number, number>();
  private onlineCooldownDuration = new Map<number, number>();
  private respawnAt = new Map<number, number>();
  private killSerial=0;
  private recentKills:KillEvent[]=[];
  get killFeed():KillEvent[]{return this.recentKills.filter(e=>this.elapsed-e.at<KILL_FEED_SECONDS);}


  joinOnline(kills = 0): Actor {
    if (!this.online) throw new Error('Not an online arena');
    const actor: Actor = {id:this.nextOnlineId++,isPlayer:true,x:0,z:0,y:0,vy:0,yaw:0,hp:100,shield:0,shotsFired:0,alive:true,kills};
    this.respawnOnline(actor); this.actors.push(actor); return actor;
  }

  leaveOnline(id: number): void {
    this.actors = this.actors.filter(a=>a.id!==id);
    this.onlineCooldown.delete(id); this.onlineCooldownDuration.delete(id); this.respawnAt.delete(id);
  }

  private respawnOnline(actor: Actor): void {
    const limit=ONLINE_HALF_SIZE-6;
    const clear=(x:number,z:number)=>!this.obstacles.some(o=>(o.bottom??0)<BODY_HEIGHT&&circleTouchesObstacle(x,z,1.4,o));
    const separated=(x:number,z:number)=>this.actors.every(a=>a.id===actor.id||!a.alive||Math.hypot(a.x-x,a.z-z)>=5);
    let found=false;
    for(let i=0;i<800;i++){
      const x=(this.random()*2-1)*limit,z=(this.random()*2-1)*limit;
      if(!clear(x,z)||!separated(x,z))continue;
      actor.x=x;actor.z=z;found=true;break;
    }
    if(!found){
      // Deterministic safe fallback, never reuse a death position inside geometry.
      let best=-Infinity;
      for(let x=-limit;x<=limit;x+=4)for(let z=-limit;z<=limit;z+=4){
        if(!clear(x,z))continue;
        const distance=Math.min(1000,...this.actors.filter(a=>a.id!==actor.id&&a.alive).map(a=>Math.hypot(a.x-x,a.z-z)));
        if(distance>best){best=distance;actor.x=x;actor.z=z;}
      }
    }
    actor.y=0;actor.vy=0;actor.jumpSerial=0;actor.landSerial=0;actor.sneaking=false;actor.hp=100;actor.shield=0;actor.alive=true;delete actor.death;
    this.onlineCooldown.set(actor.id,0.5);this.onlineCooldownDuration.set(actor.id,0.5);
  }

  /** Shared collision-aware movement. The browser uses this only on disposable
   * presentation copies, never to determine authoritative damage or position. */
  advanceOnlineMotion(a:Actor,dt:number,input:PlayerInput):void{
    if(!a.alive||!Number.isFinite(dt)||dt<=0)return;
    dt=Math.min(dt,.1);
    const yaw=input.yaw;
    a.yaw=yaw;
    this.setSneak(a,input.sneak===true);
    if(input.jump&&this.isGrounded(a)){a.vy=JUMP_SPEED;a.jumpSerial=(a.jumpSerial??0)+1;}
    const scale=Math.max(1,Math.hypot(input.moveX,input.moveZ)),speed=movementSpeed({...input,sneak:a.sneaking});
    const fw=direction(yaw), right={x:Math.cos(yaw),z:-Math.sin(yaw)};
    // Position-derived ladder shared by prediction and authoritative simulation.
    if(this.online&&atLighthouseLadder(a)&&this.obstacles.some(o=>o.finish==='lantern')){
      const climb=Math.max(-1,Math.min(1,input.moveZ));
      if((a.y>0&&a.y<LIGHTHOUSE.deck)||(a.y<=0&&climb>0)||(a.y>=LIGHTHOUSE.deck&&climb<0)){
        a.y=Math.max(0,Math.min(LIGHTHOUSE.deck,a.y+climb*6*dt));
        a.vy=0;return;
      }
      if(a.y>=LIGHTHOUSE.deck){
        a.vy=0;
        this.move(a,(right.x*input.moveX+fw.x*input.moveZ)/scale*speed*dt,(right.z*input.moveX+fw.z*input.moveZ)/scale*speed*dt,false);
        return;
      }
    }
    const steps=Math.max(1,Math.ceil(dt*60)),sub=dt/steps;
    for(let i=0;i<steps;i++){
      this.fall(a,sub);
      this.move(a,(right.x*input.moveX+fw.x*input.moveZ)/scale*speed*sub,(right.z*input.moveX+fw.z*input.moveZ)/scale*speed*sub,true);
    }
  }

  /** The server supplies validated controls, never client positions or damage. */
  stepOnline(dt:number, inputs:Map<number,PlayerInput & {scoped?:boolean}>):void{
    if(!this.online || !Number.isFinite(dt)||dt<=0)return;
    this.shots=[];
    dt=Math.min(dt,0.1);
    this.elapsed+=dt;
    if(this.elapsed>=this.nextCrystalWave){this.spawnCrystals(12);this.nextCrystalWave+=CRYSTAL_INTERVAL;}
    for(const a of this.actors){
      if(!a.alive){
        if(!this.respawnAt.has(a.id))this.respawnAt.set(a.id,this.elapsed+KILLCAM_SECONDS);
        const skip=!!a.death&&inputs.get(a.id)?.skipDeathId===a.death.event.id;
        if(skip||this.elapsed>=this.respawnAt.get(a.id)!){this.respawnOnline(a);this.respawnAt.delete(a.id);}
        continue;
      }
      const input=inputs.get(a.id)??IDLE_INPUT;
      const yaw=input.yaw, pitch=input.pitch;
      a.weapon=validWeapon(input.weapon??a.weapon);
      this.advanceOnlineMotion(a,dt,input);
      const remaining=(this.onlineCooldown.get(a.id)??0)-dt;
      if(input.shoot&&remaining<=0){
        const ray=direction(yaw,pitch);
        // Reconstruct shoulder camera and collision on the server.
        let origin:Vec3|undefined;
        if(!input.firstPerson&&!(a.weapon==='sniper'&&'scoped' in input&&input.scoped)){
          const anchor={x:a.x,y:a.y+2.32*postureScale(a),z:a.z};
          const desired={x:anchor.x-ray.x*5.8+Math.cos(yaw)*0.7,y:Math.max(0.55,anchor.y-ray.y*5.8+0.5),z:anchor.z-ray.z*5.8-Math.sin(yaw)*0.7};
          const offset={x:desired.x-anchor.x,y:desired.y-anchor.y,z:desired.z-anchor.z};
          let distance=Math.hypot(offset.x,offset.y,offset.z);
          const unit=normalise(offset);
          for(const b of this.obstacles){
            const hit=rayObstacle(anchor,unit,{...b,width:b.width+0.3,depth:b.depth+0.3,height:b.height+0.2,bottom:(b.bottom??0)-0.2});
            if(hit>0&&hit<distance)distance=Math.max(0.2,hit-0.1);
          }
          origin=at(anchor,unit,distance);
        }
        this.fire(a,ray,origin);const interval=WEAPONS[validWeapon(a.weapon)].interval;this.onlineCooldownDuration.set(a.id,interval);this.onlineCooldown.set(a.id,interval+Math.max(-dt,remaining));
      }else this.onlineCooldown.set(a.id,Math.max(0,remaining));
    }
    this.collectCrystals();
  }

  private bot(actor: Actor, dt: number): void {
    const brain = this.brains[actor.id];
    brain.cooldown -= dt; brain.rethink -= dt;
    let target = this.actors[brain.targetId];
    if (brain.rethink <= 0 || !target?.alive) {
      brain.rethink = 0.55 + this.random() * 0.5;
      let bestScore = Infinity;
      for (const other of this.actors) {
        if (!other.alive || other.id === actor.id) continue;
        const distance = Math.hypot(other.x - actor.x, other.z - actor.z);
        // Prefer a visible enemy; bots never know a player through a wall.
        const ray = normalise({ x: other.x - actor.x, y: other.y - actor.y, z: other.z - actor.z });
        const visible = this.trace({ x: actor.x, y: SNOWBALLS[1].y + actor.y, z: actor.z }, ray, actor.id, distance + 1).actor?.id === other.id;
        const score = distance + (visible ? 0 : 24);
        if (score < bestScore) { bestScore = score; brain.targetId = other.id; }
      }
      target = this.actors[brain.targetId];
      if (this.random() < 0.2) brain.strafe *= -1;
    }
    if (!target?.alive) return;
    const dx = target.x - actor.x, dz = target.z - actor.z, distance = Math.hypot(dx, dz) || 1;
    const inward = Math.hypot(actor.x, actor.z) > Math.max(1, this.safeRadius - 5);
    let mx: number, mz: number;
    if (inward) {
      const radius = Math.hypot(actor.x, actor.z) || 1;
      mx = -actor.x / radius; mz = -actor.z / radius;
    } else {
      const advance = distance > 19 ? 1 : distance < 9 ? -0.65 : 0;
      mx = dx / distance * advance + dz / distance * brain.strafe * 0.38;
      mz = dz / distance * advance - dx / distance * brain.strafe * 0.38;
    }
    const beforeX = actor.x, beforeZ = actor.z;
    const length = Math.max(1, Math.hypot(mx, mz)), speed = inward ? 7.2 : 3.5;
    this.move(actor, mx / length * speed * dt, mz / length * speed * dt);
    if (Math.hypot(actor.x - beforeX, actor.z - beforeZ) < 0.015) brain.stuck += dt;
    else brain.stuck = Math.max(0, brain.stuck - dt * 0.3);
    if (brain.stuck > 0.25) {
      this.move(actor, -mz * brain.strafe * speed * dt, mx * brain.strafe * speed * dt);
      if (brain.stuck > 1.5) { brain.strafe *= -1; brain.stuck = 0; }
    }
    actor.yaw = Math.atan2(-dx, -dz);
    if (distance < 48 && brain.cooldown <= 0) {
      const aimHead = this.random() < 0.12;
      const aim = normalise({ x: target.x - actor.x, y: (aimHead ? SNOWBALLS[2].y : SNOWBALLS[1].y)*postureScale(target) + target.y - actor.y - 1.72, z: target.z - actor.z });
      const visible = this.trace({ x: actor.x, y: 1.72 + actor.y, z: actor.z }, aim, actor.id, distance + 1).actor?.id === target.id;
      brain.cooldown = 1 + this.random() * 0.8;
      if (visible) {
        // Deliberate angular error makes strafing useful, without special treatment of the human.
        const spread = 0.065;
        aim.x += (this.random() - 0.5) * spread * 2;
        aim.y += (this.random() - 0.5) * spread * 2;
        aim.z += (this.random() - 0.5) * spread * 2;
        this.fire(actor, aim);
      }
    }
  }
}
