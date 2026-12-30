import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {previewBackupVersion} from '../../docs/ic-client.mjs';

test('Staff PIN recovery requests and same-tab approval use the expected flows',async()=>{
 const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'..','node_modules','playwright','index.mjs')));
 const browser=await chromium.launch({executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route('https://qa.invalid/',route=>route.fulfill({contentType:'text/html',body:'<html></html>'}));
  await page.goto('https://qa.invalid/');
  await page.setContent('<input id="username" value="fixture"><input id="password"><div id="loginMessage"></div><div id="modalBody"></div><div id="pinResetRequests"></div>');
  await page.evaluate(()=>{
   window.$=s=>document.querySelector(s);window.esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;');
   window.token='';window.user={role:'ADMIN'};window.confirm=()=>true;
   window.calls=[];window.modal=s=>$('#modalBody').innerHTML=s;window.closeModal=()=>$('#modalBody').textContent='';
   window.toast=()=>{};window.refreshNotifications=()=>{};
   window.state='PENDING';
   window.legacyRpc=async(name,args)=>{calls.push({name,args});return name==='orl_pin_reset_status'?window.state:true};
   window.rpc=async(name,args)=>{
    calls.push({name,args});
    if(name==='orl_pin_reset_list')return [{id:'fixture-request',username:'fixture',display_name:'Synthetic Staff',requested_at:'2026-12-18T09:00:00Z'}];
    return {action:'APPROVE'};
   };
  });
  await page.addScriptTag({content:await readFile(new URL('../../docs/pin-auth.js',import.meta.url),'utf8')});
  await page.evaluate(()=>openPinRecovery());
  await page.getByRole('button',{name:'Request PIN Reset'}).click();
  await page.getByText(/Waiting for Admin/).waitFor();
  assert.equal(await page.locator('[name="pin"],[name="code"]').count(),0);
  await page.evaluate(()=>{closeModal();openPinRecovery()});
  await page.getByText(/Waiting for Admin/).waitFor();
  await page.evaluate(()=>window.state='APPROVED');
  await page.getByRole('button',{name:'Check Status'}).click();
  await page.locator('[name="pin"]').fill('246813');
  await page.locator('[name="confirm"]').fill('246812');
  await page.getByRole('button',{name:'Reset PIN',exact:true}).click();
  assert.match(await page.locator('#pinRedeemResult').textContent(),/confirmation/);
  await page.locator('[name="confirm"]').fill('246813');
  await page.getByRole('button',{name:'Reset PIN',exact:true}).click();
  assert.match(await page.locator('#loginMessage').textContent(),/PIN updated/);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('orl_staff_recovery')),null);
  const requests=await page.evaluate(()=>window.calls);
  assert.deepEqual(requests.map(c=>c.name),['orl_begin_pin_reset','orl_pin_reset_status','orl_pin_reset_status','orl_pin_reset_status','orl_finish_pin_reset']);
  assert.match(requests[0].args.p_browser,/^[0-9a-f]{64}$/);
  assert.ok(requests.every(c=>c.args.p_browser===requests[0].args.p_browser));
  await page.evaluate(async()=>{window.token='synthetic';await loadPinResetRequests()});
  await page.getByRole('button',{name:'Approve Reset'}).click();
  assert.equal(await page.locator('.pin-reset-code').count(),0);
  assert.deepEqual(await page.evaluate(()=>window.calls.slice(-3).map(c=>c.name)),['orl_pin_reset_list','orl_review_pin_reset','orl_pin_reset_list']);
 }finally{await browser.close()}
});

test('extended application backup preview accepts old files and requires all new sections together',()=>{
 const base={format:'ORLOMS_BACKUP',version:3,identity_format:'ORL_IC_ENCRYPTED_V1',plaintext_removed:true,
 creation_receipt_format:'ORL_CREATE_RECEIPTS_V1',creation_receipts:[],identities:[],requests:[],users:[],settings:[],holidays:[],ot_sessions:[],ot_slots:[],audit_log:[]};
 assert.equal(previewBackupVersion(base).canRestore,true);
 const ext={...base,operational_format:'ORL_OPERATIONS_V1',operational_generation:crypto.randomUUID(),ot_list_drafts:[{}],clear_history:[{}],booking_moves:[{}]};
 const checked=previewBackupVersion(ext);
 assert.deepEqual([checked.otLists,checked.clearHistory,checked.bookingMoves],[1,1,1]);
 const missing={...ext};delete missing.clear_history;
 assert.throws(()=>previewBackupVersion(missing),/Incomplete operational backup/);
});

