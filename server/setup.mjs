import { get, run, atomic, passwordHash, seal, importProducts, refreshRates, hash, directory } from './store.mjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Writable } from 'node:stream';
import { createInterface } from 'node:readline/promises';

async function hidden(label) {
  process.stdout.write(label + ' ');
  const sink = new Writable({
    write(c, e, done) {
      done();
    }
  });
  const rl = createInterface({ input: process.stdin, output: sink, terminal: true });
  try {
    return await rl.question('');
  } finally {
    rl.close();
    process.stdout.write('\n');
  }
}
const [, , op, ...args] = process.argv;
if (op === 'user') {
  const [id, name, position, role] = args;
  if (!id || !name || !position || !['owner', 'admin', 'employee'].includes(role)) throw Error('Expected login, name, position and role');
  const password = await hidden('Enter password for ' + id + ':');
  if (!password) throw Error('Please supply a password.');
  const verifier = passwordHash(password);
  atomic(() => {
    run(
      'INSERT INTO users VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,position=excluded.position,role=excluded.role,verifier=excluded.verifier',
      id.toLowerCase(),
      name,
      position,
      role,
      verifier
    );
    run('DELETE FROM sessions WHERE staff=?', id.toLowerCase());
  });
  console.log('Account ready:', id, role);
} else if (op === 'stock') {
  const rows = JSON.parse(readFileSync(resolve(args[0]), 'utf8'));
  importProducts(rows);
  console.log('Stock rows:', rows.length);
} else if (op === 'offices') {
  const js = readFileSync(new URL('../src/assets/js/pages/dashboard-map.js', import.meta.url), 'utf8');
  const labels = [
    'Jhajjar, Haryana',
    'Kapashera, Delhi',
    'Patna, Bihar',
    'Kolkata, West Bengal',
    'Varanasi, Uttar Pradesh',
    'Guwahati, Assam',
    'Nagpur, Maharashtra',
    'Sharjah, UAE',
    'Daryaganj, Delhi',
    'Bhagirath Place, Delhi'
  ];
  const places = [...js.matchAll(/name: '([^']+)',\s*address: '([^']+)'/g)];
  if (places.length !== labels.length) throw Error('Review office labels before importing.');
  atomic(() =>
    places.forEach(([, name, address], i) => {
      if (!labels[i].startsWith(name.split(',')[0])) throw Error('Unrecognized location');
      run('INSERT OR REPLACE INTO offices VALUES (?,?,?)', name, labels[i], address);
    })
  );
  console.log('Offices:', places.length);
} else if (op === 'gallery') {
  const url = new URL(await hidden('Shared gallery URL:'));
  if (url.origin !== 'https://www.drsmith.co.in' || !/^#[a-zA-Z0-9_-]{32}$/.test(url.hash)) throw Error('Check the gallery link');
  const share = url.hash.slice(1);
  const response = await fetch('https://www.drsmith.co.in/post-sale/api/products?share=' + share, { signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw Error('Gallery unavailable (' + response.status + ')');
  const { items } = await response.json();
  let count = 0;
  atomic(() => {
    items.forEach(({ name, media }, i) => {
      media.forEach((type, j) => {
        if (type !== 'image') return;
        const id = hash(share + '-' + i + '-' + j + '-' + name);
        run(
          'INSERT OR IGNORE INTO photos(id,name,source,media,added) VALUES (?,?,?,?,?)',
          id,
          name,
          seal(share + '&item=' + i),
          j,
          Date.now()
        );
        count++;
      });
    });
    if (!count) throw Error('No images found');
    run("INSERT INTO imports VALUES(?, 'gallery', ?)", Date.now(), count);
  });
  console.log('Gallery items:', items.length, 'photos:', count);
} else if (op === 'fx') {
  await refreshRates();
  console.log('Currencies:', get('SELECT count(*) n FROM fx').n);
} else console.log('Database directory:', directory, '\nCommands: user, stock, offices, gallery, fx');
