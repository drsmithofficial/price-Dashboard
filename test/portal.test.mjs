import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomInt } from 'node:crypto';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { utils, write } from '@e965/xlsx';
import { launch } from '../server/launch.mjs';

const dir = mkdtempSync(join(tmpdir(), 'swm-tests-'));
process.env.SWM_DATA = dir;
process.env.SWM_PORT = String(randomInt(20000, 30000));
const { serve, port } = await import('../server/app.mjs');
const { get, run, passwordHash, db, token, seal, unseal, hash, importProducts } = await import('../server/store.mjs');
const { financialYear, day } = await import('../server/quotes.mjs');
const password = token();
for (const role of ['owner', 'employee', 'admin'])
  run('INSERT INTO users VALUES(?,?,?,?,?)', role, 'Test ' + role, 'Staff', role, passwordHash(password));
run("INSERT INTO offices VALUES('Test','Test, Delhi','Full address, Delhi')");
run("INSERT INTO fx VALUES('AED','0.04',?,NULL)", Date.now());
importProducts([
  { sheet: 'ME', code: 'item1', row: 1, cost: 100, name: 'Monitor @18% (M)' },
  { sheet: 'HF', code: 'item2', row: 2, cost: null, name: 'Test Bed' }
]);
const app = serve();
await once(app, 'listening');
const base = 'http://127.0.0.1:' + port;
after(async () => {
  app.closeAllConnections();
  app.close();
  db.close();
  for (const name of ['portal.sqlite', 'portal.sqlite-wal', 'portal.sqlite-shm', 'portal.key'])
    if (existsSync(join(dir, name))) unlinkSync(join(dir, name));
  rmdirSync(dir);
});
async function request(route, auth, data, expected = 200) {
  const r = await fetch(base + '/api/' + route, {
    method: data ? 'POST' : 'GET',
    headers: { 'X-SWM': '1', ...auth },
    body: data ? JSON.stringify(data) : undefined
  });
  const json = await r.json();
  assert.equal(r.status, expected, json?.error || route);
  if (route === 'login' && r.ok) return { cookie: r.headers.get('set-cookie').split(';')[0], 'X-SWM-Session': json.sessionKey };
  return json;
}
const login = (user) => request('login', '', { username: user, password });
async function assertSignedOut(page) {
  await page.waitForSelector('#login');
  assert.ok(await page.locator('#workspace').isHidden());
  assert.equal(await page.inputValue('#username'), '');
  assert.equal(await page.inputValue('#password'), '');
  assert.equal((await (await page.request.get(base + '/api/session')).json()).user, null);
}
async function signInAs(page, user) {
  await assertSignedOut(page);
  await page.fill('#username', user);
  await page.fill('#password', password);
  await page.click('#login [type=submit]');
  await page.waitForSelector('.groups');
  assert.ok((await page.innerText('.who')).includes('Test ' + user));
}
const editor = {
  confirmations: [{ id: 'item2', name: 'Test Bed', currency: 'INR', amount: '567', accepted: true }],
  client: { name: 'Customer', email: 'A@B', phone: 'ABC', address: 'New Delhi' },
  items: [
    { id: 'item1', amount: '125.00', margin: 25 },
    { id: 'item2', amount: '567' }
  ],
  rate: '1',
  currency: 'INR',
  office: 'Test',
  days: 2
};
test('Financial year starts at midnight in India on April 1', () => {
  assert.equal(financialYear(Date.parse('2027-03-31T18:29:59Z')), 2026);
  assert.equal(financialYear(Date.parse('2027-03-31T18:30:00Z')), 2027);
});
test('Account protection, manual rates and price calculations', async () => {
  await request('login', '', { username: 'owner', password: 'incorrect' }, 401);
  await request('prices', '', { currency: 'INR' }, 401);
  for (const p of ['/server/store.mjs', '/portal.sqlite', '/dist/dashboard/../server/app.mjs'])
    assert.equal((await fetch(base + p)).status, 404);
  const owner = await login('owner'),
    staff = await login('employee'),
    admin = await login('admin');
  const cookieOnly = { cookie: owner.cookie };
  assert.deepEqual(await request('session', cookieOnly), { user: null });
  await request('requests', cookieOnly, undefined, 401);
  await request('requests', { ...owner, cookie: staff.cookie }, undefined, 401);
  await request('requests', { ...owner, 'X-SWM-Session': hash(owner['X-SWM-Session']) }, undefined, 401);
  const otherTab = await request('login', cookieOnly, { username: 'employee', password });
  assert.equal(otherTab.cookie, owner.cookie);
  assert.equal((await request('session', otherTab)).user.id, 'employee');
  await request('logout', otherTab, {});
  assert.deepEqual(await request('session', otherTab), { user: null });
  assert.equal((await request('session', owner)).user.id, 'owner');
  await request('help', '', { contact: 'employee', kind: 'Password reset' });
  await request('requests', staff, undefined, 403);
  const inbox = await request('requests', owner);
  assert.equal(inbox[0].contact, 'employee');
  await request('reviewed', owner, { id: inbox[0].id });
  assert.equal((await request('requests', admin))[0].reviewedBy, 'owner');
  const prices = (c, m = 25) => request('prices', c, { currency: 'AED', margins: { item1: m } });
  assert.equal((await prices(owner)).items[0].original, 100);
  assert.equal((await prices(admin)).items[0].original, 100);
  const list = (await prices(staff)).items;
  assert.equal(list[0].amount, '5.00');
  assert.equal(Object.hasOwn(list[0], 'original'), false);
  assert.equal(list[1].amount, null);
  await request('fx', staff, { code: 'AED', rate: '0.1' }, 403);
  await request('fx', admin, { code: 'AED', rate: '0.1' });
  assert.equal((await prices(staff, 16)).items[0].amount, '11.60');
  assert.equal((await prices(staff, 117)).items[0].amount, '21.70');
  await request('fx', owner, { code: 'AED', rate: '' });
  await request('prices', staff, { currency: 'AED', margins: { item1: 14 } }, 400);
  await request('save', staff, { ...editor, rate: '2' }, 409);
  await request('save', staff, { ...editor, items: [{ id: 'item1', amount: '1.00', margin: 25 }] }, 409);
  run('UPDATE sessions SET touched=0 WHERE staff=?', 'employee');
  await request('prices', staff, { currency: 'INR' }, 401);
});
test('Draft, client warning, protected quotes, renewal, immutable revision and expiry', async () => {
  const staff = await login('employee'),
    admin = await login('admin');
  const ref = await request('draft', staff, { ...editor, draftId: null });
  assert.deepEqual(await request('draft?id=' + ref.draftId, staff), { ...editor, ...ref });
  await request('save', staff, { ...editor, ...ref, confirmations: [] }, 422);
  assert.equal((await request('drafts', staff)).length, 1);
  assert.equal(get('SELECT count(*) n FROM confirmed_prices').n, 0);
  const q = await request('save', staff, { ...editor, ...ref });
  const bed = (await request('prices', admin, { currency: 'INR', margins: { item2: 50 } })).items.find((p) => p.id === 'item2');
  assert.equal(bed.shared, true);
  assert.equal(bed.amount, '567.00');
  assert.equal(bed.margin, null);
  assert.equal(get('select confirmedBy from confirmed_prices where product=?', 'item2').confirmedBy, 'employee');
  await request('save', staff, { ...editor, items: [{ id: 'item2', amount: '500' }] }, 409);
  assert.equal(q.revision, 1);
  assert.match(q.number, /000001$/);
  assert.equal(q.data.items[1].amount, '567.00');
  assert.equal(q.data.items[0].original, undefined);
  assert.equal((await request('drafts', staff)).length, 0);
  await request('discard-draft', staff, { ...ref, confirmed: true }, 409);
  assert.equal((await request('clients', staff, { email: 'a@b' })).length, 1);
  assert.equal((await request('session', admin)).quotes.length, 1);
  assert.equal((await request('renew', admin, { ...editor, id: q.id }, 403)).error.includes('creator'), true);
  for (const days of [0, 1.5, 366, undefined]) await request('save', staff, { ...editor, days }, 400);
  const { pin } = await request('quotation-pin', staff, { id: q.id });
  assert.match(pin, /^\d{6}$/);
  assert.equal('pin' in q.access, false);
  await request('pdf?id=' + q.id, staff, undefined, 404);
  const result = await request('share', staff, { id: q.id });
  assert.deepEqual(Object.keys(result).sort(), ['expires', 'url']);
  const link = result.url;
  assert.match(link, /\/view\/[\w-]{43}$/);
  assert.equal(result.expires, get('SELECT start FROM links WHERE quote=?', q.id).start + 2 * day);
  assert.deepEqual(await request('share', staff, { id: q.id }), result);
  const settings = { id: q.id, created: q.access.created, previousDays: 2, days: 4 };
  await request('validity', '', settings, 401);
  await request('validity', admin, settings, 403);
  for (const days of [0, 366, 1.5]) await request('validity', staff, { ...settings, days }, 400);
  const prior = get('SELECT * FROM links WHERE quote=?', q.id);
  // The older portal issued a viewer cookie and started photo access independently.
  const visitor = token();
  run('INSERT INTO visits VALUES(?,?,?)', hash(visitor), prior.token, Date.now() + day);
  run('UPDATE links SET imagesStart=start-60000,imageDays=1 WHERE quote=?', q.id);
  for (const suffix of ['', '/0']) {
    const oldView = await fetch(link + suffix, { headers: { cookie: 'viewer=' + visitor } });
    assert.match(await oldView.text(), /Enter the six-digit PIN/);
  }
  const changed = await request('validity', staff, settings);
  assert.equal(changed.access.expires, prior.start + 4 * day);
  assert.equal(changed.revision, q.revision);
  assert.deepEqual(changed.data, q.data);
  const updated = get('SELECT * FROM links WHERE quote=?', q.id);
  assert.equal(updated.pin, prior.pin);
  assert.equal(updated.imagesStart, prior.start);
  assert.equal(updated.imageDays, 4);
  assert.equal((await request('share', staff, { id: q.id })).url, link);
  await request('validity', staff, settings, 409);
  const locked = await fetch(link);
  assert.equal(locked.headers.get('cache-control'), 'no-store');
  const lockedHtml = await locked.text();
  assert.match(lockedHtml, /Enter the six-digit PIN/);
  assert.doesNotMatch(lockedHtml, /Customer|New Delhi|125\.00|CONFIDENTIAL|<table>/);
  const postPin = (value) => fetch(link, { method: 'POST', body: new URLSearchParams({ pin: value }) });
  assert.equal((await postPin('')).status, 401);
  assert.equal((await postPin(pin === '999999' ? '000000' : '999999')).status, 401);
  const grant = await postPin(pin);
  assert.equal(grant.status, 200);
  assert.equal(grant.headers.get('set-cookie'), null);
  const text = await grant.text();
  assert.match(text, /125\.00/);
  assert.match(text, /CONFIDENTIAL/);
  assert.doesNotMatch(text, /original|margin:25%|100.00<|@18%/);
  assert.match(await (await fetch(link)).text(), /Enter the six-digit PIN/);
  for (let i = 0; i < 8; i++) assert.equal((await postPin('invalid')).status, 401);
  assert.equal((await postPin(pin)).status, 429);
  await request('renew', staff, { id: q.id, days: 3 });
  await request('validity', staff, { ...settings, previousDays: 3 }, 409);
  assert.equal((await fetch(link)).status, 410);
  const { url: newLink } = await request('share', staff, { id: q.id });
  assert.notEqual(newLink, link);
  // Verify PIN display and copying with a leading-zero fixture.
  run('UPDATE links SET pin=? WHERE quote=? AND revoked IS NULL', seal('002345'), q.id);
  await request('save', admin, { ...editor, revise: q.id }, 403);
  const next = await request('save', staff, { ...editor, revise: q.id });
  assert.equal(next.number, q.number);
  assert.equal(next.revision, 2);
  assert.equal((await fetch(newLink)).status, 410);
  assert.equal((await request('quote?id=' + q.id, staff)).current, false);
  await request('save', staff, { ...editor, revise: q.id }, 409);
  const last = await request('share', staff, { id: next.id });
  run('UPDATE links SET start=? WHERE quote=?', Date.now() - day * 4, next.id);
  await request('validity', staff, { id: next.id, previousDays: next.access.days, created: next.access.created, days: 10 }, 409);
  assert.equal((await fetch(last.url)).status, 410);
  assert.equal((await fetch(last.url, { method: 'POST', body: new URLSearchParams({ pin }) })).status, 410);
});
test('All signed-in staff can retrieve PINs, without sharing the quotation or changing link validity', async () => {
  run('INSERT INTO users VALUES(?,?,?,?,?)', 'colleague', 'Another employee', 'Sales', 'employee', passwordHash(password));
  const other = await login('colleague');
  await request('quotation-pins', '', undefined, 401);
  await request('quotation-pin', '', { id: 1 }, 401);
  const rows = await request('quotation-pins', other);
  assert.equal(rows.length, 2);
  assert.ok(rows.every((q) => !('pin' in q) && !('client' in q) && !('staff' in q)));
  assert.deepEqual((await request('session', other)).quotes, []);
  const current = rows.find((q) => q.current),
    archived = rows.find((q) => !q.current);
  await request('quote?id=' + current.id, other, undefined, 403);
  await request('quotation-pin', other, { id: 999999 }, 404);
  const before = get('SELECT start,imagesStart,revoked FROM links WHERE quote=? AND revoked IS NULL', current.id);
  for (const who of [other, await login('employee'), await login('owner'), await login('admin')]) {
    const expected = unseal(get('SELECT pin FROM links WHERE quote=? AND revoked IS NULL', current.id).pin);
    assert.deepEqual(await request('quotation-pin', who, { id: current.id }), { pin: expected, status: 'expired' });
    assert.deepEqual(await request('quotation-pin', who, { id: archived.id }), { pin: '002345', status: 'archived' });
  }
  assert.deepEqual(get('SELECT start,imagesStart,revoked FROM links WHERE quote=? AND revoked IS NULL', current.id), before);
  assert.equal(get("SELECT count(*) n FROM events WHERE staff='colleague' AND action='Viewed quotation PIN'").n, 2);
});
test('Separate drafts, account isolation, stale tabs and discard without touching saved history', async () => {
  const staff = await login('employee'),
    admin = await login('admin');
  const saved = await request('session', staff);
  const start = (name) => request('draft', staff, { ...editor, draftId: null, client: { ...editor.client, name } });
  const one = await start('First client'),
    two = await start('Second client');
  assert.notEqual(one.draftId, two.draftId);
  assert.equal((await request('session', staff)).draftCount, 2);
  assert.deepEqual(await request('drafts', admin), []);
  await request('drafts', '', undefined, 401);
  await request('draft?id=' + one.draftId, admin, undefined, 409);
  await request('discard-draft', admin, { ...one, confirmed: true }, 409);
  await request('draft', admin, { ...editor, ...one }, 409);
  await request('discard-draft', staff, one, 400);
  const current = await request('draft', staff, { ...editor, ...one });
  assert.equal(current.draftId, one.draftId);
  assert.ok(current.draftVersion > one.draftVersion);
  await request('discard-draft', staff, { ...one, confirmed: true }, 409);
  await request('save', staff, { ...editor, ...one }, 409);
  const list = await request('drafts', staff);
  assert.equal(list.length, 2);
  assert.equal(list[0].id, current.draftId);
  assert.ok(list.every((row) => !('pin' in row)));
  await request('discard-draft', staff, { ...current, confirmed: true });
  await request('draft', staff, { ...editor, ...current }, 409);
  assert.deepEqual(
    (await request('drafts', staff)).map((r) => r.id),
    [two.draftId]
  );
  assert.deepEqual((await request('session', staff)).quotes, saved.quotes);
  await request('discard-draft', staff, { ...two, confirmed: true });
});
function testSheet(format) {
  const file = utils.book_new();
  utils.book_append_sheet(
    file,
    utils.aoa_to_sheet([['PI'], ['Item name', 'Qty', 'Amount'], ['Monitor', 3, 7654321], ['Test Bed', 5, 8888888], ['Total', 8, 16543209]]),
    'Items'
  );
  return write(file, { type: 'buffer', bookType: format });
}
test('Documents are authenticated lookups only and file amounts never set prices', async () => {
  const user = await login('employee');
  const lookup = (file, type, auth = user) =>
    fetch(base + '/api/lookup?format=' + type, { method: 'POST', headers: { ...auth, 'X-SWM': '1' }, body: file });
  assert.equal((await lookup(testSheet('xlsx'), 'xlsx', '')).status, 401);
  assert.equal((await lookup(Buffer.from('bad file'), 'pdf')).status, 422);
  for (const type of ['xls', 'xlsx', 'csv']) {
    const response = await lookup(testSheet(type), type);
    const data = await response.json();
    assert.equal(response.status, 200, data.error);
    assert.deepEqual(
      data.rows.map((r) => [r.id, r.qty]),
      [
        ['item1', '3'],
        ['item2', '5']
      ]
    );
    assert.doesNotMatch(JSON.stringify(data), /7654321|8888888/);
  }
  assert.equal(get('select cost from products where id=?', 'item1').cost, 10000);
});
test('Shared selling prices require explicit confirmation, with no overwriting or second margin', async () => {
  importProducts([{ sheet: 'ME', code: 'test3', row: 3, cost: null, name: 'Unpriced pump' }]);
  const owner = await login('owner'),
    admin = await login('admin'),
    employee = await login('employee');
  const price = (amount) => ({
    currency: 'AED',
    rate: '0.04',
    item: { id: 'test3', name: 'Unpriced pump', amount },
    confirmations: [{ id: 'test3', name: 'Unpriced pump', amount, accepted: true, currency: 'AED' }]
  });
  await request('confirm-price', employee, { ...price('12'), confirmations: [] }, 422);
  await request('confirm-price', employee, { ...price('12'), confirmations: price('15').confirmations }, 422);
  const responses = await Promise.all(
    [employee, admin].map((user) =>
      fetch(base + '/api/confirm-price', { method: 'POST', headers: { 'X-SWM': '1', ...user }, body: JSON.stringify(price('12')) })
    )
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  for (const user of [owner, admin, employee]) {
    const getRate = async (currency) =>
      (await request('prices', user, { currency, margins: { test3: 95 } })).items.find((r) => r.id === 'test3');
    assert.equal((await getRate('AED')).amount, '12.00');
    assert.equal((await getRate('INR')).amount, '300.00');
    await request('confirm-price', user, price('18'), 409);
  }
});
const executablePath = [
  process.env.SWM_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium'
].find((p) => p && existsSync(p));
async function interceptLaunch(page) {
  const launches = [];
  // Do not start the real Windows application from browser tests.
  await page.exposeFunction('recordLaunch', (href) => launches.push(href));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value: 'Win32' });
    document.addEventListener(
      'click',
      (event) => {
        const link = event.target.closest('a[href^="swm-rates:"]');
        if (link) {
          event.preventDefault();
          window.recordLaunch(link.href);
        }
      },
      true
    );
  });
  return launches;
}
test('Instant login, on-demand startup and local index shortcuts', async () => {
  const browser = await chromium.launch({ executablePath });
  let stopped;
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
    page.setDefaultTimeout(4000);
    const target = 'http://127.0.0.1:4317/dist/dashboard/index.html';
    const coldPort = randomInt(30000, 40000);
    let service = null;
    const launches = await interceptLaunch(page);
    // Never use the real portal database, even if the user has the service running.
    await page.route('http://127.0.0.1:4317/**', async (route) => {
      if (!service) return route.abort('connectionrefused');
      const url = new URL(route.request().url());
      const response = await fetch(service + url.pathname + url.search);
      await route.fulfill({
        status: response.status,
        contentType: response.headers.get('content-type'),
        body: Buffer.from(await response.arrayBuffer())
      });
    });
    await page.goto(pathToFileURL('index.html').href);
    await page.waitForSelector('#login');
    assert.equal(await page.locator('.login-label').innerText(), 'Sign in');
    assert.equal(await page.locator('#offline').count(), 0);
    assert.equal(await page.locator('#login-alert').isVisible(), false);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.waitForEvent('requestfailed', (request) => request.url().includes('mark.svg?check='));
    assert.deepEqual(launches, ['swm-rates://open/']);
    // Simulate accepting the prompt, then start a real, isolated Node service.
    const child = await launch(coldPort, 'test/launcher-service.mjs');
    child.ref();
    stopped = once(child, 'exit');
    service = 'http://127.0.0.1:' + coldPort;
    await page.waitForURL(target);
    await page.waitForSelector('#login');
    assert.equal(await launch(coldPort, 'test/launcher-service.mjs'), undefined, 'Reuses the same service');
    assert.equal(page.context().pages().length, 1);
    assert.equal(launches.length, 1);
    service = base;
    for (const path of ['index.html', 'dist/index.html', 'dist/dashboard/index.html']) {
      await page.goto(pathToFileURL(path).href, { waitUntil: 'commit' });
      await page.waitForURL(target);
      await page.waitForSelector('#login');
    }
    assert.equal(launches.length, 1, 'A running portal must never prompt to launch again');
  } finally {
    await browser.close();
    if (stopped) assert.deepEqual(await stopped, [0, null]);
  }
});
test('Blocked launch keeps the login usable and retries only on request', async () => {
  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
    const launches = await interceptLaunch(page);
    await page.route('http://127.0.0.1:4317/**', (route) => route.abort('connectionrefused'));
    await page.clock.install();
    await page.goto(pathToFileURL('dist/index.html').href);
    await page.waitForSelector('#login');
    await page.fill('#username', 'employee');
    await page.fill('#password', 'test-only');
    await page.click('#login [type=submit]');
    assert.equal(await page.locator('.login-spinner').evaluate((el) => getComputedStyle(el).animationName), 'none');
    await page.clock.fastForward(10500);
    await page.waitForSelector('#login-alert');
    assert.equal(await page.inputValue('#username'), 'employee');
    assert.equal(await page.inputValue('#password'), 'test-only');
    assert.ok(await page.locator('#login [type=submit]').isEnabled());
    assert.equal(launches.length, 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.click('#login [type=submit]');
    assert.equal(launches.length, 2);
  } finally {
    await browser.close();
  }
});
test('Sign in during startup keeps input in the same tab, verifies once and handles failure', async () => {
  // Point the built entry at the disposable service. Navigation, form submission,
  // CSP, cookies and request headers are all handled by the real browser.
  const entryPath = join(dir, 'entry.js');
  const htmlPath = join(dir, 'index.html');
  const fixture = (path) => readFileSync(path, 'utf8').replaceAll(':4317', ':' + port);
  writeFileSync(entryPath, fixture('dist/assets/portal/entry.js'));
  writeFileSync(htmlPath, fixture('index.html').replace('dist/assets/portal/entry.js', 'entry.js')
    .replaceAll('dist/assets/portal/', pathToFileURL('dist/assets/portal/').href));
  const browser = await chromium.launch({ executablePath });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 790 } });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const launches = await interceptLaunch(page);
    const errors = [];
    let running = false;
    let submissions = 0;
    let handoff;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (r.url().includes(password)) errors.push('Credential in URL');
      if (r.url() === base + '/entry-login') submissions++;
      if (r.url() === base + '/api/complete-login') handoff = r.postDataJSON().handoff;
    });
    await page.route(base + '/dist/assets/portal/mark.svg?check=*', (r) => running ? r.continue() : r.abort('connectionrefused'));
    const stages = [];
    await page.exposeFunction('recordStage', (text) => stages.push(text));
    await page.goto(pathToFileURL(htmlPath).href);
    await page.evaluate(() => {
      const label = document.querySelector('.login-label');
      new MutationObserver(() => window.recordStage(label.textContent)).observe(label, { childList: true });
    });
    await page.fill('#username', 'employee');
    await page.fill('#password', password);
    await page.click('#reveal');
    assert.equal(await page.getAttribute('#password', 'type'), 'text');
    await page.click('#login [type=submit]');
    assert.equal(await page.getAttribute('#password', 'type'), 'password');
    assert.equal(await page.innerText('.login-label'), 'Connecting…');
    assert.ok(await page.locator('.login-spinner').isVisible());
    assert.equal(submissions, 0);
    assert.equal(await page.locator('#login [type=submit]').isDisabled(), true);
    assert.equal(await page.inputValue('#username'), 'employee');
    assert.equal(await page.inputValue('#password'), password);
    running = true;
    await page.waitForSelector('#login[data-access=checking] .access-badge');
    await page.waitForSelector('#login[data-access=verified] .access-check');
    assert.equal(await page.innerText('#access-status strong'), 'Welcome, Test');
    assert.ok(await page.locator('#workspace').isHidden());
    await page.waitForSelector('.groups');
    assert.ok(await page.locator('#access-status').isHidden());
    assert.deepEqual(stages, ['Connecting…', 'Verifying…']);
    assert.equal(page.url(), base + '/dist/dashboard/index.html');
    assert.equal(page.context().pages().length, 1);
    assert.equal(submissions, 1);
    assert.deepEqual(launches, ['swm-rates://open/']);
    assert.deepEqual(errors, []);
    assert.ok(handoff);
    const replay = await page.request.post(base + '/api/complete-login', { headers: { 'X-SWM': '1' }, data: { handoff } });
    assert.equal(replay.status(), 401);
    // Reopen the actual shortcut with the first login's browser cookie still present.
    const reopened = await context.newPage();
    reopened.setDefaultTimeout(5000);
    await interceptLaunch(reopened);
    const automaticRequests = [];
    reopened.on('request', (r) => {
      if (r.url().startsWith(base + '/api/')) automaticRequests.push(r.url());
    });
    await reopened.goto(pathToFileURL(htmlPath).href, { waitUntil: 'commit' });
    await reopened.waitForURL(base + '/dist/dashboard/index.html');
    await assertSignedOut(reopened);
    assert.deepEqual(automaticRequests, []);
    await signInAs(reopened, 'owner');
    assert.equal(await page.evaluate(async () => (await api('session')).user.id), 'employee');
    await reopened.goto('about:blank');
    await reopened.goBack();
    await assertSignedOut(reopened);
    await reopened.goto(base + '/index.html#signed-in');
    await assertSignedOut(reopened);
    await reopened.close();
    await page.reload();
    await assertSignedOut(page);
    running = false;
    await page.goto(pathToFileURL(htmlPath).href);
    await page.fill('#username', 'employee');
    await page.fill('#password', 'incorrect');
    running = true;
    await page.click('#login [type=submit]');
    await page.waitForSelector('#login-alert');
    assert.match(await page.innerText('#login-alert'), /Incorrect user ID or password/);
    assert.ok(await page.locator('#login [type=submit]').isEnabled());
    assert.ok(await page.locator('.login-spinner').isHidden());
    assert.ok(await page.locator('#workspace').isHidden());
    await page.fill('#username', 'employee');
    await page.fill('#password', 'incorrect');
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route(base + '/api/login', async (route) => {
      await held;
      await route.continue();
    });
    await page.press('#password', 'Enter');
    await page.waitForSelector('[data-access=checking] .access-badge');
    assert.match(await page.innerText('#access-status'), /Checking your SWM employee credentials/);
    assert.equal(await page.locator('.access-orbit').evaluate((el) => getComputedStyle(el).animationName), 'login-spin');
    assert.ok(await page.locator('#login-alert').isHidden());
    release();
    await page.waitForSelector('#login-alert');
    assert.match(await page.innerText('#login-alert'), /Incorrect user ID or password/);
    assert.ok(await page.locator('#login [type=submit]').isEnabled());
    assert.ok(await page.locator('.access-badge').isHidden());
    assert.ok(await page.locator('#workspace').isHidden());
    assert.ok(await page.evaluate(() => document.activeElement.id === 'password'));
    assert.ok(await page.locator('#toast').isHidden());
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    unlinkSync(entryPath);
    unlinkSync(htmlPath);
  }
});
test('Enter waits for employee verification and welcomes only the signed-in employee', async () => {
  const browser = await chromium.launch({ executablePath });
  let resume;
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
    page.setDefaultTimeout(5000);
    const waiting = new Promise((resolve) => (resume = resolve));
    let submissions = 0;
    page.on('request', (r) => {
      if (r.url() === base + '/api/login') submissions++;
    });
    await page.route(base + '/api/session', async (route) => {
      await waiting;
      await route.continue();
    });
    await page.goto(base);
    await page.fill('#username', 'employee');
    await page.fill('#password', password);
    const initial = await page.locator('#login').boundingBox();
    await page.press('#password', 'Enter');
    await page.keyboard.press('Enter');
    // Even after the animation has run, the pending session must keep the portal locked.
    await page.waitForTimeout(1200);
    assert.equal(submissions, 1);
    assert.ok(await page.locator('[data-access=checking] .access-badge').isVisible());
    assert.ok(await page.locator('#workspace').isHidden());
    assert.ok(await page.locator('.access-check').isHidden());
    assert.ok(await page.locator('#login [type=submit]').isDisabled());
    assert.deepEqual(await page.locator('#login').boundingBox(), initial);
    resume();
    await page.waitForSelector('[data-access=verified] .access-check');
    assert.match(await page.innerText('#access-status'), /Welcome, Test/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.waitForSelector('.groups');
    assert.ok(await page.locator('#signin').isHidden());
    assert.equal(await page.inputValue('#password'), '');
  } finally {
    resume?.();
    await browser.close();
  }
});
test('Full browser workflow, PI upload and link-only sharing', { timeout: 65000 }, async () => {
  importProducts([{ sheet: 'HF', code: 'test4', row: 4, cost: null, name: 'Unpriced Table' }]);
  const browser = await chromium.launch({ executablePath });
  const context = await browser.newContext({ viewport: { width: 1366, height: 870 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text());
  });
  const shot = async (name) => {
    if (process.env.SWM_SHOTS) await p.screenshot({ path: join(process.env.SWM_SHOTS, name + '.png'), fullPage: true });
  };
  const fit = async () => {
    await p.waitForTimeout(250);
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Viewport must fit without horizontal overflow.'
    );
  };
  const click = (sel) => p.locator(sel).first().click();
  p.setDefaultTimeout(5000);
  try {
    const mapRequests = [];
    p.on('request', (request) => {
      if (
        /\/(?:map\.css|(?:popper|jsvectormap)\.min\.(?:js|css)|(?:india-gulf-map|dashboard-map)\.js)$/.test(new URL(request.url()).pathname)
      ) {
        mapRequests.push(request.url());
      }
    });
    await p.goto(base);
    await p.waitForFunction(() => typeof document.querySelector('#login')?.onsubmit === 'function');
    assert.equal(mapRequests.length, 0, 'Login should not fetch map assets');
    for (const width of [1897, 1280, 960, 390, 320]) {
      await p.setViewportSize({ width, height: 795 });
      await fit();
    }
    await p.setViewportSize({ width: 1366, height: 870 });
    await click('[data-act=contact]');
    await p.fill('[name=contact]', 'Test contact');
    await click('dialog button.primary');
    await p.waitForSelector('dialog', { state: 'hidden' });
    await click('[data-act=forgot]');
    assert.equal(await p.locator('dialog[open] .step-back').innerText(), 'Back to sign in');
    await click('dialog [data-act=back]');
    await p.fill('#username', 'owner');
    await p.fill('#password', password);
    await click('#reveal');
    assert.equal(await p.getAttribute('#password', 'type'), 'text');
    await click('#reveal');
    assert.equal(await p.getAttribute('#password', 'type'), 'password');
    await click('#login [type=submit]');
    await p.waitForSelector('.groups');
    await p.waitForSelector('.location-dot');
    assert.equal(mapRequests.length, 6, 'Load the map assets only after login');
    assert.equal(await p.locator('.location-dot').count(), 10);
    await p.locator('.location-dot').nth(7).hover();
    await p.locator('.location-popover:visible button').click();
    await p.waitForFunction(() => document.querySelector('#location-status').textContent.includes('Paste'));
    await p.mouse.move(10, 10);
    await p.waitForSelector('.location-popover:visible', { state: 'hidden' });
    for (const width of [1440, 768, 390, 320]) {
      await p.setViewportSize({ width, height: 850 });
      await fit();
    }
    await p.setViewportSize({ width: 1366, height: 870 });
    await click('.banner [data-act=rates]');
    assert.equal(await p.locator('#steps button').innerText(), 'Back to dashboard');
    await shot('rates-desktop');
    await click('#steps button');
    await click('.banner [data-act=rates]');
    await click('[data-act=currency]');
    assert.equal(await p.locator('dialog[open] .step-back').innerText(), 'Back to product rates');
    await click('[data-code=INR]');
    await p.waitForSelector('#products .catalog');
    await p.fill('#search', 'Unpriced Table');
    await click('[data-act=add-rate]');
    await p.fill('dialog [name=amount]', '1000');
    await click('dialog form .primary');
    const review = 'dialog[aria-label="Confirm selling price"]';
    assert.equal(await p.locator(review + ' .step-back').innerText(), 'Back to price entry');
    await click(review + ' .step-back');
    assert.equal(await p.inputValue('dialog [name=amount]'), '1000');
    await p.fill('dialog [name=amount]', '1050');
    await click('dialog form .primary');
    await p.check('#accept-price');
    await click('#confirm-price');
    await p.waitForSelector('#products .shared-rate');
    assert.match(await p.locator('#products .amount').innerText(), /1,050\.00/);
    assert.equal(get("SELECT amount FROM confirmed_prices WHERE product='test4'").amount, '1050.00');
    await p.fill('#search', 'moni');
    await p.fill('[aria-label="Margin percent"]', '27');
    await p.waitForFunction(() => document.querySelector('.amount')?.textContent.includes('127.00'));
    await click('[data-act=add]');
    await click('[data-act=quote]');
    await p.fill('[name=name]', 'New clinic');
    await p.fill('[name=phone]', 'ABC');
    await p.fill('[name=email]', 'hello');
    await click('dialog .primary');
    await click('dialog [data-act=detail]');
    await click('dialog[aria-label^="SWM/"] [data-act=close]');
    await click('dialog[aria-label="Client quotation history"] [data-act=close]');
    assert.equal(await p.inputValue('[name=name]'), 'New clinic');
    await p.fill('[name=phone]', 'unique');
    await p.fill('[name=email]', 'new@test');
    await p.fill('[name=address]', 'New Delhi');
    await p.selectOption('[name=office]', 'Test');
    await click('#steps button');
    assert.equal(await p.inputValue('#search'), 'moni');
    await click('.page-heading [data-act=quote]');
    assert.equal(await p.inputValue('[name=address]'), 'New Delhi');
    assert.equal(await p.inputValue('[name=phone]'), 'unique');
    assert.equal(await p.inputValue('[name=office]'), 'Test');
    await click('[data-act=photo]');
    assert.equal(await p.locator('dialog[open] .step-back').innerText(), 'Back to quotation');
    await click('dialog[open] .step-back');
    await click('[data-act=photo]');
    const file = await sharp({ create: { width: 100, height: 120, channels: 3, background: '#2770b8' } })
      .png()
      .toBuffer();
    await p.setInputFiles('input[type=file]', { name: 'test.png', mimeType: 'image/png', buffer: file });
    await p.waitForSelector('.thumb');
    await p.waitForFunction(() => document.querySelector('.thumb')?.naturalWidth > 0);
    await click('[data-act=custom]');
    await p.fill('[data-custom]', 'Manual');
    await p.fill('[data-amount]', '43');
    assert.equal(await p.locator('#editor [name=pin], #editor [name=imageDays]').count(), 0);
    assert.equal(await p.inputValue('[name=days]'), '');
    await p.fill('[name=days]', '3');
    await shot('editor');
    await p.setViewportSize({ width: 375, height: 810 });
    await fit();
    await shot('editor-mobile');
    await p.setViewportSize({ width: 1366, height: 870 });
    await p.waitForFunction(() => document.querySelector('#save-status')?.textContent === 'Draft saved');
    await p.reload();
    await signInAs(p, 'owner');
    await click('.banner [data-act=drafts]');
    await p.waitForSelector('.draft-row');
    assert.equal(await p.locator('.draft-row').count(), 1);
    await click('dialog [data-act=new-quote]');
    await click('dialog[aria-label="Choose currency"] .step-back');
    await click('dialog [data-act=new-quote]');
    await click('[data-code=AED]');
    await p.fill('[name=name]', 'Second clinic with a long name for checking the mobile layout');
    assert.equal(await p.locator('#steps button').innerText(), 'Back to drafts');
    await click('#steps button');
    await p.waitForSelector('.draft-row');
    assert.equal(await p.locator('.draft-row').count(), 2);
    await shot('drafts-desktop');
    await p.setViewportSize({ width: 375, height: 810 });
    await fit();
    await shot('drafts-mobile');
    await p.setViewportSize({ width: 320, height: 690 });
    await fit();
    assert.ok(await p.locator('dialog[open]').evaluate((el) => el.scrollWidth <= el.clientWidth));
    await p.fill('#draft-search', 'Manual');
    assert.match(await p.locator('.draft-row').innerText(), /New clinic/);
    await p.fill('#draft-search', 'New clinic');
    assert.equal(await p.locator('.draft-row').count(), 1);
    await click('[data-act=resume-draft]');
    await p.waitForSelector('#editor');
    assert.equal(await p.locator('[data-act=discard-draft]:visible').count(), 0);
    const secondTab = await p.context().newPage();
    secondTab.setDefaultTimeout(5000);
    await secondTab.goto(base);
    await signInAs(secondTab, 'owner');
    await secondTab.click('.banner [data-act=drafts]');
    const activeRow = secondTab.locator('.draft-row').filter({ hasText: 'New clinic' });
    await activeRow.waitFor();
    assert.match(await activeRow.innerText(), /Open in another tab/);
    assert.equal(await activeRow.locator('button').count(), 0);
    await secondTab.close();
    await p.bringToFront();
    await p.setViewportSize({ width: 1366, height: 870 });
    assert.equal(await p.inputValue('[data-amount]'), '43');
    assert.equal(await p.inputValue('[data-margin]'), '27');
    await click('#editor [type=submit]');
    await p.waitForSelector('#accept-price');
    assert.equal(await p.isDisabled('#confirm-price'), true);
    await click('dialog[open] .step-back');
    assert.equal(get("SELECT count(*) n FROM products WHERE name='Manual'").n, 0);
    await click('#editor [type=submit]');
    await p.check('#accept-price');
    await click('#confirm-price');
    await p.waitForSelector('dialog [data-act=share]');
    assert.equal(await p.locator('[data-act=pdf],[data-act=copy]').count(), 0);
    const savedPin = p.locator('dialog[open] .pin-controls output');
    assert.equal(await savedPin.innerText(), '••••••');
    await click('dialog [data-act=show-pin]');
    await p.waitForFunction(() => /^\d{6}$/.test(document.querySelector('.pin-controls output').textContent));
    const revealed = await savedPin.innerText();
    await click('[data-act=copy-pin]');
    assert.equal(await p.evaluate(() => navigator.clipboard.readText()), revealed);
    assert.equal(get('SELECT start FROM links ORDER BY rowid DESC LIMIT 1').start, null);
    await click('dialog [data-act=show-pin]');
    assert.equal(await savedPin.innerText(), '••••••');
    await p.setViewportSize({ width: 320, height: 690 });
    await click('dialog [data-act=show-pin]');
    await fit();
    assert.ok(await p.locator('dialog[open]').evaluate((el) => el.scrollWidth <= el.clientWidth));
    await click('dialog [data-act=show-pin]');
    await p.setViewportSize({ width: 1366, height: 870 });
    await shot('saved');
    await click('[data-act=share]');
    await p.waitForFunction(() => document.querySelector('#toast')?.textContent.startsWith('Link copied.'));
    const url = await p.evaluate(() => navigator.clipboard.readText());
    assert.equal(url, base + '/view/' + get('SELECT token FROM links ORDER BY rowid DESC LIMIT 1').token);
    assert.equal(get('SELECT days FROM links ORDER BY rowid DESC LIMIT 1').days, 3);
    // Reopen from history, then adjust the existing link without creating another.
    await click('dialog[open] [data-act=close]');
    await click('#records [data-act=detail]');
    await click('dialog[open] [data-act=validity]');
    const validity = 'dialog[aria-label="Edit validity"]';
    assert.equal(await p.inputValue(validity + ' [name=days]'), '3');
    await click(validity + ' .step-back');
    assert.equal(get('SELECT days FROM links ORDER BY rowid DESC LIMIT 1').days, 3);
    await click('dialog[open] [data-act=validity]');
    await p.setViewportSize({ width: 320, height: 690 });
    await p.fill(validity + ' [name=days]', '7');
    assert.match(await p.locator(validity + ' .expiry-preview').innerText(), /Expires on/);
    await fit();
    assert.ok(await p.locator(validity).evaluate((el) => el.scrollWidth <= el.clientWidth));
    await shot('edit-validity');
    await click(validity + ' .primary');
    await p.waitForFunction(() => document.querySelector('#toast')?.textContent === 'Link validity updated.');
    assert.equal(get('SELECT days FROM links ORDER BY rowid DESC LIMIT 1').days, 7);
    await p.setViewportSize({ width: 1366, height: 870 });
    await click('dialog[open] [data-act=share]');
    await p.waitForFunction(() => document.querySelector('#toast')?.textContent.startsWith('Link copied.'));
    assert.equal(await p.evaluate(() => navigator.clipboard.readText()), url);
    const customer = await browser.newPage({ viewport: { width: 390, height: 844 } });
    customer.setDefaultTimeout(5000);
    customer.on('pageerror', (e) => errors.push(e.message));
    // Build an independent text fixture for the PI importer.
    await customer.setContent('<p>1. Monitor</p><p>2. Manual</p>');
    const pdfLookup = await p.request.post(base + '/api/lookup?format=pdf', {
      headers: { 'X-SWM': '1', 'X-SWM-Session': await p.evaluate(() => sessionKey) }, data: await customer.pdf()
    });
    assert.deepEqual(
      (await pdfLookup.json()).rows.map((r) => r.name),
      ['Monitor', 'Manual']
    );
    await customer.goto(url);
    await customer.waitForSelector('#unlock');
    if (process.env.SWM_SHOTS) await customer.screenshot({ path: join(process.env.SWM_SHOTS, 'locked.png') });
    assert.doesNotMatch(await customer.content(), /New clinic|127\.00|Monitor|<table>|photoAccess/);
    await customer.fill('input[name=pin]', revealed === '999999' ? '000000' : '999999');
    await customer.click('#unlock button');
    await customer.waitForSelector('[role=alert]');
    assert.equal(await customer.locator('table').count(), 0);
    await customer.fill('input[name=pin]', revealed);
    await customer.click('#unlock button');
    await customer.waitForSelector('.watermark');
    assert.match(await customer.locator('table').innerText(), /127.00/);
    const imageUrl = await customer.getAttribute('form[target=_blank]', 'action');
    const imageLocked = await customer.request.get(imageUrl);
    assert.doesNotMatch(await imageLocked.text(), /New clinic|class="photo"|data:image\/webp/);
    const opened = customer.context().waitForEvent('page', { timeout: 5000 });
    await customer.click('.photo-link');
    const photo = await opened;
    await photo.waitForSelector('.photo', { timeout: 5000 });
    assert.equal(await photo.locator('.photo').evaluate((el) => el.naturalWidth), 100);
    await photo.close();
    await customer.reload();
    await customer.waitForSelector('#unlock');
    assert.equal(await customer.locator('table').count(), 0);
    assert.equal(await customer.inputValue('[name=pin]'), '');
    await customer.goto(imageUrl);
    await customer.waitForSelector('#unlock');
    assert.equal(await customer.locator('.photo').count(), 0);
    await p.bringToFront();
    await click('dialog [data-act=close]');
    await click('[data-act=pin-list]');
    await p.waitForSelector('.pin-list .pin-panel');
    assert.equal(await p.locator('.pin-list .pin-panel').count(), 3);
    await shot('quotation-pins');
    await p.setViewportSize({ width: 320, height: 690 });
    await p.fill('#pin-search', '000002');
    assert.equal(await p.locator('.pin-list .pin-panel').count(), 1);
    await click('.pin-list [data-act=show-pin]');
    await p.waitForSelector('.pin-list [data-act=copy-pin]:visible');
    assert.equal(await p.locator('.pin-list output').innerText(), revealed);
    await fit();
    assert.ok(await p.locator('dialog[open]').evaluate((el) => el.scrollWidth <= el.clientWidth));
    await shot('quotation-pins-mobile');
    await click('dialog[open] .step-back');
    await p.setViewportSize({ width: 1366, height: 870 });
    await click('.page-heading [data-act=drafts]');
    await p.waitForSelector('.draft-row');
    assert.equal(await p.locator('.draft-row').count(), 1);
    assert.match(await p.locator('.draft-row').innerText(), /Second clinic/);
    await click('[data-act=discard-draft]');
    await click('.draft-confirm [data-act=close]');
    assert.equal(await p.locator('.draft-row').count(), 1);
    await click('[data-act=discard-draft]');
    await click('[data-act=confirm-discard]');
    await p.waitForSelector('.draft-list .empty');
    await click('.draft-dialog .step-back');
    assert.equal(await p.locator('#records .client').count(), 3);
    await click('.page-heading [data-act=new-quote]');
    await click('[data-code=INR]');
    await p.fill('[name=name]', 'Reload straight after typing');
    await p.reload();
    await signInAs(p, 'owner');
    await click('.banner [data-act=drafts]');
    await p.waitForSelector('.draft-row');
    assert.match(await p.locator('.draft-row').innerText(), /Reload straight after typing/);
    await click('[data-act=discard-draft]');
    await click('[data-act=confirm-discard]');
    await p.waitForSelector('.draft-list .empty');
    await click('.draft-dialog .step-back');
    await click('nav [data-act=home]');
    await click('.banner [data-act=lookup]');
    await p.setInputFiles('#rate-file', {
      name: 'items.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: testSheet('xlsx')
    });
    await click('dialog[aria-label="Choose currency"] .step-back');
    await click('[data-resume]');
    await click('[data-code=INR]');
    await p.waitForSelector('.lookup-line');
    assert.equal(await p.locator('.lookup-line').count(), 2);
    await click('dialog[open] .step-back');
    await click('[data-resume]');
    await click('.lookup-line [data-find]');
    await click('dialog[aria-label="Match product"] .step-back');
    assert.match(await p.locator('.lookup-lines').innerText(), /567\.00/);
    await p.fill('.batch-margin input', '36');
    await click('.batch-margin button');
    await p.waitForFunction(() => document.querySelector('.lookup-lines').innerText.includes('136.00'));
    assert.match(await p.locator('.lookup-lines').innerText(), /567\.00/);
    await click('.lookup-footer button');
    await p.waitForSelector('#editor');
    assert.equal(await p.locator('.line').count(), 2);
    assert.equal(await p.locator('.line [data-amount]').count(), 0);
    assert.equal(await p.locator('#steps button').innerText(), 'Back to upload results');
    await p.setViewportSize({ width: 320, height: 690 });
    await fit();
    await click('#steps button');
    await p.waitForSelector('.lookup-lines');
    await fit();
    assert.ok(await p.locator('dialog[open]').evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert.equal(await p.locator('.lookup-line .choose:checked').count(), 2);
    await p.locator('.lookup-line .choose').last().uncheck();
    await click('.lookup-footer button');
    await p.waitForSelector('#editor');
    assert.equal(await p.locator('.line').count(), 1);
    await p.setViewportSize({ width: 1366, height: 870 });
    await click('[data-act=profile]');
    await click('[data-act=logout]');
    await p.waitForSelector('#login');
    await p.fill('#username', 'colleague');
    await p.fill('#password', password);
    await click('#login [type=submit]');
    await click('nav [data-act=history]');
    await p.waitForSelector('#records .empty');
    await click('[data-act=pin-list]');
    await p.waitForSelector('.pin-list .pin-panel');
    const archive = p.locator('.pin-list .pin-panel').filter({ hasText: 'Archived' });
    await archive.locator('[data-act=show-pin]').click();
    await archive.locator('[data-act=copy-pin]').click();
    assert.equal(await p.evaluate(() => navigator.clipboard.readText()), '002345');
    await p.fill('#pin-search', '000002');
    await click('.pin-list [data-act=show-pin]');
    await p.waitForSelector('.pin-list [data-act=copy-pin]:visible');
    assert.equal(await p.locator('.pin-list output').innerText(), revealed);
    assert.deepEqual(errors, []);

    const idlePage = await browser.newPage({ reducedMotion: 'reduce' });
    idlePage.setDefaultTimeout(5000);
    const start = Date.now();
    await idlePage.clock.install({ time: new Date(start) });
    await idlePage.clock.pauseAt(new Date(start + 60000));
    await idlePage.goto(base);
    await idlePage.fill('#username', 'admin');
    await idlePage.fill('#password', password);
    await idlePage.press('#password', 'Enter');
    await idlePage.waitForSelector('[data-access=checking] .access-badge');
    assert.equal(await idlePage.locator('.access-orbit').evaluate((el) => getComputedStyle(el).animationName), 'none');
    await idlePage.clock.fastForward(1050);
    await idlePage.waitForSelector('[data-access=verified] .access-check');
    await idlePage.clock.fastForward(850);
    await idlePage.waitForSelector('.groups');
    const key = await idlePage.evaluate(() => sessionKey);
    await idlePage.clock.fastForward(899000);
    assert.ok(await idlePage.isVisible('#workspace'));
    await idlePage.clock.fastForward(1000);
    await idlePage.waitForSelector('#login');
    assert.equal(await idlePage.locator('#login-alert').textContent(), '');
    assert.equal(await idlePage.isVisible('#login-alert'), false);
    assert.equal(await idlePage.isVisible('#toast'), false);
    const expired = await idlePage.request.get(base + '/api/session', { headers: { 'X-SWM-Session': key } });
    assert.equal((await expired.json()).user, null);
    await idlePage.close();
  } catch (e) {
    await shot('test-error');
    console.log('Browser errors:', errors);
    throw e;
  } finally {
    await browser.close();
  }
});
