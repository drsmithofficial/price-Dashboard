import Decimal from 'decimal.js';
import { randomInt } from 'node:crypto';
import { get, all, run, atomic, token, seal, unseal, hash } from './store.mjs';
import { photo } from './photos.mjs';

export const day = 86400000;
export const allow = (ok, message = 'Request not allowed', status = 400) => {
  if (!ok) throw Object.assign(new Error(message), { status });
};
export const clean = (v) => (typeof v === 'string' ? v.trim() : '');
export const elevated = (u) => u.role === 'owner' || u.role === 'admin';
export function financialYear(ms) {
  const d = new Date(ms + 19800000);
  return d.getUTCFullYear() - (d.getUTCMonth() < 3 ? 1 : 0);
}
export const event = (staff, action, id = null) => run('INSERT INTO events VALUES(?,?,?,?)', Date.now(), staff, action, id);
const draftConflict = 'This draft was changed or closed elsewhere. Reopen Drafts to see the latest list.';
export function listDrafts(u) {
  return all('SELECT id,updated,payload FROM drafts WHERE staff=? ORDER BY updated DESC,id', u.id).map(({ id, updated, payload }) => {
    const d = JSON.parse(unseal(payload));
    return {
      id,
      updated,
      client: clean(d.client?.name),
      products: d.items.map((item) => clean(item?.name)).filter(Boolean),
      count: d.items.length,
      currency: clean(d.currency),
      revision: !!d.revise
    };
  });
}
export function readDraft(u, id) {
  const row = get('SELECT payload,updated FROM drafts WHERE staff=? AND id=?', u.id, clean(id));
  allow(row, draftConflict, 409);
  const data = JSON.parse(unseal(row.payload));
  if ('imageDays' in data) {
    delete data.pin;
    delete data.imageDays;
    data.days = '';
  }
  return { ...data, draftId: id, draftVersion: row.updated };
}
export function writeDraft(u, { draftId, draftVersion, ...data }) {
  allow(Array.isArray(data.items) && data.client && clean(data.currency), 'Invalid draft.');
  const payload = seal(JSON.stringify(data));
  if (draftId === null) {
    return get(
      'INSERT INTO drafts(staff,payload,updated) VALUES(?,?,?) RETURNING id AS draftId,updated AS draftVersion',
      u.id,
      payload,
      Date.now()
    );
  }
  allow(clean(draftId) && Number.isSafeInteger(draftVersion), 'Refresh the portal to use the new drafts list.', 409);
  const updated = get(
    `UPDATE drafts SET payload=?,updated=max(updated+1,?)
    WHERE staff=? AND id=? AND updated=? RETURNING id AS draftId,updated AS draftVersion`,
    payload,
    Date.now(),
    u.id,
    draftId,
    draftVersion
  );
  allow(updated, draftConflict, 409);
  return updated;
}
// Match the version the user actually saw. An old tab cannot overwrite, remove
// or revive a different version of this draft, even after it becomes a quote.
function finishDraft(u, { draftId, draftVersion }) {
  allow(clean(draftId) && Number.isSafeInteger(draftVersion), 'Choose a draft.');
  const result = run('DELETE FROM drafts WHERE staff=? AND id=? AND updated=?', u.id, draftId, draftVersion);
  allow(result.changes === 1, draftConflict, 409);
}
export function discardDraft(u, data) {
  allow(data.confirmed === true, 'Confirm that you want to discard this draft.');
  return atomic(() => {
    finishDraft(u, data);
    event(u.id, 'Discarded unsaved draft · ' + data.draftId);
    return { ok: true };
  });
}
export function currency(code) {
  const r = get('SELECT * FROM fx WHERE code=?', clean(code));
  allow(r, 'Choose a currency.');
  return { code: r.code, rate: r.manual || r.rate, source: r.code === 'INR' ? 'Base' : r.manual ? 'Manual' : 'Daily', asOf: r.updated };
}
export function price(p, fx, margin) {
  allow(Number.isSafeInteger(margin) && margin >= 15, 'Enter a whole-number margin of at least 15%.');
  return new Decimal(p.cost).mul(new Decimal(margin).plus(100)).mul(fx.rate).div(10000).toFixed(2);
}
export const priceDeclaration =
  'I confirm these selling prices are correct and will be used for all employees, admins and the owner in future quotations.';
