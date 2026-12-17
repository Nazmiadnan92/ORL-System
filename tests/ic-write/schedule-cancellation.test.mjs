import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const app=await readFile(new URL('../../docs/app.js',import.meta.url),'utf8');

test('schedule cancellation keeps the current-patient and version guards and sends only a reason',async()=>{
  const start=app.indexOf('let cancelCaseBusy=false;');
  const end=app.indexOf('\n}',app.indexOf('finally{cancelCaseBusy=false}',start))+2;
  const writes=[];
  const slot={id:'slot',request_id:'request',status:'CONFIRMED',request_status:'SCHEDULED',
    _ic_review_owner:'session',_ic_generation:'generation',_ic_edit_version:'version'};
  const day={ot_date:'2027-05-05',slots:[slot]};
  let reason='   ';
  const context={token:'session',user:{role:'STAFF'},window:{_schedule:[day]},isPastOtDate:()=>false,
    protectedIcEnabled:()=>true,toast:()=>{},prompt:()=>reason,reloadSchedule:async()=>{},
    rpc:async(name,args)=>writes.push({name,args:JSON.parse(JSON.stringify(args))})};
  runInNewContext(app.slice(start,end),context);
  await context.cancelScheduledCase('slot');
  assert.equal(writes.length,0);
  reason='  Patient requested cancellation  ';
  await context.cancelScheduledCase('slot');
  await context.cancelScheduledCase('slot');
  assert.deepEqual(writes,[{name:'orl_edit_scheduled_request_checked',args:{p_session_token:'session',p_slot_id:'slot',
    p_action:'CANCEL',p_expected_request_id:'request',p_data:{cancel_reason:'Patient requested cancellation'},
    p_ic_mode:'KEEP',p_generation:'generation',p_expected_version:'version'}}]);
  assert.equal(context.canCancelScheduledCase({...slot,ot_hold:true},day),false);
  assert.equal(context.canCancelScheduledCase({...slot,request_status:'COMPLETED'},day),false);
  assert.equal(context.canCancelScheduledCase({...slot,deletion_status:'PENDING'},day),false);
});

test('Postponed Management joins the current slot by request ID and gives the card the current slot data',async()=>{
  const body={innerHTML:''};
  const rows={isConnected:true,outerHTML:''};
  const postponed={id:'same-case',patient_name:'Test Patient',postpone_count:1,history:[{from:'older-slot'}]};
  const requests=[{id:'other-case',ot_date:'2027-01-01'},
    {id:'same-case',ot_date:'2027-05-05',slot_type:'SPECIAL',slot_number:4}];
  const context={token:'session',user:{role:'ADMIN'},window:{},$:(id)=>({'#content':body,'#postponedRows':rows}[id]),
    head:()=>'',otPostponedTabs:()=>'',esc:String,status:String,patientNameCase:String,
    rpc:async(name)=>name==='orl_get_postponed'?[postponed]:requests,
    requestSlotCard:(row)=>`${row.ot_date} ${row.slot_type} Slot ${row.slot_number}`};
  const start=app.indexOf('async function postponed(');
  const end=app.indexOf('function postponeHistory(',start);
  runInNewContext(app.slice(start,end),context);
  await context.postponed();
  assert.match(rows.outerHTML,/2027-05-05 SPECIAL Slot 4/);
  assert.doesNotMatch(rows.outerHTML,/2027-01-01|older-slot/);
});
