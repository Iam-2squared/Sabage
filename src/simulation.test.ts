import { describe, expect, it } from 'vitest';
import {
  BODY_DAMAGE, HEAD_DAMAGE, BODY_HEIGHT, BODY_RADIUS, IDLE_INPUT, INITIAL_RADIUS, MATCH_SECONDS,
  Simulation, circleTouchesObstacle, direction, rayObstacle, raySphere,
} from './simulation';

function duel() {
  const sim = new Simulation(42);
  sim.obstacles = []; sim.crystals = [];
  sim.actors.forEach(a => { a.alive = a.id < 2; });
  sim.player.x = 0; sim.player.z = 0;
  sim.actors[1].x = 0; sim.actors[1].z = -10;
  return sim;
}
const box = { x: 0, z: -5, width: 4, depth: 2, height: 4 };

describe('snowball and cover intersections', () => {
  it('intersects a sphere and rejects a miss', () => {
    expect(raySphere({ x: 0, y: 2, z: 0 }, direction(0), { x: 0, y: 2, z: -10 }, 0.5)).toBeCloseTo(9.5);
    expect(raySphere({ x: 2, y: 2, z: 0 }, direction(0), { x: 0, y: 2, z: -10 }, 0.5)).toBe(Infinity);
    expect(raySphere({ x: 0, y: 2, z: -20 }, direction(0), { x: 0, y: 2, z: -10 }, 0.5)).toBe(Infinity);
  });
  it('handles parallel wall rays and rays starting inside cover', () => {
    expect(rayObstacle({ x: 0, y: 2, z: 0 }, direction(0), box)).toBeCloseTo(4);
    expect(rayObstacle({ x: 4, y: 2, z: 0 }, direction(0), box)).toBe(Infinity);
    expect(rayObstacle({ x: 0, y: 2, z: -5 }, direction(0), box)).toBe(0);
  });
  it('hits the bottom, middle and head as separate spheres', () => {
    const sim = duel();
    expect(sim.trace({ x: 0, y: 0.65, z: 0 }, direction(0), 0).actor?.id).toBe(1);
    expect(sim.trace({ x: 0, y: 1.83, z: 0 }, direction(0), 0).headshot).toBe(false);
    expect(sim.trace({ x: 0, y: 2.60, z: 0 }, direction(0), 0).headshot).toBe(true);
    expect(sim.trace({ x: 0, y: BODY_HEIGHT+.1, z: 0 }, direction(0), 0).actor).toBeNull();
  });
  it('uses the wider round body, larger head and no hit on hat or twig arms',()=>{
    const sim=duel();
    expect(sim.trace({x:.8,y:.79,z:0},direction(0),0).actor?.id).toBe(1);
    expect(sim.trace({x:.4,y:2.60,z:0},direction(0),0).headshot).toBe(true);
    expect(sim.trace({x:0,y:3.3,z:0},direction(0),0).actor).toBeNull();
    expect(sim.trace({x:1.2,y:1.83,z:0},direction(0),0).actor).toBeNull();
  });
  it('cover blocks body and head shots', () => {
    const sim = duel(); sim.obstacles = [box];
    for (const y of [0.65, 1.83, 2.60]) {
      const hit = sim.trace({ x: 0, y, z: 0 }, direction(0), 0);
      expect(hit.actor).toBeNull(); expect(hit.distance).toBe(4);
    }
  });
});

