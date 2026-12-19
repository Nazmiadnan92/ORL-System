(() => {
  'use strict';
  const topics = [
    { match: /\b(postpone(?:d)? (?:management|history|cases|list|patients)|postponed management|sejarah (?:postpone|penangguhan)|senarai kes (?:postpone|tertangguh))\b/i, label: 'Postponed Management', page: 'postponed', action: 'Open Postponed Management', en: 'Open Postponed Management and select Postpone History. Find the patient to see their current OT slot and previous postponements, or select OT Hold for cases on hold.', ms: 'Buka Postponed Management dan pilih Postpone History. Cari pesakit untuk lihat slot OT semasa dan sejarah penangguhan. Pilih OT Hold untuk kes yang sedang ditahan.' },
    { match: /\b(postpon(?:e|ed|ing|ement)|move later|tunda|tangguh|penangguhan|tarikh (?:kemudian|lebih lewat))\b/i, label: 'Postpone OT', page: 'schedule', action: 'Open OT Schedule', en: 'Find the patient in OT Schedule, select Change OT Date, then Move Later (Postpone). Enter the Postpone Reason, select the new year, month and an available later slot, and confirm. Review the case in Postponed Management afterwards.', ms: 'Cari pesakit dalam OT Schedule, tekan Change OT Date, kemudian Move Later (Postpone). Isi sebab penangguhan, pilih tahun, bulan dan slot kosong pada tarikh kemudian, lalu sahkan. Semak sejarah di Postponed Management.' },
    { match: /\b(fast[ -]?track|move earlier|earlier (?:date|slot)|tarikh (?:awal|lebih awal|lebih cepat)|percepat|awalkan)\b/i, label: 'Fast Track OT', page: 'schedule', action: 'Open OT Schedule', en: 'Find the patient in OT Schedule, select Change OT Date, then Move Earlier (Fast Track). Enter the Fast Track Reason, choose an available earlier date and slot, and confirm.', ms: 'Cari pesakit dalam OT Schedule, tekan Change OT Date, kemudian Move Earlier (Fast Track). Isi sebab Fast Track, pilih tarikh lebih awal dan slot kosong, lalu sahkan.' },
    { match: /\b(reassign(?:ed|ment|ing)?|swap|susun slot|tukar (?:nombor|kedudukan) slot)\b/i, label: 'Reassign Slot', page: 'schedule', action: 'Open OT Schedule', en: 'Open OT Schedule, find the patient and select Reassign. Choose another eligible Main or Special slot on the same day. An occupied destination swaps the two patients. Webmaster can also reassign eligible historical and Done cases.', ms: 'Buka OT Schedule, cari pesakit dan tekan Reassign. Pilih slot Main atau Special yang layak pada hari yang sama. Jika slot itu berisi, kedua-dua pesakit bertukar kedudukan. Webmaster juga boleh susun kes lampau dan Done yang layak.' },
    { match: /\b(reschedul(?:e|ed|ing)|change ot date|change (?:the )?(?:ot )?slot date|ubah tarikh|tukar tarikh|move (?:ot|case|patient) to)\b/i, label: 'Reschedule OT', page: 'schedule', action: 'Open OT Schedule', en: 'Find the scheduled case in OT Schedule and choose Change OT Date. Select Move Later (Postpone) for a later date or Move Earlier (Fast Track) for an earlier available date. Enter the reason, select an available slot and confirm.', ms: 'Cari kes dalam OT Schedule dan tekan Change OT Date. Pilih Move Later (Postpone) untuk tarikh kemudian atau Move Earlier (Fast Track) untuk tarikh lebih awal. Isi sebab, pilih slot kosong dan sahkan.' },
    { match: /\b(ot list|print|cetak|senarai ot)\b/i, label: 'Print OT List', page: 'schedule', action: 'Open OT Schedule', en: 'Open OT Schedule, choose the date, and open OT List. Review the list, complete the theatre details and use Print A4 Landscape.', ms: 'Buka OT Schedule, pilih tarikh dan buka OT List. Semak senarai, lengkapkan maklumat OT dan tekan Print A4 Landscape.' },
    { match: /\b(cancel|cancelled|batal|pembatalan)\b/i, label: 'Cancel management', page: 'deletions', action: 'Open Cancel Management', en: 'Cancel Management shows cancellation requests and history. For a scheduled case, use Cancel in OT Schedule and provide the reason.', ms: 'Cancel Management memaparkan permintaan pembatalan dan sejarah. Untuk kes berjadual, tekan Cancel dalam OT Schedule dan isi sebab.' },
    { match: /\b(approve|confirm|assign|pending|lulus|sahkan|request management)\b/i, label: 'Manage requests', page: 'management', action: 'Open Request Management', en: 'Open Request Management and review pending requests. Assign an OT slot where needed and confirm after reviewing patient information.', ms: 'Buka Request Management dan semak permintaan Pending. Assign OT Slot jika perlu, kemudian sahkan setelah menyemak maklumat kes.' },
    { match: /\b(pin|password|kata laluan|reset|akaun|account|user management)\b/i, label: 'Account and PIN help', page: 'users', action: 'Open User Management', en: 'Staff can request PIN recovery using Forgot PIN on the sign-in page. Review staff recovery requests in User Management. Admin and Webmaster use passwords.', ms: 'Staf boleh mohon reset PIN melalui Forgot PIN di halaman login. Semak permintaan pemulihan di User Management. Admin dan Webmaster menggunakan password.' },
    { match: /\b(backup|restore|duplicate|duplikat|clear management|database|pangkalan data)\b/i, label: 'Database tools', page: 'database', action: 'Open Database Management', en: 'Database Management contains backup, duplicate detection and Clear Management tools. Review records and confirmations before performing any operation.', ms: 'Database Management mempunyai fungsi backup, Duplicate Detector dan Clear Management. Semak rekod dan pengesahan sebelum menjalankan sebarang tindakan.' },
    { match: /\b(audit|history|sejarah|log)\b/i, label: 'Audit Log', page: 'audit', action: 'Open Audit Log', en: 'Open Audit Log to review recorded system actions. Expand Technical details for the original recorded information.', ms: 'Buka Audit Log untuk semak aktiviti sistem. Tekan Technical details untuk melihat butiran asal.' },
    { match: /\b(nearest|available|availability|kosong|terdekat|vacant)\b/i, label: 'Find available slot', action: 'Find nearest slot', run: () => { go('schedule'); const button = document.getElementById('nearestAvailableBtn'); if (button) button.click(); }, en: 'Nearest Available Slot searches the current and future OT dates for an available slot.', ms: 'Nearest Available Slot akan mencari slot kosong pada tarikh OT sekarang dan akan datang.' },
    { match: /\b(book(?:ing)?|tempah|submit|request baru|new case|daftar kes)\b/i, label: 'Book OT', page: 'submit', action: 'Open Submit Request', en: 'Open Submit Request, enter the patient details, then select Confirm and Choose Slot. Choose an available date and slot and review before submitting.', ms: 'Buka Submit Request, isi maklumat pesakit, kemudian tekan Confirm and Choose Slot. Pilih tarikh dan slot kosong sebelum hantar.' },
    { match: /\b(patient|pesakit|mrn|as no|cari pt|find pt)\b/i, label: 'Find patient', action: 'Open Quick Patient Search', run: () => openQuickPatientSearch(), en: 'Use Quick Patient Search to find a patient by name, MRN or IC. Select View OT to open the assigned OT date.', ms: 'Guna Quick Patient Search untuk cari pesakit melalui nama, MRN atau IC. Tekan View OT untuk buka tarikh OT.' },
    { match: /\b(schedule|jadual|special ot|special day|ot hold|done|reassign)\b/i, label: 'OT Schedule', page: 'schedule', action: 'Open OT Schedule', en: 'Open OT Schedule and select the date. Expand View OT to see the cases and available actions for each slot.', ms: 'Buka OT Schedule dan pilih tarikh. Tekan View OT untuk melihat kes serta tindakan yang tersedia bagi setiap slot.' }
  ];
  const app = document.getElementById('app');
  const root = document.createElement('section');
  root.id = 'orlAssistant';
  root.hidden = true;
  root.innerHTML = `<button type="button" class="assistant-launch" aria-expanded="false" aria-controls="assistantPanel"><span aria-hidden="true">✦</span> ORL Assistant</button>
    <section id="assistantPanel" hidden aria-label="ORL Assistant">
      <div class="assistant-heading"><div><strong>ORL Assistant</strong><small class="assistant-subtitle">Webmaster · System guide</small></div><button type="button" class="assistant-language" hidden aria-label="Change language">BM / EN</button><button type="button" class="assistant-close" aria-label="Close assistant">×</button></div>
      <div class="assistant-body"><div class="assistant-language-picker"><p>Select your language / Pilih bahasa anda</p><button type="button" data-language="ms" lang="ms">Bahasa Melayu</button><button type="button" data-language="en" lang="en">English</button></div><div class="assistant-answer" role="status" aria-live="polite"></div><p class="assistant-intro" hidden></p><div class="assistant-shortcuts" hidden></div><button type="button" class="assistant-more" hidden></button></div>
      <form class="assistant-form" hidden><input aria-label="Ask ORL Assistant" placeholder="How to book OT?" autocomplete="off" maxlength="240" required><button type="button" class="assistant-ask">Ask</button></form>
    </section>`;
  app.append(root);
  const launcher = root.querySelector('.assistant-launch');
  const panel = root.querySelector('#assistantPanel');
  const answer = root.querySelector('.assistant-answer');
  const form = root.querySelector('form');
  const input = form.querySelector('input');
  const body = root.querySelector('.assistant-body');
  const shortcuts = root.querySelector('.assistant-shortcuts');
  const intro = root.querySelector('.assistant-intro');
  const more = root.querySelector('.assistant-more');
  const picker = root.querySelector('.assistant-language-picker');
  const languageButton = root.querySelector('.assistant-language');
  const askButton = root.querySelector('.assistant-ask');
  const subtitle = root.querySelector('.assistant-subtitle');
  let language = null;
  const shortcutNames = {
    'Book OT': 'Tempah OT', 'Find patient': 'Cari pesakit', 'Find available slot': 'Cari slot kosong', 'Print OT List': 'Cetak OT List',
    'Reschedule OT': 'Tukar tarikh OT', 'Postpone OT': 'Tangguh OT', 'Fast Track OT': 'Percepat OT', 'Reassign Slot': 'Susun slot OT',
    'Postponed Management': 'Sejarah penangguhan', 'Manage requests': 'Urus permintaan'
  };
  function showShortcuts(show) {
    shortcuts.hidden = !language || !show;
    intro.hidden = !language || !show;
    more.hidden = !language || show;
  }
  function selectLanguage(value) {
    language = value;
    const malay = value === 'ms';
    picker.hidden = !!value;
    languageButton.hidden = !value;
    languageButton.textContent = malay ? 'BM' : 'EN';
    languageButton.setAttribute('aria-label', malay ? 'Tukar bahasa' : 'Change language');
    subtitle.textContent = malay ? 'Webmaster · Panduan sistem' : 'Webmaster · System guide';
    panel.lang = value || 'en';
    form.hidden = !value;
    input.placeholder = malay ? 'Macam mana nak booking OT?' : 'How to book OT?';
    input.setAttribute('aria-label', malay ? 'Tanya ORL Assistant' : 'Ask ORL Assistant');
    askButton.textContent = malay ? 'Tanya' : 'Ask';
    intro.textContent = malay ? 'Tanya tentang ORL OMS atau pilih pintasan.' : 'Ask about ORL OMS or choose a shortcut.';
    more.textContent = malay ? 'Lihat pintasan' : 'Show shortcuts';
    for (const button of shortcuts.querySelectorAll('button')) {
      button.textContent = malay ? shortcutNames[button.dataset.topic] : button.dataset.topic;
    }
    answer.textContent = '';
    input.value = '';
    showShortcuts(true);
    body.scrollTop = 0;
  }
  more.onclick = () => showShortcuts(true);
  let session = null;
  let signingOut = false;

  function allowed() {
    return !signingOut && !!token && user?.role === 'WEBMASTER' && !user.must_change_password && !app.hidden && !window.orlMaintenance?.blocked();
  }
  function close() {
    panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
  }
  function reset() {
    close();
    input.value = '';
    answer.textContent = '';
    showShortcuts(true);
  }
  function sync() {
    const active = allowed();
    if (!active || session !== token) { reset(); selectLanguage(null); }
    session = active ? token : null;
    root.hidden = !active || !document.getElementById('modal').hidden;
    if (root.hidden) close();
  }
  function respond(topic) {
    if (!allowed()) return sync();
    if (!language) return;
    const malay = language === 'ms';
    answer.textContent = '';
    const message = document.createElement('p');
    message.textContent = topic ? topic[language] : malay ? 'Saya boleh bantu dengan fungsi ORL OMS. Cuba tanya tentang booking, carian pesakit, slot kosong atau OT List, atau tekan Lihat pintasan.' : 'I can help with ORL OMS features. Ask about booking, patient search, available slots or OT List, or select Show shortcuts.';
    answer.append(message);
    showShortcuts(false);
    body.scrollTop = 0;
    if (!topic) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = (malay ? topic.action.replace(/^Open /, 'Buka ').replace(/^Find nearest slot$/, 'Cari slot terdekat') : topic.action) + ' →';
    button.addEventListener('click', () => {
      if (!allowed() || !document.getElementById('modal').hidden) return sync();
      reset();
      if (topic.run) topic.run();
      else go(topic.page);
    });
    answer.append(button);
  }
  const shortcutLabels = ['Book OT', 'Find patient', 'Find available slot', 'Print OT List', 'Reschedule OT', 'Postpone OT', 'Fast Track OT', 'Reassign Slot', 'Postponed Management', 'Manage requests'];
  for (const label of shortcutLabels) {
    const topic = topics.find(item => item.label === label);
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.topic = topic.label;
    button.textContent = topic.label;
    button.onclick = () => respond(topic);
    root.querySelector('.assistant-shortcuts').append(button);
  }
  picker.querySelectorAll('[data-language]').forEach(button => {
    button.onclick = () => { if (allowed()) selectLanguage(button.dataset.language); };
  });
  languageButton.onclick = () => { if (allowed()) selectLanguage(null); };
  launcher.onclick = () => {
    if (!allowed()) return sync();
    panel.hidden = !panel.hidden;
    launcher.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) body.scrollTop = 0;
  };
  root.querySelector('.assistant-close').onclick = () => { close(); launcher.focus(); };
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') { close(); launcher.focus(); } });
  function ask(event) {
    event.preventDefault();
    if (!allowed()) return sync();
    const question = input.value.trim();
    if (!question) return;
    input.blur();
    respond(topics.find(topic => topic.match.test(question)));
    input.value = '';
  }
  form.onsubmit = ask;
  root.querySelector('.assistant-ask').onclick = ask;
  input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) ask(event); });
  const observer = new MutationObserver(sync);
  observer.observe(app, { attributes: true, attributeFilter: ['hidden'] });
  observer.observe(document.getElementById('role'), { childList: true, subtree: true });
  observer.observe(document.getElementById('modal'), { attributes: true, attributeFilter: ['hidden'] });
  document.getElementById('logout').addEventListener('click', () => { signingOut = true; sync(); }, true);
  sync();
})();
