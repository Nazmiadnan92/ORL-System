// Pilot print preparation. Clinical fields always come from the protected schedule.
(() => {
  const specialists=['Ayzam','Zulkifli','Zambri','Faizah','Husna','Aidayanti','Yeoh','Ng WQ','Izny','K Naimah','Nabihah','Faiz'];
  const officers=['Azlina','Zuliana','Sofiyuddin','Afeeq','Toriq','Akma','Miqdad','Monishak','Najihah','Afza','Izzat','Lina','Khodijah','Yong','Alya','Rahmah','Pushpa','Norazim','Izzah','Najian','Hazeem','Nabila','Chia'];
  const medics=['Rusli','Norliyana','Hasmiera','Adnin','Nazmi','Zulfikrie','Suhaidi','Husna','Nazira','Rosmah','Harina','Norfazila','Azian'];
  const uuid=value=>/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value||'');
  const allowed=()=>user?.role==='WEBMASTER'&&protectedIcEnabled()&&/\S/.test(token);
  const control=session=>allowed()&&uuid(session.session_id)?`<button class="mini" onclick="orlOtListPilot.open('${session.session_id}')">Open OT List</button>`:'';
  const patients=session=>session.slots.filter(slot=>uuid(slot.request_id)&&slot.patient_name&&slot.ot_hold!==true
    &&!['CANCELLED','REJECTED'].includes(slot.request_status)&&['CONFIRMED','RESERVED'].includes(slot.status));
  const option=(value,label=value)=>`<option value="${esc(value)}">${esc(label)}</option>`;
  const rows=(session,draft,interactive)=>patients(session).map((row,i)=>{
    const data=draft.cases[row.request_id];
    const team=[...(data?.specialists||[]),...(data?.officers||[])];
    return `<tr><td>${i+1}</td><td><b>${esc(row.patient_name)}</b><small>IC: ${esc(maskPatientIc(row.patient_ic))}<br>MRN: ${esc(row.mrn)}</small></td><td>${esc(patientAgeText(row,session.ot_date,true))}</td><td>${esc(row.diagnosis)}</td><td>${esc(row.surgery)}</td><td>${esc(data?.remark??row.remark??'')}</td><td>${team.map(name=>`<div>${esc(name)}</div>`).join('')}</td>${interactive?`<td><button type="button" class="mini" data-case="${esc(row.request_id)}" aria-label="Edit ${esc(row.patient_name)}">Edit</button></td>`:''}</tr>`;
  }).join('');
  function paper(session,draft,interactive){
    const newer=session.ot_date>='2026-12-01';
    const note=draft.note??session.day_note??'';
    const headings=['No','Nama Pesakit / IC / MRN','Umur','Diagnosis Utama','Prosedur','Catatan Khas','Pakar Bedah / Pegawai Perubatan'];
    const logos=['hsb-logo.png','orl-ot-mark.png'].map(path=>esc(new URL('assets/'+path,document.baseURI).href));
    return `<article class="ot-pilot-paper"><header><img src="${logos[0]}" alt="Hospital Sultanah Bahiyah"><div><strong>JABATAN OTORINOLARINGOLOGI</strong><br>HOSPITAL SULTANAH BAHIYAH, ALOR SETAR, KEDAH<br>DEWAN BEDAH UTAMA - OR 2<br>${esc(formatOtDocumentDate(session.ot_date))}</div><img src="${logos[1]}" alt="ORL"></header><div class="ot-pilot-meta"><b>${note?'REMARK OT: '+esc(note):''}</b><b>PARAMEDIK : ${esc(draft.paramedic||'')}</b></div><table><thead><tr>${headings.map(label=>`<th scope="col">${label}</th>`).join('')}${interactive?'<th scope="col">Edit</th>':''}</tr></thead><tbody>${rows(session,draft,interactive)||`<tr><td colspan="${interactive?8:7}">No patients on this OT List.</td></tr>`}</tbody></table><footer><strong>${newer?'(DR MOHD ZAMBRI BIN IBRAHIM)':'(DR MOHD AYZAM BIN HJ AHMAD)'}</strong>${newer?'Perakuan Amalan Perubatan: 35301':'Perakuan Pendaftaran: 38861'}<br>Ketua Jabatan ORL<br>Hospital Sultanah Bahiyah</footer></article>`;
  }
  const paperCss=`.ot-pilot-paper{color:#202020;font:12px/1.35 Arial,sans-serif;background:white}.ot-pilot-paper header{display:grid;grid-template-columns:65px 1fr 55px;gap:12px;align-items:center;text-align:center;font-weight:bold;padding-bottom:12px}.ot-pilot-paper header img{max-width:100%;max-height:48px;margin:auto}.ot-pilot-meta{display:flex;justify-content:space-between;gap:14px;padding:3px 0 6px}.ot-pilot-meta b:first-child{white-space:pre-wrap;overflow-wrap:anywhere}.ot-pilot-meta b:last-child{white-space:nowrap;margin-left:auto}.ot-pilot-paper table{width:100%;border-collapse:collapse;table-layout:fixed}.ot-pilot-paper :is(td,th){border:1px solid #444;padding:6px;vertical-align:top;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere}.ot-pilot-paper th{background:#f3ebed}.ot-pilot-paper th:nth-child(1){width:4%}.ot-pilot-paper th:nth-child(2){width:20%}.ot-pilot-paper th:nth-child(3){width:8%}.ot-pilot-paper th:nth-child(8){width:58px}.ot-pilot-paper td small{display:block;margin-top:4px}.ot-pilot-paper footer{margin-top:21px}.ot-pilot-paper footer strong{border-top:1px solid;display:block;width:max-content;padding-top:3px}`;
  function printSheet(html){
    const frame=document.createElement('iframe');
    frame.title='OT List print preview';frame.style.cssText='position:fixed;width:277mm;height:190mm;left:-200vw;top:0;border:0';
    frame.onload=()=>{
      const view=frame.contentWindow,document=frame.contentDocument,content=document.querySelector('.ot-pilot-paper');
      const pxHeight=190*96/25.4;
      const scale=Math.min(1,pxHeight/Math.max(content.scrollHeight,1));
      content.style.zoom=String(scale);content.style.width=(100/scale)+'%';
      view.addEventListener('afterprint',()=>frame.remove(),{once:true});
      view.focus();view.print();
    };
    frame.srcdoc=`<!doctype html><html lang="en"><meta charset="utf-8"><title>OT List</title><style>@page{size:A4 landscape;margin:10mm}body{margin:0;width:277mm}${paperCss}</style><body>${html}</body></html>`;
    document.body.append(frame);
  }
  function teamEditor(label,names,defaults){
    const block=document.createElement('fieldset');
    block.innerHTML=`<legend>${esc(label)}</legend><div class="ot-pilot-chips"></div><div class="ot-pilot-picker"><select aria-label="${esc(label)}">${option('','Choose a name')}${defaults.map(name=>option('Dr '+name)).join('')}</select><input maxlength="48" aria-label="Custom ${esc(label)} name" placeholder="Custom name"><button type="button" class="mini">Add</button></div>`;
    const list=block.querySelector('.ot-pilot-chips'),select=block.querySelector('select'),input=block.querySelector('input');
    const draw=()=>{list.replaceChildren();names.forEach((name,i)=>{
      const chip=document.createElement('button');chip.type='button';chip.className='mini';chip.textContent=name+' ×';chip.setAttribute('aria-label','Remove '+name);
      chip.onclick=()=>{names.splice(i,1);draw()};list.append(chip);
    });};
    const add=value=>{const name=value.trim();if(name&&!names.includes(name)&&names.length<6){names.push(name);draw()}};
    select.onchange=()=>{add(select.value);select.value=''};
    block.querySelector('.ot-pilot-picker button').onclick=()=>{add(input.value);input.value=''};
    input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();add(input.value);input.value=''}};
    draw();return block;
  }
  async function open(sessionId){
    const selection=(window._schedule||[]).find(day=>day.session_id===sessionId);
    if(!allowed()||!selection||!uuid(selection._ic_generation))return;
    const owner=token,generation=selection._ic_generation;
    const args={p_session_token:owner,p_session_id:sessionId,p_generation:generation};
    modal('<section id="otPilot" class="ot-pilot"><h2>OT List</h2><p role="status">Loading OT List…</p></section>');
    const root=$('#otPilot'),current=()=>root.isConnected&&!$('#modal').hidden&&allowed()&&token===owner;
    let session,snapshot,busy=false;
    function verified(data){
      if(data?.generation!==generation||data.session_id!==sessionId||!Number.isSafeInteger(data.revision)||!data.content?.cases)throw Error('OT List could not be verified. Reopen and try again.');
      return data;
    }
    async function refresh(){
      const [year,month]=selection.ot_date.split('-').map(Number);
      const [schedule,draft]=await Promise.all([
        rpc('orl_get_schedule',{p_session_token:owner,p_year:year,p_month:month}),rpc('orl_ot_list_draft',args)
      ]);
      if(!current())return false;
      const day=schedule.find(row=>row.session_id===sessionId&&row.ot_date===selection.ot_date&&row._ic_generation===generation);
      if(!day)throw Error('OT date changed. Reload the schedule.');
      snapshot=verified(draft);session=day;return true;
    }
    async function save(field,value,requestId=null){
      if(busy||!current())return false;
      busy=true;
      root.querySelector('[role="status"]').textContent='Saving…';
      try{
        const saved=await rpc('orl_ot_list_draft_save',{...args,p_revision:snapshot.revision,p_field:field,p_request_id:requestId,p_value:value});
        if(!current())return false;
        snapshot=verified(saved);render();message('Saved');return true;
      }catch(error){if(current())message(error.message);return false}
      finally{busy=false}
    }
    const message=value=>{root.querySelector('[role="status"]').textContent=value};
    function render(){
      const draft=snapshot.content;
      root.innerHTML=`<style>${paperCss}</style><h2>OT List <small>Webmaster pilot</small></h2><p>${esc(formatSystemDate(session.ot_date))} · IC masked</p><div class="ot-pilot-toolbar"><label>Paramedik <select id="otPilotMedic">${option('','Select a name')}${medics.map(name=>option(name)).join('')}</select></label><button type="button" class="secondary" id="otPilotNote">Edit remark OT</button><button type="button" class="primary" id="otPilotPrint">Print A4 Landscape</button></div><p role="status" aria-live="polite"></p><div class="ot-pilot-preview">${paper(session,draft,true)}</div><dialog id="otPilotEditor"></dialog>`;
      const medic=root.querySelector('#otPilotMedic');medic.value=draft.paramedic;
      medic.onchange=async()=>{medic.disabled=true;await save('paramedic',medic.value);medic.disabled=false};
      root.querySelector('#otPilotNote').onclick=()=>edit();
      root.querySelectorAll('[data-case]').forEach(button=>{button.onclick=()=>edit(button.dataset.case)});
      root.querySelector('#otPilotPrint').onclick=async()=>{
        if(busy||!current())return;
        busy=true;message('Checking the current OT List…');
        try{if(await refresh()){render();printSheet(paper(session,snapshot.content,false));message('OT List ready to print.')}}
        catch(error){if(current())message(error.message)}finally{busy=false}
      };
    }
    function edit(requestId){
      if(busy||!current())return;
      const patient=requestId?patients(session).find(row=>row.request_id===requestId):null;
      if(requestId&&!patient)return;
      const dialog=root.querySelector('#otPilotEditor'),saved=snapshot.content.cases[requestId];
      const team={specialists:[...(saved?.specialists||[])],officers:[...(saved?.officers||[])]};
      dialog.innerHTML=`<h3>${esc(patient?.patient_name||'Remark OT')}</h3><form><div class="ot-pilot-team"></div><label>${patient?'Catatan Khas':'Remark OT'}<textarea maxlength="500"></textarea></label><p class="ot-pilot-error" role="alert"></p><div class="ot-pilot-toolbar"><button type="button" class="secondary" data-dismiss>Cancel</button><button class="primary">Save</button></div></form>`;
      const form=dialog.querySelector('form'),remark=form.querySelector('textarea');
      remark.value=patient?(saved?.remark??patient.remark??''):(snapshot.content.note??session.day_note??'');
      if(patient)form.querySelector('.ot-pilot-team').append(teamEditor('Pakar Bedah',team.specialists,specialists),teamEditor('Pegawai Perubatan',team.officers,officers));
      form.querySelector('[data-dismiss]').onclick=()=>dialog.close();
      form.onsubmit=async event=>{
        event.preventDefault();if(busy)return;
        const button=form.querySelector('.primary');button.disabled=true;
        const ok=patient?await save('case',{...team,remark:remark.value},requestId):await save('note',remark.value);
        if(!ok&&form.isConnected){form.querySelector('.ot-pilot-error').textContent=root.querySelector('[role="status"]').textContent;button.disabled=false}
      };
      dialog.showModal();
    }
    try{if(await refresh())render()}catch(error){if(current())message(error.message)}
  }
  window.orlOtListPilot={control,open};
})();
