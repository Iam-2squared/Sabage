import {chromium,expect} from '@playwright/test';
import {existsSync} from 'node:fs';
const url=process.env.SABAGE_URL||'https://sabage.yosuke-gw.workers.dev/';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox','--use-angle=swiftshader']});
try{
 const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const res=await page.goto(url);expect(res.status()).toBe(200);
 await expect(page.locator('#kgs-login')).toBeVisible();
 await expect(page.locator('#start')).toBeHidden();
 await expect(page.locator('#start-screen')).toHaveCSS('background-color','rgb(0, 0, 0)');
 await expect(page.locator('#world')).toBeHidden();
 await expect(page.locator('#cohort')).toHaveValue('202511');
 await expect(page.locator('#attendance option')).toHaveCount(42);
 await page.locator('#cohort').selectOption('202612');
 await expect(page.locator('#attendance option')).toHaveCount(43);
 expect(await page.evaluate(()=> '__SABAGE__' in window)).toBe(false);
 const session=await page.request.get(new URL('/api/session',url).href);expect(session.status()).toBe(401);
 const arena=await page.request.get(new URL('/api/arena',url).href,{headers:{Origin:new URL(url).origin}});expect(arena.status()).toBe(401);
 expect(errors).toEqual([]);
 console.log('Public V2 login gate and unauthenticated API rejection passed. Real KGS login requires a consenting account holder; not exercised.');
}finally{await browser.close();}