describe('movement and aiming', () => {
  it('slides along cover and cannot tunnel through it during a sprint', () => {
    const sim = duel(); sim.obstacles = [box];
    sim.move(sim.player, 0, -30);
    expect(sim.player.z).toBeGreaterThan(-3.38);
    expect(circleTouchesObstacle(sim.player.x, sim.player.z, 0.74, box)).toBe(false);
    sim.move(sim.player, 6, -1);
    expect(sim.player.x).toBeGreaterThan(5);
  });
  it('moves relative to camera yaw and sprint increases speed', () => {
    const sim = duel();
    sim.update(0.1, { ...IDLE_INPUT, yaw: Math.PI / 2, moveZ: 1 });
    expect(sim.player.x).toBeCloseTo(-0.63);
    expect(sim.player.z).toBeCloseTo(0);
    const start = sim.player.x;
    sim.update(0.1, { ...IDLE_INPUT, yaw: Math.PI / 2, moveZ: 1, sprint: true });
    expect(start - sim.player.x).toBeCloseTo(1.02);
  });
  it('normalises diagonals to avoid a speed advantage', () => {
    const sim = duel();
    sim.update(0.1, { ...IDLE_INPUT, moveX: 1, moveZ: 1 });
    expect(Math.hypot(sim.player.x, sim.player.z)).toBeCloseTo(0.63);
  });
  it('rechecks the muzzle against cover even when a camera can see around it', () => {
    const sim = duel();
    sim.obstacles = [{ x: 0, z: -2, width: 1, depth: 1, height: 4 }];
    // Camera outside the wall sees the enemy, but the muzzle is behind the wall.
    const origin = { x: 3, y: 2.60, z: 0 }, length = Math.hypot(3, 10);
    sim.update(0.01, { ...IDLE_INPUT, shoot: true, aimOrigin: origin, aimDirection: { x: -3 / length, y: 0, z: -10 / length } });
    expect(sim.actors[1].hp).toBe(100);
    expect(sim.shots[0].hitId).toBeNull();
  });
});

describe('weapons and match lifecycle', () => {
  it('applies higher damage to a headshot than to the torso', () => {
    const body = duel(); body.update(0.01, { ...IDLE_INPUT, shoot: true });
    expect(body.actors[1].hp).toBe(100 - BODY_DAMAGE);
    const head = duel(); head.update(0.01, { ...IDLE_INPUT, pitch: Math.atan2(2.60 - 1.72, 10), shoot: true });
    expect(head.actors[1].hp).toBe(100 - HEAD_DAMAGE);
    expect(head.shots[0].headshot).toBe(true);
  });
  it('fires continuously beyond the former magazine without a reload pause', () => {
    const sim = duel(); sim.actors[1].alive = false;
    for(let i=0;i<60;i++) sim.update(0.1,{...IDLE_INPUT,shoot:true});
    expect(sim.player.shotsFired).toBeGreaterThan(30);
    const before = sim.player.shotsFired;
    sim.update(1,{...IDLE_INPUT,shoot:true});
    expect(sim.player.shotsFired - before).toBeGreaterThanOrEqual(5);
  });
  it('sets first place when the last opponent dies and freezes the result', () => {
    const sim = duel(); sim.actors[1].hp = BODY_DAMAGE;
    sim.update(0.01, { ...IDLE_INPUT, shoot: true });
    expect(sim.result).toEqual({ won: true, rank: 1 });
    expect(sim.aliveCount).toBe(1); expect(sim.player.kills).toBe(1);
    const time = sim.elapsed; sim.update(1);
    expect(sim.elapsed).toBe(time);
  });
  it('shrinks the safe zone and damages only actors outside it', () => {
    const sim = duel(); sim.actors[1].alive = false;
    for (let i = 0; i < 19; i++) sim.update(1);
    expect(sim.safeRadius).toBeLessThan(INITIAL_RADIUS); expect(sim.player.hp).toBe(100);
    sim.player.x = 70;
    sim.update(1);
    expect(sim.player.hp).toBeLessThan(100);
    expect(sim.zoneShrinking).toBe(true);
  });
  it('records the surviving count plus the human as the final losing rank', () => {
    const sim = new Simulation(5);
    sim.actors.forEach(a => { a.alive = a.id < 4; });
    sim.player.x = 70; sim.player.hp = 0.1;
    sim.update(0.1);
    expect(sim.result).toEqual({ won: false, rank: 4 });
    expect(sim.player.alive).toBe(false);
  });
  it('creates 19 bots with reproducible positions outside cover', () => {
    const a = new Simulation(123), b = new Simulation(123);
    expect(a.actors).toEqual(b.actors);
    expect(a.actors.filter(actor => !actor.isPlayer)).toHaveLength(19);
    expect(a.actors.every(actor => a.obstacles.every(box => !circleTouchesObstacle(actor.x, actor.z, 0.74, box)))).toBe(true);
  });
  it('bots fire at one another without requiring a human shot', () => {
    const sim = new Simulation(5);
    let botHitBot = false;
    for (let i = 0; i < 12 && !sim.result; i++) {
      sim.update(1);
      botHitBot ||= sim.shots.some(shot => shot.shooterId !== 0 && shot.hitId !== null && shot.hitId !== 0);
    }
    expect(botHitBot).toBe(true);
    expect(sim.actors.some(actor => !actor.isPlayer && actor.hp < 100)).toBe(true);
    expect(sim.player.shotsFired).toBe(0);
  });
  it('exposes even the exact centre after the final shrink, so a match cannot stall there', () => {
    const sim = duel();
    sim.player.hp = 1;
    sim.player.x = 0; sim.player.z = 0;
    sim.actors[1].x = 1;
    sim.elapsed = MATCH_SECONDS;
    sim.update(0.1);
    expect(sim.safeRadius).toBe(0);
    expect(sim.result).toEqual({ won: false, rank: 2 });
  });
});

