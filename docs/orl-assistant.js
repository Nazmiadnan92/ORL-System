(() => {
  'use strict';
  const topics = [
    { match: /\b(external hospital|external patient|referral hospital|hospital luar|pesakit luar|tiada mrn|no mrn|without mrn)\b/i, label: 'Book external hospital patient', action: 'Open Submit Request', page: 'submit', en: ['Open **Submit Request** or a slot in **OT Schedule**.', 'Select **External Hospital** under Patient Source.', 'Enter the referring hospital and the IC / Passport or external MRN.', 'Leave the HSB MRN empty if one has not been issued.', 'Complete the patient details and submit for a slot.'], ms: ['Buka **Submit Request** atau slot di **OT Schedule**.', 'Pilih **External Hospital** pada Patient Source.', 'Masukkan hospital asal dan IC / Pasport atau MRN hospital asal.', 'Kosongkan MRN HSB jika belum didaftarkan.', 'Lengkapkan butiran pesakit dan hantar permintaan.'] },
    { match: /\b(undo done|unmark done|reverse done|batal done|tarik balik done)\b/i, label: 'Undo Done', page: 'schedule', action: 'Open OT Schedule', roles: ['WEBMASTER'], en: ['Open the completed case in **OT Schedule**.', 'Select **Undo Done**.', 'Enter the reason and your current website password.', 'Confirm the correction. The original Done entry stays in Audit Log.'], ms: ['Buka kes Done dalam **OT Schedule**.', 'Tekan **Undo Done**.', 'Isi sebab dan password website semasa.', 'Sahkan pembetulan. Rekod Done asal kekal di Audit Log.'] },
    { match: /\b(clear (?:slot|management|case)|restore cleared|pulihkan clear)\b/i, label: 'Clear Management', page: 'database', action: 'Open Database Management', roles: ['WEBMASTER'], en: ['Open **Database Management**.', 'Select **Clear Management**.', 'Review the cleared record.', 'Use **Restore** if eligible and confirm the record to restore.'], ms: ['Buka **Database Management**.', 'Pilih **Clear Management**.', 'Semak rekod yang telah di-clear.', 'Tekan **Restore** jika layak dan sahkan rekod yang dipulihkan.'] },
    { match: /\b(mark (?:as )?done|mark operation as done|tanda (?:done|selesai))\b/i, label: 'Mark as Done', roles:['ADMIN','WEBMASTER'], page:'schedule', action:'Open OT Schedule', en:['Open the confirmed case for today or a past date in **OT Schedule**.', 'Select **Mark as Done** after the operation is completed.', 'Review the case and confirm.'], ms:['Buka kes Confirmed untuk hari ini atau tarikh lampau dalam **OT Schedule**.', 'Tekan **Mark as Done** selepas pembedahan selesai.', 'Semak kes dan sahkan.']},
    { match: /\b(ot hold|hold case|remove hold|tahan kes)\b/i, label:'OT Hold', roles:['ADMIN','WEBMASTER'], page:'schedule', action:'Open OT Schedule', en:['Find the patient in **OT Schedule**.', 'Select **OT Hold** and enter the reason.', 'Confirm. The case keeps its slot and is excluded from the OT List until the hold is removed or rescheduled.', 'Use **Remove OT Hold** when appropriate.'], ms:['Cari pesakit dalam **OT Schedule**.', 'Tekan **OT Hold** dan isi sebab.', 'Sahkan. Slot kekal ditempah dan kes dikecualikan daripada OT List sehingga hold dibuang atau tarikh diubah.', 'Tekan **Remove OT Hold** apabila sesuai.']},
    { match: /\b(correct ot date|correct historical date|betulkan tarikh)\b/i, label:'Correct OT Date', roles:['ADMIN','WEBMASTER'], page:'schedule', action:'Open OT Schedule', en:['Find the eligible confirmed or completed case in **View OT**.', 'Select **Correct OT Date** for a historical correction.', 'Review the destination, enter the correction reason and follow the confirmation steps.'], ms:['Cari kes Confirmed atau Done yang layak melalui **View OT**.', 'Tekan **Correct OT Date** untuk pembetulan rekod lampau.', 'Semak destinasi, isi sebab pembetulan dan ikut langkah pengesahan.']},
    { match: /\b(user management|manage users|urus akaun staf|urus pengguna)\b/i, label: 'User Management', roles: ['ADMIN','WEBMASTER'], page: 'users', action: 'Open User Management', en: ['Open **User Management**.', 'Find the account or the pending Staff PIN reset request.', 'Review the identity and use the allowed account action.'], ms: ['Buka **User Management**.', 'Cari akaun atau permintaan reset PIN staf.', 'Semak identiti dan gunakan tindakan yang dibenarkan.'] },
    { match: /\b(postpone(?:d)? (?:management|history|cases|list|patients)|postponed management|sejarah (?:postpone|penangguhan)|senarai kes (?:postpone|tertangguh))\b/i, label: 'Postponed Management', roles: ['ADMIN','WEBMASTER'], page: 'postponed', action: 'Open Postponed Management', en: ["Open **Postponed Management**.","Select **Postpone History**.","Find the patient and check the current OT slot and history.","Select **OT Hold** to view cases on hold."], ms: ["Buka **Postponed Management**.","Pilih **Postpone History**.","Cari pesakit dan semak slot OT semasa serta sejarah.","Pilih **OT Hold** untuk lihat kes yang ditahan."] },
    { match: /\b(postpon(?:e|ed|ing|ement)|move later|tunda|tangguh|penangguhan|tarikh (?:kemudian|lebih lewat))\b/i, label: 'Postpone OT', page: 'schedule', action: 'Open OT Schedule', en: ["Find the patient in **OT Schedule**.","Select **Change OT Date**.","Select **Move Later (Postpone)**.","Enter the **Postpone Reason**.","Choose a later date and an available slot.","Confirm. Check **Postponed Management** for the history."], ms: ["Cari pesakit dalam **OT Schedule**.","Tekan **Change OT Date**.","Pilih **Move Later (Postpone)**.","Isi **Postpone Reason**.","Pilih tarikh kemudian dan slot kosong.","Sahkan. Semak sejarah di **Postponed Management**."] },
    { match: /\b(fast[ -]?track|move earlier|earlier (?:date|slot)|tarikh (?:awal|lebih awal|lebih cepat)|percepat|awalkan)\b/i, label: 'Fast Track OT', page: 'schedule', action: 'Open OT Schedule', en: ["Find the patient in **OT Schedule**.","Select **Change OT Date**.","Select **Move Earlier (Fast Track)**.","Enter the **Fast Track Reason**.","Choose an earlier date and an available slot.","Confirm the change."], ms: ["Cari pesakit dalam **OT Schedule**.","Tekan **Change OT Date**.","Pilih **Move Earlier (Fast Track)**.","Isi **Fast Track Reason**.","Pilih tarikh lebih awal dan slot kosong.","Sahkan perubahan."] },
    { match: /\b(reassign(?:ed|ment|ing)?|swap|susun slot|tukar (?:nombor|kedudukan) slot)\b/i, label: 'Reassign Slot', roles: ['ADMIN','WEBMASTER'], page: 'schedule', action: 'Open OT Schedule', en: ["Find the patient in **OT Schedule**.","Select **Reassign**.","Choose an eligible Main or Special slot on the same day.","If occupied, both patients swap positions.","Confirm your selection."], ms: ["Cari pesakit dalam **OT Schedule**.","Tekan **Reassign**.","Pilih slot Main atau Special yang layak pada hari yang sama.","Jika slot berisi, kedua-dua pesakit bertukar kedudukan.","Sahkan pilihan."] },
    { match: /\b(reschedul(?:e|ed|ing)|request move|change ot date|change (?:the )?(?:ot )?slot date|ubah tarikh|tukar tarikh|ubah date|tukar date|change date|move (?:ot|case|patient) to)\b/i, label: 'Reschedule OT', page: 'schedule', action: 'Open OT Schedule', en: ["Open **OT Schedule**.","Find the patient.","Select **Change OT Date**.","Choose the direction:\n**Move Later (Postpone)** – later date\n**Move Earlier (Fast Track)** – earlier date","Enter the reason and choose an available slot.","Confirm the change."], ms: ["Buka **OT Schedule**.","Cari pesakit.","Tekan **Change OT Date**.","Pilih tindakan:\n**Move Later (Postpone)** – tarikh kemudian\n**Move Earlier (Fast Track)** – tarikh lebih awal","Isi sebab dan pilih slot kosong.","Sahkan perubahan."] },
    { match: /\b(ot list|print|cetak|senarai ot)\b/i, label: 'Print OT List', roles: ['ADMIN','WEBMASTER'], page: 'schedule', action: 'Open OT Schedule', en: ["Open **OT Schedule** and choose the date.","Select **Open OT List**.","Review the cases and complete the theatre details.","Select **Print A4 Landscape**."], ms: ["Buka **OT Schedule** dan pilih tarikh.","Tekan **Open OT List**.","Semak kes dan lengkapkan maklumat OT.","Tekan **Print A4 Landscape**."] },
    { match: /\b(cancel management|cancellation history|sejarah pembatalan)\b/i, label:'Cancellation history', roles:['ADMIN','WEBMASTER'], page:'deletions', action:'Open Cancel Management', en:['Open **Cancel Management**.', 'Review cancellation requests and retained cancellation records.'], ms:['Buka **Cancel Management**.', 'Semak permintaan pembatalan dan rekod pembatalan yang disimpan.']},
    { match: /\b(cancel|cancelled|cancellation|batal|pembatalan)\b/i, label: 'Cancel management', page: 'schedule', action: 'Open OT Schedule', en: ["Find the case in **OT Schedule**.","Select **View OT**, then **Cancel** and enter the reason.","Review and confirm.","Open **Cancel Management** to see the cancellation history."], ms: ["Cari kes dalam **OT Schedule**.","Tekan **View OT**, kemudian **Cancel** dan isi sebab.","Semak dan sahkan.","Buka **Cancel Management** untuk lihat sejarah pembatalan."] },
    { match: /\b(edit|update|kemas kini|kemaskini|ubah maklumat|ubah detail|edit detail|tukar diagnosis|tukar prosedur)\b/i, label:'Edit patient details', page:'schedule', action:'Open OT Schedule', en:['Find the case in **OT Schedule**.', 'Select **View OT**, then **Edit**.', 'Update the permitted details and select **Save**.'], ms:['Cari kes dalam **OT Schedule**.', 'Tekan **View OT**, kemudian **Edit**.', 'Ubah maklumat yang dibenarkan dan tekan **Save**.']},
    { match: /\b(request slot[ -]?in|slot[ -]?in|request ot date|request date|mohon tarikh ot|mohon tarikh|request tarikh|main (?:slot[s]? )?(?:full|penuh)|(?:all )?main slots? (?:are )?full|slot main penuh|special (?:slot[s]? )?(?:available|kosong))\b/i, label:'Request Slot In', page:'management', action:'Open Request Management', en:['Staff can use **Request Slot In** when all Main slots are full but a Special slot is available.', 'Open **Request Management** and review the Pending request marked Not assigned.', 'Select **Assign OT Slot**.', 'Review the requested date and choose an available Main or Special slot, or another suitable date.', 'Confirm the assignment and approval.'], ms:['Staf boleh guna **Request Slot In** apabila semua slot Main penuh tetapi masih ada slot Special kosong.', 'Buka **Request Management** dan semak permintaan Pending yang ditanda Not assigned.', 'Tekan **Assign OT Slot**.', 'Semak tarikh dimohon dan pilih slot Main atau Special yang kosong, atau tarikh lain yang sesuai.', 'Sahkan penempatan slot dan kelulusan.']},
    { match: /\b(book (?:a |an )?(?:specific )?date|tempah tarikh|book from ot schedule|booking dari ot schedule)\b/i, label:'Book from OT Schedule', page:'schedule', action:'Open OT Schedule', en:['Open **OT Schedule** and choose a date.', 'Select an available slot or **Request OT Slot**.', 'Complete the patient details and select **Submit Request for This Slot**.'], ms:['Buka **OT Schedule** dan pilih tarikh.', 'Pilih slot kosong atau tekan **Request OT Slot**.', 'Isi maklumat pesakit dan tekan **Submit Request for This Slot**.']},
    { match: /\b(my requests?|permintaan saya|request saya|tempahan saya|rekod tempahan sendiri|rekod sendiri)\b/i, label: 'My Requests', page: 'requests', action: 'Open My Requests', en: ['Open **My Requests** to view bookings you created.', 'Review your booking records, status and OT slot.', 'For scheduled patient actions, open **OT Schedule → View OT**.'], ms: ['Buka **My Requests** untuk melihat rekod yang anda sendiri tempah.', 'Semak rekod tempahan, status dan slot OT.', 'Untuk tindakan terhadap kes berjadual, buka **OT Schedule → View OT**.'] },
    { match: /\b(request status|status permintaan|check (?:ot|patient|case) status|semak status|status (?:pt|pesakit|kes))\b/i, label:'Check patient status', action:'Open Quick Patient Search', run:()=>openQuickPatientSearch(), en:['Open **Quick Patient Search**.', 'Search using the patient name, MRN or IC.', 'Review the status and assigned OT slot.', 'Select **View OT** when a slot is assigned.'], ms:['Buka **Quick Patient Search**.', 'Cari menggunakan nama pesakit, MRN atau IC.', 'Semak status dan slot OT.', 'Tekan **View OT** jika slot sudah ditetapkan.']},
    { match: /\b(approve|confirm|assign|pending|lulus|sahkan|request management)\b/i, label: 'Manage requests', roles: ['ADMIN','WEBMASTER'], page: 'management', action: 'Open Request Management', en: ["Open **Request Management**.","Select Pending requests.","Review the patient details.","Use **Assign OT Slot** if needed.","Select **Confirm** after reviewing."], ms: ["Buka **Request Management**.","Pilih permintaan Pending.","Semak maklumat pesakit.","Tekan **Assign OT Slot** jika perlu.","Tekan **Confirm** selepas semakan."] },
    { match: /\b(pin|password|kata laluan|reset|akaun|account|user management)\b/i, label: 'Account and PIN help', page: 'users', action: 'Open User Management', en: ["Staff selects **Forgot PIN?** at sign-in.","Open **User Management**.","Review and approve the PIN recovery request.","Staff can set a new PIN using the approved recovery process."], ms: ["Staf tekan **Forgot PIN?** di halaman log masuk.","Buka **User Management**.","Semak dan luluskan permintaan reset PIN.","Staf boleh tetapkan PIN baharu melalui proses pemulihan yang diluluskan."] },
    { match: /\b(backup|restore|duplicate|duplikat|clear management|database|pangkalan data)\b/i, label: 'Database tools', roles: ['WEBMASTER'], page: 'database', action: 'Open Database Management', en: ["Open **Database Management**.","Choose the required tool: Backup, Duplicate Detector or Clear Management.","Review the records and confirmation before proceeding."], ms: ["Buka **Database Management**.","Pilih fungsi diperlukan: Backup, Duplicate Detector atau Clear Management.","Semak rekod dan pengesahan sebelum meneruskan."] },
    { match: /\b(audit|history|sejarah|log)\b/i, label: 'Audit Log', roles: ['ADMIN','WEBMASTER'], page: 'audit', action: 'Open Audit Log', en: ["Open **Audit Log**.","Review the recorded system actions.","Expand **Technical details** for the original information."], ms: ["Buka **Audit Log**.","Semak aktiviti sistem yang direkodkan.","Tekan **Technical details** untuk melihat butiran asal."] },
    { match: /\b(nearest|available|availability|kosong|terdekat|vacant)\b/i, label: 'Find available slot', action: 'Find nearest slot', run: () => { go('schedule'); const button = document.getElementById('nearestAvailableBtn'); if (button) button.click(); }, en: ["Open **OT Schedule**.","Select **Nearest Available Slot**.","Review the available date and slot."], ms: ["Buka **OT Schedule**.","Tekan **Nearest Available Slot**.","Semak tarikh dan slot kosong."] },
    { match: /\b(book(?:ing)?|tempah|submit|request baru|new case|daftar kes)\b/i, label: 'Book OT', page: 'submit', action: 'Open Submit Request', en: ["Open **Submit Request**.","Enter patient details.","Select **Confirm and Choose Slot**.","Choose an available date and slot.","Review and submit."], ms: ["Buka **Submit Request**.","Isi maklumat pesakit.","Tekan **Confirm and Choose Slot**.","Pilih tarikh dan slot kosong.","Semak dan hantar."] },
    { match: /\b(patient|pesakit|mrn|as no|cari pt|find pt)\b/i, label: 'Find patient', action: 'Open Quick Patient Search', run: () => openQuickPatientSearch(), en: ["Open **Quick Patient Search**.","Enter the name, MRN or IC and select **Search**.","Select **View OT** to see the assigned slot."], ms: ["Buka **Quick Patient Search**.","Masukkan nama, MRN atau IC dan tekan **Search**.","Tekan **View OT** untuk lihat slot yang ditetapkan."] },
    { match: /\b(schedule|jadual|special ot|special day|ot hold|done|reassign)\b/i, label: 'OT Schedule', page: 'schedule', action: 'Open OT Schedule', en: ["Open **OT Schedule**.","Choose the year, month and date.","Select **View OT** to see cases and slot actions."], ms: ["Buka **OT Schedule**.","Pilih tahun, bulan dan tarikh.","Tekan **View OT** untuk lihat kes dan tindakan slot."] }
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
    'Postponed Management': 'Sejarah penangguhan', 'Manage requests': 'Urus permintaan',
    'Cancel management': 'Urus pembatalan', 'Account and PIN help': 'Bantuan akaun dan PIN',
    'Database tools': 'Pengurusan database', 'Audit Log': 'Log audit', 'OT Schedule': 'Jadual OT',
    'My Requests': 'Rekod tempahan saya', 'Clear Management': 'Clear Management', 'Undo Done': 'Batal status Done',
    'Request cancellation': 'Mohon pembatalan', 'My PIN': 'PIN saya', 'User Management': 'Urus pengguna',
    'Mark as Done': 'Tanda selesai', 'OT Hold': 'OT Hold', 'Correct OT Date': 'Betulkan tarikh OT',
    'Edit patient details':'Edit maklumat pesakit', 'Book from OT Schedule':'Tempah melalui OT Schedule', 'Check patient status':'Semak status pesakit', 'Cancellation history':'Sejarah pembatalan', 'Request Slot In':'Mohon tarikh OT (Request Slot In)'
  };
  function staffMove(directionEn, directionMs) {
    return {
      page: 'schedule', action: 'Open OT Schedule',
      en: ['Open **OT Schedule** and find the patient (including cases booked by other Staff).', 'Select **View OT** and then **Change OT Date**.', directionEn, 'Enter the reason and choose an available Main slot.', 'Submit. The new slot requires Admin or Webmaster approval.', 'For another Staff member’s case, patient details stay unchanged.'],
      ms: ['Buka **OT Schedule** dan cari pesakit (termasuk kes yang ditempah oleh staf lain).', 'Tekan **View OT**, kemudian **Change OT Date**.', directionMs, 'Isi sebab dan pilih slot Main yang kosong.', 'Hantar. Slot baharu memerlukan kelulusan Admin atau Webmaster.', 'Untuk kes staf lain, maklumat pesakit kekal.']
    };
  }
  const staffGuides = {
    'Request Slot In': {page:'schedule', action:'Open OT Schedule', en:['Open **OT Schedule** and choose an active, upcoming OT date.', 'If all Main slots are full but a Special slot is available, select **Request Slot In**.', 'Fill in the patient details and select **Submit Slot In Request**.', 'Your request has a preferred OT date and no reserved slot.', 'Wait for Admin or Webmaster to assign an available slot. They may choose another suitable date.'], ms:['Buka **OT Schedule** dan pilih tarikh OT aktif yang belum berlalu.', 'Jika semua slot Main penuh tetapi masih ada slot Special kosong, tekan **Request Slot In**.', 'Isi maklumat pesakit dan tekan **Submit Slot In Request**.', 'Permintaan mengandungi tarikh pilihan dan belum menempah sebarang slot.', 'Tunggu Admin atau Webmaster menetapkan slot kosong. Mereka boleh memilih tarikh lain yang sesuai.']},
    'Edit patient details': {en:['Find your case in **OT Schedule**.', 'Select **View OT**, then **Edit**.', 'Edit the procedure, diagnosis or Cancer case flag on your own case, where permitted.', 'Select **Save**. For other changes, contact Admin or Webmaster.'], ms:['Cari kes anda dalam **OT Schedule**.', 'Tekan **View OT**, kemudian **Edit**.', 'Ubah prosedur, diagnosis atau tanda Cancer bagi kes sendiri yang dibenarkan.', 'Tekan **Save**. Untuk perubahan lain, hubungi Admin atau Webmaster.']},
    'Book from OT Schedule': {en:['Open **OT Schedule** and choose a date.', 'Choose an available Main slot or **Request OT Slot**.', 'If the Main slots are full and Special is available, select **Request Slot In** when offered.', 'Enter patient details and submit for approval.'], ms:['Buka **OT Schedule** dan pilih tarikh.', 'Pilih slot Main kosong atau tekan **Request OT Slot**.', 'Jika Main penuh dan Special masih kosong, pilih **Request Slot In** apabila tersedia.', 'Isi maklumat pesakit dan hantar untuk kelulusan.']},
    'Find available slot': {en:['Open **OT Schedule**.', 'Select **Nearest Available Slot**.', 'Review the available Main slot.'], ms:['Buka **OT Schedule**.', 'Tekan **Nearest Available Slot**.', 'Semak slot Main yang kosong.']},
    'Reschedule OT': staffMove('Choose **Move Later (Postpone)** for a later date or **Move Earlier (Fast Track)** for an earlier date.', 'Pilih **Move Later (Postpone)** untuk tarikh kemudian atau **Move Earlier (Fast Track)** untuk tarikh lebih awal.'),
    'Postpone OT': staffMove('Choose **Move Later (Postpone)** and a later date.', 'Pilih **Move Later (Postpone)** dan tarikh kemudian.'),
    'Fast Track OT': staffMove('Choose **Move Earlier (Fast Track)** and an earlier date.', 'Pilih **Move Earlier (Fast Track)** dan tarikh lebih awal.'),
    'Book OT': {
      en: ['Open **Submit Request** and enter patient details.', 'Select **Confirm and Choose Slot**.', 'Choose an available Main slot. If Main slots are full but a Special slot is available, use **Request Slot In** when offered.', 'Submit and wait for Admin or Webmaster approval.'],
      ms: ['Buka **Submit Request** dan isi maklumat pesakit.', 'Tekan **Confirm and Choose Slot**.', 'Pilih slot Main yang kosong. Jika Main penuh tetapi Special masih kosong, gunakan **Request Slot In** apabila tersedia.', 'Hantar dan tunggu kelulusan Admin atau Webmaster.']
    },
    'Cancel management': {label:'Request cancellation', page:'schedule', action:'Open OT Schedule', en:['Find the case in **OT Schedule**.', 'Select **View OT**, then **Request Cancel** and enter the reason.', 'Submit the request. The slot stays booked until Admin or Webmaster approves cancellation.'], ms:['Cari kes dalam **OT Schedule**.', 'Tekan **View OT**, kemudian **Request Cancel** dan isi sebab.', 'Hantar permintaan. Slot kekal ditempah sehingga Admin atau Webmaster meluluskan pembatalan.']},
    'Account and PIN help': {label:'My PIN', page:'account', action:'Open Account Settings', en:['To change a known PIN, open **Account Settings** and select **Change PIN**.', 'If you forgot your PIN, select **Forgot PIN?** on the sign-in page.', 'Enter your username and select **Request PIN Reset**. Keep this tab open.', 'After Admin or Webmaster approves, set a new six-digit PIN in this tab and sign in again.'], ms:['Untuk tukar PIN, buka **Account Settings** dan tekan **Change PIN**.', 'Jika terlupa PIN, tekan **Forgot PIN?** di halaman log masuk.', 'Masukkan username dan tekan **Request PIN Reset**. Biarkan tab ini terbuka.', 'Selepas Admin atau Webmaster luluskan, tetapkan PIN baharu enam angka dalam tab ini dan log masuk semula.']}
  };
  function topicForRole(topic) {
    if (!topic || (topic.roles && !topic.roles.includes(user?.role))) return null;
    return user?.role === 'STAFF' && staffGuides[topic.label] ? {...topic,...staffGuides[topic.label]} : topic;
  }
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
    const roleName = {STAFF: 'Staff', ADMIN: 'Admin', WEBMASTER: 'Webmaster'}[user?.role] || '';
    subtitle.textContent = `${roleName} · ${malay ? 'Panduan sistem' : 'System guide'}`;
    panel.lang = value || 'en';
    form.hidden = !value;
    input.placeholder = malay ? 'Macam mana nak booking OT?' : 'How to book OT?';
    input.setAttribute('aria-label', malay ? 'Tanya ORL Assistant' : 'Ask ORL Assistant');
    askButton.textContent = malay ? 'Tanya' : 'Ask';
    intro.textContent = malay ? 'Tanya tentang ORL OMS atau pilih pintasan.' : 'Ask about ORL OMS or choose a shortcut.';
    more.textContent = malay ? 'Lihat pintasan' : 'Show shortcuts';
    for (const button of shortcuts.querySelectorAll('button')) {
      const topic = topicForRole(topics.find(item => item.label === button.dataset.topic));
      button.hidden = !topic;
      if (topic) button.textContent = malay ? shortcutNames[topic.label] : topic.label;
    }
    answer.textContent = '';
    input.value = '';
    showShortcuts(true);
    body.scrollTop = 0;
  }
  more.onclick = () => showShortcuts(true);
  let session = null;
  let sessionRole = null;
  let signingOut = false;

  // Only the closed launcher yields space while the user scrolls the work area.
  let revealTimer;
  function revealLauncher() {
    clearTimeout(revealTimer);
    revealTimer = undefined;
    root.classList.remove('assistant-scrolling');
  }
  document.addEventListener('scroll', event => {
    if (root.hidden || root.classList.contains('assistant-docked') || !panel.hidden || root.contains(document.activeElement)) return;
    if (event.target !== document && !event.target.closest('main')) return;
    if (!revealTimer) root.classList.add('assistant-scrolling');
    clearTimeout(revealTimer);
    revealTimer = setTimeout(revealLauncher, 220);
  }, {capture: true, passive: true});
  root.addEventListener('focusin', revealLauncher);
  function allowed() {
    return !signingOut && !!token && ['STAFF','ADMIN','WEBMASTER'].includes(user?.role) && !user.must_change_password && !app.hidden && !window.orlMaintenance?.blocked();
  }
  function close() {
    revealLauncher();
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
    if (!active || session !== token || sessionRole !== user.role) { reset(); selectLanguage(null); }
    session = active ? token : null;
    sessionRole = active ? user.role : null;
    root.hidden = !active || !document.getElementById('modal').hidden;
    if (root.hidden) close();
  }
  function respond(original) {
    if (!allowed()) return sync();
    if (!language) return;
    const topic = topicForRole(original);
    const malay = language === 'ms';
    answer.textContent = '';
    if (topic) {
      const heading = document.createElement('h3');
      heading.textContent = malay ? shortcutNames[topic.label] : topic.label;
      const list = document.createElement('ol');
      list.className = 'assistant-steps';
      for (const step of topic[language]) {
        const item = document.createElement('li');
        const words = document.createElement('span');
        step.split('**').forEach((part, index) => {
          if (index % 2) {
            const bold = document.createElement('strong');
            bold.textContent = part;
            words.append(bold);
          } else words.append(document.createTextNode(part));
        });
        item.append(words);
        list.append(item);
      }
      answer.append(heading, list);
    } else {
      const message = document.createElement('p');
      message.textContent = original ? (malay ? 'Fungsi ini memerlukan akses role lain. Sila hubungi Admin atau Webmaster.' : 'This feature requires a different role. Please contact Admin or Webmaster.') : malay ? 'Saya boleh bantu dengan fungsi ORL OMS. Cuba tanya tentang booking, carian pesakit, slot kosong atau tekan Lihat pintasan.' : 'I can help with ORL OMS features. Ask about booking, patient search, available slots or select Show shortcuts.';
      answer.append(message);
    }
    showShortcuts(false);
    body.scrollTop = 0;
    if (!topic) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = (malay ? topic.action.replace(/^Open /, 'Buka ').replace(/^Find nearest slot$/, 'Cari slot terdekat') : topic.action) + ' →';
    const responseRole = user.role;
    button.addEventListener('click', () => {
      if (!allowed() || user.role !== responseRole || !topicForRole(original) || !document.getElementById('modal').hidden) return sync();
      reset();
      if (topic.run) {
        if (typeof guardRequestExit !== 'function' || !guardRequestExit(topic.run)) topic.run();
      }
      else go(topic.page);
    });
    answer.append(button);
  }
  const shortcutLabels = ['Book OT', 'Book from OT Schedule', 'Request Slot In', 'Find patient', 'Check patient status', 'Find available slot', 'Print OT List', 'Reschedule OT', 'Postpone OT', 'Fast Track OT', 'Edit patient details', 'Reassign Slot', 'Postponed Management', 'Manage requests', 'Cancel management', 'Cancellation history', 'My Requests', 'OT Schedule', 'OT Hold', 'Mark as Done', 'Correct OT Date', 'Account and PIN help', 'User Management', 'Audit Log', 'Database tools', 'Clear Management', 'Undo Done'];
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
    revealLauncher();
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
  // In request lists the right-hand column is used for actions on every card.
  // Keep the launcher in the filter row, including when scroll has stopped.
  function positionLauncher(){
    const dock=document.getElementById('requestAssistant');
    const host=dock||app;
    if(root.parentElement!==host)host.append(root);
    root.classList.toggle('assistant-docked',!!dock);
    revealLauncher();
  }
  const content=document.getElementById('content');
  if(content){
    new MutationObserver(positionLauncher).observe(content,{childList:true});
    positionLauncher();
  }
  const observer = new MutationObserver(sync);
  observer.observe(app, { attributes: true, attributeFilter: ['hidden'] });
  observer.observe(document.getElementById('role'), { childList: true, subtree: true });
  observer.observe(document.getElementById('modal'), { attributes: true, attributeFilter: ['hidden'] });
  document.getElementById('logout').addEventListener('click', () => { signingOut = true; sync(); }, true);
  sync();
})();
