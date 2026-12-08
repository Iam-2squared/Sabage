import { chromium, expect } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

// Real production UI only: no development seam or match-state overrides.
const url = process.env.SABAGE_URL || 'https://sabage.yosuke-gw.workers.dev/';
const output = 'test-results/public';
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--no-sandbox', '--use-angle=swiftshader'],
});
const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
const report = { url, checkedAt: new Date().toISOString(), errors };

try {
  const response = await page.goto(url);
  expect(response.status()).toBe(200);
  expect(await page.evaluate(() => '__SABAGE__' in window)).toBe(false);
  await expect(page.locator('#start-screen')).toBeVisible();
  await page.screenshot({ path: `${output}/start.png` });
  await page.locator('#start').tap();
  await expect(page.locator('#battle-screen')).toBeVisible();
  await expect(page.locator('#alive')).toHaveText('20');
  await expect(page.locator('#shield')).toBeVisible();
  const viewportWidth = page.viewportSize().width;
  const joystickBounds = await page.locator('#joystick').boundingBox();
  const jumpBounds = await page.locator('#jump').boundingBox();
  const fireBounds = await page.locator('#fire').boundingBox();
  const lookBounds = await page.locator('#look-pad').boundingBox();
  expect(joystickBounds.x + joystickBounds.width, 'production joystick must stay in the left half').toBeLessThan(viewportWidth / 2);
  expect(jumpBounds.x).toBeGreaterThan(viewportWidth / 2);
  expect(jumpBounds.y).toBeGreaterThanOrEqual(fireBounds.y + fireBounds.height);
  await expect(page.locator('#sprint')).toHaveCount(0);
  expect(fireBounds.x, 'production fire must stay in the right half').toBeGreaterThan(viewportWidth / 2);
  expect(lookBounds.x, 'production look pad must begin at the right half').toBeCloseTo(viewportWidth / 2, 0);
  expect(lookBounds.width).toBeCloseTo(viewportWidth / 2, 0);
  report.layout = 'passed: left movement; right look/fire/jump';
  const center = async (selector) => {
    const box = await page.locator(selector).boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const joy = await center('#joystick');
  const fire = await center('#fire');
  const cdp = await context.newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(p => ({ ...p, radiusX: 4, radiusY: 4, force: 1 })) });
  const lookX = page.viewportSize().width * 0.7;
  await touch('touchStart', [{ id: 1, x: lookX, y: 130 }, { id: 2, ...joy }, { id: 3, ...fire }]);
  await touch('touchMove', [{ id: 1, x: lookX + 30, y: 125 }, { id: 2, x: joy.x, y: joy.y - 44 }, { id: 3, ...fire }]);
  await expect.poll(async () => Number(await page.locator('#fire').getAttribute('data-shots-fired')), { timeout: 15000 }).toBeGreaterThan(0);
  await page.screenshot({ path: `${output}/battle-multitouch.png` });
  await touch('touchMove', [{ id: 1, x: lookX + 30, y: 125 }, { id: 2, x: joy.x, y: joy.y - 70 }, { id: 3, ...fire }]);
  await expect(page.locator('#joystick')).toHaveClass(/is-sprinting/);
  await touch('touchEnd', []);
  await expect(page.locator('#joystick')).not.toHaveClass(/is-sprinting/);
  await page.locator('#jump').tap();
  await page.locator('#scope').tap();
  await expect(page.locator('#scope-mask')).toBeVisible();
  await expect(page.locator('#ammo')).toHaveText('∞');
  await page.locator('#scope').tap();
  await expect(page.locator('#scope-mask')).toBeHidden();
  report.multitouchAndScope = 'passed';
  console.log('Public START, multitouch, radial sprint, JUMP and SCOPE passed; waiting for a natural match result.');
  // Leave the human in the real BOT match; actual combat/storm must produce a result.
  await expect(page.locator('#result-screen')).toBeVisible({ timeout: 180000 });
  report.result = await page.locator('#result-title').textContent();
  report.rank = await page.locator('#rank').textContent();
  await page.screenshot({ path: `${output}/result.png` });
  await page.locator('#back').tap();
  await expect(page.locator('#start-screen')).toBeVisible();
  await page.locator('#start').tap();
  await expect(page.locator('#alive')).toHaveText('20');
  await expect(page.locator('#battle-screen')).toBeVisible();
  report.returnAndRestart = 'passed';
  expect(errors).toEqual([]);
  writeFileSync(`${output}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
