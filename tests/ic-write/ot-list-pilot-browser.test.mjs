import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

test('Browser OT List is a Webmaster-only supplement with saved print edits and fresh cases',async()=>{
  const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    await page.addInitScript(()=>{window.print=()=>{}});
    await page.route('https://pilot.test/**',route=>route.fulfill({contentType:'text/html',body:'<main id="buttons"></main><div id="modal" hidden><div id="modalBody"></div></div>'}));
    await page.goto('https://pilot.test/');
    await page.evaluate(()=>{
      window.$=s=>document.querySelector(s);window.token='synthetic-session';window.user={role:'WEBMASTER'};
      window.protectedIcEnabled=()=>true;
      window.esc=value=>String(value??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      window.modal=html=>{$('#modalBody').innerHTML=html;$('#modal').hidden=false};
      window.closeModal=()=>{$('#modalBody').replaceChildren();$('#modal').hidden=true};
      window.formatSystemDate=date=>date;window.formatOtDocumentDate=date=>date;
      window.maskPatientIc=()=> '010203-**-****';window.patientAgeText=()=> '38 thn';
      const day={ot_date:'2026-12-16',session_id:crypto.randomUUID(),_ic_generation:crypto.randomUUID(),day_note:'Sample day note',slots:[]};
      window.patient={request_id:crypto.randomUUID(),patient_name:'Synthetic Patient',patient_ic:'010203041234',mrn:'TEST-MRN',status:'CONFIRMED',request_status:'SCHEDULED',remark:'Original clinical remark'};
      day.slots.push(patient,
        {...patient,request_id:crypto.randomUUID(),patient_name:'Synthetic Patient 2'},
        {...patient,request_id:crypto.randomUUID(),patient_name:'Synthetic Patient 3'},
        {...patient,request_id:crypto.randomUUID(),patient_name:'Held patient',ot_hold:true});
      window.day=day;window._schedule=[day];
      window.stored={session_id:day.session_id,generation:day._ic_generation,revision:0,content:{paramedic:'',note:null,cases:{}}};
      window.writes=[];
      window.rpc=async(name,args)=>{
        if(name==='orl_get_schedule')return structuredClone([day]);
        if(name==='orl_ot_list_draft')return structuredClone(stored);
        if(name!=='orl_ot_list_draft_save')throw Error('Unexpected RPC');
        if(args.p_revision!==stored.revision)throw Error('Reload and review');
        writes.push(args);
        if(args.p_field==='case')stored.content.cases[args.p_request_id]=args.p_value;
        else stored.content[args.p_field]=args.p_value;
        stored.revision++;
        return structuredClone(stored);
      };
    });
    const app=await readFile(new URL('../../docs/app.js',import.meta.url),'utf8');
    const start=app.lastIndexOf('function scheduleCard('),end=app.indexOf('\nfunction captureScheduleState(',start);
    await page.addScriptTag({content:app.slice(start,end)});
    await page.addScriptTag({content:await readFile(new URL('../../docs/ot-list-pilot.js',import.meta.url),'utf8')});
    await page.evaluate(()=>{
      window.isPastOtDate=()=>false;window.admissionDate=x=>x;window.sessionAvailability=()=>'';
      Object.defineProperty(window,'status',{value:x=>esc(x),configurable:true});
      window.slotCard=()=>'';window.collapsedSlot=()=>'';
      window.draw=role=>{user.role=role;$('#buttons').innerHTML=scheduleCard({...day,status:'ACTIVE',day_name:'Wednesday'},[])};
      draw('ADMIN');
    });
    assert.equal(await page.getByRole('button',{name:'Open OT List'}).count(),0);
    assert.equal(await page.locator('[onclick^="generateOtList"]').count(),1);
    await page.evaluate(()=>orlOtListPilot.open(day.session_id));
    assert.equal(await page.locator('#modal').isHidden(),true);
    await page.evaluate(()=>draw('STAFF'));
    assert.equal(await page.getByRole('button',{name:'Open OT List'}).count(),0);
    await page.evaluate(()=>draw('WEBMASTER'));
    await page.getByRole('button',{name:'Open OT List'}).click();
    const pilot=page.locator('#otPilot');
    await pilot.getByRole('button',{name:'Edit Synthetic Patient',exact:true}).click();
    const editor=pilot.locator('dialog');
    const time=editor.getByLabel('Jangka Masa (24 jam)',{exact:true});
    await time.fill('60:00');
    await editor.getByRole('button',{name:'Save'}).click();
    assert.match(await editor.getByRole('alert').innerText(),/0800H-0930H/);
    assert.equal(await page.evaluate(()=>writes.length),0);
    await time.fill('0800h - 0930h');
    await editor.getByLabel('GA/LA',{exact:true}).fill('GA');
    assert.equal(await editor.locator('textarea').inputValue(),'Original clinical remark');
    await editor.getByRole('combobox',{name:'Pakar Bedah'}).selectOption('Dr Ng WQ');
    await editor.getByRole('textbox',{name:'Custom Pegawai Perubatan name'}).fill('Dr Custom');
    await editor.getByRole('button',{name:'Add',exact:true}).last().click();
    await editor.locator('textarea').fill('Changed for print');
    await editor.getByRole('button',{name:'Save'}).click();
    await pilot.getByLabel('Paramedik').selectOption('Azian');
    await pilot.getByText('PARAMEDIK : Azian',{exact:true}).waitFor();
    await page.evaluate(()=>closeModal());
    await page.getByRole('button',{name:'Open OT List'}).click();
    await pilot.getByText('Changed for print',{exact:true}).waitFor();
    const preview=await pilot.locator('.ot-pilot-preview').innerText();
    assert.match(preview,/Dr Ng WQ\s+Dr Custom/);
    assert.equal(await pilot.locator('colgroup col').count(),10);
    assert.equal(await pilot.locator('thead tr').count(),4);
    assert.match(preview,/Masa \(24 jam\)/);
    assert.match(preview,/0800H-0930H\s+GA/);
    assert.doesNotMatch(preview,/010203041234|Held patient/);
    assert.equal(await page.evaluate(()=>patient.remark),'Original clinical remark');
    await pilot.getByRole('button',{name:'Print A4 Landscape'}).click();
    const frame=page.locator('iframe[title="OT List print preview"]');
    await frame.waitFor({state:'attached'});
    await page.waitForFunction(()=>document.querySelector('iframe[title="OT List print preview"]')?.contentDocument?.querySelector('.ot-pilot-paper')?.style.zoom);
    const printPage=await browser.newPage();
    await printPage.route('https://pilot.test/**',route=>route.abort());
    await printPage.setContent(await frame.evaluate(element=>element.contentDocument.documentElement.outerHTML));
    const pdf=(await printPage.pdf({preferCSSPageSize:true})).toString('latin1');
    assert.equal((pdf.match(/\/Type\s*\/Page\b/g)||[]).length,1);
    assert.match(pdf,/\/MediaBox\s*\[0 0 841\.[\d]+ 594\.[\d]+\]/);
    await printPage.close();
    await page.evaluate(()=>{day.slots.forEach(slot=>{slot.ot_hold=true})});
    await pilot.getByRole('button',{name:'Print A4 Landscape'}).click();
    await pilot.getByText('No patients on this OT List.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>writes.length),2);
  }finally{await browser.close()}
});
