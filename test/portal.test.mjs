import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomInt } from 'node:crypto';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { utils, write } from '@e965/xlsx';

const dir = mkdtempSync(join(tmpdir(), 'swm-tests-'));
process.env.SWM_DATA = dir;
process.env.SWM_PORT = String(randomInt(20000, 30000));
const { serve, port } = await import('../server/app.mjs');
const { get, run, passwordHash, db, token, importProducts } = await import('../server/store.mjs');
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
async function request(route, cookie = '', data, expected = 200) {
  const r = await fetch(base + '/api/' + route, {
    method: data ? 'POST' : 'GET',
    headers: { 'X-SWM': '1', cookie },
    body: data ? JSON.stringify(data) : undefined
  });
  const json = await r.json();
  assert.equal(r.status, expected, json?.error || route);
  return route === 'login' ? r.headers.get('set-cookie')?.split(';')[0] : json;
}
const login = (user) => request('login', '', { username: user, password });
const editor = {
  confirmations: [{ id: 'item2', name: 'Test Bed', currency: 'INR', amount: '567', accepted: true }],
  client: { name: 'Customer', email: 'A@B', phone: 'ABC', address: 'New Delhi' },
  items: [
    { id: 'item1', amount: '125.00', margin: 25 },
    { id: 'item2', amount: '567' }
  ],
  rate: '1',
  currency: 'INR',
  pin: '123456',
  office: 'Test',
  days: 2,
  imageDays: 1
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
  await request('draft', staff, editor);
  assert.deepEqual(await request('draft', staff), editor);
  await request('save', staff, { ...editor, confirmations: [] }, 422);
  assert.equal(get('SELECT count(*) n FROM confirmed_prices').n, 0);
  const q = await request('save', staff, editor);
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
  assert.equal(await request('draft', staff), null);
  assert.equal((await request('clients', staff, { email: 'a@b' })).length, 1);
  assert.equal((await request('session', admin)).quotes.length, 1);
  assert.equal((await request('renew', admin, { ...editor, id: q.id }, 403)).error.includes('creator'), true);
  const { message } = await request('share', staff, { id: q.id });
  const link = message.split('\n')[1];
  assert.match(await (await fetch(link)).text(), /Enter the six-digit PIN/);
  const postPin = (pin) => fetch(link, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ pin }) });
  assert.equal((await postPin('999999')).status, 401);
  const grant = await postPin(editor.pin);
  assert.equal(grant.status, 303);
  const text = await (await fetch(link, { headers: { cookie: grant.headers.get('set-cookie').split(';')[0] } })).text();
  assert.match(text, /125.00/);
  assert.match(text, /CONFIDENTIAL/);
  assert.doesNotMatch(text, /original|margin:25%|100.00<|@18%/);
  await request('renew', staff, { ...editor, id: q.id });
  assert.equal((await fetch(link)).status, 410);
  const copy = await request('share', staff, { id: q.id });
  const newLink = copy.message.split('\n')[1];
  await request('save', admin, { ...editor, revise: q.id }, 403);
  const next = await request('save', staff, { ...editor, revise: q.id });
  assert.equal(next.number, q.number);
  assert.equal(next.revision, 2);
  assert.equal((await fetch(newLink)).status, 410);
  assert.equal((await request('quote?id=' + q.id, staff)).current, false);
  await request('save', staff, { ...editor, revise: q.id }, 409);
  const last = await request('share', staff, { id: next.id });
  run('UPDATE links SET start=? WHERE quote=?', Date.now() - day * 4, next.id);
  assert.equal((await fetch(last.message.split('\n')[1])).status, 410);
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
  const lookup = (file, type, cookie = user) =>
    fetch(base + '/api/lookup?format=' + type, { method: 'POST', headers: { cookie, 'X-SWM': '1' }, body: file });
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
      fetch(base + '/api/confirm-price', { method: 'POST', headers: { 'X-SWM': '1', cookie: user }, body: JSON.stringify(price('12')) })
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
test('Full browser workflow, upload, PDF and protected preview', { timeout: 50000 }, async () => {
  importProducts([{ sheet: 'HF', code: 'test4', row: 4, cost: null, name: 'Unpriced Table' }]);
  const executablePath = [
    process.env.SWM_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium'
  ].find((p) => p && existsSync(p));
  const browser = await chromium.launch({ executablePath });
  const p = await browser.newPage({ viewport: { width: 1366, height: 870 }, permissions: ['clipboard-read', 'clipboard-write'] });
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
    await click('[data-act=custom]');
    await p.fill('[data-custom]', 'Manual');
    await p.fill('[data-amount]', '43');
    await shot('editor');
    await p.setViewportSize({ width: 375, height: 810 });
    await fit();
    await shot('editor-mobile');
    await p.setViewportSize({ width: 1366, height: 870 });
    await p.waitForFunction(() => document.querySelector('#save-status')?.textContent === 'Draft saved');
    await p.reload();
    await click('.banner [data-act=quote]');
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
    await p.waitForSelector('dialog [data-act=copy]');
    await shot('saved');
    const downloaded = p.waitForEvent('download', { timeout: 15000 });
    await click('[data-act=pdf]');
    const download = await downloaded;
    assert.equal(await download.failure(), null);
    const pdfBytes = await (await import('node:fs/promises')).readFile(await download.path());
    const pdfLookup = await p.request.post(base + '/api/lookup?format=pdf', { headers: { 'X-SWM': '1' }, data: pdfBytes });
    const pdfData = await pdfLookup.json();
    assert.equal(pdfLookup.status(), 200, pdfData.error);
    assert.deepEqual(
      pdfData.rows.map((row) => row.name),
      ['Monitor', 'Manual']
    );
    if (process.env.SWM_SHOTS) await download.saveAs(join(process.env.SWM_SHOTS, 'quote.pdf'));
    await click('[data-act=copy]');
    await p.waitForFunction(() => document.querySelector('#toast')?.textContent.startsWith('Message copied'));
    const msg = await p.evaluate(() => navigator.clipboard.readText());
    const customer = await browser.newPage({ viewport: { width: 390, height: 844 } });
    customer.setDefaultTimeout(3500);
    customer.on('response', (r) => {
      if (r.status() >= 400) console.log('Customer response', r.request().method(), r.status());
    });
    await customer.goto(msg.split('\n')[1]);
    await customer.fill('input[name=pin]', msg.match(/PIN: (\d+)/)[1]);
    await customer.click('button');
    await customer.waitForSelector('.watermark').catch(async (err) => {
      console.log((await customer.locator('body').innerText()).slice(0, 160));
      throw err;
    });
    assert.match(await customer.locator('table').innerText(), /127.00/);
    const imageUrl = await customer.getAttribute('a', 'href');
    assert.equal((await customer.request.get(imageUrl)).status(), 200);
    await customer.goto(imageUrl);
    await customer.waitForSelector('.photo');
    assert.equal(await customer.locator('.photo').evaluate((el) => el.naturalWidth), 100);
    await click('dialog [data-act=close]');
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
    assert.deepEqual(errors, []);
  } catch (e) {
    await shot('test-error');
    console.log('Browser errors:', errors);
    throw e;
  } finally {
    await browser.close();
  }
});
