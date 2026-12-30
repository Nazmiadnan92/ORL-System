import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

test('popup dismiss protection and Quick Patient Search use the existing session and masked results',async()=>{
 const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'..','node_modules','playwright','index.mjs')));
 const browser=await chromium.launch({executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.setContent('<button id="quickSearchButton" onclick="openQuickPatientSearch()">Search</button><div id="modal" class="modal" hidden><div class="dialog" tabindex="-1"><button class="close" onclick="closeModal()">×</button><div id="modalBody"></div></div></div><div id="toast"></div>');
  for(const file of ['styles.css','schedule.css','mobile.css'])await page.addStyleTag({content:await readFile(new URL('../../docs/'+file,import.meta.url),'utf8')});
  await page.evaluate(()=>{
   window.$=s=>document.querySelector(s);window.token='synthetic';window.user={role:'STAFF'};
   window.esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
   window.patientNameCase=window.clinicalUpper=window.formatSystemDate=v=>v||'';
   window.maskPatientIc=()=> '900101-**-****';window.patientMrnText=r=>r.mrn;window.externalPatientBadge=()=>'';window.unassignedSlotLabel=()=>'';
   Object.defineProperty(window,'status',{value:v=>esc(v),configurable:true});
   window.calls=[];window.jumpToRequest=(date,id)=>calls.push({date,id});
   window.rpc=async(name,args)=>{calls.push({name,args});return [{id:'synthetic-id',patient_name:'Synthetic patient',mrn:'AS0000001',patient_ic:'900101-01-2345',surgery:'Synthetic procedure',diagnosis:'Synthetic diagnosis',ot_date:'2027-01-20',slot_type:'SPECIAL',slot_number:2,status:'SCHEDULED'}]};
  });
  const app=await readFile(new URL('../../docs/app.js',import.meta.url),'utf8');
  await page.addScriptTag({content:app.slice(app.indexOf('function managementSearch('),app.indexOf('function head('))});
  await page.addScriptTag({content:app.slice(app.indexOf('function caseStatusLabel('),app.indexOf('function requestedOtDateLabel('))});
  await page.addScriptTag({content:app.slice(app.indexOf('let toastTimer;'),app.indexOf('\nfunction head('))});
  await page.evaluate(()=>{
   $('#modal').addEventListener('click',guardModalClose,true);
   $('#modal').addEventListener('input',markModalDirty);$('#modal').addEventListener('change',markModalDirty);
   modal('<input id="patientDraft"><button onclick="closeModal()">Cancel</button>');
  });
  await page.locator('#patientDraft').fill('Synthetic draft');
  await page.locator('#modal').click({position:{x:2,y:2}});
  assert.equal(await page.locator('#patientDraft').inputValue(),'Synthetic draft');
  await page.locator('#modal .close').click();
  await page.getByRole('button',{name:'Continue Editing'}).click();
  assert.equal(await page.locator('#patientDraft').inputValue(),'Synthetic draft');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('button',{name:'Discard Changes'}).click();
  assert.equal(await page.locator('#modal').isVisible(),false);
  await page.evaluate(()=>modal('<input id="cleanDraft">'));
  await page.locator('#modal .close').click();
  assert.equal(await page.locator('#modal').isVisible(),false);
  await page.evaluate(()=>modal('<form id="editSlotForm"><select name="action"><option value="CONFIRM">Confirm</option><option value="CANCEL">Cancel</option></select><div class="field"><textarea name="remark"></textarea></div></form>'));
  await page.locator('[name="action"]').selectOption('CANCEL');
  assert.equal(await page.locator('#cancelReasonField').isVisible(),true);
  assert.equal(await page.locator('[name="cancel_reason"]').evaluate(input=>input.required),true);
  await page.locator('[name="action"]').selectOption('CONFIRM');
  assert.equal(await page.locator('#cancelReasonField').isHidden(),true);
  await page.locator('[name="remark"]').fill('Synthetic draft');
  await page.evaluate(()=>modal('<h2>New popup</h2>'));
  await page.locator('#modal .close').click();
  assert.equal(await page.locator('#modal').isHidden(),true);
  await page.evaluate(()=>toast('Patient cancelled; record retained.'));
  assert.match(await page.locator('#toast').textContent(),/Cancellation request sent for Admin\/Webmaster review/);
  await page.locator('#quickSearchButton').focus();
  await page.keyboard.press('Enter');
  for(const key of ['Tab','Tab','Tab','Shift+Tab','Shift+Tab','Shift+Tab']){
    await page.keyboard.press(key);
    assert.ok(await page.evaluate(()=>document.activeElement.closest('#modal')!==null));
  }
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'quickSearchButton');
  await page.evaluate(()=>modal('<input id="draft">'));
  await page.locator('#draft').fill('Keep my edits');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(()=>!!document.activeElement.closest('#modalDiscard')));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#draft').inputValue(),'Keep my edits');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Discard Changes'}).click();
  assert.equal(await page.locator('#modal').isHidden(),true);
  await page.locator('#quickSearchButton').click();
  await page.locator('#quickPatientSearch input').fill('AS0000001');
  await page.locator('#quickPatientSearch button.primary').click();
  await page.locator('.quick-patient-card').waitFor();
  assert.match(await page.locator('.quick-patient-card').innerText(),/Special Slot 2/);
  assert.doesNotMatch(await page.locator('.quick-patient-card').innerHTML(),/900101-01-2345/);
  await page.getByRole('button',{name:'View OT →'}).click();
  assert.deepEqual(await page.evaluate(()=>calls),[{name:'orl_find_patient_search',args:{p_session_token:'synthetic',p_search:'AS0000001'}},{date:'2027-01-20',id:'synthetic-id'}]);
  assert.equal(await page.locator('#modal').isVisible(),false);
 }finally{await browser.close()}
});
