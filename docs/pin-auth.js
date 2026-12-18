function staffPinValid(pin){
  return /^[0-9]{6}$/.test(pin)&&!['123456','654321','012345','987654','112233','121212','123123','111111','000000','222222','333333','444444','555555','666666','777777','888888','999999'].includes(pin);
}
const staffPinRule='Use six digits and avoid common PINs such as 123456 or repeated digits.';

function showStaffPinSetup(){
  const cached=localStorage.getItem('orl_theme_'+user.username.toLowerCase());applyTheme(cached||'OCEAN');
  document.body.classList.add('required-password-change');
  $('#login').hidden=true;$('#app').hidden=false;$('#menu').hidden=true;
  $('#who').textContent=user.display_name;$('#role').textContent=user.role;$('#pageTitle').textContent='Set New PIN';
  $('#content').innerHTML=`<section class="required-password-shell"><div class="card required-password-card"><div class="required-password-icon">🔐</div><h1>Set Your PIN</h1><p>Choose a six-digit PIN before using ORL OT Management System.</p><form id="staffPinSetup"><div class="field"><label>New PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="new-password" required></label></div><div class="field"><label>Confirm PIN<input name="confirmation" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="new-password" required></label></div><p class="muted">${staffPinRule}</p><label class="show-password-option"><input type="checkbox" id="showStaffPin"> Show PIN</label><div class="actions"><button class="primary">Set PIN</button></div><p id="pinSetupMessage" role="status"></p></form></div></section>`;
  const form=$('#staffPinSetup'),owner=token,notice=$('#pinSetupMessage');
  $('#showStaffPin').onchange=e=>[form.elements.pin,form.elements.confirmation].forEach(input=>input.type=e.target.checked?'text':'password');
  form.onsubmit=async event=>{
    event.preventDefault();const button=event.submitter,d=Object.fromEntries(new FormData(form));
    if(!staffPinValid(d.pin)||d.pin!==d.confirmation){notice.textContent='Check both PIN values. '+staffPinRule;return}
    button.disabled=true;
    try{
      await rpc('orl_complete_required_password_change',{p_session_token:owner,p_new_password:d.pin});
      if(owner!==token||!form.isConnected)return;
      sessionStorage.removeItem('orl_session_token');form.parentElement.innerHTML='<h1>PIN Saved</h1><p>Please sign in with your new PIN.</p>';
      setTimeout(()=>location.reload(),1000);
    }catch(e){if(form.isConnected)notice.textContent=e.message}
    finally{button.disabled=false}
  };
}
function configureStaffPinAccount(form){
  const panel=form.closest('.account-panel');
  panel.querySelector('h2').textContent='Change PIN';
  panel.querySelector('p').textContent=staffPinRule;
  form.querySelector('.password-help')?.remove();
  for(const [name,label] of [['current_password','Current PIN / Password'],['new_password','New PIN'],['confirm_password','Confirm New PIN']]){
    const input=form.elements[name];
    input.closest('label').firstChild.textContent=label;
    if(name!=='current_password'){
      input.inputMode='numeric';input.minLength=6;input.maxLength=6;input.pattern='[0-9]{6}';
    }
  }
  form.querySelector('button').textContent='Change PIN';
  const owner=token;
  form.onsubmit=async e=>{
    e.preventDefault();const d=Object.fromEntries(new FormData(form)),button=e.submitter;
    if(!staffPinValid(d.new_password)||d.new_password!==d.confirm_password){toast('Check both PIN values. '+staffPinRule);return}
    button.disabled=true;
    try{
      await rpc('orl_change_own_password',{p_session_token:owner,p_current_password:d.current_password,p_new_password:d.new_password});
      if(owner===token&&form.isConnected){form.reset();toast('PIN changed successfully.')}
    }catch(error){if(owner===token)toast(error.message)}
    finally{button.disabled=false}
  };
}

