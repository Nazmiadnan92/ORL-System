(() => {
  let pending = 0, timer;
  const indicator = () => document.getElementById('appLoading');
  function begin() {
    pending++;
    if (pending === 1) {
      timer = setTimeout(() => {
        if (pending && indicator()) indicator().hidden = false;
      }, 200);
    }
    let finished = false;
    return () => {
      if (finished) return;
      finished = true;
      if (--pending === 0) {
        clearTimeout(timer);
        if (indicator()) indicator().hidden = true;
      }
    };
  }
  function message(value) {
    const text = String(value?.message ?? value ?? '').trim();
    if (/^(failed to fetch|fetch failed|networkerror when attempting to fetch resource\.?|load failed|network request failed|the internet connection appears to be offline\.?|unable to connect to the orl database\.?)$/i.test(text))
      return 'Connection interrupted. Check your internet connection and check whether the last action was saved before trying again.';
    if (/could not find the function|function .+ does not exist|schema cache|workflow package \d+ must be installed/i.test(text))
      return 'This part of the system could not load. Refresh the page. If the issue continues, contact Webmaster.';
    if (/^(gateway timeout|service unavailable|bad gateway|request timed out|timeout expired)\.?$/i.test(text))
      return 'The system took too long to respond. Refresh and check the last action before trying again.';
    if (/violates (?:a |the )?(?:unique|foreign key|check|not-null) constraint|relation .+ does not exist|column .+ does not exist/i.test(text))
      return 'The system could not complete this action. Contact Webmaster if the issue continues.';
    return text || 'Something went wrong. Refresh and check the last action before trying again.';
  }
  // Small, local 24px line symbols. No runtime font or network request.
  const paths={
    dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    schedule:'M3 5h18v16H3z M3 10h18 M7 3v4 M17 3v4 M7 14h2 M12 14h2 M7 17h2',
    submit:'M5 3h10l4 4v14H5z M14 3v5h5 M12 11v7 M8.5 14.5h7',
    statistics:'M3 3v18h18 M8 16v-6 M13 16V5 M18 16v-3',
    requests:'M2 5h8l2 3h10v12H2z M2 11h20',
    account:'M14 14a6 6 0 1 0-4-4l-7 7v4h4v-3h3v-2z M16 8h.1',
    management:'M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 12h8 M8 16h5',
    postponed:'M4 5v6h6 M4 11a8 8 0 1 1 2 7 M12 8v5l3 2',
    deletions:'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M10 13l4 5 M14 13l-4 5',
    holidays:'M3 18h18 M6 21h12 M6 15a6 6 0 0 1 12 0 M12 3v3 M3 6l2 2 M21 6l-2 2 M2 13h1 M21 13h1',
    users:'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M3 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2 M17 5a4 4 0 0 1 0 7 M19 15q3 1 3 6',
    audit:'M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h3',
    settings:'M3 7h4m4 0h10 M3 17h10m4 0h4 M7 4h4v6H7z M13 14h4v6h-4z',
    database:'M3 6a9 3 0 1 0 18 0 9 3 0 1 0-18 0v12a9 3 0 0 0 18 0V6 M3 12a9 3 0 0 0 18 0',
    menu:'M3 5h18 M3 12h18 M3 19h18',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
    lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
    unlock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0 M12 14v3',
    tag:'M3 3h9l9 9-9 9-9-9z M8 8h.2',
    check:'M4 12l5 5L20 6',
    move:'M3 12h18 M7 8l-4 4 4 4 M17 8l4 4-4 4',
    remove:'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
    close:'M5 5l14 14 M19 5L5 19',
    edit:'M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4'
  };
  function icon(name){
    return paths[name]?`<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`:'';
  }
  function navigationIcons(){
    for(const button of document.querySelectorAll('#nav [data-page]')){
      if(!button.querySelector('svg'))button.insertAdjacentHTML('afterbegin',icon(button.dataset.page));
    }
  }
  const timers=new WeakMap();
  function highlight(row){
    if(!row)return;
    clearTimeout(timers.get(row));
    row.classList.add('ui-updated');
    timers.set(row,setTimeout(()=>row.classList.remove('ui-updated'),2000));
  }
  function saving(form){
    const button=form.querySelector('button.primary,button[type="submit"]');
    const label=button?.innerHTML;
    const disabled=button?.disabled;
    form.setAttribute('aria-busy','true');
    // Inert keeps protected fields available to FormData while the save is pending.
    const region=form.closest('.dialog')||form.parentElement;
    const progress=document.createElement('p');
    progress.setAttribute('role','status');
    progress.className='ui-save-progress';
    progress.textContent='Saving…';
    region.append(progress);
    const focus=form.contains(document.activeElement)?document.activeElement:null;
    form.inert=true;
    if(button){button.disabled=true;button.textContent='Saving…'}
    return ()=>{
      progress.remove();
      form.inert=false;
      form.removeAttribute('aria-busy');
      if(button){button.disabled=disabled;if(button.textContent==='Saving…')button.innerHTML=label}
      if(focus?.isConnected&&document.activeElement===document.body)focus.focus({preventScroll:true});
    };
  }
  window.orlUi = { begin, message, icon, navigationIcons, highlight, saving };
  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-mobile-card-details]');
    const row = button?.closest('.mobile-records tr');
    if (!row) return;
    const expanded = row.classList.toggle('mobile-card-expanded');
    button.setAttribute('aria-expanded', String(expanded));
    button.textContent = expanded ? 'Hide Details' : 'View Details';
  });
})();
