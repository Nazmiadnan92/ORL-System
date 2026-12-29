import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

async function openPilot(page,context){
  await context.addInitScript(()=>{window.print=()=>{}});
  await context.route('https://pilot.test/**',route=>route.fulfill({contentType:'text/html',body:'<main id="buttons"></main><div id="modal" hidden><div id="modalBody"></div></div>'}));
  await context.route('https://pilot.test/assets/*.png',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8YQAAAAASUVORK5CYII=','base64')}));
  await page.goto('https://pilot.test/');
  for(const file of ['styles.css','mobile.css','ot-list-pilot.css']){
    await page.addStyleTag({content:await readFile(new URL(`../../docs/${file}`,import.meta.url),'utf8')});
  }
  await page.evaluate(()=>{
    window.$=s=>document.querySelector(s);window.token='synthetic-session';window.user={role:'WEBMASTER'};
    window.protectedIcEnabled=()=>true;
    window.esc=value=>String(value??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    window.modal=html=>{$('#modalBody').innerHTML=html;$('#modal').hidden=false};
    window.closeModal=()=>{$('#modalBody').replaceChildren();$('#modal').hidden=true};
    window.formatSystemDate=date=>date;window.formatOtDocumentDate=date=>date;
    window.maskPatientIc=()=> '010203-**-****';window.patientAgeText=()=> '38 thn';
    window.otExportIdentity=value=>String(value??'');
    const open=window.open.bind(window);
    window.open=(...args)=>{const popup=open(...args);if(popup)popup.print=()=>{
      popup.printInvocations=(popup.printInvocations||0)+1;
      if(/iPhone|iPad|Android/.test(popup.navigator.userAgent))popup.dispatchEvent(new popup.Event('afterprint'));
    };return popup};
    const day={ot_date:'2026-12-16',session_id:crypto.randomUUID(),_ic_generation:crypto.randomUUID(),day_note:'Sample day note',slots:[]};
    window.patient={request_id:crypto.randomUUID(),patient_name:'Synthetic Patient',patient_ic:'010203041234',mrn:'TEST-MRN',status:'CONFIRMED',request_status:'SCHEDULED',remark:'Original clinical remark',_ic_edit_version:'2026-12-16T00:00:00+00:00'};
    day.slots.push(patient,
      ...Array.from({length:5},(_,i)=>({...patient,request_id:crypto.randomUUID(),patient_name:`Synthetic Patient ${i+2}`,
        diagnosis:'RECURRENT TONSILLITIS WITH MODERATE OSA',surgery:i===0?'B/L SEPTOTURBINOPLASTY':'ENDOSCOPIC ADENOIDECTOMY',sub_specialty:i===0?'Rhinology':'Sleep Surgery'})),
      {...patient,request_id:crypto.randomUUID(),patient_name:'Held patient',ot_hold:true});
    window.day=day;window._schedule=[day];
    window.stored={session_id:day.session_id,generation:day._ic_generation,revision:0,content:{paramedic:'',note:null,cases:{}}};
    stored.content.cases[day.slots[1].request_id]={specialists:['Dr Zambri','Dr Husna','Dr Aidayanti'],officers:['Dr Alya','Dr Rahmah','Dr Norazim'],remark:'Synthetic print remark',layout:{duration:'1030H-1300H'}};
    window.writes=[]; window.printAttempts=0;
    window.rpc=async(name,args)=>{
      if(name==='orl_get_schedule')return structuredClone([day]);
      if(name==='orl_ot_list_draft')return structuredClone(stored);
      if(name==='orl_ic_ot_print'){
        printAttempts++;
        if(args.p_password!=='synthetic-password')throw Error('Print not authorized.');
        return {session:{ot_date:day.ot_date},expires_at:new Date(Date.now()+60000).toISOString(),
          patients:day.slots.filter(slot=>!slot.ot_hold).map(slot=>({request_id:slot.request_id,patient_ic:'010203-04-1234',request_updated_at:slot._ic_edit_version}))};
      }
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
    window.canRequestOtDate=()=>false;
    Object.defineProperty(window,'status',{value:x=>esc(x),configurable:true});
    window.slotCard=()=>'';window.collapsedSlot=()=>'';
    window.draw=role=>{user.role=role;$('#buttons').innerHTML=scheduleCard({...day,status:'ACTIVE',day_name:'Wednesday'},[])};
    draw('ADMIN');
  });
  assert.equal(await page.getByRole('button',{name:'Open OT List'}).count(),1);
  assert.equal(await page.locator('[onclick^="generateOtList"]').count(),0);
  await page.evaluate(()=>draw('STAFF'));
  assert.equal(await page.getByRole('button',{name:'Open OT List'}).count(),0);
  await page.evaluate(()=>orlOtListPilot.open(day.session_id));
  assert.equal(await page.locator('#modal').isHidden(),true);
  await page.evaluate(()=>draw('WEBMASTER'));
  assert.equal(await page.getByRole('button',{name:'Open OT List'}).count(),1);
  assert.equal(await page.locator('[onclick^="generateOtList"]').count(),0);
  await page.evaluate(()=>draw('ADMIN'));
  await page.getByRole('button',{name:'Open OT List'}).click();
  const pilot=page.locator('#otPilot');
  return pilot;
}

// Simulate the narrower printable area left by printer margins and Safari headers.
// Inspect word fragments, since the DOM's textContent also passes for "Surger" + "y".
async function checkPrintColumns(tab){
  await tab.emulateMedia({media:'print'});
  try{
    for(const mm of [297,279.4,254,240]){
      const lines=await tab.evaluate(width=>{
        document.body.style.width=width+'mm';
        const paper=document.querySelector('.ot-pilot-paper');
        const count=(cell,word)=>{
          const range=document.createRange();
          const start=cell.firstChild.textContent.indexOf(word);
          range.setStart(cell.firstChild,start);
          range.setEnd(cell.firstChild,start+word.length);
          return range.getClientRects().length;
        };
        const number=paper.querySelector('thead tr:first-child th:first-child');
        const sub=[...paper.querySelectorAll('tbody td:last-child')].find(cell=>cell.textContent==='Sleep Surgery');
        return [count(number,'No'),count(sub,'Sleep'),count(sub,'Surgery')];
      },mm);
      assert.deepEqual(lines,[1,1,1],`Broken words at ${mm} mm`);
    }
  }finally{
    await tab.evaluate(()=>document.body.style.removeProperty('width'));
    await tab.emulateMedia({media:'screen'});
  }
}

test('Admin and Webmaster use the browser OT List, with saved print edits and fresh cases',async()=>{
  const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1280,height:900}});
    const page=await context.newPage();
    const pilot=await openPilot(page,context);
    await pilot.getByRole('button',{name:'Edit Synthetic Patient',exact:true}).click();
    const editor=pilot.locator('dialog');
    const startTime=editor.getByLabel('Waktu Mula',{exact:true});
    const endTime=editor.getByLabel('Waktu Tamat',{exact:true});
    await startTime.fill('0800h');
    await editor.getByRole('button',{name:'Save'}).click();
    assert.match(await editor.getByRole('alert').innerText(),/HHMMH/);
    assert.equal(await page.evaluate(()=>writes.length),0);
    await endTime.fill('2460H');
    await editor.getByRole('button',{name:'Save'}).click();
    assert.equal(await page.evaluate(()=>writes.length),0);
    await endTime.fill('0930h');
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
    assert.match(preview,/Rhinology/);
    assert.match(preview,/Jangka Masa[\s\S]*\(HHMMH\)/);
    assert.match(preview,/0800H-0930H\s+GA/);
    assert.match(preview,/1030H-1300H/);
    await pilot.getByRole('button',{name:'Edit Synthetic Patient 2',exact:true}).click();
    assert.equal(await startTime.inputValue(),'1030H');
    assert.equal(await endTime.inputValue(),'1300H');
    await editor.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await page.evaluate(()=>writes[0].p_value.layout.duration),'0800H-0930H');
    assert.doesNotMatch(preview,/010203041234|Held patient/);
    assert.ok(await pilot.locator('.ot-pilot-heading').evaluate(heading=>
      heading.getBoundingClientRect().bottom<=heading.nextElementSibling.getBoundingClientRect().top));
    assert.equal(await page.evaluate(()=>patient.remark),'Original clinical remark');
    const printButton=pilot.getByRole('button',{name:'Print A4 Landscape'});
    await printButton.click();
    assert.equal(await page.evaluate(()=>printAttempts),0);
    const auth=pilot.locator('dialog');
    async function authorize(value){
      await auth.getByLabel('Current ORL password').fill(value);
      await auth.getByRole('checkbox').check();
      return Promise.all([context.waitForEvent('page'),auth.getByRole('button',{name:'Authorize & Print'}).click()]);
    }
    const [denied]=await authorize('wrong-password');
    await auth.getByText('Print not authorized.',{exact:true}).waitFor();
    assert.equal(denied.isClosed(),true);
    assert.equal(await auth.getByLabel('Current ORL password').inputValue(),'');
    const [printPage]=await authorize('synthetic-password');
    await assert.doesNotReject(async()=>{
      try{await printPage.locator('#printOtPage:not(:disabled)').waitFor({timeout:5000})}
      catch(error){throw Error(`${await pilot.locator('[role="status"]').innerText()} · ${await printPage.title()} · ${String(error)}`)}
    });
    assert.equal(await printPage.title(),'OT List · A4 Landscape');
    assert.match(await printPage.locator('.ot-pilot-paper').innerText(),/0800H-0930H/);
    assert.match(await printPage.locator('.ot-pilot-paper').innerText(),/010203-04-1234/);
    assert.doesNotMatch(await pilot.innerText(),/010203-04-1234|Webmaster pilot/);
    assert.equal(await printPage.locator('.ot-pilot-paper button').count(),0);
    assert.match(await printPage.locator('.ot-pilot-paper footer').innerText(),/Ketua Jabatan ORL & Pakar Perunding ORL/);
    const header=printPage.locator('.ot-pilot-heading');
    const [left,title,right]=await Promise.all([header.locator('img').first().boundingBox(),header.locator('div').boundingBox(),header.locator('img').last().boundingBox()]);
    assert.ok(left&&title&&right&&title.x-left.x-left.width<75&&right.x-title.x-title.width<65,'The logos flank the title group');
    assert.match(await printPage.locator('style').textContent(),/@page\{size:297mm 210mm;margin:0\}/);
    assert.equal(await printPage.locator('.ot-pilot-paper tbody tr').count(),6);
    const typography=await printPage.locator('.ot-pilot-paper').evaluate(paper=>({size:parseFloat(getComputedStyle(paper).fontSize),zoom:paper.style.zoom,tableWidth:paper.querySelector('table').getBoundingClientRect().width,paperWidth:paper.getBoundingClientRect().width}));
    assert.ok(Math.abs(typography.size-40/3)<0.01&&typography.zoom===''&&typography.tableWidth<=typography.paperWidth+1,JSON.stringify(typography));
    assert.equal(await printPage.getByRole('cell',{name:'Rhino',exact:true}).count(),1);
    const procedure=printPage.getByRole('cell',{name:'B/L SEPTOTURBINOPLASTY',exact:true});
    assert.equal(await procedure.evaluate(cell=>{
      const word=cell.firstChild;
      const range=document.createRange();
      range.setStart(word,word.textContent.indexOf('SEPTOTURBINOPLASTY'));
      range.setEnd(word,word.textContent.length);
      return range.getClientRects().length;
    }),1);
    assert.equal(await printPage.locator('.ot-pilot-paper footer').evaluate(footer=>
      Math.round(parseFloat(getComputedStyle(footer).marginTop)*25.4/96)),8);
    await checkPrintColumns(printPage);
    const letterPage=await context.newPage();
    await letterPage.setContent(await printPage.content());
    const letter=(await letterPage.pdf({format:'Letter',landscape:false,preferCSSPageSize:false})).toString('latin1');
    assert.equal((letter.match(/\/Type\s*\/Page\b/g)||[]).length,1);
    assert.match(letter,/\/MediaBox\s*\[0 0 792 612\]/);
    await letterPage.close();
    const pdf=(await printPage.pdf({format:'A4',landscape:false,preferCSSPageSize:false,displayHeaderFooter:true})).toString('latin1');
    assert.equal((pdf.match(/\/Type\s*\/Page\b/g)||[]).length,1);
    const box=pdf.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
    assert.ok(box&&Math.abs(Number(box[1])-841.89)<1&&Math.abs(Number(box[2])-595.28)<1,JSON.stringify(box));
    await printPage.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
    assert.equal(await printPage.locator('[data-ot-print-ic]').count(),0);
    await printPage.close();
    // A saved print note must not suppress a new booking remark, including a deliberate blank.
    await page.evaluate(()=>{
      patient.remark='Updated in schedule';
      stored.content.cases[patient.request_id].reviewRemark=true;
      closeModal();
    });
    await page.getByRole('button',{name:'Open OT List'}).click();
    const firstRow=pilot.locator('tbody tr').first();
    await firstRow.getByText('Updated in schedule',{exact:true}).waitFor({timeout:3500});
    assert.doesNotMatch(await firstRow.innerText(),/Changed for print/);
    assert.match(await firstRow.innerText(),/Dr Ng WQ/);
    await firstRow.getByRole('button',{name:'Edit Synthetic Patient',exact:true}).click();
    assert.equal(await editor.locator('textarea').inputValue(),'Updated in schedule');
    await editor.locator('summary').click();
    assert.match(await editor.innerText(),/Changed for print/);
    await editor.getByRole('button',{name:'Cancel',exact:true}).click();

    // The mobile print tree must survive an early afterprint event.
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>{
      const open=window.open;
      window.open=(...args)=>{
        const tab=open(...args);
        Object.defineProperty(tab.navigator,'userAgent',{value:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'});
        return tab;
      };
    });
    await printButton.click();
    const [phone]=await authorize('synthetic-password');
    const mobilePrint=phone.locator('#printOtPage:not(:disabled)');
    await mobilePrint.waitFor({timeout:5000});
    assert.equal(await phone.evaluate(()=>!!window.printInvocations),false);
    await mobilePrint.click();
    assert.equal(await phone.evaluate(()=>!!window.printInvocations),true);
    assert.equal(await phone.locator('.ot-print-page').isVisible(),false);
    await checkPrintColumns(phone);
    await phone.emulateMedia({media:'print'});
    const printed=phone.locator('.ot-print-page');
    assert.equal(await printed.isVisible(),true);
    assert.match(await printed.innerText(),/Updated in schedule/);
    assert.doesNotMatch(await printed.innerText(),/Changed for print|Using latest patient/);
    assert.equal(await printed.locator('tbody tr').count(),6);
    for(const format of ['A4','Letter']){
      const output=await phone.pdf({format,landscape:true,preferCSSPageSize:false,scale:1});
      assert.equal((output.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1);
      assert.ok(output.length>12000,'Expected a non-empty landscape list');
    }
    await phone.emulateMedia({media:'screen'});
    await phone.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
    assert.equal(await phone.locator('[data-ot-print-ic]').count(),0);
    await phone.close();

    await page.evaluate(()=>{patient.remark='';closeModal()});
    await page.getByRole('button',{name:'Open OT List'}).click();
    await firstRow.getByRole('button',{name:'Edit Synthetic Patient',exact:true}).click();
    assert.equal(await editor.locator('textarea').inputValue(),'');
    await editor.getByRole('button',{name:'Cancel',exact:true}).click();
    await page.evaluate(()=>{patient.remark='Edited during authorization'});
    await printButton.click();
    const [stale]=await authorize('synthetic-password');
    await pilot.getByText(/Remarks changed/).waitFor({timeout:4000});
    assert.ok(stale.isClosed());
    assert.equal(await page.evaluate(()=>printAttempts),3);
    await page.evaluate(()=>{day.slots.forEach(slot=>{slot.ot_hold=true})});
    await printButton.click();
    const [emptyPrint]=await authorize('synthetic-password');
    await pilot.getByRole('cell',{name:'No patients on this OT List.',exact:true}).waitFor();
    assert.equal(emptyPrint.isClosed(),true);
    assert.equal(await page.evaluate(()=>printAttempts),3);
    assert.equal(await page.evaluate(()=>writes.length),2);
  }finally{await browser.close()}
});


