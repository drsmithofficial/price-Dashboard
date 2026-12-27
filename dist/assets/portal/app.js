'use strict';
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
let state,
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
  const isFile = data instanceof File;
  const response = await fetch('/api/' + route, {
    method: method || (data === undefined ? 'GET' : 'POST'),
    headers: { 'X-SWM': '1', ...(isFile ? {} : { 'Content-Type': 'application/json' }) },
    body: isFile ? data : JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && state?.user) lockScreen('Session expired. Sign in to continue.');
    throw Object.assign(new Error(result.error || 'The request failed.'), { status: response.status });
  }
  return result;
}
function report(err) {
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
  closeAll();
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
  $('#password').type = 'password';
  $('#reveal').innerHTML = icon('eye-off');
  $('#reveal').setAttribute('aria-label', 'Show password');
  $('#login-alert').textContent = message;
  $('#login-alert').hidden = !message;
  $('#username').focus();
}
async function signOut(expired = false) {
  try {
    await flush();
    await api('logout', {});
  } finally {
    lockScreen(expired ? 'Signed out after 15 minutes of inactivity.' : '');
  }
}
function activity() {
  if (!state?.user) return;
  const now = Date.now();
  if (now - lastActivity > 900000) return void signOut(true).catch(report);
  if (now - lastActivity > 30000) {
    lastActivity = now;
    api('activity', {}).catch(report);
  }
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => signOut(true).catch(report), 900000);
}
for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel']) document.addEventListener(ev, activity, { passive: true });
$('#reveal').onclick = () => {
  const input = $('#password'),
    show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  $('#reveal').innerHTML = icon(show ? 'eye' : 'eye-off');
  $('#reveal').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
};
$('#login').onsubmit = async (e) => {
  e.preventDefault();
  const submit = e.target.querySelector('[type=submit]');
  submit.disabled = true;
  $('#login-alert').hidden = true;
  try {
    await api('login', Object.fromEntries(new FormData(e.target)));
    await openSession();
  } catch (err) {
    $('#login-alert').hidden = false;
    $('#login-alert').textContent = err.message;
  } finally {
    submit.disabled = false;
  }
};
async function openSession() {
  state = await api('session');
  if (!state.user) return;
  $('#login').reset();
  $('#signin').hidden = true;
  $('#workspace').hidden = false;
  lastActivity = Date.now();
  activity();
  go('home');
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
function showPrevious() {
  const previous = trail.pop();
  if (!previous) return go('home');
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
 <div class="eyebrow">SWM Rates Portal</div><h1>${greeting}, ${esc(state.user.name.split(' ')[0])}</h1>
 <p>${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
 <div class="row">${btn('Find product rates', 'rates', 'search', 'white')}${uploadListButton('glass')}${btn(draft || state.draft ? 'Resume quotation' : 'New quotation', 'quote', 'plus', 'glass')}</div>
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
 ${btn(draft || state.draft ? 'Resume quotation' : 'New quotation', 'quote', 'plus', 'primary')}</div>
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
const attribution = '<a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">Rates by Exchange Rate API</a>';
function rateLabel() {
  if (!fx) return 'Choose a currency to see selling prices.';
  if (fx.code === 'INR') return 'Prices in Indian rupees';
  return (
    '1 INR = ' + esc(fx.rate) + ' ' + fx.code + ' · ' + (fx.source === 'Manual' ? 'Manual rate' : stamp(fx.asOf) + ' · ' + attribution)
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
    `<form><p>1 INR in ${code}. Leave empty to use the daily rate.</p>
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
  if (refreshed.user?.id !== current.user.id) return lockScreen('Session expired. Sign in again.');
  state = refreshed;
  await changeCurrency(currency);
}
async function confirmPriceRows(rows) {
  const entries = rows.map((p) => ({ id: p.id || '', name: p.name.trim(), amount: String(p.amount), currency, accepted: true }));
  const d = dialog(
    'Confirm selling price' + (entries.length > 1 ? 's' : ''),
    `
  <p>These prices will be saved for everyone. No additional margin will be added.</p>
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
    `<form><b>${esc(p.name)}</b><p>Enter the final selling price. Everyone will use this rate after you confirm it.</p>
  ${textField('Selling price (' + currency + ')', 'amount', '', 'type="number" min=".01" step=".01" autofocus')}
  <div class="row end">${btn('Cancel', 'close', '', 'outline')}<button class="primary">Review price</button></div></form>`
  );
  d.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      if (await persistPrice({ id: p.id, name: p.name, amount: f.amount.value })) {
        d.close();
        toast('Selling price confirmed and saved for everyone.');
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
  if (state.draft && !draft) await ensureDraft();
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
async function ensureDraft() {
  if (draft) return;
  if (state.draft) {
    const saved = await api('draft');
    if (saved?.items) {
      draft = saved;
      margins = { ...margins, ...saved.margins };
      for (const item of draft.items) if (item.id && item.margin) margins[item.id] = item.margin;
      await changeCurrency(draft.currency);
      toast('Draft resumed with current exchange rates.');
      return;
    }
  }
  const { pin } = await api('pin');
  draft = {
    client: { name: '', phone: '', email: '', address: '' },
    office: '',
    items: [],
    currency,
    rate: fx?.rate,
    pin,
    days: 7,
    imageDays: 7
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
  const payload = JSON.parse(JSON.stringify({ ...draft, margins }));
  writing = writing
    .catch(() => {})
    .then(() => api('draft', payload))
    .then(() => {
      if (state) state.draft = { updated: Date.now() };
      if (!needSave && $('#save-status')) $('#save-status').textContent = 'Draft saved';
    })
    .catch((e) => {
      needSave = true;
      throw e;
    });
  return writing;
}
async function openEditor() {
  if (state.draft && !draft) await ensureDraft();
  if (!currency && !state.draft) return picker(false, openEditor);
  await ensureDraft();
  go('quote');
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
  return `<div class="fields three">${textField('Access PIN', 'pin', record.pin, 'inputmode="numeric" pattern="[0-9]{6}" maxlength="6"')}
 ${textField('Link validity (days)', 'days', record.days, 'type="number" min="1" max="365"')}
 ${textField('Image validity (days)', 'imageDays', record.imageDays, 'type="number" min="1" max="365"')}</div>
 <small>Choose 1–365 days. Link validity starts when you copy the message. Image validity starts when you first share or generate a PDF.</small>`;
}
function editor() {
  const d = draft;
  main.innerHTML = `<div class="page-heading"><div><h1>${d.revise ? 'Revise' : 'New'} quotation</h1><p id="save-status">${needSave ? 'Saving draft…' : state.draft ? 'Draft saved' : 'Price quotation'}</p></div>${currencyButton()}</div>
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
 <div class="row">${p.image ? `<img class="thumb" src="/api/image?id=${p.image}&small" alt="Selected photo">` : ''}
 ${btn(p.image ? 'Change' : 'Photo', 'photo', 'image', 'outline')}${p.image ? ib('Detach photo', 'detach', 'x-circle') : ''}
 ${ib('Remove from draft', 'remove', 'x')}</div></div>`
         )
         .join('')
     : empty('Add products to get started', 'Choose from the catalogue or enter a custom product.', 'package')
 }</div>
 </section>
 <section class="panel block"><h2>Sharing settings</h2>${linkFields(d)}</section>
 <div class="row end actions">${backButton(trail.at(-1)?.label || 'dashboard')}<button class="primary" type="submit">${icon('check')}Save quotation</button></div></form>`;
  const form = $('#editor');
  form.oninput = (e) => {
    const el = e.target,
      k = el.name;
    if (k in d.client && Object.hasOwn(d.client, k)) d.client[k] = el.value;
    else if (['pin', 'office'].includes(k)) d[k] = el.value;
    else if (['days', 'imageDays'].includes(k)) d[k] = Number(el.value);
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
      draft = null;
      currency = '';
      margins = {};
      fx = null;
      items = [];
      search = '';
      category = '';
      previousLookup = '';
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
            `<button data-photo="${esc(f.id)}"><img loading="lazy" src="/api/image?id=${esc(f.id)}&small" alt=""><span>${esc(f.name)}</span></button>`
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
function detail(q) {
  const { fx, items, office, author, client } = q.data;
  const active = q.current && q.access;
  const owned = active && q.staff === state.user.id;
  const d = dialog(
    q.number + ' · Rev ' + q.revision,
    `<div class="summary"><div><h2>${esc(client.name)}</h2><p>${esc(client.address)}<br>${esc(client.phone)} · ${esc(client.email)}</p></div>
 <div><b>${esc(author)}</b><p>${stamp(q.created)} · ${esc(office.label)}<br>1 INR = ${esc(fx.rate)} ${fx.code} · ${fx.source}</p></div></div>
 ${items.map((p) => `<div class="review">${p.image ? '<img class="thumb" src="/api/image?id=' + esc(p.image) + '&small" alt="Product">' : ''}<div><b>${esc(p.name)}</b><small>${p.margin ? p.margin + '% margin' : 'Manual price'}${p.original ? ' · Original ' + money(p.original, 'INR') : ''}</small></div><b>${money(p.amount, fx.code)}</b></div>`).join('')}
 ${
   active
     ? `<p class="hint">${q.access.expires ? 'Link expires ' + new Date(q.access.expires).toLocaleString() : 'Share link valid for ' + q.access.days + ' days after first copy.'} ${q.access.imageExpires ? 'Image access until ' + new Date(q.access.imageExpires).toLocaleString() : ''}</p>
 <div class="row actions">${owned && !draft && !state.draft ? btn('Revise', 'revise', 'edit-3', 'outline') : ''}${owned ? btn('Renew access', 'renew', 'rotate-cw', 'outline') : ''}
 ${btn('Download PDF', 'pdf', 'download', 'outline')}${btn('Copy share message', 'copy', 'copy', 'primary')}</div>
 <small>Local preview links work on this computer only.</small>`
     : '<p>Archived revision · This quotation has been superseded.</p>'
 }`,
    true
  );
  d.quote = q;
}
function renewAccess(q, old) {
  const d = dialog(
    'Renew access',
    `<form><p>This will replace the existing access link.</p>${linkFields(q.access)}<div class="row end"><button class="primary">Create new link</button></div></form>`
  );
  d.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const next = await api('renew', { id: q.id, pin: f.pin.value, days: Number(f.days.value), imageDays: Number(f.imageDays.value) });
      old.close();
      d.close();
      detail(next);
    } catch (err) {
      report(err);
    }
  };
}
async function revise(q) {
  if (draft || state.draft) return toast('Finish your current draft before revising another quotation.');
  const data = q.data;
  draft = {
    revise: q.id,
    client: data.client,
    office: data.office.id,
    items: data.items.map(({ original, ...l }) => l),
    pin: q.access.pin,
    days: q.access.days,
    imageDays: q.access.imageDays,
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
    `<form><p>${reset ? 'Request a password reset from your administrator.' : 'Leave your name and contact details to request portal access.'} Your request will appear in the local administrator inbox.</p>
 ${textField(reset ? 'User ID' : 'Name and contact details', 'contact', reset ? $('#username').value : '', 'maxlength="250"')}
 <div class="row end"><button class="primary">${reset ? 'Request reset' : 'Request access'}</button></div></form>`
  );
  d.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('help', { kind, contact: e.target.contact.value });
      d.close();
      toast('Request saved for your administrator.');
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
    case 'back':
      if (d) return d.previous();
      if (needSave) await flush();
      return showPrevious();
    case 'add-rate':
      return addRate(items.find((p) => p.id === b.closest('[data-pid]').dataset.pid));
    case 'save-line-price': {
      const fields = b.closest('[data-line]').querySelectorAll('input');
      if ([...fields].every((f) => f.reportValidity()) && (await persistPrice(draft.items[i])))
        toast('Selling price confirmed and saved for everyone.');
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
    case 'renew':
      renewAccess(q, d);
      break;
    case 'revise':
      await revise(q);
      break;
    case 'copy': {
      const { message } = await api('share', { id: q.id });
      try {
        await navigator.clipboard.writeText(message);
        toast('Message copied. Paste it wherever you want to share it.');
      } catch {
        const p = dialog('Copy share message', '<textarea readonly rows="6"></textarea>');
        const input = p.querySelector('textarea');
        input.value = message;
        input.select();
      }
      break;
    }
    case 'pdf': {
      const r = await fetch('/api/pdf?id=' + q.id);
      if (!r.ok) throw Error((await r.json()).error);
      const a = document.createElement('a');
      a.download = q.number.replaceAll('/', '-') + '-r' + q.revision + '.pdf';
      a.href = URL.createObjectURL(await r.blob());
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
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
document.addEventListener('visibilitychange', () => {
  if (document.hidden && draft && needSave) flush().catch(report);
  if (!document.hidden && state?.user) activity();
  if (!document.hidden && state?.user && !document.querySelector('dialog[open]')) refreshShared().catch(report);
});
openSession().catch(() => lockScreen('Start the local SWM Rates Portal service and refresh this page.'));
