(() => {
  'use strict';
  const topics = [
    { match: /\b(book(?:ing)?|tempah|submit|request baru|new case|daftar kes)\b/i, label: 'Book OT', page: 'submit', action: 'Open Submit Request', en: 'Open Submit Request, enter the patient details, then select Confirm and Choose Slot. Choose an available date and slot and review before submitting.', ms: 'Buka Submit Request, isi maklumat pesakit, kemudian tekan Confirm and Choose Slot. Pilih tarikh dan slot kosong sebelum hantar.' },
    { match: /\b(patient|pesakit|mrn|as no|cari pt|find pt)\b/i, label: 'Find patient', action: 'Open Quick Patient Search', run: () => openQuickPatientSearch(), en: 'Use Quick Patient Search to find a patient by name, MRN or IC. Select View OT to open the assigned OT date.', ms: 'Guna Quick Patient Search untuk cari pesakit melalui nama, MRN atau IC. Tekan View OT untuk buka tarikh OT.' },
    { match: /\b(nearest|available|availability|kosong|terdekat|vacant)\b/i, label: 'Find available slot', action: 'Find nearest slot', run: () => { go('schedule'); const button = document.getElementById('nearestAvailableBtn'); if (button) button.click(); }, en: 'Nearest Available Slot searches the current and future OT dates for an available slot.', ms: 'Nearest Available Slot akan mencari slot kosong pada tarikh OT sekarang dan akan datang.' },
    { match: /\b(ot list|print|cetak|senarai ot)\b/i, label: 'Print OT List', page: 'schedule', action: 'Open OT Schedule', en: 'Open OT Schedule, choose the date, and open OT List. Review the list, complete the theatre details and use Print A4 Landscape.', ms: 'Buka OT Schedule, pilih tarikh dan buka OT List. Semak senarai, lengkapkan maklumat OT dan tekan Print A4 Landscape.' },
    { match: /\b(postpone|postponed|fasttrack|fast track|tunda|tangguh|change ot date|ubah tarikh|tukar tarikh)\b/i, label: 'Change OT date', page: 'schedule', action: 'Open OT Schedule', en: 'Find the scheduled case and select Change OT Date. Choose the new date and slot, enter the reason and review the change.', ms: 'Cari kes dalam OT Schedule dan tekan Change OT Date. Pilih tarikh serta slot baharu, isi sebab dan semak perubahan.' },
    { match: /\b(cancel|cancelled|batal|pembatalan)\b/i, label: 'Cancel management', page: 'deletions', action: 'Open Cancel Management', en: 'Cancel Management shows cancellation requests and history. For a scheduled case, use Cancel in OT Schedule and provide the reason.', ms: 'Cancel Management memaparkan permintaan pembatalan dan sejarah. Untuk kes berjadual, tekan Cancel dalam OT Schedule dan isi sebab.' },
    { match: /\b(approve|confirm|assign|pending|lulus|sahkan|request management)\b/i, label: 'Manage requests', page: 'management', action: 'Open Request Management', en: 'Open Request Management and review pending requests. Assign an OT slot where needed and confirm after reviewing patient information.', ms: 'Buka Request Management dan semak permintaan Pending. Assign OT Slot jika perlu, kemudian sahkan setelah menyemak maklumat kes.' },
    { match: /\b(pin|password|kata laluan|reset|akaun|account|user management)\b/i, label: 'Account and PIN help', page: 'users', action: 'Open User Management', en: 'Staff can request PIN recovery using Forgot PIN on the sign-in page. Review staff recovery requests in User Management. Admin and Webmaster use passwords.', ms: 'Staf boleh mohon reset PIN melalui Forgot PIN di halaman login. Semak permintaan pemulihan di User Management. Admin dan Webmaster menggunakan password.' },
    { match: /\b(backup|restore|duplicate|duplikat|clear management|database|pangkalan data)\b/i, label: 'Database tools', page: 'database', action: 'Open Database Management', en: 'Database Management contains backup, duplicate detection and Clear Management tools. Review records and confirmations before performing any operation.', ms: 'Database Management mempunyai fungsi backup, Duplicate Detector dan Clear Management. Semak rekod dan pengesahan sebelum menjalankan sebarang tindakan.' },
    { match: /\b(audit|history|sejarah|log)\b/i, label: 'Audit Log', page: 'audit', action: 'Open Audit Log', en: 'Open Audit Log to review recorded system actions. Expand Technical details for the original recorded information.', ms: 'Buka Audit Log untuk semak aktiviti sistem. Tekan Technical details untuk melihat butiran asal.' },
    { match: /\b(schedule|jadual|special ot|special day|ot hold|done|reassign)\b/i, label: 'OT Schedule', page: 'schedule', action: 'Open OT Schedule', en: 'Open OT Schedule and select the date. Expand View OT to see the cases and available actions for each slot.', ms: 'Buka OT Schedule dan pilih tarikh. Tekan View OT untuk melihat kes serta tindakan yang tersedia bagi setiap slot.' }
  ];
  const app = document.getElementById('app');
  const root = document.createElement('section');
  root.id = 'orlAssistant';
  root.hidden = true;
  root.innerHTML = `<button type="button" class="assistant-launch" aria-expanded="false" aria-controls="assistantPanel"><span aria-hidden="true">✦</span> ORL Assistant</button>
    <section id="assistantPanel" hidden aria-label="ORL Assistant">
      <div class="assistant-heading"><div><strong>ORL Assistant</strong><small>Webmaster · System guide</small></div><button type="button" class="assistant-close" aria-label="Close assistant">×</button></div>
      <div class="assistant-body"><div class="assistant-answer" role="status" aria-live="polite"></div><p class="assistant-intro">Ask about ORL OMS in English or Bahasa Melayu, or choose a shortcut.</p><div class="assistant-shortcuts"></div><button type="button" class="assistant-more" hidden>Show shortcuts</button></div>
      <form class="assistant-form"><input aria-label="Ask ORL Assistant" placeholder="How to book OT?" autocomplete="off" maxlength="240" required><button type="button" class="assistant-ask">Ask</button></form>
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
  function showShortcuts(show) {
    shortcuts.hidden = !show;
    intro.hidden = !show;
    more.hidden = show;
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
    if (!active || session !== token) reset();
    session = active ? token : null;
    root.hidden = !active || !document.getElementById('modal').hidden;
    if (root.hidden) close();
  }
  function respond(topic, malay) {
    if (!allowed()) return sync();
    answer.textContent = '';
    const message = document.createElement('p');
    message.textContent = topic ? topic[malay ? 'ms' : 'en'] : malay ? 'Saya boleh bantu dengan fungsi ORL OMS. Cuba tanya tentang booking, carian pesakit, slot kosong atau OT List, atau tekan Show shortcuts.' : 'I can help with ORL OMS features. Ask about booking, patient search, available slots or OT List, or select Show shortcuts.';
    answer.append(message);
    showShortcuts(false);
    body.scrollTop = 0;
    if (!topic) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = topic.action + ' →';
    button.addEventListener('click', () => {
      if (!allowed() || !document.getElementById('modal').hidden) return sync();
      reset();
      if (topic.run) topic.run();
      else go(topic.page);
    });
    answer.append(button);
  }
  for (const topic of topics.slice(0, 4).concat(topics[6])) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = topic.label;
    button.onclick = () => respond(topic, false);
    root.querySelector('.assistant-shortcuts').append(button);
  }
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
    const malay = /\b(cara|macam|mcm|mana|nak|nk|boleh|bagaimana|cari|pesakit|slot kosong|tarikh|tukar|batal|cetak|semak|kenapa|buat)\b/i.test(question);
    input.blur();
    const priority = [topics[3], topics[4], topics[5], topics[6], topics[7], topics[8], topics[9], topics[2], topics[0], topics[1], topics[10]];
    respond(priority.find(topic => topic.match.test(question)), malay);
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
