import test from 'node:test';
import assert from 'node:assert/strict';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

test('Submit Request and Management search adapt by role and retain the filtered list',async()=>{
  const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await chromium.launch({channel:'msedge'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    const origin='https://phase3.invalid';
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
      const id='11111111-1111-4111-8111-111111111111';
      window.entries=Array.from({length:36},(_,i)=>({id:id.slice(0,-3)+String(100+i),patient_name:'Demo Record '+i,request_number:'REQ-'+i,status:'CONFIRMED',mrn:'DEMO-'+i,patient_ic:'000000-**-****',surgery:'Synthetic case',postpone_count:i,ot_date:'2099-01-21',slot_number:1,slot_type:'MAIN',assigned_slot_id:id,created_at:'2026-08-04T00:00:00Z'}));
      window.rpc=async (name,args)=>{
        if(name==='orl_get_dashboard')return {};
        if(name==='orl_get_requests')return structuredClone(entries);
        if(name==='orl_get_booking_moves')return [];
        if(name==='orl_list_users')return [{username:'demo',id,display_name:'Test User',role:'STAFF',is_active:true}];
        if(name==='orl_list_holidays')return [{id,holiday_date:'2027-02-03',title:'Demo',description:'Block'}];
        if(name==='orl_find_patient_search')return args.p_search==='QA-OT'?[{...entries[0],ot_date:'2099-03-01'}]:[];
        return [];
      };
      show();
    });
    for(const role of ['STAFF','ADMIN','WEBMASTER']){
      const admin=role!=='STAFF';
      for(const width of [320,390,820,1366]){
        await page.setViewportSize({width,height:844});
        await page.evaluate(async role=>{user.role=role;$('#role').textContent=role;await go(role==='STAFF'?'requests':'management')},role);
        await page.locator('#rq').fill('nowhere');
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>$('#requestCount').textContent==='0 booking requests');
        await page.locator('.search-clear').first().click();
        await page.waitForFunction(()=>$('#requestCount').textContent==='36 booking requests');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await page.evaluate(()=>go('submit'));
        assert.equal(await page.locator('[data-leave]').count(),0);
        const form=page.locator('#requestForm');
        await form.locator('button.primary').last().click();
        assert.equal(await page.evaluate(()=>document.activeElement.name),'patient_name');
        const memo='Text entered on this form ';
        for(const field of ['diagnosis','surgery']){
          await form.locator('[name="'+field+'"]').fill(memo.repeat(30));
          assert.ok(await form.locator('[name="'+field+'"]').evaluate(el=>el.scrollHeight<=el.clientHeight+2));
        }
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await form.locator('[name=surgery]').blur();
        const draft=await form.evaluate(f=>[...new FormData(f)]);
        await page.locator('#nav [data-page=dashboard]').evaluate(button=>button.click());
        await page.locator('[data-stay]').click();
        assert.deepEqual(await form.evaluate(f=>[...new FormData(f)]),draft);
        await page.locator('#quickSearchButton').click();
        await page.fill('#quickQuery','QA-OT');
        await page.keyboard.press('Enter');
        await page.locator('[data-quick-view]').first().click();
        await page.keyboard.press('Escape');
        assert.deepEqual(await form.evaluate(f=>[...new FormData(f)]),draft);
        await page.evaluate(()=>go('submit'));
        await page.locator('[data-leave]').click();
        assert.equal(await form.locator('[name=diagnosis]').inputValue(),'');
      }
    }
    // External identifier and save errors use the real form with synthetic, offline-only handlers.
    await page.evaluate(async()=>{
      user.role='STAFF';
      window.protectedIcEnabled=()=>true;
      window.protectedIcClient=async()=>({creation:{pending:()=>null}});
      window.checkDuplicateRequest=async()=>({exact_count:0,matches:[]});
      window.writes=0;
      const prev=rpc;
      window.rpc=(name,args)=>{
        if(name==='orl_create_request'){
          window.writes++;
          if(args.p_data.mrn||args.p_data.external_mrn!=='TEST-EXT')throw Error('Wrong identifier');
          throw Error('Offline test');
        }
        return prev(name,args);
      };
      await go('submit');
    });
    const form=page.locator('#requestForm');
    await form.locator('[name=patient_source]').selectOption('EXTERNAL');
    for(const [key,value] of Object.entries({patient_name:'Demo',referring_hospital:'Test',external_mrn:'TEST-EXT',age:'24',phone:'000000000',diagnosis:'Long text '.repeat(60),surgery:'Test',doctor:'Demo',specialist:'Test'})){
      await form.locator('[name='+key+']').fill(value);
    }
    await form.locator('[name=is_cancer]').check();
    const before=await form.evaluate(f=>[...new FormData(f)]);
    await form.evaluate(f=>f.requestSubmit());
    await page.waitForFunction(()=>document.getElementById('formMsg').textContent.includes('Offline test'),null,{timeout:2200});
    assert.deepEqual(await form.evaluate(f=>[...new FormData(f)]),before);
    await page.evaluate(()=>{window.checkDuplicateRequest=async()=>({exact_count:1,matches:[]})});
    await form.evaluate(f=>f.requestSubmit());
    await page.waitForFunction(()=>document.getElementById('formMsg').textContent.includes('Duplicate blocked'),null,{timeout:2200});
    assert.equal(await page.evaluate(()=>window.writes),1);
    await page.evaluate(()=>user.role='WEBMASTER');
    await page.evaluate(()=>go('management'));
    await page.locator('[data-stay]').click();
    assert.deepEqual(await form.evaluate(f=>[...new FormData(f)]),before);
    await page.evaluate(()=>go('management'));
    await page.locator('[data-leave]').click();
    await page.locator('#rs').selectOption('postpone');
    await page.locator('#rq').fill('Demo Record');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>$('#requestRows tbody tr')?.dataset.managementId===entries[35].id);
    await page.evaluate(()=>{const row=$('#requestRows tbody tr:nth-child(6)');row.scrollIntoView({block:'center'});window.anchor=row.dataset.managementId;window.startY=scrollY;entries=entries.filter(r=>r.id!==anchor);return refreshManagementEdit(anchor)});
    await page.waitForFunction(()=>!!$('#toast').textContent);
    assert.ok(await page.evaluate(()=>Math.abs(window.scrollY-window.startY)<8));
    assert.equal(await page.inputValue('#rq'),'Demo Record');
    assert.equal(await page.inputValue('#rs'),'postpone');
    assert.equal(await page.locator('#requestCount').innerText(),'35 booking requests');
    await page.evaluate(()=>go('users'));
    await page.locator('#userQuery').fill('absent');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#userCount').innerText(),'0 results');
    await page.locator('#userSearch .search-clear').click();
    assert.equal(await page.locator('#userCount').innerText(),'1 result');
    await page.evaluate(()=>go('holidays'));
    await page.locator('#holidayViewYear').fill('2027');
    await page.evaluate(()=>showHolidayYear());
    await page.locator('#holidayQuery').fill('demo');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#holidayCount').innerText(),'1 result');
    await page.getByRole('button',{name:'Edit',exact:true}).click();
    await page.locator('#holidayForm [name=title]').fill('Other');
    await page.locator('#holidayForm').evaluate(f=>f.requestSubmit());
    await page.waitForFunction(()=>document.querySelector('#holidayForm [name=id]').value==='');
    assert.equal(await page.inputValue('#holidayQuery'),'demo');
    assert.equal(await page.inputValue('#holidayViewYear'),'2027');
    await page.evaluate(()=>go('dashboard'));
    await page.locator('#patientMrn').fill('FAKE');
    await page.keyboard.press('Enter');
    await page.locator('#patientResults .empty').waitFor();
    await page.locator('#patientSearch .search-clear').click();
    assert.equal(await page.locator('#patientResults').innerText(),'');
    // The booking has moved again since approval. Its current slot is outside the
    // booking filter and deliberately beyond the first page.
    await page.evaluate(async()=>{
      const previous=window.rpc;
      const single={...entries[0],request_number:'DEMO-MOVE',status:'SCHEDULED',ot_date:'2099-07-21',
        assigned_slot_id:crypto.randomUUID(),slot_type:'MAIN',slot_number:2,_ic_generation:crypto.randomUUID()};
      const move={id:crypto.randomUUID(),request_id:single.id,request_number:single.request_number,patient_name:'Test Move',
        status:'APPROVED',from_date:'2099-07-21',target_date:'2098-12-20',target_slot_id:crypto.randomUUID(),generation:single._ic_generation,action:'REASSIGN'};
      window.testMove=move;window.testBooking=single;window.beforeMoveRpc=previous;
      window.rpc=async(name,args)=>name==='orl_get_requests'?[single]:name==='orl_booking_move_list'?[move]:previous(name,args);
      await go('management');
      $('#rf').value='APPROVED';await drawRequests(true);
    });
    const moves=page.locator('#bookingMoves .move-current');
    assert.equal(await page.locator('#requestCount').innerText(),'0 booking requests');
    assert.equal(await page.locator('#moveCount').innerText(),'1 move request');
    assert.match(await moves.innerText(),/Main Slot 2/);
    assert.match(await moves.innerText(),/SCHEDULED/);
    assert.match(await moves.innerText(),/changed after/);
    assert.match(await page.locator('#bookingMoves').innerText(),/APPROVED/);
    assert.equal(await page.locator('#bookingMoves button').count(),0);
    await page.evaluate(async()=>{testBooking.slot_type='SPECIAL';testBooking.assigned_slot_id=testMove.target_slot_id;await drawRequests(true)});
    assert.match(await moves.innerText(),/Special Slot 2/);
    assert.doesNotMatch(await moves.innerText(),/changed after/);
    await page.evaluate(async()=>{testBooking._ic_generation=crypto.randomUUID();await drawRequests(true)});
    assert.match(await moves.innerText(),/unavailable/);
    assert.doesNotMatch(await moves.innerText(),/Slot 2/);
    await page.evaluate(()=>window.rpc=beforeMoveRpc);
    // Keep the same filtered snapshot across pages and management edits.
    await page.evaluate(async()=>{
      const sample=entries[0];
      entries=Array.from({length:107},(_,i)=>({...sample,id:crypto.randomUUID(),patient_name:'Demo '+i,mrn:'QA-'+i}));
      await go('management');
    });
    await page.selectOption('#rf','');
    await page.evaluate(()=>drawRequests(true));
    const rows=page.locator('#requestRows tbody tr');
    assert.equal(await rows.count(),50);
    await page.locator('.request-paging').first().getByText('Next').click();
    assert.equal(await rows.first().getAttribute('data-management-id'),await page.evaluate(()=>entries[50].id));
    await page.evaluate(()=>refreshManagementEdit(entries[55].id));
    assert.equal(await rows.nth(5).getAttribute('data-management-id'),await page.evaluate(()=>entries[55].id));
    await page.locator('.request-paging').last().getByText('Next').click();
    assert.equal(await rows.count(),7);
    await page.fill('#rq','QA-106');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>$('#requestCount').textContent==='1 booking request');
    assert.equal(await page.locator('.request-paging').count(),0);
    for(const role of ['STAFF','ADMIN','WEBMASTER']){
      await page.setViewportSize({width:360,height:844});
      await page.evaluate(async role=>{user.role=role;show();await go(role==='STAFF'?'requests':'management')},role);
      await page.click('#menu');
      await page.waitForFunction(()=>$('#nav').contains(document.activeElement));
      await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(()=>$('#nav').contains(document.activeElement)),true);
      await page.keyboard.press('Escape');
      await page.waitForFunction(()=>document.activeElement.id==='menu'&&$('aside').inert);
      assert.equal(await page.locator('#requestAssistant .assistant-launch').count(),1);
    }
    assert.deepEqual(faults,[]);
  }finally{await browser.close()}
});