describe('jump', () => {
  it('reaches about 8m on open ground with no input delay',()=>{
    const sim=duel();sim.obstacles=[];sim.actors[1].alive=false;
    sim.update(.01,{...IDLE_INPUT,jump:true});expect(sim.player.y).toBeGreaterThan(.14);
    let peak=sim.player.y,air=.01;
    while(sim.player.y>0&&air<3){sim.update(.01,IDLE_INPUT);air+=.01;peak=Math.max(peak,sim.player.y);}
    expect(peak).toBeGreaterThan(7.9);expect(peak).toBeLessThan(8.1);expect(air).toBeGreaterThan(2.05);expect(air).toBeLessThan(2.2);
  });
  it('emits one takeoff and landing event without delaying the initial jump',()=>{
    const sim=duel();sim.obstacles=[];
    sim.update(.01,{...IDLE_INPUT,jump:true});
    expect(sim.player.jumpSerial).toBe(1);expect(sim.player.vy).toBeGreaterThan(14);expect(sim.player.y).toBeGreaterThan(0);
    sim.update(.01,{...IDLE_INPUT,jump:true});expect(sim.player.jumpSerial).toBe(1);
    for(let i=0;i<240;i++)sim.update(.01,IDLE_INPUT);
    expect(sim.player.landSerial).toBe(1);expect(sim.player.y).toBe(0);expect(sim.player.vy).toBe(0);
  });
  it('raises the actual hit regions, rejects air jumps and lands', () => {
    const sim = duel(); sim.actors[1].alive = false;
    sim.update(0.1, { ...IDLE_INPUT, jump: true });
    expect(sim.player.y).toBeGreaterThan(0.4);
    const vy = sim.player.vy;
    sim.update(0.1, { ...IDLE_INPUT, jump: true });
    expect(sim.player.vy).toBeLessThan(vy);
    const head = sim.trace({ x: 0, y: 2.60 + sim.player.y, z: 10 }, direction(0), 1);
    expect(head.actor?.id).toBe(0); expect(head.headshot).toBe(true);
    sim.update(1);sim.update(1);sim.update(.2); expect(sim.player.y).toBe(0); expect(sim.player.vy).toBe(0);
  });
});

