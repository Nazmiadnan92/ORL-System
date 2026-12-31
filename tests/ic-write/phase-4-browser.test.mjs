import test from 'node:test';
import assert from 'node:assert/strict';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

test('OT List protects only unsaved edits, including a close during Save',async()=>{
  const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await chromium.launch({channel:'msedge'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    const origin='https://phase4.invalid';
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
    const faults=[];
    page.on('pageerror',e=>faults.push(e.message));
    await page.evaluate(()=>{
      token='demo';
      user={role:'WEBMASTER',username:'demo',display_name:'Synthetic clinician',user_id:'demo'};
      const day={ot_date:'2026-12-16',session_id:crypto.randomUUID(),_ic_generation:crypto.randomUUID(),day_note:'Sample day note',slots:[]};
      window.patient={request_id:crypto.randomUUID(),patient_name:'Synthetic Patient',status:'CONFIRMED',request_status:'SCHEDULED',remark:'Original clinical remark',_ic_edit_version:'2026-12-16T00:00:00+00:00'};
      day.slots.push(patient);
      window.day=day;window._schedule=[day];
      window.stored={session_id:day.session_id,generation:day._ic_generation,revision:0,content:{paramedic:'',note:null,cases:{}}};
      window.rpc=async(name,args)=>{
        if(name==='orl_get_dashboard')return {};
        if(name==='orl_get_schedule')return structuredClone([day]);
        if(name==='orl_ot_list_draft')return structuredClone(stored);
        if(name!=='orl_ot_list_draft_save')throw Error('Unexpected RPC');
        window.attempts++;
        if(window.waitSave)await new Promise(resolve=>window.finishSave=resolve);
        if(window.failSave)throw Error('Offline.');
        if(args.p_revision!==stored.revision)throw Error('Reload and review');
        if(args.p_field==='case')stored.content.cases[args.p_request_id]=args.p_value;
        else stored.content[args.p_field]=args.p_value;
        stored.revision++;
        if(window.lostReply)throw Error('No reply');
        return structuredClone(stored);
      };
      window.attempts=0;
      show();
    });
    page.setDefaultTimeout(3500);
    const open=()=>page.evaluate(()=>orlOtListPilot.open(day.session_id));
    const edit=()=>page.getByRole('button',{name:'Edit Synthetic Patient',exact:true}).click();
    const close=page.locator('#modal .dialog > .close');
    const cross=page.locator('.ot-editor-close'),editor=page.locator('#otPilotEditor');
    const remark=editor.locator('textarea'),save=editor.locator('.primary');
    const pending=async()=>{
      await page.evaluate(()=>{window.waitSave=true;window.finishSave=null});
      await save.dblclick();
      await page.waitForFunction(()=>!!window.finishSave);
      assert.equal(await save.innerText(),'Saving…');
      await cross.click();
      assert.equal(await editor.isVisible(),true);
    };
    const finish=()=>page.evaluate(()=>{waitSave=false;finishSave()});
    for(const role of ['STAFF','ADMIN','WEBMASTER']){
      for(const width of [360,820,1366]){
        await page.setViewportSize({width,height:844});
        await page.evaluate(async role=>{user.role=role;await go('dashboard')},role);
        await page.waitForSelector('#dashboard .dashboard-links');
        assert.equal(await page.locator('#nav button:visible:not(:has(svg))').count(),0);
        assert.equal(await page.locator('#nav svg').count(),14);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        if(width===360){
          await page.evaluate(()=>{
            for(const t of themes){
              applyTheme(t.id);
              if(document.documentElement.scrollWidth>innerWidth)throw Error(t.id+' overflow');
            }
          });
        }
        await open();
        if(role==='STAFF'){assert.equal(await page.locator('#modal').isHidden(),true);continue}
        const value=role+width;
        await edit();await remark.fill(value);await save.click();
        await editor.waitFor({state:'hidden'});
        assert.equal(await page.locator('#otPilot .ui-updated').count(),1);
        await close.click();
        assert.equal(await page.locator('#modal').isHidden(),true);
        await open();await edit();assert.equal(await remark.inputValue(),value);
        await remark.fill('new edit');await cross.click();
        await editor.getByText('Continue Editing').click();
        assert.equal(await remark.inputValue(),'new edit');
        await page.evaluate(()=>window.failSave=true);
        await pending();await finish();
        await editor.getByText(/Offline/).waitFor();
        await cross.click();await editor.getByText('Continue Editing').click();
        assert.equal(await remark.inputValue(),'new edit');
        await page.evaluate(()=>window.failSave=false);
        await pending();await remark.fill(value+' newer');await finish();
        await editor.getByText(/newer changes/).waitFor();
        assert.equal(await remark.inputValue(),value+' newer');
        await pending();await finish();await page.locator('#modal').waitFor({state:'hidden'});
        await open();await edit();assert.equal(await remark.inputValue(),value+' newer');
        await editor.getByText('Cancel',{exact:true}).click();
        await page.evaluate(()=>{window.waitSave=true;window.finishSave=null});
        await page.locator('#otPilotMedic').selectOption('Rusli');
        await page.waitForFunction(()=>!!window.finishSave);
        await close.click();
        assert.equal(await page.locator('#modal').isVisible(),true);
        await finish();
        await page.locator('#modal').waitFor({state:'hidden'});
        assert.equal(await page.locator('#modal').isHidden(),true);
      }
    }
    assert.equal(await page.evaluate(()=>attempts),30);
    // An uncommitted custom name must never disappear behind a successful Save.
    for(const role of ['ADMIN','WEBMASTER']){
      for(const width of [360,820,1366]){
        await page.setViewportSize({width,height:844});
        await page.evaluate(role=>{user.role=role;stored.content.cases={}},role);
        await open();await edit();
        const before=await page.evaluate(()=>attempts);
        const pickers=editor.locator('.ot-pilot-picker');
        for(const i of [0,1]){
          const picker=pickers.nth(i),custom=picker.locator('input');
          const name='Dr Demo '+i;
          await custom.fill(name);
          await save.click();
          assert.equal(await page.evaluate(()=>attempts),before);
          assert.ok(await custom.evaluate(el=>el===document.activeElement&&el.getAttribute('aria-invalid')==='true'));
          assert.equal(await custom.inputValue(),name);
          if(i===0)await custom.press('Enter');
          else await picker.locator('button').click();
          await custom.fill(name);
          await picker.locator('button').click();
          assert.equal(await custom.inputValue(),name);
          await custom.clear();
        }
        if(width===360){
          const input=pickers.first().locator('input');
          for(let i=1;i<6;i++){await input.fill('Dr Test '+i);await input.press('Enter')}
          await input.fill('Dr Extra');await input.press('Enter');await save.click();
          assert.equal(await input.inputValue(),'Dr Extra');
          assert.equal(await page.evaluate(()=>attempts),before);
          await input.clear();
        }
        await save.click();await editor.waitFor({state:'hidden'});await close.click();
        await open();await edit();
        assert.deepEqual(await editor.locator('.ot-pilot-team fieldset').evaluateAll(els=>els.map(el=>el.querySelector('button').textContent)),['Dr Demo 0 ×','Dr Demo 1 ×']);
        await editor.locator('[data-dismiss]').click();
        await close.click();
      }
    }
    await open();
    await page.evaluate(()=>window.failSave=true);
    await page.locator('#otPilotMedic').selectOption({index:2});
    await close.click();
    await page.getByRole('button',{name:'Continue Editing'}).click();
    await page.evaluate(()=>window.failSave=false);
    await page.getByRole('button',{name:'Retry Save'}).click();
    await page.locator('#otPilot [role=status]',{hasText:'Saved'}).waitFor();
    await close.click();
    assert.equal(await page.locator('#modal').isHidden(),true);
    // A committed save with a lost response should be verified, never replayed.
    await page.setViewportSize({width:390,height:844});
    await open();
    assert.equal(await page.locator('.ot-pilot-preview').evaluate(box=>box.scrollWidth<=box.clientWidth),true);
    await page.click('#otPreviewMode');
    assert.ok(await page.locator('.ot-pilot-preview').evaluate(box=>box.scrollWidth>box.clientWidth));
    await page.click('#otPreviewMode');
    await edit();
    const previous=await page.evaluate(()=>{window.lostReply=true;return attempts});
    await remark.fill('Synthetic recovered edit');await save.click();
    await editor.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>attempts),previous+1);
    await page.evaluate(()=>{window.lostReply=false;stored.revision++;stored.content.cases[patient.request_id].remark='Another change'});
    await edit();await remark.fill('Local text');await save.click();
    assert.equal(await remark.inputValue(),'Local text');
    const review=editor.locator('[data-review-saved]');
    await review.locator('summary').click();
    assert.match(await review.innerText(),/Another change/);
    assert.doesNotMatch(await editor.locator('[role=alert]').innerText(),/try Save again/);
    assert.equal(await page.evaluate(()=>stored.content.cases[patient.request_id].remark),'Another change');
    await cross.click();
    await editor.getByText('Discard Changes').click();
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.evaluate(async()=>{
      if(themes.length!==14)throw Error('Expected 14 themes');
      for(const theme of themes){
        applyTheme(theme.id);
        if(innerWidth<document.documentElement.scrollWidth)throw Error(theme.id+' overflow');
      }
      window.account={id:crypto.randomUUID(),username:'sim',display_name:'Demo',role:'STAFF',is_active:true};
      const rpcBefore=window.rpc;
      window.calls=0;
      window.rpc=async(name,args)=>{
        if(name==='orl_list_users')return [account];
        if(name==='orl_save_user_v2'){
          window.calls++;
          await new Promise(resolve=>window.resume=resolve);
          if(calls===1)throw Error('Offline.');
          account.display_name=args.p_display_name;
          return true;
        }
        if(name==='orl_list_pin_resets')return [];
        return rpcBefore(name,args);
      };
      await go('users');
      userForm(account.id);
    });
    await page.locator('#uf [name=display_name]').fill('Updated demo');
    await page.evaluate(()=>{document.querySelector('#uf').requestSubmit();document.querySelector('#uf').requestSubmit()});
    await page.waitForFunction(()=>!!window.resume);
    assert.equal(await page.evaluate(()=>calls),1);
    await close.click();
    assert.equal(await page.locator('#uf button.primary').innerText(),'Saving…');
    await page.evaluate(()=>resume());
    await page.waitForSelector('#uf:not([aria-busy])');
    assert.equal(await page.locator('#uf [name=display_name]').inputValue(),'Updated demo');
    await page.locator('#uf .primary').click();
    await page.waitForFunction(()=>calls===2);
    await page.evaluate(()=>resume());
    await page.locator('#userRows .ui-updated').waitFor();
    assert.equal(await page.locator('#userRows .ui-updated').getByText('Updated demo').count(),1);
    await page.locator('#userRows .ui-updated').waitFor({state:'detached'});
    assert.deepEqual(faults,[]);
  }finally{await browser.close()}
});
