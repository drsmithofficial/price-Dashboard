const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function makeDocument({ logo, getPhoto, demo = false }) {
  function frame(content, title = 'Quotation access') {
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
 .lock{width:calc(100% - 32px);max-width:410px;min-height:0;margin:0;padding:34px;text-align:center;box-shadow:0 10px 45px #112e5812;border:1px solid #dce5f0;border-radius:18px}
 body:has(.lock){display:grid;min-height:100dvh;place-items:center;padding-block:20px}
 .lock img{width:204px;max-width:100%;margin-bottom:12px}
 .lock h1{font-size:23px;margin:4px 0}
 .lock p{color:#526584;margin:4px 0 20px}
 .lock button,.lock input{display:block;width:100%;padding:13px;border-radius:10px;font:inherit;border:1px solid #c7d4e7}
 .lock input{text-align:center;letter-spacing:7px;font-size:21px;background:#f7faff;outline-color:#2165d5}
 .lock button{background:#1659cc;color:white;border:0;cursor:pointer;margin-top:14px;font-weight:600}
 .lock button:hover{background:#0d47ae}
 .lock button:disabled{opacity:.65}
 .lock [role=alert]{color:#b72d35}
 .photo-link{font:inherit;color:#1856bd;background:none;padding:6px 0;border:0;cursor:pointer;text-decoration:underline}
 .photo-link:focus-visible{outline:2px solid #175dd2}
 .watermark{display:grid;position:fixed;inset:-20vh -25vw;pointer-events:none;overflow:hidden;grid-template-columns:repeat(3,1fr);opacity:.11}
 .watermark b{transform:rotate(-25deg);text-align:center;align-self:center;font-size:clamp(11px,1.2vw,18px);overflow:hidden}
 .watermark b:before{content:"";display:block;width:115px;height:38px;margin:4px auto;background:var(--mark) center / contain no-repeat}
 @media(max-width:620px){main{margin:0;min-height:100vh;border-radius:0;padding:22px}h1{font-size:19px}.right{text-align:left}td,th{padding:10px 4px}body{font-size:13px}}
 @media(max-width:480px){.lock{padding:26px 18px}.lock h1{font-size:21px}}
 @media print{html{display:none}}
 </style>${demo ? '<script type="module" src="../assets/demo/view.js"></script>' : '<script src="/dist/assets/portal/viewer.js" defer></script>'}</head><body>${content}</body></html>`;
  }
  function lock(text = '', open = true) {
    return frame(`<main class="lock"><img alt="Surgical Wholesale Mart" src="${logo}"><h1>Quotation access</h1>
  <p ${text ? 'role="alert"' : ''}>${esc(text || 'Enter the six-digit PIN provided by the sender.')}</p>
  ${open ? '<form id="unlock" method="post" autocomplete="off"><input aria-label="Quotation PIN" type="password" name="pin" autocomplete="off" inputmode="numeric" pattern="[0-9]{6}" required maxlength="6" autofocus><button>View quotation</button></form>' : ''}</main>`);
  }
  async function documentHtml(q, url, index, photoAccess, expires) {
    const { client, office, items, author, position, fx } = q.data;
    const number = esc(q.number) + (q.revision > 1 ? ' · Rev. ' + q.revision : '');
    const customer = esc(client.name);
    const mark =
      '<div aria-hidden="true" class="watermark" style="--mark:url(' +
      logo +
      ')">' +
      ((demo ? '<b>DEMO<br>' : '<b>CONFIDENTIAL<br>') + customer + ' · ' + number + '</b>').repeat(18) +
      '</div>';
    const date = new Date(q.created).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata'
    });
    const head =
      '<header><img src="' +
      logo +
      '" alt="Surgical Wholesale Mart"><div class="right"><h1>' +
      (demo ? 'DEMO QUOTATION' : 'PRICE QUOTATION') +
      '</h1><b>' +
      number +
      '</b><br>' +
      date +
      '</div></header>';
    if (index !== null) {
      const item = items[index];
      const image = await getPhoto(item?.image);
      return frame(
        '<main data-expires="' +
          expires +
          '">' +
          head +
          '<h2>' +
          esc(item.name) +
          '</h2><img class="photo" draggable="false" alt="Product" src="' +
          esc(image) +
          '"></main>' +
          mark
      );
    }
    const formatter = new Intl.NumberFormat(fx.code === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const lines = items
      .map(
        (p, i) =>
          `<tr><td>${i + 1}</td><td>${esc(p.name)}${p.image ? (demo ? `<br><button class="photo-link" data-image="${i}">View product image</button>` : `<form method="post" target="_blank" rel="noopener" action="${url}/${i}"><input type="hidden" name="photoAccess" value="${photoAccess}"><button class="photo-link">View product image</button></form>`) : ''}</td><td>${formatter.format(p.amount)}</td></tr>`
      )
      .join('');
    return frame(
      `<main data-expires="${expires}">${head}<div class="col"><div><small>Prepared for</small><br><strong>${customer}</strong><br>${esc(client.address)}<br>${esc(client.phone)}<br>${esc(client.email)}</div>
 <div class="right"><small>Issuing office</small><br><strong>Surgical Wholesale Mart Pvt. Ltd.</strong><br>${esc(office.address)}</div></div>
 <table><thead><tr><th>#</th><th>Product name</th><th>Price (${esc(fx.code)})</th></tr></thead><tbody>${lines}</tbody></table>
 <footer>Prepared by <b>${esc(author)}</b> · ${esc(position)}<p>${demo ? 'Sample quotation for demonstration only.' : 'This is a computer-generated quotation and does not require a signature.'}</p></footer></main>${mark}`,
      q.number
    );
  }

  return { lock, documentHtml };
}
