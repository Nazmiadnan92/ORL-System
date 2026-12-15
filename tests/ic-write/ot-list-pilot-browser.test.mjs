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
    const context=page.context();
    await context.addInitScript(()=>{window.print=()=>{}});
    await context.route('https://pilot.test/**',route=>route.fulfill({contentType:'text/html',body:'<main id="buttons"></main><div id="modal" hidden><div id="modalBody"></div></div>'}));
    await context.route('https://pilot.test/assets/*.png',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8YQAAAAASUVORK5CYII=','base64')}));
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
    const printButton=pilot.getByRole('button',{name:'Print A4 Landscape'});
    const [printPage]=await Promise.all([context.waitForEvent('page'),printButton.click()]);
    await assert.doesNotReject(async()=>{
      try{await printPage.locator('#printOtPage:not(:disabled)').waitFor({timeout:5000})}
      catch(error){throw Error(`${await pilot.locator('[role="status"]').innerText()} · ${await printPage.title()} · ${String(error)}`)}
    });
    assert.equal(await printPage.title(),'OT List · A4 Landscape');
    assert.match(await printPage.locator('.ot-pilot-paper').innerText(),/0800H-0930H/);
    assert.equal(await printPage.locator('.ot-pilot-paper button').count(),0);
    assert.match(await printPage.locator('.ot-pilot-paper footer').innerText(),/Ketua Jabatan ORL & Pakar Perunding ORL/);
    const header=printPage.locator('.ot-pilot-paper header');
    const [left,title,right]=await Promise.all([header.locator('img').first().boundingBox(),header.locator('div').boundingBox(),header.locator('img').last().boundingBox()]);
    assert.ok(left&&title&&right&&title.x-left.x-left.width<75&&right.x-title.x-title.width<65,'The logos flank the title group');
    assert.match(await printPage.locator('style').textContent(),/@page\{size:297mm 210mm;margin:0\}/);
    for(const preferCSSPageSize of [true,false]){
      const pdf=(await printPage.pdf({format:'A4',landscape:false,preferCSSPageSize,displayHeaderFooter:true})).toString('latin1');
      assert.equal((pdf.match(/\/Type\s*\/Page\b/g)||[]).length,1);
      const box=pdf.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
      assert.ok(box&&Math.abs(Number(box[1])-841.89)<1&&Math.abs(Number(box[2])-595.28)<1,JSON.stringify(box));
    }
    await printPage.close();
    await page.evaluate(()=>{day.slots.forEach(slot=>{slot.ot_hold=true})});
    const [emptyPrint]=await Promise.all([context.waitForEvent('page'),printButton.click()]);
    await pilot.getByText('No patients on this OT List.',{exact:true}).waitFor();
    await emptyPrint.getByText('No patients on this OT List.',{exact:true}).waitFor();
    await emptyPrint.close();
    assert.equal(await page.evaluate(()=>writes.length),2);
  }finally{await browser.close()}
});
