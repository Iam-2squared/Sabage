import {describe,it,expect} from 'vitest';
import {Simulation,IDLE_INPUT,KILLCAM_SECONDS,KILL_FEED_SECONDS,circleTouchesObstacle,rayObstacle,ONLINE_HALF_SIZE,ARENA_MAP_VERSION,parkourRoute,PARKOUR_TOP,secondTier,isParkour,isArtificial,direction,upperRoute,upperTiers,upperShelterSites,groundShelterSites,shelter,TIER_HEIGHTS,glacierGround,FLOATING_ISLANDS,floatingIslands,floatingCover,BUILDING_SITES,STOREY_HEIGHT,buildingStairs,largeBuilding,LIGHTHOUSE,lighthouse,atLighthouseLadder,buildingSize,stairPoint,stairNormal,validWeapon,WEAPONS,pelletDamage,BODY_RADIUS,BODY_HEIGHT,NAME_HEIGHT} from './simulation';
describe('continuous online arena',()=>{
  it('makes a close pump volley lethal to unshielded body hits and full-shield head hits, with steep falloff',()=>{
    const fire=(distance:number,head=false,shield=100,cover=false)=>{
      const s=new Simulation(7,true),a=s.joinOnline(),b=s.joinOnline();s.obstacles=[];s.crystals=[];
      Object.assign(a,{x:0,z:0,y:0});Object.assign(b,{x:0,z:-distance,y:0,hp:100,shield});
      if(cover)s.obstacles=[{x:0,z:-1.5,width:3,depth:.5,height:4}];
      for(let i=0;i<6;i++)s.stepOnline(.1,new Map());
      s.stepOnline(.1,new Map([[a.id,{...IDLE_INPUT,weapon:'pump',shoot:true,firstPerson:true,pitch:head?Math.atan2(2.60-1.72,distance):0}]]));
      return {a,b,shots:s.shots};
    };
    const body=fire(3);expect(body.b.shield).toBe(0);expect(body.b.hp).toBe(40);expect(body.shots.reduce((sum,s)=>sum+(s.damage??0),0)).toBe(160);
    const unshielded=fire(3,false,0);expect(unshielded.b.alive).toBe(false);expect(unshielded.a.kills).toBe(1);
    const head=fire(3,true);expect(head.b.alive).toBe(false);expect(head.a.kills).toBe(1);
    expect(fire(15).b.hp).toBe(100);expect(fire(30).b.shield).toBe(100);expect(fire(3,false,100,true).b.shield).toBe(100);
    expect(pelletDamage('pump',false,5)).toBe(32);expect(pelletDamage('pump',false,10)).toBe(24);expect(pelletDamage('pump',false,20)).toBe(8);expect(pelletDamage('pump',false,28)).toBe(0);
    expect(pelletDamage('assault',false,20)).toBe(26);expect(pelletDamage('sniper',true,100)).toBe(150);
  });
  it('uses the same higher jump in online motion without delaying takeoff',()=>{
    const s=new Simulation(5,true),a=s.joinOnline();s.obstacles=[];s.crystals=[];Object.assign(a,{x:0,y:0,z:0,vy:0});
    s.stepOnline(.01,new Map([[a.id,{...IDLE_INPUT,jump:true}]]));expect(a.y).toBeGreaterThan(.12);expect(a.vy).toBeGreaterThan(12);
    let peak=a.y;for(let i=0;i<210;i++){s.stepOnline(.01,new Map());peak=Math.max(peak,a.y);}
    expect(peak).toBeGreaterThan(5.9);expect(peak).toBeLessThan(6.1);expect(a.y).toBe(0);expect(a.landSerial).toBe(1);
  });
  it('shares faster walk and sprint, slower sneak and compressed damage bounds',()=>{
    const s=new Simulation(5,true),a=s.joinOnline(),b=s.joinOnline();s.obstacles=[];s.crystals=[];
    for(const [sprint,sneak,d] of [[false,false,.63],[true,false,1.02],[true,true,.32]] as const){Object.assign(a,{x:0,z:0,y:0,vy:0});s.advanceOnlineMotion(a,.1,{...IDLE_INPUT,moveZ:1,sprint,sneak});expect(-a.z).toBeCloseTo(d);}
    Object.assign(b,{x:0,z:-8,y:0,sneaking:true});a.x=4;
    expect(s.trace({x:0,y:2.60,z:0},direction(0),a.id).actor).toBeNull();
    expect(s.trace({x:0,y:2.08,z:0},direction(0),a.id).headshot).toBe(true);
    expect(s.trace({x:.65,y:.10,z:0},direction(0),a.id).actor?.id).toBe(b.id);
  });
  it('fires straight assault and pump shots, while sniper retains the shallow arc',()=>{
    for(const weapon of ['assault','pump','sniper'] as const){
      const s=new Simulation(4,true),a=s.joinOnline(),b=s.joinOnline();s.obstacles=[];s.crystals=[];
      Object.assign(a,{x:0,y:0,z:50});Object.assign(b,{x:0,y:0,z:-50});
      for(let i=0;i<6;i++)s.stepOnline(.1,new Map());
      s.stepOnline(.1,new Map([[a.id,{...IDLE_INPUT,weapon,shoot:true,firstPerson:true}]]));
      expect(s.shots[0].weapon).toBe(weapon);
      expect(a.x).toBe(0);expect(a.z).toBe(50);
      if(weapon==='sniper')expect(s.shots[0].arcRise).toBeGreaterThan(0);
      else expect(s.shots[0].arcRise).toBe(0);
      if(weapon==='assault'){expect(s.shots[0].hitId).toBe(b.id);expect(s.shots[0].to.y).toBeCloseTo(1.72);}
    }
  });
  it('selects authoritative weapons, changes fire rate and prevents cooldown bypass',()=>{
    expect(validWeapon('invalid')).toBe('assault');
    for(const weapon of ['assault','pump','sniper'] as const){
      const s=new Simulation(7,true),a=s.joinOnline(),b=s.joinOnline();s.obstacles=[];s.crystals=[];
      Object.assign(a,{x:0,z:0,y:0});Object.assign(b,{x:0,z:-3,y:0,hp:100,shield:100});
      for(let i=0;i<6;i++)s.stepOnline(.1,new Map());
      const fire=(w:typeof weapon)=>s.stepOnline(.1,new Map([[a.id,{...IDLE_INPUT,weapon:w,shoot:true,scoped:true,firstPerson:true}]]));
      fire(weapon);expect(a.weapon).toBe(weapon);expect(a.shotsFired).toBe(1);
      expect(s.shots).toHaveLength(WEAPONS[weapon].pellets);
      expect(b.hp+b.shield).toBeLessThan(200);
      if(weapon!=='assault'){fire('assault' as typeof weapon);expect(a.shotsFired).toBe(1);}
    }
  });
  it('resolves rocket direct and splash damage on the server, respects cover and cooldown',()=>{
    const s=new Simulation(7,true),a=s.joinOnline(),b=s.joinOnline(),c=s.joinOnline(),d=s.joinOnline(),e=s.joinOnline(),f=s.joinOnline();
    s.obstacles=[{x:-1.25,z:-5,width:.2,depth:3,height:4}];s.crystals=[];
    Object.assign(a,{x:0,z:0,y:0,shield:0,hp:100});
    Object.assign(b,{x:0,z:-5,y:0,shield:100,hp:100});
    Object.assign(c,{x:2,z:-5,y:0,shield:100,hp:100});
    Object.assign(d,{x:-2.5,z:-5,y:0,shield:100,hp:100});
    Object.assign(e,{x:5.5,z:-5,y:0,shield:100,hp:100});
    Object.assign(f,{x:8,z:-5,y:0,shield:100,hp:100});
    expect(validWeapon('rocket')).toBe('rocket');
    for(let i=0;i<6;i++)s.stepOnline(.1,new Map());
    s.stepOnline(.1,new Map([[a.id,{...IDLE_INPUT,weapon:'rocket',shoot:true,firstPerson:true}]]));
    expect(b.shield).toBe(0);expect(b.hp).toBe(90);
    expect(c.shield).toBeLessThan(100);expect(c.hp).toBe(100);
    expect(d.shield).toBe(100);expect(a.hp).toBe(100);
    expect(e.shield).toBeLessThan(100);expect(f.shield).toBe(100);
    expect(s.fireCooldown(a.id).duration).toBe(2.4);expect(s.fireCooldown(a.id).remaining).toBeGreaterThan(2.2);
    expect(s.shots[0]).toMatchObject({weapon:'rocket',impact:true,damage:110});
    expect(s.shots.some(x=>x.hitId===c.id&&(x.damage??0)>0)).toBe(true);
    s.stepOnline(.1,new Map([[a.id,{...IDLE_INPUT,weapon:'assault',shoot:true,firstPerson:true}]]));
    expect(a.shotsFired).toBe(1);expect(s.fireCooldown(a.id).duration).toBe(2.4);
    for(let i=0;i<25;i++)s.stepOnline(.1,new Map());
    expect(s.fireCooldown(a.id).remaining).toBe(0);
  });
  it('joins only real players, never shrinks or ends, respawns and preserves kills',()=>{
    const s=new Simulation(4,true);expect(s.actors).toHaveLength(0);
    const a=s.joinOnline(7),b=s.joinOnline();s.obstacles=[];s.crystals=[];
    a.x=0;a.z=0;b.x=0;b.z=-5;b.hp=26;
    s.stepOnline(0.1,new Map([[a.id,{...IDLE_INPUT,shoot:true,scoped:true,firstPerson:true}]]));
    for(let i=0;i<6;i++)s.stepOnline(0.1,new Map([[a.id,{...IDLE_INPUT,shoot:true,scoped:true,firstPerson:true}]]));
    expect(a.kills).toBe(8);expect(b.alive).toBe(false);expect(s.result).toBeNull();
    for(let i=0;i<20;i++)s.stepOnline(0.1,new Map());
    expect(b.alive).toBe(false);
    for(let i=0;i<40;i++)s.stepOnline(0.1,new Map());
    expect(b.alive).toBe(true);expect(b.hp).toBe(100);expect(b.shield).toBe(0);
    expect(Math.hypot(b.x,b.z+5)).toBeGreaterThan(1);
    for(let i=0;i<1900;i++)s.stepOnline(0.1,new Map());
    expect(s.safeRadius).toBe(64);expect(s.result).toBeNull();expect(a.kills).toBe(8);
    s.leaveOnline(a.id);expect(s.actors).toHaveLength(1);
  });
});

