import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
const rl = createInterface({
  input: process.stdin,
  output: new Writable({
    write(c, e, next) {
      next();
    }
  }),
  terminal: true
});
console.log('Enter local test password');
const password = await rl.question('');
rl.close();
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(
  (p) => existsSync(p)
);
const browser = await chromium.launch({ executablePath: exe });
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const shot = async (name) => {
  await p.waitForTimeout(400);
  await p.screenshot({ path: process.argv[2] + '/' + name + '.png' });
};
p.setDefaultTimeout(6000);
p.on('pageerror', (e) => console.error('page error', e.message));
p.on('console', (e) => {
  if (e.type() === 'error') console.error('console error', e.text().slice(0, 150));
});
p.on('response', (r) => {
  if (r.status() >= 400) console.log(r.status(), r.url().split('?')[0]);
});
try {
  await p.goto('http://127.0.0.1:4317/');
  await shot('login');
  await p.fill('#username', process.argv[3]);
  await p.fill('#password', password);
  await p.click('#login button[type=submit]');
  await p.waitForSelector('.groups');
  await shot('home');
  console.log('Markers', await p.locator('.map-location:visible').count());
  await p.locator('.location-dot').nth(7).hover();
  await p.locator('.location-popover:visible a').hover();
  console.log('Map card', await p.locator('.location-popover:visible address').textContent());
  await p.click('.banner [data-act=rates]');
  await p.click('.toolbar [data-act=currency]');
  await p.click('[data-code=INR]');
  await p.waitForSelector('.product[data-pid]');
  await shot('rates');
  await p.setViewportSize({ width: 390, height: 844 });
  await shot('mobileRates');
  await p.click('nav [data-act=home]');
  await shot('mobileHome');
  await p.click('[data-act=profile]');
  await p.click('[data-act=logout]');
  await p.waitForSelector('#login');
  await shot('mobileLogin');
  console.log('Smoke check complete');
} catch (e) {
  await shot('error');
  console.error(e.message.slice(0, 350));
  process.exitCode = 1;
} finally {
  await browser.close();
}
