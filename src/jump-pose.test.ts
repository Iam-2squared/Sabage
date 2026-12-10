import {describe,it,expect} from 'vitest';
import {updateJumpPose,jumpVisualScale} from './jump-pose';
describe('snowman elastic jump presentation',()=>{
  it('compresses on the same frame as the jump, extends, then settles',()=>{
    let a={alive:true,vy:0,jumpSerial:0,landSerial:0};
    let p=updateJumpPose(undefined,a,0);
    a={...a,vy:9.4,jumpSerial:1};p=updateJumpPose(p,a,.016);
    expect(jumpVisualScale(p,a.vy).y).toBe(.78);expect(jumpVisualScale(p,a.vy).x).toBeGreaterThan(1);
    p=updateJumpPose(p,a,.045);expect(jumpVisualScale(p,a.vy).y).toBeCloseTo(.74);
    p=updateJumpPose(p,a,.085);expect(jumpVisualScale(p,a.vy).y).toBeCloseTo(1.18);
    p=updateJumpPose(p,a,.08);expect(p.phase).toBe('takeoff');
    p=updateJumpPose(p,a,.07);expect(p.phase).toBe('idle');
    a={...a,vy:0,landSerial:1};p=updateJumpPose(p,a,.016);
    expect(jumpVisualScale(p,0).y).toBe(.70);
    p=updateJumpPose(p,a,.055);expect(jumpVisualScale(p,0).y).toBeCloseTo(.64);
    p=updateJumpPose(p,a,.1);p=updateJumpPose(p,a,.1);expect(p.phase).toBe('land');
    p=updateJumpPose(p,a,.09);expect(jumpVisualScale(p,0).y).toBe(1);
  });
  it('does not replay events on respawn and allows an immediate next jump',()=>{
    const a={alive:true,vy:0,jumpSerial:1,landSerial:1};
    let p=updateJumpPose(undefined,a,0);
    expect(p.phase).toBe('idle');
    p=updateJumpPose(p,{...a,jumpSerial:2},.016);expect(p.phase).toBe('takeoff');
    p=updateJumpPose(p,{...a,jumpSerial:2,landSerial:2},.016);expect(p.phase).toBe('land');
    p=updateJumpPose(p,{...a,jumpSerial:3,landSerial:2},.016);expect(p.phase).toBe('takeoff');
    p=updateJumpPose(p,{...a,alive:false},.016);expect(p.phase).toBe('idle');
    p=updateJumpPose(p,{...a,jumpSerial:0,landSerial:0},.016);expect(p.phase).toBe('idle');
  });
});
