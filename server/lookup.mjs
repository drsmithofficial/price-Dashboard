import { Worker } from 'node:worker_threads';
import { all } from './store.mjs';
import { allow } from './quotes.mjs';

const words = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  strecher: 'stretcher',
  moniotr: 'monitor',
  railling: 'railing',
  anaesthesia: 'anesthesia',
  steps: 'step',
  hydrolic: 'hydraulic',
  functionality: 'function',
  functional: 'function',
  panels: 'panel',
  ltrs: 'ltr',
  litre: 'ltr',
  watt: 'w'
};
function terms(name) {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/@?\s*\d+\s*%|\(\s*(?:m|\d{8})\s*\)/g, ' ')
    .replace(/\b(s|m)\.\s*s\b\.?/g, '$1s')
    .replace(/\bi\.\s*v\b\.?/g, 'iv')
    .replace(/\bo\.\s*t\b\.?/g, 'ot')
    .replace(/\b(bedside|overbed|wheelchair)\b/g, (w) => ({ bedside: 'bed side', overbed: 'over bed', wheelchair: 'wheel chair' })[w])
    .replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1 x ')
    .replace(/(\d)(?=[a-z])/g, '$1 ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (Object.hasOwn(words, w) ? words[w] : w));
}
// Preserve the order of dimensions and model numbers even when words are rearranged.
const sorted = (list) => [...list].sort().join(' ') + '|' + list.filter((v) => /\d/.test(v)).join(' ');
const generic = new Set([
  'for',
  'with',
  'machine',
  'patient',
  'bed',
  'of',
  'the',
  'a',
  'in',
  'ss',
  'ms',
  'type',
  'dr',
  'smith',
  'abs',
  'x',
  'w',
  'mm',
  'pcs',
  'set',
  'regular',
  'premium',
  'quality',
  'and',
  'electric',
  'manual',
  'small',
  'large'
]);
function variants(r, stock) {
  const base = terms((r.base || r.name).split(/[+(]/)[0]);
  let required = base.filter((w) => !generic.has(w) && !/^\d+$/.test(w));
  // Match equipment families, never automatically select a different variant.
  if (base.includes('para') && base.includes('monitor')) required = ['para', 'monitor', ...base.filter((w) => /^\d+$/.test(w))];
  if (required.includes('warmer')) required = ['warmer'];
  if (required.includes('anesthesia') && required.includes('trolley')) required = ['anesthesia', 'trolley'];
  if (required.includes('recovery') && required.includes('trolley')) required = ['recovery', 'trolley'];
  if (required.includes('iv') && required.some((w) => ['stand', 'rod'].includes(w))) required = ['iv', 'stand'];
  if (required.includes('railing')) required = ['railing'];
  if (base.includes('machine')) required.push('machine');
  if (base.includes('screen') && base.includes('side')) required = ['side', 'screen'];
  if (base.includes('ot') && base.includes('light')) required = ['ot', 'light'];
  if (base.includes('oxygen') && base.includes('trolley')) required = ['cylinder', 'trolley'];
  if (base.includes('labour') && base.includes('bed')) required = ['delivery', 'bed'];
  if (base.includes('ward') && base.includes('mattress')) required = ['mattress', 'bed'];
  if (base.includes('side') && base.includes('table')) required = ['side', 'locker'];
  if (!required.length && base.length === 1) required = base;
  if (!required.length) return [];
  const query = terms(r.name).map((w) => (w === 'yager' ? 'yagar' : w));
  const matches = [];
  for (const p of stock) {
    const terms = p.tokens;
    const has = (w) =>
      terms.includes(w) ||
      (w === 'trolley' && terms.includes('cart')) ||
      (w === 'stand' && terms.includes('hanger') && terms.includes('iv'));
    if (!required.every(has)) continue;
    if (base.includes('fowler') && ['mattress', 'motor'].includes(terms[0])) continue;
    if (base.includes('railing') && terms.includes('icu')) continue;
    if (base.includes('screen') && terms[0] === 'curtain') continue;
    if (
      (query.includes('ms') && terms.includes('ss') && !terms.includes('ms')) ||
      (query.includes('ss') && terms.includes('ms') && !terms.includes('ss'))
    )
      continue;
    if (query.includes('small') && terms.includes('jumbo')) continue;
    if (
      ['channel', 'hp', 'w'].some(
        (unit) => query.includes(unit) && terms.includes(unit) && query[query.indexOf(unit) - 1] !== terms[terms.indexOf(unit) - 1]
      )
    )
      continue;
    if (base.includes('bed') && !terms.includes('bed')) continue;
    if ((base.includes('electric') && terms.includes('manual')) || (base.includes('manual') && terms.includes('electric'))) continue;
    if (base.includes('monitor') && terms.some((w) => ['probe', 'stand', 'cable', 'clamp'].includes(w))) continue;
    if (terms.some((w) => ['for', 'of'].includes(w)) && !query.some((w) => terms[0] === w) && !base.includes('railing')) continue;
    const score = query.filter(has).length * 10 - terms.length + (terms[0] === base[0] ? 4 : 0);
    matches.push({ id: p.id, score });
  }
  return matches.sort((a, b) => b.score - a.score).map((m) => m.id);
}
export function matchRows(rows, catalogue) {
  const stock = catalogue.map((p) => ({ ...p, tokens: terms(p.name) }));
  const byName = new Map(),
    byCode = new Map();
  for (const p of stock) {
    const key = sorted(p.tokens);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(p);
    byCode.set(p.id.toUpperCase(), p);
  }
  return rows.map((r) => {
    const { name, source, qty, code } = r;
    const exact = byName.get(sorted(terms(name))) || [];
    const coded = byCode.get((code || name).toUpperCase());
    let id = '',
      options = [];
    if (coded && ((code || name) === name || exact.includes(coded))) id = coded.id;
    else if (exact.length === 1 && !coded) id = exact[0].id;
    if (!id) {
      options = exact.length ? exact.map((p) => p.id) : variants(r, stock);
      if (coded && !options.includes(coded.id)) options.unshift(coded.id);
    }
    return { name, source, qty, id, options };
  });
}
let processing = 0;
export async function lookup(bytes, ext) {
  allow(['pdf', 'csv', 'xls', 'xlsx'].includes(ext) && bytes.length, 'Choose a PDF, Excel workbook or CSV.');
  allow(processing < 2, 'Two files are already being read. Try again in a moment.', 429);
  const worker = new Worker(new URL('./read-list.mjs', import.meta.url), {
    workerData: { type: 'read-list', bytes, ext },
    resourceLimits: { maxOldGenerationSizeMb: 256 },
    execArgv: []
  });
  processing++;
  let timeout;
  try {
    const data = await new Promise((resolve) => {
      timeout = setTimeout(() => resolve({ error: 'The file took too long to read. Try a smaller file.' }), 25000);
      worker.once('message', resolve);
      worker.once('error', () => resolve({ error: 'Unable to read this file. Please check the format.' }));
      worker.once('exit', () => resolve({ error: 'Unable to complete the import. Try a smaller list.' }));
    });
    allow(!data.error, data.error, 422);
    return { rows: matchRows(data.rows, all('SELECT id,name FROM products ORDER BY id')) };
  } finally {
    clearTimeout(timeout);
    processing--;
    await worker.terminate();
  }
}
