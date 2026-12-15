import { test, expect, type Page, type CDPSession } from '@playwright/test';

type Point = { id: number; x: number; y: number };

async function start(page: Page, touch = false) {
  await page.goto('/');
  await expect(page.locator('#start-screen')).toBeVisible();
  if (touch) await page.locator('#start').tap();
  else await page.locator('#start').click();
  await expect(page.locator('#battle-screen')).toBeVisible();
  await expect(page.locator('#start-screen')).toBeHidden();
  await expect(page.locator('#alive')).toHaveText('20');
  expect(await page.evaluate(() => {
    const sim = (window as any).__SABAGE__.simulation;
    return { count: sim.actors.length, humans: sim.actors.filter((a: any) => a.isPlayer).length };
  })).toEqual({ count: 20, humans: 1 });
}

async function isolateControls(page: Page) {
  await page.evaluate(() => {
    const { simulation: sim, controls } = (window as any).__SABAGE__;
    sim.obstacles = []; sim.crystals = [];
    sim.player.x = 0;
    sim.player.z = 0;
    sim.actors.slice(1).forEach((actor: any, i: number) => { actor.x = 1000 + i * 20; actor.z = 1000; });
    controls.reset();
  });
}

async function state(page: Page) {
  return page.evaluate(() => {
    const { simulation: sim, controls: c } = (window as any).__SABAGE__;
    return {
      x: sim.player.x, z: sim.player.z, elapsed: sim.elapsed,
      shots: sim.player.shotsFired, scoped: c.scoped,
      moveX: c.moveX, moveY: c.moveY, yaw: c.yaw, pitch: c.pitch,
      firing: c.firing, sprint: c.sprint, sneaking:c.sneaking,
    };
  });
}

async function center(page: Page, selector: string) {
  const bounds = await page.locator(selector).boundingBox();
  if (!bounds) throw new Error(`Missing bounds for ${selector}`);
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

async function touch(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: Point[]) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map((point) => ({ ...point, radiusX: 4, radiusY: 4, force: 1 })),
  });
}

const moved = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(b.x - a.x, b.z - a.z);

