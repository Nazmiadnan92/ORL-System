import test from 'node:test';import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';import {dirname,resolve} from 'node:path';import {pathToFileURL} from 'node:url';
test('past OT uses Malaysia midnight, keeps history and browser OT List access, and hides new booking choices',async()=>{
 const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'..','node_modules','playwright','index.mjs')));
 const browser=await chromium.launch({executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1180,height:1000},timezoneId:'America/Los_Angeles'});
  await page.clock.install({time:new Date('2026-10-08T15:59:00Z')});await page.route('**/*',r=>r.abort());
  await page.setContent('<main><div id="specialDays"></div><div id="scheduleList" class="schedule old-style"></div></main>');
  for(const file of ['styles.css','schedule.css','ui-polish.css'])await page.addStyleTag({content:await readFile(new URL('../../docs/'+file,import.meta.url),'utf8')});
  await page.evaluate(()=>{
   window.$=s=>document.querySelector(s);window.$$=s=>[...document.querySelectorAll(s)];
   window.currentPage='schedule';window.user={role:'WEBMASTER'};window.token='synthetic';window.pendingRequest=null;
   window.esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
   Object.defineProperty(window,'status',{writable:true,configurable:true,value:()=>''});
   window.formatSystemDate=x=>x;window.admissionDate=x=>x;window.patientNameCase=x=>x;window.clinicalUpper=x=>x;
   window.patientAgeFromIc=()=>20;window.patientAgeText=()=> '20 years';window.maskPatientIc=()=> '900101-**-****';
   window.protectedIcEnabled=()=>true;window.slotPreview=()=>'<span class="slot-preview-card">Synthetic historical patient</span>';
   window.makeDay=(date,state='ACTIVE',special='')=>({ot_date:date,day_name:'Synthetic day',session_id:'00000000-0000-4000-8000-'+date.replaceAll('-','').padStart(12,'0'),status:state,special_title:special,holiday_name:state==='HOLIDAY'?'Synthetic holiday':'',
    slots:[{id:date+'-1',type:'MAIN',number:1,status:'AVAILABLE'},{id:date+'-2',type:'SPECIAL',number:1,status:'AVAILABLE'},
     {id:date+'-3',type:'MAIN',number:2,status:'CONFIRMED',request_status:'SCHEDULED',request_id:'synthetic',patient_name:'Synthetic historical patient',mrn:'TEST-ONLY',patient_ic:'900101-**-****',sub_specialty:'Gen ORL'}]});
   window._schedule=[makeDay('2026-10-07'),makeDay('2026-10-08'),makeDay('2026-10-09','ACTIVE','Special OT Day'),makeDay('2026-10-06','HOLIDAY')];window._holidays=[];
   window._specialOtDays=_schedule.map(s=>({date:s.ot_date,title:'Synthetic Special '+s.ot_date,day_name:s.day_name,status:s.status,main_available:1,main_total:2,main_closed:0,special_available:1,special_total:1,special_closed:0}));
  });
  await page.addScriptTag({content:await readFile(new URL('../../docs/ui-feedback.js',import.meta.url),'utf8')});
  await page.addScriptTag({content:await readFile(new URL('../../docs/booking-workflow.js',import.meta.url),'utf8')});
  const app=await readFile(new URL('../../docs/app.js',import.meta.url),'utf8');
  await page.addScriptTag({content:app.slice(app.indexOf('function caseStatusLabel('),app.indexOf('function requestedOtDateLabel('))});
  await page.addScriptTag({content:await readFile(new URL('../../docs/ot-lifecycle.js',import.meta.url),'utf8')});
  await page.addScriptTag({content:await readFile(new URL('../../docs/ot-list-pilot.js',import.meta.url),'utf8')});
  const extract=name=>{const start=app.lastIndexOf('function '+name+'('),rest=app.slice(start),end=rest.search(/\n(?:async )?function /);assert.ok(start>=0);return end<0?rest:rest.slice(0,end)};
  for(const name of ['patientSourceFields','bindPatientSource','malaysiaToday','status','canPickSlot','directRequestAllowed','canRequestOtDate','requestOtDate','bindRequestForm','sessionAvailability','specialDayAvailability','renderSpecialDays','collapsedSlot','canCancelScheduledCase','slotCard','scheduleCard','toggleOT','changeOtDate','allowedMoveDate'])await page.addScriptTag({content:extract(name)});
  const originalSpecials=await page.evaluate(()=>JSON.stringify(_specialOtDays));
  const draw=()=>page.evaluate(()=>{$('#scheduleList').innerHTML=_schedule.map(s=>scheduleCard(s,[])).join('');$('#specialDays').innerHTML=renderSpecialDays(_specialOtDays)});
  await draw();
  assert.equal(await page.locator('#specialDays details[open]').count(),0);
  assert.match(await page.locator('#specialDays summary').innerText(),/\(2\)/);
  await page.locator('#specialDays summary').click();
  for(const role of ['STAFF','ADMIN','WEBMASTER']){
   await page.evaluate(role=>user={role},role);await draw();
   const past=page.locator('#d-2026-10-07');assert.equal(await past.locator('.badge.PAST').count(),1);
   assert.equal(await past.locator('[onclick^="requestSlot"],[onclick^="assignSlot"],[onclick^="setSession"],[onclick^="setSlotClosed"]').count(),0);
   assert.equal(await past.getByRole('button',{name:'Open OT List'}).count(),role==='STAFF'?0:1);
   assert.equal(await past.locator('[onclick^="generateOtList"]').count(),0);
   assert.equal(await past.locator('[onclick^="requestOtDate"]').count(),0);
   assert.equal(await page.locator('#d-2026-10-09 button[title="Delete from this slot"]').count(),role==='WEBMASTER'?1:0);
   assert.equal(await past.locator('.has-preview').count(),1);assert.match(await past.innerText(),/closed to new requests/);
   assert.equal(await page.locator('#d-2026-10-08.past').count(),0);assert.ok(await page.locator('#d-2026-10-08 [onclick^="requestSlot"]').count()>0);
   assert.equal(await page.locator('#d-2026-10-09 .badge.PAST').count(),0);
   assert.equal(await page.locator('#d-2026-10-06 .badge.HOLIDAY').count(),1);
   assert.equal(await page.locator('#specialDays .special-directory-row').count(),2);
   assert.doesNotMatch(await page.locator('#specialDays').innerText(),/2026-10-07|2026-10-06|PAST/);
   assert.match(await page.locator('#specialDays').innerText(),/2026-10-08/);
   assert.match(await page.locator('#specialDays').innerText(),/2026-10-09/);
   assert.equal(await page.locator('#specialDays [onclick="showSpecialDate(\'2026-10-09\')"]').count(),1);
   assert.equal(await page.evaluate(()=>JSON.stringify(_specialOtDays)),originalSpecials,'Summary filtering never removes historical special dates from memory');
   const style=await past.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,top:getComputedStyle(el).borderTopColor}));
   assert.deepEqual(style,{bg:'rgb(241, 243, 245)',top:'rgb(75, 85, 99)'});
  }
  await page.evaluate(()=>{
    user={role:'STAFF'};
    _schedule[2].slots[0].status='CLOSED';
    window.modal=html=>{window.changeMarkup=html};
  });
  await draw();
  assert.equal(await page.locator('#d-2026-10-09 button[onclick^="requestOtDate"]').count(),1);
  assert.equal(await page.locator('#d-2026-10-08 button[onclick^="requestOtDate"]').count(),0);
  const movement=await page.evaluate(()=>{
    changeOtDate('2026-10-09-3');
    const dates=['2026-10-07','2026-10-08','2026-10-09','2026-10-10'];
    const direction=mode=>dates.filter(date=>allowedMoveDate({_moveDirection:mode,_originalOtDate:'2026-10-09'},date));
    return {choices:changeMarkup,earlier:direction('EARLIER'),later:direction('LATER')};
  });
  assert.match(movement.choices,/9 Oct 2026.*Main Slot 2/);
  await page.evaluate(()=>{
    window.postponeSlot=(id,mode)=>{window.choice=[id,mode]};
    _schedule[2].slots[1].request_id='synthetic-special';
    changeOtDate('2026-10-09-2');
    document.body.insertAdjacentHTML('beforeend',changeMarkup);
  });
  const picker=page.locator('#otDateChoice');
  assert.match(await picker.innerText(),/Special Slot 1/);
  for(const [width,stack] of [[1180,false],[768,false],[320,true]]){
    await page.setViewportSize({width,height:844});
    const [first,last]=await picker.locator('button').evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().toJSON()));
    assert.equal(first.top!==last.top,stack);
    assert.ok(last.right<=width);
  }
  await picker.getByRole('button',{name:'Move Earlier (Fast Track) Before 9 Oct 2026'}).click();
  assert.deepEqual(await page.evaluate(()=>window.choice),['2026-10-09-2','EARLIER']);
  await picker.getByRole('button',{name:'Move Later (Postpone) After 9 Oct 2026'}).click();
  assert.deepEqual(await page.evaluate(()=>window.choice),['2026-10-09-2','LATER']);
  await page.evaluate(()=>{ $('#otDateChoice').remove(); _schedule[2].slots[1].request_id=null });
  await page.setViewportSize({width:1180,height:1000});
  assert.deepEqual(movement.earlier,['2026-10-08']);
  assert.deepEqual(movement.later,['2026-10-10']);
  await page.evaluate(()=>{
    window.formCalls=[];
    window.modal=html=>{
      const box=document.createElement('section');box.id='fixtureModal';box.innerHTML=html;document.body.append(box);
    };
    window.closeModal=()=>$('#fixtureModal').remove();
    window.go=name=>formCalls.push(name);
    window.toast=()=>{};
    window.requestFormMarkup=label=>{
      const names=['age','mrn','patient_name','surgery','diagnosis','doctor','specialist','sub_specialty','phone'];
      const fields=names.map(name=>'<input name="'+name+'" value="Synthetic">').join('');
      return '<form id="requestForm">'+fields+'<button>'+label+'</button><span id="formMsg"></span></form>';
    };
    user.display_name='Synthetic Staff';
    window.bindAgeToIc=window.bindClinicalFormatting=window.queueDuplicateCheck=window.normalizeClinicalFields=()=>{};
    window.checkDuplicateRequest=async()=>({exact_count:0});
    window.showPendingCreation=async()=>false;
    window.rpc=async(name,args)=>{formCalls.push({name,args});return 'fixture-created'};
    window.protectedIcClient=async()=>({creation:{acknowledge:async id=>formCalls.push(id)}});
  });
  await page.locator('#d-2026-10-09 button[onclick^="requestOtDate"]').click();
  assert.equal(await page.locator('#fixtureModal h2').innerText(),'Request Slot In');
  assert.match(await page.locator('#fixtureModal').textContent(),/does not reserve a slot/);
  await page.getByRole('button',{name:'Submit Slot In Request'}).click();
  const formCalls=await page.evaluate(()=>window.formCalls);
  assert.deepEqual(formCalls.map(call=>call.name||call),['orl_create_request','fixture-created','requests']);
  assert.equal(formCalls[0].args.p_data.requested_ot_date,'2026-10-09');
  await page.evaluate(()=>{user={role:'WEBMASTER'};_schedule[2].slots[0].status='AVAILABLE'});
  assert.equal(await page.evaluate(()=>isPastOtDate('2026-10-08',new Date('2026-10-08T15:59:59Z'))),false);
  assert.equal(await page.evaluate(()=>isPastOtDate('2026-10-08',new Date('2026-10-08T16:00:00Z'))),true);
  assert.equal(await page.evaluate(()=>isPastOtDate('2026-12-31',new Date('2026-12-31T16:00:00Z'))),true);
  assert.equal(await page.evaluate(()=>isPastOtDate('2028-02-29',new Date('2028-02-29T16:00:00Z'))),true);
  await page.evaluate(()=>{pendingRequest='synthetic';});await draw();
  assert.equal(await page.locator('#d-2026-10-07 [onclick^="assignSlot"]').count(),0);
  assert.ok(await page.locator('#d-2026-10-08 [onclick^="assignSlot"]').count()>0);
  await page.evaluate(()=>{pendingRequest=null});await draw();
  if(process.env.ORL_PAST_QA){await mkdir(process.env.ORL_PAST_QA,{recursive:true});await page.screenshot({path:resolve(process.env.ORL_PAST_QA,'past-ot-desktop.png'),fullPage:true})}
  await page.locator('#d-2026-10-08 .session-toggle').click();assert.equal(await page.locator('#d-2026-10-08.open').count(),1);
  const before=await page.evaluate(()=>JSON.stringify(_schedule));
  await page.clock.setSystemTime(new Date('2026-10-08T16:00:00Z'));await page.evaluate(()=>refreshPastOtCards());
  assert.equal(await page.locator('#d-2026-10-08.past.open').count(),1);
  assert.equal(await page.locator('#d-2026-10-08 [onclick^="requestSlot"]').count(),0);
  assert.equal(await page.locator('#d-2026-10-09.past').count(),0);
  assert.equal(await page.locator('#specialDays .special-directory-row').count(),1);
  assert.doesNotMatch(await page.locator('#specialDays').innerText(),/2026-10-08/);
  assert.match(await page.locator('#specialDays').innerText(),/2026-10-09/);
  assert.equal(await page.evaluate(()=>JSON.stringify(_schedule)),before,'No stored status or patient data is changed');
  assert.equal(await page.evaluate(()=>JSON.stringify(_specialOtDays)),originalSpecials);
  await page.setViewportSize({width:390,height:844});await page.locator('#d-2026-10-08 .session-toggle').click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(process.env.ORL_PAST_QA)await page.screenshot({path:resolve(process.env.ORL_PAST_QA,'past-ot-mobile.png'),fullPage:true});
  // The existing midnight timer removes expired summary rows without removing historical cards.
  await page.clock.setSystemTime(new Date('2026-10-09T15:59:50Z'));
  await page.evaluate(()=>document.dispatchEvent(new Event('DOMContentLoaded')));await page.clock.runFor(31000);
  assert.equal(await page.locator('#specialDays .special-directory-row').count(),0);
  assert.match(await page.locator('#specialDays').innerText(),/No upcoming special OT days\./);
  assert.equal(await page.locator('#d-2026-10-09 .session-toggle').count(),1);
  assert.equal(await page.locator('#d-2026-10-09').getByRole('button',{name:'Open OT List'}).count(),1);
  assert.equal(await page.evaluate(()=>JSON.stringify(_schedule)),before);
  assert.equal(await page.evaluate(()=>JSON.stringify(_specialOtDays)),originalSpecials);
  // Empty lists and Malaysia year/leap-day rollover work even on a non-Malaysia browser clock.
  assert.match(await page.evaluate(()=>renderSpecialDays([])),/No upcoming special OT days\./);
  await page.clock.setSystemTime(new Date('2026-12-31T15:59:59Z'));
  await page.evaluate(()=>{
   window._specialOtDays=['2026-12-31','2027-01-01'].map(date=>({..._specialOtDays[0],date,title:'Synthetic '+date}));
   refreshPastOtCards();
  });
  assert.equal(await page.locator('#specialDays .special-directory-row').count(),2);
  await page.clock.setSystemTime(new Date('2026-12-31T16:00:00Z'));await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  assert.equal(await page.locator('#specialDays .special-directory-row').count(),1);
  assert.doesNotMatch(await page.locator('#specialDays').innerText(),/2026-12-31/);
  assert.match(await page.locator('#specialDays').innerText(),/2027-01-01/);
  await page.clock.setSystemTime(new Date('2028-02-29T16:00:00Z'));
  const leapHtml=await page.evaluate(()=>renderSpecialDays(['2028-02-29','2028-03-01'].map(date=>({..._specialOtDays[0],date,title:date}))));
  assert.doesNotMatch(leapHtml,/2028-02-29/);assert.match(leapHtml,/2028-03-01/);

  for(const file of ['mobile.css','logo.css','clinical-features.css','portal.css','past-cases.css']){
   await page.addStyleTag({content:await readFile(new URL('../../docs/'+file,import.meta.url),'utf8')});
  }
  await page.clock.setSystemTime(new Date('2026-10-08T15:00:00Z'));
  await page.evaluate(()=>{
   user={role:'STAFF'};
   const day=makeDay('2026-10-09');
   Object.assign(day.slots[2],{
    patient_name:'Synthetic patient with a long name for the mobile layout',
    patient_ic:'900101-01-2345',mrn:'AS0000001',
    diagnosis:'Synthetic diagnosis with many words to wrap across several lines.',
    surgery:'Synthetic procedure with a long term '+ 'ProcedureWithoutSpaces'.repeat(5),
    doctor:'Synthetic doctor',remark:'Synthetic remark'
   });
   _schedule=[day];
  });
  await draw();
  await page.locator('#d-2026-10-09 .session-toggle').click();
  const caseRow=page.locator('.slot-card-occupied');
  const list=page.locator('.slot-grid');
  for(const width of [320,390,768]){
   await page.setViewportSize({width,height:844});
   assert.equal(await list.evaluate(el=>el.scrollWidth<=el.clientWidth),true,'No horizontal scroll at '+width);
   assert.equal(await page.locator('.slot-list-head').isVisible(),false);
   assert.equal(await caseRow.locator('.slot-patient .patient').isVisible(),true);
   assert.match(await caseRow.locator('.slot-patient').innerText(),/AS No\. \/ MRN: AS0000001/);
   assert.match(await caseRow.locator('.slot-patient').innerText(),/900101-\*\*-\*\*\*\*/);
   assert.doesNotMatch(await caseRow.innerHTML(),/900101-01-2345/);
   assert.equal(await caseRow.locator('.slot-diagnosis').isVisible(),true);
   assert.equal(await caseRow.locator('.slot-procedure').isVisible(),true);
   assert.equal(await page.locator('.slot-card-empty .slot-diagnosis').first().isVisible(),false);
   assert.equal(await caseRow.getByText('Synthetic doctor',{exact:true}).last().isVisible(),false);
  }
  const more=caseRow.getByText('View Details',{exact:true});
  await more.focus();await page.keyboard.press('Enter');
  assert.equal(await caseRow.locator('details[open]').count(),1);
  assert.equal(await caseRow.locator('details').getByText('Synthetic doctor').isVisible(),true);
  assert.equal(await caseRow.locator('details').getByText('Synthetic remark').isVisible(),true);
  assert.equal(await caseRow.getByRole('button',{name:'Change OT Date'}).isVisible(),true);
  await page.evaluate(()=>{user={role:'WEBMASTER'};_schedule[0].slots[2].ot_hold=true});
  await draw();
  await page.locator('#d-2026-10-09 .session-toggle').click();
  const reassign=caseRow.getByRole('button',{name:'Reassign',exact:true});
  const checkReassign=async()=>{
   assert.equal(await reassign.isVisible(),true);
   assert.equal(await reassign.evaluate(el=>getComputedStyle(el,'::before').content),'none');
   assert.equal(await reassign.innerText(),'Reassign');
   assert.equal(await reassign.locator('svg[aria-hidden=true]').count(),1);
  };
  await checkReassign();
  await page.setViewportSize({width:1280,height:844});
  await checkReassign();
  assert.equal(await page.locator('.slot-list-head').isVisible(),true);
  assert.equal(await more.isVisible(),false);
  assert.equal(await caseRow.locator('[data-label="Doctor / Specialist"]').isVisible(),true);
 }finally{await browser.close()}
});
