import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

test('Management lists render readable mobile cards with reachable actions and retain desktop tables',async()=>{
  const {chromium}=await import(pathToFileURL(resolve(dirname(process.execPath),'../node_modules/playwright/index.mjs')));
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:320,height:844}});
    const origin='https://management-ui.invalid';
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
    assert.equal(await page.evaluate(()=>typeof generateLegacyOtList==='function'&&typeof window.generateOtList==='function'&&window.generateOtList!==generateLegacyOtList),true);
    await page.evaluate(()=>{
      token='synthetic-session';user={role:'WEBMASTER',user_id:'synthetic-wm'};holidayViewYear=2026;
      $('#login').hidden=true;$('#app').hidden=false;
      const long='Synthetic clinical detail '.repeat(12)+'longword'.repeat(12);
      const record={id:'11111111-1111-4111-8111-111111111111',request_number:'SYNTHETIC-01',patient_name:'Synthetic Patient With A Long Name',mrn:'TEST-'+ 'm'.repeat(40),patient_ic:'900101-**-****',surgery:long,diagnosis:long,doctor:'Dr Synthetic',sub_specialty:'Head & Neck',status:'CONFIRMED',created_at:'2026-12-18T01:00:00Z',ot_date:'2027-01-20',assigned_slot_id:'22222222-2222-4222-8222-222222222222',slot_type:'SPECIAL',slot_number:3,postpone_count:2,first_postponed:'2026-12-12T03:00:00Z',last_postponed:'2026-12-16T03:00:00Z',history:[{from:'Main Slot 1',to:'Special Slot 3',reason:long}],_ic_generation:'generation'};
      const requests={
        orl_get_requests:[record],orl_get_postponed:[{...record,surgery:'TAR',diagnosis:'MODERATE OSA, RECURRENT TONSILLITIS'}],orl_get_ot_hold_requests:[{...record,ot_hold_reason:long,ot_hold_at:record.created_at}],
        orl_get_deletions:[{...record,status:'SCHEDULED',deletion_status:'PENDING',requested_by:'Synthetic Staff',reason:long,requested_at:record.created_at}],
        orl_booking_move_list:[{...record,from_date:record.ot_date,target_date:'2027-02-01',reason:long,action:'POSTPONE',status:'PENDING'}],
        orl_list_holidays:[{id:'holiday',holiday_date:'2026-12-25',title:'Synthetic Holiday',description:long}],
        orl_db_overview:{patients:1,requests:1,active_slots:1,cancelled:1,postponed:1,users:1,audit:1,database_bytes:1000},
        orl_db_find_patient:[record],orl_db_cancelled:[record],orl_db_duplicates:[{match_type:'MRN',match_value:record.mrn,record_count:2,records:[record,{...record,id:'other'}]}],
        orl_db_clear_history:{generation:'generation',items:[{...record,cleared_at:record.created_at,cleared_by:'Synthetic Admin',can_restore:true}]},
        orl_db_health:{status:'HEALTHY',scheduled_without_slot:0,slot_request_mismatch:0,available_with_patient:0,occupied_marked_available:0,reserved_nonconfirmed_request:0},
        orl_get_audit:[{action:'LOGIN',user_name:'Synthetic Webmaster',user_role:'WEBMASTER',details:long,occurred_at:record.created_at,record_id:'synthetic-record'}]
      };
      window.rpc=async name=>{
        if(!(name in requests))throw Error('Unexpected synthetic call: '+name);
        return structuredClone(requests[name]);
      };
    });
    async function assertCards(label,root='#content'){
      for(const width of [320,390,740]){
        await page.setViewportSize({width,height:844});
        const overflow=await page.locator(root).evaluate(el=>[...el.querySelectorAll('.mobile-records,.mobile-records table,.mobile-records td,.mobile-records button,.toolbar button,.toolbar input,.toolbar select,.db-tabs button,.booking-moves button,.db-panel button,.audit-technical')].filter(node=>node.getClientRects().length).flatMap(node=>{
          const rect=node.getBoundingClientRect();
          return rect.left>=-1&&rect.right<=innerWidth+1&&node.scrollWidth<=node.clientWidth+1?[]:[{tag:node.tagName,label:node.dataset.label||node.className,left:rect.left,right:rect.right,scroll:node.scrollWidth,client:node.clientWidth}];
        }));
        assert.deepEqual(overflow,[],`${label} at ${width}px`);
        const misplacedDetails=await page.locator(root).evaluate(el=>[...el.querySelectorAll('.mobile-records tbody tr')].flatMap(row=>{
          const footer=row.querySelector('.mobile-card-toggle');
          if(!footer?.getClientRects().length)return [];
          const rect=footer.getBoundingClientRect(),card=row.getBoundingClientRect();
          const cells=[...row.cells].filter(cell=>cell!==footer&&cell.getClientRects().length);
          const below=cells.every(cell=>cell.getBoundingClientRect().bottom<=rect.top+1);
          const fullWidth=rect.width>=card.width-30;
          return below&&fullWidth?[]:[{label:row.innerText.slice(0,60),below,fullWidth}];
        }));
        assert.deepEqual(misplacedDetails,[],`${label} details footer at ${width}px`);
        if(width>=360){
          const misaligned=await page.locator(root).evaluate(el=>[...el.querySelectorAll('.mobile-records tbody tr')].flatMap(row=>{
            const actions=row.querySelector('td[data-label="Actions"],td[data-label=""]:has(button ~ button)');
            const buttons=[...(actions?.querySelectorAll('button')||[])];
            if(buttons.length<2)return [];
            const bounds=buttons.map(button=>button.getBoundingClientRect());
            const card=row.getBoundingClientRect();
            const aligned=bounds.every((box,index)=>Math.abs(box.left-bounds[0].left)<1&&Math.abs(box.width-bounds[0].width)<1&&(!index||box.top>=bounds[index-1].bottom));
            const right=bounds[0].left>card.left+card.width/2;
            return aligned&&right?[]:[{label:row.innerText.slice(0,60),aligned,right}];
          }));
          assert.deepEqual(misaligned,[],`${label} right-side actions at ${width}px`);
        }
        const table=page.locator(`${root} .mobile-records table`).first();
        if(await table.count()){
          assert.equal(await table.locator('thead').isHidden(),true);
          assert.ok(await table.locator('td[data-label]').count()>0);
          assert.equal(await table.locator('tbody tr').first().evaluate(el=>getComputedStyle(el).display),'grid');
        }
      }
    }
    await page.evaluate(()=>go('management'));
    await page.getByRole('button',{name:'Confirm',exact:true}).waitFor();
    await assertCards('Request Management');
    for(const width of [801,820,950,951,1024,1100]){
      await page.setViewportSize({width,height:900});
      assert.ok(await page.locator('#rq').evaluate(input=>input.clientWidth>=240));
      assert.equal(await page.locator('#requestRows').evaluate(box=>box.scrollWidth<=box.clientWidth+1),true);
      assert.ok(await page.locator('aside').evaluate(el=>el.inert));
    }
    await page.locator('#menu').click();
    assert.ok(await page.locator('aside').evaluate(el=>!el.inert));
    await page.setViewportSize({width:1280,height:900});
    await page.waitForFunction(()=>!matchMedia('(max-width: 1100px)').matches&&!document.body.classList.contains('menu-open'));
    await page.setViewportSize({width:820,height:900});
    await page.waitForFunction(()=>document.querySelector('aside').inert);
    await page.setViewportSize({width:390,height:844});
    const requestCard=page.locator('#requestRows tbody tr').first();
    await requestCard.getByRole('button',{name:'View Details'}).click();
    assert.equal(await requestCard.getByRole('button',{name:'Hide Details'}).getAttribute('aria-expanded'),'true');
    await assertCards('Expanded Request Management');
    await requestCard.getByRole('button',{name:'Hide Details'}).click();
    await page.setViewportSize({width:1280,height:900});
    assert.equal(await page.locator('#requestRows thead').isVisible(),true);
    assert.equal(await page.locator('#requestRows tbody tr').first().evaluate(el=>getComputedStyle(el).display),'table-row');
    await page.evaluate(()=>go('postponed'));await page.getByRole('button',{name:'History',exact:true}).waitFor();
    await assertCards('Postponed Management');
    for(const width of [320,390,740]){
      await page.setViewportSize({width,height:844});
      const placement=await page.locator('#postponedRows tbody tr').first().evaluate(row=>{
        const rect=label=>row.querySelector(`td[data-label="${label}"]`).getBoundingClientRect();
        const name=rect('Patient'),count=rect('Times Postponed'),history=row.querySelector('td:nth-last-child(2)').getBoundingClientRect(),procedure=rect('Procedure');
        return count.left>=name.right&&Math.abs(count.top-name.top)<1&&Math.abs(history.left-count.left)<1&&history.top>=count.bottom&&procedure.top>=Math.max(name.bottom,history.bottom);
      });
      assert.equal(placement,true,`Postpone count and History beside patient at ${width}px`);
    }
    await page.setViewportSize({width:390,height:844});
    const pocket=page.locator('#postponedRows tbody tr').first();
    const collapsedHeight=await pocket.evaluate(el=>el.getBoundingClientRect().height);
    assert.ok(collapsedHeight<=420,`Collapsed pocket card height: ${collapsedHeight}px`);
    assert.equal(await pocket.locator('td[data-label="Doctor"]').isHidden(),true);
    assert.equal(await pocket.locator('td[data-label="Diagnosis"]').isVisible(),true);
    await pocket.getByRole('button',{name:'View Details'}).click();
    assert.equal(await pocket.locator('td[data-label="Doctor"]').isVisible(),true);
    assert.equal(await pocket.getByRole('button',{name:'Hide Details'}).getAttribute('aria-expanded'),'true');
    await assertCards('Expanded Postponed Management');
    await pocket.getByRole('button',{name:'Hide Details'}).click();
    assert.equal(await pocket.locator('td[data-label="Doctor"]').isHidden(),true);
    await page.getByRole('button',{name:'History',exact:true}).click();await assertCards('Postpone History','#modal');
    await page.evaluate(()=>closeModal());
    await page.getByRole('button',{name:'OT Hold',exact:true}).click();await page.getByRole('button',{name:'Remove OT Hold'}).waitFor();
    await assertCards('OT Hold');
    await page.evaluate(()=>go('deletions'));await page.getByRole('button',{name:/Approve Cancel/}).waitFor();
    await assertCards('Cancel Management');
    await page.evaluate(()=>go('holidays'));await page.getByRole('button',{name:'Edit',exact:true}).waitFor();
    await assertCards('Holiday Management');
    await page.evaluate(()=>go('database'));await page.locator('#dbMrn').fill('synthetic');await page.getByRole('button',{name:'Find',exact:true}).click();
    await page.getByRole('button',{name:'Remove This Record'}).waitFor();await assertCards('Find Patient');
    for(const [tab,button] of [['Cancelled Records','Remove This Record'],['Duplicate Detector','Remove This Record'],['Clear Management','Restore']]){
      await page.getByRole('button',{name:tab,exact:true}).click();await page.getByRole('button',{name:button,exact:true}).first().waitFor();
      await assertCards(tab);
    }
    for(const tab of ['Orphan Checker & Repair','Audit Cleanup','Import Backup']){
      await page.getByRole('button',{name:tab,exact:true}).click();await page.locator('.db-panel').waitFor();await assertCards(tab);
    }
    await page.evaluate(()=>go('audit'));await page.getByText('Technical details',{exact:true}).waitFor();
    await page.getByText('Technical details',{exact:true}).click();await assertCards('Audit Log');
    await page.evaluate(()=>{user.role='ADMIN'});
    for(const [view,action] of [['management','Confirm'],['postponed','History'],['deletions','Approve Cancel'],['holidays','Edit']]){
      await page.evaluate(view=>go(view),view);
      await page.getByRole('button',{name:new RegExp(action)}).first().waitFor();
      await assertCards('Admin '+view);
    }
  }finally{await browser.close()}
});