function openPinRecovery(){
  modal(`<h2>Forgot PIN?</h2><p>Request a PIN reset for your Staff account. An Admin or Webmaster must verify your identity and approve the request.</p><form id="pinRequestForm"><div class="field"><label>Username<input name="username" autocomplete="username" required></label></div><div class="actions"><button class="primary">Request PIN Reset</button></div></form><p id="pinRequestResult" role="status"></p><button type="button" class="secondary" id="havePinCode">I Have a Reset Code</button>`);
  const form=$('#pinRequestForm'),result=$('#pinRequestResult');
  form.elements.username.value=$('#username')?.value||'';
  form.onsubmit=async event=>{
    event.preventDefault();const button=event.submitter,username=form.elements.username.value.trim();
    if(!username||button.disabled)return;
    button.disabled=true;
    try{
      await legacyRpc('orl_request_pin_reset',{p_username:username});
      if(form.isConnected)result.textContent='If the account is eligible, your request has been sent. Ask Admin or Webmaster for your reset code after approval.';
    }catch(e){if(form.isConnected)result.textContent=window.orlUi?.message(e)||e.message}
    finally{button.disabled=false}
  };
  $('#havePinCode').onclick=()=>openPinResetCode(form.elements.username.value.trim());
}
function openPinResetCode(username=''){
  modal(`<h2>Set New PIN</h2><p>Enter the reset code given to you by Admin or Webmaster. It expires after 15 minutes.</p><form id="pinRedeemForm"><div class="grid"><div class="field"><label>Username<input name="username" autocomplete="username" required></label></div><div class="field"><label>Reset Code<input name="code" autocomplete="one-time-code" maxlength="12" required></label></div><div class="field"><label>New PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="new-password" required></label></div><div class="field"><label>Confirm PIN<input name="confirm" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="new-password" required></label></div></div><p class="muted">${staffPinRule}</p><div class="actions"><button class="primary">Reset PIN</button></div><p id="pinRedeemResult" role="status"></p></form>`);
  const form=$('#pinRedeemForm'),result=$('#pinRedeemResult');
  form.elements.username.value=username;
  form.onsubmit=async event=>{
    event.preventDefault();const button=event.submitter,d=Object.fromEntries(new FormData(form));
    if(!staffPinValid(d.pin)||d.pin!==d.confirm){result.textContent='Check your new PIN and confirmation. '+staffPinRule;return}
    button.disabled=true;
    try{
      const ok=await legacyRpc('orl_complete_pin_reset',{p_username:d.username.trim(),p_code:d.code.trim(),p_new_pin:d.pin});
      if(!form.isConnected)return;
      if(ok!==true){result.textContent='Reset failed. The code may be incorrect, expired or locked after too many attempts.';return}
      closeModal();$('#password').value='';$('#loginMessage').textContent='PIN updated. Sign in with your new PIN.';
    }catch(e){if(form.isConnected)result.textContent=window.orlUi?.message(e)||e.message}
    finally{button.disabled=false}
  };
}
async function loadPinResetRequests(){
  const box=$('#pinResetRequests'),owner=token;
  if(!box||!['ADMIN','WEBMASTER'].includes(user?.role))return;
  try{
    const rows=await rpc('orl_pin_reset_list',{p_session_token:owner});
    if(owner!==token||!box.isConnected)return;
    box.innerHTML=rows.length?rows.map(r=>`<div class="duplicate-match"><div><b>${esc(r.display_name)}</b><small>${esc(r.username)} · ${esc(new Date(r.requested_at).toLocaleString())}</small></div><div class="actions"><button class="mini" data-reset="APPROVE">Approve Reset</button><button class="danger mini" data-reset="REJECT">Reject</button></div></div>`).join(''):'<p class="muted">No pending PIN reset requests.</p>';
    box.querySelectorAll('.duplicate-match').forEach((row,i)=>row.querySelectorAll('[data-reset]').forEach(button=>button.onclick=()=>reviewPinReset(rows[i],button.dataset.reset)));
  }catch(e){if(owner===token&&box.isConnected)box.textContent=e.message}
}
async function reviewPinReset(row,action){
  const owner=token;
  if(!['ADMIN','WEBMASTER'].includes(user?.role))return;
  if(!confirm(action==='APPROVE'?'Verify the identity of '+row.display_name+' before approving this PIN reset. Continue?':'Reject this PIN reset request?'))return;
  try{
    const result=await rpc('orl_review_pin_reset',{p_session_token:owner,p_id:row.id,p_action:action});
    if(owner!==token)return;
    if(result?.action!==action)throw Error('Decision could not be confirmed. Refresh the request list.');
    if(action==='APPROVE'){
      modal(`<h2>PIN Reset Approved</h2><p>Give this one-time code directly to ${esc(row.display_name)} after verifying their identity. It expires in 15 minutes.</p><div class="card"><strong class="pin-reset-code">${esc(result.code)}</strong></div><div class="actions"><button type="button" class="secondary" onclick="closeModal()">Close</button></div>`);
    }else toast('PIN reset request rejected.');
    await loadPinResetRequests();refreshNotifications();
  }catch(e){if(owner===token)toast(e.message)}
}
