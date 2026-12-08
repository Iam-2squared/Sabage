import {test,expect} from '@playwright/test';
test('online map draws the new exposed geometry and glacier on desktop and mobile WebGL',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  for(const viewport of [{width:1280,height:720},{width:844,height:390}]){
    await page.setViewportSize(viewport);await page.goto('/');
    await expect(page.locator('#start')).toBeVisible();
    const result=await page.evaluate(async()=>{
      const path='/src/simulation.ts';const {Simulation}=await import(path);
      const sim=new Simulation(4,true),player=sim.joinOnline();
      const renderer=(window as any).__SABAGE__.renderer;
      const views=[];
      for(const [x,z,yaw] of [[0,16,0],[-70,-45,Math.PI],[-20,45,Math.PI],[78,0,-Math.PI/2]]){
        player.x=x;player.z=z;renderer.render(sim,yaw,0,0);
        const group=renderer.scenery;const names=group.children.map((m:any)=>m.name);
        const gl=renderer.renderer.getContext();const pixel=new Uint8Array(4);
        gl.readPixels(Math.floor(gl.drawingBufferWidth/2),Math.floor(gl.drawingBufferHeight/2),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        views.push({names,draws:renderer.renderer.info.render.calls,error:gl.getError(),lit:pixel[0]+pixel[1]+pixel[2]>0});
      }
      return views;
    });
    for(const v of result){expect(v.names).toEqual(['exposed-cover','snow-terrain','continuous-glacier']);expect(v.draws).toBeGreaterThan(3);expect(v.error).toBe(0);expect(v.lit).toBe(true);}
    expect(errors).toEqual([]);
  }
});