test.describe('mobile landscape', () => {
  test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

  test('landscape sizes keep HP and radar clear of the controls and counters without AMMO', async ({ page }) => {
    await start(page, true);
    await page.locator('[data-weapon=sniper]').tap();
    for (const [width, height] of [[568, 320], [667, 320], [740, 360], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await expect(page.locator('.ammo-panel')).toHaveCount(0);
      const radar=(await page.locator('#enemy-radar').boundingBox())!;
      expect(radar.y).toBeCloseTo(0,0);
      expect(radar.width).toBeCloseTo(Math.min(104,Math.max(68,width*.12)),0);
      expect(radar.width/radar.height).toBeCloseTo(2,1);
      expect(radar.x+radar.width/2).toBeCloseTo(width/2,0);
      const hp = (await page.locator('.health-panel').boundingBox())!;
      for (const selector of ['#joystick', '.alive-panel']) {
        const other = (await page.locator(selector).boundingBox())!;
        const overlaps = hp.x < other.x + other.width && hp.x + hp.width > other.x && hp.y < other.y + other.height && hp.y + hp.height > other.y;
        expect(overlaps, `${width}x${height}: HP overlaps ${selector}`).toBe(false);
      }
      const joy = (await page.locator('#joystick').boundingBox())!;
      const jump = (await page.locator('#jump').boundingBox())!;
      const fire = (await page.locator('#fire').boundingBox())!;
      expect(joy.x + joy.width, `${width}x${height}: joystick stays left`).toBeLessThan(width / 2);
      expect(jump.x).toBeGreaterThan(width / 2);
      expect(jump.y).toBeGreaterThanOrEqual(fire.y + fire.height);
      expect(fire.width).toBe(height<=380?86:100);
      const scope=(await page.locator('#scope').boundingBox())!;
      expect(fire.x-(scope.x+scope.width)).toBeGreaterThanOrEqual(17.5);
      expect(hp.x).toBeGreaterThanOrEqual(joy.x+joy.width+5);
      const slots=(await page.locator('#weapon-bar').boundingBox())!;
      expect(slots.x).toBeGreaterThan(hp.x+hp.width);expect(slots.x+slots.width).toBeLessThan(width);
      for(const slot of await page.locator('.weapon-slot').all()){const b=(await slot.boundingBox())!;expect(b.width).toBeCloseTo(b.height,0);}
      
      expect(hp.y+hp.height).toBeGreaterThanOrEqual(height-8);
      await expect(page.locator('#sprint')).toHaveCount(0);
      expect(fire.x, `${width}x${height}: fire stays right`).toBeGreaterThan(width / 2);
      for (const selector of ['#fire', '#jump', '.alive-panel', '.zone-panel']) {
        const other = (await page.locator(selector).boundingBox())!;
        const overlaps = radar.x < other.x + other.width && radar.x + radar.width > other.x && radar.y < other.y + other.height && radar.y + radar.height > other.y;
        expect(overlaps, `${width}x${height}: radar overlaps ${selector}`).toBe(false);
      }
    }
  });

  test('starts immediately with 19 BOTs and preserves the specified left/right layout', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await start(page, true);
    const look = await page.locator('#look-pad').boundingBox();
    const joy = await page.locator('#joystick').boundingBox();
    const fire = await page.locator('#fire').boundingBox();
    expect(look!.x).toBeCloseTo(422, 0);
    expect(look!.width).toBeCloseTo(422, 0);
    expect(joy!.x + joy!.width).toBeLessThan(422);
    expect(joy!.y).toBeGreaterThan(195);
    expect(fire!.x).toBeGreaterThan(422);
    await expect(page.locator('#world canvas')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('radar marks living opponents red, rotates with yaw and removes dead contacts',async({page})=>{
    await start(page,true);await isolateControls(page);
    await page.evaluate(()=>{const {simulation:s,controls:c}=(window as any).__SABAGE__;s.actors[1].x=0;s.actors[1].z=-20;c.yaw=0;});
    const dot=page.locator('#radar-dots [data-actor="1"]');
    await expect(dot).toHaveAttribute('fill','#ff565f');
    await expect.poll(async()=>Number(await dot.getAttribute('cy'))).toBeLessThan(78);
    await page.evaluate(()=>{(window as any).__SABAGE__.controls.yaw=Math.PI;});
    await expect(dot).toHaveAttribute('data-rear','true');
    await page.evaluate(()=>{(window as any).__SABAGE__.simulation.actors[1].alive=false;});
    await expect(dot).toHaveCount(0);
  });

  test('three simultaneous touches move, aim and fire; cancellation and blur release input', async ({ page, context }) => {
    await start(page, true);
    await isolateControls(page);
    const cdp = await context.newCDPSession(page);
    const joy = await center(page, '#joystick');
    const fire = await center(page, '#fire');
    const before = await state(page);
    await touch(cdp, 'touchStart', [
      { id: 1, x: 570, y: 140 },
      { id: 2, ...joy },
      { id: 3, ...fire },
    ]);
    await touch(cdp, 'touchMove', [
      { id: 1, x: 635, y: 120 },
      { id: 2, x: joy.x, y: joy.y - 44 },
      { id: 3, ...fire },
    ]);
    await expect.poll(async () => {
      const now = await state(page);
      return moved(before, now) > 0.6 && now.shots > 0 && now.yaw < -0.2 && now.pitch > 0.05 && now.firing;
    }).toBe(true);
    await touch(cdp, 'touchCancel', []);
    await expect.poll(async () => {
      const now = await state(page);
      return now.moveX === 0 && now.moveY === 0 && !now.firing;
    }).toBe(true);
    await touch(cdp, 'touchStart', [{ id: 4, x: joy.x, y: joy.y - 40 }, { id: 5, ...fire }]);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    expect(await state(page)).toMatchObject({ moveX: 0, moveY: 0, firing: false, sprint: false });
    await touch(cdp, 'touchCancel', []);
    expect(await page.evaluate(() => ({ x: scrollX, y: scrollY, scale: visualViewport!.scale }))).toEqual({ x: 0, y: 0, scale: 1 });
  });

  test('outer joystick drag increases actual movement speed and returns to walking', async ({ page, context }) => {
    await start(page, true);
    await isolateControls(page);
    const cdp = await context.newCDPSession(page);
    const joy = await center(page, '#joystick');
    await touch(cdp, 'touchStart', [{ id: 1, x: joy.x, y: joy.y - 44 }]);
    const walkingStart = await state(page);
    await expect.poll(async () => (await state(page)).elapsed - walkingStart.elapsed).toBeGreaterThan(0.3);
    const walkingEnd = await state(page);
    await touch(cdp, 'touchMove', [{ id: 1, x: joy.x, y: joy.y - 70 }]);
    await expect.poll(async () => (await state(page)).sprint).toBe(true);
    const runningStart = await state(page);
    await expect.poll(async () => (await state(page)).elapsed - runningStart.elapsed).toBeGreaterThan(0.3);
    const runningEnd = await state(page);
    await touch(cdp, 'touchEnd', []);
    const walkSpeed = moved(walkingStart, walkingEnd) / (walkingEnd.elapsed - walkingStart.elapsed);
    const runSpeed = moved(runningStart, runningEnd) / (runningEnd.elapsed - runningStart.elapsed);
    expect(walkSpeed).toBeGreaterThan(5);
    expect(runSpeed / walkSpeed).toBeGreaterThan(1.4);
    expect((await state(page)).sprint).toBe(false);
    await touch(cdp, 'touchStart', [{ id: 3, ...joy }]);
    await touch(cdp, 'touchMove', [{ id: 3, x: joy.x + 70, y: joy.y }]);
    await expect.poll(async () => (await state(page)).sprint).toBe(true);
    await touch(cdp, 'touchMove', [{ id: 3, x: joy.x + 30, y: joy.y }]);
    await expect.poll(async () => (await state(page)).sprint).toBe(false);
    await touch(cdp, 'touchEnd', []);
  });

  test('centre joystick tap toggles sneak; dragging cannot toggle it and sneak overrides sprint',async({page,context})=>{
    await start(page,true);await isolateControls(page);
    const cdp=await context.newCDPSession(page),joy=await center(page,'#joystick');
    await touch(cdp,'touchStart',[{id:1,...joy}]);await touch(cdp,'touchEnd',[]);
    await expect.poll(async()=> (await state(page)).sneaking).toBe(true);
    await touch(cdp,'touchStart',[{id:2,...joy}]);await touch(cdp,'touchMove',[{id:2,x:joy.x,y:joy.y-70}]);
    const before=await state(page);await expect.poll(async()=> (await state(page)).elapsed-before.elapsed).toBeGreaterThan(.25);
    const after=await state(page);expect(after.sprint).toBe(false);expect(moved(before,after)/(after.elapsed-before.elapsed)).toBeCloseTo(3.2,0);
    await touch(cdp,'touchEnd',[]);expect((await state(page)).sneaking).toBe(true);
    await touch(cdp,'touchStart',[{id:3,...joy}]);await touch(cdp,'touchEnd',[]);
    await expect.poll(async()=> (await state(page)).sneaking).toBe(false);
  });

  test('jump button moves player vertically and lands', async ({ page }) => {
    await start(page, true); await isolateControls(page);
    await page.locator('#jump').tap();
    const height = () => page.evaluate(() => (window as any).__SABAGE__.simulation.player.y);
    await expect.poll(height).toBeGreaterThan(5.2);
    await expect.poll(height).toBe(0);
  });

  test('crystal pickup updates shield above HP and firing does not move the character', async ({ page, context }) => {
    await start(page, true); await isolateControls(page);
    await page.evaluate(() => { const {simulation:s}=(window as any).__SABAGE__; s.crystals=[{id:999,x:s.player.x,z:s.player.z}]; });
    await expect(page.locator('#shield')).toHaveText('10');
    await expect(page.locator('#hp')).toHaveText('100');
    await expect(page.locator('#shield-fill')).toHaveCSS('width', /px/);
    const hp=(await page.locator('#health-fill').boundingBox())!;
    const shield=(await page.locator('#shield-fill').boundingBox())!;
    expect(shield.y).toBeLessThan(hp.y);
    const before=await state(page);
    const cdp=await context.newCDPSession(page), fire=await center(page,'#fire');
    await touch(cdp,'touchStart',[{id:1,...fire}]);
    await expect.poll(async()=> (await state(page)).shots).toBeGreaterThan(before.shots);
    expect(moved(before,await state(page))).toBeLessThan(.001);
    await touch(cdp,'touchEnd',[]);
  });

  test('selects all weapons on second-finger contact while joystick stays held',async({page,context})=>{
    await start(page,true);await isolateControls(page);
    const cdp=await context.newCDPSession(page),joy=await center(page,'#joystick');
    const moving={id:1,x:joy.x,y:joy.y-40};
    await touch(cdp,'touchStart',[moving]);
    await expect.poll(async()=> (await state(page)).moveY).toBeGreaterThan(.3);
    const active=[moving];
    for(const [id,weapon] of [[2,'pump'],[3,'sniper'],[4,'rocket'],[5,'assault']] as const){
      const slot=await center(page,'[data-weapon='+weapon+']');
      const before=await state(page);
      active.push({id,...slot});
      await touch(cdp,'touchStart',active);
      // The second finger is still held; selection cannot depend on click.
      await expect(page.locator('[data-weapon='+weapon+']')).toHaveAttribute('aria-pressed','true');
      await expect.poll(()=>page.evaluate(()=> (window as any).__SABAGE__.simulation.player.weapon)).toBe(weapon);
      expect((await state(page)).moveY).toBeGreaterThan(.3);
      await expect.poll(async()=> (await state(page)).z).toBeLessThan(before.z);
      // CDP touchEnd releases the entire gesture, not just a selected finger.
      // Keep the joystick and existing fingers held until all slots are tested.
    }
    await touch(cdp,'touchEnd',[]);
    await expect.poll(async()=> (await state(page)).moveY).toBe(0);
  });

  test('scope toggles, zooms the actual camera and allows continuous touch fire', async ({ page, context }) => {
    await start(page, true); await isolateControls(page);
    await expect(page.locator('#reload')).toHaveCount(0);
    await expect(page.locator('#ammo')).toHaveCount(0);
    await expect(page.locator('#scope')).toBeHidden();
    await page.locator('[data-weapon=sniper]').tap();
    await expect(page.locator('#scope')).toBeVisible();
    await page.locator('#scope').tap();
    await expect(page.locator('#scope')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#scope-mask')).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).__SABAGE__.renderer.camera.fov)).toBe(30);
    const cdp=await context.newCDPSession(page), fire=await center(page,'#fire');
    await touch(cdp,'touchStart',[{id:1,...fire}]);
    await expect.poll(async()=> (await state(page)).shots).toBeGreaterThan(0);
    await touch(cdp,'touchEnd',[]);
    await page.locator('#scope').tap();
    await expect(page.locator('#scope-mask')).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as any).__SABAGE__.renderer.camera.fov)).toBe(66);
  });

  test('switches actual first/third person camera on touch-down without changing zoom or firing',async({page,context})=>{
    await start(page,true);await isolateControls(page);
    await page.evaluate(()=>{const {simulation:s,controls:c}=(window as any).__SABAGE__;s.bot=()=>{};s.player.displayName='Me';c.yaw=0;c.pitch=0;});
    const toggle=page.locator('#view-toggle');
    const cameraState=()=>page.evaluate(()=>{const {simulation:s,renderer:r}=(window as any).__SABAGE__;const a=s.player,p=r.camera.position;return {distance:Math.hypot(p.x-a.x,p.z-a.z),height:p.y-a.y,fov:r.camera.fov,visible:r.actors.get(a.id)?.visible,shots:a.shotsFired};});
    await expect(toggle).toHaveText('TPS');
    await expect.poll(async()=> (await cameraState()).distance).toBeGreaterThan(5);
    const cdp=await context.newCDPSession(page),point=await center(page,'#view-toggle');
    await touch(cdp,'touchStart',[{id:11,...point}]);
    // Verify that the camera has already changed while the finger is held down.
    await expect(toggle).toHaveText('FPS');
    await expect.poll(async()=> (await cameraState()).distance).toBeLessThan(.001);
    await touch(cdp,'touchEnd',[]);
    await expect(toggle).toHaveText('FPS');
    expect((await cameraState()).height).toBeCloseTo(1.72);
    expect((await cameraState()).fov).toBe(66);
    expect((await cameraState()).visible).toBe(false);
    await expect(page.locator('#player-names .own-name')).toHaveCount(0);
    await page.locator('[data-weapon=sniper]').tap();
    await page.locator('#scope').tap();
    await expect.poll(async()=> (await cameraState()).fov).toBe(30);
    await page.locator('#scope').tap();
    await expect.poll(async()=> (await cameraState()).fov).toBe(66);
    expect((await cameraState()).distance).toBeLessThan(.001);
    await toggle.tap();
    await expect(toggle).toHaveText('TPS');
    await expect.poll(async()=> (await cameraState()).distance).toBeGreaterThan(5);
    expect((await cameraState()).visible).toBe(true);
    expect((await cameraState()).shots).toBe(0);
    // Keyboard activation remains available and no extra click toggles the state.
    await toggle.focus();await page.keyboard.press('Enter');
    await expect(toggle).toHaveText('FPS');
    await expect.poll(async()=> (await cameraState()).distance).toBeLessThan(.001);
  });

  test('holding FIRE responds to small drags inside the button and tracks continuously',async({page,context})=>{
    await start(page,true);await isolateControls(page);
    const cdp=await context.newCDPSession(page),fire=await center(page,'#fire');
    await touch(cdp,'touchStart',[{id:1,...fire}]);
    await expect.poll(async()=> (await state(page)).shots).toBeGreaterThan(0);
    const before=await state(page);
    await touch(cdp,'touchMove',[{id:1,x:fire.x-8,y:fire.y}]);
    await expect.poll(async()=> (await state(page)).yaw-before.yaw).toBeGreaterThan(.03);
    await touch(cdp,'touchMove',[{id:1,x:fire.x-95,y:fire.y-48}]);
    await expect.poll(async()=>{const s=await state(page);return s.yaw>before.yaw+.15&&s.pitch>before.pitch+.08&&s.shots>before.shots&&s.firing;}).toBe(true);
    const turned=await state(page);
    await touch(cdp,'touchMove',[{id:1,...fire}]);
    await expect.poll(async()=> (await state(page)).yaw).toBeLessThan(turned.yaw-.5);
    expect(Math.abs((await state(page)).yaw-before.yaw)).toBeLessThan(.03);
    await touch(cdp,'touchEnd',[]);
    await expect.poll(async()=> (await state(page)).firing).toBe(false);
  });

  test('player names follow heads, hide behind cover and on death, and render names as text',async({page})=>{
    await start(page,true);await isolateControls(page);
    await page.evaluate(()=>{const {simulation:s,controls:c}=(window as any).__SABAGE__;s.bot=()=>{};s.player.displayName='Me';const b=s.actors[1];b.x=0;b.z=-12;b.displayName='雪 <b>Test</b>';c.yaw=0;c.pitch=0;});
    const own=page.locator('#player-names [data-actor="0"]'),enemy=page.locator('#player-names [data-actor="1"]');
    await expect(own).toHaveText('Me');await expect(own).toBeVisible();
    await expect(enemy).toHaveText('雪 <b>Test</b>');await expect(enemy).toBeVisible();await expect(enemy.locator('b')).toHaveCount(0);
    const before=await enemy.boundingBox();
    await page.evaluate(()=>{(window as any).__SABAGE__.simulation.actors[1].x=3;});
    await expect.poll(async()=> (await enemy.boundingBox())!.x).toBeGreaterThan(before!.x+10);
    await page.evaluate(()=>{const s=(window as any).__SABAGE__.simulation;s.obstacles=[{x:1.5,z:-6,width:8,depth:2,height:5}];});
    await expect(enemy).toBeHidden();
    await page.evaluate(()=>{(window as any).__SABAGE__.simulation.obstacles=[];});
    await expect(enemy).toBeVisible();
    await page.locator('[data-weapon=sniper]').tap();
    await page.locator('#scope').tap();await expect(own).toHaveCount(0);
    await page.locator('#scope').tap();await expect(own).toBeVisible();
    await page.evaluate(()=>{(window as any).__SABAGE__.simulation.actors[1].alive=false;});
    await expect(enemy).toHaveCount(0);
    await page.evaluate(()=>{(window as any).__SABAGE__.simulation.actors[1].alive=true;});
    await expect(enemy).toBeVisible();
    await page.evaluate(()=>{const s=(window as any).__SABAGE__.simulation;s.actors=s.actors.filter((a:any)=>a.id!==1);});
    await expect(enemy).toHaveCount(0);
  });

  test('damage labels show actual numbers over enemies, blue shield and grey HP, then expire',async({page})=>{
    // Keep the target stationary and isolate label verification from camera shake.
    await page.emulateMedia({reducedMotion:'reduce'});
    await start(page,true);await isolateControls(page);
    await page.evaluate(()=>{const {simulation:s,controls:c}=(window as any).__SABAGE__;s.bot=()=>{};const b=s.actors[1];b.x=0;b.z=-8;b.shield=10;b.hp=100;b.alive=true;s.actors.slice(2).forEach((a:any)=>a.alive=false);c.pitch=0;c.yaw=0;});
    await page.locator('#view-toggle').tap();
    const cdp=await page.context().newCDPSession(page),fire=await center(page,'#fire');
    await touch(cdp,'touchStart',[{id:1,...fire}]);
    const blue=page.locator('#damage-numbers .shield-damage').first(),grey=page.locator('#damage-numbers .hp-damage').first();
    await expect(blue).toHaveText('26');await expect(blue).toBeVisible();
    await expect(grey).toHaveText('26');await expect(grey).toBeVisible();
    await touch(cdp,'touchEnd',[]);
    await expect(page.locator('#damage-numbers span')).toHaveCount(0,{timeout:5000});
  });

  test('damage shakes HP briefly but firing leaves aim steady', async ({ page, context }) => {
    await start(page, true); await isolateControls(page);
    const cdp = await context.newCDPSession(page);
    const fire = await center(page, '#fire');
    await page.evaluate(()=>{const {simulation:s,controls:c}=(window as any).__SABAGE__;s.bot=()=>{};c.yaw=0;c.pitch=0;});
    await expect.poll(()=>page.evaluate(()=> (window as any).__SABAGE__.renderer.getAim().direction.y)).toBeCloseTo(0,4);
    const baseline = await page.evaluate(() => (window as any).__SABAGE__.renderer.getAim().direction.y);
    await touch(cdp, 'touchStart', [{ id: 1, ...fire }]);
    await expect.poll(async () => page.evaluate(() => {
      const { simulation, renderer } = (window as any).__SABAGE__;
      return { shots: simulation.player.shotsFired, aimY: renderer.getAim().direction.y };
    }).then(s => s.shots > 0 && Math.abs(s.aimY-baseline)<.0001)).toBe(true);
    expect(await page.evaluate(() => (window as any).__SABAGE__.renderer.getAim().direction.y)).toBeCloseTo(baseline,4);
    await touch(cdp, 'touchEnd', []);
    await page.evaluate(() => { (window as any).__SABAGE__.simulation.player.hp = 74; });
    await expect(page.locator('#hp')).toHaveText('74');
    await expect(page.locator('.health-panel')).toHaveClass(/damage-shake/);
    await expect(page.locator('.health-panel')).not.toHaveClass(/damage-shake/);
  });

  test('storm death fixes rank, rematch resets twenty actors and title button returns home', async ({ page }) => {
    await start(page, true);
    await page.evaluate(() => {
      const sim = (window as any).__SABAGE__.simulation;
      sim.elapsed = 184;
      sim.player.x = 70;
      sim.player.z = 70;
      sim.player.hp = 0.01;
    });
    await expect(page.locator('#result-screen')).toBeVisible();
    await expect(page.locator('#rank')).toHaveText('#20');
    await expect(page.locator('#result-title')).toHaveText('DEFEAT');
    await page.locator('#rematch').tap();
    await expect(page.locator('#battle-screen')).toBeVisible();
    await expect(page.locator('#alive')).toHaveText('20');
    expect((await state(page)).shots).toBe(0);
    await page.evaluate(() => {
      const sim = (window as any).__SABAGE__.simulation;
      sim.actors.slice(2).forEach((actor: any) => { actor.alive = false; });
      sim.actors[1].hp = 0.01;
      sim.actors[1].x = 70;
      sim.actors[1].z = 70;
      sim.player.x = 0;
      sim.player.z = 0;
      sim.elapsed = 184;
    });
    await expect(page.locator('#result-screen')).toBeVisible();
    await expect(page.locator('#result-title')).toHaveText('VICTORY');
    await expect(page.locator('#rank')).toHaveText('#1');
    await page.locator('#back').tap();
    await expect(page.locator('#start-screen')).toBeVisible();
    await expect(page.locator('#battle-screen')).toBeHidden();
    await expect(page.locator('#result-screen')).toBeHidden();
  });
});

test.describe('desktop support', () => {
  test.use({ viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false });

  test('desktop WASD, Shift, Space, free mouse look, left fire and right scope', async ({ page }) => {
    // Exercise the fallback without requiring pointer lock support in headless Chromium.
    await page.addInitScript(() => {
      HTMLElement.prototype.requestPointerLock = () => Promise.reject(new Error('Test unlocked mouse look'));
    });
    await start(page);
    await isolateControls(page);
    for (const [key,x,y] of [['w',0,1],['a',-1,0],['s',0,-1],['d',1,0]] as const) {
      await page.keyboard.down(key);
      expect(await state(page)).toMatchObject({moveX:x,moveY:y});
      await page.keyboard.up(key);
    }
    const before = await state(page);
    await page.keyboard.down('w');
    await expect.poll(async () => (await state(page)).z).toBeLessThan(before.z - 0.5);
    await page.keyboard.down('Shift');
    expect((await state(page)).sprint).toBe(true);
    await page.keyboard.up('Shift');
    await page.keyboard.up('w');
    expect(await state(page)).toMatchObject({ moveX:0,moveY:0,sprint:false });
    await page.keyboard.press('Space');
    await expect.poll(() => page.evaluate(() => (window as any).__SABAGE__.simulation.player.y)).toBeGreaterThan(0.3);
    await expect.poll(() => page.evaluate(() => (window as any).__SABAGE__.simulation.player.y)).toBe(0);
    await page.mouse.move(750,160);
    await page.mouse.move(840,135,{steps:3});
    await expect.poll(async()=>{const now=await state(page);return now.yaw < -0.2 && now.pitch > 0 && !now.firing && now.shots===0;}).toBe(true);
    await page.mouse.down({button:'left'});
    await expect.poll(async()=> (await state(page)).shots).toBeGreaterThan(0);
    // Scope while left fire is held: mouse button chording must not cancel shooting.
    await page.keyboard.press('Digit3');
    await page.mouse.down({button:'right'});
    await page.mouse.up({button:'right'});
    await expect(page.locator('#scope-mask')).toBeVisible();
    expect((await state(page)).firing).toBe(true);
    await page.mouse.up({button:'left'});
    expect((await state(page)).firing).toBe(false);
    await page.mouse.click(840,135,{button:'right'});
    await expect(page.locator('#scope-mask')).toBeHidden();
    await page.keyboard.down('d');
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    expect(await state(page)).toMatchObject({moveX:0,moveY:0,firing:false});
    await page.keyboard.up('d');
  });
});

test('opaque snowmen and crystals are batched without reducing geometry or pixel ratio',async({page})=>{
  await page.goto('/');await page.locator('#start').click();
  const info=await page.evaluate(()=>{
    const {simulation:s,renderer:r,controls:c}=(window as any).__SABAGE__;
    s.bot=()=>{};s.player.x=0;s.player.z=0;s.player.y=0;c.yaw=0;c.pitch=0;
    s.actors.slice(1).forEach((a:any,i:number)=>{a.x=(i%5-2)*2;a.z=-14-Math.floor(i/5)*4;a.y=0;a.alive=true;});
    s.crystals=Array.from({length:90},(_,i)=>({id:i+1,x:(i%10-5)*1.5,z:-9-Math.floor(i/10)*2}));
    r.render(s,0,0,0);
    const batches=Array.from(r.actorBatches.values() as Iterable<Map<any,any>>).flatMap(m=>Array.from(m.values()));
    return {snow:batches.find(b=>b.geometry===r.snowGeometry)?.count,crystals:r.crystalBatch.count,geometry:r.crystalBatch.geometry===r.crystalGeometry,pixel:r.renderer.getPixelRatio(),expectedPixel:Math.min(devicePixelRatio||1,1.5),calls:r.renderer.info.render.calls,maps:[r.snowTexture,r.iceTexture,r.groundTexture,r.industrialTexture].every((x:any)=>x.image.width===256&&x.image.height===256&&x.generateMipmaps),snowMap:r.snow.map===r.snowTexture};
  });
  expect(info.snow).toBe(20);expect(info.crystals).toBe(90);expect(info.geometry).toBe(true);expect(info.pixel).toBe(info.expectedPixel);expect(info.calls).toBeLessThan(50);expect(info.maps).toBe(true);expect(info.snowMap).toBe(true);
});


test('stylized world artwork is static and the ladder instruction is removed',async({page})=>{
  await page.goto('/');await page.locator('#start').click();
  const result=await page.evaluate(async()=>{
    const game=(window as any).__SABAGE__,r=game.renderer;
    const {Simulation}=await import('/src/simulation.ts');
    const s=new Simulation(42,true);s.joinOnline();
    r.render(s,0,0,0);
    return {art:r.scenery.children.some((x:any)=>x.name==='arena-art'),signs:r.scenery.children.some((x:any)=>x.name==='arena-facility-signs'),hint:document.getElementById('ladder-hint')!==null,calls:r.renderer.info.render.calls};
  });
  expect(result.art).toBe(true);expect(result.signs).toBe(true);expect(result.hint).toBe(false);expect(result.calls).toBeLessThan(50);
});


test('four square weapon buttons switch by unlocked mouse and numeric keys while moving',async({page})=>{
  await page.addInitScript(()=>{HTMLElement.prototype.requestPointerLock=()=>Promise.reject(new Error('Test unlocked weapon controls'));});
  await start(page);await isolateControls(page);
  await page.keyboard.down('w');
  await expect(page.locator('[data-weapon=assault]')).toHaveAttribute('aria-pressed','true');
  await page.locator('[data-weapon=pump]').click();
  await expect(page.locator('[data-weapon=pump]')).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>page.evaluate(()=> (window as any).__SABAGE__.simulation.player.weapon)).toBe('pump');
  await page.keyboard.press('Digit3');
  await expect(page.locator('[data-weapon=sniper]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#scope')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=> (window as any).__SABAGE__.simulation.player.weapon)).toBe('sniper');
  await page.keyboard.press('Digit4');
  await expect(page.locator('[data-weapon=rocket]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#scope')).toBeHidden();
  await expect.poll(()=>page.evaluate(()=> (window as any).__SABAGE__.simulation.player.weapon)).toBe('rocket');
  await expect(page.locator('.weapon-slot')).toHaveCount(4);
  expect((await state(page)).moveY).toBe(1);
  await page.keyboard.up('w');
  expect(await page.locator('#weapon-bar img').evaluateAll(imgs=>imgs.every(i=>(i as HTMLImageElement).complete&&(i as HTMLImageElement).naturalWidth===56))).toBe(true);
});


