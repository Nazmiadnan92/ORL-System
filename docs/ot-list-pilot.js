// Browser OT List. Full identity is released only to an authorized print tab.
(() => {
  const specialists=['Ayzam','Zulkifli','Zambri','Faizah','Husna','Aidayanti','Yeoh','Ng WQ','Izny','K Naimah','Nabihah','Faiz'];
  const officers=['Azlina','Zuliana','Sofiyuddin','Afeeq','Toriq','Akma','Miqdad','Monishak','Najihah','Afza','Izzat','Lina','Khodijah','Yong','Alya','Rahmah','Pushpa','Norazim','Izzah','Najian','Hazeem','Nabila','Chia'];
  const medics=['Rusli','Norliyana','Hasmiera','Adnin','Nazmi','Zulfikrie','Suhaidi','Husna','Nazira','Rosmah','Harina','Norfazila','Azian'];
  const layoutFields={ward:'Wad',sex:'Jantina',weight:'Berat Badan',startTime:'Waktu Mula',endTime:'Waktu Tamat',anaesthesia:'GA/LA',blood:'Darah'};
  const clockTime=/^(?:[01][0-9]|2[0-3])[0-5][0-9]H$/;
  const columnWidths=[5,25,8,13,29,28,21,17,17,11];
  // Leave room for "No" and "Surgery" even when AirPrint reserves space for page furniture.
  const printColumnWidths=[6,25,8.5,13,28,32,20,18.5,17,12.5];
  const tableHeader=`<tr><th rowspan="4" scope="col">No</th><th>Nama Pesakit</th><th rowspan="4" scope="col">Umur</th><th>Wad</th><th rowspan="2">Diagnosis Utama +</th><th rowspan="4" scope="col">Prosedur</th><th>Catatan Khas</th><th>Jangka Masa</th><th rowspan="2">Pakar Bedah&nbsp;/</th><th rowspan="4" scope="col">Sub</th></tr><tr><th>Nombor IC</th><th>Jantina</th><th>Special</th><th>(HHMMH)</th></tr><tr><th>MRN</th><th>Berat</th><th rowspan="2">Diagnosis Lain</th><th>Perioperative</th><th>GA/LA</th><th rowspan="2">Pegawai<br>Perubatan</th></tr><tr><th></th><th>Badan</th><th>(Remarks)</th><th>Darah</th></tr>`;
  const uuid=value=>/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value||'');
  const allowed=()=>['ADMIN','WEBMASTER'].includes(user?.role)&&protectedIcEnabled()&&/\S/.test(token);
  const control=session=>allowed()&&uuid(session.session_id)?`<button class="mini" onclick="orlOtListPilot.open('${session.session_id}')">${window.orlUi?.icon?.('audit')||''}Open OT List</button>`:'';
  const patients=session=>session.slots.filter(slot=>uuid(slot.request_id)&&slot.patient_name&&slot.ot_hold!==true
    &&!['CANCELLED','REJECTED'].includes(slot.request_status)&&['CONFIRMED','RESERVED'].includes(slot.status));
  const option=(value,label=value)=>`<option value="${esc(value)}">${esc(label)}</option>`;
  // Preserve intentional print edits only while they still refer to this booking's remark.
  const remarkFor=(row,data)=>String((data?.reviewRemark?row.remark:data?.remark??row.remark)??'');
  const differs=(row,data)=>data?.reviewRemark&&String(data.remark??'')!==String(row.remark??'');
  const rows=(session,draft,interactive,identities)=>patients(session).map((row,i)=>{
    const data=draft.cases[row.request_id];
    const team=[...(data?.specialists||[]),...(data?.officers||[])];
    const details=data?.layout||{};
    const subspecialty=!interactive&&row.sub_specialty==='Rhinology'?'Rhino':row.sub_specialty;
    const identity=interactive?maskPatientIc(row.patient_ic):otExportIdentity(identities.get(row.request_id)?.patient_ic)||'—';
    const patientCell=`<div class="ot-pilot-name">${esc(row.patient_name)}</div><div${interactive?'':' data-ot-print-ic'}>${esc(identity)}</div><div>${esc(row.mrn||(row.patient_source==='EXTERNAL'?[row.referring_hospital,row.external_mrn].filter(Boolean).join(' / '):''))}</div>${interactive?`<button type="button" class="mini" data-case="${esc(row.request_id)}" aria-label="Edit ${esc(row.patient_name)}">Edit</button>`:''}`;
    const cells=keys=>keys.map(key=>`<div>${esc(details[key])}</div>`).join('');
    return `<tr><td>${i+1}</td><td class="ot-pilot-patient">${patientCell}</td><td>${esc(patientAgeText(row,session.ot_date,true))}</td><td class="ot-pilot-ward">${cells(['ward','sex','weight'])}</td><td>${esc(row.diagnosis)}</td><td>${esc(row.surgery)}</td><td class="ot-pilot-remark"><strong>${esc(remarkFor(row,data))}</strong>${interactive&&differs(row,data)?'<div class="ot-review-note">Using latest patient remark. Edit to review previous print note.</div>':''}</td><td class="ot-pilot-period" aria-label="Jangka Masa (HHMMH), GA/LA dan Darah">${cells(['duration','anaesthesia','blood'])}</td><td class="ot-pilot-team-list">${team.map(name=>`<div>${esc(name)}</div>`).join('')}</td><td>${esc(subspecialty)}</td></tr>`;
  }).join('');
  function paper(session,draft,interactive,identities){
    const newer=session.ot_date>='2026-12-01';
    const note=draft.note??session.day_note??'';
    const logos=['hsb-logo.png','orl-ot-mark.png'].map(path=>esc(new URL('assets/'+path,document.baseURI).href));
    const assigned=[...new Set(patients(session).flatMap(row=>draft.cases[row.request_id]?.specialists||[]))];
    const names=assigned.length?assigned.map(name=>name.toUpperCase()):['DR ZULKIFLI','DR AYZAM','DR ZAMBRI','DATIN DR FAIZAH','DR YEOH','DR HUSNA','DR FAIZ','DR NABIHAH','DR K. NAIMAH','DR NG WEI QI','DR AIDAYANTI'];
    const widths=interactive?columnWidths:printColumnWidths;
    const totalWidth=widths.reduce((total,width)=>total+width,0);
    const colgroup=widths.map(width=>`<col style="width:${100*width/totalWidth}%">`).join('');
    return `<article class="ot-pilot-paper"><div class="ot-pilot-heading"><img src="${logos[0]}" alt="Hospital Sultanah Bahiyah"><div>JABATAN OTORINOLARINGOLOGI, HOSPITAL SULTANAH<br>BAHIYAH, ALOR SETAR, KEDAH.<br>PEMBEDAHAN : DEWAN BEDAH UTAMA - OR 2<br>TARIKH: ${esc(formatOtDocumentDate(session.ot_date))}.</div><img src="${logos[1]}" alt="ORL"></div><div class="ot-pilot-surgeons">PAKAR BEDAH: ${esc(names.slice(0,5).join(', '))}${names.length>5?',<br>'+esc(names.slice(5).join(', ')):''}</div><div class="ot-pilot-meta"><b>${note?'REMARK OT: '+esc(note):''}</b><b>PARAMEDIK : ${esc(draft.paramedic||'')}</b></div><table><colgroup>${colgroup}</colgroup><thead>${tableHeader}</thead><tbody>${rows(session,draft,interactive,identities)||'<tr><td colspan="10">No patients on this OT List.</td></tr>'}</tbody></table><footer><strong>${newer?'(DR MOHD ZAMBRI BIN IBRAHIM)':'(DR MOHD AYZAM BIN HJ AHMAD)'}</strong>${newer?'Perakuan Amalan Perubatan: 35301':'Perakuan Pendaftaran: 38861'}<br>Ketua Jabatan ORL &amp; Pakar Perunding ORL<br>Hospital Sultanah Bahiyah, Alor Setar, Kedah.</footer></article>`;
  }
  const paperCss=`.ot-pilot-paper{color:#000;font:14pt/20pt Arial,sans-serif;background:#fff}.ot-pilot-paper .ot-pilot-heading{display:grid;grid-template-columns:100px minmax(0,max-content) 72px;justify-content:center;gap:3px 14px;align-items:center;text-align:center;font-weight:bold;padding:5px 0}.ot-pilot-paper .ot-pilot-heading img{max-width:100%;max-height:60px;margin:auto}.ot-pilot-surgeons{text-align:center;font-weight:bold;padding-bottom:3px}.ot-pilot-meta{display:flex;justify-content:space-between;gap:14px;padding:3px 0 4px}.ot-pilot-meta b:first-child{white-space:pre-wrap;overflow-wrap:anywhere}.ot-pilot-meta b:last-child{white-space:nowrap;margin-left:auto}.ot-pilot-paper table{border:1px solid #000;width:100%;border-collapse:collapse;table-layout:fixed}.ot-pilot-paper :is(td,th){border:1px solid #000;padding:0 4px;vertical-align:middle;text-align:center;white-space:pre-wrap;overflow-wrap:anywhere;color:#000;background:#fff}.ot-pilot-paper thead{border-bottom:2px solid #000}.ot-pilot-paper thead th{border-top:0;border-bottom:0;padding-block:0;height:20pt;line-height:1.15}.ot-pilot-paper thead tr:first-child th:nth-child(2),.ot-pilot-paper thead tr:nth-child(n+2) th:first-child{text-align:left}.ot-pilot-paper tbody td{height:120pt}.ot-pilot-paper tbody :is(.ot-pilot-patient,.ot-pilot-ward,.ot-pilot-period,.ot-pilot-team-list){vertical-align:top}.ot-pilot-paper td.ot-pilot-patient,.ot-pilot-paper td.ot-pilot-remark{text-align:left}.ot-pilot-name{min-height:40pt}.ot-pilot-ward>div,.ot-pilot-period>div{min-height:20pt}.ot-pilot-ward>div{min-height:40pt}.ot-pilot-period>div:first-child{min-height:40pt}.ot-pilot-patient button{margin-top:4px}.ot-pilot-paper tbody tr{break-inside:avoid}.ot-pilot-paper footer{margin-top:19px;margin-left:3%;break-inside:avoid}.ot-pilot-paper footer strong{border-top:1px solid;display:block;width:max-content;padding-top:3px}`;
  async function printSheet(view,html,expiresAt,authorized){
    const doc=view.document;
    // iPad can report a desktop UA. AirPrint may snapshot after the first
    // afterprint callback, and needs a direct tap in the fully rendered tab.
    const mobile=/iPhone|iPad|iPod|Android/i.test(view.navigator.userAgent)||
      (view.navigator.platform==='MacIntel'&&view.navigator.maxTouchPoints>1);
    doc.open();
    doc.write(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OT List · A4 Landscape</title><style>
      @page{size:297mm 210mm;margin:0}
      body{margin:0;font:14px Arial,sans-serif}.ot-print-toolbar{padding:12px;background:#f7f2f4;color:#30262b}.ot-print-toolbar button{padding:6px 10px;margin-right:8px;cursor:pointer}
      .ot-print-page{width:277mm;margin:12px auto}
      ${paperCss}
      .ot-print-page .ot-pilot-paper{font-size:10pt;line-height:1.14}
      .ot-print-page .ot-pilot-heading{padding:1mm 0}
      .ot-print-page .ot-pilot-heading img{max-height:13mm}
      .ot-print-page .ot-pilot-paper thead th{height:4.6mm;padding:0 3px}
      .ot-print-page .ot-pilot-paper tbody td{height:13mm;padding:1px 3px}
      .ot-print-page .ot-pilot-paper :is(thead tr:first-child th:first-child,tbody td:first-child){
        white-space:nowrap;overflow-wrap:normal;padding-inline:1px
      }
      .ot-print-page .ot-pilot-paper :is(thead tr:first-child th:last-child,tbody td:last-child){
        white-space:normal;overflow-wrap:break-word;word-break:normal;padding-inline:1px
      }
      .ot-print-page .ot-pilot-paper thead tr:first-child th:nth-child(9),
      .ot-print-page .ot-pilot-paper thead tr:first-child th:nth-child(8),
      .ot-print-page .ot-pilot-paper td.ot-pilot-period{padding-inline:1px}
      .ot-print-page .ot-pilot-name{min-height:0}
      .ot-print-page .ot-pilot-ward>div,.ot-print-page .ot-pilot-period>div{min-height:1.3em}
      .ot-print-page .ot-pilot-paper footer{margin-top:8mm}
      @media screen{
        body{overflow-x:auto;-webkit-text-size-adjust:100%}
        .ot-print-toolbar{position:sticky;left:0;top:0;z-index:1}
        .ot-print-toolbar button{min-height:44px}
        #otPrintStatus{display:block;margin-top:6px}
        .ot-print-page.finished{display:none}
      }
      @media print{
        html,body{display:block;width:auto;height:auto;overflow:visible;-webkit-text-size-adjust:100%}
        .ot-pilot-paper{display:block;width:100%;max-width:none;height:auto;overflow:visible}
        .ot-pilot-paper table{display:table}
        .ot-pilot-paper thead{display:table-header-group}
        .ot-pilot-paper tbody{display:table-row-group}
        .ot-pilot-paper tr{page-break-inside:avoid}
        .ot-pilot-paper tbody tr:last-child{break-after:avoid-page;page-break-after:avoid}
        .ot-pilot-paper footer{break-before:avoid-page;page-break-inside:avoid}
        .ot-print-toolbar{display:none}
        .ot-print-page{margin:0 auto;width:100%;max-width:297mm;padding:6mm 9mm;box-sizing:border-box}
      }
      </style><body><div class="ot-print-toolbar"><button type="button" id="printOtPage" disabled>Print A4 Landscape</button><button type="button" id="closeOtPage">Close</button><span id="otPrintStatus">A4 · Landscape · Full IC authorized</span></div><main class="ot-print-page">${html}</main></body></html>`);
    doc.close();
    const button=doc.getElementById('printOtPage');
    let valid=true;
    const clear=()=>{
      if(!valid)return;
      valid=false;view.clearInterval(watch);
      doc.querySelector('.ot-print-page')?.remove();
      button.disabled=true;
      doc.getElementById('otPrintStatus').textContent='Print access ended. Reopen the OT List to authorize printing again.';
    };
    const watch=view.setInterval(()=>{if(!authorized()||Date.now()>=expiresAt)clear()},500);
    view.addEventListener('pagehide',clear,{once:true});
    view.addEventListener('afterprint',()=>{
      if(!mobile){clear();return}
      // Keep the print tree available to AirPrint during orientation changes.
      // Hide the on-screen copy and purge on return, close or authorization expiry.
      doc.querySelector('.ot-print-page')?.classList.add('finished');
      button.disabled=true;
      doc.getElementById('otPrintStatus').textContent='Close this tab when finished printing.';
      view.addEventListener('pointerdown',clear,{once:true});
      view.addEventListener('keydown',clear,{once:true});
    },{once:true});
    const print=()=>{if(!valid||!authorized()||Date.now()>=expiresAt){clear();return}view.focus();view.print()};
    doc.getElementById('closeOtPage').onclick=()=>{clear();view.close()};
    const logosReady=Promise.all([...doc.images].map(img=>img.decode().catch(()=>{})));
    await Promise.race([logosReady,new Promise(resolve=>setTimeout(resolve,1500))]);
    if(view.closed||!valid)return;
    if(!authorized()||Date.now()>=expiresAt){clear();return}
    if(mobile){
      doc.getElementById('otPrintStatus').textContent='Tap Print A4 Landscape. Choose A4 and 100% scale. Turn off Headers and Footers if available. Close this tab after printing.';
      doc.documentElement.getBoundingClientRect();
      await new Promise(done=>view.requestAnimationFrame(()=>view.requestAnimationFrame(done)));
      if(view.closed||!valid||!authorized()||Date.now()>=expiresAt){clear();return}
    }
    button.onclick=print;button.disabled=false;
    if(!mobile)print();
  }
  function teamEditor(label,names,defaults){
    const block=document.createElement('fieldset');
    block.innerHTML=`<legend>${esc(label)}</legend><div class="ot-pilot-chips"></div><div class="ot-pilot-picker"><select aria-label="${esc(label)}">${option('','Choose a name')}${defaults.map(name=>option('Dr '+name)).join('')}</select><input maxlength="48" aria-label="Custom ${esc(label)} name" placeholder="Custom name"><button type="button" class="mini">Add</button></div>`;
    const list=block.querySelector('.ot-pilot-chips'),select=block.querySelector('select'),input=block.querySelector('input');
    const draw=()=>{list.replaceChildren();names.forEach((name,i)=>{
      const chip=document.createElement('button');chip.type='button';chip.className='mini';chip.textContent=name+' ×';chip.setAttribute('aria-label','Remove '+name);
      chip.onclick=()=>{names.splice(i,1);clearError();draw()};list.append(chip);
    });};
    const error=document.createElement('p');
    error.className='ot-pilot-error';error.hidden=true;error.setAttribute('aria-live','polite');
    error.id='team-error-'+label.replace(/\s+/g,'-');
    input.setAttribute('aria-describedby',error.id);
    select.setAttribute('aria-describedby',error.id);
    block.append(error);
    function clearError(){
      error.hidden=true;error.textContent='';
      input.removeAttribute('aria-invalid');
      select.removeAttribute('aria-invalid');
    }
    function warn(control,text){
      error.hidden=false;error.textContent=text;
      control.setAttribute('aria-invalid','true');
      control.focus();
    }
    function add(control){
      clearError();
      const name=control.value.trim();
      if(!name)return;
      if(names.includes(name))return warn(control,'This name is already listed. Clear the field or choose a different name.');
      if(names.length>=6)return warn(control,'Maximum 6 names. Remove a name before adding another.');
      names.push(name);
      control.value='';
      draw();
    }
    input.oninput=clearError;
    select.onchange=()=>add(select);
    block.querySelector('.ot-pilot-picker button').onclick=()=>add(input);
    input.onkeydown=event=>{
      if(event.key==='Enter'&&!event.isComposing){event.preventDefault();add(input)}
    };
    function checkPendingName(){
      const pending=[input,select].find(el=>el.value.trim());
      if(!pending)return true;
      if(!pending.hasAttribute('aria-invalid')){
        warn(pending,'Press Add or Enter to include this name, or clear it before saving.');
      }else pending.focus();
      return false;
    }
    draw();return {block,checkPendingName};
  }
  async function open(sessionId){
    const selection=(window._schedule||[]).find(day=>day.session_id===sessionId);
    if(!allowed()||!selection||!uuid(selection._ic_generation))return;
    const owner=token,generation=selection._ic_generation;
    const args={p_session_token:owner,p_session_id:sessionId,p_generation:generation};
    modal('<section id="otPilot" class="ot-pilot"><h2>OT List</h2><p role="status">Loading OT List…</p></section>');
    const root=$('#otPilot'),current=()=>root.isConnected&&!$('#modal').hidden&&allowed()&&token===owner;
    let session,snapshot,busy=false,saving=false,closeRequested=false;
    // The outer popup and the native editor share one pending close request.
    root.deferClose=()=>{
      if(saving){closeRequested=true;return true}
      const editor=root.querySelector('#otPilotEditor[open]');
      if(!editor?.dismissEdit)return false;
      editor.dismissEdit(true);return true;
    };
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
    // Verify the outcome of a lost reply without issuing a second write.
    async function saveOrCheck(field,value,requestId){
      try{
        return verified(await rpc('orl_ot_list_draft_save',{...args,p_revision:snapshot.revision,p_field:field,p_request_id:requestId,p_value:value}));
      }catch(error){
        if(!current())throw error;
        let latest;
        try{latest=verified(await rpc('orl_ot_list_draft',args))}catch{throw error}
        if(!current()||latest.revision<=snapshot.revision)throw error;
        const actual=requestId?latest.content.cases[requestId]:latest.content[field];
        const matches=requestId?actual&&actual.remark===value.remark
          &&['specialists','officers'].every(key=>JSON.stringify(actual[key])===JSON.stringify(value[key]))
          &&Object.entries(value.layout||{}).every(([k,v])=>(actual.layout?.[k]??'')===v)
          :actual===value;
        if(matches)return latest;
        const conflict=Error('OT List changed. Compare your edits with the saved version below. Review the latest list before saving.');
        conflict.latest=actual??'';
        throw conflict;
      }
    }
    function showConflict(entry){
      const host=root.querySelector('#otPilotEditor[open] form')||root.querySelector('[role="status"]');
      const review=document.createElement('details');
      const heading=document.createElement('summary'),body=document.createElement('p');
      heading.textContent='Review saved version';
      body.textContent=typeof entry==='string'?entry||'(Blank)':[
        'Pakar Bedah: '+(entry.specialists||[]).join(', '),
        'Pegawai Perubatan: '+(entry.officers||[]).join(', '),
        'Catatan Khas: '+(entry.remark||''),
        ...Object.entries(entry.layout||{}).map(([key,text])=>key+': '+text)
      ].join('\n');
      review.append(heading,body);
      host.querySelector('[data-review-saved]')?.remove();
      review.dataset.reviewSaved='';
      if(host.tagName==='FORM')host.querySelector('[role=alert]').after(review);
      else host.append(review);
    }
    async function save(field,value,requestId=null,readEdits){
      if(busy||!current())return false;
      saving=busy=true;
      const submitted=readEdits?.();
      message('Saving…');
      try{
        const saved=await saveOrCheck(field,value,requestId);
        if(!current())return false;
        snapshot=saved;
        if(readEdits&&readEdits()!==submitted){
          message('Saved. You have newer changes. Save again to keep them.');return false;
        }
        if(typeof modalDirty!=='undefined')modalDirty=false;
        if(closeRequested){closeModal();window.toast?.('OT List saved.');return true}
        render();message('Saved');
        if(requestId)window.orlUi?.highlight?.(root.querySelector('[data-case="'+requestId+'"]')?.closest('tr'));
        return true;
      }catch(error){
        if(current()){
          if(field==='paramedic'&&typeof modalDirty!=='undefined')modalDirty=true;
          if(error&&Object.hasOwn(error,'latest')){message(error.message);showConflict(error.latest)}
          else message(error.message+' Your edits are still here. Check the connection and '+(field==='paramedic'?'press Retry Save.':'try Save again.'));
        }
        return false;
      }finally{busy=saving=closeRequested=false}
    }
    const message=value=>{root.querySelector('[role="status"]').textContent=value};
    let widePreview=false;
    function render(){
      const draft=snapshot.content;
      const {scrollTop=0,scrollLeft=0}=root.querySelector('.ot-pilot-preview')||{};
      root.innerHTML=`<style>${paperCss}</style><h2>OT List</h2><p>${esc(formatSystemDate(session.ot_date))} · IC masked</p><div class="ot-pilot-toolbar"><label>Paramedik <select id="otPilotMedic">${option('','Select a name')}${medics.map(name=>option(name)).join('')}</select></label><button type="button" class="secondary" id="otPilotNote">Edit remark OT</button><button type="button" class="primary" id="otPilotPrint">Print A4 Landscape</button></div><p role="status" aria-live="polite"></p><button type="button" class="secondary" id="otPreviewMode"></button><div class="ot-pilot-preview">${paper(session,draft,true)}</div><dialog id="otPilotEditor"></dialog>`;
      const sheet=root.querySelector('.ot-pilot-preview'),mode=root.querySelector('#otPreviewMode');
      const labels=['No','Nama Pesakit / IC / MRN','Umur','Wad / Jantina / Berat Badan','Diagnosis','Prosedur','Catatan Khas','Jangka Masa / GA/LA / Darah','Pakar Bedah / Pegawai Perubatan','Sub'];
      for(const row of sheet.querySelectorAll('tbody tr')){
        if(row.cells.length!==labels.length)continue;
        Array.from(row.cells).forEach((cell,i)=>cell.dataset.fieldLabel=labels[i]);
        for(const [index,keys] of [[3,['Wad','Jantina','Berat badan']],[7,['Jangka masa','GA/LA','Darah']]]){
          const cell=row.cells[index];
          cell.removeAttribute('data-field-label');
          Array.from(cell.children).forEach((element,i)=>element.dataset.fieldLabel=keys[i]);
        }
      }
      mode.hidden=!sheet.querySelector('[data-case]');
      function setView(){
        sheet.classList.toggle('show-sheet',widePreview||mode.hidden);
        mode.textContent=widePreview?'Mobile view':'View A4 layout ↔';
        mode.setAttribute('aria-pressed',String(widePreview));
      }
      mode.onclick=()=>{widePreview=!widePreview;setView();sheet.scrollLeft=0};
      setView();
      sheet.scrollTop=scrollTop;sheet.scrollLeft=scrollLeft;
      const medic=root.querySelector('#otPilotMedic');medic.value=draft.paramedic;
      const retry=document.createElement('button');
      retry.type='button';retry.className='secondary';retry.hidden=true;retry.textContent='Retry Save';
      medic.closest('label').after(retry);
      retry.onclick=medic.onchange=async()=>{
        if(busy)return;
        medic.disabled=retry.disabled=true;
        const actions=root.querySelectorAll('#otPilotNote,#otPilotPrint,[data-case]');
        actions.forEach(button=>button.disabled=true);
        retry.hidden=await save('paramedic',medic.value,null,()=>medic.value);
        medic.disabled=retry.disabled=false;
      };
      root.querySelector('#otPilotNote').onclick=()=>edit();
      root.querySelectorAll('[data-case]').forEach(button=>{button.onclick=()=>edit(button.dataset.case)});
      root.querySelector('#otPilotPrint').onclick=authorizePrint;
    }
    function authorizePrint(){
      if(busy||!current())return;
      if(!patients(session).length){message('No patients on this OT List.');return}
      const dialog=root.querySelector('#otPilotEditor');
      dialog.oncancel=null;delete dialog.dismissEdit;
      dialog.innerHTML='<h3>Print OT List with full IC</h3><p>This print authorization is recorded in Audit Log. Handle the printed list securely.</p><form><label>Current ORL password<input name="password" type="password" autocomplete="current-password" required maxlength="1024"></label><label class="confirm-check"><input type="checkbox" required> I am authorized to print this OT List with full IC / Passport.</label><p role="alert" class="ot-pilot-error"></p><div class="ot-pilot-toolbar"><button type="button" class="secondary">Cancel</button><button type="submit" class="primary">Authorize &amp; Print</button></div></form>';
      const form=dialog.querySelector('form'),button=form.querySelector('.primary'),password=form.elements.password;
      form.querySelector('.secondary').onclick=()=>dialog.close();
      dialog.addEventListener('close',()=>{password.value=''}, {once:true});
      form.onsubmit=async event=>{
        event.preventDefault();
        if(busy||!current())return;
        const view=window.open('about:blank','_blank');
        const errorBox=form.querySelector('[role="alert"]');
        if(!view){password.value='';errorBox.textContent='Allow pop-ups for this site and try again.';return}
        view.opener=null;
        view.document.open();
        view.document.write('<!doctype html><meta charset="utf-8"><title>Preparing OT List</title><p>Preparing OT List…</p>');
        view.document.close();
        const request={...args,p_password:password.value};
        password.value='';busy=true;button.disabled=true;
        let receipt;
        try{
          const reviewed=new Map(patients(session).map(row=>[row.request_id,remarkFor(row,snapshot.content.cases[row.request_id])]));
          if(!await refresh()||!dialog.open||view.closed){view.close();return}
          const scheduled=patients(session);
          if(!scheduled.length){render();throw Error('No patients on this OT List.')}
          if(scheduled.some(row=>reviewed.has(row.request_id)&&reviewed.get(row.request_id)!==remarkFor(row,snapshot.content.cases[row.request_id]))){
            render();throw Error('Remarks changed. Review the updated OT List before printing.');
          }
          receipt=await rpc('orl_ic_ot_print',request);
          request.p_password='';
          if(!current()||!dialog.open||view.closed){view.close();return}
          const identities=new Map(receipt.patients.map(row=>[row.request_id,row]));
          const expiry=Date.parse(receipt.expires_at);
          if(receipt.session?.ot_date!==session.ot_date||identities.size!==scheduled.length||
            scheduled.some(row=>identities.get(row.request_id)?.request_updated_at!==row._ic_edit_version)||!Number.isFinite(expiry)||expiry<=Date.now())
            throw Error('The OT List changed. Reopen and review it before printing.');
          const html=paper(session,snapshot.content,false,identities);
          identities.clear();
          receipt.patients.forEach(row=>{row.patient_ic=''});
          render();await printSheet(view,html,expiry,current);
          if(current())message('OT List authorized for printing.');
        }catch(error){
          view.close();
          if(current()){
            if(form.isConnected)errorBox.textContent=error.message;
            else message(error.message);
          }
        }finally{
          request.p_password='';receipt?.patients.forEach(row=>{row.patient_ic=''});busy=false;
          if(form.isConnected)button.disabled=false;
        }
      };
      dialog.showModal();
    }
    function edit(requestId){
      if(busy||!current())return;
      const patient=requestId?patients(session).find(row=>row.request_id===requestId):null;
      if(requestId&&!patient)return;
      const dialog=root.querySelector('#otPilotEditor'),saved=snapshot.content.cases[requestId];
      const team={specialists:[...(saved?.specialists||[])],officers:[...(saved?.officers||[])]};
      const previousDuration=saved?.layout?.duration??'';
      const [startTime,endTime]=previousDuration.split('-');
      const savedRange=clockTime.test(startTime)&&clockTime.test(endTime);
      const editorValues={...saved?.layout,startTime:savedRange?startTime:'',endTime:savedRange?endTime:''};
      const details=patient?`<div class="ot-pilot-details">${Object.entries(layoutFields).map(([key,label])=>{
        const placeholder={startTime:'0800H',endTime:'1300H'}[key];
        return `<label>${label}<input name="${key}" maxlength="${placeholder?5:30}" value="${esc(editorValues[key])}"${placeholder?` placeholder="${placeholder}"`:''}></label>`;
      }).join('')}</div>`:'';
      dialog.innerHTML=`<h3>${esc(patient?.patient_name||'Remark OT')}</h3><form>${details}<div class="ot-pilot-team"></div><label>${patient?'Catatan Khas':'Remark OT'}<textarea maxlength="500"></textarea></label><p class="ot-pilot-error" role="alert"></p><div class="ot-pilot-toolbar"><button type="button" class="secondary" data-dismiss>Cancel</button><button class="primary">Save</button></div></form>`;
      const form=dialog.querySelector('form'),remark=form.querySelector('textarea');
      remark.value=patient?remarkFor(patient,saved):(snapshot.content.note??session.day_note??'');
      if(patient){
        const hint=document.createElement('div');hint.className='ot-review-note';
        hint.textContent='For OT List printing only. Edit the patient in OT Schedule to change the patient record.';
        remark.closest('label').after(hint);
        if(differs(patient,saved)){
          const previous=document.createElement('details'),title=document.createElement('summary'),body=document.createElement('p');
          title.textContent='Previous print remark';
          body.textContent=saved.remark||'(Blank)';
          previous.append(title,body);hint.after(previous);
        }
      }
      const groups=patient?[
        teamEditor('Pakar Bedah',team.specialists,specialists),
        teamEditor('Pegawai Perubatan',team.officers,officers)
      ]:[];
      for(const group of groups)form.querySelector('.ot-pilot-team').append(group.block);
      const readEdits=()=>JSON.stringify([team,remark.value,...Array.from(form.querySelectorAll('input,select'),el=>el.value)]);
      const initial=readEdits();
      let failed=false;
      const close=document.createElement('button');
      close.type='button';close.className='ot-editor-close';close.textContent='×';
      close.setAttribute('aria-label','Close OT List');
      dialog.prepend(close);
      dialog.dismissEdit=all=>{
        if(saving){closeRequested ||= all;return}
        const dismiss=()=>{dialog.close();if(all)closeModal()};
        if(!failed&&readEdits()===initial)return dismiss();
        if(dialog.querySelector('[data-unsaved]'))return;
        const warning=document.createElement('section');
        warning.dataset.unsaved='';warning.setAttribute('role','alertdialog');
        warning.innerHTML='<h3>You have unsaved changes.</h3><div class="actions"><button type="button" class="secondary">Continue Editing</button><button type="button" class="danger">Discard Changes</button></div>';
        const [keep,discard]=warning.querySelectorAll('button');
        form.hidden=close.hidden=true;dialog.append(warning);
        keep.onclick=()=>{warning.remove();form.hidden=close.hidden=false;remark.focus()};
        discard.onclick=dismiss;keep.focus();
      };
      close.onclick=()=>dialog.dismissEdit(true);
      dialog.oncancel=event=>{
        event.preventDefault();
        const keep=dialog.querySelector('[data-unsaved] button');
        if(keep)keep.click();else dialog.dismissEdit(false);
      };
      form.querySelector('[data-dismiss]').onclick=()=>dialog.dismissEdit(false);
      form.onsubmit=async event=>{
        event.preventDefault();if(busy)return;
        let layout=null;
        if(patient){
          for(const group of groups){
            if(!group.checkPendingName())return;
          }
          const values=Object.fromEntries(Object.keys(layoutFields).map(key=>[key,form.elements[key].value.trim()]));
          const {startTime,endTime,...otherFields}=values;
          const start=startTime.toUpperCase(),end=endTime.toUpperCase();
          if((start||end)&&(!clockTime.test(start)||!clockTime.test(end))){
            form.querySelector('[role="alert"]').textContent='Isi kedua-dua waktu dalam format HHMMH, contohnya 0800H dan 1300H.';
            form.elements[clockTime.test(start)?'endTime':'startTime'].focus();return;
          }
          const duration=start?`${start}-${end}`:savedRange?'':previousDuration;
          layout={...otherFields,duration};
        }
        const button=form.querySelector('.primary');button.disabled=true;button.textContent='Saving…';
        form.querySelector('[role="alert"]').textContent='';
        const ok=patient
          ?await save('case',{...team,remark:remark.value,layout,sourceVersion:patient._ic_edit_version},requestId,readEdits)
          :await save('note',remark.value,null,readEdits);
        if(!ok&&form.isConnected){
          failed=true;
          button.textContent='Save';
          form.querySelector('[role="alert"]').textContent=root.querySelector('[role="status"]').textContent;
          button.disabled=false;
        }
      };
      dialog.showModal();
    }
    try{if(await refresh())render()}catch(error){if(current())message(error.message)}
  }
  window.orlOtListPilot={control,open};
})();
