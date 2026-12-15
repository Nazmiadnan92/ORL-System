// Pilot print preparation. Clinical fields always come from the protected schedule.
(() => {
  const specialists=['Ayzam','Zulkifli','Zambri','Faizah','Husna','Aidayanti','Yeoh','Ng WQ','Izny','K Naimah','Nabihah','Faiz'];
  const officers=['Azlina','Zuliana','Sofiyuddin','Afeeq','Toriq','Akma','Miqdad','Monishak','Najihah','Afza','Izzat','Lina','Khodijah','Yong','Alya','Rahmah','Pushpa','Norazim','Izzah','Najian','Hazeem','Nabila','Chia'];
  const medics=['Rusli','Norliyana','Hasmiera','Adnin','Nazmi','Zulfikrie','Suhaidi','Husna','Nazira','Rosmah','Harina','Norfazila','Azian'];
  const layoutFields={ward:'Wad',sex:'Jantina',weight:'Berat Badan',duration:'Jangka Masa (24 jam)',anaesthesia:'GA/LA',blood:'Darah'};
  const timeRange=/^(?:[01][0-9]|2[0-3])[0-5][0-9]H-(?:[01][0-9]|2[0-3])[0-5][0-9]H$/;
  const columnWidths=[5,25,8,13,29,28,21,17,17,11];
  const totalWidth=columnWidths.reduce((total,width)=>total+width,0);
  const tableHeader=`<tr><th rowspan="4" scope="col">No</th><th>Nama Pesakit</th><th rowspan="4" scope="col">Umur</th><th>Wad</th><th rowspan="2">Diagnosis Utama +</th><th rowspan="4" scope="col">Prosedur</th><th>Catatan Khas</th><th>Jangka</th><th rowspan="2">Pakar Bedah /</th><th rowspan="4" scope="col">Sub</th></tr><tr><th>Nombor IC</th><th>Jantina</th><th>Special</th><th>Masa (24 jam)</th></tr><tr><th>MRN</th><th>Berat</th><th rowspan="2">Diagnosis Lain</th><th>Perioperative</th><th>GA/LA</th><th rowspan="2">Pegawai<br>Perubatan</th></tr><tr><th></th><th>Badan</th><th>(Remarks)</th><th>Darah</th></tr>`;
  const uuid=value=>/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value||'');
  const allowed=()=>user?.role==='WEBMASTER'&&protectedIcEnabled()&&/\S/.test(token);
  const control=session=>allowed()&&uuid(session.session_id)?`<button class="mini" onclick="orlOtListPilot.open('${session.session_id}')">Open OT List</button>`:'';
  const patients=session=>session.slots.filter(slot=>uuid(slot.request_id)&&slot.patient_name&&slot.ot_hold!==true
    &&!['CANCELLED','REJECTED'].includes(slot.request_status)&&['CONFIRMED','RESERVED'].includes(slot.status));
  const option=(value,label=value)=>`<option value="${esc(value)}">${esc(label)}</option>`;
  const rows=(session,draft,interactive)=>patients(session).map((row,i)=>{
    const data=draft.cases[row.request_id];
    const team=[...(data?.specialists||[]),...(data?.officers||[])];
    const details=data?.layout||{};
    const patientCell=`<div class="ot-pilot-name">${esc(row.patient_name)}</div><div>${esc(maskPatientIc(row.patient_ic))}</div><div>${esc(row.mrn)}</div>${interactive?`<button type="button" class="mini" data-case="${esc(row.request_id)}" aria-label="Edit ${esc(row.patient_name)}">Edit</button>`:''}`;
    const cells=keys=>keys.map(key=>`<div>${esc(details[key])}</div>`).join('');
    return `<tr><td>${i+1}</td><td class="ot-pilot-patient">${patientCell}</td><td>${esc(patientAgeText(row,session.ot_date,true))}</td><td class="ot-pilot-ward">${cells(['ward','sex','weight'])}</td><td>${esc(row.diagnosis)}</td><td>${esc(row.surgery)}</td><td class="ot-pilot-remark">${esc(data?.remark??row.remark??'')}</td><td class="ot-pilot-period" aria-label="Jangka Masa, GA/LA dan Darah">${cells(['duration','anaesthesia','blood'])}</td><td class="ot-pilot-team-list">${team.map(name=>`<div>${esc(name)}</div>`).join('')}</td><td>${esc(row.sub_specialty)}</td></tr>`;
  }).join('');
  function paper(session,draft,interactive){
    const newer=session.ot_date>='2026-12-01';
    const note=draft.note??session.day_note??'';
    const logos=['hsb-logo.png','orl-ot-mark.png'].map(path=>esc(new URL('assets/'+path,document.baseURI).href));
    const assigned=[...new Set(patients(session).flatMap(row=>draft.cases[row.request_id]?.specialists||[]))];
    const names=assigned.length?assigned.map(name=>name.toUpperCase()):['DR ZULKIFLI','DR AYZAM','DR ZAMBRI','DATIN DR FAIZAH','DR YEOH','DR HUSNA','DR FAIZ','DR NABIHAH','DR K. NAIMAH','DR NG WEI QI','DR AIDAYANTI'];
    const colgroup=columnWidths.map(width=>`<col style="width:${100*width/totalWidth}%">`).join('');
    return `<article class="ot-pilot-paper"><header><img src="${logos[0]}" alt="Hospital Sultanah Bahiyah"><div>JABATAN OTORINOLARINGOLOGI, HOSPITAL SULTANAH<br>BAHIYAH, ALOR SETAR, KEDAH.<br>PEMBEDAHAN : DEWAN BEDAH UTAMA - OR 2<br>TARIKH: ${esc(formatOtDocumentDate(session.ot_date))}.</div><img src="${logos[1]}" alt="ORL"></header><div class="ot-pilot-surgeons">PAKAR BEDAH: ${esc(names.slice(0,5).join(', '))}${names.length>5?',<br>'+esc(names.slice(5).join(', ')):''}</div><div class="ot-pilot-meta"><b>${note?'REMARK OT: '+esc(note):''}</b><b>PARAMEDIK : ${esc(draft.paramedic||'')}</b></div><table><colgroup>${colgroup}</colgroup><thead>${tableHeader}</thead><tbody>${rows(session,draft,interactive)||'<tr><td colspan="10">No patients on this OT List.</td></tr>'}</tbody></table><footer><strong>${newer?'(DR MOHD ZAMBRI BIN IBRAHIM)':'(DR MOHD AYZAM BIN HJ AHMAD)'}</strong>${newer?'Perakuan Amalan Perubatan: 35301':'Perakuan Pendaftaran: 38861'}<br>Ketua Jabatan ORL &amp; Pakar Perunding ORL<br>Hospital Sultanah Bahiyah, Alor Setar, Kedah.</footer></article>`;
  }
  const paperCss=`.ot-pilot-paper{color:#000;font:14pt/20pt Arial,sans-serif;background:#fff}.ot-pilot-paper header{display:grid;grid-template-columns:100px minmax(0,max-content) 72px;justify-content:center;gap:3px 14px;align-items:center;text-align:center;font-weight:bold;padding:5px 0}.ot-pilot-paper header img{max-width:100%;max-height:60px;margin:auto}.ot-pilot-surgeons{text-align:center;font-weight:bold;padding-bottom:3px}.ot-pilot-meta{display:flex;justify-content:space-between;gap:14px;padding:3px 0 4px}.ot-pilot-meta b:first-child{white-space:pre-wrap;overflow-wrap:anywhere}.ot-pilot-meta b:last-child{white-space:nowrap;margin-left:auto}.ot-pilot-paper table{border:1px solid #000;width:100%;border-collapse:collapse;table-layout:fixed}.ot-pilot-paper :is(td,th){border:1px solid #000;padding:0 4px;vertical-align:middle;text-align:center;white-space:pre-wrap;overflow-wrap:anywhere;color:#000;background:#fff}.ot-pilot-paper thead{border-bottom:2px solid #000}.ot-pilot-paper thead th{border-top:0;border-bottom:0;padding-block:0;height:20pt;line-height:1.15}.ot-pilot-paper thead tr:first-child th:nth-child(2),.ot-pilot-paper thead tr:nth-child(n+2) th:first-child{text-align:left}.ot-pilot-paper tbody td{height:120pt}.ot-pilot-paper tbody :is(.ot-pilot-patient,.ot-pilot-ward,.ot-pilot-period,.ot-pilot-team-list){vertical-align:top}.ot-pilot-paper td.ot-pilot-patient{text-align:left}.ot-pilot-name{min-height:40pt}.ot-pilot-ward>div,.ot-pilot-period>div{min-height:20pt}.ot-pilot-ward>div{min-height:40pt}.ot-pilot-period>div:first-child{min-height:40pt}.ot-pilot-patient button{margin-top:4px}.ot-pilot-paper tbody tr{break-inside:avoid}.ot-pilot-paper footer{margin-top:19px;margin-left:3%;break-inside:avoid}.ot-pilot-paper footer strong{border-top:1px solid;display:block;width:max-content;padding-top:3px}`;
  async function printSheet(view,html){
    const doc=view.document;
    doc.open();
    doc.write(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OT List · A4 Landscape</title><style>
      @page{size:297mm 210mm;margin:0}
      body{margin:0;font:14px Arial,sans-serif}.ot-print-toolbar{padding:12px;background:#f7f2f4;color:#30262b}.ot-print-toolbar button{padding:6px 10px;margin-right:8px;cursor:pointer}
      .ot-print-page{width:277mm;margin:12px auto}
      @media print{.ot-print-toolbar{display:none}.ot-print-page{margin:0;width:297mm;padding:10mm;box-sizing:border-box}}
      ${paperCss}</style><body><div class="ot-print-toolbar"><button type="button" id="printOtPage" disabled>Print A4 Landscape</button><button type="button" id="closeOtPage">Close</button><span>A4 · Landscape</span></div><main class="ot-print-page">${html}</main></body></html>`);
    doc.close();
    const button=doc.getElementById('printOtPage');
    const print=()=>{view.focus();view.print()};
    doc.getElementById('closeOtPage').onclick=()=>view.close();
    const logosReady=Promise.all([...doc.images].map(img=>img.decode().catch(()=>{})));
    await Promise.race([logosReady,new Promise(resolve=>setTimeout(resolve,1500))]);
    if(view.closed)return;
    const content=doc.querySelector('.ot-pilot-paper');
    const scale=Math.min(1,(190*96/25.4-2)/Math.max(content.scrollHeight,1));
    content.style.zoom=String(scale);content.style.width=(100/scale)+'%';
    button.onclick=print;button.disabled=false;
    print();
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
        // Open synchronously so browsers treat it as part of the print click.
        const view=window.open('about:blank','_blank');
        if(!view){message('The browser blocked the print preview tab. Allow pop-ups for this site and try again.');return}
        view.opener=null;
        view.document.open();
        view.document.write('<!doctype html><meta charset="utf-8"><title>Preparing OT List</title><p>Preparing OT List…</p>');
        view.document.close();
        busy=true;message('Checking the current OT List…');
        try{
          if(!await refresh()){view.close();return}
          if(view.closed)return;
          render();await printSheet(view,paper(session,snapshot.content,false));
          if(current())message('OT List ready to print.');
        }catch(error){view.close();if(current())message(error.message)}finally{busy=false}
      };
    }
    function edit(requestId){
      if(busy||!current())return;
      const patient=requestId?patients(session).find(row=>row.request_id===requestId):null;
      if(requestId&&!patient)return;
      const dialog=root.querySelector('#otPilotEditor'),saved=snapshot.content.cases[requestId];
      const team={specialists:[...(saved?.specialists||[])],officers:[...(saved?.officers||[])]};
      const details=patient?`<div class="ot-pilot-details">${Object.entries(layoutFields).map(([key,label])=>`<label>${label}<input name="${key}" maxlength="30" value="${esc(saved?.layout?.[key])}"${key==='duration'?' placeholder="0800H-0930H" title="Enter the start and end times, e.g. 0800H-0930H."':''}></label>`).join('')}</div>`:'';
      dialog.innerHTML=`<h3>${esc(patient?.patient_name||'Remark OT')}</h3><form>${details}<div class="ot-pilot-team"></div><label>${patient?'Catatan Khas':'Remark OT'}<textarea maxlength="500"></textarea></label><p class="ot-pilot-error" role="alert"></p><div class="ot-pilot-toolbar"><button type="button" class="secondary" data-dismiss>Cancel</button><button class="primary">Save</button></div></form>`;
      const form=dialog.querySelector('form'),remark=form.querySelector('textarea');
      remark.value=patient?(saved?.remark??patient.remark??''):(snapshot.content.note??session.day_note??'');
      if(patient)form.querySelector('.ot-pilot-team').append(teamEditor('Pakar Bedah',team.specialists,specialists),teamEditor('Pegawai Perubatan',team.officers,officers));
      form.querySelector('[data-dismiss]').onclick=()=>dialog.close();
      form.onsubmit=async event=>{
        event.preventDefault();if(busy)return;
        const layout=patient?Object.fromEntries(Object.keys(layoutFields).map(key=>[key,form.elements[key].value.trim()])):null;
        if(layout){
          layout.duration=layout.duration.toUpperCase().replace(/\s*-\s*/g,'-');
          if(layout.duration&&layout.duration!==saved?.layout?.duration&&!timeRange.test(layout.duration)){
            form.querySelector('.ot-pilot-error').textContent='Enter the start and end times, e.g. 0800H-0930H.';
            form.elements.duration.focus();return;
          }
        }
        const button=form.querySelector('.primary');button.disabled=true;
        const ok=patient?await save('case',{...team,remark:remark.value,layout},requestId):await save('note',remark.value);
        if(!ok&&form.isConnected){form.querySelector('.ot-pilot-error').textContent=root.querySelector('[role="status"]').textContent;button.disabled=false}
      };
      dialog.showModal();
    }
    try{if(await refresh())render()}catch(error){if(current())message(error.message)}
  }
  window.orlOtListPilot={control,open};
})();
