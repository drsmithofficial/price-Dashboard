'use strict';
// Only the published project uses fictional data. An unavailable local
// service must never silently turn a real employee login into a demo.
const showcase = location.origin === 'https://drsmithofficial.github.io' && location.pathname.startsWith('/price-Dashboard/');
let demo;
const $ = (selector) => document.querySelector(selector);
const main = $('#main'),
  mapCard = $('#map-card'),
  topbar = $('#top');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = (k) => `<svg aria-hidden="true"><use href="../assets/portal/icons.svg#${k}"></use></svg>`;
const btn = (label, action, symbol, cls = 'plain', data = '') =>
  `<button type="button" class="${cls}" data-act="${action}" ${data}>${symbol ? icon(symbol) : ''}${esc(label)}</button>`;
const ib = (label, action, symbol, data = '') => btn('', action, symbol, 'icon', `title="${label}" aria-label="${label}" ${data}`);
const stamp = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const names = new Intl.DisplayNames('en', { type: 'currency' });
const money = (v, c = currency) =>
  v === null
    ? 'Enter price'
    : new Intl.NumberFormat(c === 'INR' ? 'en-IN' : 'en-US', {
        style: 'currency',
        currency: c,
        currencyDisplay: c === 'INR' ? 'symbol' : 'code',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(v);
const panels = { home: ['Dashboard', 'grid'], rates: ['Product rates', 'package'], history: ['Quotations', 'file-text'] };
const categories = {
  'Hospital furniture': 'layers',
  'Electronic equipment': 'monitor',
  'Medical air products': 'wind',
  'Medical equipment': 'activity',
  'Surgical instruments': 'scissors',
  'Surgical disposables': 'box',
  'Hospital linen': 'square'
};
// A fresh document always starts signed out, even in a shared browser.
let sessionKey = '',
  imageKey = '',
  state,
  page = 'home',
  currency = '',
  fx = null,
  category = '',
  search = '',
  view = 'list',
  limit = 40,
  items = [],
  margins = {},
  draft = null;
let idleTimer,
  lastActivity,
  toastTimer,
  draftTimer,
  previousLookup = '',
  priceSeq = 0,
  lookupSeq = 0,
  photoSeq = 0;
let writing = Promise.resolve(),
  needSave = false,
  saving = false;
function toast(text) {
  const t = document.getElementById('toast') || document.createElement('div');
  t.id = 'toast';
  t.setAttribute('role', 'status');
  ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append(t);
  clearTimeout(toastTimer);
  t.textContent = text;
  t.hidden = false;
  toastTimer = setTimeout(() => (t.hidden = true), 3800);
}
async function api(route, data, method) {
  if (showcase) {
    try {
      demo ??= await import('../demo/portal.js');
      return await demo.request(route, data);
    } catch (err) {
      if (err.status === 401 && state?.user) lockScreen();
      throw err;
    }
  }
  const isFile = data instanceof File;
  const body = isFile ? data : JSON.stringify(data);
  const response = await fetch('/api/' + route, {
    method: method || (data === undefined ? 'GET' : 'POST'),
    headers: {
      'X-SWM': '1',
      ...(sessionKey ? { 'X-SWM-Session': sessionKey } : {}),
      ...(isFile ? {} : { 'Content-Type': 'application/json' })
    },
    // Let a pending autosave finish on tab close, within the browser's keepalive limit.
    keepalive: route === 'draft' && new Blob([body]).size < 60000,
    body
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && state?.user) lockScreen();
    throw Object.assign(new Error(result.error || 'The request failed.'), { status: response.status });
  }
  return result;
}
function report(err) {
  if (err.status === 401 && !state?.user) return;
  toast(err.message || 'Request failed. Try again.');
}
const trail = [];
const stepNames = { home: 'dashboard', rates: 'product rates', quote: 'quotation', history: 'quotations' };
function backButton(label) {
  return btn('Back to ' + label, 'back', 'arrow-left', 'step-back');
}
function setDialogBack(d, label, callback) {
  d.querySelector('.dialog-back').innerHTML = backButton(label);
  d.previous = callback || (() => d.close());
}
function dialog(title, html, wide = false) {
  const parent = [...document.querySelectorAll('dialog[open]')].at(-1);
  const d = document.createElement('dialog');
  d.className = wide ? 'wide' : '';
  d.setAttribute('aria-label', title);
  d.stepName = title.startsWith('SWM/') ? 'quotation details' : title === 'Add selling price' ? 'price entry' : title.toLowerCase();
  d.originLabel = parent?.stepName || (state?.user ? stepNames[page] : 'sign in');
  d.innerHTML = `<div class="dialog-head"><div class="dialog-back"></div><h2>${esc(title)}</h2>${ib('Close', 'close', 'x')}</div><div class="dialog-body">${html}</div>`;
  setDialogBack(d, d.originLabel);
  document.body.append(d);
  d.addEventListener('close', () => {
    if (!d.open) d.remove();
  });
  d.showModal();
  return d;
}
function closeAll() {
  document.querySelectorAll('dialog').forEach((d) => d.close());
}
function lockScreen(message = '') {
  sessionKey = imageKey = '';
  closeAll();
  clearTimeout(toastTimer);
  $('#toast')?.remove();
  document.title = 'SWM Rates Portal';
  releaseDraft?.();
  releaseDraft = null;
  trail.length = 0;
  page = 'home';
  $('#steps').hidden = true;
  clearTimeout(idleTimer);
  clearTimeout(draftTimer);
  lookupSeq++;
  priceSeq++;
  clearTimeout(marginTimer);
  pendingMargins = false;
  writing = Promise.resolve();
  state = null;
  items = [];
  currency = '';
  fx = null;
  draft = null;
  margins = {};
  category = '';
  search = '';
  needSave = false;
  previousLookup = '';
  $('#workspace').hidden = true;
  $('#signin').hidden = false;
  topbar.replaceChildren();
  main.replaceChildren();
  $('#login').reset();
  signIn.error(message);
  $('#username').focus();
}
async function signOut() {
  try {
    await flush();
    await api('logout', {});
  } finally {
    lockScreen();
  }
}
function activity() {
  if (!state?.user) return;
  const now = Date.now();
  if (now - lastActivity > 900000) return void signOut().catch(report);
  if (now - lastActivity > 30000) {
    lastActivity = now;
    api('activity', {}).catch(report);
  }
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => signOut().catch(report), 900000);
}
for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel']) document.addEventListener(ev, activity, { passive: true });
$('#login').onsubmit = async (e) => {
  e.preventDefault();
  if (e.target.querySelector('[type=submit]').disabled) return;
  await signIntoPortal('login', Object.fromEntries(new FormData(e.target)));
};
async function signIntoPortal(route, data) {
  // Run the real check immediately, in parallel with the badge animation.
  const checking = signIn.verify();
  let session;
  try {
    const auth = await api(route, data);
    sessionKey = auth.sessionKey;
    imageKey = auth.imageKey;
    session = await api('session');
  } catch (err) {
    sessionKey = imageKey = '';
    await checking;
    return signIn.error(err.status ? err.message : 'Unable to connect. Please try again.');
  }
  await checking;
  if (!session.user) return lockScreen('Unable to complete sign-in. Please try again.');
  await signIn.welcome(session.user.name);
  signIn.enter(() => {
    state = session;
    lastActivity = Date.now();
    activity();
    go('home');
  });
}
function thumbnail(id, alt = '') {
  const src = showcase ? esc(demo.image(id)) : `/api/image?id=${encodeURIComponent(id)}&amp;small&amp;photo=${imageKey}`;
  return `<img ${alt ? 'class="thumb"' : 'loading="lazy"'} src="${src}" alt="${esc(alt)}">`;
}
function renderTop() {
  const { name, position } = state.user;
  topbar.innerHTML = `<button data-act="home" aria-label="SWM Rates Portal" class="brand-btn"><img src="../assets/portal/swm.png" alt="Surgical Wholesale Mart"></button>
 <nav>${Object.entries(panels)
   .map(([k, [label, symbol]]) => btn(label, k, symbol, page === k ? 'selected' : ''))
   .join('')}</nav>
 <div class="account">${draft ? btn(String(draft.items.length), 'quote', 'shopping-bag', 'basket', 'aria-label="Current quotation"') : ''}
 <button data-act="profile" class="user" aria-label="Account menu" aria-expanded="false"><span class="avatar">${esc(
   name
     .split(/\s+/)
     .slice(0, 2)
     .map((n) => n[0])
     .join('')
 )}</span>
 <span class="who">${esc(name)}<small>${esc(position)}</small></span>${icon('chevron-down')}</button>
 <div class="popover" hidden><b>${esc(name)}</b><small>${esc(position)} · ${esc(state.user.role)}</small>
 ${state.user.role !== 'employee' ? btn('Exchange rates', 'fx', 'repeat') + btn('Access requests', 'requests', 'inbox') : ''}
 ${btn('Sign out', 'logout', 'log-out')}</div></div>`;
}
function snapshot() {
  return {
    page,
    label: stepNames[page],
    scroll: window.scrollY,
    category,
    search,
    view,
    limit,
    historyTerm: $('#history-search')?.value || '',
    filterScroll: $('.filters')?.scrollLeft || 0
  };
}
async function showPrevious() {
  const previous = trail.pop();
  if (!previous) return go('home');
  if (['home', 'history'].includes(previous.page) && previous.label !== 'upload results') await closeDraft();
  if (previous.page === 'rates') {
    ({ category, search, view, limit } = previous);
  }
  go(previous.page, { back: true });
  if (previous.page === 'history') {
    const input = $('#history-search');
    input.value = previous.historyTerm;
    input.dispatchEvent(new Event('input'));
  }
  if (previous.page === 'rates') $('.filters').scrollLeft = previous.filterScroll;
  window.scrollTo(0, previous.scroll);
  if (previous.reopen) return previous.reopen();
}
function go(next, { back = false, reset = false, returnStep = null } = {}) {
  if (reset || (next === 'home' && !back)) {
    trail.length = 0;
    if (next !== 'home') trail.push({ page: 'home', label: 'dashboard', scroll: 0 });
  } else if (!back && (next !== page || returnStep)) {
    trail.push({ ...snapshot(), ...returnStep });
    if (trail.length > 24) trail.splice(1, 1);
  }
  closeAll();
  page = next;
  renderTop();
  const bar = $('#steps');
  bar.hidden = !trail.length;
  bar.innerHTML = trail.length ? backButton(trail.at(-1).label) : '';
  mapCard.hidden = true;
  document.title = (panels[page]?.[0] || 'New quotation') + ' · SWM Rates Portal';
  if (next === 'home') home();
  if (next === 'history') historyPage();
  if (next === 'rates') {
    rates();
    refreshShared().catch(report);
  }
  if (next === 'quote') editor();
  window.scrollTo(0, 0);
}
// Request the map only on the first signed-in dashboard visit. Fetch scripts in
// parallel, but execute the library before the regional data that registers with it.
const mapResources = new Map();
function mapResource(path) {
  if (mapResources.has(path)) return mapResources.get(path);
  const css = path.endsWith('.css');
  const element = document.createElement(css ? 'link' : 'script');
  const loaded = new Promise((resolve, reject) => {
    element.onload = () => resolve();
    element.onerror = () => {
      mapResources.delete(path);
      element.remove();
      reject(new Error('Map unavailable. Reopen Dashboard to retry.'));
    };
  });
  mapResources.set(path, loaded);
  if (css) {
    element.rel = 'stylesheet';
    element.href = '../assets/' + path;
    document.head.insertBefore(element, $('#portal-styles'));
  } else {
    element.async = false;
    element.src = '../assets/' + path;
    document.head.append(element);
  }
  return loaded;
}
async function showMap() {
  await Promise.all(
    [
      'css/plugins/jsvectormap.min.css',
      'portal/map.css',
      'js/plugins/popper.min.js',
      'js/plugins/jsvectormap.min.js',
      'js/pages/india-gulf-map.js',
      'js/pages/dashboard-map.js'
    ].map(mapResource)
  );
  if (mapCard.isConnected && !mapCard.hidden) document.dispatchEvent(new Event('swm:map-ready'));
}
function home() {
  const h = new Date().getHours(),
    greeting = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const total = state.categories.reduce((n, p) => n + p.count, 0);
  const q = state.quotes;
  main.innerHTML = `<section class="scene banner"><div class="hero-copy">
 <div class="eyebrow">SWM Rates Portal${showcase ? ' · Demo' : ''}</div><h1>${greeting}, ${esc(state.user.name.split(' ')[0])}</h1>
 <p>${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
 <div class="row">${btn('Find product rates', 'rates', 'search', 'white')}${uploadListButton('glass')}${draftButton('glass')}</div>
 </div><img src="../assets/portal/campus.svg" alt=""></section>
 <div class="overview"><div id="map-place"></div>
 <section class="panel"><div class="panel-heading"><h2>Product categories</h2><small>${total} products</small></div>
 <div class="groups">${state.categories.map((p, i) => `<button data-act="category" data-index="${i}"><span class="tile t${i}">${icon(categories[p.category] || 'box')}</span>${esc(p.category)}<span>${p.count}</span>${icon('chevron-right')}</button>`).join('')}</div></section></div>
 <section class="panel recent"><div class="panel-heading"><h2>Recent quotations</h2>${btn('View all', 'history', 'arrow-right', 'link reverse')}</div>
 ${q.length ? quoteRows(q.slice(0, 4)) : empty('No quotations yet', 'Your saved quotations will appear here.', 'file-text')}</section>`;
  $('#map-place').append(mapCard);
  mapCard.hidden = false;
  showMap().catch(report);
}
function empty(title, text, symbol = 'search') {
  return `<div class="empty">${icon(symbol)}<div><b>${esc(title)}</b><small>${esc(text)}</small></div></div>`;
}
function fieldSearch(id, placeholder, val = '') {
  return `<div class="control search">${icon('search')}<input type="search" id="${id}" autocomplete="off" aria-label="${placeholder}" placeholder="${placeholder}" value="${esc(val)}"></div>`;
}
function quoteRows(rows) {
  return `<div class="quotes">${rows
    .map(
      (
        q
      ) => `<button data-act="detail" data-id="${q.id}"><span class="tile t0">${icon('file-text')}</span><span class="client">${esc(q.client)}<small>${esc(q.number)} · Rev ${q.revision}</small></span>
 <span class="author">${esc(q.author)}</span><span class="tag">${q.count} item${q.count === 1 ? '' : 's'} · ${q.currency}</span><span>${stamp(q.created)}</span>${icon('chevron-right')}</button>`
    )
    .join('')}</div>`;
}
function historyPage() {
  main.innerHTML = `<div class="page-heading"><div><h1>Quotations</h1><p>${state.user.role === 'employee' ? 'Your' : 'All'} saved quotations and revisions</p></div>
 <div class="row history-actions">${btn('Quotation PINs', 'pin-list', 'key', 'outline')}${draftButton('outline')}${btn('New quotation', 'new-quote', 'plus', 'primary')}</div></div>
 <section class="panel"><div class="toolbar">${fieldSearch('history-search', 'Search by client, quotation number or employee')}</div><div id="records"></div></section>`;
  const draw = () => {
    const term = $('#history-search').value.trim().toLowerCase();
    const rows = state.quotes.filter((q) => [q.author, q.client, q.number].some((t) => t.toLowerCase().includes(term)));
    $('#records').innerHTML = rows.length
      ? quoteRows(rows)
      : empty(
          term ? 'No matches' : 'No quotations yet',
          term ? 'Try a different name or number.' : 'Saved quotations will appear here.',
          'file-text'
        );
  };
  $('#history-search').oninput = draw;
  draw();
}
function currencyButton() {
  return btn(currency || 'Choose currency', 'currency', 'globe', 'outline');
}
const attribution = showcase ? 'Sample conversion rates' : '<a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">Rates by Exchange Rate API</a>';
function rateLabel() {
  if (!fx) return 'Choose a currency to see selling prices.';
  if (fx.code === 'INR') return 'Prices in Indian rupees';
  return (
    '1 INR = ' + esc(fx.rate) + ' ' + fx.code + ' · ' + (fx.source === 'Manual' ? 'Manual rate' : showcase ? attribution : stamp(fx.asOf) + ' · ' + attribution)
  );
}
function picker(admin = false, choose = null) {
  const d = dialog(
    admin ? 'Exchange rates' : 'Choose currency',
    fieldSearch('currency-search', 'Search currency or code') + '<div class="options"></div><small>' + attribution + '</small>'
  );
  const order = ['INR', 'AED', 'USD', 'EUR', 'GBP', 'SAR'];
  const currencies = state.fx
    .filter((x) => !admin || x.code !== 'INR')
    .sort((x, y) => (order.indexOf(x.code) + 1 || 999) - (order.indexOf(y.code) + 1 || 999));
  const input = d.querySelector('input');
  const draw = () => {
    const term = input.value.trim().toLowerCase();
    d.querySelector('.options').innerHTML =
      currencies
        .filter((o) => (o.code + ' ' + names.of(o.code)).toLowerCase().includes(term))
        .map(
          (o) =>
            `<button data-code="${o.code}"><b>${o.code}</b><span>${esc(names.of(o.code))}</span>${admin ? '<small>' + esc(o.rate) + (o.manual ? ' • Override' : '') + '</small>' : currency === o.code ? icon('check') : ''}</button>`
        )
        .join('') || empty('No currencies found', 'Try a currency code.');
  };
  input.oninput = draw;
  draw();
  input.focus();
  d.querySelector('.options').onclick = async (e) => {
    const code = e.target.closest('button')?.dataset.code;
    if (!code) return;
    if (admin) return exchange(code, d);
    d.close();
    try {
      if (code !== currency) {
        await changeCurrency(code);
      }
      if (choose) await choose();
    } catch (err) {
      report(err);
    }
  };
}
function exchange(code, parent) {
  const c = state.fx.find((x) => x.code === code);
  const d = dialog(
    'Exchange rate · ' + code,
    `<form><p>1 INR in ${code}. Leave empty to use the ${showcase ? 'sample' : 'daily'} rate.</p>
 <label>Manual exchange rate<input name="rate" inputmode="decimal" placeholder="${esc(c.rate)}" value="${esc(c.manual)}"></label>
 <div class="row end"><button class="primary">Save rate</button></div></form>`
  );
  d.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      state = await api('fx', { code, rate: e.target.rate.value });
      d.close();
      parent.close();
      if (code === currency) await changeCurrency(code);
      toast('Exchange rate updated.');
    } catch (err) {
      report(err);
    }
  };
}
async function loadPrices(code = currency) {
  if (!code) return;
  const seq = ++priceSeq;
  const r = await api('prices', { currency: code, margins });
  if (seq !== priceSeq) return;
  currency = code;
  fx = r.fx;
  items = r.items;
}
async function changeCurrency(code) {
  const changed = currency && code !== currency;
  if (
    draft &&
    changed &&
    draft.items.some((i) => i.margin == null && !i.shared && i.amount) &&
    !confirm('Manual selling prices must be entered again in ' + code + '. Continue?')
  )
    return;
  await loadPrices(code);
  if (draft) {
    draft.currency = currency;
    draft.rate = fx.rate;
    for (const l of draft.items) {
      const product = items.find((p) => p.id === l.id);
      if (product?.amount != null) {
        l.amount = product.amount;
        l.margin = product.margin;
        l.shared = product.shared;
      } else if (changed) l.amount = '';
    }
    dirty();
  }
  if (page === 'rates') rates();
  if (page === 'quote') editor();
}
const uploadListButton = (cls = 'outline') => btn('Upload PI or Excel', 'lookup', 'upload-cloud', cls);
async function refreshShared() {
  if (!state?.user || !currency || saving || pendingMargins) return;
  const current = state;
  const { version } = await api('price-version');
  if (state !== current || version === state.priceVersion || saving || pendingMargins) return;
  const refreshed = await api('session');
  if (state !== current || saving || pendingMargins) return;
  if (refreshed.user?.id !== current.user.id) return lockScreen();
  state = refreshed;
  await changeCurrency(currency);
}
async function confirmPriceRows(rows) {
  const entries = rows.map((p) => ({ id: p.id || '', name: p.name.trim(), amount: String(p.amount), currency, accepted: true }));
  const d = dialog(
    'Confirm selling price' + (entries.length > 1 ? 's' : ''),
    `
  <p>These prices will be saved ${showcase ? 'in this browser' : 'for everyone'}. No additional margin will be added.</p>
  <div class="price-check">${entries.map((p) => `<div class="review"><div><b>${esc(p.name)}</b><small>${esc(p.id)}</small></div><strong>${p.currency} ${esc(p.amount)}</strong></div>`).join('')}</div>
  <label class="declaration"><input type="checkbox" id="accept-price"><span>${esc(state.priceDeclaration)}</span></label>
  <div class="row end"><button type="button" class="primary" id="confirm-price" disabled>Confirm and save</button></div>`
  );
  const accept = d.querySelector('#accept-price'),
    save = d.querySelector('#confirm-price');
  accept.onchange = () => (save.disabled = !accept.checked);
  save.onclick = () => {
    if (accept.checked) d.close('accepted');
  };
  return new Promise((resolve) =>
    d.addEventListener('close', () => resolve(d.returnValue === 'accepted' ? entries : null), { once: true })
  );
}
async function persistPrice(item) {
  const confirmations = await confirmPriceRows([item]);
  if (!confirmations || !state?.user) return false;
  const p = await api('confirm-price', { item, currency, rate: fx.rate, confirmations });
  if (draft) {
    for (const line of draft.items)
      if (line.id === p.id || line === item) {
        Object.assign(line, { id: p.id, name: p.name, shared: true, amount: p.amount, margin: null });
      }
    dirty();
  }
  await refreshShared();
  return true;
}
function addRate(p) {
  const d = dialog(
    'Add selling price',
    `<form><b>${esc(p.name)}</b><p>Enter the final selling price. ${showcase ? 'This rate will be saved in this browser.' : 'Everyone will use this rate after you confirm it.'}</p>
  ${textField('Selling price (' + currency + ')', 'amount', '', 'type="number" min=".01" step=".01" autofocus')}
  <div class="row end">${btn('Cancel', 'close', '', 'outline')}<button class="primary">Review price</button></div></form>`
  );
  d.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      if (await persistPrice({ id: p.id, name: p.name, amount: f.amount.value })) {
        d.close();
        toast(showcase ? 'Selling price saved in this browser.' : 'Selling price confirmed and saved for everyone.');
      }
    } catch (err) {
      if (err.status === 409) {
        d.close();
        await refreshShared().catch(report);
      }
      report(err);
    }
  };
}
async function lookupList() {
  await refreshShared();
  const staff = state.user.id;
  const { openList } = await import('./import-rates.js?v=3');
  if (state?.user?.id !== staff) return;
  let applied = new Set();
  openList({
    api,
    dialog,
    icon,
    esc,
    money,
    fieldSearch,
    toast,
    rateLabel,
    setDialogBack,
    newFile: () => applied.clear(),
    current: () => ({ currency, items, fx, existing: new Set(draft?.items.filter((p) => !applied.has(p)).map((p) => p.id) || []) }),
    pick: (next) => picker(false, next),
    async add(lines, reopen) {
      if (state?.user?.id !== staff) throw Error('Sign in again.');
      await ensureDraft();
      const keep = draft.items.filter((p) => !applied.has(p));
      const existing = new Set(keep.filter((p) => p.id).map((p) => p.id));
      const fresh = lines.filter((p) => {
        if (!p.id) return true;
        if (existing.has(p.id)) return false;
        existing.add(p.id);
        return true;
      });
      if (!fresh.length) throw Error('All selected products are already in the quotation.');
      for (const line of fresh) {
        const old = draft.items.find((p) => applied.has(p) && (line.id ? line.id === p.id : line.name === p.name));
        if (old) {
          line.image = old.image;
          if (line.margin === null && !line.amount) Object.assign(line, { id: old.id, amount: old.amount, shared: old.shared });
        }
        if (line.margin != null) margins[line.id] = line.margin;
      }
      draft.items = [...keep, ...fresh];
      applied = new Set(fresh);
      const priced = new Map(fresh.filter((p) => p.id).map((p) => [p.id, p]));
      items = items.map((p) =>
        priced.get(p.id)?.margin != null ? { ...p, margin: priced.get(p.id).margin, amount: priced.get(p.id).amount } : p
      );
      dirty();
      go('quote', { returnStep: { label: 'upload results', reopen } });
      toast(
        fresh.length +
          ' item' +
          (fresh.length === 1 ? '' : 's') +
          ' added.' +
          (fresh.length !== lines.length ? ' Repeated products were skipped.' : '')
      );
    }
  });
}
function rates() {
  main.innerHTML = `<div class="page-heading"><div><h1>Product rates</h1><p>Adjust each product’s margin before adding it to a quotation.</p></div>
 <div class="row">${uploadListButton()}${btn('Quotation' + (draft ? ' (' + draft.items.length + ')' : ''), 'quote', 'shopping-bag', 'primary')}</div></div>
 <section class="panel"><div class="toolbar">${fieldSearch('search', 'Search by product name', search)}
 ${currencyButton()}<div class="tabs">${ib('List view', 'list', 'list')}${ib('Card view', 'grid', 'grid')}</div></div>
 <div class="filters">${['', ...state.categories.map((c) => c.category)].map((c) => btn(c || 'All products', 'filter', '', c === category ? 'selected' : '', `data-filter="${esc(c)}"`)).join('')}</div>
 <div class="meta"><small id="count"></small><small>${rateLabel()}</small></div>
 <div id="products"></div></section>`;
  $('#search').oninput = (e) => {
    search = e.target.value;
    limit = 40;
    drawProducts();
  };
  if (!currency) {
    $('#products').innerHTML =
      empty('Choose your selling currency', 'Prices and margins will appear here.', 'globe') +
      '<div class="center">' +
      currencyButton() +
      '</div>';
  } else drawProducts();
}
function drawProducts() {
  if (!currency) return;
  const list = items.filter((p) => (!category || p.category === category) && p.name.toLowerCase().includes(search.trim().toLowerCase()));
  $('#count').textContent = list.length + ' products';
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('selected', b.dataset.act === view));
  const orig = state.user.role !== 'employee';
  $('#products').innerHTML = list.length
    ? `<div class="catalog ${view} ${orig ? 'privileged' : ''}">
 <div class="product headings"><span>Product name</span>${orig ? '<span>Original (INR)</span>' : ''}<span>Margin</span><span>Selling price</span><span></span></div>
 ${list
   .slice(0, limit)
   .map((p) => {
     const added = draft?.items.some((l) => l.id === p.id);
     return `<div class="product" data-pid="${esc(p.id)}">
   <div><strong>${esc(p.name)}</strong><small>${esc(p.category)} · ${esc(p.id)}</small></div>
   ${orig ? '<span class="original"><em>Original </em>' + (p.original === null ? '—' : money(p.original, 'INR')) + '</span>' : ''}
   ${p.shared ? '<small class="shared-rate">Confirmed price</small>' : p.amount === null ? '<small>Price needed</small>' : `<div class="margin"><input aria-label="Adjust margin" type="range" min="15" max="${Math.max(100, p.margin)}" value="${p.margin}"><label><input aria-label="Margin percent" type="number" min="15" step="1" value="${p.margin}">%</label></div>`}
   <b class="amount">${p.amount === null ? btn('Add price', 'add-rate', 'edit-3', 'link') : money(p.amount)}</b>
   ${ib(added ? 'Open quotation' : 'Add to quotation', added ? 'quote' : 'add', added ? 'check' : 'plus', added ? 'data-added="1"' : '')}</div>`;
   })
   .join('')}</div>${list.length > limit ? '<div class="center">' + btn('Show more', 'more', 'chevron-down', 'outline') + '</div>' : ''}`
    : empty('No products found', 'Change the category or search by name.');
}
// Keep the editor exclusive across tabs. Database versions also guard changes
// made from another browser or a previously opened list.
let releaseDraft = null;
const lockName = (id) => 'swm-draft-' + id;
function reserveDraft(id) {
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(lockName(id), { ifAvailable: true }, (lock) => {
        if (!lock) return reject(Error('This draft is open in another tab. Close it there first.'));
        return new Promise((release) => resolve(release));
      })
      .catch(reject);
  });
}
function resetDraft() {
  clearTimeout(draftTimer);
  clearTimeout(marginTimer);
  pendingMargins = false;
  needSave = false;
  lookupSeq++;
  priceSeq++;
  previousLookup = '';
  draft = null;
  currency = '';
  margins = {};
  items = [];
  fx = null;
  releaseDraft?.();
  releaseDraft = null;
}
async function closeDraft() {
  if (!draft) return;
  await flush();
  resetDraft();
  renderTop();
}
const draftButton = (cls) => btn('Drafts (' + state.draftCount + ')', 'drafts', 'folder', cls);
function updateDraftCount(n) {
  state.draftCount = n;
  const button = main.querySelector('[data-act=drafts]');
  if (button) button.innerHTML = icon('folder') + 'Drafts (' + n + ')';
}
async function openDrafts(searchTerm = '') {
  await closeDraft();
  const entries = await api('drafts');
  if (!state?.user) return;
  updateDraftCount(entries.length);
  const d = dialog(
    'Quotation drafts',
    `
    <div class="draft-toolbar">
      ${fieldSearch('draft-search', 'Search by client or product', searchTerm)}
      ${btn('New quotation', 'new-quote', 'plus', 'primary')}
    </div>
    <div class="draft-stats"><b></b><small>Most recent first</small></div>
    <div class="draft-list"></div>`,
    true
  );
  d.classList.add('draft-dialog');
  d.stepName = 'drafts';
  const query = d.querySelector('#draft-search'),
    list = d.querySelector('.draft-list');
  const date = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const title = (row) => row.client || row.products[0] || 'Untitled quotation';
  const locks = await navigator.locks?.query();
  const held = new Set(locks?.held.map((l) => l.name));
  function draw() {
    const term = query.value.trim().toLowerCase();
    const visible = entries.filter((r) => [title(r), ...r.products].some((s) => s.toLowerCase().includes(term)));
    d.querySelector('.draft-stats b').textContent = visible.length + (visible.length === 1 ? ' draft' : ' drafts');
    query.closest('.search').hidden = !entries.length;
    list.innerHTML =
      visible
        .map((r) => {
          const details = [
            r.revision ? 'Revision' : '',
            r.count + ' item' + (r.count === 1 ? '' : 's'),
            r.currency,
            r.client ? r.products.find((name) => name.toLowerCase().includes(term)) || r.products[0] : ''
          ].filter(Boolean);
          return `<article class="draft-row" data-draft="${r.id}">
        <span class="tile t0">${icon('file-text')}</span>
        <div class="draft-details"><b>${esc(title(r))}</b>
        <span>${esc(details.join(' · '))}</span><small>${esc(date.format(r.updated))}</small></div>
        <div class="draft-actions">${
          held.has(lockName(r.id))
            ? '<small>Open in another tab</small>'
            : btn('Resume', 'resume-draft', 'arrow-right', 'outline reverse') + btn('Discard', 'discard-draft', 'trash-2', 'discard-link')
        }</div></article>`;
        })
        .join('') ||
      (entries.length
        ? empty('No matching drafts', 'Try another client or product.')
        : empty('No drafts yet', 'Your unfinished quotations will appear here.', 'folder'));
  }
  query.oninput = draw;
  draw();
  d.returnStep = (term = '') => ({ label: 'drafts', reopen: () => openDrafts(term) });
  d.resume = async (id) => {
    const release = await reserveDraft(id);
    try {
      const result = await api('draft?id=' + encodeURIComponent(id));
      if (!d.open) return release();
      resetDraft();
      draft = result;
      releaseDraft = release;
      margins = { ...result.margins };
      for (const item of draft.items) if (item.id && item.margin) margins[item.id] = item.margin;
      await changeCurrency(draft.currency);
      if (!d.open) return resetDraft();
      go('quote', { returnStep: d.returnStep(query.value) });
      toast('Draft resumed with current exchange rates.');
    } catch (err) {
      if (releaseDraft === release) resetDraft();
      else release();
      throw err;
    }
  };
  d.discard = (id) => {
    const row = entries.find((r) => r.id === id);
    const confirm = dialog(
      'Discard draft?',
      `
      <p>Discard the unfinished quotation for <strong>${esc(title(row))}</strong>? This cannot be undone. Saved quotations and confirmed prices will stay unchanged.</p>
      <div class="row end draft-confirm">${btn('Keep draft', 'close', '', 'outline')}
      ${btn('Discard draft', 'confirm-discard', 'trash-2', 'discard-confirm')}</div>`
    );
    confirm.querySelector('.outline').focus();
    confirm.accept = async () => {
      const release = await reserveDraft(id);
      try {
        await api('discard-draft', { draftId: id, draftVersion: row.updated, confirmed: true });
        entries.splice(entries.indexOf(row), 1);
        if (!entries.length) query.value = '';
        confirm.close();
        if (!state?.user) return;
        updateDraftCount(entries.length);
        draw();
        toast('Draft discarded.');
      } finally {
        release();
      }
    };
  };
}
async function ensureDraft() {
  if (draft) return;
  draft = {
    draftId: null,
    client: { name: '', phone: '', email: '', address: '' },
    office: '',
    items: [],
    currency,
    rate: fx?.rate,
    days: ''
  };
}
function dirty() {
  if (!draft || saving) return;
  needSave = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => flush().catch(report), 450);
  const t = $('#save-status');
  if (t) t.textContent = 'Saving draft…';
}
async function flush() {
  clearTimeout(draftTimer);
  if (!draft || !needSave) return writing;
  needSave = false;
  const target = draft;
  const payload = JSON.parse(JSON.stringify({ ...target, margins }));
  writing = writing
    .catch(() => {})
    .then(async () => {
      if (target !== draft) return;
      // Earlier queued writes may have created this draft or advanced its version.
      const first = target.draftId === null;
      const ref = await api('draft', { ...payload, draftId: target.draftId, draftVersion: target.draftVersion });
      if (target !== draft) return;
      Object.assign(target, ref);
      if (first) {
        updateDraftCount(state.draftCount + 1);
        const release = await reserveDraft(ref.draftId);
        if (target === draft) releaseDraft = release;
        else release();
      }
      if (!needSave && $('#save-status')) $('#save-status').textContent = 'Draft saved';
    })
    .catch((e) => {
      if (target === draft) {
        needSave = true;
        if ($('#save-status')) $('#save-status').textContent = 'Draft not saved';
      }
      throw e;
    });
  return writing;
}
async function openEditor(returnStep = null) {
  if (!currency) return picker(false, () => openEditor(returnStep));
  await ensureDraft();
  go('quote', { returnStep });
}
async function addProduct(id) {
  const requested = items.find((p) => p.id === id);
  await ensureDraft();
  if (draft.items.some((p) => p.id === id)) return go('quote');
  const p = items.find((v) => v.id === id) || requested;
  draft.items.push({ id, name: p.name, amount: p.amount ?? '', margin: p.margin, shared: p.shared, image: '' });
  dirty();
  renderTop();
  if (p.amount === null || page === 'quote') {
    go('quote');
    if (p.amount === null)
      main
        .querySelectorAll('[data-amount]')
        .item([...main.querySelectorAll('[data-amount]')].length - 1)
        ?.focus();
  } else {
    drawProducts();
    $('.page-heading .primary').innerHTML = icon('shopping-bag') + 'Quotation (' + draft.items.length + ')';
    toast('Product added to quotation.');
  }
}
function textField(label, key, value = '', extra = '') {
  return `<label>${label}<input required name="${key}" value="${esc(value)}" ${extra}></label>`;
}
function linkFields(record) {
  return `<label class="link-validity"><span>Link validity
    <small>1–365 days from the first share.</small></span>
    <span class="day-field"><input aria-label="Link validity in days" name="days" type="number" min="1" max="365" step="1" inputmode="numeric" required placeholder="1–365" value="${esc(record.days)}"><span>days</span></span>
  </label>`;
}
function expiryText(access) {
  if (!access.expires) return `Valid for ${access.days} ${access.days === 1 ? 'day' : 'days'} from the first share.`;
  const time = new Date(access.expires).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  return (access.expires <= Date.now() ? 'Expired on ' : 'Expires on ') + time + '.';
}
function editor() {
  const d = draft;
  main.innerHTML = `<div class="page-heading"><div><h1>${d.revise ? 'Revise' : 'New'} quotation</h1><p id="save-status">${needSave ? 'Saving draft…' : d.draftId ? 'Draft saved' : 'Price quotation'}</p></div>${currencyButton()}</div>
 <form id="editor">
 <section class="panel block"><h2>Client details</h2>
 <div class="fields">${textField('Client name', 'name', d.client.name)}${textField('Mobile number', 'phone', d.client.phone)}
 ${textField('Email address', 'email', d.client.email)}${textField('Client address', 'address', d.client.address)}
 <label>Issuing office<select name="office" required><option value="">Select city and state</option>${state.offices.map((o) => `<option value="${esc(o.id)}" ${o.id === d.office ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label></div></section>
 <section class="panel block"><div class="panel-heading"><div><h2>Products (${d.items.length})</h2><small>${rateLabel()}</small></div>
 <div class="row">${uploadListButton()}${btn('Custom item', 'custom', 'edit-3', 'outline')}${btn('Add products', 'rates', 'plus', 'primary')}</div></div>
 <div id="lines">${
   d.items.length
     ? d.items
         .map(
           (p, i) => `<div class="line" data-line="${i}">
 <div>${p.id ? '<b>' + esc(p.name) + '</b><small>' + esc(p.id) + '</small>' : `<input required data-custom value="${esc(p.name)}" placeholder="Product name" aria-label="Custom product name">`}</div>
 ${
   p.margin != null
     ? `<label class="compact">Margin %<input type="number" required min="15" data-margin value="${p.margin}"></label><b class="amount">${money(p.amount)}</b>`
     : p.shared
       ? `<small class="shared-rate">Confirmed price</small><b class="amount">${money(p.amount)}</b>`
       : `<label class="manual">Selling price (${currency})<input required type="number" step=".01" min="0.01" data-amount placeholder="0.00" value="${esc(p.amount)}"></label>${btn('Save price', 'save-line-price', 'check', 'outline')}`
 }
 <div class="row">${p.image ? thumbnail(p.image, 'Selected photo') : ''}
 ${btn(p.image ? 'Change' : 'Photo', 'photo', 'image', 'outline')}${p.image ? ib('Detach photo', 'detach', 'x-circle') : ''}
 ${ib('Remove from draft', 'remove', 'x')}</div></div>`
         )
         .join('')
     : empty('Add products to get started', 'Choose from the catalogue or enter a custom product.', 'package')
 }</div>
 </section>
 <section class="panel block">${linkFields(d)}</section>
 <div class="row end actions">${backButton(trail.at(-1)?.label || 'dashboard')}<button class="primary" type="submit">${icon('check')}Save quotation</button></div></form>`;
  const form = $('#editor');
  form.oninput = (e) => {
    const el = e.target,
      k = el.name;
    if (k in d.client && Object.hasOwn(d.client, k)) d.client[k] = el.value;
    else if (k === 'office') d.office = el.value;
    else if (k === 'days') d.days = el.value === '' ? '' : Number(el.value);
    else if (el.closest('[data-line]')) {
      const p = d.items[el.closest('[data-line]').dataset.line];
      if (el.hasAttribute('data-custom')) p.name = el.value;
      if (el.hasAttribute('data-amount')) p.amount = el.value;
      if (el.hasAttribute('data-margin') && el.validity.valid) queueMargin(p.id, Number(el.value));
    }
    dirty();
  };
  form.addEventListener('focusout', (e) => {
    if (['email', 'phone'].includes(e.target.name) && !document.querySelector('dialog[open]')) checkClient().catch(report);
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!d.items.length) return toast('Add at least one product.');
    const submit = form.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      await syncMargins();
      await flush();
      const pending = d.items.filter((p) => p.margin == null && !p.shared);
      const confirmations = pending.length ? await confirmPriceRows(pending) : [];
      if (!confirmations || !state?.user) return;
      saving = true;
      const q = await api('save', { ...d, confirmations });
      resetDraft();
      search = '';
      category = '';
      state = await api('session');
      go('history', { reset: true });
      detail(q);
      toast('Quotation saved.');
    } catch (err) {
      if (err.status === 409) {
        saving = false;
        await refreshShared().catch(report);
      }
      report(err);
    } finally {
      saving = false;
      submit.disabled = false;
    }
  };
}
async function checkClient() {
  const { phone, email } = draft.client,
    key = JSON.stringify([phone, email]);
  if ((!phone.trim() && !email.trim()) || key === previousLookup) return;
  previousLookup = key;
  const seq = ++lookupSeq;
  const rows = await api('clients', { phone, email });
  if (!rows.length || seq !== lookupSeq || page !== 'quote' || saving || !draft) return;
  const matched = rows.map((q) => q.id).join(',');
  if (draft.warned === matched) return;
  draft.warned = matched;
  const d = dialog(
    'Existing client',
    `<p>This client is already in the database. You can review their quotation history without leaving this draft.</p><div class="row end">${btn('Continue editing', 'close', '', 'outline')}<button class="primary">View history</button></div>`
  );
  d.querySelector('.primary').onclick = () => {
    d.close();
    dialog('Client quotation history', quoteRows(rows), true);
  };
}
let marginTimer,
  pendingMargins = false;
function queueMargin(id, margin) {
  margins[id] = margin;
  pendingMargins = true;
  clearTimeout(marginTimer);
  marginTimer = setTimeout(() => syncMargins().catch(report), 180);
}
async function syncMargins() {
  clearTimeout(marginTimer);
  if (!pendingMargins || !currency) return;
  const code = currency;
  await loadPrices(code);
  if (!state || code !== currency) return;
  pendingMargins = false;
  for (const p of items) {
    const card = main.querySelector('[data-pid="' + CSS.escape(p.id) + '"]');
    if (card && p.amount) card.querySelector('.amount').textContent = money(p.amount);
    const n = draft?.items.findIndex((l) => l.id === p.id);
    if (n >= 0 && p.amount) {
      const l = draft.items[n];
      l.amount = p.amount;
      l.margin = p.margin;
      const label = main.querySelector('[data-line="' + n + '"] .amount');
      if (label) label.textContent = money(p.amount);
    }
  }
  if (draft) dirty();
}
main.addEventListener('input', (e) => {
  const panel = e.target.closest('[data-pid]');
  if (!panel) return;
  const input = e.target;
  if (!input.validity.valid || !input.value) return;
  const v = Number(input.value);
  const range = panel.querySelector('[type=range]');
  range.max = Math.max(100, v);
  range.value = v;
  panel.querySelector('[type=number]').value = v;
  queueMargin(panel.dataset.pid, v);
});
main.addEventListener('change', (e) => {
  const panel = e.target.closest('[data-pid]');
  if (panel && (!e.target.validity.valid || !e.target.value)) {
    e.target.value = margins[panel.dataset.pid] || 25;
    toast('Use a whole-number margin of at least 15%.');
  }
});
function photos(i) {
  const item = draft.items[i];
  if (!item.name.trim()) return toast('Enter a product name first.');
  const d = dialog(
    'Choose product image',
    `<div class="row">${fieldSearch('photos-query', 'Search image library by product name')}
 <label class="upload">${icon('upload')} Upload photo<input type="file" accept="image/png,image/jpeg,image/webp,image/avif" hidden></label></div>
 <p class="hint">Choose a matching photo for ${esc(item.name)}. Uploaded photos are saved in the library.</p>
 <div class="gallery"></div><div class="row spread"><button class="outline prev">Previous</button><button class="outline next">Next</button></div>`,
    true
  );
  let offset = 0,
    timer;
  const input = d.querySelector('input[type=search]'),
    area = d.querySelector('.gallery');
  const select = (id) => {
    item.image = id;
    dirty();
    d.close();
    editor();
  };
  const draw = async () => {
    const n = ++photoSeq;
    const r = await api('photos?q=' + encodeURIComponent(input.value) + '&offset=' + offset);
    if (n !== photoSeq) return;
    area.innerHTML =
      r.items
        .map(
          (f) =>
            `<button data-photo="${esc(f.id)}">${thumbnail(f.id)}<span>${esc(f.name)}</span></button>`
        )
        .join('') || empty('No matching photos', 'Try a shorter name or upload a photo.');
    d.querySelector('.prev').disabled = offset === 0;
    d.querySelector('.next').disabled = !r.more;
  };
  d.querySelector('.prev').onclick = () => {
    offset = Math.max(offset - 24, 0);
    draw().catch(report);
  };
  d.querySelector('.next').onclick = () => {
    offset += 24;
    draw().catch(report);
  };
  input.oninput = () => {
    clearTimeout(timer);
    offset = 0;
    timer = setTimeout(() => draw().catch(report), 200);
  };
  d.querySelector('[type=file]').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 10485760) return toast('Please choose a photo under 10 MB.');
    try {
      select((await api('upload?name=' + encodeURIComponent(item.name), f)).id);
    } catch (err) {
      report(err);
    }
  };
  area.onclick = (e) => {
    const el = e.target.closest('[data-photo]');
    if (!el) return;
    const pic = el.querySelector('img');
    if (!pic.naturalWidth) return toast('Wait for this image to load or choose another photo.');
    select(el.dataset.photo);
  };
  draw().catch(report);
}
function pinPanel(q, inList = false) {
  const label = inList ? `${esc(q.number)} · Rev ${q.revision}` : 'Access PIN';
  return `<section class="pin-panel" data-pin-id="${q.id}" aria-label="${label}">
    <div class="pin-label"><b>${label}</b>${inList ? `<small>${stamp(q.created)}${q.current ? '' : ' · Archived'}</small>` : ''}
      <small class="pin-note" hidden></small>
    </div>
    <div class="pin-controls">
      <output aria-label="Quotation PIN" aria-live="polite">••••••</output>
      ${btn('Show PIN', 'show-pin', 'eye', 'outline', 'aria-expanded="false"')}
      ${ib('Copy PIN', 'copy-pin', 'copy', 'hidden')}
    </div>
  </section>`;
}
async function togglePin(b) {
  const panel = b.closest('[data-pin-id]');
  const reveal = b.getAttribute('aria-expanded') !== 'true';
  const info = reveal ? await api('quotation-pin', { id: Number(panel.dataset.pinId) }) : null;
  if (!panel.isConnected || !panel.closest('dialog[open]')) return;
  const note = panel.querySelector('.pin-note');
  note.textContent =
    info?.status === 'expired' ? 'Link expired' : info?.status === 'archived' ? 'Archived revision. The quotation link is inactive.' : '';
  note.hidden = !note.textContent;
  panel.querySelector('output').textContent = info?.pin ?? '••••••';
  panel.querySelector('[data-act=copy-pin]').hidden = !reveal;
  b.setAttribute('aria-expanded', String(reveal));
  b.innerHTML = reveal ? icon('eye-off') + 'Hide PIN' : icon('eye') + 'Show PIN';
}
async function pinList() {
  const rows = await api('quotation-pins');
  const d = dialog(
    'Quotation PINs',
    `
    <p class="pin-intro">Find a saved quotation from any team member by its number.</p>
    ${fieldSearch('pin-search', 'Search by quotation number')}
    <div class="pin-list"></div>`,
    true
  );
  const input = d.querySelector('#pin-search'),
    list = d.querySelector('.pin-list');
  const draw = () => {
    const term = input.value.trim().toLowerCase();
    const matches = rows.filter((q) => q.number.toLowerCase().includes(term));
    list.innerHTML =
      matches.map((q) => pinPanel(q, true)).join('') ||
      (rows.length
        ? empty('No matching quotations', 'Check the quotation number.')
        : empty('No saved quotations yet', 'PINs will appear here once a quotation is saved.', 'key'));
  };
  input.oninput = draw;
  draw();
}
function detail(q) {
  const { fx, items, office, author, client } = q.data;
  const active = q.current && q.access;
  const owned = active && q.staff === state.user.id;
  const expired = active && q.access.expires && q.access.expires <= Date.now();
  const d = dialog(
    q.number + ' · Rev ' + q.revision,
    `<div class="summary"><div><h2>${esc(client.name)}</h2><p>${esc(client.address)}<br>${esc(client.phone)} · ${esc(client.email)}</p></div>
 <div><b>${esc(author)}</b><p>${stamp(q.created)} · ${esc(office.label)}<br>1 INR = ${esc(fx.rate)} ${fx.code} · ${fx.source}</p></div></div>
 ${pinPanel(q)}
 ${items.map((p) => `<div class="review">${p.image ? thumbnail(p.image, 'Product') : ''}<div><b>${esc(p.name)}</b><small>${p.margin ? p.margin + '% margin' : 'Manual price'}${p.original ? ' · Original ' + money(p.original, 'INR') : ''}</small></div><b>${money(p.amount, fx.code)}</b></div>`).join('')}
 ${
   active
     ? `<div class="row"><small class="link-expiry">${esc(expiryText(q.access))}</small>
 ${owned && !expired ? btn('Edit validity', 'validity', 'edit-3', 'link') : ''}</div>
 <div class="row actions">${owned && !draft ? btn('Revise', 'revise', 'edit-3', 'outline') : ''}${owned ? btn('Renew access', 'renew', 'rotate-cw', 'outline') : ''}
 ${expired ? '' : btn('Share', 'share', 'share-2', 'primary')}</div>
 <small>${showcase ? 'Demo only. Copied links are snapshots and cannot be recalled.' : 'Local links work on this computer only.'}</small>`
     : '<p>Archived revision · This quotation has been superseded.</p>'
 }`,
    true
  );
  d.quote = q;
}
function linkSettings(q, old, renew) {
  const d = dialog(
    renew ? 'Renew access' : 'Edit validity',
    `<form><p>${showcase ? 'Changes apply to newly copied links only.' : renew ? 'This will replace the current link and PIN.' : 'The link and PIN will stay the same.'}</p>
      ${linkFields(renew ? { days: '' } : q.access)}
      <small class="hint expiry-preview" aria-live="polite"></small>
      <div class="row end"><button class="primary">${renew ? 'Create new link' : 'Save changes'}</button></div></form>`
  );
  const form = d.querySelector('form');
  const submit = form.querySelector('button');
  const input = form.elements.days;
  if (!renew) {
    input.oninput = () => {
      const days = input.valueAsNumber;
      const expires = q.access.expires && q.access.expires + (days - q.access.days) * 86400000;
      const past = expires && expires <= Date.now();
      submit.disabled = !input.validity.valid || days === q.access.days || !!past;
      form.querySelector('.expiry-preview').textContent =
        !input.validity.valid || !expires
          ? ''
          : past
            ? 'Choose a longer period. This date has already passed.'
            : expiryText({ days, expires });
    };
    input.oninput();
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    input.disabled = true;
    try {
      const next = await api(renew ? 'renew' : 'validity', {
        id: q.id,
        days: input.valueAsNumber,
        created: q.access.created,
        previousDays: q.access.days
      });
      if (!d.open) return;
      old.close();
      d.close();
      detail(next);
      toast(renew ? 'New link and PIN created.' : 'Link validity updated.');
    } catch (err) {
      report(err);
    } finally {
      input.disabled = false;
      submit.disabled = false;
    }
  };
}
async function revise(q) {
  if (draft) return toast('Close your current draft before revising another quotation.');
  const data = q.data;
  draft = {
    draftId: null,
    revise: q.id,
    client: data.client,
    office: data.office.id,
    items: data.items.map(({ original, ...l }) => l),
    days: '',
    currency: data.fx.code
  };
  margins = Object.fromEntries(draft.items.filter((i) => i.margin).map((i) => [i.id, i.margin]));
  await changeCurrency(data.fx.code);
  go('quote', { returnStep: { label: 'quotation details', reopen: async () => detail(await api('quote?id=' + q.id)) } });
}
function requestHelp(reset) {
  const kind = reset ? 'Password reset' : 'Access';
  const d = dialog(
    reset ? 'Forgot password?' : 'Contact your administrator',
    `<form><p>${showcase ? 'Use sample details only. This request stays in the demo inbox on this browser.' : (reset ? 'Request a password reset from your administrator.' : 'Leave your name and contact details to request portal access.') + ' Your request will appear in the local administrator inbox.'}</p>
 ${textField(reset ? 'User ID' : 'Name and contact details', 'contact', reset ? $('#username').value : '', 'maxlength="250"')}
 <div class="row end"><button class="primary">${reset ? 'Request reset' : 'Request access'}</button></div></form>`
  );
  d.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('help', { kind, contact: e.target.contact.value });
      d.close();
      toast(showcase ? 'Request saved in this browser’s demo inbox.' : 'Request saved for your administrator.');
    } catch (err) {
      report(err);
    }
  };
}
async function inbox() {
  const rows = await api('requests');
  dialog(
    'Access requests',
    rows.length
      ? rows
          .map(
            (r) => `<div class="review"><div><b>${esc(r.kind)}</b><p>${esc(r.contact)}</p><small>${stamp(r.created)}</small></div>
 ${r.reviewedBy ? '<small>Reviewed by ' + esc(r.reviewedBy) + '</small>' : btn('Mark reviewed', 'reviewed', 'check', 'outline', 'data-id="' + r.id + '"')}</div>`
          )
          .join('')
      : empty('No access requests', 'Requests from the sign-in page will appear here.', 'inbox')
  );
}
async function act(b) {
  const a = b.dataset.act,
    d = b.closest('dialog'),
    q = d?.quote;
  const i = Number(b.closest('[data-line]')?.dataset.line);
  if (!['close', 'profile'].includes(a) && pendingMargins) await syncMargins();
  switch (a) {
    case 'pin-list':
      return pinList();
    case 'show-pin':
      return togglePin(b);
    case 'copy-pin': {
      const pin = b.closest('[data-pin-id]').querySelector('output').textContent;
      if (!/^\d{6}$/.test(pin)) return;
      try {
        await navigator.clipboard.writeText(pin);
        toast('PIN copied.');
      } catch {
        toast('Select the six digits and copy the PIN manually.');
      }
      return;
    }
    case 'drafts':
      return openDrafts();
    case 'new-quote':
      await closeDraft();
      resetDraft();
      return openEditor(d?.returnStep?.());
    case 'resume-draft':
      return d.resume(b.closest('[data-draft]').dataset.draft);
    case 'discard-draft':
      return d.discard(b.closest('[data-draft]').dataset.draft);
    case 'confirm-discard':
      return d.accept();
    case 'back':
      if (d) return d.previous();
      if (needSave) await flush();
      return showPrevious();
    case 'add-rate':
      return addRate(items.find((p) => p.id === b.closest('[data-pid]').dataset.pid));
    case 'save-line-price': {
      const fields = b.closest('[data-line]').querySelectorAll('input');
      if ([...fields].every((f) => f.reportValidity()) && (await persistPrice(draft.items[i])))
        toast(showcase ? 'Selling price saved in this browser.' : 'Selling price confirmed and saved for everyone.');
      return;
    }
    case 'lookup':
      return lookupList();
    case 'forgot':
    case 'contact':
      return requestHelp(a === 'forgot');
    case 'requests':
      return inbox();
    case 'reviewed':
      await api('reviewed', { id: Number(b.dataset.id) });
      d.close();
      return inbox();
    case 'close':
      return d.close();
    case 'profile': {
      const menu = $('.popover');
      menu.hidden = !menu.hidden;
      b.setAttribute('aria-expanded', String(!menu.hidden));
      break;
    }
    case 'logout':
      return signOut();
    case 'home':
    case 'history':
      if (saving) return;
      if (draft) {
        await closeDraft();
        return go(a, { reset: true });
      }
      return go(a);
    case 'rates':
      go(a);
      break;
    case 'category':
      category = state.categories[b.dataset.index].category;
      search = '';
      limit = 40;
      go('rates');
      if (!currency) picker();
      break;
    case 'filter':
      category = b.dataset.filter;
      limit = 40;
      rates();
      if (!currency) picker();
      break;
    case 'grid':
    case 'list':
      view = a;
      drawProducts();
      break;
    case 'more':
      limit += 40;
      drawProducts();
      break;
    case 'fx':
      picker(true);
      break;
    case 'currency':
      picker();
      break;
    case 'quote':
      await openEditor();
      break;
    case 'add':
      await addProduct(b.closest('[data-pid]').dataset.pid);
      break;
    case 'custom':
      draft.items.push({ name: '', id: '', amount: '', margin: null, image: '' });
      editor();
      dirty();
      main.querySelector('[data-line="' + (draft.items.length - 1) + '"] input').focus();
      break;
    case 'remove':
      draft.items.splice(i, 1);
      dirty();
      editor();
      renderTop();
      break;
    case 'detach':
      draft.items[i].image = '';
      dirty();
      editor();
      break;
    case 'photo':
      photos(i);
      break;
    case 'detail':
      detail(await api('quote?id=' + b.dataset.id));
      break;
    case 'validity':
    case 'renew':
      linkSettings(q, d, a === 'renew');
      break;
    case 'revise':
      await revise(q);
      break;
    case 'share': {
      const { url, expires } = await api('share', { id: q.id });
      q.access.expires = expires;
      d.querySelector('.link-expiry').textContent = expiryText(q.access);
      try {
        await navigator.clipboard.writeText(url);
        toast('Link copied. Send the PIN separately.');
      } catch {
        const p = dialog(
          'Copy link',
          '<p>Copy this link and send the PIN separately.</p><textarea aria-label="Quotation link" readonly rows="3"></textarea>'
        );
        const input = p.querySelector('textarea');
        input.value = url;
        input.select();
      }
      break;
    }
  }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!e.target.closest('.user') && $('.popover')) {
    $('.popover').hidden = true;
    $('.user').setAttribute('aria-expanded', 'false');
  }
  if (!b || b.disabled) return;
  b.disabled = true;
  try {
    await act(b);
  } catch (err) {
    if (err.status === 409) await refreshShared().catch(report);
    report(err);
  } finally {
    b.disabled = false;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('.popover')) {
    $('.popover').hidden = true;
    $('.user').setAttribute('aria-expanded', 'false');
  }
});
function saveBeforeLeaving() {
  if (draft && needSave) flush().catch(report);
}
window.addEventListener('pagehide', () => {
  saveBeforeLeaving();
  // Hide private content before a browser can cache this document for Back.
  closeAll();
  $('#workspace').hidden = true;
  $('#login').reset();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.replace(location.pathname);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveBeforeLeaving();
  if (!document.hidden && state?.user) activity();
  if (!document.hidden && state?.user && !document.querySelector('dialog[open]')) refreshShared().catch(report);
});
function startPortal() {
  if (showcase) {
    $('.login-badge').textContent = 'Employee demo';
    $('.login-copy').textContent = 'Sign in with your demo account. Use sample data only.';
  }
  const action = location.hash.slice(1);
  if (action) history.replaceState(null, '', location.pathname + location.search);
  if (action === 'invalid-login') return signIn.error('Incorrect user ID or password.');
  if (action === 'login-limit') return signIn.error('Too many attempts. Try again in a minute.');
  if (action === 'forgot' || action === 'contact') return requestHelp(action === 'forgot');
  const handoff = /^signed-in=([\w-]{43})$/.exec(action);
  if (!showcase && handoff) return signIntoPortal('complete-login', { handoff: handoff[1] });
}
startPortal();