test('WebKit mobile: a direct print tap preserves the landscape table through an early afterprint',async()=>{
  const {webkit,devices}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await webkit.launch({headless:true});
  try{
    const context=await browser.newContext({...devices['iPhone 13']});
    context.setDefaultTimeout(6500);
    const page=await context.newPage();
    const pilot=await openPilot(page,context);
    await pilot.locator('#otPilotPrint').click();
    const auth=pilot.locator('dialog');
    await auth.getByLabel('Current ORL password').fill('synthetic-password');
    await auth.getByRole('checkbox').check();
    const [tab]=await Promise.all([context.waitForEvent('page'),auth.getByRole('button',{name:'Authorize & Print'}).click()]);
    await tab.locator('#printOtPage:not(:disabled)').waitFor();
    assert.equal(await tab.evaluate(()=>window.printInvocations||0),0);
    await tab.getByRole('button',{name:'Print A4 Landscape'}).click();
    assert.equal(await tab.evaluate(()=>window.printInvocations),1);
    await checkPrintColumns(tab);
    await tab.emulateMedia({media:'print'});
    const paper=tab.locator('.ot-pilot-paper');
    await paper.waitFor();
    assert.equal(await paper.locator('tbody tr').count(),6);
    assert.match(await paper.innerText(),/Synthetic Patient/);
    assert.ok((await paper.boundingBox()).height>100);
    await tab.emulateMedia({media:'screen'});
    assert.equal(await paper.isVisible(),false);
    await tab.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
    assert.equal(await tab.locator('[data-ot-print-ic]').count(),0);
  }finally{await browser.close()}
});