describe('expanded arena',()=>{
  it('shares the six districts and floating islands on every online client and server and keeps spawns clear',()=>{
    const a=new Simulation(1,true),b=new Simulation(2,true);
    const baseMap=a.obstacles.filter(o=>o.kind!=='shelter');
    const sites=[...groundShelterSites(baseMap),...upperShelterSites()];
    expect(sites.filter(s=>s.y===0)).toHaveLength(4);
    expect(a.obstacles).toHaveLength(glacierGround().length+10+48+secondTier().length+upperTiers().length+floatingIslands().length+floatingCover().length+sites.flatMap(shelter).length);expect(a.obstacles).toEqual(b.obstacles);
    expect(a.obstacles.filter(o=>o.kind==='ice')).toHaveLength(48);
    expect(a.obstacles.filter(o=>o.kind==='dense').length).toBeGreaterThan(8);
    expect(Math.max(...a.obstacles.filter(o=>o.kind!=='ice'&&!isArtificial(o)).map(o=>o.height))).toBe(40);
    expect(a.obstacles.filter(o=>o.kind==='floating')).toEqual(floatingIslands());
    expect(a.obstacles.filter(isParkour)).toEqual([...secondTier(),...upperTiers()]);
    expect(Math.min(...a.obstacles.filter(o=>o.kind==='ice').map(o=>o.height))).toBeGreaterThanOrEqual(180);
    expect(Math.max(...a.obstacles.filter(o=>o.kind==='ice').map(o=>o.height))).toBeLessThanOrEqual(245);
    expect(secondTier()).toHaveLength(59);
    expect(Math.max(...secondTier().map(o=>o.height))).toBe(PARKOUR_TOP);
    expect(BUILDING_SITES).toHaveLength(4);
    expect(ARENA_MAP_VERSION).toBe('25');
    for(let i=0;i<20;i++){const p=a.joinOnline();expect(a.obstacles.some(o=>(o.bottom??0)<BODY_HEIGHT&&circleTouchesObstacle(p.x,p.z,BODY_RADIUS,o))).toBe(false);}
    expect(a.crystals.every(c=>a.obstacles.every(o=>(o.bottom??0)>=1.8||!circleTouchesObstacle(c.x,c.z,.9,o)))).toBe(true);
    expect(a.crystals.every(c=>Math.max(Math.abs(c.x),Math.abs(c.z))<ONLINE_HALF_SIZE)).toBe(true);
  });
  it('walks up a low step then jumps to a higher floor; solid cover stops rays',()=>{
    const sim=new Simulation(1,true),p=sim.joinOnline();
    sim.obstacles=[{x:0,z:-2,width:3,depth:2,height:.75},{x:0,z:-4,width:3,depth:2,height:2.1}];
    p.x=0;p.z=0;sim.crystals=[];
    for(let i=0;i<3;i++)sim.stepOnline(.1,new Map([[p.id,{...IDLE_INPUT,moveZ:1}]]));
    expect(p.y).toBeCloseTo(.75);
    for(let i=0;i<4;i++)sim.stepOnline(.1,new Map([[p.id,{...IDLE_INPUT,moveZ:1,jump:i===0}]]));
    for(let i=0;i<19;i++)sim.stepOnline(.1,new Map());
    expect(p.y).toBeCloseTo(2.1);
    expect(rayObstacle({x:0,y:1.7,z:0},{x:0,y:0,z:-1},sim.obstacles[1])).toBe(3);
  });
});

