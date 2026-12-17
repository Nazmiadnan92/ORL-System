import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';

const app=await readFile(new URL('../../docs/app.js',import.meta.url),'utf8');

test('schedule cancellation keeps the current-patient and version guards and sends only a reason',async()=>{
  const start=app.indexOf('let cancelCaseBusy=false;');
  const end=app.indexOf('\n}',app.indexOf('finally{cancelCaseBusy=false}',start))+2;
  const writes=[];
  const slot={id:'slot',request_id:'request',status:'CONFIRMED',request_status:'SCHEDULED',
    _ic_review_owner:'session',_ic_generation:'generation',_ic_edit_version:'version'};
  const day={ot_date:'2027-05-05',slots:[slot]};
  let reason='   ';
  const context={token:'session',user:{role:'STAFF'},window:{_schedule:[day]},isPastOtDate:()=>false,
    protectedIcEnabled:()=>true,toast:()=>{},prompt:()=>reason,reloadSchedule:async()=>{},
    rpc:async(name,args)=>writes.push({name,args:JSON.parse(JSON.stringify(args))})};
  runInNewContext(app.slice(start,end),context);
  await context.cancelScheduledCase('slot');
  assert.equal(writes.length,0);
  reason='  Patient requested cancellation  ';
  await context.cancelScheduledCase('slot');
  await context.cancelScheduledCase('slot');
  assert.deepEqual(writes,[{name:'orl_edit_scheduled_request_checked',args:{p_session_token:'session',p_slot_id:'slot',
    p_action:'CANCEL',p_expected_request_id:'request',p_data:{cancel_reason:'Patient requested cancellation'},
    p_ic_mode:'KEEP',p_generation:'generation',p_expected_version:'version'}}]);
  assert.equal(context.canCancelScheduledCase({...slot,ot_hold:true},day),false);
  assert.equal(context.canCancelScheduledCase({...slot,request_status:'COMPLETED'},day),false);
  assert.equal(context.canCancelScheduledCase({...slot,deletion_status:'PENDING'},day),false);
});

test('Postpone History uses the real OT Slot card and opens the currently assigned patient',async()=>{
  const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try{
    const page=await browser.newPage({timezoneId:'Asia/Kuala_Lumpur'});
    const origin='https://postpone-ui.invalid';
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      const name=url.pathname.slice(1)||'index.html';
      if(url.origin!==origin)return route.abort();
      if(name==='config.js')return route.fulfill({contentType:'text/javascript',body:'window.ORL_CONFIG={supabaseUrl:location.origin,supabaseAnonKey:"synthetic"}'});
      if(name==='rest/v1/rpc/orl_maintenance_status')return route.fulfill({json:{enabled:false,message:'',revision:1,expected_end:null}});
      if(!/^(?:[a-z0-9-]+\.(?:css|html|js|mjs)|assets\/[a-z0-9-]+\.png)$/.test(name))return route.abort();
      const type={css:'text/css',html:'text/html',js:'text/javascript',mjs:'text/javascript',png:'image/png'}[name.split('.').at(-1)];
      return route.fulfill({contentType:type,body:await readFile(new URL('../../docs/'+name,import.meta.url))});
    });
    await page.goto(origin+'/');
    await page.waitForFunction(()=>window.orlMaintenance?.state()?.enabled===false);
    await page.evaluate(()=>{
      token='synthetic-session';user={role:'WEBMASTER'};
      $('#login').hidden=true;$('#app').hidden=false;
      const date='2027-05-05',patient={id:'request-current',patient_name:'Assigned Patient',diagnosis:'Synthetic diagnosis',
        surgery:'TAR, PHARYNGOPLASTY, SEPTOTURBINOPLASTY',doctor:'Dr Synthetic Rahmah',sub_specialty:'Sleep Surgery',
        first_postponed:'2026-12-12T03:00:00Z',last_postponed:'2026-12-16T03:00:00Z',status:'SCHEDULED',postpone_count:1,history:[{from:'older-slot'}]};
      const unassigned={...patient,id:'request-unassigned',patient_name:'Unassigned Patient'};
      const schedule=[{ot_date:date,day_name:'Wednesday',status:'ACTIVE',session_id:'ot-session',slots:[{
        id:'slot-4',request_id:patient.id,type:'SPECIAL',number:4,status:'CONFIRMED',request_status:'SCHEDULED',patient_name:patient.patient_name
      }]}];
      window.rpc=async name=>{
        if(name==='orl_get_postponed')return [patient,unassigned];
        if(name==='orl_get_requests')return [{id:'unrelated',ot_date:'2027-01-01'},
          {...patient,ot_date:date,slot_type:'SPECIAL',slot_number:4},{...unassigned,ot_date:null}];
        if(name==='orl_get_schedule')return schedule;
        return [];
      };
    });
    await page.locator('#nav [data-page="postponed"]').click();
    await page.getByRole('columnheader',{name:'OT Slot',exact:true}).waitFor();
    const card=page.getByRole('button',{name:/05-05-2027\s+Special Slot 4/});
    await card.waitFor();
    assert.match(await card.getAttribute('class'),/request-slot-card/);
    const headers=await page.locator('#postponedRows th').allTextContents();
    assert.deepEqual(headers.slice(headers.indexOf('Diagnosis'),headers.indexOf('Diagnosis')+3),['Diagnosis','OT Slot','Sub-specialty']);
    assert.equal(await card.evaluate(button=>button.closest('td').previousElementSibling.textContent),'Synthetic diagnosis');
    const unassigned=page.getByRole('row').filter({hasText:'Unassigned Patient'});
    assert.equal(await unassigned.getByText('Not assigned',{exact:true}).count(),1);
    assert.doesNotMatch(await page.locator('#postponedRows').innerText(),/01-01-2027|older-slot/);
    for(const width of [1024,1280]){
      await page.setViewportSize({width,height:768});
      const layout=await page.locator('#postponedRows').evaluate(wrapper=>{
        const doctor=[...wrapper.querySelectorAll('th')].find(header=>header.textContent==='Doctor');
        const history=wrapper.querySelector('tbody tr button[onclick^="postponeHistory"]');
        return {client:wrapper.clientWidth,scroll:wrapper.scrollWidth,right:wrapper.getBoundingClientRect().right,
          doctor:doctor.getBoundingClientRect().right,history:history.getBoundingClientRect().right};
      });
      assert.ok(layout.scroll<=layout.client+1&&layout.doctor<=layout.right&&layout.history<=layout.right,JSON.stringify({width,...layout}));
    }
    await card.click();
    await page.locator('#d-2027-05-05.open [data-request-id="request-current"].request-jump-highlight').waitFor();
    assert.equal(await page.locator('#nav [data-page="schedule"].active').count(),1);
  }finally{await browser.close()}
});