test('leaving sniper immediately closes scope and blocks right-click on other weapons',async({page})=>{
  await page.addInitScript(()=>{HTMLElement.prototype.requestPointerLock=()=>Promise.reject(new Error('test'));});
  await start(page);await isolateControls(page);
  await expect(page.locator('#scope')).toBeHidden();
  await page.keyboard.press('Digit3');
  await page.mouse.click(750,140,{button:'right'});
  await expect(page.locator('#scope-mask')).toBeVisible();
  await page.keyboard.press('Digit2');
  await expect(page.locator('#scope-mask')).toBeHidden();await expect(page.locator('#scope')).toBeHidden();
  await page.mouse.click(750,140,{button:'right'});await expect(page.locator('#scope-mask')).toBeHidden();
});


test('wheel cycles both directions immediately while moving and firing, and clears scope',async({page})=>{
  await page.addInitScript(()=>{HTMLElement.prototype.requestPointerLock=()=>Promise.reject(new Error('Test unlocked mouse wheel'));});
  await start(page);await isolateControls(page);
  await page.mouse.move(750,140);
  await page.keyboard.down('w');
  await page.mouse.down({button:'left'});
  await page.mouse.wheel(0,100);
  await expect(page.locator('[data-weapon=pump]')).toHaveAttribute('aria-pressed','true');
  await page.mouse.wheel(0,100);
  await expect(page.locator('[data-weapon=sniper]')).toHaveAttribute('aria-pressed','true');
  await page.mouse.down({button:'right'});await page.mouse.up({button:'right'});
  await expect(page.locator('#scope-mask')).toBeVisible();
  await page.mouse.wheel(0,100);
  await expect(page.locator('[data-weapon=rocket]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#scope-mask')).toBeHidden();
  await page.mouse.wheel(0,100);
  await expect(page.locator('[data-weapon=assault]')).toHaveAttribute('aria-pressed','true');
  await page.mouse.wheel(0,-100);
  await expect(page.locator('[data-weapon=rocket]')).toHaveAttribute('aria-pressed','true');
  await page.mouse.wheel(0,-100);
  await expect(page.locator('[data-weapon=sniper]')).toHaveAttribute('aria-pressed','true');
  // Dispatch several events in one frame: every one must be processed.
  const result=await page.evaluate(()=>{
    const app=document.getElementById('app')!,states:string[]=[];
    for(const deltaY of [100,100,-100,-100,-100]){
      const e=new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true});
      app.dispatchEvent(e);
      states.push((document.querySelector('[data-weapon][aria-pressed=true]') as HTMLElement).dataset.weapon!);
      if(!e.defaultPrevented)throw Error('wheel scroll not suppressed');
    }
    return states;
  });
  expect(result).toEqual(['rocket','assault','rocket','sniper','pump']);
  await expect.poll(()=>page.evaluate(()=> (window as any).__SABAGE__.simulation.player.weapon)).toBe('pump');
  expect(await state(page)).toMatchObject({moveY:1,firing:true,scoped:false});
  await page.mouse.up({button:'left'});await page.keyboard.up('w');
});


test('cooldown perimeter follows actual shot and remains active across weapon switching',async({page})=>{
  await page.addInitScript(()=>{HTMLElement.prototype.requestPointerLock=()=>Promise.reject(new Error('test'));});
  await start(page);await isolateControls(page);await page.keyboard.press('Digit4');
  const rocket=page.locator('[data-weapon=rocket]'),sniper=page.locator('[data-weapon=sniper]');
  await expect(rocket).not.toHaveClass(/cooling/);
  await page.mouse.move(750,140);await page.mouse.down({button:'left'});
  await expect(rocket).toHaveClass(/cooling/);await page.mouse.up({button:'left'});
  await expect(rocket.locator('.weapon-cooldown')).toBeVisible();
  const before=await rocket.locator('path').getAttribute('stroke-dasharray');
  await page.keyboard.press('Digit3');await expect(sniper).toHaveClass(/cooling/);
  await expect.poll(()=>sniper.locator('path').getAttribute('stroke-dasharray')).not.toBe(before);
  await expect(sniper).not.toHaveClass(/cooling/,{timeout:7000});
  await expect(sniper.locator('.weapon-cooldown')).toBeHidden();
});