describe('map 8 floating islands and ground districts',()=>{
  it('has five solid tapered islands on exactly two elevations, with clear entry air and walkable decks',()=>{
    const s=new Simulation(1,true),p=s.joinOnline();
    expect(FLOATING_ISLANDS.filter(i=>i.y===16)).toHaveLength(3);
    expect(FLOATING_ISLANDS.filter(i=>i.y===40)).toHaveLength(2);
    for(const i of FLOATING_ISLANDS){
      const deck=s.obstacles.find(o=>o.kind==='floating'&&o.x===i.x&&o.z===i.z&&o.height===i.y)!;
      expect(deck).toBeDefined();expect(deck.bottom).toBe(i.y-2);
      expect(rayObstacle({x:i.x,y:i.y+1,z:i.z},{x:0,y:-1,z:0},deck)).toBe(1);
      expect(rayObstacle({x:i.x,y:0,z:i.z},{x:1,y:0,z:0},deck)).toBe(Infinity);
      Object.assign(p,{x:i.x,z:i.z,y:i.y,vy:0});expect(s.isGrounded(p)).toBe(true);
    }
    expect(s.obstacles.length).toBeLessThan(950);
  });
  it('has a genuinely open glacier tunnel, with a solid ceiling and two open ends',()=>{
    const boxes=glacierGround(),o={x:-34,y:1.72,z:-39};
    expect(Math.min(...boxes.map(b=>rayObstacle(o,{x:0,y:1,z:0},b)))).toBeCloseTo(3.48);
    expect(boxes.filter(b=>b.x>=-42&&b.x<=-26&&b.z===-39).every(b=>rayObstacle(o,{x:0,y:0,z:1},b)===Infinity&&rayObstacle(o,{x:0,y:0,z:-1},b)===Infinity)).toBe(true);
  });
});

