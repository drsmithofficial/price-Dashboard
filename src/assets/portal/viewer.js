'use strict';

// Keep the PIN out of the URL, browser history and persistent storage.
document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.id !== 'unlock') return;
  event.preventDefault();
  const button = form.querySelector('button');
  if (button.disabled) return;
  button.disabled = true;
  const body = new URLSearchParams(new FormData(form));
  form.reset();
  try {
    const response = await fetch(location.pathname, { method: 'POST', credentials: 'omit', cache: 'no-store', body });
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (!page.querySelector('main')) throw Error();
    document.body.replaceChildren(...page.body.childNodes);
    document.title = page.title;
    document.querySelector('#unlock input')?.focus();
    checkExpiry();
  } catch {
    button.disabled = false;
    const error = document.querySelector('.lock p');
    error.setAttribute('role', 'alert');
    error.textContent = 'Unable to open the quotation. Please try again.';
  }
});

let timer;
function checkExpiry() {
  clearTimeout(timer);
  const page = document.querySelector('main[data-expires]');
  if (!page) return;
  const remaining = Number(page.dataset.expires) - Date.now();
  if (remaining > 0) timer = setTimeout(checkExpiry, Math.min(remaining, 3600000));
  else {
    document.body.replaceChildren();
    location.replace(location.pathname);
  }
}
checkExpiry();
document.addEventListener('visibilitychange', checkExpiry);
window.addEventListener('pagehide', () => {
  clearTimeout(timer);
  document.body.replaceChildren();
  document.title = 'Quotation access';
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.replace(location.pathname);
});
