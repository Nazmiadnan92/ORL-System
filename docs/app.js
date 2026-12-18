const cfg=window.ORL_CONFIG||{},$=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
let token=sessionStorage.getItem('orl_session_token')||'',user=null,pendingRequest=null,currentPage='dashboard',holidayViewYear=new Date().getFullYear();
const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
const themes=[{id:'TAUPE',name:'Warm Taupe',primary:'#815854',secondary:'#F9EBDE'},{id:'RUBY',name:'Ruby Gold',primary:'#A4193D',secondary:'#FFDFB9'},{id:'ROSE',name:'Rose Slate',primary:'#6A7BA2',secondary:'#FFDFDE'},{id:'PURPLE',name:'Emerald Ivory',primary:'#157246',secondary:'#F5EFE6'},{id:'OCEAN',name:'Ocean Blue',primary:'#0063B2',secondary:'#9CC3D5'}];
const passwordRuleText='Use 8–14 characters with at least one uppercase letter, one lowercase letter and one number.';
function passwordPolicy(value){return {length:value.length>=8&&value.length<=14,upper:/[A-Z]/.test(value),lower:/[a-z]/.test(value),number:/[0-9]/.test(value)}}
function passwordPolicyValid(value){return Object.values(passwordPolicy(value)).every(Boolean)}
function passwordRequirementsMarkup(){return `<div class="password-help">${passwordRuleText}<ul class="password-rules"><li data-rule="length">8–14 characters</li><li data-rule="upper">One uppercase letter</li><li data-rule="lower">One lowercase letter</li><li data-rule="number">One number</li><li data-rule="match">Passwords match</li></ul></div>`}
function bindPasswordRequirements(form){const password=form?.elements.new_password,confirmPassword=form?.elements.confirm_password;if(!password||!confirmPassword)return;const refresh=()=>{const state=passwordPolicy(password.value);Object.entries(state).forEach(([rule,valid])=>form.querySelector(`[data-rule="${rule}"]`)?.classList.toggle('valid',valid));form.querySelector('[data-rule="match"]')?.classList.toggle('valid',!!confirmPassword.value&&password.value===confirmPassword.value)};password.addEventListener('input',refresh);confirmPassword.addEventListener('input',refresh);refresh()}
// Escape HTML text and quoted HTML attributes. Never use this to build JavaScript.
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function legacyRpc(name,args={}){const r=await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${name}`,{method:'POST',headers:{'Content-Type':'application/json',apikey:cfg.supabaseAnonKey,Authorization:`Bearer ${cfg.supabaseAnonKey}`},body:JSON.stringify(args)});let data=null;try{data=await r.json()}catch{}if(!r.ok)throw new Error(data?.message||'Unable to connect to the ORL database.');return data}
let protectedIcClientPromise;
function protectedIcEnabled(){return cfg.icProtectionEnabled===true}
function protectedIcClient(){
  if(!protectedIcClientPromise)protectedIcClientPromise=import('./ic-client.mjs?v=086').then(module=>{
    const send=module.createIcTransport({baseUrl:cfg.supabaseUrl,publishableKey:cfg.supabaseAnonKey,session:()=>token});
    let owner,manager;
    const getManager=()=>{
      if(!user?.user_id)throw new Error('Please sign in again.');
      if(owner!==user.user_id){
        owner=user.user_id;const key='orl-pending-create:'+new URL(cfg.supabaseUrl).hostname+':'+owner;
        manager=module.createPendingCreation({storage:localStorage,key,send,session:()=>token,withLock:fn=>{
          if(!navigator.locks)throw new Error('This browser cannot safely recover a save. Please use an updated browser.');
          return navigator.locks.request(key,{ifAvailable:true},lock=>{
            if(!lock)throw new Error('Another tab is processing a save. Please wait and check again.');
            return fn();
          });
        }});
      }
      return manager;
    };
    const creation={create:data=>getManager().create(data),pending:()=>getManager().pending(),
      resolve:()=>getManager().resolve(),confirm:(id,generation)=>getManager().confirm(id,generation),
      assign:(id,slot,generation)=>getManager().assign(id,slot,generation),acknowledge:id=>getManager().acknowledge(id)};
    return {...module,creation,route:module.createIcRpcRouter({send,legacy:legacyRpc,session:()=>token,creation})};
  });
  return protectedIcClientPromise;
}
async function rpc(name,args={}){
  const finish=typeof window==='object'?window.orlUi?.begin():null;
  try{
  const maintenance=typeof window==='object'?window.orlMaintenance:null;
  await maintenance?.before(name);
  if(name==='orl_get_deletions')window._deletionRows=[];
  let result;
  try{result=!protectedIcEnabled()?await legacyRpc(name,args):await (await protectedIcClient()).route(name,args)}
  catch(error){
    await maintenance?.failed();
    const message=typeof window==='object'?window.orlUi?.message(error):null;
    if(message&&message!==error.message)throw new Error(message);
    throw error;
  }
  maintenance?.after(name);
  if(name==='orl_get_deletions')window._deletionRows=result;
  if((name==='orl_get_schedule'||name==='orl_booking_move_dates')&&typeof dayNoteData!=='undefined'&&dayNoteData){
    result=await dayNoteData.enrich(result,args);
    if(args.p_session_token!==token)throw new Error('Your session changed. Please sign in again.');
    maintenance?.after(name);
  }
  return result;
  }finally{finish?.()}
}
const dayNoteData=window.OrlDayNoteData?.create({getContext:()=>({token,role:user?.role,protected:protectedIcEnabled()}),call:rpc});
window.orlDayNotes?.configure({getContext:()=>({token,role:user?.role}),read:args=>dayNoteData.read(args),save:args=>dayNoteData.save(args),
  modal,closeModal,toast,formatDate:formatSystemDate,refresh:async({owner})=>{if(token===owner&&currentPage==='schedule')await reloadSchedule()}});
function configureProtectedIcForm(form,record,canEdit){
  if(!protectedIcEnabled())return;
  form._icGeneration=record._ic_generation;
  form._icEditVersion=record._ic_edit_version;
  const input=form.elements.patient_ic;
  // Hide synchronously, including while the module is loading or unavailable.
  input.value='';input.disabled=true;input.required=false;
  input.placeholder=maskPatientIc(record.patient_ic_masked||record.patient_ic);
  const initialAge={age:form.elements.age.value,months:form.elements.age_months.value};
  form._icReady=protectedIcClient().then(client=>{
    form._icCollect=client.bindProtectedIcField(form,{canEdit,masked:input.placeholder,onModeChange:replace=>{
      if(replace){input.dispatchEvent(new Event('input',{bubbles:true}))}
      else{
        form.elements.age.value=initialAge.age;form.elements.age_months.value=initialAge.months;
        form.elements.age.readOnly=!canEdit;form.elements.age_months.readOnly=!canEdit;
        delete form.elements.age.dataset.auto;delete form.elements.age_months.dataset.auto;
      }
    }});
    return form._icCollect;
  }).catch(()=>{toast('Protected IC controls unavailable. Close this form and try later.');return null});
}
async function protectedIcArgs(form,data){
  if(!protectedIcEnabled())return {p_data:data};
  const collect=await form._icReady;
  if(!collect)throw new Error('Protected IC controls are not ready. Reopen the form.');
  const choice=collect(data);
  if(typeof form._icGeneration!=='string'||!/^[0-9a-f-]{36}$/i.test(form._icGeneration))throw new Error('Reload the schedule and reopen this form.');
  if(typeof form._icEditVersion!=='string'||!form._icEditVersion)throw new Error('The patient record version is missing. Reload the schedule and reopen this form.');
  return {p_data:choice.data,p_ic_mode:choice.ic_mode,p_generation:form._icGeneration,p_expected_version:form._icEditVersion};
}
async function carryProtectedIcChoice(form,args){
  const collect=await form?._icReady;
  if(!collect)throw new Error('Protected IC controls are not ready. Reopen Postpone.');
  collect.restore({ic_mode:args.p_ic_mode,data:args.p_data});
  form._icGeneration=args.p_generation;
  form._icEditVersion=args.p_expected_version;
}
async function showPendingCreation(form){
  if(!protectedIcEnabled())return false;
  const client=await protectedIcClient(),id=client.creation.pending(),owner=token;
  form.querySelector('.pending-create-recovery')?.remove();
  if(!id)return false;
  const box=document.createElement('div');box.className='card pending-create-recovery';
  const message=document.createElement('p'),button=document.createElement('button');
  message.textContent='A previous save needs checking. Reference: '+id+'. Do not enter a second request yet.';
  button.type='button';button.textContent='Check Previous Save';
  box.append(message,button);form.prepend(box);
  const checkSaved=async()=>{
    button.disabled=true;
    try{
      if(token!==owner)throw new Error('Please sign in again.');
      const result=await client.creation.resolve();
      if(token!==owner)throw new Error('Please sign in again.');
      if(!result||result.outcome==='CANCELLED'){
        message.textContent='No request was saved under this reference. The old attempt is blocked; you may submit again.';
        button.remove();return;
      }
      if(result.outcome!=='CREATED')throw new Error('The record is no longer available. Ask Webmaster to review this reference; do not resubmit.');
      message.textContent='The previous request was saved. Resume it without creating another record.';
      button.textContent='Resume Saved Request';
      button.onclick=async()=>{
        button.disabled=true;
        try{
          if(token!==owner)throw new Error('Please sign in again.');
          // DRAFT confirmation uses the reviewed generation, not a fresh check
          // that could silently approve a snapshot changed by Restore.
          const latest=result.status==='DRAFT'?result:await client.creation.resolve();
          if(token!==owner)throw new Error('Please sign in again.');
          if(latest?.outcome!=='CREATED')throw new Error('Saved state changed. Ask Webmaster to review.');
          if(latest.requested_ot_date){
            await client.creation.acknowledge(latest.request_id);
            if(token!==owner)return;
            pendingRequest=null;closeModal();go('requests');toast('Opened the saved OT date request.');
            return;
          }
          if(latest.status==='DRAFT'){
            if(result.status!=='DRAFT')throw new Error('Saved state changed. Check Previous Save again.');
            await rpc('orl_confirm_request',{p_session_token:token,p_request_id:latest.request_id,p_generation:result.generation});
          }
          else if(latest.assigned||!['CONFIRMED','APPROVED'].includes(latest.status))await client.creation.acknowledge(latest.request_id);
          pendingRequest=!latest.assigned&&['DRAFT','CONFIRMED','APPROVED'].includes(latest.status)?latest.request_id:null;
          closeModal();schedule();toast('Opened the saved request. No new request was created.');
        }catch(error){message.textContent=error.message;button.textContent='Check Previous Save';button.onclick=checkSaved;button.disabled=false}
      };
    }catch(error){message.textContent=error.message}
    finally{button.disabled=false}
  };
  button.onclick=checkSaved;
  return true;
}
let toastTimer;
function toast(s){
  const box=$('#toast');box.textContent=window.orlUi?.message(s)||s;
  box.classList.add('show');clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>box.classList.remove('show'),3200);
}
let modalDirty=false;
function modal(html){
  $('#modalDiscard')?.remove();modalDirty=false;
  $('#modalBody').innerHTML=html;$('#modal').hidden=false;
}
function closeModal(){
  if(window._icRevealHide)window._icRevealHide();
  $('#modalDiscard')?.remove();modalDirty=false;
  $('#modalBody').textContent='';$('#modal').hidden=true;
}
function guardModalClose(event){
  const button=event.target.closest('button');
  if(!modalDirty||!button||button.closest('#modalDiscard'))return;
  if(!button.classList.contains('close')&&!/^(cancel|close)$/i.test(button.textContent.trim()))return;
  event.preventDefault();event.stopImmediatePropagation();
  if($('#modalDiscard'))return;
  const overlay=document.createElement('div');
  overlay.id='modalDiscard';overlay.className='modal-discard';
  overlay.innerHTML='<section role="alertdialog" aria-label="Unsaved changes"><h3>You have unsaved changes.</h3><p>Discard changes?</p><div class="actions"><button type="button" class="secondary">Continue Editing</button><button type="button" class="danger">Discard Changes</button></div></section>';
  $('#modal').append(overlay);
  const [keep,discard]=overlay.querySelectorAll('button');
  keep.onclick=()=>{overlay.remove();button.focus()};
  discard.onclick=()=>{overlay.remove();modalDirty=false;if(button.isConnected)button.click()};
  keep.focus();
}
function markModalDirty(event){
  if(event.isTrusted&&event.target.matches('input,textarea,select')&&!event.target.closest('#quickPatientSearch'))modalDirty=true;
}
function openQuickPatientSearch(){
  if(!token||!user||user.must_change_password||window.orlMaintenance?.blocked()||!$('#modal').hidden)return;
  const owner=token;
  modal('<h2>Quick Patient Search</h2><form id="quickPatientSearch" class="toolbar"><label class="grow">MRN, IC / Passport or Patient Name<input name="query" autocomplete="off" required></label><button class="primary">Search</button></form><div id="quickPatientResults" aria-live="polite"></div>');
  const form=$('#quickPatientSearch'),box=$('#quickPatientResults'),input=form.elements.query,button=form.querySelector('button');
  input.focus();
  form.onsubmit=async event=>{
    event.preventDefault();const query=input.value.trim();if(!query||button.disabled)return;
    button.disabled=true;box.textContent='Searching…';
    try{
      const rows=await rpc('orl_find_patient_search',{p_session_token:owner,p_search:query});
      if(owner!==token||!box.isConnected)return;
      box.innerHTML=rows.length?`<p class="muted">${rows.length} matching record(s)</p>`+rows.map(r=>`<article class="quick-patient-card"><b>${esc(patientNameCase(r.patient_name))}</b><small>MRN: ${esc(clinicalUpper(r.mrn))} · IC: ${esc(maskPatientIc(r.patient_ic))}</small><b>${esc(clinicalUpper(r.surgery))}</b><span>${esc(clinicalUpper(r.diagnosis))}</span><div class="quick-patient-footer">${r.ot_date?`<span>${esc(formatSystemDate(r.ot_date))} · ${r.slot_type==='SPECIAL'?'Special':'Main'} Slot ${esc(r.slot_number)}</span>`:'<span>Not assigned</span>'}${status(requestManagementStatus(r,user.role!=='STAFF'))}</div>${r.ot_date?'<button type="button" class="secondary" data-quick-view>View OT →</button>':''}</article>`).join(''):'<p class="muted">No patient record found.</p>';
      const scheduled=rows.filter(r=>r.ot_date);
      box.querySelectorAll('[data-quick-view]').forEach((view,i)=>{view.onclick=()=>{
        if(owner!==token||!box.isConnected)return;
        closeModal();jumpToRequest(scheduled[i].ot_date,scheduled[i].id);
      }});
    }catch(error){if(owner===token&&box.isConnected)box.textContent=error.message}
    finally{if(owner===token&&form.isConnected)button.disabled=false}
  };
}
function head(title,sub=''){return `<h1 class="title">${title}</h1><p class="sub">${sub}</p>`}
function field(label,name,type='text',wide=''){return `<div class="field ${wide}"><label>${label}<input name="${name}" type="${type}" required></label></div>`}
function status(v){const known=['DRAFT','CONFIRMED','PENDING','APPROVED','REJECTED','SCHEDULED','COMPLETED','CANCELLED','AVAILABLE','RESERVED','CLOSED','ACTIVE','HOLIDAY','PAST'];return `<span class="badge${known.includes(v)?' '+v:''}">${esc(v)}</span>`}
function requestManagementStatus(r,admin){return (admin||r.requested_ot_date&&!r.assigned_slot_id)&&r.status==='CONFIRMED'?'PENDING':r.status}
function requestedOtDateLabel(r){
  return r.requested_ot_date?`<small class="admit">Requested: ${esc(formatSystemDate(r.requested_ot_date))}</small>`:'';
}
function requestSlotCard(r,admin){if(!r.ot_date)return '<span class="request-slot-empty">Not assigned</span>'+requestedOtDateLabel(r);const state=requestManagementStatus(r,admin),tone=state==='PENDING'?'pending':['SCHEDULED','APPROVED'].includes(state)?'approved':state==='CANCELLED'?'cancelled':'neutral',type=r.slot_type==='SPECIAL'?'Special':'Main';return `<button type="button" class="request-slot-card ${tone}" onclick="jumpToRequest('${r.ot_date}','${r.id}')" title="View patient in OT Schedule"><span>📅 ${formatSystemDate(r.ot_date)}</span><small>${type} Slot ${esc(r.slot_number)}</small></button>${requestedOtDateLabel(r)}`}
function admissionDate(ot,holidays=[]){let d=new Date(ot+'T12:00:00');d.setDate(d.getDate()-2);const blocked=new Set(holidays.map(x=>x.holiday_date));while([5,6].includes(d.getDay())||blocked.has(d.toISOString().slice(0,10)))d.setDate(d.getDate()-1);return d.toISOString().slice(0,10)}
function go(page,...args){if(window.orlMaintenance?.blocked()){window.orlMaintenance.paint();return}if(user?.must_change_password){showRequiredPasswordChange();return}currentPage=page;$$('#nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));$('#pageTitle').textContent=$(`#nav [data-page="${page}"]`)?.textContent.replace(/^[^A-Za-z]+/,'')||'';document.body.classList.remove('menu-open');return ({dashboard,schedule,submit,requests,account,management,postponed,deletions,holidays,users,audit,settings,database,statistics}[page]||dashboard)(...args)}
async function dashboard(){const c=$('#content');c.innerHTML=head('Welcome, '+esc(user.display_name),'ORL operating theatre overview.')+'<div class="card empty ui-loading-card" role="status">Loading dashboard…</div>';try{const d=await rpc('orl_get_dashboard',{p_session_token:token});c.innerHTML=head('Welcome, '+esc(user.display_name),'ORL operating theatre overview.')+`<div class="cards"><div class="card stat"><b>${d.draft}</b><span>Draft</span></div><div class="card stat"><b>${d.confirmed}</b><span>Confirmed / Reserved</span></div><div class="card stat"><b>${d.scheduled}</b><span>Scheduled</span></div><div class="card stat"><b>${d.upcoming_ot}</b><span>Upcoming OT Days</span></div></div><section class="block"><h2>Quick Actions</h2><div class="card actions"><button class="primary" onclick="go('submit')">Submit New Request</button><button class="secondary" onclick="go('schedule')">View OT Schedule</button></div></section>`}catch(e){c.innerHTML+=`<div class="card empty">${esc(e.message)}</div>`}}
function malaysiaToday(){
  const values=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
  return {year:+values.year,month:+values.month,day:+values.day,iso:`${values.year}-${values.month}-${values.day}`};
}
function savedScheduleView(){try{const value=JSON.parse(sessionStorage.getItem('orl_schedule_view')||'null');return value&&Number.isInteger(value.year)&&Number.isInteger(value.month)?value:null}catch{return null}}
function rememberScheduleView(year,month){window._scheduleYM={year,month};sessionStorage.setItem('orl_schedule_view',JSON.stringify({year,month}))}
function scheduleYearBoxes(selectedYear){const current=malaysiaToday().year;return Array.from({length:5},(_,index)=>current+index).map(year=>`<button type="button" class="year-box ${year===selectedYear?'active':''}" onclick="selectScheduleYear(${year})">${year}</button>`).join('')}
function selectScheduleYear(year){return schedule(year,window._scheduleYM?.month||malaysiaToday().month)}
function showCurrentScheduleMonth(){const current=malaysiaToday();return schedule(current.year,current.month)}
function adjacentOtMonth(year,month,step){
  const date=new Date(year,month-1+step,1),y=date.getFullYear();
  return y>=2026&&y<=2100?{year:y,month:date.getMonth()+1}:null;
}
function scheduleMonthFooter(y,m){
  return `<nav class="schedule-month-footer" aria-label="OT schedule month navigation"><button type="button" class="secondary" onclick="changeOtMonth(-1)" ${adjacentOtMonth(y,m,-1)?'':'disabled'}>← Previous Month</button><strong>${months[m-1]} ${y}</strong><button type="button" class="secondary" onclick="changeOtMonth(1)" ${adjacentOtMonth(y,m,1)?'':'disabled'}>Next Month →</button></nav>`;
}
async function changeOtMonth(step){
  if(![-1,1].includes(step))return;
  const view=window._scheduleYM;if(!view)return;
  const next=adjacentOtMonth(view.year,view.month,step);if(!next)return;
  const owner=token,loading=schedule(next.year,next.month),list=$('#scheduleList');
  if(!await loading||token!==owner||!list?.isConnected||$('#scheduleList')!==list)return;
  if(currentPage==='schedule')requestAnimationFrame(()=>{
    if(token!==owner||!list.isConnected||$('#scheduleList')!==list)return;
    const header=document.querySelector('main header')||document.querySelector('header');
    window.scrollTo({top:Math.max(0,list.getBoundingClientRect().top+window.scrollY-(header?.getBoundingClientRect().height||64)-12),behavior:'smooth'});
  });
}
async function schedule(year,month){
  const current=malaysiaToday(),saved=savedScheduleView(),y=Number(year)||saved?.year||current.year,m=Number(month)||saved?.month||current.month,c=$('#content'),owner=token;
  rememberScheduleView(y,m);
  window._schedule=[];window._specialOtDays=[];window._holidays=[];
  c.innerHTML=head('OT Schedule')+`<div class="schedule-navigation card"><div class="year-navigation"><span class="schedule-label">Year</span><div class="year-boxes">${scheduleYearBoxes(y)}</div></div><div class="schedule-shortcuts"><button class="secondary" onclick="showCurrentScheduleMonth()">Today / Current Month</button><button id="nearestAvailableBtn" class="primary" onclick="findNearestAvailableSlot(this)">Nearest Available Slot</button></div><div class="schedule-info">OT Days: <b>Sunday & Wednesday</b> &nbsp;|&nbsp; Main Slots: <b>${y===2026?10:5}</b> &nbsp;|&nbsp; Special Slots: <b>2</b></div></div><div id="monthTabs" class="month-tabs"></div><div id="specialDays"></div><div id="scheduleList" class="schedule old-style"><div class="card empty ui-loading-card" role="status">Loading…</div></div>`;
  c.insertAdjacentHTML('beforeend',scheduleMonthFooter(y,m));
  $$('#content .admin').forEach(x=>x.hidden=user.role==='STAFF');
  const list=$('#scheduleList'),read=Symbol('schedule read');
  list._scheduleRead=read;
  const stillCurrent=()=>token===owner&&list.isConnected&&$('#scheduleList')===list&&list._scheduleRead===read
    &&window._scheduleYM?.year===y&&window._scheduleYM?.month===m;
  try{
    const [rows,hs,counts,specials]=await Promise.all([rpc('orl_get_schedule',{p_session_token:owner,p_year:y,p_month:m}),rpc('orl_list_holidays',{p_session_token:owner}),rpc('orl_get_year_month_counts',{p_session_token:owner,p_year:y}),rpc('orl_get_special_ot_days',{p_session_token:owner,p_year:y})]);
    if(!stillCurrent())return false;
    window._schedule=rows;window._specialOtDays=specials;rememberScheduleView(y,m);window._holidays=hs;
    $('#monthTabs').innerHTML=scheduleMonthTabs(counts,y,m);
    $('#specialDays').innerHTML=renderSpecialDays(specials);
    list.innerHTML=rows.map(s=>scheduleCard(s,hs)).join('')||'<div class="card empty">No OT sessions for this month.</div>';
    return true;
  }catch(e){if(stillCurrent())list.innerHTML=`<div class="card empty">${esc(e.message)}</div>`;return false}
}
async function findNearestAvailableSlot(button){
  const current=malaysiaToday(),originalText=button?.textContent||'Nearest Available Slot';
  const owner=token,initialList=$('#scheduleList'),stillCurrent=()=>token===owner&&initialList?.isConnected&&$('#scheduleList')===initialList;
  if(button){button.disabled=true;button.textContent='Searching…'}
  try{
    for(let year=current.year;year<current.year+5;year++){
      const counts=await rpc('orl_get_year_month_counts',{p_session_token:owner,p_year:year}),firstMonth=year===current.year?current.month:1;
      if(!stillCurrent())return;
      for(let month=firstMonth;month<=12;month++){
        if(!Number(counts.find(item=>item.month===month)?.available||0))continue;
        const rows=await rpc('orl_get_schedule',{p_session_token:owner,p_year:year,p_month:month});
        if(!stillCurrent())return;
        const found=rows.find(item=>item.ot_date>=current.iso&&item.status==='ACTIVE'&&item.slots.some(slot=>slot.status==='AVAILABLE'&&(user.role!=='STAFF'||slot.type==='MAIN')));
        if(!found)continue;
        const loading=schedule(year,month),list=$('#scheduleList');
        if(!await loading||token!==owner||!list?.isConnected||$('#scheduleList')!==list)return;
        setTimeout(()=>{if(token!==owner||!list.isConnected||$('#scheduleList')!==list)return;const card=document.getElementById('d-'+found.ot_date);if(!card)return;card.scrollIntoView({behavior:'smooth',block:'center'});card.classList.add('date-highlight');const slot=card.querySelector('.collapsed-slot.available');if(slot)slot.classList.add('nearest-slot-highlight')},100);
        toast(`Nearest available slot: ${formatSystemDate(found.ot_date)}.`);return;
      }
    }
    toast('No available OT slot was found within the next five years.');
  }catch(error){if(stillCurrent())toast(error.message)}finally{if(button){button.disabled=false;button.textContent=originalText}}
}
function canPickSlot(sl,s){return !!pendingRequest&&s.status==='ACTIVE'&&!isPastOtDate(s.ot_date)&&sl.status==='AVAILABLE'&&(user.role!=='STAFF'||sl.type!=='SPECIAL')}
function patientAgeFromIc(ic,otDate){const n=String(ic||'').replace(/\D/g,'');if(n.length<6)return '—';const yy=+n.slice(0,2),mm=+n.slice(2,4),dd=+n.slice(4,6),at=new Date(otDate+'T12:00:00'),years=[1900+yy,2000+yy].filter(y=>y<=at.getFullYear());let best=null;for(const y of years){const d=new Date(y,mm-1,dd);if(d.getFullYear()===y&&d.getMonth()===mm-1&&d.getDate()===dd&&d<=at&&at.getFullYear()-y<=120)best=d}if(!best)return '—';let age=at.getFullYear()-best.getFullYear();if(at.getMonth()<best.getMonth()||(at.getMonth()===best.getMonth()&&at.getDate()<best.getDate()))age--;return age}
function scheduleCard(s,hs){const available=s.slots.filter(x=>x.status==='AVAILABLE').length,reserved=s.slots.filter(x=>x.status==='RESERVED').length,confirmed=s.slots.filter(x=>x.status==='CONFIRMED').length,admin=user.role!=='STAFF',preview=s.slots.map(x=>{const label=`${x.type==='SPECIAL'?'★':''}S${x.number}`,cls=`collapsed-slot ${x.request_status==='CANCELLED'?'cancelled':x.status.toLowerCase()}`;return canPickSlot(x,s)?`<button type="button" class="${cls} selectable" onclick="assignSlot('${x.id}')" title="Assign request to ${label}">${label}</button>`:`<span class="${cls}">${label}</span>`}).join('');return `<article class="session-card ${s.status.toLowerCase()}" id="d-${s.ot_date}"><div class="session-head"><div><div class="session-date">${esc(s.day_name)}, ${s.ot_date} ${status(s.status)} ${s.special_title?`<span class="badge">🏷️ ${esc(s.special_title)}</span>`:''} ${s.holiday_name?`<em>${esc(s.holiday_name)}</em>`:''}</div><div class="admit">Admission: ${admissionDate(s.ot_date,hs)}</div><div class="session-summary">${sessionAvailability(s)}<span>${confirmed} Confirmed</span>${reserved?`<span>${reserved} Reserved</span>`:''}</div></div><div class="session-controls">${admin?`<button class="mini" onclick="setTitle('${s.session_id}')">🏷️ Title</button>${s.status==='ACTIVE'?`<button class="danger mini" onclick="setSession('${s.session_id}','CANCELLED')">Cancel OT</button>`:`<button class="mini" onclick="setSession('${s.session_id}','ACTIVE')">Activate (Override)</button>`}`:''}<button class="session-toggle" onclick="toggleOT('${s.ot_date}',this)">View OT ▾</button></div></div><div class="collapsed-slots">${preview}</div><div class="slot-grid"><div class="slot-list-head"><span>Slot / Status</span><span>Patient / MRN / IC</span><span>Age</span><span>Phone</span><span>Diagnosis</span><span>Surgery / Procedure</span><span>Doctor / Specialist</span><span>Sub-specialty / Remark</span><span>Actions</span></div>${s.slots.map(sl=>slotCard(sl,s,admin)).join('')}</div></article>`}
function slotCard(sl,s,admin){const filled=!!sl.patient_name,label=(sl.type==='SPECIAL'?'★ Special Slot ':'Main Slot ')+sl.number,pick=pendingRequest&&s.status==='ACTIVE'&&!isPastOtDate(s.ot_date)&&sl.status==='AVAILABLE'&&(user.role!=='STAFF'||sl.type!=='SPECIAL'),cancelled=sl.request_status==='CANCELLED';return `<div class="slot-detail ${cancelled?'cancelled':sl.status.toLowerCase()}"><div class="slot-title"><span>${label}</span>${status(cancelled?'CANCELLED':sl.status)}</div>${filled?`<b class="patient">${esc(sl.patient_name)}</b><div class="patient-meta">IC: ${esc(sl.patient_ic)} &nbsp; MRN: ${esc(sl.mrn)}<br>Procedure: ${esc(sl.surgery)}<br>Diagnosis: ${esc(sl.diagnosis)}<br>Doctor: ${esc(patientNameCase(sl.doctor))} ${sl.specialist?` | Specialist: ${esc(patientNameCase(sl.specialist))}`:''}<br>${status(sl.sub_specialty)}<br>Phone: ${esc(sl.phone)}${sl.remark?`<br>Remark: ${esc(sl.remark)}`:''}</div>${sl.postpone_count?`<span class="badge">🔁 Postponed ×${sl.postpone_count}</span>`:''}`:''}<div class="slot-actions">${pick?`<button class="primary mini" onclick="assignSlot('${sl.id}')">Assign OT Slot</button>`:''}${filled?`<button class="mini" onclick="postponeSlot('${sl.id}')">Postpone</button>${admin&&sl.type==='MAIN'?`<button class="mini" onclick="reassignSlot('${s.session_id}','${sl.id}')">← Reassign</button>`:''}<button class="mini" onclick="editSlot('${sl.id}')">Edit</button>${admin?`<button class="danger mini" onclick="clearSlot('${sl.id}')">Clear</button>`:''}`:''}${admin&&!filled&&!pick?`<span class="muted">Available</span>`:''}</div></div>`}
function toggleOT(date,b){const card=document.getElementById('d-'+date),open=card.classList.toggle('open');b.textContent=open?'Hide OT ▴':'View OT ▾'}
function reloadSchedule(){return schedule(window._scheduleYM?.year||new Date().getFullYear(),window._scheduleYM?.month||1)}
let controlBusy=false;
async function scheduleControlSelection(id,scope){
  if(!protectedIcEnabled())return {args:{},summary:'',consume(){}};
  if(!['ADMIN','WEBMASTER'].includes(user.role))throw Error('Admin access required.');
  const s=(window._schedule||[]).find(s=>scope==='SESSION'?s.session_id===id:s.slots.some(sl=>sl.id===id));
  if(!s||s._ic_review_owner!==token||!s._ic_generation||s._ic_controlConsumed)throw Error('Reload the schedule and review again.');
  const owner=token,view=await rpc('orl_ic_control_view',{p_session_token:owner,p_scope:scope,p_id:id,p_generation:s._ic_generation});
  if(token!==owner||view.data?.session?.ot_date!==s.ot_date)throw Error('Reload the schedule and review again.');
  const slots=view.data.slots||[],occupied=slots.filter(x=>x.request_id).length;
  return {args:{p_control:view.context},summary:`\n${s.ot_date} — ${view.data.session.status}; ${occupied} occupied slot(s). Patient records are retained.`,
    consume(){s._ic_controlConsumed=true}};
}
async function setSession(id,state){
  if(controlBusy)return;controlBusy=true;const owner=token;
  try{const c=await scheduleControlSelection(id,'SESSION');if(!confirm(`${state==='CANCELLED'?'Cancel':'Activate'} this OT date?${c.summary}`))return;
    if(owner!==token)throw Error('Please sign in again.');c.consume();
    await rpc('orl_set_session',{p_session_token:owner,p_session_id:id,p_status:state,p_title:null,...c.args});if(owner===token)await reloadSchedule();
  }catch(e){toast(e.message)}finally{controlBusy=false}
}
async function setTitle(id){
  if(controlBusy)return;controlBusy=true;const owner=token;
  try{const c=await scheduleControlSelection(id,'SESSION'),title=prompt(`Special OT title:${c.summary}`);if(title===null)return;
    if(owner!==token)throw Error('Please sign in again.');c.consume();
    await rpc('orl_set_session',{p_session_token:owner,p_session_id:id,p_status:null,p_title:title,...c.args});if(owner===token)await reloadSchedule();
  }catch(e){toast(e.message)}finally{controlBusy=false}
}
let clearSlotBusy=false;
async function clearSlot(id){
  if(clearSlotBusy)return;
  if(user?.role!=='WEBMASTER'){toast('Webmaster access required.');return}
  const owner=token,protectedMode=protectedIcEnabled();
  const selected=(window._schedule||[]).flatMap(s=>s.slots).find(s=>s.id===id);
  const expected=selected?.request_id,generation=selected?._ic_generation;
  if(!expected||(protectedMode&&(selected._ic_review_owner!==owner||selected._ic_clearConsumed||!generation))){
    toast('Reload the schedule and select the patient again.');return;
  }
  if(!confirm('Unassign this patient from the OT slot? The request will remain Approved without a slot.'))return;
  try{
    if(token!==owner)throw Error('Please sign in again.');
    clearSlotBusy=true;
    if(protectedMode)selected._ic_clearConsumed=true;
    await rpc('orl_clear_slot_checked',{p_session_token:owner,p_slot_id:id,p_expected_request_id:expected,
      ...(protectedMode?{p_generation:generation}:{})});
    if(token!==owner)return;
    toast('OT slot cleared. Patient record retained.');await reloadSchedule();
  }catch(e){
    if(token!==owner)return;
    toast(e.message);
    if(!protectedMode&&e.message.includes('selected OT patient has changed'))await reloadSchedule();
  }finally{clearSlotBusy=false}
}
let cancelCaseBusy=false;
function canCancelScheduledCase(slot,day){
  return ['STAFF','ADMIN','WEBMASTER'].includes(user?.role)&&!!slot?.request_id&&!!day&&!isPastOtDate(day.ot_date)
    &&['RESERVED','CONFIRMED'].includes(slot.status)&&!['CANCELLED','COMPLETED'].includes(slot.request_status)
    &&slot.ot_hold!==true&&slot.deletion_status!=='PENDING';
}
async function cancelScheduledCase(id){
  if(cancelCaseBusy)return;
  const owner=token,protectedMode=protectedIcEnabled();
  const day=(window._schedule||[]).find(item=>item.slots.some(slot=>slot.id===id));
  const slot=day?.slots.find(item=>item.id===id);
  if(!canCancelScheduledCase(slot,day)||(protectedMode&&(slot._ic_review_owner!==owner||slot._ic_cancelConsumed
      ||!slot._ic_generation||!slot._ic_edit_version))){toast('Reload the schedule and review the case again.');return}
  const staff=user.role==='STAFF';
  const reason=prompt(staff?'Reason to request cancellation for this case (slot releases after approval):':'Reason to cancel this case and release the slot:');
  if(!reason?.trim()||token!==owner)return;
  const guards=protectedMode?{p_ic_mode:'KEEP',p_generation:slot._ic_generation,p_expected_version:slot._ic_edit_version}:{};
  cancelCaseBusy=true;
  if(protectedMode)slot._ic_cancelConsumed=true;
  try{
    await rpc('orl_edit_scheduled_request_checked',{p_session_token:owner,p_slot_id:id,p_action:'CANCEL',p_expected_request_id:slot.request_id,
      p_data:{cancel_reason:reason.trim()},...guards});
    if(token!==owner)return;
    toast(staff?'Cancellation requested. The slot stays booked until approval.':'Case cancelled. See Cancel Management for the record.');
    await reloadSchedule();
  }catch(error){if(token===owner)toast(error.message)}
  finally{cancelCaseBusy=false}
}
function changeOtDate(id){
  const selected=(window._schedule||[]).flatMap(day=>day.slots).find(slot=>slot.id===id);
  if(!selected?.request_id||['COMPLETED','CANCELLED'].includes(selected.request_status)){toast('Reload the schedule and select an active case.');return}
  modal(`<h2>Change OT Date</h2><div class="actions"><button type="button" class="mini" onclick="postponeSlot('${esc(id)}','EARLIER')">Move Earlier (Fast Track)</button><button type="button" class="mini" onclick="postponeSlot('${esc(id)}','LATER')">Move Later (Postpone)</button></div>`);
}
function postponeSlot(id,direction='LATER'){const all=(window._schedule||[]).flatMap(x=>x.slots),x=all.find(s=>s.id===id),session=(window._schedule||[]).find(s=>s.slots.some(a=>a.id===id)),y=window._scheduleYM.year,staff=user.role==='STAFF',crossOwner=staff&&x?.created_by!==user.user_id;if(!x?.request_id||!session||!['EARLIER','LATER'].includes(direction)||['COMPLETED','CANCELLED'].includes(x.request_status))return;const earlier=direction==='EARLIER';modal(`<h2>${earlier?'Move Earlier (Fast Track)':'Move Later (Postpone)'}</h2><div class="card">Original slot: <b>${session.ot_date} — ${x.type} Slot ${x.number}</b></div><form id="postponeForm">${staff?`<p class="edit-permission-note">${crossOwner?'This request was created by another user. You can move it to an available Main slot. Patient details stay unchanged, and the new slot requires Admin approval.':'Staff may edit Surgery / Procedure and Diagnosis only. The new Main slot requires Admin approval.'}</p>`:''}<h3>Patient Details${crossOwner?' (read-only)':staff?'':' (editable)'}</h3><div class="grid">${field('Patient IC','patient_ic')}${ageFields(staff)}${field('MRN','mrn')}${field('Patient Name','patient_name')}${field('Surgery / Procedure','surgery')}${field('Diagnosis','diagnosis')}${field('Doctor','doctor')}${field('Specialist','specialist')}${field('Sub-specialty','sub_specialty')}${field('Phone','phone')}<div class="field wide"><label>Remark<textarea name="remark"></textarea></label></div></div><h3>Move To New Date</h3><div class="toolbar"><label>New Year<select id="postYear">${[2026,2027,2028,2029,2030,2031].map(v=>`<option ${v===y?'selected':''}>${v}</option>`).join('')}</select></label><label>New Month<select id="postMonth">${months.map((v,i)=>`<option value="${i+1}">${v}</option>`).join('')}</select></label></div><div class="field"><label>${earlier?"Fast Track Reason":"Postpone Reason"}<input name="reason" maxlength="4096" required></label></div><div id="postSlots" class="card empty">Choose year and month.</div></form>`);['patient_ic','mrn','patient_name','surgery','diagnosis','doctor','specialist','sub_specialty','phone','remark'].forEach(k=>{$(`#postponeForm [name="${k}"]`).value=x[k]||''});const ageForm=$('#postponeForm');ageForm._postponeMoveOnly=crossOwner;ageForm._moveDirection=direction;ageForm._originalOtDate=session.ot_date;if(staff){for(const key of ['patient_ic','mrn','patient_name','surgery','diagnosis','doctor','specialist','sub_specialty','phone','remark'])ageForm.elements[key].readOnly=crossOwner||!['surgery','diagnosis'].includes(key);ageForm.elements.patient_ic.value=maskPatientIc(x.patient_ic);window._postponePatientIc=x.patient_ic}else window._postponePatientIc=null;ageForm.elements.age.value=x.age??'';ageForm.elements.age_months.value=x.age_months??'';if(!staff)bindAgeToIc(ageForm,new Date(session.ot_date+'T12:00:00'));bindClinicalFormatting(ageForm);configureProtectedIcForm(ageForm,x,!staff);$('#postMonth').value=window._scheduleYM.month;$('#postYear').onchange=loadPostponeSlots;$('#postMonth').onchange=loadPostponeSlots;window._postponeFrom=id;window._postponeExpected=x.request_id;loadPostponeSlots()}
function allowedMoveDate(form,date){
  if(!date||isPastOtDate(date))return false;
  return form._moveDirection==='EARLIER'?date<form._originalOtDate:date>form._originalOtDate;
}
async function loadPostponeSlots(){const form=$('#postponeForm'),y=+$('#postYear').value,m=+$('#postMonth').value,box=$('#postSlots'),owner=token,seq=window._postLoadSequence=(window._postLoadSequence||0)+1;box.innerHTML='Loading available slots…';try{const rows=await rpc('orl_get_schedule',{p_session_token:owner,p_year:y,p_month:m});if(token!==owner||!box.isConnected||seq!==window._postLoadSequence)return;const eligible=rows.filter(s=>s.status==='ACTIVE'&&allowedMoveDate(form,s.ot_date));window._postponeDates=new Map(eligible.flatMap(s=>s.slots.map(x=>[x.id,s.ot_date])));box.innerHTML=eligible.map(s=>`<div class="post-date ${s.special_title?'special-day':''}">${bookingDateHeading(s)}<small class="post-admission">Admission: ${esc(formatSystemDate(admissionDate(s.ot_date,window._holidays||[])))}</small>${window.orlDayNotes?.render(s)||''}<div class="slots">${s.slots.filter(x=>x.status==='AVAILABLE'&&(user.role!=='STAFF'||x.type!=='SPECIAL')).map(x=>`<button type="button" class="slot ${x.type==='SPECIAL'?'special':''}" onclick="completePostpone('${x.id}')">${x.type==='SPECIAL'?'★ Special':'Main'} S${x.number}</button>`).join('')||'<span class="muted">No available slots</span>'}</div></div>`).join('')||'No eligible OT dates in this month.'}catch(e){if(token===owner&&box.isConnected&&seq===window._postLoadSequence)box.textContent=e.message}}
let postponeBusy=false;
async function completePostpone(toId){
  if(postponeBusy)return;
  const destinationDate=window._postponeDates?.get(toId),owner=token;
  const form=$('#postponeForm');
  if(!form||!allowedMoveDate(form,destinationDate)){toast('Choose an available OT date in the selected direction.');return}
  const expected=window._postponeExpected,from=window._postponeFrom;
  if(!expected){toast('Refresh the schedule and select the patient again.');return}
  const d=Object.fromEntries(new FormData(form)),reason=d.reason;
  if(!reason?.trim()){toast('Please enter a reason for changing the OT date.');return}
  delete d.reason;
  if(user.role==='STAFF'){for(const key of Object.keys(d))if(form._postponeMoveOnly||!['surgery','diagnosis'].includes(key))delete d[key]}
  normalizeClinicalFields(d);postponeBusy=true;
  try{
    const icArgs=await protectedIcArgs(form,d);
    if(token!==owner||!form.isConnected)return;
    const result=await rpc('orl_move_postponed_checked',{p_session_token:owner,p_from_slot_id:from,p_to_slot_id:toId,...icArgs,p_reason:reason,p_expected_request_id:expected});
    if(token!==owner||!form.isConnected)return;
    if(!['RESERVED','CONFIRMED'].includes(result))throw Error('OT date change was not confirmed. Reload the schedule and review before retrying.');
    window._postponeExpected=null;window._postponePatientIc=null;closeModal();
    toast(result==='RESERVED'?'New slot reserved for Admin confirmation.':'Patient moved to the new OT slot.');
    await showPostponedPatient(destinationDate,expected,owner);
  }catch(e){
    if(token!==owner)return;
    toast(e.message);
    if(e.message.includes('selected OT patient has changed')){window._postponeExpected=null;window._postponePatientIc=null;closeModal();await reloadSchedule()}
  }finally{postponeBusy=false}
}
async function showPostponedPatient(date,requestId,owner){
  if(token!==owner)return false;
  const notice=()=>{if(token===owner)toast('The OT date change was saved, but the patient could not be shown at the new slot. Reload the schedule and check before trying again.')};
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'')){notice();return false}
  const [year,month]=date.split('-').map(Number);
  try{
    const loading=schedule(year,month),list=$('#scheduleList'),loaded=await loading;
    if(token!==owner||!list?.isConnected||$('#scheduleList')!==list||window._scheduleYM?.year!==year||window._scheduleYM?.month!==month)return false;
    if(!loaded){notice();return false}
    const session=(window._schedule||[]).find(s=>s.ot_date===date);
    // Same-day Main compaction may change the final slot; follow the request, not its old slot number.
    const slot=session?.slots.find(s=>s.request_id===requestId);
    const card=document.getElementById('d-'+date);
    const row=slot&&card?[...card.querySelectorAll('[data-request-id]')].find(r=>r.dataset.requestId===requestId):null;
    if(!row){notice();return false}
    card.classList.add('open');
    const button=card.querySelector('.session-toggle');if(button)button.textContent='Hide OT ▴';
    await new Promise(resolve=>requestAnimationFrame(resolve));
    if(token!==owner||!row.isConnected||$('#scheduleList')!==list)return false;
    const name=row.querySelector('.patient')||row;
    name.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center',inline:'nearest'});
    row.classList.remove('request-jump-highlight');void row.offsetWidth;row.classList.add('request-jump-highlight');
    setTimeout(()=>row.classList.remove('request-jump-highlight'),2600);
    return true;
  }catch{notice();return false}
}
let reassignSelection=null;
function reassignSlot(sessionId,fromId){
  reassignSelection=null;
  if(!user||!['ADMIN','WEBMASTER'].includes(user.role)){toast('Admin access required.');return}
  const session=(window._schedule||[]).find(x=>x.session_id===sessionId);
  const source=session?.slots.find(x=>x.id===fromId);
  if(!source?.request_id){toast('Refresh the schedule and select the patient again.');return}
  const sourceDone=source.request_status==='COMPLETED';
  const historicalRecord=slot=>!!slot.request_id&&['RESERVED','CONFIRMED'].includes(slot.status)&&['CONFIRMED','SCHEDULED','COMPLETED'].includes(slot.request_status)&&slot.deletion_status==='';
  const historicalCorrection=user.role==='WEBMASTER'&&protectedIcEnabled()&&isPastOtDate(session.ot_date)
    &&historicalRecord(source);
  if(sourceDone&&!historicalCorrection){toast('Only Webmaster can reassign a Done record on a past OT date.');return}
  const targets=session.slots.filter(x=>{
    if(x.id===fromId)return false;
    if(sourceDone||x.request_status==='COMPLETED')return historicalCorrection&&(x.request_id?historicalRecord(x):x.request_id===null&&!x.patient_name&&!x.request_status&&['AVAILABLE','CLOSED'].includes(x.status));
    return x.status!=='CLOSED'||(historicalCorrection&&x.request_id===null&&!x.patient_name);
  });
  if(!targets.length){toast('There are no eligible slots to reassign this patient to.');return}
  // Copy IDs at selection time; never replace these with a later schedule snapshot.
  reassignSelection={fromId,sourceRequestId:source.request_id,generation:source._ic_generation,owner:token,otDate:session.ot_date,sourceLabel:`${source.type==='SPECIAL'?'Special':'Main'} S${source.number}${sourceDone?' (Done)':''}`,targets:new Map(targets.map(x=>[x.id,x.request_id??null])),targetLabels:new Map(targets.map(x=>[x.id,`${x.type==='SPECIAL'?'Special':'Main'} S${x.number}${x.status==='CLOSED'?' (Closed)':x.request_status==='COMPLETED'?' (Done)':''}`])),closedTargets:new Set(targets.filter(x=>x.status==='CLOSED').map(x=>x.id)),doneTargets:new Set(targets.filter(x=>sourceDone||x.request_status==='COMPLETED').map(x=>x.id)),busy:false};
  modal(`<h2>↔ Reassign OT Slot</h2><p>Select another Main or Special slot on ${formatSystemDate(session.ot_date)}. If occupied, both patients will swap positions.</p>${window.orlDayNotes?.render(session)||''}${reassignSelection.closedTargets.size?'<p class="muted">Closed slots are available to Webmaster for historical corrections only. The vacated slot stays closed to new requests.</p>':''}${reassignSelection.doneTargets.size?'<p class="muted">Done records can only be reordered by Webmaster on this past OT date. Done status and completion details are preserved; past slots stay closed to new requests.</p>':''}<div class="slots">${targets.map(x=>`<button class="slot ${x.status.toLowerCase()}" onclick="swapSlot('${fromId}','${x.id}')">${x.type==='SPECIAL'?'★ Special':'Main'} S${x.number}${x.status==='CLOSED'?' — Closed · historical correction':x.patient_name?` — ${esc(patientNameCase(x.patient_name))}${x.request_status==='COMPLETED'?' · Done':''}`:' — Available'}</button>`).join('')}</div>`);
}
async function swapSlot(fromId,toId){
  const selection=reassignSelection;
  if(!selection||selection.fromId!==fromId||!selection.targets.has(toId)){toast('Refresh the schedule and select again.');return}
  if(selection.busy)return;
  selection.busy=true;
  try{
    if(protectedIcEnabled()&&selection.owner!==token)throw new Error('Please sign in again.');
    if(!user||!['ADMIN','WEBMASTER'].includes(user.role))throw new Error('Admin access required.');
    if(selection.closedTargets.has(toId)||selection.doneTargets.has(toId)){
      if(user.role!=='WEBMASTER'||!protectedIcEnabled()||selection.owner!==token||!isPastOtDate(selection.otDate))throw new Error('Reload the schedule. Only Webmaster can reorder Done records or correct a closed slot on a past OT date.');
      if(!confirm(`Reassign this patient from ${selection.sourceLabel} to ${selection.targetLabels.get(toId)} on ${formatSystemDate(selection.otDate)}? This is a historical correction on the same OT date. ${selection.targets.get(toId)===null?'The vacated slot will remain closed to new requests. ':'Both patients will swap positions. '}Done status, completion details, Hold status and postpone count will not change. Past slots stay closed to new requests.`))return;
      if(selection.owner!==token||user?.role!=='WEBMASTER'||!protectedIcEnabled())throw new Error('Please sign in again.');
    }
    await rpc('orl_swap_slots_checked',{p_session_token:token,p_from:fromId,p_to:toId,p_expected_from_request_id:selection.sourceRequestId,p_expected_to_request_id:selection.targets.get(toId),...(protectedIcEnabled()?{p_generation:selection.generation}:{})});
    if(selection.owner!==token){if(reassignSelection===selection)reassignSelection=null;return}
    reassignSelection=null;closeModal();toast('OT slots reassigned.');await reloadSchedule();
  }catch(e){
    if(selection.owner!==token){if(reassignSelection===selection)reassignSelection=null;return}
    if(protectedIcEnabled()||e.message.includes('selected OT slots have changed')){
      reassignSelection=null;closeModal();toast(e.message);await reloadSchedule();
    }else toast(e.message);
  }finally{selection.busy=false}
}
function editSlot(id){const all=(window._schedule||[]).flatMap(x=>x.slots),x=all.find(s=>s.id===id),session=(window._schedule||[]).find(s=>s.slots.some(a=>a.id===id));const expectedRequestId=x.request_id;modal(`<h2>Edit Slot ${session.ot_date} ${x.type} ${x.number}</h2><form id="editSlotForm"><div class="grid">${field('Patient IC','patient_ic')}${field('MRN','mrn')}${field('Patient Name','patient_name','text','wide')}${field('Surgery / Procedure','surgery','text','wide')}${field('Diagnosis','diagnosis','text','wide')}${field('Doctor','doctor')}${field('Specialist','specialist')}${field('Phone','phone')}${field('Sub-specialty','sub_specialty')}<div class="field"><label>Status<select name="action"><option value="CONFIRM">Confirm</option><option value="POSTPONE">Postpone</option><option value="CANCEL">Cancel</option></select><small>Confirm = patient stays in slot<br>Postpone = select a new slot<br>Cancel = record retained with red background</small></label></div><div class="field wide"><label>Remark<textarea name="remark"></textarea></label></div></div><div class="actions"><button class="primary">Save</button><button type="button" class="secondary" onclick="closeModal()">Cancel</button></div></form>`);['patient_ic','mrn','patient_name','surgery','diagnosis','doctor','specialist','sub_specialty','phone','remark'].forEach(k=>{$(`#editSlotForm [name="${k}"]`).value=x[k]||''});$('#editSlotForm').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target)),action=d.action;delete d.action;if(action==='POSTPONE'){closeModal();postponeSlot(id);return}try{await rpc('orl_edit_scheduled_request_checked',{p_session_token:token,p_slot_id:id,p_data:d,p_action:action,p_expected_request_id:expectedRequestId});closeModal();toast(action==='CANCEL'?'Patient cancelled; record retained.':'Patient details updated.');reloadSchedule()}catch(z){toast(z.message);if(z.message.includes('selected OT patient has changed')){closeModal();await reloadSchedule()}}}}
function submit(){const c=$('#content');c.innerHTML=head('Submit Request','All patient details are required except Remark. Enter the details, then select an available OT slot.')+`<form id="requestForm" class="card"><div class="grid">${field('Patient IC','patient_ic')}${field('MRN','mrn')}${field('Patient Name','patient_name')}${field('Surgery','surgery')}${field('Diagnosis','diagnosis')}${field('Doctor','doctor')}${field('Specialist','specialist')}<div class="field"><label>Sub-specialty<select name="sub_specialty" required>${subspecialtyOptions().map(v=>`<option>${esc(v)}</option>`).join('')}</select></label></div>${field('Phone','phone')}<div class="field wide"><label>Remark (optional)<textarea name="remark" rows="3"></textarea></label></div></div><div class="actions"><button class="primary">Confirm and Choose Slot</button><span id="formMsg"></span></div></form>`;$('#requestForm').onsubmit=async e=>{e.preventDefault();const btn=e.submitter,data=Object.fromEntries(new FormData(e.target)),required={patient_ic:'Patient IC',mrn:'MRN',patient_name:'Patient Name',surgery:'Surgery',diagnosis:'Diagnosis',doctor:'Doctor',specialist:'Specialist',sub_specialty:'Sub-specialty',phone:'Phone'},missing=Object.entries(required).find(([key])=>!String(data[key]||'').trim());if(missing){$('#formMsg').textContent=`${missing[1]} is required.`;e.target.elements[missing[0]]?.focus();return}Object.keys(data).forEach(key=>{if(typeof data[key]==='string')data[key]=data[key].trim()});btn.disabled=true;$('#formMsg').textContent='Saving…';try{const id=await rpc('orl_create_request',{p_session_token:token,p_data:data});await rpc('orl_confirm_request',{p_session_token:token,p_request_id:id});pendingRequest=id;toast('Request saved. Choose an available slot.');schedule()}catch(x){$('#formMsg').textContent=x.message;btn.disabled=false}}}
let assignSlotBusy=false;
async function assignSlot(id){
  if(assignSlotBusy)return;
  const owner=token,request=pendingRequest,protectedMode=protectedIcEnabled();
  const slot=(window._schedule||[]).flatMap(s=>s.slots).find(s=>s.id===id);if(isPastOtDate((window._schedule||[]).find(s=>s.slots.some(x=>x.id===id))?.ot_date)){toast('Past OT dates are closed to new bookings.');return}
  assignSlotBusy=true;
  try{
    const result=await rpc('orl_assign_slot',{p_session_token:owner,p_request_id:request,p_slot_id:id,
      ...(protectedMode?{p_slot_generation:slot?._ic_generation}:{})});
    if(token!==owner)return;
    pendingRequest=null;toast(result==='CONFIRMED'?'Patient assigned and confirmed.':'Slot reserved for Admin approval.');requests();
  }catch(e){
    if(token!==owner)return;
    toast(e.message);
    if(protectedMode){pendingRequest=null;submit()}
  }finally{assignSlotBusy=false}
}
async function requests(){return requestList(false)}async function management(){return requestList(true)}
async function requestList(admin){const c=$('#content'),filterStatuses=admin?['PENDING','APPROVED','REJECTED','SCHEDULED','COMPLETED','CANCELLED']:['PENDING','CONFIRMED','APPROVED','REJECTED','SCHEDULED','COMPLETED','CANCELLED'];c.innerHTML=head(admin?'Request Management':'My Requests',admin?'Review, approve, reject, sort and manage requests.':'Track your submitted OT requests.')+`<div class="toolbar"><label>Status<select id="rf"><option value="">All</option>${filterStatuses.map(x=>`<option ${admin&&x==='PENDING'?'selected':''}>${x}</option>`).join('')}</select></label><label>Sort<select id="rs"><option value="date">Date entered</option><option value="ot_date">OT Date</option><option value="postpone">Postponed count</option></select></label><input id="rq" class="grow" placeholder="Search patient, MRN or request number"><button class="primary" onclick="drawRequests(${admin})">Apply</button></div><div id="requestRows" class="card empty">Loading…</div><section id="bookingMoves" class="card booking-moves"></section>`;await drawRequests(admin);await loadBookingMoves()}
function requestManagementActions(r,admin){
  admin=admin&&['ADMIN','WEBMASTER'].includes(user?.role);
  const held=r.ot_hold===true,completed=r.status==='COMPLETED';
  return `${!held&&!completed?bookingRequestActions(r):''}${admin&&r.status==='CONFIRMED'?`${r.assigned_slot_id?`<button class="mini" onclick="review('${r.id}','APPROVE')">Confirm</button>`:''}${!held?`<button class="mini" onclick="review('${r.id}','REJECT')">Reject</button>`:''}`:''}${r.assigned_slot_id&&!completed?`<button class="mini" onclick="openEditFromRequest('${r.id}','${r.ot_date}')">Edit Request</button>`:!r.assigned_slot_id&&!completed&&user.role==='WEBMASTER'?`<button class="mini" onclick="editPostpone('${r.id}',${r.postpone_count||0},true)">Edit Count</button>`:''}${!held&&!completed&&r.status!=='CANCELLED'&&r.deletion_status!=='PENDING'?`<button class="danger mini" onclick="requestDeletion('${r.id}')">Request Cancel</button>`:''}`;
}
async function drawRequests(admin){try{
  window._reviewRows=[];
  let rows=await rpc('orl_get_requests',{p_session_token:token}),q=($('#rq')?.value||'').toLowerCase(),f=$('#rf')?.value||'',sortBy=$('#rs')?.value||'date';
  window._reviewRows=rows;
  rows=rows.filter(r=>r.status!=='DRAFT'&&(!f||requestManagementStatus(r,admin)===f)&&(!q||JSON.stringify(r).toLowerCase().includes(q)));rows.sort(sortBy==='postpone'?(a,b)=>b.postpone_count-a.postpone_count:sortBy==='ot_date'?(a,b)=>(a.ot_date||'9999-12-31').localeCompare(b.ot_date||'9999-12-31'):(a,b)=>new Date(b.created_at)-new Date(a.created_at));
  $('#requestRows').outerHTML=`<div id="requestRows" class="table-wrap mobile-records"><table><thead><tr><th>Request</th><th>Patient / MRN</th><th>Surgery</th><th class="request-slot-column">OT Slot</th><th>Postponed</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows.map(r=>`<tr><td data-label="Request" class="mobile-card-extra"><button class="request-link" onclick="jumpToRequest('${r.ot_date||''}')">${esc(r.request_number)}</button><br><small>${new Date(r.created_at).toLocaleString()}</small></td><td data-label="Patient / MRN">${esc(r.patient_name)}<br><small>${esc(r.mrn)}</small></td><td data-label="Surgery">${esc(r.surgery)}<br><small>${esc(patientNameCase(r.doctor))}</small></td><td data-label="OT Slot" class="request-slot-column">${requestSlotCard(r,admin)}</td><td data-label="Postponed">${r.postpone_count||0}</td><td data-label="Status">${status(requestManagementStatus(r,admin))}</td><td data-label="Actions"><div class="actions">${requestManagementActions(r,admin)}</div></td><td class="mobile-card-toggle"><button type="button" class="mobile-card-details-button" data-mobile-card-details aria-expanded="false">View Details</button></td></tr>`).join('')}</tbody></table></div>`;
}catch(e){$('#requestRows').innerHTML=esc(e.message)+''}}
function jumpToRequest(date,requestId=''){if(!date){toast('This request has no OT slot yet.');return}const d=new Date(date+'T12:00:00'),owner=token,loading=go('schedule',d.getFullYear(),d.getMonth()+1),list=$('#scheduleList');Promise.resolve(loading).then(loaded=>{if(!loaded)return;setTimeout(()=>{if(token!==owner||currentPage!=='schedule'||!list?.isConnected||$('#scheduleList')!==list)return;const card=document.getElementById('d-'+date);if(!card)return;if(!card.classList.contains('open'))card.querySelector('.session-toggle')?.click();const row=requestId?[...card.querySelectorAll('[data-request-id]')].find(x=>x.dataset.requestId===requestId):null,target=row||card;target.scrollIntoView({behavior:'smooth',block:'center',inline:'nearest'});if(row){row.classList.remove('request-jump-highlight');void row.offsetWidth;row.classList.add('request-jump-highlight');setTimeout(()=>row.classList.remove('request-jump-highlight'),2600)}},120)})}
async function openEditFromRequest(requestId,date){if(!date)return;const d=new Date(date+'T12:00:00'),owner=token,source=$('#content')?.firstElementChild,read=Symbol('request edit');window._requestEditRead=read;const stillCurrent=()=>token===owner&&source?.isConnected&&$('#content')?.firstElementChild===source&&window._requestEditRead===read;try{const rows=await rpc('orl_get_schedule',{p_session_token:owner,p_year:d.getFullYear(),p_month:d.getMonth()+1});if(!stillCurrent())return;const slot=rows.flatMap(x=>x.slots).find(x=>x.request_id===requestId);window._schedule=rows;window._scheduleYM={year:d.getFullYear(),month:d.getMonth()+1};if(slot)editSlot(slot.id)}catch(e){if(stillCurrent())toast(e.message)}}
let reviewBusy=false;
function protectedReviewSelection(id,fromSchedule=false){
  if(!protectedIcEnabled())return {args:{},consume(){}};
  const row=fromSchedule?(window._schedule||[]).flatMap(s=>s.slots).find(s=>s.request_id===id)
    :(window._reviewRows||[]).find(r=>r.id===id);
  if(!row||row._ic_review_owner!==token||row._ic_reviewConsumed
    || !/^[0-9a-f-]{36}$/i.test(row._ic_generation||'')
    || (fromSchedule?row.status!=='RESERVED':row.status!=='CONFIRMED'))
    throw Error('Reload and review the pending request again.');
  const expected=fromSchedule?row.id:row.assigned_slot_id;
  if(!(expected===null||typeof expected==='string'))throw Error('Reload and review the pending request again.');
  return {args:{p_generation:row._ic_generation,p_expected_slot:expected},consume(){
    // Invalidate both open views until an explicit fresh read, including lost responses.
    for(const item of [...(window._reviewRows||[]),...(window._schedule||[]).flatMap(s=>s.slots)])
      if(item.id===id||item.request_id===id)item._ic_reviewConsumed=true;
  }};
}
async function review(id,action){
  if(reviewBusy)return;
  if(!['ADMIN','WEBMASTER'].includes(user.role)||!['APPROVE','REJECT'].includes(action)){toast('Admin or Webmaster access required.');return}
  const owner=token;
  try{
    const selection=protectedReviewSelection(id),note=prompt(`${action} note (optional):`);
    if(note===null)return;
    if(token!==owner)throw Error('Please sign in again.');
    reviewBusy=true;selection.consume();
    await rpc('orl_review_request',{p_session_token:owner,p_request_id:id,p_action:action,p_note:note,...selection.args});
    if(token!==owner)return;
    toast(`Request ${action.toLowerCase()}d.`);await management();
  }catch(e){if(token===owner)toast(e.message)}finally{reviewBusy=false}
}
let manualCountBusy=false;
async function editPostpone(id,n,unscheduled=false){
  if(manualCountBusy)return;
  if(user.role!=='WEBMASTER'){toast('Webmaster access required.');return}
  const v=prompt('Postpone count (0-999):',n);if(v===null)return;
  if(!/^[0-9]{1,3}$/.test(v)||Number(v)>999){toast('Postpone count must be a whole number from 0 to 999.');return}
  const owner=token,args={p_session_token:token,p_request_id:id,p_count:Number(v)};
  let row=null;
  try{
    if(protectedIcEnabled()){
      if(!unscheduled)throw Error('Use Edit on the scheduled patient to change this count.');
      row=(window._reviewRows||[]).find(r=>r.id===id);
      if(!row||row._ic_review_owner!==owner||row._ic_countConsumed||row.assigned_slot_id!=null
        ||!/^[0-9a-f-]{36}$/i.test(row._ic_generation||'')||!row._ic_delete_version)
        throw Error('Reload Request Management before editing this count.');
      args.p_generation=row._ic_generation;args.p_expected_version=row._ic_delete_version;
    }
    if(token!==owner)throw Error('Please sign in again.');
    manualCountBusy=true;if(row)row._ic_countConsumed=true;
    await rpc('orl_set_postpone_count',args);
    if(token!==owner)return;
    toast('Postpone count updated.');await go(currentPage);
  }catch(e){if(token===owner)toast(e.message)}finally{manualCountBusy=false}
}
async function postponed(tab='HISTORY'){if(tab==='HOLD')return showOtHoldTab();const c=$('#content');c.innerHTML=head('Postponed Management','Patients with one or more postponements, including their complete history.')+otPostponedTabs('HISTORY')+`<div class="toolbar"><label>Sort By<select id="ps"><option value="earliest">Earliest Postponed</option><option value="count">Postpone Count (Most)</option><option value="name">Patient Name (A-Z)</option><option value="diagnosis">Case Type (Diagnosis)</option><option value="surgery">Procedure</option><option value="sub_specialty">Sub-specialty</option></select></label><input id="pq" class="grow" placeholder="Search name / IC / MRN"><button class="primary" onclick="drawPostponed()">Apply</button></div><div id="postponedRows" class="card empty">Loading…</div>`;const owner=token,target=$('#postponedRows');try{const [rows,requests]=await Promise.all([rpc('orl_get_postponed',{p_session_token:owner}),rpc('orl_get_requests',{p_session_token:owner}).catch(()=>[])]);if(token!==owner||!target.isConnected)return;const currentSlots=new Map(requests.map(request=>[request.id,request]));window._postponed=rows.map(row=>({...row,currentOtSlot:currentSlots.get(row.id)}));drawPostponed()}catch(e){if(token===owner&&target.isConnected)target.textContent=e.message}}
function drawPostponed(){let rows=(window._postponed||[]).slice(),q=($('#pq')?.value||'').toLowerCase(),by=$('#ps')?.value||'earliest';if(q)rows=rows.filter(x=>JSON.stringify(x).toLowerCase().includes(q));if(by==='count')rows.sort((a,b)=>b.postpone_count-a.postpone_count);else if(by==='name')rows.sort((a,b)=>a.patient_name.localeCompare(b.patient_name));else if(by!=='earliest')rows.sort((a,b)=>(a[by]||'').localeCompare(b[by]||''));else rows.sort((a,b)=>(a.first_postponed||'').localeCompare(b.first_postponed||''));$('#postponedRows').outerHTML=`<div id="postponedRows" class="table-wrap mobile-records"><table><thead><tr><th>#</th><th>Patient</th><th>Procedure</th><th>Diagnosis</th><th class="request-slot-column">OT Slot</th><th>Sub-specialty</th><th>Doctor</th><th>Times Postponed</th><th>First Postponed</th><th>Last Postponed</th><th>Status</th><th></th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td data-label="#" class="mobile-card-extra">${i+1}</td><td data-label="Patient"><b>${esc(r.patient_name)}</b><br><small>${esc(maskPatientIc(r.patient_ic))} | ${esc(r.mrn)}</small></td><td data-label="Procedure">${esc(r.surgery)}</td><td data-label="Diagnosis">${esc(r.diagnosis)}</td><td data-label="OT Slot" class="request-slot-column">${r.currentOtSlot?requestSlotCard(r.currentOtSlot,true):'<span class="request-slot-empty">Slot unavailable</span>'}</td><td data-label="Sub-specialty" class="mobile-card-extra">${r.sub_specialty?status(r.sub_specialty):'—'}</td><td data-label="Doctor" class="mobile-card-extra">${esc(patientNameCase(r.doctor))}</td><td data-label="Times Postponed">${status('🔁 ×'+r.postpone_count)}</td><td data-label="First Postponed" class="mobile-card-extra">${r.first_postponed?new Date(r.first_postponed).toLocaleString():'—'}</td><td data-label="Last Postponed" class="mobile-card-extra">${r.last_postponed?new Date(r.last_postponed).toLocaleString():'—'}</td><td data-label="Status">${status(r.status)}</td><td data-label="Actions"><button class="mini" onclick="postponeHistory('${r.id}')">History</button></td><td class="mobile-card-toggle"><button type="button" class="mobile-card-details-button" data-mobile-card-details aria-expanded="false">View Details</button></td></tr>`).join('')}</tbody></table></div>`}
function postponeHistory(id){const r=(window._postponed||[]).find(x=>x.id===id),history=r?.history||[];modal(`<h2>Postpone History — ${esc(r.request_number)}</h2><p>Patient: <b>${esc(r.patient_name)}</b> — ${status('Postponed ×'+r.postpone_count)}</p>${history.length?`<div class="table-wrap mobile-records"><table><thead><tr><th>#</th><th>Date/Time</th><th>By</th><th>From</th><th>To</th><th>Reason</th></tr></thead><tbody>${history.map((x,i)=>`<tr><td data-label="#">${i+1}</td><td data-label="Date/Time">${x.date||x.at?new Date(x.date||x.at).toLocaleString():'—'}</td><td data-label="By">${esc(x.by)}</td><td data-label="From">${esc(x.from||`${x.ot_date||''} ${x.slot?'Slot '+x.slot:''}`)}</td><td data-label="To">${esc(x.to||'—')}</td><td data-label="Reason">${esc(x.reason)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No detailed history recorded.</div>'}`)}
async function deletions(){const c=$('#content');c.innerHTML=head('Cancel Management','Review pending Staff cancellations and retain completed cancellation records.')+'<div id="deletionRows" class="card empty">Loading…</div>';try{const rows=await rpc('orl_get_deletions',{p_session_token:token});$('#deletionRows').outerHTML=`<div id="deletionRows" class="table-wrap mobile-records"><table><thead><tr><th>#</th><th>Request</th><th>Patient</th><th>Procedure</th><th>Case Status</th><th>Cancellation Status</th><th>Requested By</th><th>Reason</th><th>Requested On</th><th>Actions</th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td data-label="#" class="mobile-card-extra">${i+1}</td><td data-label="Request" class="mobile-card-extra">${esc(r.request_number)}</td><td data-label="Patient"><b>${esc(r.patient_name)}</b><br><small>${esc(maskPatientIc(r.patient_ic))} | ${esc(r.mrn)}</small></td><td data-label="Procedure">${esc(r.surgery)}</td><td data-label="Case Status">${status(r.status)}</td><td data-label="Cancellation Status">${status(r.deletion_status)}</td><td data-label="Requested By" class="mobile-card-extra">${esc(r.requested_by)}</td><td data-label="Reason">${esc(r.reason)}</td><td data-label="Requested On" class="mobile-card-extra">${r.requested_at?new Date(r.requested_at).toLocaleString():'—'}</td><td data-label="Actions">${r.deletion_status==='PENDING'?`<button class="danger mini" onclick="resolveDeletion('${r.id}','APPROVE')">✓ Approve Cancel</button> <button class="mini" onclick="resolveDeletion('${r.id}','REJECT')">✕ Reject</button>`:'<span class="muted">Record retained</span>'}</td><td class="mobile-card-toggle"><button type="button" class="mobile-card-details-button" data-mobile-card-details aria-expanded="false">View Details</button></td></tr>`).join('')}</tbody></table></div>`}catch(e){$('#deletionRows').textContent=e.message}}
let deletionBusy=false;
function protectedDeletionSelection(id,resolving){
  if(!protectedIcEnabled())return {args:{},consume(){}};
  const row=(resolving?window._deletionRows:window._reviewRows)?.find(r=>r.id===id);
  if(!row||row._ic_review_owner!==token||row._ic_deletionConsumed||!row._ic_generation||!row._ic_delete_version
    || !(row.assigned_slot_id===null||typeof row.assigned_slot_id==='string')
    || (resolving?row.deletion_status!=='PENDING':row.deletion_status==='PENDING'||['CANCELLED','COMPLETED'].includes(row.status)))
    throw Error('Reload and review the cancellation request again.');
  return {args:{p_generation:row._ic_generation,p_expected_slot:row.assigned_slot_id,p_expected_version:row._ic_delete_version},consume(){
    for(const item of [...(window._reviewRows||[]),...(window._deletionRows||[])])if(item.id===id)item._ic_deletionConsumed=true;
  }};
}
async function requestDeletion(id){
  if(deletionBusy)return;
  const owner=token;
  try{
    const selection=protectedDeletionSelection(id,false),reason=prompt('Reason for cancellation (sent to Admin for approval):');
    if(reason===null||!reason.trim())return;
    if(token!==owner)throw Error('Please sign in again.');
    deletionBusy=true;selection.consume();
    await rpc('orl_request_deletion',{p_session_token:owner,p_request_id:id,p_reason:reason.trim(),...selection.args});
    if(token!==owner)return;
    toast('Cancellation request sent to Admin.');await requests();
  }catch(e){if(token===owner)toast(e.message)}finally{deletionBusy=false}
}
async function resolveDeletion(id,action){
  if(deletionBusy)return;
  if(!['ADMIN','WEBMASTER'].includes(user.role)||!['APPROVE','REJECT'].includes(action)){toast('Admin or Webmaster access required.');return}
  const owner=token;
  try{
    const selection=protectedDeletionSelection(id,true);
    if(!confirm(action==='APPROVE'?'Approve cancellation? The patient record will be retained.':'Reject this cancellation request?'))return;
    if(token!==owner)throw Error('Please sign in again.');
    deletionBusy=true;selection.consume();
    await rpc('orl_resolve_deletion',{p_session_token:owner,p_request_id:id,p_action:action,...selection.args});
    if(token!==owner)return;
    toast(action==='APPROVE'?'Cancellation approved. Patient record retained.':'Cancellation rejected.');await deletions();
  }catch(e){if(token===owner)toast(e.message)}finally{deletionBusy=false}
}
async function holidays(){const c=$('#content'),year=holidayViewYear,canGenerate=['ADMIN','WEBMASTER'].includes(user.role);c.innerHTML=head('Holiday Management','Generate National and Kedah public holidays by year, or manage custom blocked days.')+`<div class="holiday-year-controls"><section class="card show-holiday-year"><h2>Show Holidays by Year</h2><div class="toolbar"><label>Year<input id="holidayViewYear" type="number" min="2026" max="2100" value="${year}"></label><button class="secondary" onclick="showHolidayYear()">Show</button></div><small>Only holidays and blocked days for the selected year will be shown.</small></section>${canGenerate?`<section class="card"><h2>Generate Malaysia Public Holidays</h2><div class="toolbar"><label>Year<input id="holidayYear" type="number" min="2026" max="2100" value="${year}"></label><button id="generateHolidayBtn" class="primary" onclick="generateHolidays()">Generate Public Holidays</button>${user.role==='WEBMASTER'?'<button class="danger" onclick="clearAllHolidays()">Clear All Holidays</button>':''}</div><small>Source: Calendar Malaysia. Existing dates will not be overwritten.</small></section>`:''}</div><form id="holidayForm" class="card toolbar"><input type="hidden" name="id"><label>Date<input type="date" name="date" required></label><label class="grow">Title<input name="title" placeholder="Public holiday / course / clinic block" required></label><label class="grow">Description<input name="description"></label><button id="holidaySaveBtn" class="primary">Add Block</button><button id="holidayCancelBtn" type="button" class="secondary" hidden onclick="resetHolidayForm()">Cancel Edit</button></form><div id="holidayRows" class="card empty">Loading…</div>`;$('#holidayForm').onsubmit=saveHoliday;await loadHolidays(year)}
async function loadHolidays(year=holidayViewYear){try{const rows=await rpc('orl_list_holidays',{p_session_token:token});rows.forEach(x=>x.description=(x.description||'').replace(/^Generated from Calendar Malaysia \d{4}\s*[—-]\s*/i,''));rows.sort((a,b)=>a.holiday_date.localeCompare(b.holiday_date));window._holidayRows=rows;const shown=rows.filter(x=>x.holiday_date.startsWith(year+'-'));$('#holidayRows').outerHTML=`<section id="holidayRows" class="holiday-list"><h2>Holiday List — ${year}</h2>${shown.length?`<div class="table-wrap mobile-records"><table><thead><tr><th>Date</th><th>Day</th><th>Title</th><th>Description</th><th></th></tr></thead><tbody>${shown.map(x=>`<tr><td data-label="Date">${x.holiday_date.split('-').reverse().join('/')}</td><td data-label="Day">${new Date(x.holiday_date+'T12:00:00').toLocaleDateString('en-MY',{weekday:'long'})}</td><td data-label="Title">${esc(x.title)}</td><td data-label="Description" class="mobile-card-extra">${esc(x.description)}</td><td data-label="Actions"><button class="mini" onclick="editHoliday('${x.id}')">Edit</button> <button class="danger mini" onclick="deleteHoliday('${x.id}')">Delete</button></td><td class="mobile-card-toggle"><button type="button" class="mobile-card-details-button" data-mobile-card-details aria-expanded="false">View Details</button></td></tr>`).join('')}</tbody></table></div>`:`<div class="card empty">No holidays or blocked days recorded for ${year}.</div>`}</section>`}catch(e){$('#holidayRows').textContent=e.message}}
function showHolidayYear(){const year=+$('#holidayViewYear').value;if(year<2026||year>2100){toast('Choose a year between 2026 and 2100.');return}holidayViewYear=year;loadHolidays(year)}
function editHoliday(id){const x=(window._holidayRows||[]).find(r=>r.id===id),f=$('#holidayForm');if(!x||!f)return;f._ic_control=window._holidayRows._ic_control;f.id.value=x.id;f.date.value=x.holiday_date;f.title.value=x.title;f.description.value=x.description||'';$('#holidaySaveBtn').textContent='Save Changes';$('#holidayCancelBtn').hidden=false;f.scrollIntoView({behavior:'smooth',block:'center'})}
function resetHolidayForm(){const f=$('#holidayForm');f.reset();f._ic_control=null;f.id.value='';$('#holidaySaveBtn').textContent='Add Block';$('#holidayCancelBtn').hidden=true}
function holidayControlArgs(context=window._holidayRows?._ic_control){return protectedIcEnabled()?{p_control:context}:{}}
async function saveHoliday(e){e.preventDefault();if(controlBusy)return;const d=Object.fromEntries(new FormData(e.target)),owner=token,c=holidayControlArgs(e.target._ic_control||window._holidayRows?._ic_control);controlBusy=true;try{await rpc('orl_save_holiday',{p_session_token:owner,p_id:d.id||null,p_date:d.date,p_title:d.title,p_description:d.description||'',...c});if(owner!==token)return;holidayViewYear=+d.date.slice(0,4);toast(d.id?'Block updated.':'Block added.');await holidays()}catch(x){toast(x.message)}finally{controlBusy=false}}
async function generateHolidays(){if(controlBusy)return;if(!['ADMIN','WEBMASTER'].includes(user.role)){toast('Only Admin or Webmaster can generate public holidays.');return}const owner=token,c=holidayControlArgs(),year=+$('#holidayYear').value,b=$('#generateHolidayBtn');if(year<2026||year>2100){toast('Choose a year between 2026 and 2100.');return}if(!confirm(`Generate National and Kedah public holidays for ${year}?`))return;controlBusy=true;b.disabled=true;b.textContent='Generating…';try{const r=await rpc('orl_generate_public_holidays',{p_session_token:owner,p_year:year,...c});if(owner!==token)return;holidayViewYear=year;$('#holidayViewYear').value=year;toast(`${r.inserted} holiday(s) added; ${r.skipped} existing date(s) kept.`);await loadHolidays(year)}catch(e){toast(e.message)}finally{controlBusy=false;b.disabled=false;b.textContent='Generate Public Holidays'}}
function clearAllHolidays(){const owner=token,c=holidayControlArgs();if(!confirm('Clear every holiday and clinic block from Holiday Management?'))return;secureDatabaseAction('Clear All Holidays','This permanently removes every public holiday, course and clinic block. OT patient records are not removed.',async password=>{if(owner!==token)throw Error('Please sign in again.');const n=await rpc('orl_clear_all_holidays',{p_session_token:owner,p_password:password,...c});if(owner!==token)return;toast(`${n} holiday/block record(s) cleared.`);await holidays()})}
async function deleteHoliday(id){if(controlBusy)return;const owner=token,c=holidayControlArgs();if(confirm('Delete this block?')){controlBusy=true;try{await rpc('orl_delete_holiday',{p_session_token:owner,p_id:id,...c});if(owner===token)await holidays()}catch(e){toast(e.message)}finally{controlBusy=false}}}
async function users(){const c=$('#content');c.innerHTML=head('User Management','Manage Webmaster, Admin and Staff accounts.')+`<button class="primary" onclick="userForm()">Add User</button><section class="card" style="margin-top:14px"><h2>PIN Reset Requests</h2><button type="button" class="mini" onclick="loadPinResetRequests()">Refresh</button><div id="pinResetRequests">Loading…</div></section><div id="userRows" class="card empty" style="margin-top:14px">Loading…</div>`;loadPinResetRequests();try{const rows=await rpc('orl_list_users',{p_session_token:token});rows.sort((a,b)=>(a.display_name||'').localeCompare(b.display_name||'',undefined,{sensitivity:'base'}));window._users=rows;$('#userRows').outerHTML=`<div id="userRows" class="user-role-groups">${['WEBMASTER','ADMIN','STAFF'].map(role=>userRoleSection(role,rows.filter(x=>x.role===role))).join('')}</div>`}catch(e){$('#userRows').textContent=e.message}}
function userRoleSection(role,rows){return `<section class="user-role-section"><div class="user-role-heading"><h2>${role[0]+role.slice(1).toLowerCase()}</h2><span>${rows.length} account${rows.length===1?'':'s'}</span></div>${rows.length?`<div class="table-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Account Status</th><th></th></tr></thead><tbody>${rows.map(x=>`<tr><td data-label="Name"><b>${esc(x.display_name)}</b></td><td data-label="Username"><span>${esc(x.username)}</span></td><td data-label="Account Status"><div>${x.is_active?'Active':'Inactive'}${x.must_change_password?`<br><span class="badge pending-status">${x.role==='STAFF'?'PIN setup required':'Password change required'}</span>`:x.role==='STAFF'?`<br><small>${x.staff_pin_enabled?'PIN enabled':'PIN setup on next login'}</small>`:''}</div></td><td data-label="Actions"><div class="user-account-actions"><button class="mini" onclick="userForm('${x.id}')">Edit</button> ${user.role==='WEBMASTER'&&x.id!==user.user_id?`<button class="danger mini" onclick="deleteUser('${x.id}')">Delete</button>`:''}</div></td></tr>`).join('')}</tbody></table></div>`:'<div class="card empty">No accounts in this level.</div>'}</section>`}
function userForm(id=''){
  const x=(window._users||[]).find(u=>u.id===id)||{};
  const password=id
    ? '<div class="field"><label>New Password (leave blank to keep)<input name="password" type="password" minlength="6" autocomplete="new-password"></label></div>'
    : '<div class="field"><label>Initial Password<input name="password" type="password" minlength="6" autocomplete="new-password" required></label></div>';
  modal(`<h2>${id?'Edit':'Add'} User</h2><form id="uf"><div class="grid">${field('Name','display_name')}${field('Username','username')}<div class="field"><label>Role<select name="role"><option>STAFF</option><option>ADMIN</option>${user.role==='WEBMASTER'?'<option>WEBMASTER</option>':''}</select></label></div>${password}<div class="field checkbox-field"><label><input type="checkbox" name="active" checked> Active</label></div><div class="field wide checkbox-field password-change-option"><label><input type="checkbox" name="require_password_change"> Require password change at next login</label><small>When selected, this user cannot access the system until a new password is set.</small></div></div><div class="password-policy-note">Permanent passwords must follow: ${passwordRuleText}</div><div class="actions"><button class="primary">Save User</button></div></form>`);
  const form=$('#uf');
  form.elements.display_name.value=x.display_name||'';
  form.elements.username.value=x.username||'';
  form.elements.role.value=x.role||'STAFF';
  form.elements.active.checked=x.is_active!==false;
  form.elements.require_password_change.checked=id?!!x.must_change_password:true;
  const refreshCredential=()=>{
    const staff=form.elements.role.value==='STAFF',input=form.elements.password;
    input.closest('label').firstChild.textContent=staff?(id?'New Temporary PIN (leave blank to keep)':'Temporary PIN (6 digits)'):(id?'New Password (leave blank to keep)':'Initial Password');
    input.inputMode=staff?'numeric':'text';input.maxLength=staff?6:1024;
    if(staff)input.pattern='[0-9]{6}';else input.removeAttribute('pattern');
    input.required=!id||form.elements.role.value!==x.role;
    form.querySelector('.password-change-option').hidden=staff;
    form.querySelector('.password-policy-note').textContent=staff?staffPinRule:'Permanent passwords must follow: '+passwordRuleText;
  };
  form.elements.role.onchange=refreshCredential;refreshCredential();
  form.onsubmit=async e=>{
    e.preventDefault();
    const d=Object.fromEntries(new FormData(form)),staff=d.role==='STAFF',requireChange=staff||!!d.require_password_change;
    if(staff&&d.password&&!staffPinValid(d.password)){toast(staffPinRule);return}
    if(!staff&&d.password&&!requireChange&&!passwordPolicyValid(d.password)){toast(passwordRuleText);return}
    try{
      await rpc('orl_save_user_v2',{p_session_token:token,p_id:id||null,p_username:d.username,p_display_name:d.display_name,p_role:d.role,p_password:d.password||'',p_active:!!d.active,p_require_password_change:requireChange});
      closeModal();toast('User saved.');users();
    }catch(z){toast(z.message)}
  };
}
async function deleteUser(id){if(!confirm('Permanently delete this user account?'))return;try{await rpc('orl_delete_user',{p_session_token:token,p_id:id});toast('User deleted.');users()}catch(e){toast(e.message)}}
async function account(){
  const c=$('#content');
  c.innerHTML=head('Account Settings','Change your password and personal colour theme.')+'<div class="card empty ui-loading-card" role="status">Loading account settings…</div>';
  try{
    const rows=await rpc('orl_get_account_settings',{p_session_token:token}),a=rows[0];
    if(!a)throw new Error('Account settings are unavailable.');
    user.theme=a.theme||'OCEAN';applyTheme(user.theme);
    c.innerHTML=head('Account Settings','Settings are saved separately for '+esc(a.display_name)+'.')+`<div class="account-grid"><section class="card account-panel"><h2>Change Password</h2><p>${passwordRuleText} Changing your password signs out any other active sessions.</p><form id="passwordForm"><div class="field"><label>Current Password<input name="current_password" type="password" autocomplete="current-password" required></label></div><div class="field"><label>New Password<input name="new_password" type="password" minlength="8" maxlength="14" autocomplete="new-password" required></label></div><div class="field"><label>Confirm New Password<input name="confirm_password" type="password" minlength="8" maxlength="14" autocomplete="new-password" required></label></div>${passwordRequirementsMarkup()}<div class="actions"><button class="primary">Change Password</button></div></form></section><section class="card account-panel theme-panel"><h2>Colour Theme</h2><p>Select a colour composition. Your choice follows your account on every device.</p><div class="theme-options">${themes.map(t=>themeOption(t,user.theme)).join('')}</div></section></div>`;
    const form=$('#passwordForm');if(user.role==='STAFF')configureStaffPinAccount(form);else{form.onsubmit=changeOwnPassword;bindPasswordRequirements(form)}
  }catch(e){c.innerHTML=head('Account Settings')+`<div class="card empty">${esc(e.message)}<br>Account Settings package 044 must be installed first.</div>`}
}
function themeOption(t,selected){return `<button class="theme-option ${t.id===selected?'selected':''}" style="--theme-primary:${t.primary};--theme-secondary:${t.secondary}" onclick="saveTheme('${t.id}')"><span class="theme-colours"><i></i><i></i></span><b>${t.name}</b><small>${t.primary} · ${t.secondary}</small><strong>${t.id===selected?'Selected':'Choose Theme'}</strong></button>`}
function applyTheme(theme){const chosen=themes.some(t=>t.id===theme)?theme:'OCEAN';document.body.dataset.theme=chosen;if(user?.username)localStorage.setItem('orl_theme_'+user.username.toLowerCase(),chosen)}
async function loadAccountTheme(){const cached=localStorage.getItem('orl_theme_'+user.username.toLowerCase());applyTheme(cached||'OCEAN');try{const rows=await rpc('orl_get_account_settings',{p_session_token:token});if(rows[0]){user.theme=rows[0].theme||'OCEAN';applyTheme(user.theme)}}catch{}}
async function saveTheme(theme){try{const saved=await rpc('orl_update_theme',{p_session_token:token,p_theme:theme});user.theme=saved;applyTheme(saved);toast('Colour theme saved.');account()}catch(e){toast(e.message)}}
async function changeOwnPassword(e){
  e.preventDefault();
  const d=Object.fromEntries(new FormData(e.target)),b=e.submitter;
  if(!passwordPolicyValid(d.new_password)){toast(passwordRuleText);return}
  if(d.new_password!==d.confirm_password){toast('New passwords do not match.');return}
  b.disabled=true;b.textContent='Changing…';
  try{
    await rpc('orl_change_own_password',{p_session_token:token,p_current_password:d.current_password,p_new_password:d.new_password});
    e.target.reset();bindPasswordRequirements(e.target);toast('Password changed successfully.');
  }catch(x){toast(x.message)}
  finally{b.disabled=false;b.textContent='Change Password'}
}
async function audit(){const c=$('#content');c.innerHTML=head('Audit Log','Latest 500 recorded system activities. Open Technical details to see the original record.')+`<div class="toolbar"><input id="aq" class="grow" placeholder="Search user or original audit text" aria-label="Search user or original audit text"><button class="primary" onclick="loadAudit()">Search</button></div><div id="auditRows" class="card empty">Loading…</div>`;await loadAudit()}
let auditLoadSequence=0;
async function loadAudit(){const sequence=++auditLoadSequence,target=$('#auditRows'),owner=token;try{const rows=await rpc('orl_get_audit',{p_session_token:owner,p_search:$('#aq')?.value||''});if(owner!==token||sequence!==auditLoadSequence||!target||target!==$('#auditRows'))return;target.outerHTML=OrlAuditDisplay.table(rows||[])}catch(e){if(owner===token&&sequence===auditLoadSequence&&target&&target===$('#auditRows'))target.textContent=e.message}}
async function settings(){const c=$('#content'),owner=token;c.innerHTML=head('Settings','System year range, OT days and slot capacity.')+'<div class="card empty ui-loading-card" role="status">Loading…</div>';try{const s=await rpc('orl_get_settings',{p_session_token:owner});if(owner!==token)return;c.innerHTML=head('Settings','System year range, OT days and slot capacity.')+`<form id="settingsForm" class="card"><div class="grid">${field('System Name','SYSTEM_NAME')}${field('Start Year','START_YEAR','number')}${field('End Year','END_YEAR','number')}${field('OT Days (0=Sunday, 3=Wednesday)','OT_DAYS')}${field('Main Slots','MAIN_SLOTS','number')}${field('Special Slots (2026)','SPECIAL_SLOTS','number')}</div><small>Schedule generation currently uses Sunday/Wednesday and 10 Main slots in 2026, 5 thereafter. From 2027, Special slots are fixed at S1–S6; the Special Slots setting applies only to 2026. Reducing capacity does not remove existing slots.</small><div class="actions"><button class="primary">Save Settings</button></div></form>`;Object.entries(s).forEach(([k,v])=>{const el=$(`#settingsForm [name="${k}"]`);if(el)el.value=v});$('#settingsForm').onsubmit=async e=>{e.preventDefault();if(controlBusy)return;controlBusy=true;try{if(owner!==token)throw Error('Please sign in again.');await rpc('orl_save_settings',{p_session_token:owner,p_data:Object.fromEntries(new FormData(e.target)),...(protectedIcEnabled()?{p_control:s._ic_control}:{})});if(owner===token){toast('Settings saved.');await settings()}}catch(x){toast(x.message)}finally{controlBusy=false}};await window.orlMaintenance?.mountSettings(c)}catch(e){c.innerHTML+=`<div class="card empty">${esc(e.message)}</div>`}}
async function dashboard(){const c=$('#content');c.innerHTML=head('Welcome, '+esc(user.display_name),'ORL operating theatre overview.')+'<div class="card empty ui-loading-card" role="status">Loading dashboard…</div>';try{const d=await rpc('orl_get_dashboard',{p_session_token:token});c.innerHTML=head('Welcome, '+esc(user.display_name),'ORL operating theatre overview.')+`<div class="cards"><div class="card stat"><b>${d.draft}</b><span>Draft</span></div><div class="card stat"><b>${d.confirmed}</b><span>Confirmed / Reserved</span></div><div class="card stat"><b>${d.scheduled}</b><span>Scheduled</span></div><div class="card stat"><b>${d.upcoming_ot}</b><span>Upcoming OT Days</span></div></div><section class="block"><h2>Find Patient Record</h2><form id="patientSearch" class="card toolbar"><label class="grow">MRN Number<input id="patientMrn" placeholder="Enter exact MRN number" required></label><button class="primary">Find Patient</button></form><div id="patientResults"></div></section><section class="block"><h2>Quick Actions</h2><div class="card actions"><button class="primary" onclick="go('submit')">Submit New Request</button><button class="secondary" onclick="go('schedule')">View OT Schedule</button></div></section>`;$('#patientSearch').onsubmit=findPatient}catch(e){c.innerHTML+=`<div class="card empty">${esc(e.message)}</div>`}}
function configurePatientSearch(){const input=$('#patientMrn');if(!input||input.dataset.smartSearch)return;input.dataset.smartSearch='1';input.placeholder='Enter MRN, IC / Passport or patient name';input.autocomplete='off';const label=input.closest('label'),text=label?.firstChild;if(text&&text.nodeType===Node.TEXT_NODE)text.textContent='MRN, IC / Passport or Patient Name'}
function samePatientRecord(a,b){if(a.id&&a.id===b.id)return true;const am=clinicalUpper(a.mrn),bm=clinicalUpper(b.mrn);if(am&&bm)return am===bm;const ar=String(a.patient_ic||''),br=String(b.patient_ic||'');if(ar.includes('*')||br.includes('*'))return false;const ai=ar.replace(/[^a-z0-9]/gi,'').toLowerCase(),bi=br.replace(/[^a-z0-9]/gi,'').toLowerCase();return !!(ai&&ai===bi)}
function patientRecordRows(rows){return rows.map(r=>`<tr><td>${esc(r.request_number)}<br><small>${new Date(r.created_at).toLocaleString()}</small></td><td><b>${esc(patientNameCase(r.patient_name))}</b><br>MRN: ${esc(clinicalUpper(r.mrn))}<br><small>IC: ${esc(maskPatientIc(r.patient_ic))}</small></td><td>${esc(patientAgeText(r,r.ot_date))}<br><small>${esc(r.phone)||'—'}</small></td><td><b>${esc(clinicalUpper(r.surgery))}</b><br><small>${esc(clinicalUpper(r.diagnosis))}</small></td><td>${r.ot_date?`<button class="request-slot-card neutral patient-result-slot" onclick="jumpToRequest('${r.ot_date}','${r.id}')"><span>📅 ${formatSystemDate(r.ot_date)}</span><small>${r.slot_type==='SPECIAL'?'Special':'Main'} Slot ${esc(r.slot_number)}</small></button>`:'—'}</td><td>${status(requestManagementStatus(r,user.role!=='STAFF'))}</td><td><div class="patient-result-actions"><button class="mini" onclick="viewPatientRecords('${r.id}')">View Records</button></div></td></tr>`).join('')}
async function findPatient(e){e.preventDefault();const box=$('#patientResults'),query=$('#patientMrn').value.trim();box.innerHTML='<div class="card empty">Searching…</div>';try{const rows=await rpc('orl_find_patient_search',{p_session_token:token,p_search:query});window._patientSearchResults=rows;box.innerHTML=rows.length?`<div class="patient-search-summary">${rows.length} matching record${rows.length===1?'':'s'} found</div><div class="table-wrap patient-search-results"><table><thead><tr><th>Request</th><th>Patient</th><th>Age / Phone</th><th>Procedure / Diagnosis</th><th>OT Slot</th><th>Status</th><th>Actions</th></tr></thead><tbody>${patientRecordRows(rows)}</tbody></table></div>`:'<div class="card empty">No patient record found for this MRN, IC or name.</div>'}catch(x){box.innerHTML=`<div class="card empty">${esc(x.message)}</div>`}}
function viewPatientRecords(id){const selected=(window._patientSearchResults||[]).find(r=>r.id===id);if(!selected)return;const rows=(window._patientSearchResults||[]).filter(r=>samePatientRecord(r,selected));modal(`<h2>Patient Records</h2><p><b>${esc(patientNameCase(selected.patient_name))}</b><br>MRN: ${esc(clinicalUpper(selected.mrn))} · IC: ${esc(maskPatientIc(selected.patient_ic))}</p><div class="table-wrap patient-history"><table><thead><tr><th>Request</th><th>Procedure / Diagnosis</th><th>OT Date</th><th>Status</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.request_number)}<br><small>Booked by: ${esc(r.booked_by_name)||'Unknown'}</small></td><td><b>${esc(clinicalUpper(r.surgery))}</b><br><small>${esc(clinicalUpper(r.diagnosis))}</small></td><td>${r.ot_date?formatSystemDate(r.ot_date):'—'}</td><td>${status(requestManagementStatus(r,user.role!=='STAFF'))}</td></tr>`).join('')}</tbody></table></div><div class="actions"><button class="secondary" onclick="closeModal()">Close</button></div>`)}
const patientSearchObserver=new MutationObserver(configurePatientSearch);if($('#content'))patientSearchObserver.observe($('#content'),{childList:true,subtree:true});
function editSlot(id){const all=(window._schedule||[]).flatMap(x=>x.slots),x=all.find(s=>s.id===id),session=(window._schedule||[]).find(s=>s.slots.some(a=>a.id===id)),countField=user.role==='WEBMASTER'?field('Postpone Count','postpone_count','number'):'';const expectedRequestId=x.request_id;modal(`<h2>Edit Slot ${session.ot_date} ${x.type} ${x.number}</h2><form id="editSlotForm"><div class="grid">${field('Patient IC','patient_ic')}${field('MRN','mrn')}${field('Patient Name','patient_name','text','wide')}${field('Surgery / Procedure','surgery','text','wide')}${field('Diagnosis','diagnosis','text','wide')}${field('Doctor','doctor')}${field('Specialist','specialist')}${field('Phone','phone')}${field('Sub-specialty','sub_specialty')}${countField}<div class="field"><label>Status<select name="action"><option value="CONFIRM">Confirm</option><option value="POSTPONE">Postpone</option><option value="CANCEL">Cancel</option></select><small>Confirm = patient stays in slot<br>Postpone = select a new slot<br>Cancel = record retained with red background</small></label></div><div class="field wide"><label>Remark<textarea name="remark"></textarea></label></div></div><div class="actions"><button class="primary">Save</button><button type="button" class="secondary" onclick="closeModal()">Cancel</button></div></form>`);['patient_ic','mrn','patient_name','surgery','diagnosis','doctor','specialist','sub_specialty','phone','remark','postpone_count'].forEach(k=>{const el=$(`#editSlotForm [name="${k}"]`);if(el)el.value=x[k]??''});$('#editSlotForm').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target)),action=d.action,count=d.postpone_count;delete d.action;delete d.postpone_count;if(action==='POSTPONE'){Object.assign(x,d);closeModal();postponeSlot(id);return}try{await rpc('orl_edit_scheduled_request_checked',{p_session_token:token,p_slot_id:id,p_data:d,p_action:action,p_expected_request_id:expectedRequestId});if(user.role==='WEBMASTER'&&count!=='')await rpc('orl_set_postpone_count',{p_session_token:token,p_request_id:x.request_id,p_count:+count});closeModal();toast(action==='CANCEL'?'Patient cancelled; record retained.':'Patient details updated.');reloadSchedule()}catch(z){toast(z.message);if(z.message.includes('selected OT patient has changed')){closeModal();await reloadSchedule()}}}}
async function restore(){if(!token)return;try{const rows=await rpc('orl_current_user',{p_session_token:token});if(rows[0]){user=rows[0];show()}}catch{sessionStorage.removeItem('orl_session_token')}}
async function refreshNotifications(){if(!user||user.role==='STAFF'||user.must_change_password)return;try{const n=await rpc('orl_get_notifications',{p_session_token:token});const rb=$('[data-page="management"]'),db=$('[data-page="deletions"]');rb.innerHTML=`📁 Request Management ${n.requests?`<i class="nav-badge">${n.requests}</i>`:''}`;db.innerHTML=`🗑️ Cancel Management ${n.deletions?`<i class="nav-badge">${n.deletions}</i>`:''}`;const ub=$('[data-page="users"]');if(ub)ub.innerHTML=`👥 User Management ${n.pin_resets?`<i class="nav-badge">${n.pin_resets}</i>`:''}`}catch{}}
function slotCard(sl,s,admin){const filled=!!sl.patient_name,label=(sl.type==='SPECIAL'?'★ Special Slot ':'Main Slot ')+sl.number,pick=canPickSlot(sl,s),cancelled=sl.request_status==='CANCELLED',age=filled?patientAgeFromIc(sl.patient_ic,s.ot_date):'—',actions=`${pick?`<button class="primary mini" onclick="assignSlot('${sl.id}')">Assign OT Slot</button>`:''}${filled?`<button class="mini" onclick="postponeSlot('${sl.id}')">Postpone</button>${admin&&sl.type==='MAIN'?`<button class="mini" onclick="reassignSlot('${s.session_id}','${sl.id}')">← Reassign</button>`:''}<button class="mini" onclick="editSlot('${sl.id}')">Edit</button>${admin?`<button class="danger mini" onclick="clearSlot('${sl.id}')">Clear</button>`:''}`:admin&&s.status==='ACTIVE'&&!isPastOtDate(s.ot_date)&&sl.status==='AVAILABLE'?`<button class="close-slot mini" onclick="setSlotClosed('${sl.id}',true)">🔒 Close Slot</button>`:admin&&s.status==='ACTIVE'&&sl.status==='CLOSED'?`<button class="mini" onclick="setSlotClosed('${sl.id}',false)">🔓 Reopen Slot</button>`:s.status==='HOLIDAY'?'<span class="muted">Holiday — unavailable</span>':''}`;return `<div class="slot-detail slot-row ${cancelled?'cancelled':sl.status.toLowerCase()}"><div class="slot-cell slot-title" data-label="Slot / Status"><b>${label}</b>${status(cancelled?'CANCELLED':sl.status)}${sl.postpone_count?`<span class="badge">🔁 ×${sl.postpone_count}</span>`:''}</div><div class="slot-cell" data-label="Patient / MRN / IC">${filled?`<b class="patient">${esc(sl.patient_name)}</b><small>MRN: ${esc(sl.mrn)}<br>IC: ${esc(sl.patient_ic)}</small>`:'—'}</div><div class="slot-cell" data-label="Age">${age==='—'?'—':age+' years'}</div><div class="slot-cell" data-label="Phone">${filled?esc(sl.phone):'—'}</div><div class="slot-cell" data-label="Diagnosis">${filled?esc(sl.diagnosis):'—'}</div><div class="slot-cell" data-label="Surgery / Procedure">${filled?esc(sl.surgery):'—'}</div><div class="slot-cell" data-label="Doctor / Specialist">${filled?`${esc(patientNameCase(sl.doctor))}${sl.specialist?`<br><small>${esc(patientNameCase(sl.specialist))}</small>`:''}`:'—'}</div><div class="slot-cell" data-label="Sub-specialty / Remark">${filled?`${status(sl.sub_specialty)}${sl.remark?`<small class="slot-remark">${esc(sl.remark)}</small>`:''}`:'—'}</div><div class="slot-cell slot-actions-cell" data-label="Actions"><div class="slot-actions">${actions}</div></div></div>`}
async function setSlotClosed(id,closed){if(controlBusy)return;controlBusy=true;const owner=token;try{const c=await scheduleControlSelection(id,'SLOT');if(!confirm(`${closed?'Close':'Reopen'} this OT slot?${c.summary}`))return;if(owner!==token)throw Error('Please sign in again.');c.consume();await rpc('orl_set_slot_closed',{p_session_token:owner,p_slot_id:id,p_closed:closed,...c.args});if(owner!==token)return;toast(closed?'OT slot closed.':'OT slot reopened.');await reloadSchedule()}catch(e){toast(e.message)}finally{controlBusy=false}}
async function dashboard(){const c=$('#content'),admin=user.role!=='STAFF',wm=user.role==='WEBMASTER';c.innerHTML=head('Welcome, '+esc(user.display_name),'Your ORL operating theatre overview and priority actions.')+'<div class="card empty ui-loading-card" role="status">Loading dashboard…</div>';try{const d=await rpc('orl_get_dashboard',{p_session_token:token}),next=d.next_ot||null,cap=d.month_capacity||{},actions=d.pending_actions||{},admissions=d.upcoming_admissions||[],alerts=d.postponed_alerts||[],special=d.special_days||[],activity=d.recent_activity||[];c.innerHTML=head('Welcome, '+esc(user.display_name),'Your ORL operating theatre overview and priority actions.')+`<div class="cards dashboard-stats">${dashStat(admin?d.upcoming_ot:d.scheduled,admin?'Upcoming OT Days':'My Scheduled Patients','📅')}${dashStat(d.reserved??d.confirmed,admin?'Reserved Slots':'My Reserved Requests','⏳')}${dashStat(d.pending_cancellations||0,admin?'Pending Cancellations':'My Cancellation Requests','🗑️')}${dashStat(d.postponed||0,admin?'Postponed Patients':'My Postponed Patients','🔁')}${dashStat(d.available_month||0,'Available Slots This Month','✓')}</div><section class="block"><h2>Find Patient Record</h2><form id="patientSearch" class="card toolbar dashboard-search"><label class="grow">MRN Number<input id="patientMrn" placeholder="Enter exact MRN number" required></label><button class="primary">Find Patient</button></form><div id="patientResults"></div></section>${admin?`<section class="block"><h2>Pending Actions</h2><div class="dashboard-actions">${dashAction(actions.requests||0,'Requests awaiting confirmation','management')}${dashAction(actions.cancellations||0,'Cancellation requests to review','deletions')}${dashAction(actions.reserved||0,'Reserved slots requiring attention','management')}${wm?dashAction(actions.database_warnings||0,'Database warnings','database'):''}</div></section>`:''}<div class="dashboard-grid"><section class="card dashboard-panel"><h2>Next OT Day</h2>${next?`<button class="dashboard-next" onclick="jumpToRequest('${next.date}')"><b>${esc(next.day_name)}, ${next.date}</b>${next.title?`<span>🏷️ ${esc(next.title)}</span>`:''}<span>Admission: ${next.admission_date||'—'}</span><small>${next.available} Available · ${next.reserved} Reserved · ${next.confirmed} Confirmed · ${next.closed} Closed</small></button>`:'<div class="empty">No upcoming active OT date.</div>'}</section><section class="card dashboard-panel"><h2>This Month's OT Capacity</h2><div class="capacity-list">${capacityRow('Available',cap.available||0,'available')}${capacityRow('Reserved',cap.reserved||0,'reserved')}${capacityRow('Confirmed',cap.confirmed||0,'confirmed')}${capacityRow('Closed',cap.closed||0,'closed')}</div></section></div><div class="dashboard-grid"><section class="card dashboard-panel"><h2>Upcoming Admissions</h2>${admissions.length?`<div class="dashboard-list">${admissions.map(x=>`<button onclick="jumpToRequest('${x.ot_date}')"><span><b>${esc(x.patient_name)}</b><small>MRN: ${esc(x.mrn)} · ${esc(x.surgery)}</small></span><span class="list-date">Admit ${x.admission_date}<small>OT ${x.ot_date}</small></span></button>`).join('')}</div>`:'<div class="empty">No upcoming admissions.</div>'}</section><section class="card dashboard-panel"><h2>Repeatedly Postponed</h2>${alerts.length?`<div class="dashboard-list">${alerts.map(x=>`<button ${x.ot_date?`onclick="jumpToRequest('${x.ot_date}')"`:''}><span><b>${esc(x.patient_name)}</b><small>MRN: ${esc(x.mrn)} · ${esc(x.surgery)}</small></span><span class="postpone-pill">×${x.postpone_count}</span></button>`).join('')}</div>`:'<div class="empty">No patient postponed two or more times.</div>'}</section></div>${special.length?`<section class="card dashboard-panel block"><h2>🏷️ Special OT This Year</h2><div class="dashboard-special">${special.map(x=>`<button onclick="showSpecialDate('${x.ot_date}')"><b>${esc(x.special_title)}</b><span>${esc(x.day_name)}, ${x.ot_date} →</span></button>`).join('')}</div></section>`:''}${wm?`<section class="card dashboard-panel block"><h2>Recent System Activity</h2>${activity.length?`<div class="activity-list">${activity.map(x=>`<div><span>${new Date(x.occurred_at).toLocaleString()}</span><b>${esc(x.user_name||'System')}</b><strong>${esc(x.action.replaceAll('_',' '))}</strong><small>${esc(x.details)}</small></div>`).join('')}</div>`:'<div class="empty">No recent activity.</div>'}</section>`:''}<section class="block"><h2>Quick Actions</h2><div class="card actions"><button class="primary" onclick="go('submit')">Submit New Request</button><button class="secondary" onclick="go('schedule')">View OT Schedule</button>${admin?'<button class="secondary" onclick="go(\'management\')">Review Requests</button>':''}</div></section>`;$('#patientSearch').onsubmit=findPatient}catch(e){c.innerHTML=head('Welcome, '+esc(user.display_name),'ORL operating theatre overview.')+`<div class="card empty">${esc(e.message)}<br>Dashboard package 015 must be installed first.</div>`}}
function dashStat(value,label,icon){return `<div class="card stat dashboard-stat"><i>${esc(icon)}</i><b>${esc(value??0)}</b><span>${esc(label)}</span></div>`}
function dashAction(value,label,page){return `<button class="card dashboard-action" onclick="go('${page}')"><b>${value}</b><span>${label}</span><strong>Open →</strong></button>`}
function capacityRow(label,value,kind){return `<div class="capacity-row ${kind}"><span>${label}</span><b>${value}</b></div>`}
function modal(html){const cancelHelp=user?.role==='STAFF'?'Cancel = sent to Admin/Webmaster for review; slot releases after approval':'Cancel = OT slot released immediately; cancellation record retained';$('#modalBody').innerHTML=html.replace('Cancel = record retained with red background',cancelHelp);$('#modal').hidden=false;const form=$('#editSlotForm'),select=form?.querySelector('[name="action"]');if(form&&select&&user?.role==='STAFF'){const remark=form.querySelector('[name="remark"]')?.closest('.field');remark?.insertAdjacentHTML('beforebegin','<div class="field wide" id="cancelReasonField" hidden><label>Cancellation Reason<input name="cancel_reason" placeholder="Reason for Admin/Webmaster review"></label></div>');select.onchange=()=>{const f=$('#cancelReasonField'),input=f?.querySelector('input');if(f){f.hidden=select.value!=='CANCEL';input.required=select.value==='CANCEL'}}}}
function toast(s){if(user?.role==='STAFF'&&s==='Patient cancelled; record retained.')s='Cancellation request sent for Admin/Webmaster review. The slot will release after approval.';$('#toast').textContent=s;$('#toast').classList.add('show');setTimeout(()=>$('#toast').classList.remove('show'),3200)}
function setTitle(id){const s=(window._schedule||[]).find(x=>x.session_id===id);modal(`<h2>OT day title for ${s.ot_date}</h2><p>(e.g.: Laser Day, Rhino Day, Paeds Day)<br>Leave empty to remove the title.</p><form id="titleForm"><div class="field"><input name="title" value="${esc(s.special_title||'')}" autofocus></div><div class="actions title-actions"><button class="primary">OK</button><button type="button" class="secondary" onclick="closeModal()">Cancel</button></div></form>`);$('#titleForm').onsubmit=async e=>{e.preventDefault();try{await rpc('orl_set_session',{p_session_token:token,p_session_id:id,p_status:null,p_title:new FormData(e.target).get('title').trim()});closeModal();toast('OT day title updated.');reloadSchedule()}catch(x){toast(x.message)}}}
async function showSpecialDate(date){const d=new Date(date+'T12:00:00'),owner=token,loading=schedule(d.getFullYear(),d.getMonth()+1),list=$('#scheduleList');if(!await loading)return;setTimeout(()=>{if(token!==owner||!list?.isConnected||$('#scheduleList')!==list)return;const card=document.getElementById('d-'+date);if(card){card.scrollIntoView({behavior:'smooth',block:'center'});card.classList.add('date-highlight')}},100)}
async function database(){if(user.role!=='WEBMASTER'){go('dashboard');return}const c=$('#content');c.innerHTML=head('Database Management','Webmaster-only tools for database inspection, backup, repair and controlled data removal.')+`<div id="dbStats" class="cards"><div class="card empty ui-loading-card" role="status">Loading database overview…</div></div><div class="db-tabs"><button onclick="dbFind()">Find Patient</button><button onclick="dbCancelled()">Cancelled Records</button><button onclick="dbClearManagement()">Clear Management</button><button onclick="dbDuplicates()">Duplicate Detector</button><button onclick="dbHealth()">Orphan Checker & Repair</button><button onclick="dbAudit()">Audit Cleanup</button><button onclick="dbImport()">Import Backup</button><button onclick="dbExport()">Export Backup</button></div><div id="dbBody"></div>`;try{const d=await rpc('orl_db_overview',{p_session_token:token});$('#dbStats').innerHTML=`<div class="card stat"><b>${d.patients}</b><span>Patients</span></div><div class="card stat"><b>${d.requests}</b><span>Requests</span></div><div class="card stat"><b>${d.active_slots}</b><span>Occupied Slots</span></div><div class="card stat"><b>${d.cancelled}</b><span>Cancelled</span></div><div class="card stat"><b>${d.postponed}</b><span>Postponed</span></div><div class="card stat"><b>${d.users}</b><span>Users</span></div><div class="card stat"><b>${d.audit}</b><span>Audit Records</span></div><div class="card stat"><b>${formatBytes(d.database_bytes)}</b><span>Database Size</span></div>`;dbFind()}catch(e){$('#dbBody').innerHTML=`<div class="card empty">${esc(e.message)}<br>Database Management package 012 must be installed first.</div>`}}
const formatBytes=n=>{n=Number(n)||0;if(n<1024)return n+' B';if(n<1048576)return(n/1024).toFixed(1)+' KB';return(n/1048576).toFixed(1)+' MB'};
function dbFind(){$('#dbBody').innerHTML=`<section class="db-panel"><h2>Find Patient Data</h2><form id="dbFindForm" class="toolbar"><label class="grow">MRN, Patient IC, Name or Request ID<input id="dbMrn" required></label><button class="primary">Find</button></form><div id="dbResults"></div></section>`;$('#dbFindForm').onsubmit=async e=>{e.preventDefault();const query=$('#dbMrn').value.trim(),box=$('#dbResults');box.innerHTML='<div class="empty">Searching…</div>';try{const rows=await rpc('orl_db_find_patient',{p_session_token:token,p_query:query}),sameMrn=rows.length>0&&rows[0].mrn&&rows.every(r=>r.mrn===rows[0].mrn);box.innerHTML=rows.length?dbPatientTable(rows,sameMrn):'<div class="empty">No matching patient records.</div>'}catch(x){box.innerHTML=`<div class="empty">${esc(x.message)}</div>`}}}
function dbPatientTable(rows,allowAll=false){return `<div class="table-wrap mobile-records"><table><thead><tr><th>Request</th><th>Patient / MRN</th><th>Procedure</th><th>Status</th><th>Created</th><th>Permanent Removal</th></tr></thead><tbody>${rows.map(r=>`<tr><td data-label="Request" class="mobile-card-extra">${esc(r.request_number)}</td><td data-label="Patient / MRN"><b>${esc(r.patient_name)}</b><br>${esc(r.mrn)}<br><small>${esc(maskPatientIc(r.patient_ic))}</small></td><td data-label="Procedure">${esc(r.surgery)}<br><small>${esc(r.diagnosis)}</small></td><td data-label="Status">${status(r.status)}</td><td data-label="Created" class="mobile-card-extra">${new Date(r.created_at||r.cancelled_at).toLocaleString()}</td><td data-label="Permanent Removal"><button class="danger mini" data-db-remove-mode="REQUEST" data-db-remove-value="${esc(r.id)}" ${dbRemovalContext(r,[r])}>Remove This Record</button></td><td class="mobile-card-toggle"><button type="button" class="mobile-card-details-button" data-mobile-card-details aria-expanded="false">View Details</button></td></tr>`).join('')}</tbody></table>${allowAll&&rows.length?`<div class="db-danger-zone"><button class="danger" data-db-remove-mode="MRN" data-db-remove-value="${esc(rows[0].mrn)}" ${dbRemovalContext(rows[0],rows.filter(r=>String(r.mrn).trim().toLowerCase()===String(rows[0].mrn).trim().toLowerCase()))}>Remove All Records for MRN ${esc(rows[0].mrn)}</button></div>`:''}</div>`}
function dbRemovalContext(record,rows){return protectedIcEnabled()?`data-db-generation="${esc(record._ic_generation||'')}" data-db-expected="${esc(JSON.stringify(rows.map(r=>r.id)))}"`:''}
let dbClearRestoreBusy=false;
async function dbClearManagement(){
  const body=$('#dbBody'),owner=token;
  if(user?.role!=='WEBMASTER'||!body)return;
  body.innerHTML='<section class="db-panel"><h2>Clear Management</h2><p>Undo a Clear Slot action when the original slot and request are unchanged. Clear actions before this feature cannot be restored here.</p><div id="dbClearHistory" class="empty" aria-live="polite">Loading…</div></section>';
  const box=$('#dbClearHistory'),current=()=>box.isConnected&&token===owner&&user?.role==='WEBMASTER';
  try{
    const snapshot=await rpc('orl_db_clear_history',{p_session_token:owner});
    if(!current())return;
    if(!snapshot?.generation||!Array.isArray(snapshot.items))throw Error('Could not verify Clear history.');
    if(!snapshot.items.length){box.textContent='No recorded Clear actions in this database generation.';return}
    const slotLabel=row=>`${formatSystemDate(row.ot_date)} · ${row.slot_type==='SPECIAL'?'Special':'Main'} Slot ${row.slot_number}`;
    box.classList.remove('empty');
    box.innerHTML=`<p>Showing the latest 100 Clear actions.</p><div class="table-wrap mobile-records"><table><thead><tr><th>Patient / MRN</th><th>Original OT Slot</th><th>Cleared By</th><th>Cleared On</th><th>Status / Actions</th></tr></thead><tbody>${snapshot.items.map(row=>`<tr><td data-label="Patient / MRN"><b>${esc(row.patient_name||'Record unavailable')}</b><br><small>${esc(row.mrn||'')} ${esc(row.request_number||'')}</small></td><td data-label="Original OT Slot">${esc(slotLabel(row))}</td><td data-label="Cleared By" class="mobile-card-extra">${esc(row.cleared_by)}</td><td data-label="Cleared On" class="mobile-card-extra">${esc(new Date(row.cleared_at).toLocaleString())}</td><td data-label="Status / Actions">${row.restored_at?'Restored':row.can_restore===true?`<button type="button" class="mini" data-clear-event="${esc(row.id)}">Restore</button>`:'Unavailable'}</td><td class="mobile-card-toggle"><button type="button" class="mobile-card-details-button" data-mobile-card-details aria-expanded="false">View Details</button></td></tr>`).join('')}</tbody></table></div>`;
    box.querySelectorAll('[data-clear-event]').forEach(button=>{
      button.onclick=async()=>{
        const row=snapshot.items.find(item=>item.id===button.dataset.clearEvent&&item.can_restore===true);
        if(!row||dbClearRestoreBusy||!current())return;
        if(!confirm(`Restore ${row.patient_name} to ${slotLabel(row)}?`))return;
        if(!current())return;
        dbClearRestoreBusy=true;button.disabled=true;
        try{
          const result=await rpc('orl_db_restore_cleared_case',{p_session_token:owner,p_event_id:row.id,p_generation:snapshot.generation});
          if(result!=='RESTORED')throw Error('Restore was not confirmed. Check Clear Management before retrying.');
          if(current()){toast('Case restored to its original OT slot.');await dbClearManagement()}
        }catch(error){if(current()){toast(error.message);await dbClearManagement()}}
        finally{dbClearRestoreBusy=false}
      };
    });
  }catch(error){if(current())box.textContent=error.message}
}
// Values stay in DOM data attributes, never in executable inline handlers.
document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-db-remove-mode]');
  if(!button||user?.role!=='WEBMASTER')return;
  const mode=button.dataset.dbRemoveMode;
  if(mode==='REQUEST'||mode==='MRN'){
    let expected;try{expected=JSON.parse(button.dataset.dbExpected||'null')}catch{toast('Reload the records before removal.');return}
    dbRemove(mode,button.dataset.dbRemoveValue,button.dataset.dbGeneration,expected);
  }
});
async function dbCancelled(){$('#dbBody').innerHTML='<section class="db-panel"><h2>Cancelled Records</h2><div id="dbResults" class="empty">Loading…</div></section>';try{const rows=await rpc('orl_db_cancelled',{p_session_token:token});$('#dbResults').outerHTML=`<div id="dbResults">${rows.length?dbPatientTable(rows):'<div class="empty">No cancelled records.</div>'}</div>`}catch(e){$('#dbResults').textContent=e.message}}
let dbDuplicateSequence=0;
async function dbDuplicates(){
 if(user?.role!=='WEBMASTER'){toast('Webmaster access required.');return}
 const owner=token,sequence=++dbDuplicateSequence,body=$('#dbBody');if(!body)return;
 body.innerHTML='<section class="db-panel"><h2>Duplicate Patient Detector</h2><p>Webmaster only. Records are grouped by the same MRN or full IC / Passport, never by the masked display. Matching records may belong to separate operations. This scan does not change or delete any records.</p><div id="dbResults" class="empty">Scanning…</div></section>';
 const target=$('#dbResults');
 try{
  const rows=await rpc('orl_db_duplicates',{p_session_token:owner});
  if(owner!==token||user?.role!=='WEBMASTER'||sequence!==dbDuplicateSequence||target!==$('#dbResults'))return;
  if(!Array.isArray(rows)||rows.some(g=>!g||!['MRN','PATIENT IC'].includes(g.match_type)||typeof g.match_value!=='string'||!Array.isArray(g.records)||!Number.isSafeInteger(g.record_count)||g.record_count<2||g.record_count!==g.records.length))throw Error('Unable to verify duplicate matches. Please reload and try again.');
  target.outerHTML=`<div id="dbResults">${rows.length?rows.map(g=>`<div class="duplicate-group"><h3>${esc(g.match_type==='PATIENT IC'?'Full IC / Passport match':g.match_type)}: ${esc(String(g.match_type||'').toUpperCase().includes('IC')?maskPatientIc(g.match_value):g.match_value)} <span class="badge">${g.record_count} records</span></h3>${dbPatientTable(g.records)}</div>`).join(''):'<div class="empty">No matching MRN or full IC / Passport found.</div>'}</div>`;
 }catch(e){if(owner===token&&user?.role==='WEBMASTER'&&sequence===dbDuplicateSequence&&target===$('#dbResults'))target.textContent=e.message}
}
async function dbHealth(){$('#dbBody').innerHTML='<section class="db-panel"><h2>Orphan Checker & Database Repair</h2><div id="dbResults" class="empty">Checking…</div></section>';try{const h=await rpc('orl_db_health',{p_session_token:token});window._dbRepairContext=h._ic_repair||null;const items=[['Scheduled without slot',h.scheduled_without_slot],['Request/slot mismatch',h.slot_request_mismatch],['Available slot containing patient',h.available_with_patient],['Empty slot marked occupied',h.occupied_marked_available],['Invalid reserved request',h.reserved_nonconfirmed_request]];$('#dbResults').outerHTML=`<div id="dbResults"><div class="health ${h.status.toLowerCase()}"><b>${h.status}</b></div><div class="cards health-cards">${items.map(x=>`<div class="card stat"><b>${x[1]}</b><span>${x[0]}</span></div>`).join('')}</div><div class="db-danger-zone"><p>Repair corrects mismatched statuses and request/slot links, then compacts every Main OT list.</p><button class="danger" onclick="dbRepair()">Run Database Repair</button></div></div>`}catch(e){window._dbRepairContext=null;$('#dbResults').textContent=e.message}}
function dbAudit(){$('#dbBody').innerHTML=`<section class="db-panel"><h2>Audit Log Cleanup</h2><p>Records before the selected date will be permanently removed. A new cleanup audit record will always be retained.</p><div class="toolbar"><label>Remove audit before<input id="auditBefore" type="date" required></label><button class="danger" onclick="dbCleanAudit()">Clean Audit Log</button></div></section>`}
async function dbRemove(mode,value,generation,expected){if(protectedIcEnabled()&&user?.role!=='WEBMASTER'){toast('Webmaster access required.');return}if(!['REQUEST','MRN'].includes(mode)||typeof value!=='string'||!value.trim()){toast('Invalid removal request.');return}if(protectedIcEnabled()&&(!generation||!Array.isArray(expected)||!expected.length)){toast('Reload and review the removal targets first.');return}const context=protectedIcEnabled()?{p_generation:generation,p_expected_ids:[...expected]}:{},sessionToken=token;if(!confirm(mode==='MRN'?`Permanently remove ALL patient records for MRN ${value}?`:'Permanently remove this patient request record?'))return;secureDatabaseAction('Permanent Patient Removal','This cannot be undone. The affected OT slot will be released and Main slots compacted.'+(protectedIcEnabled()?' The linked encrypted IC copy will also be removed. Audit and save-recovery history are retained.':''),async password=>{const n=await rpc('orl_db_remove_patient',{p_session_token:sessionToken,p_password:password,p_mode:mode,p_value:value,...context});toast(`${n} patient record(s) removed.`);database()})}
async function dbRepair(){const owner=token,context=window._dbRepairContext;if(protectedIcEnabled()&&!context){toast('Reload Database Health before Repair.');return}if(!confirm('Run database repair and compact all Main OT slots?'))return;window._dbRepairContext=null;secureDatabaseAction('Database Repair','Review the health results before continuing.',async password=>{if(token!==owner)throw new Error('Please sign in again.');const r=await rpc('orl_db_repair',{p_session_token:owner,p_password:password,...(protectedIcEnabled()?{p_repair:context}:{})});toast(`Repair completed: ${r.fixed} item(s) corrected.`);dbHealth()})}
async function dbCleanAudit(){const date=$('#auditBefore').value;if(!date){toast('Select a cutoff date.');return}if(!confirm(`Permanently remove audit records before ${date}?`))return;secureDatabaseAction('Audit Log Cleanup','Deleted audit entries cannot be restored unless you exported a backup.',async password=>{const n=await rpc('orl_db_clean_audit',{p_session_token:token,p_password:password,p_before:date});toast(`${n} audit record(s) removed.`);database()})}
function dbExport(){modal(`<h2>🔐 Export Encrypted Backup</h2><div class="security-warning">The compressed .orlbackup file contains patient records. Keep its passphrase private.</div><form id="backupExportForm"><div class="field"><label>Webmaster Password<input name="password" type="password" autocomplete="current-password" required></label></div><div class="field"><label>Backup Passphrase<input name="passphrase" type="password" minlength="8" autocomplete="new-password" required></label></div><div class="field"><label>Confirm Backup Passphrase<input name="confirm_passphrase" type="password" minlength="8" autocomplete="new-password" required></label></div><label class="confirm-check"><input type="checkbox" required> I understand that this passphrase is required to restore the backup.</label><div class="actions"><button class="primary">Create Backup</button><button type="button" class="secondary" onclick="closeModal()">Cancel</button></div></form>`);$('#backupExportForm').onsubmit=exportEncryptedBackup}
async function exportEncryptedBackup(e){e.preventDefault();const f=e.target,d=Object.fromEntries(new FormData(f)),b=e.submitter;if(d.passphrase!==d.confirm_passphrase){toast('Backup passphrases do not match.');return}b.disabled=true;b.textContent='Creating…';try{const data=await rpc('orl_db_export',{p_session_token:token,p_password:d.password}),plain=new TextEncoder().encode(JSON.stringify(data)),compressed=await streamBytes(plain,'gzip'),salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await backupKey(d.passphrase,salt),cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,compressed)),magic=new TextEncoder().encode('ORLOMS1G'),blob=new Blob([magic,salt,iv,cipher],{type:'application/octet-stream'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`orl-backup-${formatSystemDate(new Date())}.orlbackup`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);closeModal();toast(`Encrypted backup downloaded (${formatBytes(blob.size)}).`)}catch(x){toast(x.message);b.disabled=false;b.textContent='Create Backup'}}
function dbImport(){$('#dbBody').innerHTML=`<section class="db-panel"><h2>Import Encrypted Backup</h2><div class="security-warning">Restore replaces current patient, schedule, holiday, settings and audit data. Existing login accounts are preserved.</div><form id="backupReadForm"><div class="field"><label>ORL Backup File<input name="file" type="file" accept=".orlbackup" required></label></div><div class="field"><label>Backup Passphrase<input name="passphrase" type="password" autocomplete="current-password" required></label></div><div class="actions"><button class="primary">Read and Verify Backup</button></div></form><div id="backupPreview"></div></section>`;$('#backupReadForm').onsubmit=previewBackup}
async function previewBackup(e){e.preventDefault();const d=new FormData(e.target),file=d.get('file'),box=$('#backupPreview'),b=e.submitter;b.disabled=true;b.textContent='Verifying…';window._restoreBackup=null;box.innerHTML='';try{window._restoreBackup=await decodeBackup(file,d.get('passphrase'));const x=window._restoreBackup;if(protectedIcEnabled()){const preview=(await protectedIcClient()).previewBackupVersion(x);if(!preview.canRestore){window._restoreBackup=null;if(x.version===1&&user?.role==='WEBMASTER'){showLegacyBackupConversion(x,box);return}throw new Error(preview.message)}}else if(x.format!=='ORLOMS_BACKUP'||x.version!==1)throw new Error('Unsupported ORL backup format.');box.innerHTML=`<div class="backup-preview"><h3>${protectedIcEnabled()?'File Opened — Server Verification Required':'Verified Backup'}</h3><p>Exported: <b>${new Date(x.exported_at).toLocaleString()}</b><br>By: <b>${esc(x.exported_by)}</b></p><div class="cards">${dashStat(x.requests?.length||0,'Requests','📁')}${dashStat(x.ot_slots?.length||0,'OT Slots','📅')}${dashStat(x.holidays?.length||0,'Holidays / Blocks','🌄')}${dashStat(x.audit_log?.length||0,'Audit Records','🧾')}</div>${x.operational_format==='ORL_OPERATIONS_V1'?`<div class="cards">${dashStat(x.ot_list_drafts.length,'OT Lists','📋')}${dashStat(x.clear_history.length,'Clear History','🗂️')}${dashStat(x.booking_moves.length,'Booking Moves','📅')}</div>`:'<p class="muted">Older backup: saved OT Lists, Clear history and Booking Moves were not included.</p>'}<form id="backupRestoreForm"><div class="field"><label>Confirm Webmaster Password<input name="password" type="password" autocomplete="current-password" required></label></div><label class="confirm-check"><input type="checkbox" required> I understand that current operational data will be replaced by this backup.</label><div class="actions"><button class="danger">Restore This Backup</button></div></form></div>`;$('#backupRestoreForm').onsubmit=restoreBackup}catch(x){window._restoreBackup=null;box.innerHTML=`<div class="card empty">${esc(x.message||'Unable to read backup.')}</div>`}finally{b.disabled=false;b.textContent='Read and Verify Backup'}}
// Legacy conversion only prepares a NEW encrypted file; Restore is a separate workflow.
function showLegacyBackupConversion(source,box){
  window._restoreBackup=null;
  if(!protectedIcEnabled()||user?.role!=='WEBMASTER')throw new Error('Webmaster access required.');
  const owner=user.id,sessionToken=token;
  box.innerHTML=`<div class="backup-preview"><h3>Legacy Backup — Conversion Required</h3><p>Keep the original file. Conversion sends the opened backup securely to this system's server to prepare protected identities. It does not replace current records or restore data.</p><p>A new encrypted .orlbackup file will be downloaded. Keep its passphrase and the identity recovery keys safely; both are needed for protected recovery. Reopen the new file separately if you intend to Restore.</p><form id="backupConvertForm"><div class="field"><label>Confirm Webmaster Password<input name="password" type="password" autocomplete="current-password" required></label></div><div class="field"><label>New Backup Passphrase<input name="passphrase" type="password" minlength="8" autocomplete="new-password" required></label></div><div class="field"><label>Confirm New Backup Passphrase<input name="confirm_passphrase" type="password" minlength="8" autocomplete="new-password" required></label></div><label class="confirm-check"><input name="consent" type="checkbox" required> Prepare a new encrypted file only. Do not Restore.</label><div class="actions"><button class="primary">Convert and Download Copy</button></div><p role="status" id="backupConvertStatus"></p></form></div>`;
  const form=$('#backupConvertForm'),status=$('#backupConvertStatus');
  const stillAuthorized=()=>protectedIcEnabled()&&user?.role==='WEBMASTER'&&user.id===owner&&token===sessionToken;
  form.onsubmit=async e=>{
    e.preventDefault();const b=e.submitter;
    if(b.disabled)return;
    const d=new FormData(form),passphrase=d.get('passphrase');
    if(!stillAuthorized()||!source){status.textContent='Reopen the backup after signing in as Webmaster.';return}
    if(!d.get('consent')||!d.get('password')){status.textContent='Enter your Webmaster password and tick the confirmation.';return}
    if(typeof passphrase!=='string'||passphrase.length<8||passphrase!==d.get('confirm_passphrase')){status.textContent='Use matching backup passphrases of at least 8 characters.';return}
    b.disabled=true;b.textContent='Converting…';status.textContent='Preparing a separate copy. No Restore is running.';
    try{
      const data=await rpc('orl_ic_convert_legacy_backup',{p_session_token:sessionToken,p_password:d.get('password'),p_backup:source});
      const blob=await encodeBackup(data,passphrase);
      if(!stillAuthorized()||!form.isConnected)return;
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);
      a.download=`orl-converted-${crypto.randomUUID()}.orlbackup`;
      try{a.click()}finally{setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
      source=null;form.reset();
      status.textContent='Converted copy prepared; check your downloads. Keep the original. No Restore was performed. Reopen the new file to verify it before considering Restore.';
      b.textContent='Copy Prepared';
    }catch(x){status.textContent=x.message||'Conversion failed. Keep the original file; no Restore was performed.';b.disabled=false;b.textContent='Convert and Download Copy'}
    finally{for(const name of ['password','passphrase','confirm_passphrase'])form.elements[name].value=''}
  };
}
async function encodeBackup(data,passphrase){if(typeof passphrase!=='string'||passphrase.length<8)throw new Error('Backup passphrase must be at least 8 characters.');const plain=new TextEncoder().encode(JSON.stringify(data)),compressed=await streamBytes(plain,'gzip'),salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await backupKey(passphrase,salt),cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,compressed));return new Blob([new TextEncoder().encode('ORLOMS1G'),salt,iv,cipher],{type:'application/octet-stream'})}
async function restoreBackup(e){e.preventDefault();const b=e.submitter;if(!confirm('Replace current operational data with this backup? Server validation must pass before Restore.'))return;b.disabled=true;b.textContent='Restoring…';try{const r=await rpc('orl_db_import',{p_session_token:token,p_password:new FormData(e.target).get('password'),p_backup:window._restoreBackup});window._restoreBackup=null;toast(`Restore completed: ${r.requests} requests and ${r.slots} slots.`);database()}catch(x){toast(x.message);b.disabled=false;b.textContent='Restore This Backup'}}
async function backupKey(passphrase,salt){const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(passphrase),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function streamBytes(bytes,mode){const stream=new Blob([bytes]).stream().pipeThrough(mode==='gzip'?new CompressionStream('gzip'):new DecompressionStream('gzip'));return new Uint8Array(await new Response(stream).arrayBuffer())}
async function decodeBackup(file,passphrase){const raw=new Uint8Array(await file.arrayBuffer());if(raw.length<36||new TextDecoder().decode(raw.slice(0,8))!=='ORLOMS1G')throw new Error('This is not a valid ORL encrypted backup.');try{const salt=raw.slice(8,24),iv=raw.slice(24,36),key=await backupKey(passphrase,salt),compressed=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,raw.slice(36)),plain=await streamBytes(new Uint8Array(compressed),'gunzip');return JSON.parse(new TextDecoder().decode(plain))}catch{throw new Error('Incorrect backup passphrase or damaged backup file.')}}
function secureDatabaseAction(title,warning,action,closeFirst=true){modal(`<h2>🔐 ${title}</h2><div class="security-warning">${esc(warning)}</div><form id="securityForm"><div class="field"><label>Confirm Webmaster Password<input name="password" type="password" autocomplete="current-password" required></label></div><label class="confirm-check"><input type="checkbox" required> I understand and confirm this action.</label><div class="actions"><button class="danger">Confirm</button><button type="button" class="secondary" onclick="closeModal()">Cancel</button></div></form>`);$('#securityForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;b.textContent='Processing…';try{if(closeFirst)closeModal();await action(new FormData(e.target).get('password'))}catch(x){toast(x.message);b.disabled=false;b.textContent='Confirm'}}}
function labelResponsiveTables(root=document){root.querySelectorAll('table').forEach(table=>{const labels=[...table.querySelectorAll('thead th')].map(th=>th.textContent.trim());table.querySelectorAll('tbody tr').forEach(row=>[...row.children].forEach((cell,i)=>{if(cell.tagName==='TD')cell.dataset.label=labels[i]||''}))})}
const tableObserver=new MutationObserver(()=>labelResponsiveTables($('#content')));tableObserver.observe($('#content'),{childList:true,subtree:true});window.addEventListener('resize',()=>labelResponsiveTables($('#content')));document.addEventListener('click',e=>{if(innerWidth<=800&&document.body.classList.contains('menu-open')&&!e.target.closest('aside')&&!e.target.closest('#menu'))document.body.classList.remove('menu-open')});
function showRequiredPasswordChange(){
  if(user.role==='STAFF'){showStaffPinSetup();return}
  const cached=localStorage.getItem('orl_theme_'+user.username.toLowerCase());applyTheme(cached||'OCEAN');
  document.body.classList.add('required-password-change');
  $('#login').hidden=true;$('#app').hidden=false;$('#menu').hidden=true;
  $('#who').textContent=user.display_name;$('#role').textContent=user.role;$('#pageTitle').textContent='Set New Password';
  $('#content').innerHTML=`<section class="required-password-shell"><div class="card required-password-card"><div class="required-password-icon">🔐</div><h1>Set a New Password</h1><p>Your administrator requires you to replace the temporary password before accessing the ORL OT Management System.</p><form id="requiredPasswordForm"><div class="field"><label>New Password<input name="new_password" type="password" minlength="8" maxlength="14" autocomplete="new-password" required autofocus></label></div><div class="field"><label>Confirm New Password<input name="confirm_password" type="password" minlength="8" maxlength="14" autocomplete="new-password" required></label></div>${passwordRequirementsMarkup()}<label class="show-password-option"><input type="checkbox" id="showRequiredPassword"> Show password</label><div class="actions"><button class="primary">Set New Password</button></div></form></div></section>`;
  const form=$('#requiredPasswordForm');form.onsubmit=completeRequiredPasswordChange;bindPasswordRequirements(form);
  $('#showRequiredPassword').onchange=e=>[form.elements.new_password,form.elements.confirm_password].forEach(input=>input.type=e.target.checked?'text':'password');
}
async function completeRequiredPasswordChange(e){
  e.preventDefault();
  const form=e.target,d=Object.fromEntries(new FormData(form)),b=e.submitter;
  if(!passwordPolicyValid(d.new_password)){toast(passwordRuleText);return}
  if(d.new_password!==d.confirm_password){toast('New passwords do not match.');return}
  b.disabled=true;b.textContent='Saving…';
  try{
    await rpc('orl_complete_required_password_change',{p_session_token:token,p_new_password:d.new_password});
    sessionStorage.removeItem('orl_session_token');
    form.parentElement.innerHTML='<div class="required-password-icon">✓</div><h1>Password Updated</h1><p>Your password has been changed successfully. Please sign in again.</p>';
    setTimeout(()=>location.reload(),1400);
  }catch(x){toast(x.message);b.disabled=false;b.textContent='Set New Password'}
}
function show(){
  window.orlMaintenance?.paint();
  if(user.must_change_password){showRequiredPasswordChange();return}
  document.body.classList.remove('required-password-change');
  $('#menu').hidden=false;$('#login').hidden=true;$('#app').hidden=false;$('#who').textContent=user.display_name;$('#role').textContent=user.role;$$('.admin').forEach(x=>x.hidden=user.role==='STAFF');if(user.role==='WEBMASTER'&&!$('[data-page="database"]'))$('#nav').insertAdjacentHTML('beforeend','<span class="webmaster-only">WEBMASTER</span><button data-page="database">🗄️ Database Management</button>');loadAccountTheme();refreshNotifications();go('dashboard')
}
$('#loginForm').onsubmit=async e=>{e.preventDefault();const b=$('#signIn');b.disabled=true;b.textContent='Signing in…';$('#loginMessage').textContent='';try{const rows=await rpc('orl_login',{p_username:$('#username').value.trim(),p_password:$('#password').value});if(!rows[0])throw new Error('Invalid username, PIN or password. After repeated attempts, wait 15 minutes.');token=rows[0].session_token;sessionStorage.setItem('orl_session_token',token);user=rows[0];show()}catch(x){$('#loginMessage').textContent=x.message}finally{b.disabled=false;b.textContent='Sign In'}};
$('#logout').onclick=async()=>{try{await rpc('orl_logout',{p_session_token:token})}catch{}sessionStorage.clear();location.reload()};$('#nav').onclick=e=>{const b=e.target.closest('[data-page]');if(b)go(b.dataset.page)};$('#menu').onclick=()=>document.body.classList.toggle('menu-open');$('#modal').addEventListener('click',guardModalClose,true);$('#modal').addEventListener('input',markModalDirty);$('#modal').addEventListener('change',markModalDirty);
window.orlMaintenance=window.ORLMaintenance.attach({call:legacyRpc,user:()=>user,token:()=>token,
  onBlock:()=>{closeModal();$('#content').replaceChildren();window._schedule=[];window._reviewRows=[];window._deletionRows=[];pendingRequest=null},
  onResume:()=>{if(user&&!user.must_change_password)go(currentPage)},logout:()=>$('#logout').click()});
window.orlMaintenance.start();restore();setInterval(()=>{if(user&&!document.hidden&&!window.orlMaintenance?.blocked())refreshNotifications()},30000);

const renderDashboardPage=dashboard;
dashboard=async function(){
  await renderDashboardPage();
  const content=$('#content'),findSection=$('#patientSearch')?.closest('section');
  const quickSection=[...content.querySelectorAll('section')].find(section=>section.querySelector(':scope > h2')?.textContent.trim()==='Quick Actions');
  if(quickSection&&findSection)content.insertBefore(quickSection,findSection);
};

// Request age and role-aware slot editing (package 022).
function malaysiaIcAge(ic,at=new Date()){const raw=String(ic||'').trim();if(!/^\d{6}(?:-?\d{2})(?:-?\d{4})$/.test(raw))return null;const n=raw.replace(/\D/g,''),yy=+n.slice(0,2),mm=+n.slice(2,4),dd=+n.slice(4,6);let year=2000+yy,dob=new Date(year,mm-1,dd);if(dob>at){year=1900+yy;dob=new Date(year,mm-1,dd)}if(dob.getFullYear()!==year||dob.getMonth()!==mm-1||dob.getDate()!==dd)return null;let age=at.getFullYear()-year;if(at.getMonth()<mm-1||(at.getMonth()===mm-1&&at.getDate()<dd))age--;return age>=0&&age<=130?age:null}
function bindAgeToIc(form,at=new Date()){bindAgeParts(form,at)}
function submit(){const c=$('#content');c.innerHTML=head('Submit Request','All patient details are required except Patient IC / Passport and Remark. Age is calculated automatically from a valid Malaysian IC.')+`<form id="requestForm" class="card"><div class="grid"><div class="field"><label>Patient IC / Passport (optional)<input name="patient_ic" autocomplete="off"></label></div><div class="field"><label>Age<input name="age" type="number" min="0" max="130" required></label><small class="age-help">Auto-calculated for a valid Malaysian IC; otherwise enter manually.</small></div>${field('MRN','mrn')}${field('Patient Name','patient_name')}${field('Surgery','surgery')}${field('Diagnosis','diagnosis')}${field('Doctor','doctor')}${field('Specialist','specialist')}<div class="field"><label>Sub-specialty<select name="sub_specialty" required>${subspecialtyOptions().map(v=>`<option>${esc(v)}</option>`).join('')}</select></label></div>${field('Phone','phone')}<div class="field wide"><label>Remark (optional)<textarea name="remark" rows="3"></textarea></label></div></div><div class="actions"><button class="primary">Confirm and Choose Slot</button><span id="formMsg"></span></div></form>`;const form=$('#requestForm');form.elements.doctor.value=patientNameCase(user.display_name||'');bindAgeToIc(form);form.onsubmit=async e=>{e.preventDefault();const btn=e.submitter,data=Object.fromEntries(new FormData(e.target)),required={age:'Age',mrn:'MRN',patient_name:'Patient Name',surgery:'Surgery',diagnosis:'Diagnosis',doctor:'Doctor',specialist:'Specialist',sub_specialty:'Sub-specialty',phone:'Phone'},missing=Object.entries(required).find(([key])=>!String(data[key]??'').trim());if(missing){$('#formMsg').textContent=`${missing[1]} is required.`;e.target.elements[missing[0]]?.focus();return}Object.keys(data).forEach(key=>{if(typeof data[key]==='string')data[key]=data[key].trim()});btn.disabled=true;$('#formMsg').textContent='Saving…';try{const id=await rpc('orl_create_request',{p_session_token:token,p_data:data});await rpc('orl_confirm_request',{p_session_token:token,p_request_id:id});pendingRequest=id;toast('Request saved. Choose an available slot.');schedule()}catch(x){$('#formMsg').textContent=x.message;btn.disabled=false}}}
function cancerCaseField(checked=false,editable=true){
  return `<label class="cancer-case-choice"><input type="checkbox" name="is_cancer"${checked?' checked':''}${editable?'':' disabled'}> Cancer case</label>`;
}
function editSlotField(label,name,type='text',wide='',editable=true,required=true,afterLabel=''){return `<div class="field ${wide}"><label>${label}<input name="${name}" type="${type}" ${editable?'':'readonly aria-readonly="true"'} ${editable&&required?'required':''}></label>${afterLabel}</div>`}
function monthAvailability(row){
  if(row.main_available==null)return '<small>Availability unavailable</small>';
  return `<small>Main: ${Number(row.main_available)} Available</small>`+(row.special_available!=null?`<small>Special: ${Number(row.special_available)} Available</small>`:'');
}
function scheduleMonthTabs(counts,year,selectedMonth){
  const at=new Date();return counts.map(row=>{
    const key=`${year}-${String(row.month).padStart(2,'0')}`,availability=row.main_available==null?'':Number(row.main_available)>0?'main-open':'main-full';
    return `<button type="button" class="month-tab ${availability} ${otMonthState(key,at)} ${Number(row.month)===selectedMonth?'active':''}" data-ot-month="${key}" onclick="schedule(${year},${Number(row.month)})">${months[row.month-1]}<span class="month-availability">${monthAvailability(row)}</span><small class="month-past-label">PAST</small></button>`;
  }).join('');
}
function sessionAvailability(session){
  if(isPastOtDate(session.ot_date))return '<span class="past-notice">Past date · closed to new requests</span>';const count=type=>session.status==='ACTIVE'?session.slots.filter(sl=>sl.type===type&&sl.status==='AVAILABLE'&&!sl.request_id).length:0;
  const main=count('MAIN');
  return `<span class="main-availability ${main>0?'has-space':'no-space'}">Main: ${main} Available</span><span>Special: ${count('SPECIAL')} Available</span>`;
}
function specialDayAvailability(day){
  if(isPastOtDate(day.date))return '<span class="special-availability past-notice">PAST · No new requests</span>';const badge=(text,kind)=>`<span class="special-availability ${kind}">${esc(text)}</span>`;
  if(day.status==='CANCELLED')return badge('Cancelled','unavailable');
  if(day.status==='HOLIDAY')return badge('Holiday','unavailable');
  if(day.status==='CLOSED')return badge('Closed','unavailable');
  if(day.main_available==null)return badge('Availability unavailable','full');
  return [['Main','main'],['Special','special']].map(([label,key])=>{
    if(day[key+'_available']==null)return '';
    const n=Number(day[key+'_available']),total=Number(day[key+'_total']),closed=Number(day[key+'_closed']);
    return badge(label+': '+(n>0?n+' Available':total===0?'No slots':closed===total?'Closed':closed>0?'Unavailable':'Full'),n>0?'available':closed>0?'unavailable':'full');
  }).join('');
}
function renderSpecialDays(specials){
  const at=new Date(),upcoming=specials.filter(day=>!isPastOtDate(day.date,at));
  const open=document.querySelector("#specialDays .special-directory")?.open===true;
  return `<details class="card special-directory" ${open?"open":""}><summary>🏷️ Special OT Days This Year (${upcoming.length})</summary>${upcoming.map(x=>`<div class="special-directory-row" onclick="showSpecialDate('${x.date}')"><div><b>${esc(x.title)}</b><small>${esc(x.day_name)}, ${formatSystemDate(x.date)}</small></div><div class="special-directory-actions">${specialDayAvailability(x)}<button class="secondary mini">Show Date →</button></div></div>`).join('')||'<p class="muted">No upcoming special OT days.</p>'}</details>`;
}
function subspecialtyOptions(){return ['Gen ORL','Rhinology','Otology','Head & Neck','Paeds','Sleep Surgery']}
function editSubspecialtyField(value,editable){
  const current=String(value??''),options=subspecialtyOptions();
  if(!editable)return editSlotField('Sub-specialty','sub_specialty','text','',false);
  if(!options.includes(current))options.unshift(current);
  return `<div class="field"><label>Sub-specialty<select name="sub_specialty" required>${options.map(v=>`<option value="${esc(v)}"${v===current?' selected':''}>${esc(v)||'Select sub-specialty'}</option>`).join('')}</select></label></div>`;
}
function editSlot(id){const historicalDay=(window._schedule||[]).find(day=>day.slots.some(slot=>slot.id===id));if(historicalDay&&isPastOtDate(historicalDay.ot_date)){if(user?.role==='WEBMASTER'&&protectedIcEnabled()&&typeof openPastCase==='function')return openPastCase(id);toast('Only Webmaster can correct historical records.');return}const all=(window._schedule||[]).flatMap(x=>x.slots),x=all.find(s=>s.id===id),session=(window._schedule||[]).find(s=>s.slots.some(a=>a.id===id)),staff=user.role==='STAFF',full=!staff,countField=user.role==='WEBMASTER'?field('Postpone Count','postpone_count','number'):'';if(x?.request_status==='COMPLETED'){toast('Completed operations are read-only. Open the OT slot to view its history.');return}const expectedRequestId=x.request_id;
  const originalCancer=x.is_cancer,knowsCancer=typeof originalCancer==='boolean',canSetCancer=protectedIcEnabled()&&knowsCancer&&(!staff||!!user.user_id&&x.created_by===user.user_id);
  const cancerControl=!protectedIcEnabled()?'':knowsCancer?cancerCaseField(originalCancer,canSetCancer):'<small>Cancer case flag unavailable. Reload to check it.</small>';
  modal(`<h2>Edit Slot ${session.ot_date} ${x.type} ${x.number}</h2>${staff?'<p class="edit-permission-note">Staff may edit the procedure, diagnosis and Cancer case flag on their own cases. Existing status rules still apply.</p>':''}<form id="editSlotForm"><div class="grid">${editSlotField('Patient IC / Passport','patient_ic','text','',full,false)}${ageFields(!full)}${editSlotField('MRN','mrn','text','',full)}${editSlotField('Patient Name','patient_name','text','wide',full)}${editSlotField('Surgery / Procedure','surgery','text','wide',true)}${editSlotField('Diagnosis','diagnosis','text','wide',true,true,cancerControl)}${editSlotField('Doctor','doctor','text','',full)}${editSlotField('Specialist','specialist','text','',full)}${editSlotField('Phone','phone','text','',full)}${editSubspecialtyField(x.sub_specialty,full)}${countField}<div class="field"><label>Status<select name="action"><option value="CONFIRM">Confirm</option><option value="POSTPONE">Postpone</option><option value="CANCEL">Cancel</option></select><small>Confirm = patient stays in slot<br>Postpone = select a new slot<br>Cancel = record retained with red background</small></label></div><div class="field wide"><label>Remark<textarea name="remark" ${staff?'readonly aria-readonly="true"':''}></textarea></label></div></div><div class="actions"><button class="primary">Save</button><button type="button" class="secondary" onclick="closeModal()">Cancel</button></div></form>`);const form=$('#editSlotForm'),fallbackAge=patientAgeFromIc(x.patient_ic,session.ot_date);['patient_ic','mrn','patient_name','surgery','diagnosis','doctor','specialist','sub_specialty','phone','remark','postpone_count'].forEach(k=>{const el=form.elements[k];if(el)el.value=x[k]??''});if(staff)form.elements.patient_ic.value=maskPatientIc(x.patient_ic);form.elements.age.value=x.age??(fallbackAge==='—'?'':fallbackAge);form.elements.age_months.value=x.age_months??'';if(full)bindAgeToIc(form,new Date(session.ot_date+'T12:00:00'));bindClinicalFormatting(form);configureProtectedIcForm(form,x,full);form.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target)),action=d.action,count=d.postpone_count;delete d.action;delete d.postpone_count;delete d.is_cancer;
    const flag=form.elements.is_cancer;
    if(canSetCancer&&flag&&!flag.disabled&&flag.checked!==originalCancer){
      if(action!=='CONFIRM'){toast('Save the Cancer case change with Confirm before postponing or cancelling.');return}
      d.is_cancer=flag.checked;
    }
    if(staff)d.patient_ic=x.patient_ic;normalizeClinicalFields(d);try{const identityArgs=await protectedIcArgs(form,d);if(protectedIcEnabled()&&user.role==='WEBMASTER'&&count!==''&&count!==undefined&&Number(count)!==Number(x.postpone_count??0)){if(!/^[0-9]{1,3}$/.test(count))throw new Error('Postpone count must be a whole number from 0 to 999.');if(action==='POSTPONE')throw new Error('Save the manual count with Confirm first. Moving a patient adds one automatically.');identityArgs.p_data.postpone_count=count}if(action==='POSTPONE'){if(protectedIcEnabled()){const clinical={...identityArgs.p_data};delete clinical.patient_ic;Object.assign(x,clinical);closeModal();postponeSlot(id);await carryProtectedIcChoice($('#postponeForm'),identityArgs)}else{Object.assign(x,d);closeModal();postponeSlot(id)}return}await rpc('orl_edit_scheduled_request_checked',{p_session_token:token,p_slot_id:id,...identityArgs,p_action:action,p_expected_request_id:expectedRequestId});if(!protectedIcEnabled()&&user.role==='WEBMASTER'&&count!=='')await rpc('orl_set_postpone_count',{p_session_token:token,p_request_id:x.request_id,p_count:+count});closeModal();toast(action==='CANCEL'?'Patient cancelled; record retained.':'Patient details updated.');reloadSchedule()}catch(z){toast(z.message);if(z.message.includes('selected OT patient has changed')){closeModal();await reloadSchedule()}}}}