describe('four corner forts and lighthouse',()=>{
  function walk(s:Simulation,p:ReturnType<Simulation['joinOnline']>,x:number,z:number){
    for(let i=0;i<240&&Math.hypot(x-p.x,z-p.z)>.015;i++){
      const dx=x-p.x,dz=z-p.z,scale=Math.max(.28,Math.hypot(dx,dz));
      s.stepOnline(.05,new Map([[p.id,{...IDLE_INPUT,moveX:dx/scale,moveZ:-dz/scale}]]));
    }
    for(let i=0;i<8;i++)s.stepOnline(.05,new Map());
    expect(p.x,`walk x at y=${p.y}, z=${z}`).toBeCloseTo(x,1);
    expect(p.z,`walk z at y=${p.y}, x=${x}`).toBeCloseTo(z,1);
  }
  it('keeps four forts attached with decreasing footprints and varied stair orientations',()=>{
    const s=new Simulation(9,true);
    expect(BUILDING_SITES.map(b=>b.storeys)).toEqual([4,4,4,4]);
    expect(BUILDING_SITES.every(b=>b.width===40&&b.depth===40)).toBe(true);
    expect([0,1,2,3].map(buildingSize)).toEqual([40,37,34,31]);
    expect(new Set(BUILDING_SITES.map(b=>b.axis+':'+b.dir+':'+b.start)).size).toBe(4);
    for(const b of BUILDING_SITES){
      expect(Math.abs(b.x)+b.width/2).toBe(86);
      expect(Math.abs(b.z)+b.depth/2).toBe(86);
      const parts=largeBuilding(b);
      expect(parts.every(o=>s.obstacles.some(p=>JSON.stringify(p)===JSON.stringify(o)))).toBe(true);
      for(let n=0;n<4;n++){
        const q=buildingSize(n),y=n*STOREY_HEIGHT;
        const eye={...stairPoint(b,b.interior?5:q-4,b.start),y:y+1.72};
        expect(Math.min(...parts.map(p=>rayObstacle(eye,{x:0,y:1,z:0},p)))).toBeCloseTo(STOREY_HEIGHT-.35-1.72);
        expect(parts.some(p=>p.height===(n+1)*STOREY_HEIGHT&&p.bottom===p.height-.35&&p.width>=7)).toBe(true);
      }
      expect(parts.some(p=>p.finish==='balcony')).toBe(true);
    }
  });
  it('has one main entry and at most one service entry at ground level',()=>{
    for(const b of BUILDING_SITES){
      const walls=largeBuilding(b),q=buildingSize(0),other=b.axis==='x'?'z':'x';
      const ray=(axis:'x'|'z',along:number)=>{
        const p=axis===b.axis?stairPoint(b,q+2,along):stairPoint(b,along,q+2);
        const dir=axis==='x'?{x:Math.sign(b.x),y:0,z:0}:{x:0,y:0,z:Math.sign(b.z)};
        return Math.min(...walls.map(o=>rayObstacle({...p,y:1.5},dir,o)));
      };
      expect(ray(other,q*.5)).toBeGreaterThan(2.3);
      expect(ray(other,q*.22)).toBeCloseTo(1.75);
      expect(ray(other,q*.78)).toBeCloseTo(1.75);
      if(b.interior)expect(ray(b.axis,b.start)).toBeCloseTo(1.75);
    }
  });
  it('walks all sixteen flights from ground to each roof in the real map',()=>{
    const s=new Simulation(7,true),p=s.joinOnline();s.crystals=[];
    expect(BUILDING_SITES.filter(b=>b.interior)).toHaveLength(2);
    for(const b of BUILDING_SITES){
      const start=stairPoint(b,stairNormal(b,0),b.start);
      if(b.interior)expect([0,1,2,3].map(n=>stairNormal(b,n))).toEqual([10,20,10,20]);
      Object.assign(p,{...start,y:0,vy:0});
      for(let n=0;n<b.storeys;n++){
        for(const step of buildingStairs(b,n))walk(s,p,step.x,step.z);
        expect(p.y).toBeCloseTo((n+1)*STOREY_HEIGHT);
        const end=b.start+b.dir*11.1;
        const inside=stairPoint(b,b.interior?15:buildingSize(n)-4,end);
        walk(s,p,inside.x,inside.z);
        expect(p.y).toBeCloseTo((n+1)*STOREY_HEIGHT);
        if(n+1<b.storeys){
          const next=buildingStairs(b,n+1)[0];
          const via=stairPoint(b,b.interior?15:buildingSize(n+1)-2,b.start);
          walk(s,p,via.x,via.z);walk(s,p,next.x,next.z);
        }
        expect(s.isGrounded(p)).toBe(true);
      }
    }
  });
  it('moves compact lighthouse off river and climbs, holds, descends and exits the actual ladder',()=>{
    const s=new Simulation(7,true),p=s.joinOnline(),l=LIGHTHOUSE;s.crystals=[];
    expect(Math.abs(l.z)-l.shaftHalf).toBeGreaterThan(6);
    expect(lighthouse().every(o=>s.obstacles.some(p=>JSON.stringify(p)===JSON.stringify(o)))).toBe(true);
    Object.assign(p,{x:l.x-7,z:l.z,y:0,vy:0});
    walk(s,p,l.ladderX,l.ladderZ);
    expect(atLighthouseLadder(p)).toBe(true);
    const input=(z:number,yaw=0)=>s.stepOnline(.1,new Map([[p.id,{...IDLE_INPUT,moveZ:z,yaw}]]));
    for(let i=0;i<25;i++)input(1);
    expect(p.y).toBeCloseTo(15);
    for(let i=0;i<20;i++)input(0);
    expect(p.y).toBeCloseTo(15);expect(p.vy).toBe(0);
    for(let i=0;i<10;i++)input(-1);
    expect(p.y).toBeCloseTo(9);
    for(let i=0;i<33;i++)input(1);
    expect(p.y).toBeCloseTo(l.deck);
    for(let i=0;i<4;i++)input(1,-Math.PI/2);
    expect(p.x).toBeGreaterThan(l.x+4.2);expect(p.y).toBeCloseTo(l.deck);
    expect(s.isGrounded(p)).toBe(true);
  });
});