const catalogSQL = `SELECT p.id,p.category,p.name,p.cost,c.amount AS fixed,c.rate AS fixedRate,c.currency AS fixedCurrency
  FROM products p LEFT JOIN confirmed_prices c ON c.product=p.id`;
function sellingPrice(p, fx, margin) {
  if (p.fixed) return fx.code === p.fixedCurrency ? p.fixed : new Decimal(p.fixed).mul(fx.rate).div(p.fixedRate).toFixed(2);
  return p.cost ? price(p, fx, margin) : null;
}
export function products(u, b) {
  const fx = currency(b.currency);
  return {
    fx,
    items: all(catalogSQL + ' ORDER BY p.name COLLATE NOCASE,p.id').map((p) => {
      const margin = p.fixed || !p.cost ? null : b.margins?.[p.id] ?? 25;
      return {
        id: p.id,
        category: p.category,
        name: p.name,
        margin,
        shared: !!p.fixed,
        amount: sellingPrice(p, fx, margin),
        ...(elevated(u) ? { original: p.cost === null ? null : p.cost / 100 } : {})
      };
    })
  };
}
function manual(value) {
  allow(
    /^\d+(?:\.\d{1,2})?$/.test(String(value)) && Number(value) > 0 && Number.isFinite(Number(value)),
    'Enter the final selling price with up to two decimals.'
  );
  return new Decimal(value).toFixed(2);
}
const identity = (value) => clean(value).normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
function line(l, fx, u, confirmations, adding = false) {
  let product = l.id ? get(catalogSQL + ' WHERE p.id=?', clean(l.id)) : null;
  allow(product || (!l.id && clean(l.name)), 'Select a product or enter its name.');
  if (!l.id) {
    const matches = all(catalogSQL).filter((p) => identity(p.name) === identity(l.name));
    allow(matches.length < 2, 'Several catalogue items share this name. Select a specific product.', 409);
    product = matches[0];
    allow(!product?.cost, 'This item has a catalogue rate. Select it from Product rates.', 409);
  }
  const image = clean(l.image);
  if (image) allow(get('SELECT 1 FROM photos WHERE id=?', image), 'Select a valid product photo.');
  const shared = !!product?.fixed;
  const missing = !shared && !product?.cost;
  if (adding && !missing) allow(false, 'A price already exists. Refresh the product list.', 409);
  const amount = missing ? manual(l.amount) : sellingPrice(product, fx, l.margin);
  allow(Number(amount) > 0, 'This price rounds to zero. Choose a different currency.');
  if (shared) {
    allow(
      manual(l.amount) === amount && l.margin == null,
      'This item already has a confirmed price. Refresh the product rates before saving.',
      409
    );
  } else if (!missing) allow(String(l.amount) === amount, 'Prices have changed. Refresh the product rates before saving.', 409);
  if (missing) {
    const name = product?.name || clean(l.name);
    allow(
      Array.isArray(confirmations) &&
        confirmations.some(
          (c) =>
            c.accepted === true &&
            c.currency === fx.code &&
            clean(c.id) === clean(l.id) &&
            clean(c.name) === name &&
            String(c.amount) === String(l.amount)
        ),
      'Confirm the new selling price before it is shared with all staff.',
      422
    );
    if (!product) {
      const id = 'CUSTOM-' + hash(identity(name)).slice(0, 12).toUpperCase();
      run("INSERT INTO products(id,category,name) VALUES(?, 'Additional products', ?)", id, name);
      product = { id, name };
    }
    run('INSERT INTO confirmed_prices VALUES(?,?,?,?,?,?,?)', product.id, amount, fx.code, fx.rate, u.id, Date.now(), priceDeclaration);
    event(u.id, 'Confirmed selling price · ' + product.id);
  }
  return {
    id: product.id,
    name: product.name,
    amount,
    shared: shared || missing,
    margin: shared || missing ? null : l.margin,
    image,
    original: product?.cost ? product.cost / 100 : null
  };
}
export function savePrice(u, b) {
  return atomic(() => {
    const fx = currency(b.currency);
    allow(b.rate === fx.rate, 'The exchange rate changed. Refresh the product rates.', 409);
    allow(b.item && typeof b.item === 'object', 'Select an item.');
    return line(b.item, fx, u, b.confirmations, true);
  });
}
export function validateLink(b) {
  allow(Number.isInteger(b.days) && b.days >= 1 && b.days <= 365, 'Enter 1 to 365 days.');
}
function createLink(id, b) {
  const pin = String(randomInt(1000000)).padStart(6, '0');
  run('INSERT INTO links(token,quote,pin,days,imageDays,created) VALUES(?,?,?,?,?,?)', token(), id, seal(pin), b.days, b.days, Date.now());
}
export function readQuote(id) {
  const q = get('SELECT * FROM quotes WHERE id=?', Number(id));
  allow(q, 'Quotation not found.', 404);
  q.data = JSON.parse(q.snapshot);
  delete q.snapshot;
  q.current = !get('SELECT 1 FROM quotes WHERE number=? AND revision>?', q.number, q.revision);
  return q;
}
export const latestLink = (id) => get('SELECT * FROM links WHERE quote=? AND revoked IS NULL ORDER BY rowid DESC LIMIT 1', id);
// All signed-in staff can recover a PIN without opening the rest of a colleague's quotation.
export function quotationPinList() {
  return all(`SELECT id,number,revision,created,
    NOT EXISTS(SELECT 1 FROM quotes n WHERE n.number=q.number AND n.revision>q.revision) AS current
    FROM quotes q ORDER BY id DESC`);
}
export function quotationPin(u, id) {
  allow(Number.isSafeInteger(id) && id > 0, 'Choose a saved quotation.');
  // Read only the latest issued PIN for this revision. Looking it up must not
  // start a link's validity period or reactivate a superseded quotation.
  const l = get('SELECT pin,revoked,start,days FROM links WHERE quote=? ORDER BY rowid DESC LIMIT 1', id);
  allow(l, 'No PIN found for this quotation.', 404);
  const status = l.revoked ? 'archived' : l.start && l.start + l.days * day <= Date.now() ? 'expired' : 'current';
  const pin = unseal(l.pin);
  event(u.id, 'Viewed quotation PIN', id);
  return { pin, status };
}
export function details(id, u) {
  const q = readQuote(id),
    l = latestLink(q.id);
  if (!elevated(u)) for (const item of q.data.items) delete item.original;
  if (l) q.access = { created: l.created, days: l.days, expires: l.start ? l.start + l.days * day : null };
  return q;
}
export async function save(u, b) {
  validateLink(b);
  allow(Array.isArray(b.items) && b.items.length, 'Add a product.');
  const client = {};
  for (const k of ['name', 'phone', 'email', 'address']) {
    client[k] = clean(b.client?.[k]);
    allow(client[k], 'Complete the client details.');
  }
  const office = get('SELECT * FROM offices WHERE id=?', clean(b.office));
  allow(office, 'Select an issuing office.');
  for (const img of new Set(b.items.map((l) => clean(l.image)).filter(Boolean))) {
    try {
      await photo(img);
    } catch {
      allow(false, 'An image is unavailable. Choose another photo or remove it.');
    }
  }
  return atomic(() => {
    const fx = currency(b.currency);
    allow(b.rate === fx.rate, 'The exchange rate changed. Refresh prices before saving.', 409);
    const data = { client, office, fx, items: b.items.map((l) => line(l, fx, u, b.confirmations)), author: u.name, position: u.position };
    const now = Date.now(),
      year = financialYear(now);
    let number,
      revision = 1;
    if (b.revise) {
      const prior = readQuote(b.revise);
      allow(prior.staff === u.id, 'Only the creator can revise this quotation.', 403);
      allow(prior.current, 'A newer revision already exists.', 409);
      number = prior.number;
      revision = prior.revision + 1;
      run('UPDATE links SET revoked=? WHERE quote=? AND revoked IS NULL', now, prior.id);
    } else {
      const { n } = get('INSERT INTO series VALUES(?,1) ON CONFLICT(year) DO UPDATE SET n=n+1 RETURNING n', year);
      number = 'SWM/' + year + '-' + String(year + 1).slice(-2) + '/' + String(n).padStart(6, '0');
    }
    const id = run(
      'INSERT INTO quotes(number,revision,staff,created,client,phone,email,snapshot) VALUES(?,?,?,?,?,?,?,?)',
      number,
      revision,
      u.id,
      now,
      client.name,
      client.phone.replace(/\s/g, ''),
      client.email.toLowerCase(),
      JSON.stringify(data)
    ).lastInsertRowid;
    createLink(id, b);
    if (b.draftId != null) finishDraft(u, b);
    event(u.id, b.revise ? 'Revised' : 'Created', id);
    return details(id, u);
  });
}
export function editValidity(u, b) {
  validateLink(b);
  return atomic(() => {
    const q = readQuote(b.id);
    allow(q.staff === u.id && q.current, 'Only the creator can edit the latest quotation link.', 403);
    const link = latestLink(q.id);
    allow(link && link.created === b.created && link.days === b.previousDays, 'The link has changed. Reopen the quotation.', 409);
    if (link.start) {
      const now = Date.now();
      allow(link.start + link.days * day > now, 'This link has expired. Choose Renew access.', 409);
      allow(link.start + b.days * day > now, 'Choose a longer period. This date has already passed.');
    }
    if (link.days !== b.days) {
      // Only an explicit change aligns older image settings with the original share date.
      run('UPDATE links SET days=?,imageDays=?,imagesStart=start WHERE token=?', b.days, b.days, link.token);
      event(u.id, `Updated link validity from ${link.days} to ${b.days} days`, q.id);
    }
    return details(q.id, u);
  });
}
export function renew(u, b) {
  const q = readQuote(b.id);
  allow(q.staff === u.id && q.current, 'Only the creator can renew the latest quotation.', 403);
  validateLink(b);
  atomic(() => {
    run('UPDATE links SET revoked=? WHERE quote=? AND revoked IS NULL', Date.now(), q.id);
    createLink(q.id, b);
    event(u.id, 'Renewed access', q.id);
  });
  return details(q.id, u);
}
export function history(u, term) {
  const params = [];
  let condition = '1';
  if (term) {
    condition = '(phone=? OR email=?)';
    params.push(clean(term.phone).replace(/\s/g, ''), clean(term.email).toLowerCase());
  } else if (!elevated(u)) {
    condition = 'staff=?';
    params.push(u.id);
  }
  return all(
    `SELECT id,number,revision,created,client,staff,
    json_extract(snapshot,'$.author') author,json_extract(snapshot,'$.fx.code') currency,
    json_array_length(snapshot,'$.items') count FROM quotes WHERE ${condition} ORDER BY id DESC`,
    ...params
  );
}
export function activeLink(t, image = false) {
  const l = get('SELECT * FROM links WHERE token=?', t);
  allow(l, 'Link unavailable.', 404);
  const expires = l.start + l.days * day;
  // Respect shorter photo access periods on quotations shared before this update.
  const until = image && l.imagesStart ? Math.min(expires, l.imagesStart + l.imageDays * day) : expires;
  allow(l.start && until > Date.now() && !l.revoked, 'This link is no longer valid. Please request a new link.', 410);
  return { ...l, expires: until };
}
export function shareLink(id, staff) {
  const l = latestLink(id);
  allow(l, 'Use the latest quotation.', 409);
  const now = Date.now();
  allow(!l.start || l.start + l.days * day > now, 'This link has expired. The creator can renew access.');
  if (!l.start) run('UPDATE links SET start=?,imagesStart=COALESCE(imagesStart,?) WHERE token=?', now, now, l.token);
  event(staff, 'Shared', id);
  return { token: l.token, expires: (l.start || now) + l.days * day };
}
