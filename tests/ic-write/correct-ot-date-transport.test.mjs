import test from 'node:test';
import assert from 'node:assert/strict';
import {createIcRpcRouter,createIcTransport} from '../../docs/ic-client.mjs';
import {createIcGateway} from '../../supabase/functions/_shared/c1/gateway.mjs';
import {createBackendRpc} from '../../supabase/functions/_shared/c1/backend.mjs';

test('Historical OT correction uses one service RPC for Admin and Webmaster and is denied for Staff',async()=>{
  const token=crypto.randomUUID(),requestId=crypto.randomUUID(),fromSlot=crypto.randomUUID(),toSlot=crypto.randomUUID();
  const args={p_session_token:token,p_request_id:requestId,p_from_slot:fromSlot,p_to_slot:toSlot,
    p_from_date:'2026-12-20',p_to_date:'2026-11-22',p_reason:'Actual operation date',p_generation:crypto.randomUUID(),
    p_expected_version:'2026-11-15T02:00:00.123456Z'};
  const receipt={request_id:requestId,slot_id:toSlot,ot_date:args.p_to_date};
  let role, badReceipt=false;
  const writes=[];
  const backend=createBackendRpc({baseUrl:'https://synthetic.supabase.co',secretKey:'sb_secret_SYNTHETIC',fetchImpl:async(url,request)=>{
    assert.equal(url.pathname,'/rest/v1/rpc/orl_ic_correct_ot_date');
    writes.push(JSON.parse(request.body));
    return Response.json({...receipt,slot_id:badReceipt?fromSlot:toSlot,patient_name:'Private'});
  }});
  const gateway=createIcGateway({enabled:true,origins:[],rateLimit:async()=>true,cryptoConfig:()=>assert.fail('No identity access required'),
    rpc:(name,payload)=>name==='orl_ic_c1_authorize'?{role}:backend(name,payload)});
  const send=createIcTransport({baseUrl:'https://synthetic.supabase.co',publishableKey:'synthetic',session:()=>token,
    fetchImpl:(url,options)=>gateway(new Request(url,options))});
  const router=createIcRpcRouter({session:()=>token,send,legacy:()=>assert.fail('No legacy write permitted')});
  role='STAFF';
  await assert.rejects(router('orl_ic_correct_ot_date',args),/Admin or Webmaster access required/);
  assert.equal(writes.length,0);
  role='ADMIN';
  await assert.rejects(router('orl_ic_correct_ot_date',{...args,p_to_date:args.p_from_date}),/review the corrected date/);
  assert.equal(writes.length,0);
  assert.deepEqual(await router('orl_ic_correct_ot_date',args),receipt);
  role='WEBMASTER';
  assert.deepEqual(await router('orl_ic_correct_ot_date',args),receipt);
  assert.deepEqual(writes,[args,args]);
  badReceipt=true;
  await assert.rejects(router('orl_ic_correct_ot_date',args),/correction was not confirmed/);
  assert.equal(writes.length,3);
});

test('Assign to Past OT uses only the protected Webmaster route and checks the exact receipt',async()=>{
  const token=crypto.randomUUID();
  const args={p_session_token:token,p_password:'synthetic password',p_request_id:crypto.randomUUID(),p_slot_id:crypto.randomUUID(),
    p_ot_date:'2025-12-10',p_reason:'Synthetic late entry',p_generation:crypto.randomUUID(),p_expected_version:'2025-11-15T02:00:00.123456Z'};
  const receipt={request_id:args.p_request_id,slot_id:args.p_slot_id,ot_date:args.p_ot_date,status:'SCHEDULED'};
  const writes=[];
  let role,badReceipt=false;
  const backend=createBackendRpc({baseUrl:'https://synthetic.supabase.co',secretKey:'sb_secret_SYNTHETIC',fetchImpl:async(url,request)=>{
    assert.equal(url.pathname,'/rest/v1/rpc/orl_ic_assign_past_ot');writes.push(JSON.parse(request.body));
    return Response.json({...receipt,status:badReceipt?'COMPLETED':'SCHEDULED',patient_name:'Synthetic private field'});
  }});
  const gateway=createIcGateway({enabled:true,origins:[],rateLimit:async()=>true,cryptoConfig:()=>assert.fail('No identity access required'),
    rpc:(name,payload)=>name==='orl_ic_c1_authorize'?{role}:backend(name,payload)});
  const send=createIcTransport({baseUrl:'https://synthetic.supabase.co',publishableKey:'synthetic',session:()=>token,
    fetchImpl:(url,options)=>gateway(new Request(url,options))});
  const router=createIcRpcRouter({session:()=>token,send,legacy:()=>assert.fail('No legacy write permitted')});
  for(role of ['STAFF','ADMIN'])await assert.rejects(router('orl_ic_assign_past_ot',args),/Webmaster access required/);
  role='WEBMASTER';
  await assert.rejects(router('orl_ic_assign_past_ot',{...args,p_password:''}),/password and reason/);
  assert.equal(writes.length,0);
  assert.deepEqual(await router('orl_ic_assign_past_ot',args),receipt);
  assert.deepEqual(writes,[args]);
  badReceipt=true;
  await assert.rejects(router('orl_ic_assign_past_ot',args),/assignment was not confirmed/);
  assert.equal(writes.length,2);
});