describe('ice perimeter and stacked fortresses',()=>{
  it('blocks all four sides and corners, even from high elevation; every perimeter point is solid',()=>{
    const s=new Simulation(8,true),p=s.joinOnline();
    const ice=s.obstacles.filter(o=>o.kind==='ice');
    for(let pos=-86;pos<=86;pos+=.5){
      for(const [x,z] of [[86.1,pos],[-86.1,pos],[pos,86.1],[pos,-86.1]])
        expect(ice.some(o=>circleTouchesObstacle(x,z,.01,o))).toBe(true);
    }
    for(const [x,z,dx,dz] of [[84,0,50,0],[-84,0,-50,0],[0,84,0,50],[0,-84,0,-50],[84,84,50,50]]){
      p.x=x;p.z=z;p.y=30;p.vy=5;
      s.move(p,dx,dz,true);
      expect(Math.max(Math.abs(p.x),Math.abs(p.z))).toBeLessThanOrEqual(ONLINE_HALF_SIZE-BODY_RADIUS+1e-8);
      expect(p.y).toBe(30);
    }
  });
  it('can climb a real fortress from the ground to the top using its consecutive ledges',()=>{
    const s=new Simulation(9,true),p=s.joinOnline();
    p.x=-83.5;p.z=-28;p.y=0;p.vy=0;
    for(let i=0;i<4;i++)s.stepOnline(.1,new Map([[p.id,{...IDLE_INPUT,moveX:1}]]));
    expect(p.y).toBeCloseTo(.75);
    for(const [targetX,height] of [[-79.1,3],[-76.6,5.6],[-74.35,8.2],[-72.9,11.5]]){
      for(let i=0;i<15&&p.x<targetX;i++)s.stepOnline(.05,new Map([[p.id,{...IDLE_INPUT,moveX:1,jump:true}]]));
      expect(p.y).toBeGreaterThanOrEqual(height-.01);
      for(let i=0;i<42;i++)s.stepOnline(.05,new Map());
      expect(p.y).toBeCloseTo(height);
    }
  });
});

it('online hits carry authoritative shield and HP damage and head position',()=>{
  const s=new Simulation(42,true),a=s.joinOnline(),b=s.joinOnline();
  s.obstacles=[];s.crystals=[];a.x=0;a.z=0;b.x=0;b.z=-5;b.shield=10;
  let hit;
  for(let i=0;i<8&&!hit;i++){s.stepOnline(.1,new Map([[a.id,{...IDLE_INPUT,shoot:true,scoped:true,firstPerson:true}]]));hit=s.shots.find(s=>s.hitId===b.id);}
  expect(hit).toMatchObject({shooterId:a.id,hitId:b.id,damage:26,shieldDamage:10,hitHead:{x:0,y:NAME_HEIGHT,z:-5}});
  expect(b.hp).toBe(84);expect(b.shield).toBe(0);
});

it('authoritative assault reaches 160m straight, with no distance damage reduction',()=>{
  const s=new Simulation(43,true),a=s.joinOnline(),b=s.joinOnline();
  s.obstacles=[];s.crystals=[];a.x=0;a.z=80;b.x=0;b.z=-80;
  let hit;
  for(let i=0;i<8&&!hit;i++){s.stepOnline(.1,new Map([[a.id,{...IDLE_INPUT,shoot:true,scoped:true,firstPerson:true}]]));hit=s.shots.find(x=>x.hitId===b.id);}
  expect(hit).toMatchObject({shooterId:a.id,hitId:b.id,damage:26,shieldDamage:0});
  expect(b.hp).toBe(74);
  expect(hit!.arcRise).toBe(0);
});

