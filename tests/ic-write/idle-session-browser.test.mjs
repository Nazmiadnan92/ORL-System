import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

test('idle warning fits mobile and preserves the unfinished form after Stay Signed In',async()=>{
  const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:320,height:600}});
    await page.clock.install({time:new Date('2026-12-21T09:00:00+08:00')});
    await page.setContent('<main><form><label>Diagnosis <input value="Synthetic unfinished entry"></label></form></main>');
    for(const file of ['styles.css','idle-session.css'])await page.addStyleTag({content:await readFile(new URL('../../docs/'+file,import.meta.url),'utf8')});
    await page.addScriptTag({content:await readFile(new URL('../../docs/idle-session.js',import.meta.url),'utf8')});
    await page.evaluate(()=>{
      window.actor={token:'synthetic',role:'WEBMASTER'};window.calls=[];window.expired=false;let serverDeadline=Date.now()+65000;
      window.controller=OrlIdleSession.attach({getSession:()=>actor,call:async(owner,touch)=>{calls.push(touch);if(Date.now()>=serverDeadline)return {active:false};if(touch)serverDeadline=Date.now()+300000;return {active:true,remaining_ms:serverDeadline-Date.now()}},expire:()=>{expired=true;actor=null}});
      document.querySelector('input').focus();controller.start();
    });
    await page.clock.fastForward(6000);
    const dialog=page.getByRole('alertdialog');await dialog.waitFor();
    const rect=await dialog.boundingBox();assert.ok(rect.x>=0&&rect.x+rect.width<=320&&rect.y>=0&&rect.y+rect.height<=600);
    await page.getByRole('button',{name:'Stay Signed In'}).click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(await page.locator('input').inputValue(),'Synthetic unfinished entry');
    assert.equal(await page.locator('input').evaluate(el=>el===document.activeElement),true);
    assert.deepEqual(await page.evaluate(()=>calls),[false,true]);
    await page.clock.fastForward(300001);
    assert.equal(await page.evaluate(()=>expired),true);
  }finally{await browser.close()}
});
