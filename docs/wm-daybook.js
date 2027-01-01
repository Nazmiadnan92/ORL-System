// Presentation only. The signed-in role and existing booking controls own all actions.
window.orlDaybook = (() => {
  const webmaster = () => typeof user!=='undefined' && user?.role === 'WEBMASTER' && !!user.user_id;
  const key = () => 'orl_daybook_v1_' + user.user_id;
  function enabled() {
    try { return webmaster() && localStorage.getItem(key()) === 'on'; }
    catch { return false; }
  }

  function settings(content) {
    if (!webmaster()) return;
    content.querySelector('.account-grid').insertAdjacentHTML('beforebegin', `
      <section class="card wb-option">
        <label><input type="checkbox" role="switch" id="wbSwitch" ${enabled()?'checked':''}>
          <strong>Try new layout · Pilihan B</strong></label>
        <p>Webmaster only · Dashboard, OT Schedule and case details. Saved in this browser for your account. Switch off to return to the original layout.</p>
      </section>`);
    content.querySelector('#wbSwitch').onchange = event => {
      const input = event.target;
      if (!webmaster()) { input.checked = false; return; }
      try {
        if (input.checked) localStorage.setItem(key(),'on');
        else localStorage.removeItem(key());
        toast(input.checked ? 'Pilihan B enabled. Open Dashboard or OT Schedule.' : 'Original layout restored.');
      } catch {
        input.checked = enabled();
        toast('Allow browser storage to save your layout preference.');
      }
    };
  }

  function dateForm() {
    return `<form class="wb-date"><label>Go to OT date<input type="date" min="2026-01-01" max="2100-12-31" required></label>
      <button class="secondary">View OT</button></form>`;
  }

  async function goDate(event) {
    event.preventDefault();
    const date = event.target.querySelector('input').value;
    if (!enabled() || !date) return;
    const [year,month] = date.split('-').map(Number);
    const owner = token, loading = go('schedule',year,month), list = $('#scheduleList');
    if (!await loading || token!==owner || !list?.isConnected) return;
    const card = locate(date);
    if (!card) {
      list.classList.remove('wb-reading');
      list.querySelector('.wb-filter select')?.focus();
      toast('No OT session on '+formatSystemDate(date)+'. Choose another OT day.');
      return;
    }
    list.scrollIntoView({block:'start'});
  }

  function dashboard(target) {
    if (!enabled()) return;
    target.classList.add('wb-home');
    const tools = target.querySelector('.dashboard-tools');
    tools.querySelector('.dashboard-links').insertAdjacentHTML('beforebegin',dateForm());
    tools.querySelector('.wb-date').onsubmit = goDate;
  }

  // Keep the clinical fields and role-checked buttons from the original slot renderer.
  function row(slot,day,index) {
    const type = slot.type==='SPECIAL'?'Special':'Main';
    const start = index===0 || day.slots[index-1].type!==slot.type;
    const label = start ? `<h3 class="wb-group" data-slot-type="${esc(slot.type)}">${type} slots</h3>` : '';
    if (!slot.patient_name) return label+slotCard(slot,day,true);
    const hold = slot.ot_hold===true;
    return label+`<button type="button" class="wb-case" data-index="${index}" data-request-id="${esc(slot.request_id||'')}" aria-haspopup="dialog">
      <span class="wb-num">${type==='Main'?'M':'S'}${esc(slot.number)}</span>
      <span><strong class="patient">${esc(patientNameCase(slot.patient_name))}</strong>
        <small>MRN ${esc(clinicalUpper(slot.mrn)||'—')} · ${esc(patientAgeText(slot,day.ot_date))}</small>
        <small>IC ${esc(maskPatientIc(slot.patient_ic))}</small>
        ${slot.is_cancer===true?'<span class="badge slot-cancer-flag">CANCER</span>':''}
        ${slot.deletion_status==='PENDING'?'<small>Cancellation pending</small>':''}
        ${slot.postpone_count?'<small>Postponed ×'+esc(slot.postpone_count)+'</small>':''}
        ${hold?'<small>'+esc(slot.ot_hold_reason||'On hold')+' · Excluded from OT List</small>':''}
        ${slot.patient_source==='EXTERNAL'?'<small>External · '+esc(slot.referring_hospital)+(slot.external_mrn?' · '+esc(slot.external_mrn):'')+'</small>':''}
      </span>
      <span class="wb-clinical"><strong>${esc(clinicalUpper(slot.surgery)||'—')}</strong>
        <small>${esc(clinicalUpper(slot.diagnosis)||'—')}</small></span>
      ${status(caseStatusLabel(slot,true))}<span aria-hidden="true">›</span>
    </button>`;
  }

  function details(day,button) {
    const slot = day.slots[Number(button.dataset.index)];
    if (!enabled() || !slot || !button.isConnected || !window._schedule?.includes(day)) {
      toast('Reload OT Schedule to see the latest case.');
      return;
    }
    button.focus({preventScroll:true});
    modal(`<section class="wb-details"><h2>Case details</h2><p>${formatSystemDate(day.ot_date)}</p>
      ${slotCard(slot,day,true)}</section>`);
    const panel = $('#modalBody .wb-details');
    // Release the sheet before invoking a native dialog or asynchronous action.
    panel.addEventListener('click',event=>{
      if (event.target.closest('.slot-actions button')) closeModal();
    },true);
  }

  const mobile = window.matchMedia?.('(max-width:760px)') || {matches:false};
  function render(list,days,holidays,forceDate) {
    if (!enabled()) return false;
    if (!days.length) {
      list.classList.remove('wb-book','wb-reading');
      delete list._openDay;
      delete list.dataset.selected;
      delete list._refreshDay;
      return false;
    }
    const old = list.querySelector('.wb-dates');
    const initial = forceDate || list.dataset.selected;
    const previousPosition = old?.scrollTop || 0;
    const showList = !forceDate && (!old || !list.classList.contains('wb-reading'));
    const ordered = [...days].sort((a,b)=>a.ot_date.localeCompare(b.ot_date));
    let today = malaysiaToday().iso;
    let visible = ordered;
    let selected;
    list.classList.add('wb-book');
    list.classList.remove('wb-reading');
    list.innerHTML = `<section class="wb-register" aria-label="OT dates · available slots">
        <label class="wb-filter"><select aria-label="Filter OT days">
          <option value="all">All OT days</option><option value="main">Main available</option>
          <option value="special">Special available</option><option value="full">Full</option>
        </select></label>
        <div class="wb-cols"><span>OT days</span><span>Main</span><span>Special</span></div>
        <div class="wb-dates"></div>
      </section>
      <div class="wb-day">
        <div class="wb-nav"><button class="secondary wb-back">‹ All OT dates</button>
          <span aria-live="polite"></span>
          <button class="secondary" aria-label="Previous OT day" data-step="-1">‹</button>
          <button class="secondary" aria-label="Next OT day" data-step="1">›</button></div>
        <div class="wb-sheet"></div>
      </div>`;
    const nav = list.querySelector('.wb-dates'), sheet = list.querySelector('.wb-sheet');
    const filter = list.querySelector('select');
    filter.value = list.dataset.filter || 'all';
    if (!$('#content .schedule-navigation .wb-date')) {
      const tools = $('#content .schedule-navigation');
      tools.insertAdjacentHTML('beforeend',dateForm());
      tools.querySelector('.wb-date').onsubmit = goDate;
      tools.classList.add('wb-tools');
    }

    function availability(day) {
      const past = day.ot_date < today;
      const count = type => day.slots.filter(s=>s.type===type && s.status==='AVAILABLE' && !s.request_id && !s.patient_name).length;
      const active = !past && day.status==='ACTIVE';
      const main = active ? count('MAIN') : 0, special = active ? count('SPECIAL') : 0;
      const full = active && !main && !special && day.slots.some(s=>s.request_id||s.patient_name);
      const label = past?'Past':!active?day.status:main?'Main available':special?'Main full':full?'Full':'Closed';
      const date = new Date(day.ot_date+'T12:00:00');
      const shortDate = String(date.getDate()).padStart(2,'0')+' '+months[date.getMonth()].slice(0,3);
      return {day,main,special,active,full,label,shortDate};
    }

    function directory() {
      const rows = ordered.map(availability).filter(r=>filter.value==='all'||r[filter.value]);
      visible = rows.map(r=>r.day);
      list.querySelector('.wb-cols span').textContent = rows.length+' OT days';
      nav.innerHTML = rows.map(({day,main,special,active,label,shortDate})=>
        `<button type="button" data-ot="${esc(day.ot_date)}">
          <span><strong>${day.special_title?'★ ':''}${esc(shortDate)} · ${esc((day.day_name||'').slice(0,3))}</strong>
          <small>${esc(label)}</small></span><b>${active?main:'—'}</b><b>${active?special:'—'}</b></button>`
      ).join('') || '<p class="empty">'+(days.length?'No matching OT days':'No OT sessions for this month.')+'</p>';
    }

    function select(day,open=true) {
      selected = day;
      list.dataset.selected = day?.ot_date || '';
      list.classList.toggle('wb-reading',open && !!day);
      for (const b of nav.querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.ot===day?.ot_date));
      const i = visible.indexOf(day);
      list.querySelector('.wb-nav span').textContent = day?formatSystemDate(day.ot_date):'';
      for (const b of list.querySelectorAll('[data-step]')) b.disabled = !visible[i+Number(b.dataset.step)];
      if (!day) { sheet.innerHTML='<p class="empty">Choose another filter to see OT sessions.</p>'; return null; }
      sheet.innerHTML = scheduleCard(day,holidays,true);
      const card = sheet.firstElementChild;
      card.classList.add('open');
      card.querySelector('.session-toggle')?.remove();
      card.querySelectorAll('.wb-group').forEach(h=>{
        const type = h.dataset.slotType;
        const slots = day.slots.filter(slot=>slot.type===type);
        const free = day.status==='ACTIVE' && !isPastOtDate(day.ot_date)
          ?slots.filter(slot=>slot.status==='AVAILABLE' && !slot.request_id && !slot.patient_name).length:0;
        h.insertAdjacentHTML('beforeend','<small>'+free+' of '+slots.length+' available</small>');
      });
      return card;
    }

    function focusDay() {
      const heading = sheet.querySelector('.session-date');
      if (!heading) return;
      heading.tabIndex=-1;
      heading.focus({preventScroll:true});
      list.scrollIntoView({block:'start'});
    }

    list._refreshDay = () => {
      today = malaysiaToday().iso;
      directory();
      select(visible.includes(selected)?selected:visible[0],list.classList.contains('wb-reading'));
    };
    list._openDay = date => {
      const day = ordered.find(d=>d.ot_date===date);
      if (!day) return null;
      if (!visible.includes(day)) { filter.value=list.dataset.filter='all'; directory(); }
      if (day!==selected || !sheet.firstElementChild) select(day);
      list.classList.add('wb-reading');
      if (!mobile.matches) {
        const b = nav.querySelector('[aria-pressed=true]');
        if (b && (b.offsetTop<nav.scrollTop || b.offsetTop+b.offsetHeight>nav.scrollTop+nav.clientHeight)) {
          nav.scrollTop = Math.max(0,b.offsetTop-nav.clientHeight/3);
        }
      }
      return sheet.firstElementChild;
    };
    filter.onchange = () => {
      list.dataset.filter = filter.value;
      directory();
      select(visible.includes(selected)?selected:visible[0],false);
    };
    directory();
    const choice = ordered.find(d=>d.ot_date===initial);
    if (choice && !visible.includes(choice)) {filter.value=list.dataset.filter='all';directory();}
    select(choice || visible.find(d=>d.ot_date>=today) || visible[0],!showList);
    nav.scrollTop = previousPosition;
    if (!old && !mobile.matches) {
      const active=nav.querySelector('[aria-pressed=true]');
      if (active) nav.scrollTop = Math.max(0,active.offsetTop-nav.clientHeight/3);
    }
    nav.onclick = e=>{
      const b = e.target.closest('button[data-ot]');
      if (!b) return;
      list._returnY = window.scrollY;
      list._openDay(b.dataset.ot);
      if (mobile.matches) focusDay();
      else if (list.getBoundingClientRect().top<60) list.scrollIntoView({block:'start'});
    };
    list.querySelector('.wb-back').onclick = ()=>{
      list.classList.remove('wb-reading');
      const b = nav.querySelector('[aria-pressed=true]');
      b?.focus({preventScroll:true});
      if (list._returnY!=null) window.scrollTo(0,list._returnY);
      else b?.scrollIntoView({block:'center'});
    };
    for (const b of list.querySelectorAll('[data-step]')) b.onclick = ()=>{
      const next = visible[visible.indexOf(selected)+Number(b.dataset.step)];
      if (!next) return;
      select(next);
      if (!mobile.matches) nav.querySelector('[aria-pressed=true]').scrollIntoView({block:'nearest'});
    };
    sheet.onclick = e=>{
      const button = e.target.closest('.wb-case');
      if (button) details(selected,button);
    };
    return true;
  }

  function locate(date) {
    if (enabled()) return document.querySelector('#scheduleList.wb-book')?._openDay?.(date);
  }
  function refreshDate(list) {
    if (!list?._refreshDay) return false;
    list._refreshDay();
    return true;
  }
  return {settings,dashboard,render,row,locate,refreshDate};
})();