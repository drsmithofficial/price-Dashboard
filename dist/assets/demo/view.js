import { makeDocument } from './document-template.js';
import { readLink } from './link.js';

const { documentHtml, lock } = makeDocument({
  demo: true,
  logo: '../assets/portal/swm.png',
  getPhoto: (src) => (/^data:image\/(webp|png|jpeg);base64,[a-zA-Z0-9+/=]+$/.test(src) ? src : '')
});
let quote, timer;
function render(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceChildren(...doc.body.childNodes);
  document.title = doc.title;
  document.querySelector('#unlock input')?.focus();
}
function checkExpiry() {
  clearTimeout(timer);
  if (!quote) return false;
  const remaining = quote.expires - Date.now();
  if (!(remaining > 0)) {
    quote = null;
    render(lock('This demo quotation has expired.', false));
    return false;
  }
  timer = setTimeout(checkExpiry, Math.min(3600000, remaining));
  return true;
}
async function display(index = null) {
  if (!checkExpiry()) return;
  const html = await documentHtml(quote, '', index, '', quote.expires);
  if (!checkExpiry()) return;
  render(html);
  if (index !== null) {
    const back = document.createElement('button');
    back.className = 'photo-link';
    back.textContent = '← Back to quotation';
    back.onclick = () => display();
    document.querySelector('main').prepend(back);
  }
}
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const button = form.querySelector('button');
  if (button.disabled) return;
  button.disabled = true;
  const pin = form.elements.pin.value;
  form.reset();
  try {
    const snapshot = await readLink(location.hash.slice(1), pin);
    if (!form.isConnected) return;
    quote = snapshot;
    await display();
  } catch {
    quote = null;
    render(lock('Incorrect PIN or invalid demo link.'));
  }
});
document.addEventListener('click', (e) => {
  const link = e.target.closest('[data-image]');
  if (link) display(Number(link.dataset.image));
});
document.addEventListener('visibilitychange', checkExpiry);
window.addEventListener('pagehide', () => {
  quote = null;
  clearTimeout(timer);
  document.body.replaceChildren();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
window.addEventListener('hashchange', () => location.reload());
