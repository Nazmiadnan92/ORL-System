import test from 'node:test';
import assert from 'node:assert/strict';
import {createIcGateway} from '../../supabase/functions/_shared/c1/gateway.mjs';
import {createBackendRpc} from '../../supabase/functions/_shared/c1/backend.mjs';
import {prepareC6Backup} from '../../supabase/functions/_shared/c1/compatibility.mjs';
import {toBase64} from '../../supabase/functions/_shared/ic-crypto.mjs';
import {createIcRpcRouter} from '../../docs/ic-client.mjs';

const token=crypto.randomUUID(), rid=crypto.randomUUID(), slot=crypto.randomUUID(), session=crypto.randomUUID(), generation=crypto.randomUUID();
const version='2026-01-01T12:00:00.000001Z', day='2026-01-01', snapshot='a'.repeat(64);
const key=()=>toBase64(crypto.getRandomValues(new Uint8Array(32)));
const config={context:'orl-072-test',activeEncryptionKey:'e1',activeSearchKey:'s1',encryptionKeys:{e1:key()},searchKeys:{s1:key()}};
const create={operation:'CREATE',request_id:rid,generation,data:{patient_name:'Synthetic case',patient_ic:''}};
const edit={operation:'EDIT',from_slot:slot,expected_request:rid,expected_version:version,ic_mode:'KEEP',data:{diagnosis:'Synthetic'},generation,action:'CONFIRM'};
const move={...edit,operation:'MOVE',to_slot:crypto.randomUUID(),reason:'Synthetic move'}; delete move.action;
const past={operation:'PAST_SAVE',mode:'EDIT',slot_id:slot,request_id:rid,data:{},reason:'Synthetic correction',ic_mode:'KEEP',password:'synthetic-test-only',generation,snapshot,expected_version:version};
const patient={patient_name:'Synthetic',mrn:'DEMO',age:null,age_months:null,diagnosis:'',surgery:'',doctor:'',specialist:'',sub_specialty:'',phone:'',remark:'',patient_ic:''};
const pastView={mode:'EDIT',slot_id:slot,session_id:session,ot_date:day,slot_type:'MAIN',slot_number:1,slot_status:'CONFIRMED',session_status:'ACTIVE',request_id:rid,request_status:'COMPLETED',ot_hold:false,postpone_count:0,generation,expected_version:version,snapshot,patient};
function harness({role='WEBMASTER',password=true,missing072=false,read=pastView}={}) {
  const calls=[];
  const gateway=createIcGateway({enabled:true,origins:[],rateLimit:async()=>true,cryptoConfig:()=>config,rpc:async(name,args)=>{
    calls.push({name,args});
    if(name==='orl_ic_c1_authorize')return{role};
    if(name==='orl_ic_c1_check_password')return password;
    if(name==='orl_ic_past_case_view')return read;
    if(missing072&&name.endsWith('_072'))throw Error('Synthetic missing function');
    if(['orl_ic_c1_create','orl_ic_c1_create_072'].includes(name))return rid;
    if(['orl_ic_c1_mutate','orl_ic_c1_mutate_072'].includes(name))return 'UPDATED';
    if(['orl_ic_past_case_save','orl_ic_past_case_save_072'].includes(name))return {request_id:rid,slot_id:slot,ot_date:day,mode:args.p_mode,status:args.p_mode==='ADD'?'SCHEDULED':'COMPLETED',updated_at:version};
    assert.fail('Unknown RPC');
  }});
  const send=async body=>{
    const resp=await gateway(new Request('https://example.invalid/',{method:'POST',headers:{'content-type':'application/json','x-orl-session':token},body:JSON.stringify(body)}));
    return {status:resp.status,body:await resp.json()};
  };
  return{calls,send};
}
const withFlag=(request,value)=>({...request,data:{...request.data,is_cancer:value}});
const withField=(request,data)=>({...request,data:{...request.data,...data}});
test('CREATE and Confirm Edit forward real booleans with the original checked write; unflagged old clients stay compatible',async()=>{
  for(const [base,rpc] of [[create,'orl_ic_c1_create'],[edit,'orl_ic_c1_mutate']]){
    for(const value of [true,false,undefined]){
      const h=harness({role:'STAFF'}),req=value===undefined?base:withFlag(base,value);
      assert.equal((await h.send(req)).status,200);
      assert.deepEqual(h.calls.map(x=>x.name),['orl_ic_c1_authorize',rpc+(value===undefined?'':'_072')]);
      const args=h.calls.at(-1).args;
      assert.equal(Object.hasOwn(args.p_data,'is_cancer'),value!==undefined);
      assert.equal(args.p_data.is_cancer,value);assert.equal(args.p_generation,generation);
      if(base===edit){assert.equal(args.p_expected_version,version);assert.equal(args.p_expected_request,rid);assert.equal(args.p_ic_mode,'KEEP')}
    }
  }
});
test('malformed flags, mixed movement/cancellation and unknown clinical keys fail before a write',async()=>{
  for(const req of [
    ...[create,edit,past].flatMap(base=>['true','false','on',1,0,null,{},[]].map(v=>withFlag(base,v))),
    ...[true,false].flatMap(v=>[withFlag(move,v),withFlag({...edit,action:'CANCEL'},v)]),
    ...[create,edit,past].map(base=>withField(base,{is_cancer:true,ot_hold:true}))
  ]){
    const h=harness();assert.equal((await h.send(req)).status,400);
    assert.deepEqual(h.calls.map(x=>x.name),['orl_ic_c1_authorize']);
  }
  for(const req of [move,{...edit,action:'CANCEL'}]){
    const h=harness();assert.equal((await h.send(req)).status,200);assert.equal(h.calls[1].name,'orl_ic_c1_mutate');
    assert.ok(!Object.hasOwn(h.calls[1].args.p_data,'is_cancer'));
  }
});
test('historical saves preserve Webmaster/password/snapshot controls; historical read projects only the checked flag',async()=>{
  for(const mode of ['EDIT','ADD'])for(const value of [true,false]){
    const h=harness(),req=withFlag(mode==='EDIT'?past:{...past,mode,ic_mode:'SET',expected_version:null,data:{patient_ic:''}},value);
    assert.equal((await h.send(req)).status,200);
    assert.deepEqual(h.calls.map(x=>x.name),['orl_ic_c1_authorize','orl_ic_c1_check_password','orl_ic_past_case_save_072']);
    assert.equal(h.calls[2].args.p_data.is_cancer,value);assert.equal(h.calls[2].args.p_snapshot,snapshot);
  }
  for(const opt of [{role:'STAFF'},{role:'ADMIN'},{password:false}]){
    const h=harness(opt);assert.equal((await h.send(withFlag(past,true))).status,403);
    assert.ok(!h.calls.some(x=>x.name==='orl_ic_past_case_save_072'));
  }
  for(const [input,status] of [[{},200],[{is_cancer:false},200],[{is_cancer:true},200],[{is_cancer:'false'},409]]){
    const h=harness({read:{...pastView,patient:{...patient,...input,extra:'private-test'}}});
    const result=await h.send({operation:'PAST_VIEW',slot_id:slot});assert.equal(result.status,status);
    if(status===200)assert.deepEqual(result.body.result.patient,{...patient,...input});
  }
});
test('mixed deployment never falls back to an unflagged write when 072 is absent',async()=>{
  for(const [base,rpc,status] of [[create,'orl_ic_c1_create_072',503],[edit,'orl_ic_c1_mutate_072',503],[past,'orl_ic_past_case_save_072',409]]){
    const h=harness({missing072:true}),res=await h.send(withFlag(base,true));
    assert.equal(res.status,status);
    const writes=h.calls.filter(x=>!['orl_ic_c1_authorize','orl_ic_c1_check_password'].includes(x.name));
    assert.deepEqual(writes.map(x=>x.name),[rpc]);assert.doesNotMatch(JSON.stringify(res.body),/Synthetic missing function/);
  }
  const called=[],rpc=createBackendRpc({baseUrl:'https://synthetic.supabase.co',secretKey:'sb_secret_SYNTHETIC',fetchImpl:async (url,opts)=>{called.push(new URL(url).pathname);assert.equal(opts.redirect,'error');return new Response('true')}});
  for(const n of ['orl_ic_c1_create_072','orl_ic_c1_mutate_072','orl_ic_past_case_save_072'])await rpc(n,{});
  await assert.rejects(rpc('orl_ic_c1_reassign_072',{}),/Unsupported/);assert.equal(called.length,3);
});
test('browser router rejects malformed or mixed flags before dispatch and carries historical true/false once',async()=>{
  let created=0;const calls=[],router=createIcRpcRouter({session:()=>token,legacy:()=>assert.fail('No fallback'),
    creation:{async create(data){created++;assert.equal(data.is_cancer,true);return rid}},send:async (op,fields)=>{
      calls.push({op,fields});
      if(op==='PAST_VIEW')return {result:{...pastView,patient:{...patient,is_cancer:true}}};
      if(op==='PAST_SAVE')return {result:{slot_id:slot,request_id:rid,ot_date:day,status:'COMPLETED',updated_at:version,mode:'EDIT'}};
      return{result:'UPDATED'};
    }});
  await assert.rejects(router('orl_create_request',{p_session_token:token,p_data:{is_cancer:'true'}}));assert.equal(created,0);
  assert.equal(await router('orl_create_request',{p_session_token:token,p_data:{is_cancer:true}}),rid);
  const args={p_session_token:token,p_slot_id:slot,p_generation:generation,p_expected_request_id:rid,p_expected_version:version,p_ic_mode:'KEEP',p_action:'CONFIRM',p_data:{is_cancer:false}};
  await assert.rejects(router('orl_move_postponed_checked',args));await assert.rejects(router('orl_edit_scheduled_request_checked',{...args,p_action:'CANCEL'}));assert.equal(calls.length,0);
  assert.equal(await router('orl_edit_scheduled_request_checked',args),'UPDATED');assert.equal(calls[0].fields.data.is_cancer,false);
  const view=await router('orl_ic_past_case_view',{p_session_token:token,p_slot_id:slot});assert.equal(view.patient.is_cancer,true);
  const save={p_session_token:token,p_context:view._ic_past_context,p_request_id:rid,p_data:{is_cancer:false},p_reason:'Synthetic',p_ic_mode:'KEEP',p_password:past.password};
  await assert.rejects(router('orl_ic_past_case_save',{...save,p_data:{is_cancer:'false'}}));
  await router('orl_ic_past_case_save',save);assert.deepEqual(calls.at(-1).fields.data,{is_cancer:false});
  await assert.rejects(router('orl_ic_past_case_save',save));assert.equal(calls.length,3);
});
test('verified backup conversion retains explicit true and false, supports older omissions, and rejects a malformed flag',async()=>{
  const row={id:rid,ic_protected:false,creation_tracked:false,patient_ic:''};
  const backup={format:'ORLOMS_BACKUP',version:3,identity_format:'ORL_IC_ENCRYPTED_V1',plaintext_removed:true,
    creation_receipt_format:'ORL_CREATE_RECEIPTS_V1',creation_receipts:[],identities:[],users:[],settings:[],holidays:[],ot_sessions:[],ot_slots:[],audit_log:[]};
  for(const extra of [{is_cancer:true},{is_cancer:false},{}]){
    const request={...row,...extra}, verified=await prepareC6Backup({...backup,requests:[request]},config);
    assert.deepEqual(verified.requests,[request]);
  }
  await assert.rejects(prepareC6Backup({...backup,requests:[{...row,is_cancer:'true'}]},config));
});
