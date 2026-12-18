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
