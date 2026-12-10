import {describe,it,expect} from 'vitest';
import {fireDragDelta,touchLookGain,TOUCH_LOOK_GAIN} from './controls';
describe('responsive fire touch look',()=>{
  it('ignores 2px initial jitter, but accumulates small motion and tracks reversals anywhere',()=>{
    const a={x:100,y:100,active:false};
    expect(fireDragDelta(a,101,100)).toEqual({dx:0,dy:0});
    expect(fireDragDelta(a,102,100)).toEqual({dx:0,dy:0});
    expect(fireDragDelta(a,108,100)).toEqual({dx:6,dy:0});
    expect(fireDragDelta(a,109,101)).toEqual({dx:1,dy:1});
    expect(fireDragDelta(a,100,100)).toEqual({dx:-9,dy:-1});
  });
  it('raises firing touch sensitivity by 40% but preserves ordinary and scoped aim',()=>{
    expect(touchLookGain(true,false)/TOUCH_LOOK_GAIN).toBeCloseTo(1.4);
    expect(touchLookGain(false,false)).toBe(TOUCH_LOOK_GAIN);
    expect(touchLookGain(true,true)).toBe(TOUCH_LOOK_GAIN);
    expect(touchLookGain(false,true)).toBe(TOUCH_LOOK_GAIN);
  });
});