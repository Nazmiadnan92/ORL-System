import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../../docs/idle-session.js',import.meta.url),'utf8');
function harness(role,initialElapsed=0){
  let time=1_000_000,callback=null,session={role,token:'synthetic'},last=time-initialElapsed,warning=null,expired=0;
  const duration={STAFF:7200000,ADMIN:900000,WEBMASTER:300000}[role],calls=[];
  const clock={Date:{now:()=>time},setInterval:fn=>{callback=fn;return 1},clearInterval:()=>{callback=null}};
  const window={};vm.runInNewContext(source,{window});
  const controller=window.OrlIdleSession.create({clock,getSession:()=>session,
    call:async(token,touch)=>{calls.push({token,touch,time});if(time-last>=duration)return {active:false};if(touch)last=time;return {active:true,remaining_ms:duration-(time-last)}},
    render:state=>{warning=state},expire:owner=>{assert.equal(owner,'synthetic');expired++;session=null;}});
  const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
  return {controller,calls,settle,advance:async(ms)=>{time+=ms;callback?.();await settle()},warning:()=>warning,expired:()=>expired,changeSession:()=>{session={role,token:'different'}},otherTabActivity:()=>{last=time}};
}

for(const [role,limit] of [['STAFF',7200000],['ADMIN',900000],['WEBMASTER',300000]]){
  test(`${role} warns 60 seconds before inactivity logout`,async()=>{
    const h=harness(role);h.controller.start();await h.settle();
    await h.advance(limit-60001);assert.equal(h.warning(),null);
    await h.advance(1);assert.equal(h.warning().seconds,60);
    await h.advance(60000);assert.equal(h.expired(),1);assert.equal(h.warning(),null);
    assert.deepEqual(h.calls.map(c=>c.touch),[false,false],'Background inactivity did not renew the session');
  });
}
test('real activity and Stay Signed In renew, while reload/status does not',async()=>{
  const h=harness('WEBMASTER');h.controller.start();await h.settle();
  await h.advance(120000);h.controller.activity();await h.settle();assert.equal(h.calls.at(-1).touch,true);
  await h.advance(240000);assert.equal(h.warning().seconds,60);
  h.controller.stay();await h.settle();assert.equal(h.warning(),null);assert.equal(h.calls.at(-1).touch,true);
  await h.advance(30000);h.controller.resume();await h.settle();assert.equal(h.calls.at(-1).touch,false);
  await h.advance(270000);assert.equal(h.expired(),1);
});
test('restoring a nearly expired session uses server deadline and never resets it',async()=>{
  const h=harness('ADMIN',870000);h.controller.start();await h.settle();
  assert.equal(h.warning().seconds,30);await h.advance(30000);assert.equal(h.expired(),1);
  const expired=harness('ADMIN',900000);expired.controller.start();await expired.settle();assert.equal(expired.expired(),1);
});
test('old session callbacks stop after sign out or account change',async()=>{
  const h=harness('STAFF');h.controller.start();await h.settle();h.changeSession();await h.advance(7200000);
  assert.equal(h.expired(),0);assert.equal(h.warning(),null);
});
test('an inactive tab does not revoke a session renewed in another tab',async()=>{
  const h=harness('WEBMASTER');h.controller.start();await h.settle();await h.advance(200000);h.otherTabActivity();
  await h.advance(100000);assert.equal(h.expired(),0);assert.equal(h.warning(),null);assert.deepEqual(h.calls.map(c=>c.touch),[false,false]);
  await h.advance(200000);assert.equal(h.expired(),1);
});
