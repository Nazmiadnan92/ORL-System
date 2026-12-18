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
  window.orlUi = { begin, message };
  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-mobile-card-details]');
    const row = button?.closest('.mobile-records tr');
    if (!row) return;
    const expanded = row.classList.toggle('mobile-card-expanded');
    button.setAttribute('aria-expanded', String(expanded));
    button.textContent = expanded ? 'Hide Details' : 'View Details';
  });
})();