test('User Management cards and PIN reset actions fit narrow phone screens',async()=>{
 const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'..','node_modules','playwright','index.mjs')));
 const browser=await chromium.launch({executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:320,height:640}});
  await page.setContent('<section id="app"><main><div id="content"></div></main></section>');
  const index=await readFile(new URL('../../docs/index.html',import.meta.url),'utf8');
  for(const [,file] of index.matchAll(/<link rel="stylesheet" href="([^"?]+)(?:\?[^" ]+)?">/g))await page.addStyleTag({content:await readFile(new URL('../../docs/'+file,import.meta.url),'utf8')});
  await page.evaluate(()=>{
   window.$=s=>document.querySelector(s);window.esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;');
   window.token='synthetic';window.user={role:'WEBMASTER',user_id:'wm'};
   window.userForm=id=>window.edited=id;window.deleteUser=id=>window.deleted=id;
   const accounts=[{id:'wm',display_name:'Synthetic Webmaster',username:'wm',role:'WEBMASTER',is_active:true},
    {id:'admin',display_name:'Synthetic Administrator',username:'admin',role:'ADMIN',is_active:true,must_change_password:true},
    {id:'staff',display_name:'Synthetic Staff Member With A Long Name',username:'synthetic_staff_'+'x'.repeat(42),role:'STAFF',is_active:true,staff_pin_enabled:true}];
   window.rpc=async name=>name==='orl_list_users'?accounts:[{id:'reset',display_name:accounts[2].display_name,username:accounts[2].username,requested_at:'2026-12-18T09:00:00Z'}];
  });
  await page.addScriptTag({content:await readFile(new URL('../../docs/pin-auth.js',import.meta.url),'utf8')});
  const app=await readFile(new URL('../../docs/app.js',import.meta.url),'utf8');
  await page.addScriptTag({content:app.slice(app.indexOf('function managementSearch('),app.indexOf('function head('))});
  await page.addScriptTag({content:app.split(/\r?\n/).filter(line=>line.startsWith('function head(')||line.startsWith('function userRoleSection(')).join('\n')});
  await page.addScriptTag({content:app.slice(app.indexOf('async function users('),app.indexOf('function userRoleSection('))});
  for(const role of ['WEBMASTER','ADMIN']){
   await page.evaluate(async role=>{user.role=role;await users();document.querySelectorAll('.user-role-section td[data-label="Actions"]').forEach(cell=>cell.dataset.label='')},role);
   await page.getByRole('button',{name:'Approve Reset'}).waitFor();
   for(const width of [320,390,740]){
    await page.setViewportSize({width,height:844});
    const overflow=await page.evaluate(()=>[...document.querySelectorAll('.user-role-section,.user-role-section table,.user-role-section td,.user-role-section button,#pinResetRequests button')].flatMap(el=>{
     const rect=el.getBoundingClientRect();return rect.left>=-1&&rect.right<=innerWidth+1?[]:[{tag:el.tagName,label:el.dataset.label||el.className,left:rect.left,right:rect.right}];
    }));
    assert.deepEqual(overflow,[],`${role} at ${width}px`);
    assert.equal(await page.locator('.user-role-section table').first().evaluate(el=>getComputedStyle(el).minWidth),'0px');
    assert.equal(await page.locator('td[data-label="Username"]').count(),3);
    assert.equal(await page.getByRole('button',{name:'Delete'}).count(),role==='WEBMASTER'?2:0);
    if(role==='WEBMASTER'&&width>=360){
     const valid=await page.locator('.user-role-section tbody tr:has(.user-account-actions button ~ button)').evaluateAll(rows=>rows.every(row=>{
      const [edit,del]=[...row.querySelectorAll('.user-account-actions button')].map(button=>button.getBoundingClientRect());
      const card=row.getBoundingClientRect();
      return edit.left>card.left+card.width/2&&Math.abs(edit.left-del.left)<1&&Math.abs(edit.width-del.width)<1&&del.top>=edit.bottom;
     }));
     assert.equal(valid,true,`User actions at ${width}px`);
    }
   }
   await page.getByRole('button',{name:'Edit',exact:true}).last().click();
   assert.equal(await page.evaluate(()=>edited),'staff');
  }
  await page.setViewportSize({width:1280,height:900});
  assert.equal(await page.locator('.user-role-section table').first().evaluate(el=>getComputedStyle(el).minWidth),'620px');
 }finally{await browser.close()}
});
