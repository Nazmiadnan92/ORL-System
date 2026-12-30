// OT Hold and completion change booking state only. No identity values are sent.
let otLifecycleBusy=false;
function otLifecycleActions(slot,session,admin){
  if(!admin||!protectedIcEnabled()||!slot.request_id||slot.request_status==='CANCELLED')return '';
  const correctDate=canCorrectOtDate(slot)?`<button class="mini" onclick="openCorrectOtDate('${slot.request_id}')">Correct OT Date</button>`:'';
  if(slot.request_status==='COMPLETED')return (undoDoneEligible(slot,session)?`<button class="mini undo-done-control" onclick="openUndoDone('${slot.request_id}')">Undo Done</button>`:'')+correctDate;
  const id=slot.request_id;
  if(slot.ot_hold===true)return `<button class="mini hold-control" onclick="openOtLifecycle('${id}','RELEASE_HOLD')">Remove OT Hold</button>`+correctDate;
  return `<button class="mini hold-control" onclick="openOtLifecycle('${id}','HOLD')">OT Hold</button>`+
    (slot.status==='CONFIRMED'&&session.ot_date<=malaysiaToday().iso?`<button class="mini done-control" onclick="openOtLifecycle('${id}','COMPLETE')">✓ Mark as Done</button>`:'')+correctDate;
}
function canCorrectOtDate(slot){
  return ['ADMIN','WEBMASTER'].includes(user?.role)&&protectedIcEnabled()&&/^[0-9a-f-]{36}$/i.test(slot.request_id||'')
    &&slot.status==='CONFIRMED'&&slot.deletion_status===''&&['SCHEDULED','COMPLETED'].includes(slot.request_status);
}
function openCorrectOtDate(requestId){
  if(otLifecycleBusy)return;
  let selected;
  try{
    if(!$('#scheduleList')||$('#otHoldRows'))throw Error('Open the booked case in View OT first.');
    selected=otLifecycleSelection(requestId);
    if(!canCorrectOtDate(selected.row))throw Error('Only Admin and Webmaster can correct a confirmed OT booking.');
  }catch(error){toast(error.message);return}
  const today=malaysiaToday().iso,cutoff=today<selected.date?today:selected.date;
  const latest=new Date(cutoff+'T00:00:00Z');latest.setUTCDate(latest.getUTCDate()-1);
  const initialMonth=latest.toISOString().slice(0,7);
  const sourceLabel=`${selected.row.type==='SPECIAL'?'Special':'Main'} Slot ${selected.row.number}`;
  modal(`<h2>Correct OT Date</h2><p><b>${esc(selected.row.patient_name)}</b><br>Current OT date ${esc(formatSystemDate(selected.date))} · ${esc(sourceLabel)}</p>
    <p>Choose the actual past OT date and an empty slot. The original booking moves with its current status and postponement history.</p>
    <form id="correctOtDateForm"><div class="grid"><div class="field"><label>Past OT Month<input type="month" name="month" value="${initialMonth}" max="${initialMonth}" required></label></div>
    <div class="field"><label>Past OT Slot<select name="target" required disabled></select></label></div></div>
    <div class="field"><label>Correction Reason<textarea name="reason" rows="3" maxlength="2000" required></textarea></label></div>
    <label class="confirm-check"><input name="confirmed" type="checkbox" required> I checked the actual OT date and selected slot.</label>
    <div class="actions"><button class="primary" type="submit" disabled>Move to Past OT Date</button><button class="secondary" type="button" onclick="closeModal()">Cancel</button></div>
    <p role="status" id="correctOtDateMessage"></p></form>`);
  const form=$('#correctOtDateForm'),month=form.elements.month,slots=form.elements.target,button=form.querySelector('[type="submit"]');
  const message=$('#correctOtDateMessage'),targets=new Map();
  let loadVersion=0,submitted=false;
  const current=()=>form.isConnected&&!$('#modal').hidden&&token===selected.owner&&canCorrectOtDate(selected.row);
  const load=async()=>{
    const version=++loadVersion;
    targets.clear();slots.replaceChildren(new Option('Choose an empty slot',''));slots.disabled=true;button.disabled=true;
    form.elements.confirmed.checked=false;
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month.value)||month.value>initialMonth){message.textContent='Choose a month with an earlier past OT date.';return}
    message.textContent='Loading past OT slots…';
    try{
      const [year,monthNumber]=month.value.split('-').map(Number);
      const schedule=await rpc('orl_get_schedule',{p_session_token:selected.owner,p_year:year,p_month:monthNumber});
      if(version!==loadVersion||!current())return;
      for(const day of schedule){
        if(day.status!=='ACTIVE'||day.ot_date>=cutoff||!day.ot_date.startsWith(month.value+'-')||day._ic_generation!==selected.generation)continue;
        for(const slot of day.slots){
          if(slot.request_id||slot.patient_name||!['AVAILABLE','CLOSED'].includes(slot.status))continue;
          const label=`${formatSystemDate(day.ot_date)} · ${slot.type==='SPECIAL'?'Special':'Main'} Slot ${slot.number}`;
          targets.set(slot.id,day.ot_date);slots.add(new Option(label,slot.id));
        }
      }
      slots.disabled=targets.size===0;
      message.textContent=targets.size?'':'No empty historical OT slots in this month.';
    }catch{if(version===loadVersion&&current())message.textContent='Could not load past OT slots. Reopen this correction to try again.'}
  };
  month.addEventListener('input',load);
  slots.onchange=()=>{form.elements.confirmed.checked=false;button.disabled=!targets.has(slots.value)};
  form.onsubmit=async event=>{
    event.preventDefault();
    if(submitted||otLifecycleBusy||!current())return;
    const targetId=slots.value,targetDate=targets.get(targetId),reason=form.elements.reason.value.trim();
    if(!targetDate||!reason||!form.elements.confirmed.checked){message.textContent='Choose a slot, enter the reason and confirm the date.';return}
    submitted=true;otLifecycleBusy=true;button.disabled=true;month.disabled=true;slots.disabled=true;
    selected.row._ic_lifecycleConsumed=true;
    message.textContent='Saving OT date correction…';
    try{
      await rpc('orl_ic_correct_ot_date',{p_session_token:selected.owner,p_request_id:selected.requestId,
        p_from_slot:selected.slotId,p_to_slot:targetId,p_from_date:selected.date,p_to_date:targetDate,p_reason:reason,
        p_generation:selected.generation,p_expected_version:selected.version});
    }catch(error){
      if(current())message.textContent=error.message+' Close and reload the schedule before trying again.';
      return;
    }finally{otLifecycleBusy=false}
    if(!current())return;
    closeModal();toast('OT date corrected. The original slot has been released.');
    jumpToRequest(targetDate,selected.requestId);
  };
  load();
}
function undoDoneEligible(slot,session){
  return user?.role==='WEBMASTER'&&protectedIcEnabled()&&!!slot?.request_id&&slot.request_status==='COMPLETED'
    &&slot.status==='CONFIRMED'&&slot.deletion_status===''
    &&/^\d{4}-\d{2}-\d{2}$/.test(session?.ot_date||'')&&session.ot_date<=malaysiaToday().iso;
}
function otLifecycleSelection(requestId){
  const session=(window._schedule||[]).find(day=>day.slots.some(slot=>slot.request_id===requestId));
  const cached=session?.slots.find(slot=>slot.request_id===requestId);
  const held=(window._otHoldRows||[]).find(row=>row.id===requestId);
  const holdView=!!$('#otHoldRows');
  const row=holdView?held:$('#scheduleList')?cached:null;
  const slotId=holdView?(row?.slot_id||row?.assigned_slot_id):row?.id;
  const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  if(!row||row._ic_review_owner!==token||row._ic_lifecycleConsumed||![requestId,slotId,row._ic_generation].every(uuid)
    ||typeof row._ic_edit_version!=='string'||!Number.isFinite(Date.parse(row._ic_edit_version)))throw Error('Reload this patient before changing OT Hold or completion.');
  return {row,owner:token,requestId,slotId,generation:row._ic_generation,version:row._ic_edit_version,
    date:holdView?row.ot_date:session.ot_date,status:row.request_status||row.status};
}
function openOtLifecycle(requestId,action){
  if(otLifecycleBusy)return;
  if(!['ADMIN','WEBMASTER'].includes(user?.role)||!protectedIcEnabled()){toast('Admin or Webmaster access required.');return}
  if(!['HOLD','RELEASE_HOLD','COMPLETE'].includes(action))return;
  let selected;
  try{
    selected=otLifecycleSelection(requestId);
    if(['CANCELLED','COMPLETED'].includes(selected.status))throw Error('This case is closed. Its history is retained.');
    if(action==='HOLD'&&selected.row.ot_hold===true||action==='RELEASE_HOLD'&&selected.row.ot_hold!==true)throw Error('OT Hold changed. Reload and review again.');
    if(action==='COMPLETE'&&(selected.row.ot_hold===true||selected.status!=='SCHEDULED'||selected.date>malaysiaToday().iso))throw Error('Only a confirmed operation on today or a past date can be marked Done. Remove OT Hold first if appropriate.');
  }catch(error){toast(error.message);return}
  const title=action==='HOLD'?'Place on OT Hold':action==='RELEASE_HOLD'?'Remove OT Hold':'Mark Operation as Done';
  const description=action==='HOLD'?'The patient stays in this occupied slot but will NOT appear in the OT List. Use Postpone when a new date has been agreed.':
    action==='RELEASE_HOLD'?'The patient will remain in this slot and will be included in the OT List again. Confirm that this operation is going ahead.':
    'Confirm that the operation actually took place. The completed request and its original OT slot will remain as history. A later operation must use a new request, with the same MRN.';
  modal(`<h2>${title}</h2><p><b>${esc(selected.row.patient_name)}</b><br>OT: ${esc(formatSystemDate(selected.date))}</p><div class="security-warning">${description}</div><form id="otLifecycleForm">${action==='COMPLETE'?'<label class="confirm-check"><input name="confirmed" type="checkbox" required> I confirm this operation has been completed.</label>':'<div class="field"><label>Reason<textarea name="reason" maxlength="4096" required></textarea></label></div>'}<div class="actions"><button class="primary" type="submit">${title}</button><button class="secondary" type="button" onclick="closeModal()">Cancel</button></div><p id="otLifecycleMessage" role="status"></p></form>`);
  const form=$('#otLifecycleForm');let consumed=false;
  form.onsubmit=async event=>{
    event.preventDefault();if(consumed||otLifecycleBusy)return;
    const message=form.querySelector('#otLifecycleMessage'),button=form.querySelector('[type="submit"]');
    const reason=action==='COMPLETE'?'':form.elements.reason.value.trim();
    if(action==='COMPLETE'?!form.elements.confirmed.checked:!reason){message.textContent=action==='COMPLETE'?'Confirm that the operation is completed.':'Please enter a reason.';return}
    if(token!==selected.owner||!['ADMIN','WEBMASTER'].includes(user?.role)||!form.isConnected){message.textContent='Please sign in again and reopen this patient.';return}
    consumed=true;otLifecycleBusy=true;button.disabled=true;message.textContent='Saving…';
    for(const row of [...(window._schedule||[]).flatMap(day=>day.slots),...(window._otHoldRows||[])])
      if(row.request_id===requestId||row.id===requestId)row._ic_lifecycleConsumed=true;
    try{
      await rpc('orl_ic_ot_lifecycle',{p_session_token:selected.owner,p_request_id:requestId,p_slot_id:selected.slotId,
        p_action:action,p_reason:reason,p_generation:selected.generation,p_expected_version:selected.version});
      if(token!==selected.owner)return;
      if(form.isConnected)closeModal();toast(action==='HOLD'?'OT Hold applied. Slot retained; excluded from OT List.':action==='RELEASE_HOLD'?'OT Hold removed. Patient included in the OT List again.':'Operation marked Done. History retained; use a new request for a later operation.');
      await reloadOtLifecycleView();
    }catch(error){
      if(token!==selected.owner)return;
      if(form.isConnected){message.textContent=error.message+' Reload and check the patient before another action. This action will not be repeated automatically.';
        const reload=document.createElement('button');reload.type='button';reload.className='secondary';reload.textContent='Reload and Check';reload.onclick=()=>{closeModal();reloadOtLifecycleView()};message.after(reload)}
    }finally{otLifecycleBusy=false}
  };
}
function openUndoDone(requestId){
  if(otLifecycleBusy)return;
  if(user?.role!=='WEBMASTER'||!protectedIcEnabled()){toast('Webmaster access required.');return}
  let selected;
  try{
    if(!$('#scheduleList')||$('#otHoldRows'))throw Error('Open View OT and reload this completed record.');
    selected=otLifecycleSelection(requestId);
    if(!undoDoneEligible(selected.row,{ot_date:selected.date}))throw Error('Only a confirmed Done record on today or a past OT date can be corrected. Reload and review this patient.');
    selected=Object.freeze({...selected,otHold:selected.row.ot_hold===true,slotLabel:`${selected.row.type==='SPECIAL'?'Special':'Main'} Slot ${selected.row.number}`});
  }catch(error){toast(error.message);return}
  modal(`<h2>Undo Done</h2><p><b>${esc(selected.row.patient_name)}</b><br>OT: ${esc(formatSystemDate(selected.date))} · ${esc(selected.slotLabel)}</p><div class="security-warning">Use this only to correct an operation marked Done by mistake. The patient stays on the same OT date and slot, with status Scheduled. The original Done audit entry is retained and this correction is logged. OT Hold and postponement history remain unchanged. For a later operation, create a new request.</div><form id="undoDoneForm"><div class="field"><label>Reason for correcting Done<textarea name="reason" rows="3" maxlength="4096" required></textarea></label></div><div class="field"><label>Your Current Website Password<input name="password" type="password" maxlength="1024" autocomplete="current-password" required></label></div><label class="confirm-check"><input name="confirmed" type="checkbox" required> I confirm that Done was marked by mistake.</label><div class="actions"><button class="primary" type="submit">Undo Done</button><button class="secondary" type="button" id="undoDoneCancel">Cancel</button></div><p id="undoDoneMessage" role="status"></p></form>`);
  const form=$('#undoDoneForm'),message=$('#undoDoneMessage'),button=form.querySelector('[type="submit"]'),modalNode=$('#modal'),cancelButton=$('#undoDoneCancel'),closeButton=modalNode.querySelector('.close');let consumed=false,disposed=false,writing=false;
  const closeInitiallyDisabled=closeButton?.disabled;
  const pendingMessage='Correction submitted. It can no longer be cancelled. Please wait for confirmation and do not submit again.';
  const releaseClose=()=>{writing=false;if(closeButton?._undoDoneCloseOwner===form){closeButton.disabled=closeInitiallyDisabled;delete closeButton._undoDoneCloseOwner}};
  const guardClose=event=>{
    if(!writing||disposed||!form.isConnected||modalNode.hidden)return;
    if(event.type==='keydown'?event.key==='Escape':event.target===modalNode||closeButton?.contains(event.target)||cancelButton.contains(event.target)){
      event.preventDefault();event.stopImmediatePropagation();message.textContent=pendingMessage;
    }
  };
  modalNode.addEventListener('click',guardClose,true);modalNode.addEventListener('keydown',guardClose,true);
  const scrub=()=>{form.elements.password.value=''};
  const dispose=()=>{if(disposed)return;disposed=true;scrub();releaseClose();observer.disconnect();document.removeEventListener('visibilitychange',onVisibility);modalNode.removeEventListener('click',guardClose,true);modalNode.removeEventListener('keydown',guardClose,true)};
  const observer=new MutationObserver(()=>{if(!form.isConnected||$('#modal').hidden)dispose()});
  observer.observe($('#modal'),{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
  const onVisibility=()=>{if(document.hidden)scrub()};document.addEventListener('visibilitychange',onVisibility);
  cancelButton.onclick=()=>{if(writing){message.textContent=pendingMessage;return}dispose();closeModal()};
  form.onsubmit=async event=>{
    event.preventDefault();let password=form.elements.password.value;scrub();
    if(consumed||disposed||otLifecycleBusy)return;
    if(token!==selected.owner||user?.role!=='WEBMASTER'||!protectedIcEnabled()||!form.isConnected||$('#modal').hidden){password='';message.textContent='Please sign in again and reopen this patient.';return}
    const reason=form.elements.reason.value.trim();
    if(!reason||reason.length>4096){password='';message.textContent='Enter a reason for this correction (up to 4,096 characters). Re-enter your password before submitting.';return}
    if(!password||password.length>1024||!form.elements.confirmed.checked){password='';message.textContent='Enter your current website password and confirm that Done was marked by mistake.';return}
    const args={p_session_token:selected.owner,p_password:password,p_request_id:selected.requestId,p_slot_id:selected.slotId,p_reason:reason,p_generation:selected.generation,p_expected_version:selected.version};password='';
    consumed=true;otLifecycleBusy=true;writing=true;button.disabled=true;cancelButton.disabled=true;form.elements.password.disabled=true;form.elements.confirmed.disabled=true;message.textContent=pendingMessage;
    if(closeButton){closeButton._undoDoneCloseOwner=form;closeButton.disabled=true}
    selected.row._ic_lifecycleConsumed=true;
    for(const row of [...(window._schedule||[]).flatMap(day=>day.slots),...(window._otHoldRows||[])])if(row.request_id===requestId||row.id===requestId)row._ic_lifecycleConsumed=true;
    try{
      const result=await rpc('orl_ic_undo_done',args);
      if(token!==selected.owner||user?.role!=='WEBMASTER')return;
      if(result?.request_id!==selected.requestId||result?.slot_id!==selected.slotId||result?.action!=='UNDO_DONE'||result?.status!=='SCHEDULED'||result?.ot_hold!==selected.otHold)throw Error('Undo Done was not confirmed.');
      if(!disposed&&form.isConnected&&!$('#modal').hidden){dispose();closeModal();toast('Done corrected to Scheduled. The same slot and original Done audit history are retained.');await reloadSchedule({forceOpenDate:selected.date})}
    }catch(error){
      if(token!==selected.owner||user?.role!=='WEBMASTER'||disposed||!form.isConnected)return;
      message.textContent=error.message+' Reload and check the patient and Audit Log before another action. This correction will not be repeated automatically.';
      const reload=document.createElement('button');reload.type='button';reload.className='secondary';reload.textContent='Reload and Check';reload.onclick=()=>{dispose();closeModal();reloadSchedule({forceOpenDate:selected.date})};message.after(reload);
    }finally{args.p_password='';scrub();releaseClose();cancelButton.disabled=false;cancelButton.textContent='Close';otLifecycleBusy=false}
  };
}
async function reloadOtLifecycleView(){
  if($('#otHoldRows'))return showOtHoldTab();
  if($('#scheduleList'))return reloadSchedule();
}
function otPostponedTabs(active){
  return `<div class="ot-hold-tabs" role="group" aria-label="Postponed management view"><button class="${active==='HISTORY'?'primary':'secondary'}" aria-pressed="${active==='HISTORY'}" onclick="postponed()">Postpone History</button><button class="${active==='HOLD'?'primary':'secondary'}" aria-pressed="${active==='HOLD'}" onclick="postponed('HOLD')">OT Hold</button></div>`;
}
async function showOtHoldTab(){
  if(!['ADMIN','WEBMASTER'].includes(user?.role)){toast('Admin or Webmaster access required.');return}
  const owner=token,c=$('#content');window._otHoldRows=[];
  c.innerHTML=head('Postponed Management','OT Hold keeps the original slot occupied. These patients are excluded from the OT List until the hold is removed or a new OT date is assigned.')+otPostponedTabs('HOLD')+`<div class="toolbar">${managementSearch('holdQuery','Search OT Hold','Name, MRN or request number')}<button class="primary" onclick="drawOtHold()">Apply</button></div><div id="holdCount" role="status"></div><div id="otHoldRows" class="card empty">Loading OT Hold…</div>`;
  const box=$('#otHoldRows');
  try{
    const rows=await rpc('orl_get_ot_hold_requests',{p_session_token:owner});
    if(token!==owner||!box.isConnected)return;
    window._otHoldRows=rows;
    drawOtHold();
  }catch(error){if(token===owner&&box.isConnected)box.textContent=error.message}
}
function drawOtHold(){
  const box=$('#otHoldRows');
  if(!box||!['ADMIN','WEBMASTER'].includes(user?.role))return;
  const q=$('#holdQuery').value.trim().toLowerCase();
  const rows=window._otHoldRows.filter(r=>!q||managementMatches(q,r.patient_name,r.mrn,r.external_mrn,r.request_number));
  managementCount('holdCount',rows.length);
  box.className='table-wrap mobile-records';box.innerHTML=rows.length?`<table><thead><tr><th>Patient / MRN</th><th>Original OT Slot</th><th>Hold Reason</th><th>On Hold Since</th><th>Actions</th></tr></thead><tbody>${rows.map(row=>`<tr><td data-label="Patient / MRN"><b>${esc(row.patient_name)}</b><br><small>${esc(patientMrnText(row))} · ${esc(row.request_number)}</small>${externalPatientBadge(row)}</td><td data-label="Original OT Slot">${esc(formatSystemDate(row.ot_date))}<br>${esc(row.slot_type==='SPECIAL'?'Special':'Main')} Slot ${esc(row.slot_number)}<br><span class="badge OT-HOLD">OT HOLD</span></td><td data-label="Hold Reason">${esc(row.ot_hold_reason)}</td><td data-label="On Hold Since" class="mobile-card-extra">${row.ot_hold_at?esc(new Date(row.ot_hold_at).toLocaleString()):'—'}</td><td data-label="Actions"><button class="mini" onclick="jumpToRequest('${row.ot_date}','${row.id}')">View / Postpone</button> <button class="mini" onclick="openOtLifecycle('${row.id}','RELEASE_HOLD')">Remove OT Hold</button></td><td class="mobile-card-toggle"><button type="button" class="mobile-card-details-button" data-mobile-card-details aria-expanded="false">View Details</button></td></tr>`).join('')}</tbody></table>`:`<div class="card empty">${q?'No matching patients on OT Hold.':'No patients on OT Hold.'}</div>`;
}
