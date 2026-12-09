import {test,expect} from '@playwright/test';
test('desktop login shell loads without cached files',async({page})=>{
  await page.setViewportSize({width:1366,height:768});
  await page.route('**/api/session',route=>route.fulfill({status:401,json:{error:'login required'}}));
  await page.goto('/?online&refresh=desktop');
  await expect(page.locator('#kgs-login')).toBeVisible();
  await expect(page.locator('#load-recovery')).toBeHidden();
  await expect(page.locator('#start-screen')).toHaveCSS('background-color','rgb(0, 0, 0)');
});
test('independent recovery link appears if game bundle fails to load',async({page})=>{
  await page.clock.install();
  await page.route('**/src/main.ts',route=>route.abort());
  await page.goto('/?online');
  await page.clock.fastForward(13000);
  await expect(page.locator('#load-recovery')).toBeVisible();
  await page.unroute('**/src/main.ts');
  await page.route('**/api/session',route=>route.fulfill({status:401,json:{error:'login required'}}));
  await page.locator('#load-retry').click();
  await expect(page).toHaveURL(/refresh=/);
  await expect(page.locator('#kgs-login')).toBeVisible();
  await expect(page.locator('#load-recovery')).toBeHidden();
});
