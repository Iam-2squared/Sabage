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
      firing: c.firing, sprint: c.sprint,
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

  test('landscape sizes keep HP and ammo clear of the controls and counters', async ({ page }) => {
    await start(page, true);
    for (const [width, height] of [[568, 320], [667, 320], [740, 360], [844, 390]]) {
      await page.setViewportSize({ width, height });
      const ammo = (await page.locator('.ammo-panel').boundingBox())!;
      const radar=(await page.locator('#enemy-radar').boundingBox())!;
      expect(radar.y+radar.height<=ammo.y||radar.x+radar.width<=ammo.x||ammo.x+ammo.width<=radar.x).toBe(true);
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
      await expect(page.locator('#sprint')).toHaveCount(0);
      expect(fire.x, `${width}x${height}: fire stays right`).toBeGreaterThan(width / 2);
      for (const selector of ['#fire', '#jump', '.alive-panel', '.zone-panel']) {
        const other = (await page.locator(selector).boundingBox())!;
        const overlaps = ammo.x < other.x + other.width && ammo.x + ammo.width > other.x && ammo.y < other.y + other.height && ammo.y + ammo.height > other.y;
        expect(overlaps, `${width}x${height}: ammo overlaps ${selector}`).toBe(false);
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

  test('jump button moves player vertically and lands', async ({ page }) => {
    await start(page, true); await isolateControls(page);
    await page.locator('#jump').tap();
    const height = () => page.evaluate(() => (window as any).__SABAGE__.simulation.player.y);
    await expect.poll(height).toBeGreaterThan(0.3);
    await expect.poll(height).toBe(0);
  });

  test('crystal pickup updates shield below HP and actual recoil moves the character', async ({ page, context }) => {
    await start(page, true); await isolateControls(page);
    await page.evaluate(() => { const {simulation:s}=(window as any).__SABAGE__; s.crystals=[{id:999,x:s.player.x,z:s.player.z}]; });
    await expect(page.locator('#shield')).toHaveText('10');
    await expect(page.locator('#hp')).toHaveText('100');
    await expect(page.locator('#shield-fill')).toHaveCSS('width', /px/);
    const hp=(await page.locator('#health-fill').boundingBox())!;
    const shield=(await page.locator('#shield-fill').boundingBox())!;
    expect(shield.y).toBeGreaterThan(hp.y);
    const before=await state(page);
    const cdp=await context.newCDPSession(page), fire=await center(page,'#fire');
    await touch(cdp,'touchStart',[{id:1,...fire}]);
    await expect.poll(async()=> (await state(page)).z).toBeGreaterThan(before.z+0.15);
    await touch(cdp,'touchEnd',[]);
  });

  test('scope toggles, zooms the actual camera and allows continuous touch fire', async ({ page, context }) => {
    await start(page, true); await isolateControls(page);
    await expect(page.locator('#reload')).toHaveCount(0);
    await expect(page.locator('#ammo')).toHaveText('∞');
    await page.locator('#scope').tap();
    await expect(page.locator('#scope')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#scope-mask')).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).__SABAGE__.renderer.camera.fov)).toBe(30);
    const cdp=await context.newCDPSession(page), fire=await center(page,'#fire');
    await touch(cdp,'touchStart',[{id:1,...fire}]);
    await expect.poll(async()=> (await state(page)).shots).toBeGreaterThan(2);
    await touch(cdp,'touchEnd',[]);
    await page.locator('#scope').tap();
    await expect(page.locator('#scope-mask')).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as any).__SABAGE__.renderer.camera.fov)).toBe(66);
  });

  test('damage shakes HP briefly and firing creates camera recoil', async ({ page, context }) => {
    await start(page, true); await isolateControls(page);
    const cdp = await context.newCDPSession(page);
    const fire = await center(page, '#fire');
    const baseline = await page.evaluate(() => (window as any).__SABAGE__.renderer.getAim().direction.y);
    await touch(cdp, 'touchStart', [{ id: 1, ...fire }]);
    await expect.poll(async () => page.evaluate(() => {
      const { simulation, renderer } = (window as any).__SABAGE__;
      return { shots: simulation.player.shotsFired, aimY: renderer.getAim().direction.y };
    }).then(s => s.shots > 0 && s.aimY > baseline + 0.001)).toBe(true);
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