function slotCard(sl,s,admin){const filled=!!sl.patient_name,label=(sl.type==='SPECIAL'?'★ Special Slot ':'Main Slot ')+sl.number,pick=canPickSlot(sl,s),cancelled=sl.request_status==='CANCELLED',computed=filled?patientAgeFromIc(sl.patient_ic,s.ot_date):'—',age=sl.age??computed,actions=`${pick?`<button class="primary mini" onclick="assignSlot('${sl.id}')">Assign OT Slot</button>`:''}${filled?`<button class="mini" onclick="postponeSlot('${sl.id}')">Postpone</button>${admin&&sl.type==='MAIN'?`<button class="mini" onclick="reassignSlot('${s.session_id}','${sl.id}')">← Reassign</button>`:''}<button class="mini" onclick="editSlot('${sl.id}')">Edit</button>${admin?`<button class="danger mini" onclick="clearSlot('${sl.id}')">Clear</button>`:''}`:admin&&s.status==='ACTIVE'&&!isPastOtDate(s.ot_date)&&sl.status==='AVAILABLE'?`<button class="close-slot mini" onclick="setSlotClosed('${sl.id}',true)">🔒 Close Slot</button>`:admin&&s.status==='ACTIVE'&&sl.status==='CLOSED'?`<button class="mini" onclick="setSlotClosed('${sl.id}',false)">🔓 Reopen Slot</button>`:s.status==='HOLIDAY'?'<span class="muted">Holiday — unavailable</span>':''}`;return `<div class="slot-detail slot-row ${cancelled?'cancelled':sl.status.toLowerCase()}"><div class="slot-cell slot-title" data-label="Slot / Status"><b>${label}</b>${status(cancelled?'CANCELLED':sl.status)}${sl.postpone_count?`<span class="badge">🔁 ×${sl.postpone_count}</span>`:''}</div><div class="slot-cell" data-label="Patient / MRN / IC">${filled?`<b class="patient">${esc(sl.patient_name)}</b><small>MRN: ${esc(sl.mrn)}<br>IC: ${esc(sl.patient_ic)||'—'}</small>`:'—'}</div><div class="slot-cell" data-label="Age">${esc(patientAgeText(sl,s.ot_date))}</div><div class="slot-cell" data-label="Phone">${filled?esc(sl.phone):'—'}</div><div class="slot-cell" data-label="Diagnosis">${filled?esc(sl.diagnosis):'—'}</div><div class="slot-cell" data-label="Surgery / Procedure">${filled?esc(sl.surgery):'—'}</div><div class="slot-cell" data-label="Doctor / Specialist">${filled?`${esc(patientNameCase(sl.doctor))}${sl.specialist?`<br><small>${esc(patientNameCase(sl.specialist))}</small>`:''}`:'—'}</div><div class="slot-cell" data-label="Sub-specialty / Remark">${filled?`${status(sl.sub_specialty)}${sl.remark?`<small class="slot-remark">${esc(sl.remark)}</small>`:''}`:'—'}</div><div class="slot-cell slot-actions-cell" data-label="Actions"><div class="slot-actions">${actions}</div></div></div>`}

