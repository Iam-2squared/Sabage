import {test,expect} from '@playwright/test';

test.describe('online player presence',()=>{
  test.use({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  test('shows only connected authenticated display names and updates without firing',async({page})=>{
    const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/api/session',route=>route.fulfill({json:{member:{name:'Me'}}}));
    let lobbyRequests=0;
    await page.route('**/api/presence',route=>{lobbyRequests++;return route.fulfill({json:{names:['雪 <b>Lobby</b>','Another player']}});});
    const actor=(id:number,name:string,alive=true)=>({id,displayName:name,isPlayer:id===1,x:id*3,y:0,z:0,vy:0,yaw:0,hp:100,shield:0,shotsFired:0,kills:0,alive});
    let seq=0;
    let send:(actors:ReturnType<typeof actor>[])=>void=()=>{};
    const inputs:any[]=[];
    await page.routeWebSocket('**/api/arena?map=*',ws=>{
      send=actors=>ws.send(JSON.stringify({type:'snapshot',seq:++seq,self:1,actors,crystals:[],shots:[],killFeed:[{id:1,killerId:1,victimId:2,killerName:'Long Player Name 123456',victimName:'Opponent with long name',at:0}],elapsed:seq*.05,ranking:[{rank:1,name:'Offline winner',kills:999,self:false}]}));
      ws.onMessage(msg=>{inputs.push(JSON.parse(String(msg)));});
      send([actor(1,'Me'),actor(2,'雪 <b>Test</b>'),actor(3,'Other',false)]);
    });
    await page.goto('/?online');
    await expect(page.locator('#start')).toBeVisible();
    await expect(page.locator('#account-name')).toHaveText('Me');
    await expect(page.locator('#lobby-count')).toHaveText('2');
    await expect(page.locator('#lobby-names')).toContainText('雪 <b>Lobby</b>');
    await expect(page.locator('#lobby-names b')).toHaveCount(0);
    await expect(page.locator('#start-screen .eyebrow,#start-screen .tagline,.start-footer,.orientation-hint')).toHaveCount(0);
    await expect(page.locator('#world canvas')).toBeHidden();
    await expect(page.locator('#start-screen')).toHaveCSS('background-image',/lobby-art/);
    expect(lobbyRequests).toBe(1);
    await page.locator('#start').tap();
    await expect(page.locator('#lobby-presence')).toBeHidden();
    await expect(page.locator('#world canvas')).toBeVisible();
    await expect(page.locator('#alive')).toHaveText('3');
    const counter=(await page.locator('#players-toggle').boundingBox())!,exit=(await page.locator('#leave-online').boundingBox())!,ranking=(await page.locator('#kill-ranking').boundingBox())!,radar=(await page.locator('#enemy-radar').boundingBox())!;
    const view=(await page.locator('#view-toggle').boundingBox())!;
    expect(view.x).toBeLessThanOrEqual(5);expect(counter.y).toBeLessThanOrEqual(5);expect(view.x+view.width).toBeLessThanOrEqual(counter.x);
    expect(exit.x).toBeGreaterThanOrEqual(counter.x+counter.width);expect(exit.y).toBeCloseTo(counter.y,0);
    expect(exit.x+exit.width).toBeLessThan(radar.x);
    expect(radar.x+radar.width).toBeLessThan(ranking.x);
    expect(radar.y).toBeCloseTo(0,0);expect(radar.width).toBeLessThanOrEqual(104);expect(radar.width/radar.height).toBeCloseTo(2,1);
    expect(ranking.x+ranking.width).toBeGreaterThanOrEqual(842);
    await expect(page.locator('#kill-feed')).toBeVisible();
    await expect(page.locator('.feed-killer')).toHaveText('Long Player Name 123456');
    await expect(page.locator('.feed-victim')).toHaveText('Opponent with long name');
    for(const [width,height] of [[568,320],[667,320],[844,390]]){
      await page.setViewportSize({width,height});
      const feed=(await page.locator('#kill-feed').boundingBox())!,rank=(await page.locator('#kill-ranking').boundingBox())!,rad=(await page.locator('#enemy-radar').boundingBox())!,fire=(await page.locator('#fire').boundingBox())!;
      expect(feed.y).toBeCloseTo(rank.y,0);expect(feed.x+feed.width).toBeLessThanOrEqual(rank.x);expect(rank.x+rank.width).toBeCloseTo(width-2,0);
      for(const selector of ['.feed-killer','.feed-victim']){
        const name=page.locator(selector);await expect(name).toHaveCSS('white-space','normal');await expect(name).toHaveCSS('text-overflow','clip');
        expect(await name.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
        const rect=(await name.boundingBox())!;expect(rect.y+rect.height).toBeLessThanOrEqual(feed.y+feed.height+1);
      }
      expect(rad.x+rad.width).toBeLessThanOrEqual(feed.x);expect(rank.y+rank.height).toBeLessThanOrEqual(fire.y);
    }
    await expect(page.locator('.health-panel')).not.toContainText(/HP|SHIELD/);
    await page.locator('#view-toggle').tap();await expect(page.locator('#view-toggle')).toHaveText('FPS');
    await page.locator('#view-toggle').tap();await expect(page.locator('#view-toggle')).toHaveText('TPS');
    await page.locator('#players-toggle').tap();
    const panel=page.locator('#online-players'),list=page.locator('#online-player-list');
    await expect(panel).toBeVisible();
    await expect(list.locator('li')).toHaveCount(3);
    await expect(list.locator('li').first()).toHaveText('MeYOU');
    await expect(list).toContainText('雪 <b>Test</b>');
    await expect(list.locator('b')).toHaveCount(0);
    await expect(list).toContainText('Other');
    await expect(list).not.toContainText('Offline winner');
    send([actor(1,'Me'),actor(2,'Renamed')]);
    await expect(page.locator('#alive')).toHaveText('2');
    await expect(list.locator('li')).toHaveCount(2);
    await expect(list).toContainText('Renamed');
    await expect(list).not.toContainText('Other');
    send([actor(1,'Me'),...Array.from({length:19},(_,i)=>actor(i+2,'User '+String(i+1).padStart(2,'0')))]);
    await expect(page.locator('#alive')).toHaveText('20');
    await expect(list.locator('li')).toHaveCount(5);
    await expect(page.locator('#players-page')).toHaveText('1 / 4');
    await page.locator('#players-next').tap();
    await expect(page.locator('#players-page')).toHaveText('2 / 4');
    await page.locator('#players-prev').tap();
    await expect(page.locator('#players-page')).toHaveText('1 / 4');
    await page.locator('#players-toggle').tap();
    await expect(panel).toBeHidden();
    await page.locator('#players-toggle').tap();
    await page.locator('#leave-online').tap();
    await expect(panel).toBeHidden();
    expect(inputs.every(i=>!i.shoot)).toBe(true);
    expect(errors).toEqual([]);
  });
});