describe('second-tier industrial parkour',()=>{
  it('routes are inside the glacier, suspended, and every jump is reachable with ordinary sprint+jump',()=>{
    const s=new Simulation(12,true),p=s.joinOnline();s.crystals=[];
    for(const side of [-1,1] as const){
      p.x=side*72;p.z=side===-1?-28:32;p.y=11.5;p.vy=0;
      for(const b of parkourRoute(side)){
        expect(Math.abs(b.x)+b.width/2).toBeLessThan(ONLINE_HALF_SIZE);
        expect(Math.abs(b.z)+b.depth/2).toBeLessThan(ONLINE_HALF_SIZE);
        expect(b.bottom).toBeGreaterThan(0);
        for(let i=0;i<30&&Math.hypot(b.x-p.x,b.z-p.z)>.01;i++){
          const dx=b.x-p.x,dz=b.z-p.z,scale=Math.max(.45,Math.hypot(dx,dz));
          s.stepOnline(.05,new Map([[p.id,{...IDLE_INPUT,sprint:true,jump:i===0,moveX:dx/scale,moveZ:-dz/scale}]]));
        }
        for(let i=0;i<42;i++)s.stepOnline(.05,new Map());
        expect(p.x).toBeCloseTo(b.x,1);expect(p.z).toBeCloseTo(b.z,1);
        expect(p.y).toBeCloseTo(b.height);expect(s.isGrounded(p)).toBe(true);
      }
      expect(p.y).toBeCloseTo(PARKOUR_TOP);
    }
  });
  it('climbs from the real second-tier junction through both upper routes to the upper island tier',()=>{
    const s=new Simulation(72,true),p=s.joinOnline();s.crystals=[];
    function hop(x:number,z:number,y:number){
      for(let i=0;i<30&&Math.hypot(x-p.x,z-p.z)>.01;i++){
        const dx=x-p.x,dz=z-p.z,scale=Math.max(.45,Math.hypot(dx,dz));
        s.stepOnline(.05,new Map([[p.id,{...IDLE_INPUT,sprint:true,jump:i===0,moveX:dx/scale,moveZ:-dz/scale}]]));
      }
      for(let i=0;i<42;i++)s.stepOnline(.05,new Map());
      expect(p.x).toBeCloseTo(x,1);expect(p.z).toBeCloseTo(z,1);
      expect(p.y).toBeCloseTo(y);expect(s.isGrounded(p)).toBe(true);
    }
    for(const side of [-1,1] as const){
      Object.assign(p,{x:0,z:side===-1?-28:32,y:16,vy:0});
      for(const b of upperRoute(side))hop(b.x,b.z,b.height);
      expect(p.y).toBe(TIER_HEIGHTS[2]);
    }
    // Enter each elevated shelter from its neighboring route pad, not by
    // teleporting into the shelter. The mouth must remain traversable.
    for(const site of upperShelterSites()){
      const dx=[0,1,0,-1][site.facing],dz=[1,0,-1,0][site.facing];
      Object.assign(p,{x:site.x+dx*7,z:site.z+dz*7,y:site.y,vy:0});
      expect(s.isGrounded(p)).toBe(true);
      for(const sign of [-1,1]){
        const tx=site.x+(sign===1?dx*7:0),tz=site.z+(sign===1?dz*7:0);
        for(let i=0;i<40&&Math.hypot(tx-p.x,tz-p.z)>.01;i++){
          const mx=tx-p.x,mz=tz-p.z,scale=Math.max(.28,Math.hypot(mx,mz));
          s.stepOnline(.05,new Map([[p.id,{...IDLE_INPUT,moveX:mx/scale,moveZ:-mz/scale}]]));
          expect(p.y).toBeCloseTo(site.y);
        }
        expect(p.x).toBeCloseTo(tx,1);expect(p.z).toBeCloseTo(tz,1);expect(s.isGrounded(p)).toBe(true);
      }
    }
  });
  it('provides open-door shelters on every level with solid roof and rear cover',()=>{
    const s=new Simulation(73,true),base=s.obstacles.filter(o=>o.kind!=='shelter');
    const sites=[...groundShelterSites(base),...upperShelterSites()];
    for(const y of TIER_HEIGHTS)expect(sites.filter(site=>site.y===y).length).toBeGreaterThanOrEqual(2);
    for(const site of sites){
      const {x,y,z,facing}=site,parts=shelter(site);
      const dx=[0,1,0,-1][facing],dz=[1,0,-1,0][facing];
      const eye={x,y:y+1.72,z};
      expect(Math.min(...parts.map(b=>rayObstacle(eye,{x:dx,y:0,z:dz},b)))).toBe(Infinity);
      expect(Math.min(...parts.map(b=>rayObstacle(eye,{x:-dx,y:0,z:-dz},b)))).toBeCloseTo(2.45);
      expect(Math.min(...parts.map(b=>rayObstacle(eye,{x:0,y:1,z:0},b)))).toBeCloseTo(1.73);
    }
  });
  it('contains genuinely narrow beams, multiple disconnected pads and accessible shooting gaps',()=>{
    const tier=secondTier();
    expect(tier.filter(o=>o.kind==='beam').length).toBeGreaterThan(10);
    expect(tier.filter(o=>o.height===PARKOUR_TOP).length).toBeGreaterThan(45);
    for(const o of tier){expect(o.bottom).toBeGreaterThan(10);expect(Math.min(o.width,o.depth)).toBeGreaterThan(0);}
    for(let i=0;i<tier.length;i++)for(let j=i+1;j<tier.length;j++){
      const a=tier[i],b=tier[j];
      expect(Math.abs(a.x-b.x)>=(a.width+b.width)/2||Math.abs(a.z-b.z)>=(a.depth+b.depth)/2).toBe(true);
    }
    // An actual beam blocks its own cross section, not the neighboring air.
    const beam=tier.find(o=>o.kind==='beam'&&o.width>o.depth)!;
    expect(rayObstacle({x:beam.x,y:0,z:beam.z},{x:0,y:1,z:0},beam)).toBeCloseTo(beam.bottom!);
    expect(rayObstacle({x:beam.x,y:0,z:beam.z+1.5},{x:0,y:1,z:0},beam)).toBe(Infinity);
  });
  it('ground and both floating-tier players can kill one another through open air on the real map',()=>{
    for(const height of [16,40])for(const upward of [true,false]){
      const s=new Simulation(91,true),a=s.joinOnline(),b=s.joinOnline();s.crystals=[];
      let found=false,yaw=0,pitch=0;
      search:for(const pad of [...secondTier(),...upperTiers()].filter(o=>o.height===height))for(const distance of (height===16?[20,24,30]:[45,55,65]))for(let k=0;k<16;k++){
        const theta=k*Math.PI/8,gx=pad.x+Math.cos(theta)*distance,gz=pad.z+Math.sin(theta)*distance;
        if(Math.max(Math.abs(gx),Math.abs(gz))>80||s.obstacles.some(o=>(o.bottom??0)<3&&circleTouchesObstacle(gx,gz,1.4,o)))continue;
        Object.assign(a,upward?{x:gx,z:gz,y:0,vy:0}:{x:pad.x,z:pad.z,y:pad.height,vy:0});
        Object.assign(b,upward?{x:pad.x,z:pad.z,y:pad.height,vy:0}:{x:gx,z:gz,y:0,vy:0});
        const dx=b.x-a.x,dz=b.z-a.z;
        yaw=Math.atan2(-dx,-dz);pitch=Math.atan2(b.y-a.y,Math.hypot(dx,dz));
        if(pitch<-.85||pitch>.95)continue;
        if(s.traceBullet({x:a.x,y:a.y+1.72,z:a.z},direction(yaw,pitch),a.id).actor===b){found=true;break search;}
      }
      expect(found).toBe(true);b.hp=26;
      // New connections have a 0.5s firing cooldown. Keep both actors
      // grounded at the selected real-map positions until it expires.
      for(let i=0;i<6;i++)s.stepOnline(.1,new Map());
      expect(s.isGrounded(a)).toBe(true);expect(s.isGrounded(b)).toBe(true);
      s.stepOnline(.01,new Map([[a.id,{...IDLE_INPUT,yaw,pitch,shoot:true,scoped:true,firstPerson:true}]]));
      expect(s.shots.find(shot=>shot.shooterId===a.id)?.hitId).toBe(b.id);
      expect(b.alive).toBe(false);expect(a.kills).toBe(1);
    }
  });
  it('can walk and shoot below a suspended slab; ray and curved shot hit only its actual volume',()=>{
    const s=new Simulation(7,true),p=s.joinOnline();
    const slab={x:0,z:0,width:5,depth:5,bottom:5,height:6,kind:'floating' as const};
    s.obstacles=[slab];s.crystals=[];p.x=-5;p.z=0;p.y=0;p.vy=0;
    s.move(p,10,0,true);expect(p.x).toBeCloseTo(5);expect(p.y).toBe(0);
    expect(rayObstacle({x:-5,y:2,z:0},{x:1,y:0,z:0},slab)).toBe(Infinity);
    expect(rayObstacle({x:-5,y:5.5,z:0},{x:1,y:0,z:0},slab)).toBe(2.5);
    expect(s.traceBullet({x:-5,y:2,z:0},{x:1,y:0,z:0},p.id).distance).toBeGreaterThan(100);
    expect(s.traceBullet({x:-5,y:5.5,z:0},{x:1,y:0,z:0},p.id).distance).toBeCloseTo(2.5);
  });
  it('blocks upward head penetration, catches falling players on top and never inflicts fall damage',()=>{
    const s=new Simulation(7,true),p=s.joinOnline();
    s.obstacles=[{x:0,z:0,width:6,depth:6,bottom:3.5,height:4.5,kind:'floating'}];s.crystals=[];
    p.x=p.z=p.y=p.vy=0;p.hp=73;p.shield=40;
    for(let i=0;i<20;i++){s.stepOnline(.05,new Map([[p.id,{...IDLE_INPUT,jump:i===0}]]));expect(p.y).toBeLessThanOrEqual(.771);}
    p.y=42.3;p.vy=0;
    for(let i=0;i<100;i++)s.stepOnline(.05,new Map());
    expect(p.y).toBeCloseTo(4.5);expect(p.vy).toBe(0);
    s.move(p,10,0,true);
    for(let i=0;i<100;i++)s.stepOnline(.05,new Map());
    expect(p.y).toBe(0);expect(p.hp).toBe(73);expect(p.shield).toBe(40);
    p.y=50;p.x=84;p.z=84;s.move(p,50,50,true);
    expect(Math.max(p.x,p.z)).toBeLessThanOrEqual(ONLINE_HALF_SIZE-BODY_RADIUS+1e-8);
  });
});

