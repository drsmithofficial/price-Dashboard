import { readFileSync, existsSync } from 'node:fs';
import { photo } from './photos.mjs';
import { allow } from './quotes.mjs';

const logo = 'data:image/png;base64,' + readFileSync(new URL('../src/assets/portal/swm.png', import.meta.url)).toString('base64');
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function frame(content, title = 'Price quotation', view = true) {
  return `<!doctype html><html lang="en"><head><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1">
 <title>${esc(title)}</title><style>
 *{box-sizing:border-box}body{margin:0;background:#f0f4fa;color:#0a2346;font:15px/1.55 "Segoe UI",Arial,sans-serif;user-select:none}
 main{background:white;max-width:880px;margin:4vh auto;padding:6%;border-radius:18px;overflow-wrap:anywhere}
 h1{font-size:24px;letter-spacing:-.4px;margin:10px 0}header,.col{display:flex;justify-content:space-between;align-items:center;gap:18px;flex-wrap:wrap}
 header{border-bottom:3px solid #ff7526;padding-bottom:18px;margin-bottom:18px}header img{width:190px}
 .col{align-items:start;margin:15px 0 28px}.col>div{flex:1;min-width:140px}.right{text-align:right}
 small,footer{font-size:13px;color:#49617a}table{border-collapse:collapse;width:100%;margin:24px 0}
 th,td{text-align:left;padding:13px 10px;border-bottom:1px solid #dde6f2}th{background:#112e58;color:white}
 th:last-child,td:last-child{text-align:right;white-space:nowrap}tr{break-inside:avoid}a{color:#005fcc;font-size:13px}
 footer{margin-top:32px;border-top:1px solid #dde6f2;padding-top:15px;break-inside:avoid}
 .photo{display:block;width:100%;max-height:65vh;object-fit:contain}img{-webkit-user-drag:none}
 .lock{max-width:400px;margin:10vh auto;padding:36px;text-align:center}.lock img{width:220px;max-width:100%}
 button,input{width:100%;padding:14px;border-radius:8px;font:inherit;border:1px solid #ccd9e8;margin:8px 0}
 input{text-align:center;letter-spacing:6px}button{background:#174cc4;color:white;border:0;cursor:pointer}
 .watermark{display:grid;position:fixed;inset:-20vh -25vw;pointer-events:none;overflow:hidden;grid-template-columns:repeat(3,1fr);opacity:.11}
 .watermark b{transform:rotate(-25deg);text-align:center;align-self:center;font-size:clamp(11px,1.2vw,18px);overflow:hidden}
 .watermark b:before{content:"";display:block;width:115px;height:38px;margin:4px auto;background:var(--mark) center / contain no-repeat}
 @media(max-width:620px){main{margin:0;min-height:100vh;border-radius:0;padding:22px}h1{font-size:19px}.right{text-align:left}td,th{padding:10px 4px}body{font-size:13px}}
 @page{size:A4;margin:16mm}
 @media print{${view ? 'html{display:none}' : 'body{background:#fff;font-size:13px;print-color-adjust:exact;-webkit-print-color-adjust:exact}main{margin:0;padding:0}'}}
 </style></head><body>${content}</body></html>`;
}
export function lock(text = 'Enter the six-digit PIN shared with you.', open = true) {
  return frame(`<main class="lock"><img alt="Surgical Wholesale Mart" src="${logo}"><h1>Price quotation</h1>
 <p>${esc(text)}</p>${open ? '<form method="post"><input aria-label="Quotation PIN" type="password" name="pin" autocomplete="off" inputmode="numeric" pattern="[0-9]{6}" required maxlength="6" autofocus><button>View securely</button></form>' : ''}</main>`);
}
export async function documentHtml(q, url, index = null, view = true) {
  const { client, office, items, author, position, fx } = q.data;
  const number = esc(q.number) + (q.revision > 1 ? ' · Rev. ' + q.revision : '');
  const customer = esc(client.name);
  const mark = view
    ? '<div aria-hidden="true" class="watermark" style="--mark:url(' +
      logo +
      ')">' +
      ('<b>CONFIDENTIAL<br>' + customer + ' · ' + number + '</b>').repeat(18) +
      '</div>'
    : '';
  const date = new Date(q.created).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  });
  const head =
    '<header><img src="' +
    logo +
    '" alt="Surgical Wholesale Mart"><div class="right"><h1>PRICE QUOTATION</h1><b>' +
    number +
    '</b><br>' +
    date +
    '</div></header>';
  if (index !== null) {
    const item = items[index];
    allow(item?.image, 'Image unavailable.', 404);
    const bytes = await photo(item.image);
    return frame(
      '<main>' +
        head +
        '<h2>' +
        esc(item.name) +
        '</h2><img class="photo" draggable="false" alt="Product" src="data:image/webp;base64,' +
        bytes.toString('base64') +
        '"></main>' +
        mark
    );
  }
  const formatter = new Intl.NumberFormat(fx.code === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const lines = items
    .map(
      (p, i) =>
        `<tr><td>${i + 1}</td><td>${esc(p.name)}${p.image ? '<br><a target="_blank" rel="noreferrer" href="' + url + '/' + i + '">View Product Image</a>' : ''}</td><td>${formatter.format(p.amount)}</td></tr>`
    )
    .join('');
  return frame(
    `<main>${head}<div class="col"><div><small>Prepared for</small><br><strong>${customer}</strong><br>${esc(client.address)}<br>${esc(client.phone)}<br>${esc(client.email)}</div>
 <div class="right"><small>Issuing office</small><br><strong>Surgical Wholesale Mart Pvt. Ltd.</strong><br>${esc(office.address)}</div></div>
 <table><thead><tr><th>#</th><th>Product name</th><th>Price (${esc(fx.code)})</th></tr></thead><tbody>${lines}</tbody></table>
 <footer>Prepared by <b>${esc(author)}</b> · ${esc(position)}<p>This is a computer-generated quotation and does not require a signature.</p></footer></main>${mark}`,
    q.number,
    view
  );
}
const browsers = [
  process.env.SWM_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome'
];
export async function pdf(q, url) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({
    executablePath: browsers.find((v) => v && existsSync(v)),
    headless: true,
    chromiumSandbox: true
  });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.setContent(await documentHtml(q, url, null, false));
    return await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
  } finally {
    await browser.close();
  }
}