describe('shield, climbing and recoil-free shooting', () => {
  it('starts with 48 obstacles and 32 valid crystals; spawns fresh items every ten seconds', () => {
    const sim = new Simulation(73);
    expect(sim.obstacles).toHaveLength(48);
    expect(sim.crystals).toHaveLength(32);
    const ids = new Set(sim.crystals.map(c => c.id));
    expect(sim.crystals.every(c => sim.obstacles.every(b => !circleTouchesObstacle(c.x,c.z,0.9,b)))).toBe(true);
    sim.actors.slice(1).forEach(a => a.alive = false);
    for(let i=0;i<10;i++) sim.update(1);
    expect(sim.crystals.filter(c => !ids.has(c.id))).toHaveLength(12);
    const max = Math.max(...sim.crystals.map(c=>c.id));
    for(let i=0;i<10;i++) sim.update(1);
    expect(sim.crystals.some(c=>c.id>max)).toBe(true);
  });
  it('collects +10, caps at 100 and leaves a pickup at full shield', () => {
    const sim = duel(); sim.actors[1].alive = false;
    sim.crystals = Array.from({length:11},(_,id)=>({id,x:0,z:0}));
    sim.update(0.01);
    expect(sim.player.shield).toBe(100); expect(sim.player.hp).toBe(100);
    expect(sim.crystals).toHaveLength(1);
  });
  it('absorbs weapon damage before HP and spills excess to HP', () => {
    const sim = duel(); sim.actors[1].shield = 10;
    sim.update(0.01,{...IDLE_INPUT,shoot:true});
    expect(sim.actors[1].shield).toBe(0);
    expect(sim.actors[1].hp).toBe(84);
    expect(sim.shots[0]).toMatchObject({damage:26,shieldDamage:10,hitId:1,hitHead:{x:0,y:3.70,z:-10}});
    const other = duel(); other.actors[1].shield = 100;
    other.update(0.01,{...IDLE_INPUT,shoot:true});
    expect(other.actors[1].shield).toBe(74); expect(other.actors[1].hp).toBe(100);
    expect(other.shots[0]).toMatchObject({damage:26,shieldDamage:26});
  });
  it('jumps into a wall, stands on its top, jumps again and falls off the edge', () => {
    const sim = duel(); sim.actors[1].alive=false;
    sim.obstacles=[{x:0,z:-3,width:4,depth:2,height:3}];
    sim.update(0.5,{...IDLE_INPUT,jump:true,moveZ:1});
    expect(sim.player.y).toBeCloseTo(3); expect(sim.isGrounded(sim.player)).toBe(true);
    sim.update(0.1,{...IDLE_INPUT,jump:true});
    expect(sim.player.y).toBeGreaterThan(3.3);
    sim.update(1);sim.update(1);sim.update(.2); expect(sim.player.y).toBeCloseTo(3);
    sim.update(1,{...IDLE_INPUT,moveZ:1});
    sim.update(1); expect(sim.player.y).toBe(0);
  });
  it('never displaces the player when firing, including next to cover', () => {
    const sim = duel();
    sim.update(0.01,{...IDLE_INPUT,shoot:true});
    expect(sim.player.z).toBe(0);expect(sim.player.x).toBe(0);expect(sim.player.shotsFired).toBe(1);
    const stopped = duel();
    stopped.obstacles=[{x:0,z:BODY_RADIUS+.52,width:4,depth:1,height:3}];
    stopped.update(0.01,{...IDLE_INPUT,shoot:true});
    expect(stopped.player.z).toBe(0);
    expect(circleTouchesObstacle(stopped.player.x,stopped.player.z,0.74,stopped.obstacles[0])).toBe(false);
  });
});

describe('damage number payload',()=>{
  it('reports actual HP damage, capped at remaining health, and no damage for a blocked shot',()=>{
    const s=duel();s.actors[1].hp=8;
    s.update(.01,{...IDLE_INPUT,shoot:true});
    expect(s.shots[0]).toMatchObject({damage:8,shieldDamage:0,hitId:1});
    const b=duel();b.obstacles=[box];b.update(.01,{...IDLE_INPUT,shoot:true});
    expect(b.shots[0].hitId).toBeNull();expect(b.shots[0].damage).toBeUndefined();
  });
});
