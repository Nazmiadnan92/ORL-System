import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

test('Assistant provides role-specific guidance and existing search shortcuts', async () => {
  const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try {
    const page=await browser.newPage({viewport:{width:320,height:700}});
    const origin='https://assistant-ui.invalid';
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),name=url.pathname.slice(1)||'index.html';
      if(url.origin!==origin)return route.abort();
      if(name==='config.js')return route.fulfill({contentType:'text/javascript',body:'window.ORL_CONFIG={supabaseUrl:location.origin,supabaseAnonKey:"synthetic"}'});
      if(name==='rest/v1/rpc/orl_maintenance_status')return route.fulfill({json:{enabled:false,message:'',revision:1,expected_end:null}});
      if(!/^(?:[a-z0-9-]+\.(?:css|html|js|mjs)|assets\/[a-z0-9-]+\.png)$/.test(name))return route.abort();
      const type={css:'text/css',html:'text/html',js:'text/javascript',mjs:'text/javascript',png:'image/png'}[name.split('.').at(-1)];
      return route.fulfill({contentType:type,body:await readFile(new URL('../../docs/'+name,import.meta.url))});
    });
    await page.goto(origin+'/');
    await page.waitForFunction(()=>window.orlMaintenance?.state()?.enabled===false);
    const launcher=page.getByRole('button',{name:'ORL Assistant'});
    assert.equal(await launcher.isHidden(),true);
    for(const role of ['STAFF','ADMIN','WEBMASTER']) {
      await page.evaluate(role=>{token='synthetic';user={role};$('#app').hidden=false;$('#login').hidden=true;$('#role').textContent=role;},role);
      await launcher.waitFor();
      assert.equal(await launcher.isVisible(),true);
      if(role!=='WEBMASTER'){
        await launcher.click();
        const panel=page.locator('#assistantPanel');
        await panel.getByRole('button',{name:'English',exact:true}).click();
        assert.match(await panel.locator('.assistant-subtitle').innerText(),new RegExp(role,'i'));
        assert.equal(await panel.getByRole('button',{name:'Database tools',exact:true}).count(),0);
        assert.equal(await panel.getByRole('button',{name:'Undo Done',exact:true}).count(),0);
        assert.equal(await panel.getByRole('button',{name:'Print OT List',exact:true}).count(),role==='ADMIN'?1:0,await panel.locator('.assistant-shortcuts').evaluate(el=>JSON.stringify({hidden:el.hidden,buttons:[...el.querySelectorAll('button')].map(b=>[b.textContent,b.hidden])})));
        await panel.getByRole('button',{name:'Postpone OT',exact:true}).click();
        assert.match(await panel.locator('.assistant-answer').innerText(),role==='STAFF'?/Change OT Date[\s\S]*Move Later \(Postpone\)[\s\S]*Main slot[\s\S]*approval/:/Move Later \(Postpone\)/);
        const query=panel.getByRole('textbox',{name:'Ask ORL Assistant'});
        await query.fill('Request Slot In');await query.press('Enter');
        assert.match(await panel.locator('.assistant-answer').innerText(),role==='STAFF'?/Submit Slot In Request[\s\S]*no reserved slot/:/Assign OT Slot[\s\S]*another suitable date/);
        assert.equal(await panel.getByRole('button',{name:role==='STAFF'?'Open OT Schedule':'Open Request Management'}).isVisible(),true);
        await query.fill('Request OT Date');await query.press('Enter');
        assert.equal(await panel.locator('.assistant-answer h3').innerText(),'Request Slot In');
        if(role==='STAFF'){
          for(const [question,direction] of [['reschedule OT',/Move Later \(Postpone\)[\s\S]*Move Earlier \(Fast Track\)/],['fast track OT',/Move Earlier \(Fast Track\)/]]){
            await query.fill(question);await query.press('Enter');
            const reply=await panel.locator('.assistant-answer').innerText();
            assert.match(reply,/booked by other Staff/);assert.match(reply,direction);
            assert.equal(await panel.getByRole('button',{name:'Open OT Schedule'}).isVisible(),true);
            assert.doesNotMatch(reply,/My Requests/);
          }
          for(const [question,expected] of [['postpone my request',/Move Later \(Postpone\)/],['edit patient in my requests',/View OT[\s\S]*Edit/],['cancel my request',/Request Cancel/],['book from OT Schedule',/Request OT Slot/]]){
            await query.fill(question);await query.press('Enter');
            assert.match(await panel.locator('.assistant-answer').innerText(),expected);
            assert.equal(await panel.getByRole('button',{name:'Open OT Schedule'}).isVisible(),true);
          }
          await query.fill('request status');await query.press('Enter');
          assert.equal(await panel.getByRole('button',{name:'Open Quick Patient Search'}).isVisible(),true);
          await query.fill('my requests');await query.press('Enter');
          assert.match(await panel.locator('.assistant-answer').innerText(),/bookings you created/);
          assert.match(await panel.locator('.assistant-answer').innerText(),/OT Schedule → View OT/);
          assert.equal(await panel.getByRole('button',{name:'Open My Requests'}).isVisible(),true);
          await panel.getByRole('button',{name:'Change language'}).click();
          await panel.getByRole('button',{name:'Bahasa Melayu',exact:true}).click();
          await panel.getByRole('button',{name:'Mohon tarikh OT (Request Slot In)',exact:true}).click();
          assert.match(await panel.locator('.assistant-answer').innerText(),/slot Main penuh[\s\S]*Submit Slot In Request[\s\S]*belum menempah sebarang slot/);
          await panel.getByRole('button',{name:'Lihat pintasan'}).click();
          await panel.getByRole('button',{name:'Tukar tarikh OT',exact:true}).click();
          assert.match(await panel.locator('.assistant-answer').innerText(),/staf lain[\s\S]*Change OT Date[\s\S]*slot Main[\s\S]*kelulusan/);
          await panel.getByRole('button',{name:'Buka OT Schedule'}).click();
          assert.equal(await page.locator('#nearestAvailableBtn').isVisible(),true);
          await launcher.click();
          await panel.getByRole('button',{name:'Tukar bahasa'}).click();
          await panel.getByRole('button',{name:'English',exact:true}).click();
        }
        if(role==='ADMIN'){
          await query.fill('cancel OT case');await query.press('Enter');
          assert.equal(await panel.getByRole('button',{name:'Open OT Schedule'}).isVisible(),true);
          await query.fill('cancellation history');await query.press('Enter');
          assert.equal(await panel.getByRole('button',{name:'Open Cancel Management'}).isVisible(),true);
        }
        for(const question of ['database','undo done','clear management',...(role==='STAFF'?['request management','print OT list','reassign slot','user management']:[])]){
          await query.fill(question);await query.press('Enter');
          assert.match(await panel.locator('.assistant-answer').innerText(),/requires a different role/);
          assert.equal(await panel.locator('.assistant-answer button').count(),0);
        }
      }
    }
    await launcher.click();
    const panel=page.locator('#assistantPanel');
    assert.equal(await panel.isVisible(),true);
    const bounds=await panel.boundingBox();
    assert.ok(bounds.x>=0&&bounds.x+bounds.width<=320&&bounds.y>=0&&bounds.y+bounds.height<=700);
    assert.equal(await panel.locator('.assistant-form').isHidden(),true);
    await panel.getByRole('button',{name:'Bahasa Melayu',exact:true}).click();
    await panel.getByRole('button',{name:'Tempah OT',exact:true}).click();
    assert.match(await panel.locator('.assistant-answer').innerText(),/Buka Submit Request/);
    assert.equal(await panel.locator('.assistant-steps li').count(),5);
    assert.equal(await panel.locator('.assistant-steps li strong').first().innerText(),'Submit Request');
    const malayAsk=page.getByRole('textbox',{name:'Tanya ORL Assistant'});
    await malayAsk.fill('How to book OT?');
    await panel.getByRole('button',{name:'Tanya',exact:true}).click();
    assert.match(await panel.locator('.assistant-answer').innerText(),/Buka Submit Request/);
    await page.setViewportSize({width:320,height:390});
    await malayAsk.fill('Macam mana nak booking OT?');
    await malayAsk.press('Enter');
    const visibleReply=await panel.locator('.assistant-steps li').first().evaluate(el=>{
      const reply=el.getBoundingClientRect(),body=el.closest('.assistant-body').getBoundingClientRect();
      return reply.top>=body.top&&reply.bottom<=body.bottom+1&&reply.bottom<=innerHeight;
    });
    assert.equal(visibleReply,true,'Answer should be visible immediately on a short mobile screen');
    assert.equal(await panel.getByRole('button',{name:'Lihat pintasan'}).isVisible(),true);
    await page.setViewportSize({width:320,height:700});
    await panel.getByRole('button',{name:'Tukar bahasa'}).click();
    await panel.getByRole('button',{name:'English',exact:true}).click();
    const ask=page.getByRole('textbox',{name:'Ask ORL Assistant'});
    for (const [question, expected] of [
      ['rescheduled OT slot', /Move Later \(Postpone\)[\s\S]*Move Earlier \(Fast Track\)/],
      ['Macam mana nak postpone OT?', /Move Later \(Postpone\)/],
      ['Fast track patient', /Move Earlier \(Fast Track\)/],
      ['Reassign OT slot', /same day/],
      ['Postponed Management', /Postpone History/]
    ]) {
      await ask.fill(question);
      await panel.getByRole('button',{name:'Ask',exact:true}).click();
      assert.match(await panel.locator('.assistant-answer').innerText(),expected);
      assert.ok(await panel.locator('.assistant-steps li').count()>=3);
    }
    await panel.getByRole('button',{name:'Show shortcuts'}).click();
    for (const label of ['Reschedule OT','Postpone OT','Fast Track OT','Reassign Slot','Postponed Management']) {
      await panel.getByRole('button',{name:label,exact:true}).waitFor();
    }
    await panel.getByRole('button',{name:'Book OT',exact:true}).click();
    assert.match(await panel.locator('.assistant-answer').innerText(),/Open Submit Request/);
    await panel.getByRole('button',{name:'Open Submit Request'}).click();
    assert.equal(await page.locator('#requestForm').isVisible(),true);
    await launcher.click();
    await panel.getByRole('button',{name:'Find patient',exact:true}).click();
    await panel.getByRole('button',{name:'Open Quick Patient Search'}).click();
    assert.equal(await page.locator('#quickPatientSearch').isVisible(),true);
    assert.equal(await launcher.isHidden(),true);
    await page.evaluate(()=>closeModal());
    await launcher.waitFor();
    await launcher.click();
    await ask.fill('<img src=x onerror=alert(1)>');
    await panel.getByRole('button',{name:'Ask',exact:true}).click();
    assert.match(await panel.locator('.assistant-answer').innerText(),/I can help/);
    assert.equal(await panel.locator('img').count(),0);
    await page.evaluate(()=>{user={role:'ADMIN'};$('#role').textContent='ADMIN';});
    await panel.waitFor({state:'hidden'});
    assert.equal(await launcher.isVisible(),true);
    assert.equal(await panel.locator('.assistant-answer').innerText(),'');

    // Synthetic content, no data requests. Exercise the real page scroll and focus.
    await page.evaluate(()=>{document.querySelector('#content').style.minHeight='3000px';});
    for(const [width,mode] of [[320,'reduce'],[820,'no-preference'],[1366,'no-preference']]){
      await page.setViewportSize({width,height:700});
      await page.emulateMedia({reducedMotion:mode});
      await page.evaluate(()=>document.activeElement.blur());
      await page.evaluate(()=>scrollBy(0,100));
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('#orlAssistant')).pointerEvents==='none');
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('#orlAssistant')).opacity==='0');
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('#orlAssistant')).opacity==='1');
      await launcher.focus();
      await page.evaluate(()=>scrollBy(0,100));
      await page.waitForTimeout(60);
      assert.equal(await launcher.evaluate(el=>getComputedStyle(el.parentElement).pointerEvents),'auto');
      await launcher.press('Enter');
      await page.evaluate(()=>{document.activeElement.blur();scrollBy(0,100)});
      await page.waitForTimeout(60);
      assert.equal(await launcher.getAttribute('aria-expanded'),'true');
      assert.equal(await launcher.evaluate(el=>getComputedStyle(el.parentElement).pointerEvents),'auto');
      await panel.getByRole('button',{name:'Close assistant'}).click();
    }
  } finally { await browser.close(); }
});
