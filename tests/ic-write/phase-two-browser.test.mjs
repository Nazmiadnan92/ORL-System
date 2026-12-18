import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

test('sticky headers, shared loading indicators, accessible motion and friendly errors',async()=>{
 const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'..','node_modules','playwright','index.mjs')));
 const browser=await chromium.launch({executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  const rows=Array.from({length:60},(_,i)=>'<tr><td>Record '+i+'</td></tr>').join('');
  const slots=Array.from({length:25},()=>'<div class="slot-detail slot-row"><div class="slot-cell">Synthetic patient</div></div>').join('');
  await page.setContent('<section id="app"><main><header>OT Schedule<div id="appLoading" hidden role="status"><span>Loading…</span></div></header><div id="content"><article class="session-card open"><div class="slot-grid"><div class="slot-list-head"><span>Patient</span></div>'+slots+'</div></article><div class="table-wrap"><table><thead><tr><th>Patient</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></main></section><div id="modal" class="modal" hidden><div class="dialog"></div></div>');
  for(const file of ['styles.css','schedule.css','mobile.css','ui-polish.css'])await page.addStyleTag({content:await readFile(new URL('../../docs/'+file,import.meta.url),'utf8')});
  await page.addScriptTag({content:await readFile(new URL('../../docs/ui-feedback.js',import.meta.url),'utf8')});
  await page.evaluate(()=>scrollTo(0,200));
  assert.ok(Math.abs(await page.locator('.slot-list-head').evaluate(el=>el.getBoundingClientRect().top)-62)<=1);
  await page.locator('.table-wrap').scrollIntoViewIfNeeded();
  await page.locator('.table-wrap').evaluate(el=>el.scrollTop=240);
  assert.ok(await page.locator('.table-wrap').evaluate(el=>Math.abs(el.querySelector('th').getBoundingClientRect().top-el.getBoundingClientRect().top)<=2));
  await page.setViewportSize({width:1024,height:800});
  await page.locator('.slot-grid').scrollIntoViewIfNeeded();
  await page.locator('.slot-grid').evaluate(el=>el.scrollTop=200);
  assert.ok(await page.locator('.slot-grid').evaluate(el=>Math.abs(el.querySelector('.slot-list-head').getBoundingClientRect().top-el.getBoundingClientRect().top)<=2));
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.locator('.slot-list-head').isVisible(),false);
  await page.evaluate(()=>{window.doneOne=orlUi.begin();window.doneTwo=orlUi.begin()});
  await page.locator('#appLoading').waitFor({state:'visible'});
  await page.evaluate(()=>doneOne());
  assert.equal(await page.locator('#appLoading').isVisible(),true);
  assert.equal(await page.locator('#appLoading').evaluate(el=>getComputedStyle(el,'::after').animationName),'none');
  await page.evaluate(()=>doneTwo());
  assert.equal(await page.locator('#appLoading').isVisible(),false);
  await page.evaluate(()=>{const done=orlUi.begin();done()});
  await page.waitForTimeout(250);
  assert.equal(await page.locator('#appLoading').isVisible(),false);
  assert.match(await page.evaluate(()=>orlUi.message('Failed to fetch')),/Connection interrupted/);
  assert.doesNotMatch(await page.evaluate(()=>orlUi.message('Could not find the function in the schema cache')),/schema cache/);
  assert.equal(await page.evaluate(()=>orlUi.message('The selected OT patient has changed. Refresh the schedule and select again.')),'The selected OT patient has changed. Refresh the schedule and select again.');
 }finally{await browser.close()}
});

test('mobile popup stays within the viewport throughout animation and closes without retaining form content',async()=>{
 const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'..','node_modules','playwright','index.mjs')));
 const browser=await chromium.launch({executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'no-preference'});
  await page.setContent('<main id="app"><button id="underneath">Open form</button></main><div id="modal" class="modal" hidden><div class="dialog"><button class="close" onclick="closeModal()">×</button><div id="modalBody"></div></div></div>');
  for(const file of ['styles.css','schedule.css','mobile.css','ot-list-pilot.css','ui-polish.css'])await page.addStyleTag({content:await readFile(new URL('../../docs/'+file,import.meta.url),'utf8')});
  const app=await readFile(new URL('../../docs/app.js',import.meta.url),'utf8');
  await page.evaluate(()=>{window.$=s=>document.querySelector(s);window.user={role:'ADMIN'}});
  await page.addScriptTag({content:app.slice(app.indexOf('let modalDirty='),app.indexOf('\nfunction head('))});
  const dialog=page.locator('#modal > .dialog');
  for(const viewport of [{width:390,height:844},{width:320,height:568},{width:740,height:390}]){
   await page.setViewportSize(viewport);
   const frames=await page.evaluate(()=>{
    modal('<h2>Synthetic patient form</h2>'+Array.from({length:18},(_,i)=>`<div class="field"><label>Field ${i}<input></label></div>`).join('')+'<button id="save">Save</button>');
    const el=$('#modal > .dialog'),animation=el.getAnimations()[0];
    animation.pause();
    const duration=animation.effect.getTiming().duration;
    const frames=[0,duration/2,duration].map(time=>{
     animation.currentTime=time;
     const rect=el.getBoundingClientRect();
     return {top:rect.top,bottom:rect.bottom,left:rect.left,right:rect.right,transform:getComputedStyle(el).transform};
    });
    animation.finish();return frames;
   });
   for(const frame of frames){
    assert.ok(frame.top>=-1&&frame.left>=-1&&frame.bottom<=viewport.height+1&&frame.right<=viewport.width+1,JSON.stringify(frame));
    assert.equal(frame.transform,'none');
   }
   await page.locator('#save').scrollIntoViewIfNeeded();
   assert.ok(await dialog.evaluate(el=>el.scrollTop>0));
   await page.waitForFunction(()=>getComputedStyle(document.body,'::before').opacity==='1');
   const startingOpacity=await page.evaluate(()=>{closeModal();return Number(getComputedStyle(document.body,'::before').opacity)});
   assert.ok(startingOpacity>0);
   assert.equal(await page.locator('#modal').isHidden(),true);
   assert.equal(await page.locator('#modalBody').innerHTML(),'');
   assert.equal(await page.evaluate(()=>getComputedStyle(document.body,'::before').pointerEvents),'none');
   await page.locator('#underneath').click();
   await page.waitForFunction(()=>getComputedStyle(document.body,'::before').opacity==='0');
  }
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>modal('<div class="ot-pilot"><h2>OT List</h2></div>'));
  assert.equal(await dialog.evaluate(el=>Math.round(el.getBoundingClientRect().height)),844);
  await page.evaluate(()=>closeModal());
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>modal('<h2>Reduced motion</h2>'));
  assert.equal(await dialog.evaluate(el=>getComputedStyle(el).animationName),'none');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body,'::before').transitionDuration),'0s');
  await page.evaluate(()=>closeModal());
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body,'::before').opacity),'0');
 }finally{await browser.close()}
});