// Compact desktop row: postpone count belongs with the patient identifiers.
function slotCard(sl,s,admin){
  const filled=!!sl.patient_name,label=(sl.type==='SPECIAL'?'★ Special Slot ':'Main Slot ')+sl.number;
  const pick=canPickSlot(sl,s),cancelled=sl.request_status==='CANCELLED';
  const computed=filled?patientAgeFromIc(sl.patient_ic,s.ot_date):'—',age=sl.age??computed;
  const postponed=sl.postpone_count?`<span class="badge patient-postpone">🔁 Postponed ×${esc(sl.postpone_count)}</span>`:'';
  const actions=`${pick?`<button class="primary mini" onclick="assignSlot('${sl.id}')">Assign OT Slot</button>`:''}${filled?`<button class="mini" onclick="postponeSlot('${sl.id}')">Postpone</button>${admin&&sl.type==='MAIN'?`<button class="mini" onclick="reassignSlot('${s.session_id}','${sl.id}')">← Reassign</button>`:''}<button class="mini" onclick="editSlot('${sl.id}')">Edit</button>${admin?`<button class="danger mini" onclick="clearSlot('${sl.id}')">Clear</button>`:''}`:admin&&s.status==='ACTIVE'&&!isPastOtDate(s.ot_date)&&sl.status==='AVAILABLE'?`<button class="close-slot mini" onclick="setSlotClosed('${sl.id}',true)">🔒 Close Slot</button>`:admin&&s.status==='ACTIVE'&&sl.status==='CLOSED'?`<button class="mini" onclick="setSlotClosed('${sl.id}',false)">🔓 Reopen Slot</button>`:s.status==='HOLIDAY'?'<span class="muted">Holiday — unavailable</span>':''}`;
  return `<div class="slot-detail slot-row ${cancelled?'cancelled':sl.status.toLowerCase()}"><div class="slot-cell slot-title" data-label="Slot / Status"><b>${label}</b>${status(cancelled?'CANCELLED':sl.status)}</div><div class="slot-cell" data-label="Patient / MRN / IC / Postpone">${filled?`<b class="patient">${esc(sl.patient_name)}</b><small>MRN: ${esc(sl.mrn)}<br>IC: ${esc(sl.patient_ic)||'—'}</small>${postponed}`:'—'}</div><div class="slot-cell" data-label="Age">${esc(patientAgeText(sl,s.ot_date))}</div><div class="slot-cell" data-label="Phone">${filled?esc(sl.phone):'—'}</div><div class="slot-cell" data-label="Diagnosis">${filled?esc(sl.diagnosis):'—'}</div><div class="slot-cell" data-label="Surgery / Procedure">${filled?esc(sl.surgery):'—'}</div><div class="slot-cell" data-label="Doctor / Specialist">${filled?`${esc(patientNameCase(sl.doctor))}${sl.specialist?`<br><small>${esc(patientNameCase(sl.specialist))}</small>`:''}`:'—'}</div><div class="slot-cell" data-label="Sub-specialty / Remark">${filled?`${status(sl.sub_specialty)}${sl.remark?`<small class="slot-remark">${esc(sl.remark)}</small>`:''}`:'—'}</div><div class="slot-cell slot-actions-cell" data-label="Actions"><div class="slot-actions">${actions}</div></div></div>`;
}