describe('authoritative kill feed and skipable kill camera',()=>{
  function lethal(){
    const s=new Simulation(4,true),a=s.joinOnline(),b=s.joinOnline();
    s.obstacles=[];s.crystals=[];a.displayName='Killer';b.displayName='Victim';a.x=a.y=a.z=0;b.x=b.y=0;b.z=-5;b.hp=26;
    for(let i=0;i<10&&b.alive;i++)s.stepOnline(.1,new Map([[a.id,{...IDLE_INPUT,shoot:true,scoped:true,firstPerson:true}]]));
    expect(b.alive).toBe(false);return {s,a,b};
  }
  it('emits exactly one named event and waits five simulation seconds before automatic respawn',()=>{
    const {s,a,b}=lethal(),death=b.death!;
    expect(death.event).toMatchObject({killerId:a.id,victimId:b.id,killerName:'Killer',victimName:'Victim'});
    expect(death.respawnAt-death.event.at).toBeCloseTo(KILLCAM_SECONDS);
    expect(s.killFeed).toEqual([death.event]);expect(a.kills).toBe(1);
    for(let i=0;i<49;i++)s.stepOnline(.1,new Map([[b.id,{...IDLE_INPUT,moveZ:1,shoot:true}]]));
    expect(b.alive).toBe(false);expect(b.shotsFired).toBe(0);expect(s.killFeed).toHaveLength(1);
    for(let i=0;i<3;i++)s.stepOnline(.1,new Map());
    expect(b.alive).toBe(true);expect(b.death).toBeUndefined();
    for(let i=0;i<Math.ceil(KILL_FEED_SECONDS*10);i++)s.stepOnline(.1,new Map());
    expect(s.killFeed).toEqual([]);
  });
  it('only the dead victim can skip their current death; stale or other player requests do not respawn them',()=>{
    const {s,a,b}=lethal(),id=b.death!.event.id;
    s.stepOnline(.1,new Map([[a.id,{...IDLE_INPUT,skipDeathId:id}],[b.id,{...IDLE_INPUT,skipDeathId:id+1}]]));
    expect(b.alive).toBe(false);
    s.stepOnline(.1,new Map([[b.id,{...IDLE_INPUT,skipDeathId:id,shoot:true}]]));
    expect(b.alive).toBe(true);expect(b.death).toBeUndefined();expect(b.shotsFired).toBe(0);expect(a.kills).toBe(1);
  });
  it('preserves killer name and permits skip if the killer disconnects',()=>{
    const {s,a,b}=lethal(),id=b.death!.event.id;
    s.leaveOnline(a.id);
    expect(b.death?.event.killerName).toBe('Killer');expect(s.killFeed[0].killerId).toBe(a.id);
    s.stepOnline(.1,new Map([[b.id,{...IDLE_INPUT,skipDeathId:id}]]));
    expect(b.alive).toBe(true);
  });
});

describe('online collision broad phase',()=>{
  it('preserves exact candidate hits and support heights across the full arena and cell borders',()=>{
    const s=new Simulation(12,true),p=s.joinOnline();
    let candidates=0,queries=0;
    for(let x=-88;x<=88;x+=2)for(let z=-88;z<=88;z+=2){
      const all=s.obstacles.filter(o=>circleTouchesObstacle(x,z,BODY_RADIUS,o));
      const nearby=s.nearbyObstacles(x,z);
      expect(nearby.filter(o=>circleTouchesObstacle(x,z,BODY_RADIUS,o))).toEqual(all);
      p.x=x;p.z=z;
      for(const y of [0,16,40,100,260]){
        p.y=y;
        expect(s.supportHeight(p)).toBe(Math.max(0,...all.filter(o=>o.height<=y+.001).map(o=>o.height)));
      }
      candidates+=nearby.length;queries++;
    }
    expect(candidates/queries).toBeLessThan(s.obstacles.length/10);
    s.obstacles=[{x:0,z:0,width:2,depth:2,height:3}];
    p.x=p.z=0;expect(s.supportHeight(p)).toBe(3);
  });
});
