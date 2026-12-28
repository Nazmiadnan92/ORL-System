import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const app=readFileSync(new URL('../../docs/app.js',import.meta.url),'utf8');
const helper=app.slice(app.indexOf('function status('),app.indexOf('function requestedOtDateLabel('));
const ui=vm.createContext({esc:value=>String(value??'').replaceAll('<','&lt;').replaceAll('>','&gt;')});
vm.runInContext(helper,ui);

test('Case status is consistent across roles, case reads and schedule slots without changing workflow codes',()=>{
  for(const [code,slot,hold,label,tone] of [
    ['CONFIRMED','RESERVED',false,'PENDING APPROVAL','PENDING'],
    ['SCHEDULED','CONFIRMED',false,'SCHEDULED','SCHEDULED'],
    ['CONFIRMED','RESERVED',true,'OT HOLD','OT-HOLD'],
    ['SCHEDULED','CONFIRMED',true,'OT HOLD','OT-HOLD'],
    ['COMPLETED','CONFIRMED',false,'DONE','COMPLETED'],
    ['CANCELLED','CLOSED',false,'CANCELLED','CANCELLED']
  ]){
    const row=Object.freeze({status:code,ot_hold:hold});
    assert.equal(ui.caseStatusLabel(row),label);
    assert.equal(ui.caseStatusLabel({status:slot,request_status:code,ot_hold:hold},true),label);
    assert.equal(ui.status(label),`<span class="badge ${tone}">${label}</span>`);
    assert.equal(ui.requestManagementStatus(row),code==='CONFIRMED'?'PENDING':code);
  }
  assert.equal(ui.caseStatusLabel({status:'CONFIRMED'},true),'SCHEDULED');
  assert.equal(ui.caseStatusLabel({status:'CONFIRMED'}),'PENDING APPROVAL');
  for(const code of ['APPROVED','REJECTED','CANCELLED','DRAFT'])assert.equal(ui.caseStatusLabel({status:code}),code);
  assert.equal(ui.status('PENDING'),'<span class="badge PENDING">PENDING</span>');
  assert.equal(ui.status(ui.caseStatusLabel({status:'<unsafe>'})),'<span class="badge">&lt;unsafe&gt;</span>');
});
