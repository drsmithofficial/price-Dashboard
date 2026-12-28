import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { utils, write } from '@e965/xlsx';
import sharp from 'sharp';

const root = 'https://drsmithofficial.github.io/price-Dashboard/';
const executablePath = [
  process.env.SWM_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium'
].find((p) => p && existsSync(p));
async function staticPage(browser, errors, viewport) {
  const context = await browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await context.newPage();
  p.setDefaultTimeout(6500);
  p.on('pageerror', (e) => errors.push(e.message));
  // Serve only the published files. Fail on API traffic, third parties or localhost.
  await context.route('**/*', async (route) => {
    const r = route.request();
    const path = r.url().slice(root.length).split(/[?#]/)[0] || 'index.html';
    if (
      !r.url().startsWith(root) ||
      r.method() !== 'GET' ||
      !/^(index\.html|dist\/[\w./-]+)$/.test(path) ||
      path.includes('..') ||
      !existsSync(path)
    ) {
      errors.push(r.method() + ' ' + r.url().slice(0, 110));
      return route.abort();
    }
    return route.fulfill({ path });
  });
  return p;
}
async function login(p, user = 'demo', password = 'SWMdemo') {
  await p.waitForSelector('#username');
  assert.equal(await p.innerText('.login-badge').then((t) => t.toLowerCase()), 'employee demo');
  await p.fill('#username', user);
  await p.fill('#password', password);
  await p.press('#password', 'Enter');
  if (password === 'SWMdemo') await p.waitForSelector('.groups');
  else await p.waitForSelector('#login-alert');
}
test('Static showcase runs from the public URL with only files, shares across browsers and keeps sessions separate', async () => {
  const browser = await chromium.launch({ executablePath });
  const errors = [];
  const p = await staticPage(browser, errors, { width: 1366, height: 860 });
  const click = (s) => p.locator(s).first().click();
  try {
    await p.goto(root, { waitUntil: 'commit' });
    await p.waitForURL(root + 'dist/dashboard/index.html');
    await login(p, 'demo', 'invalid');
    assert.ok(await p.isHidden('#workspace'));
    await login(p);
    await p.waitForSelector('.location-dot');
    assert.equal(await p.locator('.location-dot').count(), 10);
    await click('.banner [data-act=rates]');
    await click('[data-act=currency]');
    await click('[data-code=INR]');
    await p.waitForSelector('#products .catalog');
    await p.fill('#search', 'Patient Monitor');
    assert.match(await p.innerText('#products .amount'), /30,000\.00/);
    await p.fill('[aria-label="Margin percent"]', '28');
    await p.waitForFunction(() => document.querySelector('.amount').textContent.includes('30,720.00'));
    await click('[data-act=add]');
    await click('[data-act=quote]');
    for (const [field, value] of Object.entries({
      name: 'Example Clinic',
      phone: 'Example',
      email: 'sample@example.invalid',
      address: 'Sample City',
      days: '2'
    }))
      await p.fill('#editor [name=' + field + ']', value);
    await p.selectOption('#editor [name=office]', { index: 1 });
    await click('[data-act=photo]');
    const img = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#3b9' } })
      .png()
      .toBuffer();
    await p.setInputFiles('dialog input[type=file]', { name: 'photo.png', mimeType: 'image/png', buffer: img });
    await p.waitForFunction(() => document.querySelector('.thumb')?.naturalWidth > 0);
    await p.waitForFunction(() => document.querySelector('#save-status')?.textContent === 'Draft saved');
    await p.reload();
    await login(p);
    await click('.banner [data-act=drafts]');
    await click('[data-act=resume-draft]');
    assert.equal(await p.inputValue('[name=name]'), 'Example Clinic');
    await click('#editor [type=submit]');
    await click('[data-act=show-pin]');
    const pin = await p.innerText('.pin-panel output');
    assert.match(pin, /^\d{6}$/);
    await click('[data-act=share]');
    await p.waitForFunction(() => document.querySelector('#toast')?.textContent.startsWith('Link copied'));
    const url = await p.evaluate(() => navigator.clipboard.readText());
    assert.ok(url.startsWith(root + 'dist/dashboard/quotation.html#'));
    assert.ok(!url.includes('Clinic'));
    const customer = await staticPage(browser, errors, { width: 390, height: 840 });
    await customer.goto(url);
    assert.doesNotMatch(await customer.innerText('body'), /Clinic|30,720/);
    const unlock = async (code) => {
      await customer.fill('input[name=pin]', code);
      await customer.click('#unlock button');
    };
    await unlock(pin === '123456' ? '234567' : '123456');
    await customer.waitForSelector('.lock [role=alert]');
    await unlock(pin);
    await customer.waitForSelector('table');
    assert.match(await customer.innerText('main'), /30,720\.00/);
    assert.doesNotMatch(await customer.innerText('main'), /24,000|margin/i);
    await customer.click('.photo-link');
    await customer.waitForFunction(() => document.querySelector('.photo')?.naturalWidth > 0);
    await customer.reload();
    await customer.waitForSelector('#unlock');
    await click('dialog[open] [data-act=validity]');
    await p.fill('dialog[aria-label="Edit validity"] [name=days]', '4');
    await click('dialog[aria-label="Edit validity"] .primary');
    await p.waitForFunction(() => document.querySelector('#toast')?.textContent === 'Link validity updated.');
    await click('dialog[open] [data-act=revise]');
    await p.fill('#editor [name=days]', '1');
    await p.fill('#editor [name=name]', 'Revised Example Clinic');
    await click('#editor [type=submit]');
    await p.waitForSelector('dialog[open] [data-act=share]');
    assert.match(await p.innerText('dialog[open] h2'), /Rev 2/);
    assert.equal(await p.locator('#records .client').count(), 2);
    await p.reload();
    await login(p, 'employee');
    assert.equal(await p.locator('.recent .client').count(), 0);
    await click('.banner [data-act=rates]');
    await click('[data-act=currency]');
    await click('[data-code=INR]');
    await p.waitForSelector('.catalog');
    assert.equal(await p.locator('.catalog .original').count(), 0);
    assert.ok(!(await p.evaluate(() => Object.values(localStorage).join(''))).includes('SWMdemo'));
    assert.deepEqual(errors, []);
  } catch (err) {
    console.log('Browser errors', errors, 'Visible message', await p.locator('#login-alert,#toast,.lookup-error').allTextContents());
    throw err;
  } finally {
    await browser.close();
  }
});

test('Static PI and spreadsheet matching, manual pricing and browser-only FX overrides', async () => {
  const browser = await chromium.launch({ executablePath });
  const errors = [];
  const p = await staticPage(browser, errors, { width: 390, height: 820 });
  try {
    await p.goto(root + 'dist/dashboard/index.html');
    await login(p, 'admin');
    const blank = await browser.newPage();
    await blank.setContent('<p>1. Patient Monitor</p><p>2. ICU Bed</p>');
    const pdf = await blank.pdf();
    const book = utils.book_new();
    utils.book_append_sheet(
      book,
      utils.aoa_to_sheet([
        ['Product name', 'Qty'],
        ['Patient Monitor', 1],
        ['ICU Bed', 1]
      ]),
      'Items'
    );
    await p.click('.banner [data-act=lookup]');
    for (const format of ['xlsx', 'xls', 'csv', 'pdf']) {
      await p.setInputFiles('#rate-file', {
        name: 'list.' + format,
        mimeType: 'application/octet-stream',
        buffer: format === 'pdf' ? pdf : write(book, { type: 'buffer', bookType: format })
      });
      if (format === 'xlsx') await p.click('[data-code=INR]');
      await p.waitForSelector('.lookup-line');
      assert.equal(await p.locator('.lookup-line').count(), 2);
      assert.match(await p.innerText('.lookup-lines'), /30,000\.00/);
      await p.click('.lookup-dialog .step-back');
    }
    await p.click('.lookup-dialog .step-back');
    await p.click('.banner [data-act=rates]');
    await p.fill('#search', 'EEG Machine');
    await p.click('[data-act=add-rate]');
    await p.fill('dialog [name=amount]', '13500');
    await p.click('dialog form .primary');
    await p.check('#accept-price');
    await p.click('#confirm-price');
    await p.waitForSelector('#products .shared-rate');
    assert.match(await p.innerText('#products .amount'), /13,500\.00/);
    await p.evaluate(() => api('fx', { code: 'AED', rate: '0.04' }));
    const result = await p.evaluate(() => api('prices', { currency: 'AED' }));
    assert.equal(result.items.find((p) => p.name === 'EEG Machine').amount, '540.00');
    assert.equal(result.items.find((p) => p.name === 'Patient Monitor').amount, '1200.00');
    assert.deepEqual(errors, []);
  } catch (err) {
    console.log('Browser errors', errors, 'Visible message', await p.locator('#login-alert,#toast,.lookup-error').allTextContents());
    throw err;
  } finally {
    await browser.close();
  }
});