// Consistent user-facing dates and OT list document generation.
function formatSystemDate(value){
  if(!value)return '—';
  const match=String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(match)return `${match[3]}-${match[2]}-${match[1]}`;
  const date=value instanceof Date?value:new Date(value);
  if(Number.isNaN(date.getTime()))return esc(value);
  return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuala_Lumpur',day:'2-digit',month:'2-digit',year:'numeric'}).format(date).replaceAll('/','-');
}
function formatSystemDateTime(value){
  if(!value)return '—';
  const date=value instanceof Date?value:new Date(value);
  if(Number.isNaN(date.getTime()))return formatSystemDate(value);
  return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuala_Lumpur',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(date).replaceAll('/','-').replace(',','');
}
function formatPatientIc(value){
  const raw=String(value||'').trim(),digits=raw.replace(/\D/g,'');
  return digits.length===12?`${digits.slice(0,6)}-${digits.slice(6,8)}-${digits.slice(8)}`:raw;
}
function maskPatientIc(value){
  const raw=String(value||'').trim();
  if(!raw)return '—';
  if(/^\d{6}-\*{2}-\*{4}$/.test(raw)||/^\*{6}-\*{2}-\d{4}$/.test(raw))return raw;
  const digits=raw.replace(/\D/g,'');
  if(digits.length===12)return `${digits.slice(0,6)}-**-****`;
  const compact=raw.replace(/\s+/g,'');
  if(compact.length<=4)return '*'.repeat(Math.max(4,compact.length));
  return `${'*'.repeat(Math.max(4,Math.min(8,compact.length-4)))}${compact.slice(-4)}`;
}
function formatOtDocumentDate(value){
  const match=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!match)return formatSystemDate(value);
  const monthNames=['JANUARI','FEBRUARI','MAC','APRIL','MEI','JUN','JULAI','OGOS','SEPTEMBER','OKTOBER','NOVEMBER','DISEMBER'];
  const dayNames=['AHAD','ISNIN','SELASA','RABU','KHAMIS','JUMAAT','SABTU'],date=new Date(`${value}T12:00:00`);
  return `${Number(match[3])} ${monthNames[Number(match[2])-1]} ${match[1]} (${dayNames[date.getDay()]})`;
}
function xmlText(value){return String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;')}
function xmlParagraph(value,bold=false,align='center',before=0,after=0,size=20){
  const lines=String(value??'').split(/\r?\n/),runs=lines.map((line,index)=>`<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="${size}"/>${bold?'<w:b/>':''}</w:rPr><w:t xml:space="preserve">${xmlText(line)}</w:t>${index<lines.length-1?'<w:br/>':''}</w:r>`).join('');
  return `<w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:before="${before}" w:after="${after}" w:line="240" w:lineRule="auto"/></w:pPr>${runs||'<w:r><w:t></w:t></w:r>'}</w:p>`;
}
function zipCrc32(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return(crc^0xffffffff)>>>0}
function zipU16(value){return new Uint8Array([value&255,(value>>>8)&255])}
function zipU32(value){return new Uint8Array([value&255,(value>>>8)&255,(value>>>16)&255,(value>>>24)&255])}
function createDocxBlob(entries){
  const encoder=new TextEncoder(),local=[],central=[];let offset=0;
  for(const [name,content] of Object.entries(entries)){
    const nameBytes=encoder.encode(name),data=typeof content==='string'?encoder.encode(content):content,crc=zipCrc32(data),size=data.length;
    const localHeader=[zipU32(0x04034b50),zipU16(20),zipU16(0),zipU16(0),zipU16(0),zipU16(0),zipU32(crc),zipU32(size),zipU32(size),zipU16(nameBytes.length),zipU16(0),nameBytes,data];
    local.push(...localHeader);
    central.push(zipU32(0x02014b50),zipU16(20),zipU16(20),zipU16(0),zipU16(0),zipU16(0),zipU16(0),zipU32(crc),zipU32(size),zipU32(size),zipU16(nameBytes.length),zipU16(0),zipU16(0),zipU16(0),zipU16(0),zipU32(0),zipU32(offset),nameBytes);
    offset+=localHeader.reduce((total,part)=>total+part.length,0);
  }
  const centralSize=central.reduce((total,part)=>total+part.length,0),count=Object.keys(entries).length;
  return new Blob([...local,...central,zipU32(0x06054b50),zipU16(0),zipU16(0),zipU16(count),zipU16(count),zipU32(centralSize),zipU32(offset),zipU16(0)],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
function generateOtList(sessionId){
  if(!['ADMIN','WEBMASTER'].includes(user?.role)){toast('Only Admin or Webmaster can generate the OT list.');return}
  const session=(window._schedule||[]).find(x=>x.session_id===sessionId);
  if(!session){toast('OT date could not be found.');return}
  const patients=session.slots.filter(x=>x.patient_name&&x.ot_hold!==true&&x.request_status!=='CANCELLED'&&x.status!=='AVAILABLE'&&x.status!=='CLOSED');
  if(!patients.length){toast('No scheduled patients are available for this OT list.');return}
  const widths=[458,2204,702,1186,2562,2505,1862,1519,1497,980];
  const cell=(value,width,bold=false)=>`<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${xmlParagraph(value,bold,'center',0,0,!bold&&width===980?16:20)}</w:tc>`;
  const row=(values,bold=false,header=false)=>`<w:tr><w:trPr>${header?'<w:tblHeader/>':''}<w:trHeight w:val="900" w:hRule="atLeast"/></w:trPr>${values.map((value,index)=>cell(value,widths[index],bold)).join('')}</w:tr>`;
  const header=row(['No','Nama Pesakit\nNombor IC\nMRN','Umur','Wad\nJantina\nBerat\nBadan','Diagnosis Utama +\nDiagnosis Lain','Prosedur','Catatan Khas\nSpecial\nPerioperative\n(Remarks)','Jangka\nMasa (Mm:Ss)\nGA/LA\nDarah','Pakar Bedah /\nPegawai\nPerubatan','Sub'],true,true);
  const body=patients.map((sl,index)=>row([`${index+1}.`,[sl.patient_name,maskPatientIc(sl.patient_ic),sl.mrn].filter(Boolean).join('\n'),patientAgeText(sl,session.ot_date,true),'',sl.diagnosis,sl.surgery,'','','',sl.sub_specialty])).join('')+row(['','','','','','','','','','']);
  const dateText=formatSystemDate(session.ot_date),documentDate=formatOtDocumentDate(session.ot_date),created=new Date().toISOString();
  const table=`<w:tbl><w:tblPr><w:tblW w:w="15480" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="777777"/><w:left w:val="single" w:sz="4" w:color="777777"/><w:bottom w:val="single" w:sz="4" w:color="777777"/><w:right w:val="single" w:sz="4" w:color="777777"/><w:insideH w:val="single" w:sz="4" w:color="777777"/><w:insideV w:val="single" w:sz="4" w:color="777777"/></w:tblBorders><w:tblCellMar><w:top w:w="70" w:type="dxa"/><w:left w:w="45" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:right w:w="45" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(width=>`<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${header}${body}</w:tbl>`;
  const documentXml=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${xmlParagraph('JABATAN OTORINOLARINGOLOGI, HOSPITAL SULTANAH\nBAHIYAH, ALOR SETAR, KEDAH.\nPEMBEDAHAN : DEWAN BEDAH UTAMA - OR 2\nTARIKH: '+documentDate+'.\nPAKAR BEDAH:',true,'center',80,240)}${xmlParagraph('PARAMEDIK:',true,'right',0,80)}${table}${xmlParagraph('(DR MOHD AYZAM BIN HJ AHMAD)\nPerakuan pendaftaran: 38861\nKetua Jabatan & Pakar Perunding ORL\nHospital Sultanah Bahiyah, Alor Setar, Kedah.',false,'left',920,0)}<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="677" w:right="677" w:bottom="619" w:left="677" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const entries={
    '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>',
    '_rels/.rels':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>',
    'word/document.xml':documentXml,
    'word/_rels/document.xml.rels':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/></Relationships>',
    'word/styles.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="20"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>',
    'word/settings.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>',
    'docProps/core.xml':`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>OT List ${dateText}</dc:title><dc:creator>ORL OT Management System</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${created}</dcterms:created></cp:coreProperties>`,
    'docProps/app.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>ORL OT Management System</Application></Properties>'
  };
  const blob=createDocxBlob(entries),link=document.createElement('a');
  link.href=URL.createObjectURL(blob);link.download=`OT-List-${dateText}.docx`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),1000);toast('OT list generated and downloaded.');
}
function scheduleCard(s,hs){
  const available=s.slots.filter(x=>x.status==='AVAILABLE').length,reserved=s.slots.filter(x=>x.status==='RESERVED').length,confirmed=s.slots.filter(x=>x.status==='CONFIRMED').length,admin=user.role!=='STAFF';
  const preview=s.slots.map(x=>{const label=`${x.type==='SPECIAL'?'★':''}S${x.number}`,cls=`collapsed-slot ${x.request_status==='CANCELLED'?'cancelled':x.status.toLowerCase()}`;return canPickSlot(x,s)?`<button type="button" class="${cls} selectable" onclick="assignSlot('${x.id}')" title="Assign request to ${label}">${label}</button>`:`<span class="${cls}">${label}</span>`}).join('');
  return `<article class="session-card ${s.status.toLowerCase()}" id="d-${s.ot_date}"><div class="session-head"><div><div class="session-date">${esc(s.day_name)}, ${formatSystemDate(s.ot_date)} ${status(s.status)} ${s.special_title?`<span class="badge">🏷️ ${esc(s.special_title)}</span>`:''} ${s.holiday_name?`<em>${esc(s.holiday_name)}</em>`:''}</div><div class="admit">Admission: ${formatSystemDate(admissionDate(s.ot_date,hs))}</div><div class="session-summary">${sessionAvailability(s)}<span>${confirmed} Confirmed</span>${reserved?`<span>${reserved} Reserved</span>`:''}</div></div><div class="session-controls">${admin?`<button class="mini" onclick="setTitle('${s.session_id}')">🏷️ Title</button><button class="mini" onclick="generateOtList('${s.session_id}')">Print</button>${s.status==='ACTIVE'?`<button class="danger mini" onclick="setSession('${s.session_id}','CANCELLED')">Cancel OT</button>`:`<button class="mini" onclick="setSession('${s.session_id}','ACTIVE')">Activate (Override)</button>`}`:''}<button class="session-toggle" onclick="toggleOT('${s.ot_date}',this)">View OT ▾</button></div></div><div class="collapsed-slots">${preview}</div><div class="slot-grid"><div class="slot-list-head"><span>Slot / Status</span><span>Patient / MRN / IC</span><span>Age</span><span>Phone</span><span>Diagnosis</span><span>Surgery / Procedure</span><span>Doctor / Specialist</span><span>Sub-specialty / Remark</span><span>Actions</span></div>${s.slots.map(sl=>slotCard(sl,s,admin)).join('')}</div></article>`;
}
function formatVisibleDateText(text){
  let result=String(text||'').replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g,'$3-$2-$1');
  const locale=Intl.DateTimeFormat().resolvedOptions().locale||'',monthFirst=/^en-US\b/i.test(locale);
  result=result.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})(?=,)/g,(_,a,b,y)=>monthFirst?`${String(b).padStart(2,'0')}-${String(a).padStart(2,'0')}-${y}`:`${String(a).padStart(2,'0')}-${String(b).padStart(2,'0')}-${y}`);
  return result.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g,(_,d,m,y)=>`${String(d).padStart(2,'0')}-${String(m).padStart(2,'0')}-${y}`);
}
function formatVisibleDates(root){
  if(!root)return;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];
  while(walker.nextNode())if(!walker.currentNode.parentElement?.closest('script,style,textarea'))nodes.push(walker.currentNode);
  nodes.forEach(node=>{const formatted=formatVisibleDateText(node.nodeValue);if(formatted!==node.nodeValue)node.nodeValue=formatted});
}
const dateObserver=new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType===Node.TEXT_NODE){const value=formatVisibleDateText(node.nodeValue);if(value!==node.nodeValue)node.nodeValue=value}else if(node.nodeType===Node.ELEMENT_NODE)formatVisibleDates(node)})));
dateObserver.observe($('#content'),{childList:true,subtree:true});dateObserver.observe($('#modalBody'),{childList:true,subtree:true});formatVisibleDates(document);
async function dbCleanAudit(){const date=$('#auditBefore').value;if(!date){toast('Select a cutoff date.');return}if(!confirm(`Permanently remove audit records before ${formatSystemDate(date)}?`))return;secureDatabaseAction('Audit Log Cleanup','Deleted audit entries cannot be restored unless you exported a backup.',async password=>{const n=await rpc('orl_db_clean_audit',{p_session_token:token,p_password:password,p_before:date});toast(`${n} audit record(s) removed.`);database()})}

// Active request duplicate protection (package 023).
let duplicateCheckTimer=0,duplicateCheckSequence=0;
function openExistingRequest(date){
  if(date){jumpToRequest(date);return}
  const mrn=$('#requestForm')?.elements.mrn?.value.trim()||'';
  go('dashboard');setTimeout(()=>{const input=$('#patientMrn');if(input){input.value=mrn;findPatient({preventDefault(){}})}},200);
}
function renderDuplicateWarning(result,mrn){
  const box=$('#duplicateCheck');if(!box)return;
  const matches=result?.matches||[],exact=Number(result?.exact_count||0)>0;
  if(!matches.length){box.innerHTML='<div class="duplicate-clear">✓ No active record found for this MRN.</div>';return}
  const rows=matches.map(x=>`<div class="duplicate-match ${x.exact?'exact':''}"><span><b>${esc(x.request_number)}</b> ${status(x.status)}<small>${esc(x.patient_name)} · ${esc(x.surgery)}${x.ot_date?` · OT ${formatSystemDate(x.ot_date)}`:''}</small></span><div class="booking-duplicate-actions"><button type="button" class="mini" onclick="openExistingRequest('${/^\d{4}-\d{2}-\d{2}$/.test(x.ot_date||'')?x.ot_date:''}')">Open Existing</button>${x.exact&&bookingUuid(x.id)?x.ot_date?`<button type="button" class="mini" onclick="openBookingMove('${x.id}')">Request Move</button>`:bookingAdmin()&&x.status==='APPROVED'?`<button type="button" class="mini" onclick="openBookingAssign('${x.id}')">Assign Existing</button>`:'':''}</div></div>`).join('');
  box.innerHTML=`<section class="duplicate-warning ${exact?'exact':'related'}"><strong>${exact?'Duplicate entry blocked':'Existing patient record found'}</strong><p>${exact?'This MRN and procedure already have an active request. Use the existing record. Earlier date = Reassign; later = Postpone after approval. Same-date duplicates are rejected.':$('#requestForm')?.elements.surgery?.value.trim()?'The MRN exists, but the procedure is different. You may continue after checking the records below.':'This MRN has an active record. Enter the procedure to check whether this is a duplicate.'}</p>${rows}</section>`;
}
async function checkDuplicateRequest(render=true){
  const form=$('#requestForm'),mrn=form?.elements.mrn?.value.trim()||'',surgery=form?.elements.surgery?.value.trim()||'',box=$('#duplicateCheck');
  if(!mrn){if(render&&box)box.innerHTML='';return {has_active:false,exact_count:0,matches:[]}}
  const sequence=++duplicateCheckSequence;if(render&&box)box.innerHTML='<div class="duplicate-checking">Checking active records…</div>';
  try{const result=await rpc('orl_check_duplicate_request',{p_session_token:token,p_mrn:mrn,p_surgery:surgery});if(sequence!==duplicateCheckSequence)return window._duplicateCheck||result;window._duplicateCheck=result;if(render)renderDuplicateWarning(result,mrn);return result}catch(error){if(render&&sequence===duplicateCheckSequence)box.innerHTML=`<div class="duplicate-check-error">Unable to check duplicates: ${esc(error.message)}</div>`;throw error}
}
function queueDuplicateCheck(){clearTimeout(duplicateCheckTimer);duplicateCheckTimer=setTimeout(()=>checkDuplicateRequest(true).catch(()=>{}),450)}
function submit(){
  const c=$('#content'),admin=['ADMIN','WEBMASTER'].includes(user.role);
  c.innerHTML=head('Submit Request','All patient details are required except Patient IC / Passport and Remark. Age is calculated automatically from a valid Malaysian IC.')+`<form id="requestForm" class="card"><div class="grid"><div class="field"><label>Patient IC / Passport (optional)<input name="patient_ic" autocomplete="off"></label></div><div class="field"><label>Age<input name="age" type="number" min="0" max="130" required></label><small class="age-help">Auto-calculated for a valid Malaysian IC; otherwise enter manually.</small></div>${field('MRN','mrn')}${field('Patient Name','patient_name')}${field('Surgery','surgery')}${field('Diagnosis','diagnosis')}${field('Doctor','doctor')}${field('Specialist','specialist')}<div class="field"><label>Sub-specialty<select name="sub_specialty" required>${subspecialtyOptions().map(v=>`<option>${esc(v)}</option>`).join('')}</select></label></div>${field('Phone','phone')}<div id="duplicateCheck" class="wide" aria-live="polite"></div><div class="field wide"><label>Remark (optional)<textarea name="remark" rows="3"></textarea></label></div></div><div class="actions"><button class="primary">Confirm and Choose Slot</button><span id="formMsg"></span></div></form>`;
  const form=$('#requestForm');form.elements.doctor.value=patientNameCase(user.display_name||'');bindAgeToIc(form);form.elements.mrn.addEventListener('input',queueDuplicateCheck);form.elements.surgery.addEventListener('input',queueDuplicateCheck);form.elements.mrn.addEventListener('blur',queueDuplicateCheck);form.elements.surgery.addEventListener('blur',queueDuplicateCheck);
  form.onsubmit=async e=>{e.preventDefault();const btn=e.submitter,required={age:'Age',mrn:'MRN',patient_name:'Patient Name',surgery:'Surgery',diagnosis:'Diagnosis',doctor:'Doctor',specialist:'Specialist',sub_specialty:'Sub-specialty',phone:'Phone'},initial=Object.fromEntries(new FormData(form)),missing=Object.entries(required).find(([key])=>!String(initial[key]??'').trim());if(missing){$('#formMsg').textContent=`${missing[1]} is required.`;form.elements[missing[0]]?.focus();return}
    btn.disabled=true;$('#formMsg').textContent='Checking for duplicate records…';
    try{const duplicate=await checkDuplicateRequest(false),exact=Number(duplicate?.exact_count||0)>0;if(exact){const allow=form.elements.allow_duplicate,reason=form.elements.duplicate_reason;if(!admin){renderDuplicateWarning(duplicate,form.elements.mrn.value.trim());$('#formMsg').textContent='Duplicate blocked. Open the existing request.';btn.disabled=false;return}if(!allow){renderDuplicateWarning(duplicate,form.elements.mrn.value.trim());$('#formMsg').textContent='Review the duplicate warning before continuing.';btn.disabled=false;return}if(!allow.checked||!reason.value.trim()){reason.disabled=false;reason.required=true;reason.focus();$('#formMsg').textContent='Confirm the override and enter a reason.';btn.disabled=false;return}}
      const data=Object.fromEntries(new FormData(form));data.allow_duplicate=!!form.elements.allow_duplicate?.checked;Object.keys(data).forEach(key=>{if(typeof data[key]==='string')data[key]=data[key].trim()});$('#formMsg').textContent='Saving…';const id=await rpc('orl_create_request',{p_session_token:token,p_data:data});await rpc('orl_confirm_request',{p_session_token:token,p_request_id:id});pendingRequest=id;toast(data.allow_duplicate?'Duplicate override recorded. Choose an available slot.':'Request saved. Choose an available slot.');schedule()
    }catch(error){$('#formMsg').textContent=error.message;btn.disabled=false}
  };
}

// Interactive OT Schedule (package 025).
function patientNameCase(value){
  return String(value||'').trim().toLowerCase().replace(/(^|[\s\-\/@'])([a-z])/g,(_,prefix,letter)=>prefix+letter.toUpperCase());
}
function clinicalUpper(value){return String(value||'').trim().toUpperCase()}
function normalizeClinicalFields(data){
  for(const name of ['doctor','specialist'])if(Object.hasOwn(data,name))data[name]=patientNameCase(data[name]);
  if(Object.hasOwn(data,'patient_name'))data.patient_name=patientNameCase(data.patient_name);
  if(Object.hasOwn(data,'mrn'))data.mrn=clinicalUpper(data.mrn);
  if(Object.hasOwn(data,'diagnosis'))data.diagnosis=clinicalUpper(data.diagnosis);
  if(Object.hasOwn(data,'surgery'))data.surgery=clinicalUpper(data.surgery);
  return data;
}
function bindClinicalFormatting(form){
  const formats={doctor:patientNameCase,specialist:patientNameCase,patient_name:patientNameCase,mrn:clinicalUpper,diagnosis:clinicalUpper,surgery:clinicalUpper};
  Object.entries(formats).forEach(([name,formatter])=>form.elements[name]?.addEventListener('blur',event=>{event.target.value=formatter(event.target.value)}));
}
function requestFormMarkup(buttonText='Confirm and Choose Slot',extraClass='card',cancerEnabled=false){
  return `<form id="requestForm" class="${extraClass} request-form-v2"><div class="grid">${field('Patient Name','patient_name')}<div class="field"><label>Patient IC / Passport (optional)<input name="patient_ic" autocomplete="off"></label></div><div class="field mrn-field"><label>MRN<input name="mrn" type="text" required></label><div id="duplicateCheck" aria-live="polite"></div></div>${ageFields()}<div class="field request-full-row"><label>Diagnosis<input name="diagnosis" type="text" required></label>${cancerEnabled?cancerCaseField():''}</div><div class="field request-full-row"><label>Surgery / Procedure<input name="surgery" type="text" required></label></div>${field('Doctor','doctor')}${field('Specialist','specialist')}<div class="field"><label>Sub-specialty<select name="sub_specialty" required>${subspecialtyOptions().map(v=>`<option>${esc(v)}</option>`).join('')}</select></label></div>${field('Phone','phone')}<div class="field request-full-row"><label>Remark (optional)<textarea name="remark" rows="3"></textarea></label></div></div><div class="actions"><button class="primary">${esc(buttonText)}</button><span id="formMsg"></span></div></form>`;
}
function bindRequestForm(form,target=null){
  const formOwner=token;
  form.dataset.bookingDate=target?.date||'';
  if(protectedIcEnabled())showPendingCreation(form).catch(error=>{$('#formMsg').textContent=error.message});
  const admin=['ADMIN','WEBMASTER'].includes(user.role);
  form.elements.doctor.value=patientNameCase(user.display_name||'');bindAgeToIc(form,target?new Date(target.date+'T12:00:00'):new Date());bindClinicalFormatting(form);
  form.elements.mrn.addEventListener('input',queueDuplicateCheck);form.elements.surgery.addEventListener('input',queueDuplicateCheck);
  form.elements.mrn.addEventListener('blur',queueDuplicateCheck);form.elements.surgery.addEventListener('blur',queueDuplicateCheck);
  form.onsubmit=async event=>{
    event.preventDefault();if(target&&isPastOtDate(target.date)){$('#formMsg').textContent='Past OT dates are closed to new bookings. Choose today or a future date.';return}
    if(protectedIcEnabled()){
      if(token!==formOwner){$('#formMsg').textContent='Please sign in again and reopen the request form.';return}
      try{if(await showPendingCreation(form))return}catch(error){$('#formMsg').textContent=error.message;return}
    }
    const button=event.submitter||form.querySelector('button[type="submit"],button:not([type])');
    const required={age:'Age',mrn:'MRN',patient_name:'Patient Name',surgery:'Surgery',diagnosis:'Diagnosis',doctor:'Doctor',specialist:'Specialist',sub_specialty:'Sub-specialty',phone:'Phone'};
    const initial=Object.fromEntries(new FormData(form)),missing=Object.entries(required).find(([key])=>!String(initial[key]??'').trim());
    if(missing){$('#formMsg').textContent=`${missing[1]} is required.`;form.elements[missing[0]]?.focus();return}
    button.disabled=true;$('#formMsg').textContent='Checking for duplicate records…';let createdId=null,confirmed=false;
    try{
      const duplicate=await checkDuplicateRequest(false),exact=Number(duplicate?.exact_count||0)>0;
      if(exact){
        renderDuplicateWarning(duplicate);
        const same=target&&(duplicate.matches||[]).some(x=>x.exact&&x.ot_date===target.date);
        const message=same?'Duplicate rejected: this case is already booked on this OT date.':'Duplicate blocked. Open Existing or Request Move; no second request was created.';
        $('#formMsg').textContent=message;toast(message);button.disabled=false;return;
      }
      const data=Object.fromEntries(new FormData(form));data.allow_duplicate=false;
      if(protectedIcEnabled()&&form.elements.is_cancer?.checked===true)data.is_cancer=true;else delete data.is_cancer;
      Object.keys(data).forEach(key=>{if(typeof data[key]==='string')data[key]=data[key].trim()});normalizeClinicalFields(data);
      if(protectedIcEnabled()&&token!==formOwner)throw Error('Please sign in again and reopen the request form.');
      if(target?.dateOnly){
        if(!protectedIcEnabled()||user?.role!=='STAFF')throw Error('The OT date request is no longer available.');
        if(isPastOtDate(target.date))throw Error('Past OT dates are closed to new bookings.');
        data.requested_ot_date=target.date;
        $('#formMsg').textContent='Saving…';
        createdId=await rpc('orl_create_request',{p_session_token:formOwner,p_data:data});
        await (await protectedIcClient()).creation.acknowledge(createdId);
        if(token!==formOwner)return;
        pendingRequest=null;closeModal();go('requests');toast('OT date requested. Awaiting slot assignment.');
        return;
      }
      if(target&&isPastOtDate(target.date))throw Error('Past OT dates are closed to new bookings.');$('#formMsg').textContent='Saving…';createdId=await rpc('orl_create_request',{p_session_token:formOwner,p_data:data});
      await rpc('orl_confirm_request',{p_session_token:formOwner,p_request_id:createdId});confirmed=true;pendingRequest=createdId;
      if(target){
        $('#formMsg').textContent='Assigning selected slot…';
        const result=await rpc('orl_assign_slot',{p_session_token:formOwner,p_request_id:createdId,p_slot_id:target.slotId,
          ...(protectedIcEnabled()?{p_slot_generation:target.generation}:{})});
        pendingRequest=null;closeModal();toast(result==='CONFIRMED'?'Patient assigned and confirmed.':'Slot reserved for Admin approval.');
        await reloadSchedule({forceOpenDate:target.date});
      }else{
        toast(data.allow_duplicate?'Duplicate override recorded. Choose an available slot.':'Request saved. Choose an available slot.');schedule();
      }
    }catch(error){
      if(protectedIcEnabled()){
        if(token!==formOwner)return;
        pendingRequest=null;$('#formMsg').textContent=error.message+' Use Check Previous Save before continuing.';button.disabled=false;
        await showPendingCreation(form).catch(()=>{});return;
      }
      if(target&&createdId&&confirmed){
        closeModal();pendingRequest=createdId;toast('Request saved, but this slot is no longer available. Please choose another slot.');
        await reloadSchedule({forceOpenDate:target.date});
      }else{$('#formMsg').textContent=error.message;button.disabled=false}
      if(protectedIcEnabled())showPendingCreation(form).catch(()=>{});
    }
  };
}
function submit(){
  const c=$('#content');
  c.innerHTML=head('Submit Request','Enter the patient details. Tick Cancer case only if applicable. Age is calculated automatically from a valid Malaysian IC.')+requestFormMarkup('Confirm and Choose Slot','card',protectedIcEnabled());
  const form=$('#requestForm');bindRequestForm(form);
}
function directRequestAllowed(sl,s){return s.status==='ACTIVE'&&!isPastOtDate(s.ot_date)&&sl.status==='AVAILABLE'&&(user.role!=='STAFF'||sl.type==='MAIN')}
function canRequestOtDate(day){
  if(user?.role!=='STAFF'||pendingRequest||!protectedIcEnabled()||day.status!=='ACTIVE'||isPastOtDate(day.ot_date))return false;
  const main=day.slots.filter(slot=>slot.type==='MAIN');
  const open=slot=>slot.status==='AVAILABLE'&&!slot.request_id;
  return main.length>0&&!main.some(open)&&day.slots.some(slot=>slot.type==='SPECIAL'&&open(slot));
}
function requestOtDate(id){
  const day=(window._schedule||[]).find(item=>item.session_id===id);
  if(!day||!canRequestOtDate(day)){toast('This OT date is no longer available for a date-only request.');return}
  modal(`<h2>Request OT Date</h2><div class="selected-slot-context"><span>Requested date</span><strong>${esc(day.day_name)}, ${formatSystemDate(day.ot_date)}</strong><small>Admin or Webmaster will assign an available slot. This request does not reserve a slot.</small></div>${window.orlDayNotes?.render(day)||''}${requestFormMarkup('Submit OT Date Request','request-slot-form',true)}`);
  bindRequestForm($('#requestForm'),{date:day.ot_date,dateOnly:true});
}
function requestSlot(slotId){
  const session=(window._schedule||[]).find(item=>item.slots.some(slot=>slot.id===slotId)),slot=session?.slots.find(item=>item.id===slotId);
  if(!session||!slot||!directRequestAllowed(slot,session)){toast('This OT slot is not available for a new request.');return}
  const label=`${slot.type==='SPECIAL'?'★ Special':'Main'} Slot ${slot.number}`;
  modal(`<h2>Request OT Slot</h2><div class="selected-slot-context"><span>Selected slot</span><strong>${esc(session.day_name)}, ${formatSystemDate(session.ot_date)} — ${esc(label)}</strong><small>Complete the patient details below. The selected slot will be assigned automatically.</small></div>${window.orlDayNotes?.render(session)||''}${requestFormMarkup('Submit Request for This Slot','request-slot-form',protectedIcEnabled())}`);
  bindRequestForm($('#requestForm'),{slotId,date:session.ot_date,generation:slot._ic_generation});
}
function slotPreview(sl,s){
  const computed=patientAgeFromIc(sl.patient_ic,s.ot_date),age=sl.age??computed,postponed=Number(sl.postpone_count||0);
  const displayStatus=sl.ot_hold===true?'OT HOLD':sl.request_status==='COMPLETED'?'DONE':sl.status==='RESERVED'?'PENDING APPROVAL':sl.status==='CONFIRMED'?'CONFIRMED':sl.request_status||sl.status;
  return `<span class="slot-preview-card" role="tooltip"><strong>${esc(patientNameCase(sl.patient_name))}</strong><span>MRN: ${esc(clinicalUpper(sl.mrn))}</span><span>Age: ${esc(patientAgeText(sl,s.ot_date))}</span><span>Diagnosis: ${esc(clinicalUpper(sl.diagnosis))}</span><span>Procedure: <b>${esc(clinicalUpper(sl.surgery))}</b></span><span>Doctor: ${esc(patientNameCase(sl.doctor))}${sl.specialist?` / ${esc(patientNameCase(sl.specialist))}`:''}</span><span>Status: ${esc(displayStatus)}${postponed?` · Postponed ×${postponed}`:''}</span><span>Admission: ${formatSystemDate(admissionDate(s.ot_date,window._holidays||[]))}</span>${sl.deletion_status==='PENDING'?'<em>⚠ Cancellation pending approval</em>':''}<small>Open “View OT” for full details.</small></span>`;
}
function toggleSlotPreview(event,element){
  event.stopPropagation();const opening=!element.classList.contains('preview-open');
  $$('.collapsed-slot.preview-open').forEach(item=>{item.classList.remove('preview-open');item.setAttribute('aria-expanded','false')});
  if(opening){element.classList.add('preview-open');element.setAttribute('aria-expanded','true')}
}
document.addEventListener('click',event=>{if(!event.target.closest('.collapsed-slot.has-preview'))$$('.collapsed-slot.preview-open').forEach(item=>{item.classList.remove('preview-open');item.setAttribute('aria-expanded','false')})});
async function approveSlotRequest(requestId){
  if(reviewBusy)return;
  if(!['ADMIN','WEBMASTER'].includes(user.role)){toast('Admin or Webmaster access required.');return}
  const owner=token;
  try{
    const selection=protectedReviewSelection(requestId,true);
    if(!confirm('Approve this Staff OT request?'))return;
    if(token!==owner)throw Error('Please sign in again.');
    reviewBusy=true;selection.consume();
    await rpc('orl_review_request',{p_session_token:owner,p_request_id:requestId,p_action:'APPROVE',p_note:'Approved from OT Schedule',...selection.args});
    if(token!==owner)return;
    toast('Request approved and slot confirmed.');
    await reloadSchedule();
    refreshNotifications();
  }catch(error){if(token===owner)toast(error.message)}finally{reviewBusy=false}
}
function revealPatientIc(requestId,generation,masked=''){
  if(!protectedIcEnabled()||!['ADMIN','WEBMASTER'].includes(user?.role)){toast('Admin or Webmaster access required.');return}
  if(!/^[0-9a-f-]{36}$/i.test(requestId||'')||!/^[0-9a-f-]{36}$/i.test(generation||'')){toast('Reload the schedule before Reveal IC.');return}
  const owner=token;
  modal(`<h2>🔐 Reveal Full IC</h2><div class="security-warning">Full IC is sensitive. Access is audited and the number will hide automatically after 60 seconds or when this tab is hidden.</div><form id="icRevealForm"><div class="field"><label>Purpose<select name="purpose" required><option value="">Select purpose</option><option value="CLINICAL_VERIFICATION">Clinical verification</option><option value="PATIENT_IDENTIFICATION">Patient identification</option><option value="DATA_CORRECTION">Data correction</option></select></label></div><div class="field"><label>Your Current Password<input name="password" type="password" autocomplete="current-password" required></label></div><label class="confirm-check"><input type="checkbox" required> I am authorized to view this IC for the selected purpose.</label><div class="actions"><button class="primary">Reveal for 60 seconds</button><button type="button" class="secondary" onclick="closeModal()">Cancel</button></div></form><div id="icRevealResult" class="ic-reveal-result" hidden></div>`);
  $('#icRevealForm').onsubmit=async event=>{
    event.preventDefault();const form=event.target,button=event.submitter,data=Object.fromEntries(new FormData(form));
    button.disabled=true;button.textContent='Verifying…';
    try{
      if(token!==owner)throw Error('Please sign in again.');
      const result=await rpc('orl_ic_reveal',{p_session_token:owner,p_password:data.password,p_request_id:requestId,
        p_purpose:data.purpose,p_generation:generation});
      if(token!==owner)throw Error('Please sign in again.');
      const expires=Date.parse(result.expires_at),remaining=expires-Date.now();
      if(!Number.isFinite(expires)||remaining<=0||remaining>65000)throw Error('Reveal expiry could not be verified.');
      form.remove();const box=$('#icRevealResult');box.hidden=false;
      const value=document.createElement('strong'),timer=document.createElement('span'),note=document.createElement('small');
      value.className='ic-reveal-value';value.textContent=result.patient_ic;
      note.textContent='Do not photograph, copy, or disclose this number unless clinically required.';
      box.replaceChildren(value,timer,note);
      let hidden=false;
      const hide=()=>{if(hidden)return;hidden=true;if(window._icRevealTimer)clearInterval(window._icRevealTimer);window._icRevealTimer=null;document.removeEventListener('visibilitychange',onVisibility);value.textContent=masked||'IC hidden';timer.textContent='Hidden';window._icRevealHide=null};
      const onVisibility=()=>{if(document.hidden)hide()};document.addEventListener('visibilitychange',onVisibility);
      window._icRevealHide=hide;
      const tick=()=>{const seconds=Math.max(0,Math.ceil((expires-Date.now())/1000));timer.textContent=`Auto-hide in ${seconds}s`;if(seconds<=0)hide()};
      tick();window._icRevealTimer=setInterval(tick,250);
    }catch(error){toast(error.message);button.disabled=false;button.textContent='Reveal for 60 seconds'}
  };
}
function slotCard(sl,s,admin){
  const filled=!!sl.patient_name,label=(sl.type==='SPECIAL'?'★ Special Slot ':'Main Slot ')+sl.number,pick=canPickSlot(sl,s),cancelled=sl.request_status==='CANCELLED',held=sl.ot_hold===true,completed=sl.request_status==='COMPLETED';
  const emptyClosed=!filled&&!sl.request_id&&(sl.status==='CLOSED'||isPastOtDate(s.ot_date));
  const pendingApproval=filled&&sl.status==='RESERVED';
  const postponed=sl.postpone_count?`<span class="badge patient-postpone">🔁 Postponed ×${esc(sl.postpone_count)}</span>`:'';
  const reassignable=admin&&(!completed||(user?.role==='WEBMASTER'&&protectedIcEnabled()&&isPastOtDate(s.ot_date)&&!!sl.request_id&&['RESERVED','CONFIRMED'].includes(sl.status)&&sl.deletion_status===''));
  let actions='';
  if(filled){actions=`${admin&&pendingApproval&&!held&&!completed?`<button class="approve-slot mini" onclick="approveSlotRequest('${sl.request_id}')">✓ Approve</button>`:''}${admin&&protectedIcEnabled()?`<button class="reveal-ic mini" onclick="revealPatientIc('${sl.request_id}','${sl._ic_generation}')">🔐 Reveal IC</button>`:''}${!completed?`<button class="postpone-slot mini" onclick="changeOtDate('${sl.id}')">Change OT Date</button>`:''}${reassignable?`<button class="mini" onclick="reassignSlot('${s.session_id}','${sl.id}')">↔ Reassign</button>`:''}${!completed&&!isPastOtDate(s.ot_date)?`<button class="mini" onclick="editSlot('${sl.id}')">Edit</button>`:''}${canCancelScheduledCase(sl,s)?`<button class="danger mini" onclick="cancelScheduledCase('${sl.id}')">${user.role==='STAFF'?'Request Cancel':'Cancel'}</button>`:''}${otLifecycleActions(sl,s,admin)}${user?.role==='WEBMASTER'&&!held&&!completed?`<button type="button" class="danger mini" aria-label="Clear Slot" title="Clear Slot" onclick="clearSlot('${sl.id}')">🗑︎</button>`:''}`}
  else{
    if(pick)actions+=`<button class="primary mini" onclick="assignSlot('${sl.id}')">Assign OT Slot</button>`;
    else if(directRequestAllowed(sl,s))actions+=`<button class="primary mini request-slot" onclick="requestSlot('${sl.id}')">＋ Request OT Slot</button>`;
    if(admin&&s.status==='ACTIVE'&&!isPastOtDate(s.ot_date)&&sl.status==='AVAILABLE')actions+=`<button class="close-slot mini" onclick="setSlotClosed('${sl.id}',true)">🔒 Close Slot</button>`;
    else if(admin&&s.status==='ACTIVE'&&!isPastOtDate(s.ot_date)&&sl.status==='CLOSED')actions+=`<button class="mini" onclick="setSlotClosed('${sl.id}',false)">🔓 Reopen Slot</button>`;
    else if(s.status==='HOLIDAY')actions+='<span class="muted">Holiday — unavailable</span>';
  }
  if(!filled&&isPastOtDate(s.ot_date))actions='<span class="muted">Past date — no new requests</span>';
  if(isPastOtDate(s.ot_date)&&typeof pastCaseActions==='function')actions+=pastCaseActions(sl,s);
  const statusBadge=held?'<span class="badge OT-HOLD">OT HOLD</span>':completed?'<span class="badge COMPLETED">DONE</span>':!filled&&isPastOtDate(s.ot_date)?status('CLOSED'):pendingApproval?'<span class="badge pending-status">PENDING APPROVAL</span>':status(cancelled?'CANCELLED':sl.status);
  const age=esc(patientAgeText(sl,s.ot_date));
  const phone=filled?esc(sl.phone):'—',doctor=filled?esc(patientNameCase(sl.doctor)):'';
  const specialist=filled?esc(patientNameCase(sl.specialist)):'',remark=filled?esc(sl.remark):'';
  const diagnosis=filled?esc(clinicalUpper(sl.diagnosis)):'—',procedure=filled?esc(clinicalUpper(sl.surgery)):'—';
  const details=filled?`<details class="slot-mobile-only slot-mobile-details"><summary>View Details</summary><dl>
    <div><dt>Age</dt><dd>${age||'—'}</dd></div>
    ${phone?`<div><dt>Phone</dt><dd>${phone}</dd></div>`:''}
    ${doctor?`<div><dt>Doctor</dt><dd>${doctor}</dd></div>`:''}
    ${specialist?`<div><dt>Specialist</dt><dd>${specialist}</dd></div>`:''}
    ${sl.sub_specialty?`<div><dt>Sub-specialty</dt><dd>${esc(sl.sub_specialty)}</dd></div>`:''}
    ${remark?`<div><dt>Remark</dt><dd>${remark}</dd></div>`:''}
    </dl></details>`:'';
  return `<div class="slot-detail slot-row ${filled?'slot-card-occupied':'slot-card-empty'} ${cancelled?'cancelled':sl.status.toLowerCase()} ${pendingApproval?'pending-approval':''} ${held?'ot-hold':completed?'ot-done':''} ${emptyClosed?'closed-empty':''}" data-request-id="${esc(sl.request_id||'')}">
    <div class="slot-cell slot-title" data-label="Slot / Status"><b>${label}</b>${statusBadge}</div>
    <div class="slot-cell slot-patient" data-label="Patient / MRN / IC / Postpone">${filled?`<b class="patient">${esc(patientNameCase(sl.patient_name))}</b><small><span class="slot-desktop-only">MRN</span><span class="slot-mobile-only">AS No. / MRN</span>: ${esc(clinicalUpper(sl.mrn))}<br>IC: ${esc(maskPatientIc(sl.patient_ic))}</small>${sl.is_cancer===true?'<div><span class="badge slot-cancer-flag">CANCER</span></div>':''}${postponed}${held?`<small class="hold-reason">${esc(sl.ot_hold_reason||'Awaiting a new OT date')}<br>Excluded from OT List</small>`:''}`:'—'}</div>
    <div class="slot-cell slot-desktop-only" data-label="Age">${age}</div>
    <div class="slot-cell slot-desktop-only" data-label="Phone">${phone}</div>
    <div class="slot-cell slot-diagnosis" data-label="Diagnosis"><span class="slot-mobile-only slot-mobile-label">Diagnosis</span>${diagnosis}</div>
    <div class="slot-cell slot-procedure" data-label="Surgery / Procedure"><span class="slot-mobile-only slot-mobile-label">Procedure</span>${procedure}</div>
    <div class="slot-cell slot-desktop-only" data-label="Doctor / Specialist">${filled?`${doctor}${specialist?`<br><small>${specialist}</small>`:''}`:'—'}</div>
    <div class="slot-cell slot-desktop-only" data-label="Sub-specialty / Remark">${filled?`${status(sl.sub_specialty)}${remark?`<small class="slot-remark">${remark}</small>`:''}`:'—'}</div>
    ${details}
    <div class="slot-cell slot-actions-cell${actions?'':' slot-actions-empty'}" data-label="Actions"><div class="slot-actions">${actions}</div></div>
  </div>`;
}
function collapsedSlot(sl,s){
  const label=`${sl.type==='SPECIAL'?'★':''}S${sl.number}${sl.type==='SPECIAL'&&sl.status==='CONFIRMED'&&sl.request_status!=='CANCELLED'?' ✓':''}`,filled=!!sl.patient_name,pendingApproval=filled&&sl.status==='RESERVED';
  const emptyClosed=!filled&&!sl.request_id&&(sl.status==='CLOSED'||isPastOtDate(s.ot_date));
  const cls=`collapsed-slot ${sl.type==='SPECIAL'?'special-slot':''} ${sl.request_status==='CANCELLED'?'cancelled':sl.status.toLowerCase()} ${pendingApproval?'pending-approval':''} ${sl.ot_hold===true?'ot-hold':sl.request_status==='COMPLETED'?'ot-done':''} ${emptyClosed?'closed-empty':''}`;
  if(filled)return `<span class="${cls} has-preview" role="button" tabindex="0" aria-expanded="false" onclick="toggleSlotPreview(event,this)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}">${label}${sl.ot_hold===true?'<small>HOLD</small>':sl.request_status==='COMPLETED'?'<small>DONE</small>':''}${sl.deletion_status==='PENDING'?'<i>⚠</i>':''}${slotPreview(sl,s)}</span>`;
  if(canPickSlot(sl,s))return `<button type="button" class="${cls} selectable" onclick="assignSlot('${sl.id}')" title="Assign current request to ${label}">${label}</button>`;
  if(directRequestAllowed(sl,s))return `<button type="button" class="${cls} click-request" onclick="requestSlot('${sl.id}')" title="Available — click to request">${label}${sl.type==='SPECIAL'?'':'<small>Request</small>'}</button>`;
  return `<span class="${cls}">${label}</span>`;
}
function scheduleCard(s,hs){
  const available=s.slots.filter(x=>x.status==='AVAILABLE').length,reserved=s.slots.filter(x=>x.status==='RESERVED').length,confirmed=s.slots.filter(x=>x.status==='CONFIRMED').length,admin=user.role!=='STAFF';
  return `<article class="session-card ${isPastOtDate(s.ot_date)?'past':''} ${s.status.toLowerCase()} ${s.special_title&&s.status==='ACTIVE'&&!s.holiday_name?'special-day':''}" id="d-${s.ot_date}"><div class="session-head"><div><div class="session-date">${esc(s.day_name)}, ${formatSystemDate(s.ot_date)} ${isPastOtDate(s.ot_date)?status('PAST')+(s.status==='ACTIVE'?'':status(s.status)):status(s.status)} ${s.special_title?`<span class="badge">🏷️ ${esc(s.special_title)}</span>`:''} ${s.holiday_name?`<em>${esc(s.holiday_name)}</em>`:''}</div><div class="admit">Admission: ${formatSystemDate(admissionDate(s.ot_date,hs))}</div>${window.orlDayNotes?.render(s)||''}<div class="session-summary">${sessionAvailability(s)}<span>${confirmed} Confirmed</span>${reserved?`<span>${reserved} Pending Approval</span>`:''}</div></div><div class="session-controls">${window.orlDayNotes?.control(s)||''}${window.orlOtListPilot?.control(s)||''}${canRequestOtDate(s)?`<button type="button" class="primary mini" onclick="requestOtDate('${esc(s.session_id)}')">Request OT Date</button>`:''}${admin?`<button class="mini" onclick="setTitle('${s.session_id}')">🏷️ Title</button>${isPastOtDate(s.ot_date)?'':s.status==='ACTIVE'?`<button class="danger mini" onclick="setSession('${s.session_id}','CANCELLED')">Cancel OT</button>`:`<button class="mini" onclick="setSession('${s.session_id}','ACTIVE')">Activate (Override)</button>`}`:''}<button class="session-toggle" onclick="toggleOT('${s.ot_date}',this)">View OT ▾</button></div></div><div class="collapsed-slots">${s.slots.map(sl=>collapsedSlot(sl,s)).join('')}</div><div class="slot-grid"><div class="slot-list-head"><span>Slot / Status</span><span>Patient / MRN / IC</span><span>Age</span><span>Phone</span><span>Diagnosis</span><span>Surgery / Procedure</span><span>Doctor / Specialist</span><span>Sub-specialty / Remark</span><span>Actions</span></div>${s.slots.map(sl=>slotCard(sl,s,admin)).join('')}</div></article>`;
}
function captureScheduleState(){
  const open=$$('.session-card.open').map(card=>card.id.replace(/^d-/,'')),horizontal={};
  $$('.session-card .slot-grid').forEach(grid=>{const date=grid.closest('.session-card')?.id.replace(/^d-/,'');if(date)horizontal[date]=grid.scrollLeft});
  return {open,horizontal,scrollTop:document.scrollingElement?.scrollTop||window.scrollY||0};
}
function restoreScheduleState(state,forceOpenDate='',stillCurrent=()=>true){
  const dates=new Set([...(state.open||[]),...(forceOpenDate?[forceOpenDate]:[])]);
  dates.forEach(date=>{const card=document.getElementById('d-'+date);if(!card)return;card.classList.add('open');const button=card.querySelector('.session-toggle');if(button)button.textContent='Hide OT ▴';const grid=card.querySelector('.slot-grid');if(grid)grid.scrollLeft=state.horizontal?.[date]||0});
  requestAnimationFrame(()=>requestAnimationFrame(()=>{if(stillCurrent())window.scrollTo(0,state.scrollTop||0)}));
}
async function reloadSchedule(options={}){
  const y=window._scheduleYM?.year||new Date().getFullYear(),m=window._scheduleYM?.month||1,list=$('#scheduleList');
  if(!list)return schedule(y,m);
  const owner=token,read=Symbol('schedule refresh');
  list._scheduleRead=read;
  const stillCurrent=()=>token===owner&&list.isConnected&&$('#scheduleList')===list&&list._scheduleRead===read
    &&window._scheduleYM?.year===y&&window._scheduleYM?.month===m;
  const viewState=captureScheduleState();list.classList.add('schedule-updating');
  try{
    const [rows,holidays,counts,specials]=await Promise.all([rpc('orl_get_schedule',{p_session_token:owner,p_year:y,p_month:m}),rpc('orl_list_holidays',{p_session_token:owner}),rpc('orl_get_year_month_counts',{p_session_token:owner,p_year:y}),rpc('orl_get_special_ot_days',{p_session_token:owner,p_year:y})]);
    if(!stillCurrent())return false;
    window._schedule=rows;window._holidays=holidays;window._specialOtDays=specials;
    $('#monthTabs').innerHTML=scheduleMonthTabs(counts,y,m);
    $('#specialDays').innerHTML=renderSpecialDays(specials);
    list.innerHTML=rows.map(session=>scheduleCard(session,holidays)).join('')||'<div class="card empty">No OT sessions for this month.</div>';
    restoreScheduleState(viewState,options.forceOpenDate||'',stillCurrent);
    return true;
  }catch(error){
    if(stillCurrent()){
      if(list.querySelector('.ui-loading-card'))list.innerHTML=`<div class="card empty">${esc(error.message)}</div>`;
      else toast(error.message);
    }
    return false;
  }finally{if(list._scheduleRead===read)list.classList.remove('schedule-updating')}
}
function openExistingRequest(date){
  const mrn=$('#requestForm')?.elements.mrn?.value.trim()||'';if(!$('#modal').hidden)closeModal();
  if(date){jumpToRequest(date);return}
  go('dashboard');setTimeout(()=>{const input=$('#patientMrn');if(input){input.value=mrn;findPatient({preventDefault(){}})}},200);
}

// Normalized patient details and logo-complete OT list (package 026).
function docxImageRun(relId,name,cx,cy,id){
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="${xmlText(name)}" descr="${xmlText(name)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="${xmlText(name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}
function docxImageParagraph(relId,name,cx,cy,id,align='center'){
  return `<w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:before="0" w:after="0"/></w:pPr>${docxImageRun(relId,name,cx,cy,id)}</w:p>`;
}
function docxHeaderCell(content,width){
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${content}</w:tc>`;
}
async function generateOtList(sessionId){
  if(!['ADMIN','WEBMASTER'].includes(user?.role)){toast('Only Admin or Webmaster can generate the OT list.');return}
  const session=(window._schedule||[]).find(item=>item.session_id===sessionId);
  if(!session){toast('OT date could not be found.');return}
  const patients=session.slots.filter(slot=>slot.patient_name&&slot.ot_hold!==true&&slot.request_status!=='CANCELLED'&&slot.status!=='AVAILABLE'&&slot.status!=='CLOSED');
  if(!patients.length){toast('No scheduled patients are available for this OT list.');return}
  try{
    toast('Preparing OT list…');
    const loadAsset=async path=>{const response=await fetch(path);if(!response.ok)throw new Error(`Unable to load ${path}`);return new Uint8Array(await response.arrayBuffer())};
    const [hospitalLogo,orlMark]=await Promise.all([loadAsset('assets/hsb-logo.png'),loadAsset('assets/orl-ot-mark.png')]);
    const widths=[458,2204,702,1186,2562,2505,1862,1519,1497,980],bodyHeight=patients.length>7?620:900;
    const cell=(value,width,bold=false,align='center',size=20)=>`<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${xmlParagraph(value,bold,align,0,0,size)}</w:tc>`;
    const row=(values,bold=false,header=false)=>`<w:tr><w:trPr>${header?'<w:tblHeader/>':''}<w:cantSplit/><w:trHeight w:val="${header?900:bodyHeight}" w:hRule="atLeast"/></w:trPr>${values.map((value,index)=>cell(value,widths[index],bold,header||index!==1?'center':'left',!bold&&index===9?16:20)).join('')}</w:tr>`;
    const header=row(['No','Nama Pesakit\nNombor IC\nMRN','Umur','Wad\nJantina\nBerat\nBadan','Diagnosis Utama +\nDiagnosis Lain','Prosedur','Catatan Khas\nSpecial\nPerioperative\n(Remarks)','Jangka\nMasa (Mm:Ss)\nGA/LA\nDarah','Pakar Bedah /\nPegawai\nPerubatan','Sub'],true,true);
    const body=patients.map((slot,index)=>{const computed=patientAgeFromIc(slot.patient_ic,session.ot_date),age=slot.age??computed;return row([`${index+1}.`,[patientNameCase(slot.patient_name),maskPatientIc(slot.patient_ic),clinicalUpper(slot.mrn)].filter(Boolean).join('\n'),age==='—'||age===null?'':`${age}y`,'',clinicalUpper(slot.diagnosis),clinicalUpper(slot.surgery),'','','',slot.sub_specialty])}).join('')+row(['','','','','','','','','','']);
    const documentDate=formatOtDocumentDate(session.ot_date),dateText=formatSystemDate(session.ot_date),created=new Date().toISOString();
    const headerText='JABATAN OTORINOLARINGOLOGI, HOSPITAL SULTANAH\nBAHIYAH, ALOR SETAR, KEDAH.\nPEMBEDAHAN : DEWAN BEDAH UTAMA - OR 2\nTARIKH: '+documentDate+'.\nPAKAR BEDAH: DR ZULKIFLI, DR AYZAM, DR ZAMBRI, DATIN DR FAIZAH, DR YEOH,\nDR HUSNA, DR FAIZ, DR NABIHAH, DR K. NAIMAH, DR NG WEI QI, DR AIDAYANTI';
    const headerTable=`<w:tbl><w:tblPr><w:tblW w:w="15480" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="3200"/><w:gridCol w:w="9080"/><w:gridCol w:w="3200"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr>${docxHeaderCell(docxImageParagraph('rId3','Hospital Sultanah Bahiyah logo',1600200,863000,1),3200)}${docxHeaderCell(xmlParagraph(headerText,true,'center',0,0,18),9080)}${docxHeaderCell(docxImageParagraph('rId4','Otorhinolaryngology mark',838200,838200,2),3200)}</w:tr></w:tbl>`;
    const table=`<w:tbl><w:tblPr><w:tblW w:w="15480" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="777777"/><w:left w:val="single" w:sz="4" w:color="777777"/><w:bottom w:val="single" w:sz="4" w:color="777777"/><w:right w:val="single" w:sz="4" w:color="777777"/><w:insideH w:val="single" w:sz="4" w:color="777777"/><w:insideV w:val="single" w:sz="4" w:color="777777"/></w:tblBorders><w:tblCellMar><w:top w:w="70" w:type="dxa"/><w:left w:w="45" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:right w:w="45" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(width=>`<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${header}${body}</w:tbl>`;
    const documentXml=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${headerTable}${xmlParagraph('PARAMEDIK:',true,'right',40,80,20)}${table}${xmlParagraph('(DR MOHD AYZAM BIN HJ AHMAD)\nPerakuan pendaftaran: 38861\nKetua Jabatan & Pakar Perunding ORL\nHospital Sultanah Bahiyah, Alor Setar, Kedah.',false,'left',920,0)}<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="677" w:right="677" w:bottom="619" w:left="677" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const entries={
      '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>',
      '_rels/.rels':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>',
      'word/document.xml':documentXml,
      'word/_rels/document.xml.rels':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/hsb-logo.png"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/orl-ot-mark.png"/></Relationships>',
      'word/media/hsb-logo.png':hospitalLogo,
      'word/media/orl-ot-mark.png':orlMark,
      'word/styles.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="20"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>',
      'word/settings.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>',
      'docProps/core.xml':`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>OT List ${dateText}</dc:title><dc:creator>ORL OT Management System</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${created}</dcterms:created></cp:coreProperties>`,
      'docProps/app.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>ORL OT Management System</Application></Properties>'
    };
    const blob=createDocxBlob(entries),link=document.createElement('a');
    link.href=URL.createObjectURL(blob);link.download=`OT-List-${dateText}.docx`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),1000);toast('OT list generated and downloaded.');
  }catch(error){toast(`Could not generate OT list: ${error.message}`)}
}
