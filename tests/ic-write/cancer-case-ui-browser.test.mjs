import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Load the shipped HTML and scripts in their real order. Only synthetic assets and
// mocked responses are served; not even the checked-in public connection config is loaded.
test('real ORL pages: reversible case flag on both entry paths and permitted edits; badge below IC in the patient cell', async () => {
  const { chromium } = await import(pathToFileURL(resolve(dirname(process.execPath), '../node_modules/playwright/index.mjs')));
  const browser = await chromium.launch({executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true});
  try {
    const page = await browser.newPage({timezoneId:'Asia/Kuala_Lumpur', viewport:{width:1280,height:900}});
    const origin='https://orl-ui.invalid', errors=[], unexpected=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url()),name=u.pathname.slice(1)||'index.html';
      if(u.origin!==origin){unexpected.push(u.origin);return route.abort()}
      if(name==='config.js')return route.fulfill({contentType:'text/javascript',body:'window.ORL_CONFIG={icProtectionEnabled:true,supabaseUrl:location.origin,supabaseAnonKey:"synthetic"}'});
      if(name==='rest/v1/rpc/orl_maintenance_status')return route.fulfill({json:{enabled:false,message:'',revision:1,expected_end:null}});
      if(!/^(?:[a-z0-9-]+\.(?:css|html|js|mjs)|assets\/[a-z0-9-]+\.png)$/.test(name)){unexpected.push(name);return route.abort()}
      const type={css:'text/css',js:'text/javascript',mjs:'text/javascript',html:'text/html',png:'image/png'}[name.split('.').at(-1)];
      return route.fulfill({contentType:type,body:await readFile(new URL('../../docs/'+name,import.meta.url))});
    });
    await page.goto(origin+'/');
    await page.waitForFunction(()=>window.orlMaintenance?.state()?.enabled===false);
    await page.evaluate(()=>{
      token='11111111-1111-4111-8111-111111111111';window.uid='22222222-2222-4222-8222-222222222222';
      window.sid='33333333-3333-4333-8333-333333333333';window.rid='44444444-4444-4444-8444-444444444444';
      user={role:'STAFF',user_id:uid,display_name:'Synthetic Doctor'};
      $('#login').hidden=true;$('#app').hidden=false;
      window.row={id:sid,request_id:rid,type:'MAIN',number:1,status:'CONFIRMED',request_status:'SCHEDULED',created_by:uid,
        patient_name:'Synthetic Patient',mrn:'DEMO-A',phone:'Demo',doctor:'Synthetic Doctor',specialist:'Synthetic Specialist',
        sub_specialty:'Gen ORL',diagnosis:'SYNTHETIC DIAGNOSIS',surgery:'SYNTHETIC PROCEDURE',patient_ic:'',age:25,age_months:0,
        _ic_generation:uid,_ic_edit_version:'2026-11-03T03:00:00.123456Z',is_cancer:false};
      window.day={ot_date:'2091-07-04',day_name:'Wednesday',status:'ACTIVE',slots:[row]};
      window._schedule=[day];window.calls=[];window.messages=[];
      window.toast=x=>messages.push(x);
      window.showPendingCreation=async()=>false;window.checkDuplicateRequest=async()=>({exact_count:0,matches:[]});
      window.queueDuplicateCheck=()=>{};window.reloadSchedule=async()=>{};window.schedule=()=>$('#content').replaceChildren();
      window.rpc=async(name,args)=>{
        calls.push({name,args:structuredClone(args)});
        if(name==='orl_create_request')return rid;
        if(name==='orl_ic_past_case_view')return {mode:'EDIT',ot_date:'2024-02-04',slot_id:sid,request_id:rid,slot_type:'MAIN',slot_number:1,_ic_past_context:{issued:true},patient:{...row}};
        if(name==='orl_ic_past_case_save')return {mode:'EDIT',ot_date:'2024-02-04',slot_id:sid,request_id:rid};
        return 'CONFIRMED';
      };
    });
    const checkbox=page.getByRole('checkbox',{name:'Cancer case',exact:true});
    const requestWrite=()=>page.evaluate(()=>calls.findLast(c=>c.name==='orl_create_request').args.p_data);
    const sendRequest=async()=>page.evaluate(async()=>{
      const f=$('#requestForm');
      for(const k of ['patient_name','mrn','diagnosis','surgery','doctor','specialist','sub_specialty','age','phone'])f.elements[k].value=row[k];
      await f.onsubmit({preventDefault(){},submitter:f.querySelector('button.primary')});
    });
    await page.evaluate(()=>submit());
    assert.equal(await checkbox.isChecked(),false);
    await checkbox.check();await sendRequest();assert.equal((await requestWrite()).is_cancer,true);
    await page.evaluate(()=>submit());
    await page.locator('[name="patient_source"]').selectOption('EXTERNAL');
    assert.equal(await page.locator('[name="mrn"]').getAttribute('required'),null);
    await page.locator('[name="referring_hospital"]').fill('Hospital Synthetic');
    await page.locator('[name="external_mrn"]').fill('EXT-001');
    await page.evaluate(async()=>{
      const f=$('#requestForm');
      for(const key of ['patient_name','diagnosis','surgery','doctor','specialist','sub_specialty','age','phone'])f.elements[key].value=row[key];
      await f.onsubmit({preventDefault(){},submitter:f.querySelector('button.primary')});
    });
    const externalData=await requestWrite();
    assert.equal(externalData.mrn,'');assert.equal(externalData.patient_source,'EXTERNAL');
    assert.equal(externalData.referring_hospital,'Hospital Synthetic');assert.equal(externalData.external_mrn,'EXT-001');
    await page.evaluate(()=>{day.slots=[{id:sid,type:'MAIN',number:1,status:'AVAILABLE',_ic_generation:uid}];requestSlot(sid)});
    assert.equal(await checkbox.isChecked(),false);await sendRequest();
    assert.equal('is_cancer' in await requestWrite(),false);
    await page.evaluate(()=>requestSlot(sid));await checkbox.check();await sendRequest();assert.equal((await requestWrite()).is_cancer,true);
    const open=async(role,flag='missing',owner=true)=>page.evaluate(async({role,flag,owner})=>{
      closeModal();calls.length=messages.length=0;user.role=role;row.created_by=owner?uid:rid;
      if(flag==='missing')delete row.is_cancer;else row.is_cancer=flag;
      day.slots=[row];editSlot(sid);await $('#editSlotForm')._icReady;
    },{role,flag,owner});
    const save=async(action='CONFIRM')=>page.evaluate(async a=>{
      const f=$('#editSlotForm');f.elements.action.value=a;await f.onsubmit({preventDefault(){},target:f});
      return (calls.find(c=>c.name==='orl_edit_scheduled_request_checked')?.args||{}).p_data;
    },action);
    for(const role of ['STAFF','ADMIN','WEBMASTER']){
      await open(role,true);assert.equal(await checkbox.isChecked(),true);await checkbox.uncheck();assert.equal((await save()).is_cancer,false);
      await open(role,false);await checkbox.check();assert.equal((await save()).is_cancer,true);
    }
    await open('STAFF',true,false);assert.equal(await checkbox.isDisabled(),true);assert.equal('is_cancer' in await save(),false);
    await open('ADMIN',true);assert.equal('is_cancer' in await save(),false);
    for(const invalid of ['missing','true',null]){
      await open('ADMIN',invalid);assert.equal(await checkbox.count(),0);assert.equal('is_cancer' in await save(),false);
    }
    for(const action of ['CANCEL','POSTPONE']){
      await open('ADMIN',false);await checkbox.check();assert.equal(await save(action),undefined);
      assert.match(await page.evaluate(()=>messages.at(-1)),/Save the Cancer case change with Confirm/);
      assert.equal(await page.evaluate(()=>row.is_cancer),false);
    }
    await page.evaluate(()=>{
      closeModal();user.role='STAFF';row.is_cancer=true;
      const heldCase={...row,patient_ic:'990101-**-****',postpone_count:2,ot_hold:true};
      $('#content').innerHTML='<div id="flagged">'+slotCard(heldCase,day,false)+'</div><div id="unflagged">'+
        [false,'true',null,undefined].map(is_cancer=>slotCard({...row,diagnosis:'Cancer in text only',is_cancer},day,false)).join('')+
        slotCard({...row,patient_name:null,request_id:null,status:'AVAILABLE'},day,false)+'</div>';
    });
    const badge=page.locator('.slot-cancer-flag');
    assert.equal(await badge.count(),1);assert.equal(await badge.textContent(),'CANCER');
    assert.equal(await badge.evaluate(el=>el.closest('[data-label]').dataset.label),'Patient / MRN / IC / Postpone');
    assert.equal(await page.locator('[data-label="Diagnosis"] .slot-cancer-flag').count(),0);
    assert.match(await page.locator('#flagged [data-label="Slot / Status"]').innerText(),/OT HOLD/);
    assert.match(await page.locator('#unflagged [data-label="Slot / Status"]').first().innerText(),/CONFIRMED/);
    for(const width of [1280,390]){
      await page.setViewportSize({width,height:900});
      const layout=await badge.evaluate(el=>{
        const cell=el.closest('.slot-cell'),identity=cell.querySelector('small'),box=el.getBoundingClientRect();
        return {color:getComputedStyle(el).color,bg:getComputedStyle(el).backgroundColor,
          ic:identity.textContent.includes('IC: 990101-**-****'),belowIc:box.top>=identity.getBoundingClientRect().bottom,
          beforePostpone:box.bottom<=cell.querySelector('.patient-postpone').getBoundingClientRect().top,
          beforeHold:box.bottom<=cell.querySelector('.hold-reason').getBoundingClientRect().top};
      });
      assert.deepEqual(layout,{color:'rgb(146, 28, 41)',bg:'rgb(254, 226, 226)',ic:true,belowIc:true,beforePostpone:true,beforeHold:true});
    }
    await page.evaluate(async()=>{user.role='WEBMASTER';row.is_cancer=true;calls.length=0;await openPastCase(sid)});
    assert.equal(await checkbox.isChecked(),true);await checkbox.uncheck();
    await page.locator('#pastCaseForm [name="reason"]').fill('Synthetic correction');
    await page.evaluate(()=>$('#pastCaseForm').onsubmit({preventDefault(){}}));
    assert.match(await page.locator('#pastCaseChanges').innerText(),/Cancer case[\s\S]*Marked[\s\S]*Not marked/);
    await page.locator('#pastCaseForm [name="password"]').fill('synthetic');
    await page.locator('#pastCaseForm [name="confirmed"]').check();
    await page.evaluate(()=>$('#pastCaseForm').onsubmit({preventDefault(){}}));
    assert.deepEqual(await page.evaluate(()=>calls.find(c=>c.name==='orl_ic_past_case_save').args.p_data),{is_cancer:false});
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  } finally {await browser.close()}
});
