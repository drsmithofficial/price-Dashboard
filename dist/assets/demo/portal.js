import Decimal from './decimal.js';
import { catalogue, rates } from './catalogue.js';
import offices from './offices.js';

// These are public demonstration profiles, never real employee credentials.
const profiles = [
  { id: 'demo', name: 'Demo Owner', position: 'CEO', role: 'owner' },
  { id: 'employee', name: 'Demo Employee', position: 'Sales', role: 'employee' },
  { id: 'admin', name: 'Demo Admin', position: 'Administrator', role: 'admin' }
];
const storageKey = 'swm-rates-showcase-v1';
const day = 86400000;
let user;
let touched;
let data;
let previous;

function check(ok, message, status = 422) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
function read() {
  const text = localStorage.getItem(storageKey);
  if (data && previous === text) return;
  data = text ? JSON.parse(text) : { fixed: [], drafts: [], quotes: [], photos: [], overrides: {}, requests: [] };
  previous = text;
}
function commit(result) {
  try {
    const text = JSON.stringify(data);
    localStorage.setItem(storageKey, text);
    previous = text;
    return result;
  } catch {
    data = null;
    throw Error('Browser storage is full. Try a smaller photo or a different browser profile.');
  }
}
function visible(q) {
  return user.role !== 'employee' || q.staff === user.id;
}
function products() {
  return [...catalogue, ...data.fixed.filter((p) => p.category === 'Additional products')];
}
function rate(code) {
  const manual = data.overrides[code];
  check(Object.hasOwn(rates, code) || manual, 'Select a currency.');
  return { code, rate: String(manual || rates[code]), manual, source: manual ? 'Manual' : 'Sample' };
}
function price(p, fx, margin = 25) {
  const fixed = data.fixed.find((x) => x.id === p.id);
  const item = { id: p.id, category: p.category, name: p.name, shared: !!fixed, amount: null, margin: null };
  if (user.role !== 'employee') item.original = p.original ?? null;
  if (fixed) item.amount = new Decimal(fixed.amount).mul(fx.rate).div(fixed.rate).toFixed(2);
  else if (p.original) {
    check(Number.isSafeInteger(margin) && margin >= 15, 'Use a whole-number margin of at least 15%.');
    item.margin = margin;
    item.amount = new Decimal(p.original).mul(new Decimal(margin).plus(100)).mul(fx.rate).div(100).toFixed(2);
  }
  return item;
}
function line(item, fx, confirmations) {
  const name = item.name.trim();
  const existing = products().find((p) => (item.id ? p.id === item.id : p.name.toLowerCase() === name.toLowerCase()));
  const product = existing || { id: crypto.randomUUID(), name, category: 'Additional products' };
  check(name && (!item.id || existing), 'Select an item or enter its name.');
  const current = price(product, fx, item.margin ?? 25);
  if (current.amount === null) {
    check(/^[0-9]+(?:\.\d{1,2})?$/.test(item.amount) && Number(item.amount) > 0, 'Enter a positive selling price.');
    check(
      confirmations?.some(
        (c) => c.accepted && c.name === name && c.id === (item.id || '') && c.currency === fx.code && c.amount === String(item.amount)
      ),
      'Confirm the selling price.'
    );
    current.amount = new Decimal(item.amount).toFixed(2);
    current.shared = true;
    data.fixed.push({ ...product, amount: current.amount, rate: fx.rate });
  } else {
    check(item.amount === current.amount && current.margin === item.margin, 'Prices changed. Refresh the product list.', 409);
  }
  return { ...current, image: item.image || '' };
}
function summary(q) {
  return {
    id: q.id,
    number: q.number,
    revision: q.revision,
    staff: q.staff,
    created: q.created,
    client: q.data.client.name,
    author: q.data.author,
    currency: q.data.fx.code,
    count: q.data.items.length,
    current: q.current
  };
}
function session() {
  const totals = new Map();
  for (const { category } of products()) totals.set(category, (totals.get(category) || 0) + 1);
  return {
    user,
    offices,
    fx: Object.keys(rates).map(rate),
    categories: Array.from(totals, ([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
    draftCount: data.drafts.filter((d) => d.staff === user.id).length,
    quotes: data.quotes.filter(visible).map(summary),
    photoCount: data.photos.length,
    priceVersion: data.fixed.length,
    priceDeclaration: 'I confirm these selling prices are correct for this demo on this browser.'
  };
}
function access(days) {
  check(Number.isInteger(days) && days >= 1 && days <= 365, 'Choose 1 to 365 days.');
  const pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
  return { pin, days, created: Date.now(), expires: null };
}
function detail(q) {
  const value = structuredClone(q);
  delete value.access.pin;
  if (user.role === 'employee') for (const item of value.data.items) delete item.original;
  return value;
}
function draftIndex(b) {
  const i = data.drafts.findIndex((d) => d.draftId === b.draftId && d.staff === user.id && d.draftVersion === b.draftVersion);
  check(i >= 0, 'This draft changed. Reopen the drafts list.', 409);
  return i;
}
function save(b, fx) {
  const prior = data.quotes.find((q) => q.id === b.revise);
  if (b.revise) check(prior?.current && prior.staff === user.id, 'Only the creator can revise the current quotation.');
  const office = offices.find((o) => o.id === b.office);
  check(office && b.items.length && ['name', 'address', 'phone', 'email'].every((key) => b.client[key].trim()), 'Complete the quotation.');
  const items = b.items.map((p) => line(p, fx, b.confirmations));
  const now = new Date(Date.now() + 19800000);
  const year = now.getUTCFullYear() - (now.getUTCMonth() < 3 ? 1 : 0);
  const seq = data.quotes.filter((q) => q.revision === 1).length + 1;
  const quote = {
    id: (data.quotes[0]?.id || 0) + 1,
    number: prior?.number || 'SWM/' + year + '-' + String(year + 1).slice(-2) + '/' + String(seq).padStart(6, '0'),
    revision: (prior?.revision || 0) + 1,
    created: Date.now(),
    staff: user.id,
    current: true,
    access: access(b.days),
    data: { items, client: b.client, office, fx, author: user.name, position: user.position }
  };
  if (prior) prior.current = false;
  if (b.draftId) data.drafts.splice(draftIndex(b), 1);
  data.quotes.unshift(quote);
  return commit(detail(quote));
}

export function image(id) {
  const src = data?.photos.find((p) => p.id === id)?.src;
  return /^data:image\/(webp|png|jpeg);base64,/.test(src) ? src : '';
}
async function upload(file, name) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const id = crypto.randomUUID();
  read();
  data.photos.unshift({ id, name, src: canvas.toDataURL('image/webp', 0.72) });
  return commit({ id, name });
}

// Same request shapes as the installed app. No account, file or form is sent anywhere.
export async function request(route, body) {
  const [action, query] = route.split('?');
  const params = new URLSearchParams(query);
  const b = body instanceof File ? body : structuredClone(body || {});
  read();
  if (action === 'login') {
    const profile = profiles.find((p) => p.id === b.username.trim().toLowerCase());
    check(profile && b.password === 'SWMdemo', 'Incorrect demo ID or password.', 401);
    user = profile;
    touched = Date.now();
    return { sessionKey: '', imageKey: '' };
  }
  if (action === 'logout') {
    user = null;
    return {};
  }
  if (action === 'help') {
    data.requests.unshift({ id: data.requests.length + 1, kind: b.kind, contact: b.contact });
    return commit({});
  }
  check(user && Date.now() - touched <= 900000, 'Please sign in again.', 401);
  touched = Date.now();
  const drafts = data.drafts.filter((d) => d.staff === user.id);
  const q = data.quotes.find((q) => q.id === Number(b.id ?? params.get('id')));
  switch (action) {
    case 'session':
      return session();
    case 'activity':
      return {};
    case 'price-version':
      return { version: data.fixed.length };
    case 'prices': {
      const fx = rate(b.currency);
      return { fx, items: products().map((p) => price(p, fx, b.margins?.[p.id])) };
    }
    case 'fx':
      check(user.role !== 'employee' && b.code !== 'INR' && Object.hasOwn(rates, b.code), 'Choose a foreign currency.');
      check(!b.rate || (Number.isFinite(Number(b.rate)) && Number(b.rate) > 0), 'Enter a positive rate.');
      data.overrides[b.code] = b.rate || null;
      return commit(session());
    case 'confirm-price':
    case 'save': {
      const fx = rate(b.currency);
      check(fx.rate === b.rate, 'Exchange rate changed. Refresh the product list.', 409);
      // Only commit after every line and confirmation has been checked.
      data = structuredClone(data);
      try {
        return action === 'save' ? save(b, fx) : commit(line(b.item, fx, b.confirmations));
      } catch (err) {
        data = null;
        throw err;
      }
    }
    case 'drafts':
      return drafts.map((d) => ({
        id: d.draftId,
        updated: d.draftVersion,
        client: d.client.name,
        products: d.items.map((p) => p.name),
        count: d.items.length,
        currency: d.currency,
        revision: !!d.revise
      }));
    case 'draft': {
      if (!body) {
        const d = drafts.find((d) => d.draftId === params.get('id'));
        check(d, 'Reopen the drafts list.', 409);
        return structuredClone(d);
      }
      if (b.draftId) data.drafts.splice(draftIndex(b), 1);
      const ref = { draftId: b.draftId || crypto.randomUUID(), draftVersion: Math.max(Date.now(), (b.draftVersion || 0) + 1) };
      data.drafts.unshift({ ...b, ...ref, staff: user.id });
      return commit(ref);
    }
    case 'discard-draft':
      check(b.confirmed, 'Confirm before discarding.');
      data.drafts.splice(draftIndex(b), 1);
      return commit({});
    case 'clients':
      return data.quotes
        .filter(
          ({ data: { client } }) =>
            (b.phone.trim() && client.phone.replace(/\s/g, '') === b.phone.replace(/\s/g, '')) ||
            (b.email.trim() && client.email.trim().toLowerCase() === b.email.trim().toLowerCase())
        )
        .map(summary);
    case 'quotation-pins':
      return data.quotes.map(summary);
    case 'quotation-pin':
      return {
        pin: q.access.pin,
        status: !q.current ? 'archived' : q.access.expires && q.access.expires <= Date.now() ? 'expired' : 'current'
      };
    case 'quote':
      return detail(q);
    case 'renew':
    case 'validity': {
      check(q?.current && q.staff === user.id, 'Select your current quotation.');
      const next = access(b.days);
      if (action === 'renew') q.access = next;
      else {
        const old = q.access;
        check(old.created === b.created && old.days === b.previousDays, 'Reopen the quotation.', 409);
        if (old.expires) {
          const expires = old.expires + (b.days - old.days) * day;
          check(Math.min(old.expires, expires) > Date.now(), 'Select a later expiry date.');
          old.expires = expires;
        }
        old.days = b.days;
      }
      return commit(detail(q));
    }
    case 'share': {
      check(q?.current, 'Select the latest revision.');
      const expires = q.access.expires || Date.now() + q.access.days * day;
      check(expires > Date.now(), 'Renew the expired link.');
      const { makeLink } = await import('./link.js');
      const url = await makeLink(q, expires, image);
      // Another tab may have saved a draft or revised the quote during encryption.
      read();
      const latest = data.quotes.find((r) => r.id === q.id);
      check(
        latest?.current &&
          latest.access.pin === q.access.pin &&
          latest.access.days === q.access.days &&
          latest.access.expires === q.access.expires,
        'The quotation changed. Reopen it and share again.',
        409
      );
      latest.access.expires = expires;
      return commit({ url, expires });
    }
    case 'upload':
      return upload(b, params.get('name'));
    case 'photos': {
      const offset = Number(params.get('offset'));
      const list = data.photos.filter((p) => p.name.toLowerCase().includes(params.get('q').toLowerCase()));
      return { items: list.slice(offset, offset + 24).map(({ id, name }) => ({ id, name })), more: list.length > offset + 24 };
    }
    case 'lookup': {
      const { lookup } = await import('./lookup.js');
      return lookup(b, params.get('format'), products());
    }
    case 'requests':
      return structuredClone(data.requests);
    case 'reviewed': {
      const r = data.requests.find((r) => r.id === b.id);
      if (r) r.reviewedBy = user.name;
      return commit({});
    }
    default:
      throw Error('This action is unavailable in the demo.');
  }
}
