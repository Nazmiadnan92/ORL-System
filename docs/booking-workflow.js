// Non-IC booking metadata only. Every write uses a captured server snapshot.
function malaysiaOtDateKey(at=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
 return `${p.year}-${p.month}-${p.day}`;
}
function isPastOtDate(date,at=new Date()){return /^\d{4}-\d{2}-\d{2}$/.test(date||'')&&date<malaysiaOtDateKey(at)}
function otMonthState(month,at=new Date()){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||''))return '';
 const current=malaysiaOtDateKey(at).slice(0,7);return month<current?'past':month===current?'current-month':'';
}
function refreshPastOtCards(){
 if(typeof currentPage==='undefined'||currentPage!=='schedule'||typeof user==='undefined'||!user)return;
 const at=new Date();document.querySelectorAll('#monthTabs .month-tab[data-ot-month]').forEach(card=>{
  const state=otMonthState(card.dataset.otMonth,at);card.classList.toggle('past',state==='past');card.classList.toggle('current-month',state==='current-month');
 });
 for(const session of window._schedule||[]){
  const card=document.getElementById('d-'+session.ot_date);
  if(!card||card.classList.contains('past')||!isPastOtDate(session.ot_date))continue;
  if(globalThis.orlDaybook?.refreshDate(card.closest('.wb-book')))break;
  const open=card.classList.contains('open'),left=card.querySelector('.slot-grid')?.scrollLeft||0;
  const holder=document.createElement('div');holder.innerHTML=scheduleCard(session,window._holidays||[]);
  const next=holder.firstElementChild;if(open)next.classList.add('open');card.replaceWith(next);
  if(open)next.querySelector('.session-toggle').textContent='Hide OT ▴';
  const grid=next.querySelector('.slot-grid');if(grid)grid.scrollLeft=left;
 }
 const day=malaysiaOtDateKey();if(window._pastOtDirectoryDay!==day&&window._specialOtDays&&document.getElementById('specialDays')){
  window._pastOtDirectoryDay=day;document.getElementById('specialDays').innerHTML=renderSpecialDays(window._specialOtDays);
 }
}
document.addEventListener('DOMContentLoaded',()=>{setInterval(refreshPastOtCards,30000)});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshPastOtCards()});
let bookingContext=null,bookingMoves=[],bookingMoveOwner=null,bookingMoveRead=0;
const bookingUuid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value||'');
const bookingAdmin=()=>['ADMIN','WEBMASTER'].includes(user?.role);
function bookingMovement(from,to){return to===from?'SAME_DATE':to<from?'REASSIGN':'POSTPONE'}
function bookingDateHeading(s){return `<b>${esc(s.day_name||'')} ${esc(formatSystemDate(s.ot_date))}</b>${s.special_title?`<span class="booking-special-title">Special OT Day · ${esc(s.special_title)}</span>`:''}`}
function bookingRequestActions(r){
  if(!bookingUuid(r.id)||r.deletion_status==='PENDING'||r.ot_hold===true)return '';
  if(bookingAdmin()&&['CONFIRMED','APPROVED'].includes(r.status)&&!r.assigned_slot_id){
    const past=user.role==='WEBMASTER'&&r.status==='APPROVED'&&!r.deletion_status&&protectedIcEnabled()
      ?`<button type="button" class="mini" onclick="openPastOtAssignment('${r.id}')">Assign to Past OT</button>`:'';
    return `<button class="mini" onclick="openBookingAssign('${r.id}')">Assign OT Slot</button>${past}`;
  }
  if(r.assigned_slot_id&&['SCHEDULED','APPROVED','CONFIRMED'].includes(r.status))return `<button class="mini" onclick="openBookingMove('${r.id}')">Request Move</button>`;
  return '';
}
function bookingAlive(c){return bookingContext===c&&token===c.owner&&c.box?.isConnected&&(c.mode!=='ASSIGN'||bookingAdmin())&&(c.mode!=='PAST_ASSIGN'||user?.role==='WEBMASTER')}
function bookingPatient(v){return `<div class="booking-context"><b>${esc(v.request_number)}</b><small>${esc(v.patient_name)} · MRN ${esc(v.mrn)}</small><small>${esc(v.surgery)}</small></div>`}
function bookingSnapshot(v,id){
  if(!v||v.request_id!==id||!bookingUuid(v.generation)||typeof v.request_version!=='string'||!v.request_version)throw Error('Unable to verify the current record. Reopen it from Request Management.');
  return v;
}
async function openBookingAssign(id){
  if(!bookingAdmin()||!bookingUuid(id))return;
  const owner=token;
  modal('<h2>Assign OT Slot</h2><div id="bookingEditor">Loading current record…</div>');
  const box=$('#bookingEditor'),c={mode:'ASSIGN',owner,box,used:false,sequence:0};bookingContext=c;
  try{
    c.view=Object.freeze({...bookingSnapshot(await rpc('orl_booking_assign_view',{p_session_token:owner,p_request_id:id}),id)});
    if(!bookingAlive(c))return;
    if(!['CONFIRMED','APPROVED'].includes(c.view.status)||c.view.assigned_slot_id||c.view.ot_hold===true||c.view.deletion_status&&c.view.deletion_status!=='')throw Error('Only pending or approved requests without an OT slot can use this action. Reload Request Management.');
    c.preferred=c.view.requested_ot_date&&!isPastOtDate(c.view.requested_ot_date)?c.view.requested_ot_date:'';
    bookingRenderPicker(c);
  }catch(e){if(bookingAlive(c))box.textContent=e.message}
}
async function openPastOtAssignment(id){
  if(user?.role!=='WEBMASTER'||!protectedIcEnabled()||!bookingUuid(id))return;
  const owner=token;
  modal('<h2>Assign to Past OT</h2><div id="bookingEditor">Loading approved request…</div>');
  const c={mode:'PAST_ASSIGN',owner,box:$('#bookingEditor'),used:false,sequence:0};bookingContext=c;
  try{
    c.view=Object.freeze({...bookingSnapshot(await rpc('orl_booking_assign_view',{p_session_token:owner,p_request_id:id}),id)});
    if(!bookingAlive(c))return;
    const view=c.view;
    if(view.status!=='APPROVED'||view.assigned_slot_id||view.ot_hold||view.deletion_status)throw Error('Only approved requests without an OT slot are eligible.');
    c.preferred=view.requested_ot_date&&isPastOtDate(view.requested_ot_date)?view.requested_ot_date:malaysiaOtDateKey();
    bookingRenderPicker(c);
  }catch(e){if(bookingAlive(c))c.box.textContent=e.message}
}
function bookingPastDuplicate(view,slots){
  const mrn=String(view.mrn||'').trim().toLowerCase(),procedure=String(view.surgery||'').trim().replace(/\s+/g,' ').toLowerCase();
  return mrn&&procedure?slots.find(slot=>bookingUuid(slot.request_id)&&slot.request_id!==view.request_id
    &&String(slot.mrn||'').trim().toLowerCase()===mrn
    &&String(slot.surgery||'').trim().replace(/\s+/g,' ').toLowerCase()===procedure):null;
}
function bookingReviewPastSlot(c,button){
  if(!bookingAlive(c)||c.used)return;
  const slot=c.slots.get(button.dataset.bookingSlot);
  if(!slot||!isPastOtDate(slot.date)||slot.request_id||!['AVAILABLE','CLOSED'].includes(slot.status))return;
  const previous=c.box.querySelector('#pastOtConfirm');
  if(previous){previous.elements.password.value='';previous.remove()}
  const panel=document.createElement('form');
  panel.id='pastOtConfirm';
  panel.innerHTML=`<h3>Confirm past OT assignment</h3><p>${esc(formatSystemDate(slot.date))} · ${slot.type==='SPECIAL'?'Special':'Main'} Slot ${Number(slot.number)}</p>
    <div class="field"><label>Reason<textarea name="reason" maxlength="2000" rows="2" required></textarea></label></div>
    <div class="field"><label>Your current password<input type="password" name="password" maxlength="1024" autocomplete="current-password" required></label></div>
    <div class="actions"><button class="primary">Assign to Past OT</button></div><p class="booking-outcome" role="status"></p>`;
  button.closest('.booking-day').append(panel);
  panel.elements.reason.focus();
  panel.onsubmit=async event=>{
    event.preventDefault();
    if(!bookingAlive(c)||c.used||!panel.isConnected||c.slots.get(slot.id)!==slot||!isPastOtDate(slot.date))return;
    const {reason,password}=panel.elements,message=panel.querySelector('[role="status"]');
    if(!reason.value.trim()||!password.value){message.textContent='Enter your reason and current password.';return}
    const args={p_session_token:c.owner,p_request_id:c.view.request_id,p_slot_id:slot.id,p_ot_date:slot.date,
      p_expected_version:c.view.request_version,p_generation:c.view.generation,p_reason:reason.value,p_password:password.value};
    c.used=true;password.value='';c.box.querySelectorAll('button,input,textarea').forEach(control=>control.disabled=true);
    message.textContent='Saving…';
    try{
      await rpc('orl_ic_assign_past_ot',args);
      if(!bookingAlive(c))return;
      closeModal();bookingContext=null;toast('Existing request assigned to past OT.');go('management');
    }catch(e){if(bookingAlive(c))message.textContent=e.message+' Close this form and reload Request Management before trying again.';}
  };
}
async function openBookingMove(id){
  if(!bookingUuid(id))return;
  const preferred=$('#requestForm')?.dataset.bookingDate||'',owner=token;
  modal('<h2>Request Booking Move</h2><div id="bookingEditor">Loading current booking…</div>');
  const box=$('#bookingEditor'),c={mode:'REQUEST',owner,box,used:false,sequence:0};bookingContext=c;
  try{
    c.view=bookingSnapshot(await rpc('orl_booking_move_view',{p_session_token:owner,p_request_id:id}),id);
    if(!bookingAlive(c))return;
    if(c.view.pending_move_id)throw Error('This booking already has a pending move. Check Move Requests before continuing.');
    c.preferred=preferred;bookingRenderPicker(c);
  }catch(e){if(bookingAlive(c))box.textContent=e.message}
}
function bookingRenderPicker(c){
  const v=c.view,today=new Date(),initial=c.mode==='REVIEW'?v.target_date:c.preferred||v.from_date||today.toISOString().slice(0,10);
  const historical=c.mode==='PAST_ASSIGN';
  c.box.innerHTML=bookingPatient(v)+(c.mode==='ASSIGN'&&v.requested_ot_date?`<p>Staff requested <b>${esc(formatSystemDate(v.requested_ot_date))}</b>. You may assign another date.</p>`:'')+(historical?'<p>Choose an empty past OT slot, then confirm with a reason and your password. Mark Done separately after verifying the operation.</p>':c.mode==='ASSIGN'?`<p class="booking-assign-explanation">${v.status==='CONFIRMED'?'This request is pending approval. Choose an available Main or Special slot, then confirm to approve and assign it together. Nothing changes until that save succeeds.':'This request is already approved. Choose an available Main or Special slot to assign it.'} The same request, patient details and postpone count are retained.</p>`:
    `<p>Current OT: <b>${esc(formatSystemDate(v.from_date))}</b>. Earlier = Fast Track; later = Postpone (+1 after approval). Same date is not allowed.</p><p>The original booking stays in place until Admin/Webmaster approves an available destination slot. Existing patient details are used; unsaved form edits are not applied.</p>`)+
    (c.mode==='REQUEST'?'<label>Reason<textarea id="bookingReason" maxlength="1000" rows="2" required placeholder="Why should the booking move?"></textarea></label>':'')+
    (c.mode==='REVIEW'?`<p>Requested date: <b>${esc(formatSystemDate(v.target_date))}</b> · ${esc(v.action)}</p><p>Reason: ${esc(v.reason)}</p><button type="button" id="bookingReject" class="danger">Reject Move Request</button>`:
    `<label>${historical?'Past OT month':'OT month'}<input type="month" id="bookingMonth" value="${esc(initial.slice(0,7))}" ${historical?`max="${malaysiaOtDateKey().slice(0,7)}"`:''}></label>`)+
    '<div id="bookingDates">Loading OT dates…</div><div class="booking-outcome" id="bookingOutcome" role="status"></div>';
  if(c.mode==='REVIEW')$('#bookingReject').onclick=()=>bookingCommit(c,{action:'REJECT'});
  else $('#bookingMonth').onchange=()=>bookingLoadDates(c,$('#bookingMonth').value);
  bookingLoadDates(c,initial.slice(0,7));
}
async function bookingLoadDates(c,month){
  if(!bookingAlive(c)||c.used)return;
  const box=c.box.querySelector('#bookingDates'),seq=++c.sequence;
  const historical=c.mode==='PAST_ASSIGN';
  const password=box.querySelector('[name="password"]');if(password)password.value='';
  c.slots=new Map();c.dates=new Set();box.textContent='Loading OT dates…';
  if(!/^\d{4}-\d{2}$/.test(month)){box.textContent='Choose an OT month.';return}
  if(historical&&month>malaysiaOtDateKey().slice(0,7)){box.textContent='Choose a past OT month.';return}
  const [year,m]=month.split('-').map(Number);
  try{
    const rows=await rpc(c.mode==='REQUEST'?'orl_booking_move_dates':'orl_get_schedule',{p_session_token:c.owner,p_year:year,p_month:m});
    if(!bookingAlive(c)||seq!==c.sequence||c.used)return;
    const dates=rows.filter(s=>s.status==='ACTIVE'&&isPastOtDate(s.ot_date)===historical&&(c.mode!=='REVIEW'||s.ot_date===c.view.target_date));
    box.innerHTML=dates.map(s=>{
      const same=c.mode==='REQUEST'&&s.ot_date===c.view.from_date;
      const slots=(s.slots||[]).filter(x=>x._ic_generation===c.view.generation);
      if(c.mode!=='REQUEST'||s.generation===c.view.generation)c.dates.add(s.ot_date);
      const available=slots.filter(x=>x.status==='AVAILABLE');
      const count=c.mode==='REQUEST'?(s.generation===c.view.generation?Number(s.available_slots)||0:0):available.length;
      const duplicate=historical?bookingPastDuplicate(c.view,slots):null;
      let actions='';
      if(c.mode==='REQUEST')actions=`<button type="button" data-booking-date="${esc(s.ot_date)}" ${same||!count?'disabled':''}>${same?'Already booked on this date':!count?'No available slots':`Request ${bookingMovement(c.view.from_date,s.ot_date)==='REASSIGN'?'Fast Track':'Postpone'}`}</button><small>${count} currently available · Admin selects the slot</small>`;
      else actions=slots.map(x=>{
        const selectable=bookingUuid(x.id)&&(historical?!duplicate&&!x.request_id&&['AVAILABLE','CLOSED'].includes(x.status):x.status==='AVAILABLE');
        if(selectable)c.slots.set(x.id,{...x,date:s.ot_date});
        return `<button type="button" class="${x.type==='SPECIAL'?'special':''}" data-booking-slot="${esc(x.id)}" ${selectable?'':'disabled'}>${x.type==='SPECIAL'?'★ Special':'Main'} S${Number(x.number)} · ${esc(x.status)}</button>`;
      }).join('')||'<small>No slots available. Reload the schedule before continuing.</small>';
      const warning=duplicate?`<p class="duplicate-warning">Same MRN and procedure already recorded on this date in <b>${duplicate.type==='SPECIAL'?'Special':'Main'} Slot ${Number(duplicate.number)}</b>${duplicate.request_status==='COMPLETED'?' · Done':''}. <button type="button" class="mini" data-booking-existing="${esc(duplicate.request_id)}" data-ot-date="${esc(s.ot_date)}">View Existing OT</button></p>`:'';
      return `<div class="booking-day ${s.special_title?'special-day':''}">${bookingDateHeading(s)}${window.orlDayNotes?.render(s)||''}${warning}<div class="booking-slots">${actions}</div></div>`;
    }).join('')||(historical?'<p>No past OT dates in this month.</p>':'<p>No active OT dates in this selection.</p>');
    box.querySelectorAll('[data-booking-date]').forEach(b=>b.onclick=()=>bookingCommit(c,{date:b.dataset.bookingDate}));
    box.querySelectorAll('[data-booking-slot]').forEach(b=>b.onclick=()=>historical?bookingReviewPastSlot(c,b):bookingCommit(c,{slot:b.dataset.bookingSlot,action:'APPROVE'}));
    box.querySelectorAll('[data-booking-existing]').forEach(b=>b.onclick=()=>{
      if(!bookingAlive(c)||c.used)return;
      closeModal();bookingContext=null;jumpToRequest(b.dataset.otDate,b.dataset.bookingExisting);
    });
    if(c.mode==='REQUEST'&&c.preferred===c.view.from_date){const message='Duplicate rejected: this case is already booked on the same OT date. The existing booking is unchanged.';$('#bookingOutcome').textContent=message;toast(message)}
  }catch(e){if(bookingAlive(c)&&seq===c.sequence)box.textContent=e.message}
}
async function bookingCommit(c,choice){
  if(!bookingAlive(c)||c.used)return;
  const v=c.view,out=c.box.querySelector('#bookingOutcome');let name,args,confirmation;
  if(c.mode==='REQUEST'){
    const reason=c.box.querySelector('#bookingReason').value.trim();
    if(!reason){out.textContent='Enter a reason before choosing the requested date.';return}
    if(!c.dates.has(choice.date)){out.textContent='Reload the OT dates.';return}
    if(bookingMovement(v.from_date,choice.date)==='SAME_DATE'){out.textContent='Duplicate rejected: the patient is already booked on this date.';toast(out.textContent);return}
    name='orl_booking_move_request';args={p_request_id:v.request_id,p_target_date:choice.date,p_reason:reason,p_expected_from_slot:v.from_slot_id,p_expected_version:v.request_version,p_generation:v.generation};
    confirmation=`Request ${bookingMovement(v.from_date,choice.date)==='REASSIGN'?'Fast Track':'Postpone'} to ${formatSystemDate(choice.date)}? The existing booking stays until approval.`;
  }else{
    const reject=c.mode==='REVIEW'&&choice.action==='REJECT',slot=c.slots?.get(choice.slot);
    if(!reject&&(!slot||slot.status!=='AVAILABLE'||slot._ic_generation!==v.generation)){out.textContent='Reload and choose an available slot.';return}
    if(c.mode==='ASSIGN'){
      name='orl_booking_assign_existing';args={p_request_id:v.request_id,p_target_slot:choice.slot,p_expected_version:v.request_version,p_generation:v.generation};
    }else{
      name='orl_booking_move_review';args={p_move_id:v.id,p_action:choice.action,p_target_slot:reject?null:choice.slot,p_expected_move_version:v.move_version,p_expected_request_version:v.request_version,p_generation:v.generation};
    }
    confirmation=reject?'Reject only this move request? The original booking remains unchanged.':c.mode==='ASSIGN'?
      `${v.status==='CONFIRMED'?'Approve and assign this pending request':'Assign this approved request'} to ${formatSystemDate(slot.date)}, ${slot.type==='SPECIAL'?'Special':'Main'} Slot ${slot.number}?${v.status==='CONFIRMED'?' Approval and slot assignment will be saved together.':''} The postpone count stays unchanged.`:
      `Approve ${v.action} to ${formatSystemDate(slot.date)}, ${slot.type} S${slot.number}?`;
  }
  if(!confirm(confirmation)||!bookingAlive(c))return;
  if(choice.date&&isPastOtDate(choice.date)||choice.slot&&isPastOtDate(c.slots?.get(choice.slot)?.date)){out.textContent='Past OT dates are closed to new bookings. Choose today or a future date.';return}c.used=true; // Lost responses must be reconciled by a fresh read, never retried here.
  c.box.querySelectorAll('button,input,textarea').forEach(el=>el.disabled=true);out.textContent='Saving…';
  try{
    const result=await rpc(name,{p_session_token:c.owner,...args});
    if(!bookingAlive(c))return;
    if(c.mode==='ASSIGN'?result!=='CONFIRMED':!result||result.request_id!==v.request_id||result.generation!==v.generation||!bookingUuid(result.id)
      ||(c.mode==='REQUEST'?(result.status!=='PENDING'||result.target_date!==args.p_target_date):
        (result.id!==v.id||result.status!==(choice.action==='REJECT'?'REJECTED':'APPROVED')||(choice.action==='APPROVE'&&result.target_slot_id!==choice.slot))))throw Error('Result not confirmed.');
    closeModal();bookingContext=null;
    toast(c.mode==='ASSIGN'?(v.status==='CONFIRMED'?'Request approved and assigned to the selected OT slot.':'Approved request assigned to the selected OT slot.')+' Postpone count unchanged.':c.mode==='REQUEST'?'Move request submitted. The original booking remains in place.':choice.action==='REJECT'?'Move request rejected. Original booking unchanged.':'Booking moved successfully.');
    go(bookingAdmin()?'management':'requests');
  }catch(e){
    if(!bookingAlive(c))return;
    out.textContent=e.message+' Close this form and refresh Request Management / My Requests to check the result before another action. Do not repeat the submission blindly.';
  }
}
function bookingCurrentSlot(move,row){
  // A historical request can outlive the original booking or a database restore.
  if(!move.request_id||!row||row.status==='DRAFT'||(move.generation&&row._ic_generation&&move.generation!==row._ic_generation)){
    return 'Current OT slot: unavailable';
  }
  const state=typeof caseStatusLabel==='function'?caseStatusLabel(row):row.status;
  const heading='<span>Current OT slot</span>';
  const badge=state?' '+status(state):'';
  if(!row.assigned_slot_id)return heading+'Not assigned'+badge;
  if(!row.ot_date||!row.slot_number||!['MAIN','SPECIAL'].includes(row.slot_type))return heading+'Unavailable'+badge;
  const slot=row.slot_type==='SPECIAL'?'Special':'Main';
  const changed=move.status==='APPROVED'&&move.target_slot_id&&move.target_slot_id!==row.assigned_slot_id;
  return `${heading}<strong>${esc(formatSystemDate(row.ot_date))} · ${slot} Slot ${esc(row.slot_number)}</strong>${badge}
    ${changed?'<small>Booking changed after this move was approved.</small>':''}`;
}
async function loadBookingMoves(bookings=[]){
  const box=$('#bookingMoves'),owner=token;if(!box)return;
  const read=++bookingMoveRead,filter=$('#rf')?.value||'',query=$('#rq')?.value.trim().toLowerCase()||'';
  const current=()=>read===bookingMoveRead&&token===owner&&box.isConnected;
  const count=$('#moveCount');
  if(count)count.textContent='';
  bookingMoves=[];bookingMoveOwner=null;box.textContent='Loading move requests…';
  try{
    const [moves,requests]=await Promise.all([
      rpc('orl_booking_move_list',{p_session_token:owner}),
      Promise.resolve(bookings).catch(()=>[])
    ]);
    if(!current())return;
    if(!Array.isArray(moves))throw Error('Unable to read move requests.');
    const rows=moves.filter(v=>(!filter||v.status===filter)&&(!query||managementMatches(query,v.patient_name,v.mrn,v.request_number,v.surgery)));
    const byId=new Map();
    for(const row of requests)if(row.id)byId.set(row.id,row);
    bookingMoves=rows;bookingMoveOwner=owner;
    if(count)count.textContent=rows.length+' move request'+(rows.length===1?'':'s');
    const explanation=rows.length?'<p>The status below refers to the move request. Check Current OT slot for the latest booking.</p>':'';
    box.innerHTML='<h3>Move Requests ('+rows.length+')</h3>'+explanation+rows.map(v=>`<article>${bookingPatient(v)}<small>Requested move</small><b>${esc(formatSystemDate(v.from_date))} → ${esc(formatSystemDate(v.target_date))}</b> · ${esc(v.action)} · ${status(v.status)}<div class="move-current">${bookingCurrentSlot(v,byId.get(v.request_id))}</div><small>Requested by ${esc(v.requested_by_name)} · ${esc(v.reason)}</small>${v.reviewed_by_name?`<small>Reviewed by ${esc(v.reviewed_by_name)}</small>`:''}${bookingAdmin()&&v.status==='PENDING'&&bookingUuid(v.id)?`<button type="button" class="mini" onclick="reviewBookingMove('${v.id}')">Review &amp; Choose Slot</button>`:''}</article>`).join('')+(rows.length?'':'<p>No move requests.</p>');
  }catch(e){if(current()){if(count)count.textContent='Move requests unavailable';box.textContent='Move requests unavailable: '+e.message}}
}
function reviewBookingMove(id){
  if(!bookingAdmin()||bookingMoveOwner!==token)return;
  const view=bookingMoves.find(v=>v.id===id&&v.status==='PENDING');if(!view){toast('Refresh Move Requests before reviewing.');return}
  modal('<h2>Review Booking Move</h2><div id="bookingEditor"></div>');
  const c={mode:'REVIEW',owner:token,box:$('#bookingEditor'),view,used:false,sequence:0};bookingContext=c;bookingRenderPicker(c);
}
