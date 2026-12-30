import test from 'node:test';
import assert from 'node:assert/strict';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

test('Dashboard and daily controls follow roles, month arrows cross years and edit refresh preserves the view',async()=>{
  const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await chromium.launch({channel:'msedge'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    const origin='https://phase2.invalid';
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),file=url.pathname.slice(1)||'index.html';
      if(url.origin!==origin)return route.abort();
      if(file==='config.js')return route.fulfill({contentType:'text/javascript',body:'window.ORL_CONFIG={supabaseUrl:location.origin,supabaseAnonKey:"synthetic",icProtectionEnabled:true}'});
      if(file==='rest/v1/rpc/orl_maintenance_status')return route.fulfill({json:{enabled:false,message:'',revision:1,expected_end:null}});
      if(!/^(?:[a-z0-9-]+\.(?:css|html|js|mjs)|assets\/[a-z0-9-]+\.png)$/.test(file))return route.abort();
      return route.fulfill({path:fileURLToPath(new URL('../../docs/'+file,import.meta.url))});
    });
    await page.goto(origin);
    await page.waitForFunction(()=>window.orlMaintenance?.state()?.enabled===false);
    await page.evaluate(()=>{
      token='demo';
      user={role:'STAFF',username:'demo',display_name:'Demo',user_id:'demo'};
      const id='11111111-1111-4111-8111-111111111111';
      const day={session_id:id,day_name:'Wednesday',ot_date:'2099-01-21',status:'ACTIVE',
        slots:[{id:'one',status:'CLOSED',type:'MAIN',number:1},{id:'two',status:'AVAILABLE',type:'SPECIAL',number:1}]};
      window.rpc=async name=>{
        if(name==='orl_get_dashboard')return {scheduled:1,upcoming_ot:1,pending_actions:{requests:1}};
        if(name==='orl_get_requests')return ['CONFIRMED','SCHEDULED'].map(status=>({id,status,request_number:status,patient_name:'Demo',mrn:'TEST',surgery:'Demo'}));
        if(name==='orl_get_schedule')return [day];
        return [];
      };
      show();
    });
    for(const role of ['STAFF','ADMIN','WEBMASTER']){
      const staff=role==='STAFF';
      await page.evaluate(async role=>{user.role=role;await go('dashboard')},role);
      assert.equal(await page.locator('.dashboard-pending').count(),staff?0:1);
      assert.equal(await page.locator('[data-drill="warnings"]').count(),role==='WEBMASTER'?1:0);
      assert.equal(await page.locator('.dashboard-stats').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
      await page.locator(staff?'[data-drill="scheduled"]':'[data-drill="pending"]').tap();
      const matches=page.locator('#dashboardMatches .dashboard-match');
      assert.equal(await matches.count(),1);
      assert.ok((await matches.innerText()).includes(staff?'SCHEDULED':'CONFIRMED'));
      await page.keyboard.press('Escape');
      await page.evaluate(()=>go('schedule',2099,1));
      const controls=page.locator('.session-controls');
      assert.equal(await controls.locator('.manage-ot').count(),staff?0:1);
      assert.equal(await controls.getByText('Request Slot In',{exact:true}).count(),staff?1:0);
      if(staff)continue;
      const view=controls.locator('.session-toggle'),print=controls.getByText('Open OT List');
      assert.equal((await view.boundingBox()).y,(await print.boundingBox()).y);
      await controls.locator('summary').tap();
      for(const label of ['Day Note','Title','Cancel OT'])assert.ok(await controls.getByText(label,{exact:true}).isVisible());
    }
    await page.locator('#previousOtMonth').tap();
    await page.waitForFunction(()=>window._scheduleYM.month===12&&window._scheduleYM.year===2098);
    await page.locator('#nextOtMonth').tap();
    await page.waitForFunction(()=>window._scheduleYM.month===1&&window._scheduleYM.year===2099);
    await page.locator('#monthChooser summary').tap();
    await page.locator('#monthChooser select').selectOption('2100');
    await page.locator('[data-ot-month="2100-12"]').tap();
    assert.ok(await page.locator('#nextOtMonth').isDisabled());
    await page.evaluate(()=>go('schedule',2099,1));
    await page.locator('.session-toggle').tap();
    await page.locator('.manage-ot summary').tap();
    const y=await page.evaluate(()=>{scrollTo(0,225);return scrollY});
    await page.evaluate(()=>reloadSchedule());
    await page.waitForFunction(y=>scrollY===y&&document.querySelector('.session-card.open .manage-ot[open]'),y);
  }finally{await browser.close()}
});
