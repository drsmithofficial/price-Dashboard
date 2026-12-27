import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { randomInt } from 'node:crypto';
import { get, all, run, token, hash, seal, unseal, matches, passwordHash, refreshRates } from './store.mjs';
import {
  allow,
  clean,
  day,
  products,
  details,
  readQuote,
  history,
  save,
  renew,
  expose,
  elevated,
  activeLink,
  event,
  savePrice,
  priceDeclaration
} from './quotes.mjs';
import { photo, upload } from './photos.mjs';
import { lookup } from './lookup.mjs';
import { documentHtml, lock, pdf } from './document.mjs';

export const port = Number(process.env.SWM_PORT || 4317);
const origin = 'http://127.0.0.1:' + port;
const dashboard = '/dist/dashboard/index.html';
const types = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};
const assets =
  /^\/dist\/assets\/(portal\/[a-z\d.-]+|css\/plugins\/jsvectormap.min.css|js\/plugins\/(jsvectormap|popper).min.js|js\/pages\/(dashboard-map|india-gulf-map).js|images\/map\/(earth|india-gulf).webp)$/;
const idle = 15 * 60 * 1000;
const dummy = passwordHash(token());
const failures = new Map();
// A duplicate-contact lookup grants the current session access only to the matching client records.
const clientGrants = new Map();
function throttle(key, pass) {
  const now = Date.now();
  const prev = failures.get(key);
  const info = prev && prev.until > now ? prev : { count: 0, until: now + 60000 };
  allow(info.count < 8, 'Too many attempts. Try again in a minute.', 429);
  if (pass === true) failures.delete(key);
  if (pass === false) {
    info.count++;
    failures.set(key, info);
  }
}
async function body(req, max = 2000000) {
  const parts = [];
  let size = 0;
  for await (const data of req) {
    size += data.length;
    allow(size <= max, 'File or form too large.', 413);
    parts.push(data);
  }
  return Buffer.concat(parts);
}
function cookie(req, key) {
  return (
    (req.headers.cookie || '')
      .split('; ')
      .find((s) => s.startsWith(key + '='))
      ?.slice(key.length + 1) || ''
  );
}
function session(req) {
  const sid = hash(cookie(req, 'swm'));
  const u = get(
    'SELECT u.id,u.name,u.position,u.role FROM sessions s JOIN users u ON u.id=s.staff WHERE s.id=? AND s.touched>?',
    sid,
    Date.now() - idle
  );
  if (u) run('UPDATE sessions SET touched=? WHERE id=?', Date.now(), sid);
  return u;
}
function offices() {
  return all('SELECT id,label,address FROM offices ORDER BY label');
}
function bootstrap(u) {
  const fx = all('SELECT code,COALESCE(manual,rate) rate,updated,manual FROM fx ORDER BY code');
  const categories = all('SELECT category,count(*) count FROM products GROUP BY category ORDER BY count DESC');
  const draft = get('SELECT updated FROM drafts WHERE staff=? AND payload IS NOT NULL', u.id);
  return {
    user: u,
    fx,
    categories,
    draft,
    offices: offices(),
    quotes: history(u),
    photoCount: get('SELECT count(*) n FROM photos').n,
    priceDeclaration,
    priceVersion: get('SELECT count(*) n FROM confirmed_prices').n
  };
}
async function request(req, res) {
  const url = new URL(req.url, origin);
  const path = url.pathname;
  const post = req.method === 'POST';
  const send = (data, type = 'application/json', code = 200) => {
    res.writeHead(code, { 'Content-Type': type });
    res.end(type === 'application/json' ? JSON.stringify(data) : data);
  };
  const html = (page, status = 200) => send(page, 'text/html; charset=utf-8', status);
  const go = (href) => {
    res.writeHead(303, { Location: href });
    res.end();
  };
  const setCookie = (key, value, scope) =>
    res.setHeader('Set-Cookie', key + '=' + value + '; HttpOnly; SameSite=Strict; Path=' + scope + (value ? '' : '; Max-Age=0'));
  res.setHeader('Cache-Control', 'no-store');
  // A same-origin PIN form needs its Origin header. No external site receives the link.
  res.setHeader('Referrer-Policy', path.startsWith('/view/') ? 'same-origin' : 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
  );
  allow(req.headers.host === '127.0.0.1:' + port || req.headers.host === 'localhost:' + port, 'Use the local portal address.', 403);
  if (req.headers.host !== '127.0.0.1:' + port) return go(origin + path);
  allow(!post || !req.headers.origin || req.headers.origin === origin, 'Open the portal on this computer.', 403);
  if (!post && ['/', '/index.html', '/dist/index.html'].includes(path)) return go(dashboard);
  if (!post && (path === dashboard || assets.test(path))) {
    const data = await readFile(new URL('..' + path, import.meta.url));
    if (path !== dashboard) res.setHeader('Cache-Control', 'private,max-age=60');
    return send(data, types[extname(path)]);
  }
  const shared = path.match(/^\/view\/([\w-]{43})(?:\/(\d+))?$/);
  if (shared) {
    const [, t, item] = shared;
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
    );
    const l = activeLink(t, item !== undefined);
    if (post) {
      throttle(t);
      const ok = new URLSearchParams((await body(req, 200)).toString()).get('pin') === unseal(l.pin);
      throttle(t, ok);
      if (!ok) return html(lock('Incorrect PIN. Please try again.'), 401);
      const sessionId = token();
      run('INSERT INTO visits VALUES(?,?,?)', hash(sessionId), t, Date.now() + day);
      setCookie('viewer', sessionId, '/view/' + t);
      return go(path);
    }
    if (!get('SELECT 1 FROM visits WHERE id=? AND link=? AND expires>?', hash(cookie(req, 'viewer')), t, Date.now())) return html(lock());
    return html(await documentHtml(readQuote(l.quote), origin + '/view/' + t, item === undefined ? null : Number(item)));
  }
  allow(path.startsWith('/api/'), 'Not found', 404);
  const action = req.method + ' ' + path.slice(5);
  if (post) allow(req.headers['x-swm'] === '1', 'Please open the portal to continue.', 403);
  let b = {};
  if (post && action !== 'POST upload' && action !== 'POST lookup') {
    const raw = await body(req);
    try {
      b = JSON.parse(raw.toString() || '{}');
    } catch {
      allow(false, 'Invalid form.');
    }
    allow(b && typeof b === 'object', 'Invalid form.');
  }
  if (action === 'POST login') {
    const key = 'login:' + clean(b.username).toLowerCase();
    throttle(key);
    const u = get('SELECT id,verifier FROM users WHERE id=?', key.slice(6));
    const ok = matches(String(b.password || ''), u?.verifier || dummy) && !!u;
    throttle(key, ok);
    allow(ok, 'Incorrect user ID or password.', 401);
    const id = token();
    run('INSERT INTO sessions VALUES(?,?,?)', hash(id), u.id, Date.now());
    setCookie('swm', id, '/api');
    event(u.id, 'Signed in');
    return send({ ok: true });
  }
  if (action === 'POST logout') {
    run('DELETE FROM sessions WHERE id=?', hash(cookie(req, 'swm')));
    setCookie('swm', '', '/api');
    return send({ ok: true });
  }
  if (action === 'POST help') {
    const contact = clean(b.contact);
    allow(['Access', 'Password reset'].includes(b.kind) && contact && contact.length <= 250, 'Enter your user ID or contact details.');
    throttle('help', false);
    if (!get('SELECT id FROM requests WHERE contact=? AND kind=? AND reviewedBy IS NULL', contact, b.kind))
      run('INSERT INTO requests(created,kind,contact) VALUES(?,?,?)', Date.now(), b.kind, contact);
    return send({ ok: true });
  }
  const u = session(req);
  if (action === 'GET session') return send(u ? bootstrap(u) : { user: null });
  allow(u, 'Session expired. Sign in again.', 401);
  const sid = hash(cookie(req, 'swm'));
  if (['GET quote', 'GET pdf', 'POST share'].includes(action)) {
    const id = Number(action === 'POST share' ? b.id : url.searchParams.get('id'));
    allow(Number.isSafeInteger(id) && id > 0, 'Select a quotation.');
    const grant = clientGrants.get(sid);
    allow(
      elevated(u) ||
        get('SELECT 1 FROM quotes WHERE id=? AND staff=?', id, u.id) ||
        (grant && grant.until > Date.now() && grant.ids.has(id)),
      'This quotation is outside your history.',
      403
    );
  }
  switch (action) {
    case 'GET requests':
      allow(elevated(u), 'Administrator access required.', 403);
      return send(all('SELECT * FROM requests ORDER BY id DESC'));
    case 'POST reviewed':
      allow(elevated(u), 'Administrator access required.', 403);
      run('UPDATE requests SET reviewedBy=? WHERE id=? AND reviewedBy IS NULL', u.id, b.id);
      return send({ ok: true });
    case 'POST activity':
      return send({ ok: true });
    case 'POST prices':
      return send(products(u, b));
    case 'POST confirm-price':
      return send(savePrice(u, b));
    case 'GET price-version':
      return send(get('SELECT count(*) AS version FROM confirmed_prices'));
    case 'POST lookup':
      return send(await lookup(await body(req, 15 * 1024 * 1024), url.searchParams.get('format')));
    case 'POST fx': {
      allow(elevated(u), 'Administrator access required.', 403);
      allow(b.code !== 'INR' && get('SELECT 1 FROM fx WHERE code=?', b.code), 'Choose a foreign currency.');
      const rate = clean(b.rate) || null;
      allow(rate === null || (/^\d*\.?\d+$/.test(rate) && Number(rate) > 0 && Number.isFinite(Number(rate))), 'Enter a positive rate.');
      run('UPDATE fx SET manual=? WHERE code=?', rate, b.code);
      run('INSERT INTO fx_log VALUES(?,?,?,?)', Date.now(), b.code, rate, u.id);
      return send(bootstrap(u));
    }
    case 'GET pin':
      return send({ pin: String(randomInt(100000, 1000000)) });
    case 'GET draft': {
      const draft = get('SELECT payload FROM drafts WHERE staff=?', u.id);
      return send(draft?.payload ? JSON.parse(unseal(draft.payload)) : null);
    }
    case 'POST draft': {
      run(
        'INSERT INTO drafts VALUES(?,?,?) ON CONFLICT(staff) DO UPDATE SET payload=excluded.payload,updated=excluded.updated',
        u.id,
        seal(JSON.stringify(b)),
        Date.now()
      );
      return send({ ok: true });
    }
    case 'POST clients': {
      const records = history(u, b);
      if (!elevated(u)) clientGrants.set(sid, { ids: new Set(records.map((r) => r.id)), until: Date.now() + idle });
      return send(records);
    }
    case 'GET quote':
      return send(details(url.searchParams.get('id'), u));
    case 'POST save':
      return send(await save(u, b));
    case 'POST renew':
      return send(renew(u, b));
    case 'POST share': {
      const { q, l } = expose(b.id, u.id, 'share');
      return send({
        message:
          'Price quotation ' +
          q.number +
          '\n' +
          origin +
          '/view/' +
          l.token +
          '\nPIN: ' +
          unseal(l.pin) +
          '\nValid until ' +
          new Date((l.start || Date.now()) + l.days * day).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) +
          ' IST'
      });
    }
    case 'GET pdf': {
      const { q, l } = expose(url.searchParams.get('id'), u.id, 'pdf');
      const buffer = await pdf(q, origin + '/view/' + l.token);
      res.setHeader('Content-Disposition', 'attachment; filename="' + q.number.replaceAll('/', '-') + '-r' + q.revision + '.pdf"');
      return send(buffer, 'application/pdf');
    }
    case 'GET photos': {
      const term = (url.searchParams.get('q') || '').trim();
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
      const rows = all(
        'SELECT id,name,media FROM photos WHERE instr(lower(name),lower(?))>0 ORDER BY staff IS NULL, added DESC, rowid LIMIT 25 OFFSET ?',
        term,
        offset
      );
      return send({ items: rows.slice(0, 24), more: rows.length > 24 });
    }
    case 'GET image': {
      try {
        return send(await photo(url.searchParams.get('id'), url.searchParams.has('small')), 'image/webp');
      } catch {
        allow(false, 'Image unavailable.', 404);
      }
      break;
    }
    case 'POST upload': {
      const name = clean(url.searchParams.get('name'));
      allow(name, 'Enter a product name first.');
      const bytes = await body(req, 10 * 1024 * 1024);
      try {
        return send(await upload(name, bytes, u.id));
      } catch {
        allow(false, 'Use a valid PNG, JPEG, AVIF or WebP image under 10 MB.');
      }
      break;
    }
    default:
      allow(false, 'Not found', 404);
  }
}
export function serve() {
  const app = createServer((req, res) =>
    request(req, res).catch((err) => {
      const code = err.status || 500;
      const message = err.status ? err.message : 'The request could not be completed. Try again.';
      if (!err.status) console.error('Request failed:', err.name, err.code || '', err.stack?.split('\n')[1]);
      if (res.headersSent) return res.end();
      const view = req.url.startsWith('/view/');
      res.writeHead(code, { 'Content-Type': view ? 'text/html; charset=utf-8' : 'application/json' });
      res.end(view ? lock(message, code === 429) : JSON.stringify({ error: message }));
    })
  );
  return app.listen(port, '127.0.0.1', () => console.log('SWM Rates Portal · ' + origin + dashboard));
}
if (import.meta.main) {
  serve();
  const maintain = () => {
    const now = Date.now();
    for (const [key, info] of [...clientGrants, ...failures])
      if (info.until <= now) {
        clientGrants.delete(key);
        failures.delete(key);
      }
    run('DELETE FROM sessions WHERE touched<=?', now - idle);
    run('DELETE FROM visits WHERE expires<=?', now);
    if ((get('SELECT max(updated) last FROM fx').last || 0) + day < now)
      refreshRates().catch(() => console.warn('Using the last saved exchange rates.'));
  };
  maintain();
  setInterval(maintain, 3600000).unref();
}
