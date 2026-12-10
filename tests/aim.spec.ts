import { test, expect, type Page, type CDPSession } from '@playwright/test';

async function startFixture(page: Page) {
  await page.goto('/');
  await page.locator('#start').tap();
  await expect(page.locator('#battle-screen')).toBeVisible();
  await page.evaluate(() => {
    const { simulation: sim, controls } = (window as any).__SABAGE__;
    // Isolate renderer -> controls -> main-loop -> simulation integration from AI decisions.
    // All firing, damage, collision and result logic remains the real implementation.
    sim.bot = () => {};
    sim.obstacles = []; sim.crystals = [];
    sim.actors.slice(2).forEach((actor: any) => { actor.alive = false; });
    sim.player.x = 0;
    sim.player.z = 0;
    sim.player.hp = 100;
    sim.actors[1].x = 0;
    sim.actors[1].z = -18;
    sim.actors[1].hp = 100;
    controls.reset();
  });
}

/** Solve the shoulder camera's actual centre ray, rather than passing a synthetic shot ray. */
async function aimAtSnowball(page: Page, height: number) {
  return page.evaluate((height) => {
    const { simulation: sim, controls, renderer } = (window as any).__SABAGE__;
    const target = sim.actors[1];
    for (let iteration = 0; iteration < 12; iteration++) {
      renderer.updateCamera(sim, controls.yaw, controls.pitch);
      const { origin } = renderer.getAim();
      const dx = target.x - origin.x;
      const dz = target.z - origin.z;
      controls.yaw = Math.atan2(-dx, -dz);
      controls.pitch = Math.atan2(height - origin.y, Math.hypot(dx, dz));
    }
    renderer.updateCamera(sim, controls.yaw, controls.pitch);
    const ray = renderer.getAim();
    const hit = sim.trace(ray.origin, ray.direction, sim.player.id);
    return { hitId: hit.actor?.id ?? null, headshot: hit.headshot };
  }, height);
}

/** Resolve each control's current bounds: movement/boost are left, fire is right. */
async function press(cdp: CDPSession, page: Page, selector: string, forwardOffset = 0) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`Missing ${selector}`);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 - forwardOffset, radiusX: 4, radiusY: 4, force: 1 }],
  });
}

async function release(cdp: CDPSession) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test.describe('renderer gameplay integration', () => {
  test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

  test('centre-camera head aim and touch fire kill a snowman in two shots and win', async ({ page, context }) => {
    await startFixture(page);
    expect(await aimAtSnowball(page, 2.60)).toEqual({ hitId: 1, headshot: true });
    const cdp = await context.newCDPSession(page);
    await press(cdp, page, '#fire');
    await expect(page.locator('#result-screen')).toBeVisible();
    await release(cdp);
    await expect(page.locator('#result-title')).toHaveText('VICTORY');
    await expect(page.locator('#rank')).toHaveText('#1');
    await expect(page.locator('#hit')).toHaveText('HEADSHOT');
    expect(await page.evaluate(() => {
      const sim = (window as any).__SABAGE__.simulation;
      return { hp: sim.actors[1].hp, alive: sim.actors[1].alive, shots: sim.player.shotsFired, kills: sim.player.kills };
    })).toEqual({ hp: 0, alive: false, shots: 2, kills: 1 });
  });

  test('centre-camera body aim takes four actual touch-fired shots', async ({ page, context }) => {
    await startFixture(page);
    expect(await aimAtSnowball(page, 1.83)).toEqual({ hitId: 1, headshot: false });
    const cdp = await context.newCDPSession(page);
    await press(cdp, page, '#fire');
    await expect(page.locator('#result-screen')).toBeVisible();
    await release(cdp);
    await expect(page.locator('#hit')).toHaveText('HIT');
    expect(await page.evaluate(() => {
      const sim = (window as any).__SABAGE__.simulation;
      return { hp: sim.actors[1].hp, shots: sim.player.shotsFired, kills: sim.player.kills };
    })).toEqual({ hp: 0, shots: 4, kills: 1 });
  });

  test('low cover blocks the muzzle even when the camera can aim at an exposed head', async ({ page, context }) => {
    await startFixture(page);
    await page.evaluate(() => {
      const sim = (window as any).__SABAGE__.simulation;
      sim.obstacles = [{ x: 0, z: -1.6, width: 4, depth: 0.6, height: 1.9 }];
    });
    expect(await aimAtSnowball(page, 2.60)).toEqual({ hitId: 1, headshot: true });
    const cdp = await context.newCDPSession(page);
    await press(cdp, page, '#fire');
    await expect.poll(() => page.evaluate(() => (window as any).__SABAGE__.simulation.player.shotsFired)).toBeGreaterThan(3);
    await release(cdp);
    expect(await page.evaluate(() => {
      const sim = (window as any).__SABAGE__.simulation;
      return { hp: sim.actors[1].hp, alive: sim.actors[1].alive, kills: sim.player.kills, result: sim.result };
    })).toEqual({ hp: 100, alive: true, kills: 0, result: null });
    await expect(page.locator('#battle-screen')).toBeVisible();
    await expect(page.locator('#hit')).toHaveText('');
  });

  test('boosted joystick movement stops before a solid wall without tunnelling', async ({ page, context }) => {
    await startFixture(page);
    await page.evaluate(() => {
      const { simulation: sim, controls } = (window as any).__SABAGE__;
      sim.obstacles = [{ x: 0, z: -3, width: 6, depth: 1, height: 3 }];
      controls.yaw = 0;
    });
    const cdp = await context.newCDPSession(page);
    await press(cdp, page, '#joystick', 0);
    const box = (await page.locator('#joystick').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 - 70 }] });
    const initialTime = await page.evaluate(() => (window as any).__SABAGE__.simulation.elapsed);
    await expect.poll(() => page.evaluate((initial) => (window as any).__SABAGE__.simulation.elapsed - initial, initialTime)).toBeGreaterThan(0.7);
    const position = await page.evaluate(() => {
      const sim = (window as any).__SABAGE__.simulation;
      return { x: sim.player.x, z: sim.player.z, moving: (window as any).__SABAGE__.controls.moveY };
    });
    await release(cdp);
    expect(position.moving).toBeGreaterThan(0.95);
    expect(position.x).toBeCloseTo(0, 5);
    // Discrete movement stops up to one substep before the collision boundary.
    expect(position.z).toBeLessThan(-1.58);
    expect(position.z).toBeGreaterThanOrEqual(-1.871);
  });
});
