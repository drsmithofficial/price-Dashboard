// This worker receives a single in-memory document. It has no database connection.
import { parentPort, workerData } from 'node:worker_threads';

const clean = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const key = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const itemHeader =
  /^(?:(?:name|description|particulars)of(?:goods|materials?|items?|products?|equipment)|(?:(?:stock|surgical|medical)?(?:items?|product|itrm|material|part|equipment|goods|article|stock|service|medicine|device))(?:name|description|details|particulars)?|productservicename|particulars|description|name)$/;
const codeHeader = /^(?:(?:item|product|stock|part|material|model)?(?:id|code|sku|no|number)|sku)$/;
const qtyHeader = /^(?:(?:reqd|required|order|total|ordered)?(?:qty|quantity|quantities)(?:pcs|nos|required)?)$/;
const footer =
  /^(?:(?:sub|grand|net|invoice|taxable|estimate|order|round(?:ed)?|amount)?\s*total\b|amount in words|terms (?:and|&) conditions|bank details|tax summary|authori[sz]ed signatory|balance due|round off|(?:i|s|c)?gst\s*[@:0-9])/i;
const reject = (message) => {
  throw Object.assign(new Error(message), { show: true });
};
const limit = 3000;
function row(name, code, qty, source, base = '') {
  name = clean(name);
  code = clean(code);
  qty = clean(qty);
  if (!name && !code) return null;
  if (name.length > 600 || code.length > 100) reject('A product row is too long. Check the product name and code columns.');
  return { name: name || code, code, qty: /^\d[\d.,]*\s*(?:pcs|sets?|units?|nos?)?$/i.test(qty) ? qty : '', source, base: clean(base) };
}
function header(cols) {
  const keys = cols.map(key);
  let name = keys.findIndex((v) => itemHeader.test(v) && !['item', 'product', 'name', 'description'].includes(v));
  if (name < 0) name = keys.findIndex((v) => itemHeader.test(v));
  const code = keys.findIndex((v) => codeHeader.test(v) && !['no', 'number', 'id'].includes(v));
  const qty = keys.findIndex((v) => qtyHeader.test(v));
  const extra = keys.findIndex((v, i) => i !== name && /^(?:model|variant|specification|description|modelname|details)$/.test(v));
  return { name, code, qty, extra };
}
function columns(rows, sheet, isStock) {
  let h,
    first = 0;
  for (let i = 0; i < Math.min(rows.length, 100); i++) {
    const r = rows[i],
      col = header(r);
    const labels = r.filter(Boolean);
    if (col.name < 0 && col.code < 0) continue;
    if (
      labels.length === 1 &&
      !/^(?:item(?:name|description)?|itrmname|products?|productname|description|particulars|name|itemcode|sku)$/i.test(key(labels[0]))
    )
      continue;
    h = col;
    first = i + 1;
    break;
  }
  if (!h) {
    // A plain list may have a serial number in the first column and no header.
    const sample = rows.filter((r) => r.some(Boolean)).slice(0, 12);
    if (!sample.length || sample.some((r) => r.filter(Boolean).length > 4)) return [];
    const j = sample[0].findIndex((v) => /[a-z\p{L}]/iu.test(v) && !/^[$₹]/.test(v));
    if (j < 0) return [];
    h = { name: j, code: -1, qty: -1, extra: -1 };
  }
  const out = [];
  let group = '';
  for (let i = first; i < rows.length; i++) {
    const r = rows[i];
    if (!r.length) continue;
    let name = r[h.name] || '',
      code = r[h.code] || '';
    if (!name && !code) continue;
    if (footer.test(name) || footer.test(r.find(Boolean) || '') || itemHeader.test(key(name)) || codeHeader.test(key(code))) continue;
    if (isStock && h.code >= 0 && !code) {
      group = name;
      continue;
    }
    if (group && /^\d+\s*(gas service|mm)/i.test(name)) name = group + ' · ' + name;
    const variant = r[h.extra];
    const value = row(variant ? name + ' (' + variant + ')' : name, code, r[h.qty], sheet + ' · ' + (i + 1), name);
    if (value) out.push(value);
    if (out.length > limit) reject('Use a list of up to 3,000 items per file.');
  }
  return out;
}
async function spreadsheet(bytes, ext) {
  const { read, utils } = await import('@e965/xlsx');
  if (ext === 'csv' && bytes.subarray(0, 4096).includes(0)) reject('Use a UTF-8 CSV or an Excel workbook.');
  if (ext !== 'csv' && !((bytes[0] === 80 && bytes[1] === 75) || (bytes[0] === 208 && bytes[1] === 207)))
    reject('This is not a readable Excel workbook. Save it as .xlsx and try again.');
  const book = read(ext === 'csv' ? bytes.toString('utf8') : bytes, {
    type: ext === 'csv' ? 'string' : 'buffer',
    dense: true,
    raw: true,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
    bookVBA: false,
    cellText: false
  });
  const stockSheets = ['ME', 'SI', 'HF', 'EQ', 'DISPOSABLE', 'HL', 'MAP'];
  const isStock = stockSheets.every((s) => book.SheetNames.includes(s));
  const sheets = isStock ? stockSheets : book.SheetNames;
  const results = [];
  for (const s of sheets) {
    const sh = book.Sheets[s];
    if (!sh?.['!ref']) continue;
    const range = utils.decode_range(sh['!ref']);
    if (range.e.r > 50000 || range.e.c > 512) reject('The worksheet is too large. Export just the product list.');
    const rows = utils
      .sheet_to_json(sh, { header: 1, range: { s: { c: 0, r: 0 }, e: range.e }, raw: true, blankrows: true })
      .map((r) => r.map(clean));
    results.push(...columns(rows, s, isStock));
  }
  return results;
}
function readPage(cells, page) {
  // Each item number is vertically centered against a potentially multi-line description.
  const lines = [];
  for (const c of cells.sort((a, b) => a.y - b.y || a.x - b.x)) {
    const l = lines.at(-1);
    if (l && Math.abs(l[0].y - c.y) < 2.1) l.push(c);
    else lines.push([c]);
  }
  const label = cells.find(
    (c) =>
      itemHeader.test(key(c.text)) &&
      cells.some(
        (other) =>
          other.x > c.x && Math.abs(other.y - c.y) < 16 && /^(?:hsn|sac|qty|quantity|unit|amount|price|rate|mrp|uom|gst)/i.test(other.text)
      )
  );
  if (!label) {
    // Also accept simple delimited or numbered lists, without harvesting addresses from invoices.
    const plain = lines.map((l) =>
      l
        .sort((a, b) => a.x - b.x)
        .map((c) => c.text)
        .join(' ')
    );
    const header = plain.findIndex((v) =>
      /^(?:#|sl\.?\s*no|s\.?\s*no|item|product|description|particulars).*(?:qty|quantity|unit|price|rate|amount)/i.test(v)
    );
    const numbered = plain
      .slice(header + 1)
      .map((v) => v.match(/^\s*(\d{1,4})[.)-]?\s+(.+?)\s*$/))
      .filter(Boolean);
    if (header < 0 && (!numbered.length || numbered.length !== plain.length)) return [];
    return numbered.map((m) =>
      row(m[2].split(/\s+(?:₹|[$€£]|(?:\d+[.,]?\d*)\s+(?:pcs|nos|units?|sets?)\b)/i)[0], '', '', 'Page ' + page + ' · ' + m[1])
    );
  }
  const markers = cells.filter((c) => Math.abs(c.y - label.y) < 15 && c.x > label.x + 3).sort((a, b) => a.x - b.x);
  const edge = markers.find((c) => /^(?:hsn|sac|qty|quantity|price|unit|amount|rate|gst|uom|code|sku)/i.test(c.text))?.x;
  if (!edge) return [];
  const qt = markers.find((c) => qtyHeader.test(key(c.text)));
  const qtEdge = qt ? markers.find((c) => c.x > qt.x + 4)?.x ?? Infinity : 0;
  const bottom =
    cells.find(
      (c) =>
        c.y > label.y + 8 &&
        (footer.test(c.text) || /^(prepared by|this is a computer-generated|thank you|payment terms|declaration\b)/i.test(c.text))
    )?.y ?? Infinity;
  const body = cells.filter((c) => c.y > label.y + 9 && c.y < bottom - 2);
  const numbered = body.filter((c) => c.x < label.x - 3 && /^\d{1,4}[.)]?$/.test(c.text));
  const names = body.filter((c) => c.x >= label.x - 3 && c.x < edge - 2 && !/^(?:View Product Image|HSN|SAC)$/i.test(c.text));
  const quantities = qt ? body.filter((c) => c.x >= qt.x - 3 && c.x < qtEdge - 3 && /^\d+([.,]\d+)?$/.test(c.text)) : [];
  const anchors = numbered.length ? numbered : quantities.length ? quantities : names;
  const grouped = anchors.map(() => []);
  let j = 0;
  for (const c of names) {
    while (j + 1 < anchors.length && c.y > (anchors[j].y + anchors[j + 1].y) / 2) j++;
    if (grouped[j]) grouped[j].push(c);
  }
  return anchors.flatMap((a, i) => {
    const chunks = grouped[i];
    const name = chunks
      .map((c) => c.text)
      .join(' ')
      .replace(/MA TTRESS/gi, 'MATTRESS');
    if (!name || footer.test(name)) return [];
    const base = chunks
      .filter((c) => c.h >= label.h * 0.9)
      .map((c) => c.text)
      .join(' ');
    const qty = quantities.find((c) => Math.abs(c.y - a.y) < 4)?.text;
    return [row(name, '', qty, 'Page ' + page + ' · ' + (numbered.length ? a.text : i + 1), base)];
  });
}
async function pdf(bytes) {
  if (!bytes.subarray(0, 1024).includes(Buffer.from('%PDF-'))) reject('Select a valid PDF document.');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const load = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, verbosity: 0 });
  try {
    const document = await load.promise;
    if (document.numPages > 150) reject('Split this PDF into files of 150 pages or less.');
    const results = [];
    let hasText = false;
    for (let n = 1; n <= document.numPages; n++) {
      const page = await document.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const cells = content.items
        .filter((i) => clean(i.str))
        .map((i) => {
          const [x, y] = viewport.convertToViewportPoint(i.transform[4], i.transform[5]);
          return { text: clean(i.str), x, y, h: i.height };
        });
      if (cells.length) hasText = true;
      results.push(...readPage(cells, n));
      page.cleanup();
    }
    if (!hasText) reject('This PDF has no selectable text. Use a text PDF or an Excel list.');
    return results;
  } finally {
    await load.destroy();
  }
}
export async function extract(bytes, ext) {
  const rows = ext === 'pdf' ? await pdf(bytes) : await spreadsheet(bytes, ext);
  if (!rows.length) reject('No product rows found. Use a PI with an Item name column or an Excel list with a Product name column.');
  if (rows.length > limit) reject('Use a list of up to 3,000 items per file.');
  return rows;
}
if (parentPort && workerData?.type === 'read-list') {
  try {
    parentPort.postMessage({ rows: await extract(Buffer.from(workerData.bytes), workerData.ext) });
  } catch (e) {
    parentPort.postMessage({ error: e.show ? e.message : 'Unable to read this file. Please use an unlocked PDF, Excel workbook or CSV.' });
  }
}
