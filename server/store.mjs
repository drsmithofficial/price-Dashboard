import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual, createHash, createCipheriv, createDecipheriv } from 'node:crypto';

export const directory = resolve(process.env.SWM_DATA || join(process.env.LOCALAPPDATA || homedir(), 'SWM Rates Portal'));
mkdirSync(directory, { recursive: true, mode: 0o700 });
const keyFile = join(directory, 'portal.key');
if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32), { flag: 'wx', mode: 0o600 });
const key = readFileSync(keyFile);
export const token = () => randomBytes(32).toString('base64url');
export const hash = (text) => createHash('sha256').update(text).digest('hex');
const derive = (password, salt) => scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
export function passwordHash(password) {
  const salt = token();
  return salt + '.' + derive(password, salt).toString('hex');
}
export function matches(password, stored) {
  const [salt, expected] = stored.split('.');
  return timingSafeEqual(derive(password, salt), Buffer.from(expected, 'hex'));
}
// Staff can retrieve a quotation PIN separately from its link.
export function seal(value) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  return Buffer.concat([nonce, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
}
export function unseal(value) {
  const buf = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(-16));
  return Buffer.concat([decipher.update(buf.subarray(12, -16)), decipher.final()]).toString('utf8');
}

export const db = new DatabaseSync(join(directory, 'portal.sqlite'));
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, position TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner','admin','employee')), verifier TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, staff TEXT REFERENCES users, touched INTEGER);
CREATE TABLE IF NOT EXISTS products(
  id TEXT PRIMARY KEY, category TEXT, name TEXT, cost INTEGER CHECK(cost>0), sheet TEXT, row INTEGER);
CREATE TABLE IF NOT EXISTS confirmed_prices(
  product TEXT PRIMARY KEY REFERENCES products, amount TEXT NOT NULL, currency TEXT NOT NULL,
  rate TEXT NOT NULL, confirmedBy TEXT NOT NULL REFERENCES users, confirmedAt INTEGER NOT NULL,
  declaration TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS imports(at INTEGER, kind TEXT, count INTEGER);
CREATE TABLE IF NOT EXISTS photos(
  id TEXT PRIMARY KEY,name TEXT NOT NULL,source TEXT,media INTEGER,data BLOB,thumb BLOB,added INTEGER,staff TEXT REFERENCES users);
CREATE TABLE IF NOT EXISTS offices(id TEXT PRIMARY KEY,label TEXT,address TEXT);
CREATE TABLE IF NOT EXISTS fx(code TEXT PRIMARY KEY,rate TEXT,updated INTEGER,manual TEXT);
CREATE TABLE IF NOT EXISTS fx_log(at INTEGER,code TEXT,rate TEXT,staff TEXT REFERENCES users);
CREATE TABLE IF NOT EXISTS series(year INTEGER PRIMARY KEY,n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS quotes(
  id INTEGER PRIMARY KEY, number TEXT NOT NULL, revision INTEGER NOT NULL,
  staff TEXT NOT NULL REFERENCES users, created INTEGER NOT NULL, client TEXT,
  phone TEXT,email TEXT, snapshot TEXT NOT NULL, UNIQUE(number,revision));
CREATE INDEX IF NOT EXISTS client_email ON quotes(email);
CREATE INDEX IF NOT EXISTS client_phone ON quotes(phone);
CREATE TABLE IF NOT EXISTS links(
  token TEXT PRIMARY KEY, quote INTEGER REFERENCES quotes, pin TEXT,days INTEGER,
  imageDays INTEGER, start INTEGER, imagesStart INTEGER, revoked INTEGER, created INTEGER);
CREATE TABLE IF NOT EXISTS visits(id TEXT PRIMARY KEY, link TEXT REFERENCES links, expires INTEGER);
CREATE TABLE IF NOT EXISTS events(at INTEGER, staff TEXT REFERENCES users, action TEXT, quote INTEGER REFERENCES quotes);
CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY,created INTEGER,kind TEXT,contact TEXT,reviewedBy TEXT REFERENCES users);
INSERT OR IGNORE INTO fx VALUES('INR','1',0,NULL);
`);
export const run = (sql, ...values) => db.prepare(sql).run(...values);
export const get = (sql, ...values) => db.prepare(sql).get(...values);
export const all = (sql, ...values) => db.prepare(sql).all(...values);
export function atomic(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
// Older installs stored just one encrypted draft per account. Copy the sealed
// bytes in the same transaction as the schema change, without re-encoding them.
atomic(() => {
  const columns = all('PRAGMA table_info(drafts)');
  const legacy = columns.length > 0 && !columns.some((column) => column.name === 'id');
  if (legacy) db.exec('ALTER TABLE drafts RENAME TO single_drafts');
  db.exec(`CREATE TABLE IF NOT EXISTS drafts(
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    staff TEXT NOT NULL REFERENCES users, payload TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS drafts_by_staff ON drafts(staff,updated DESC);`);
  if (legacy) {
    db.exec(`INSERT INTO drafts(staff,payload,updated)
             SELECT staff,payload,updated FROM single_drafts WHERE payload IS NOT NULL;
             DROP TABLE single_drafts;`);
  }
});
export const categories = {
  ME: 'Medical equipment',
  SI: 'Surgical instruments',
  HF: 'Hospital furniture',
  EQ: 'Electronic equipment',
  DISPOSABLE: 'Surgical disposables',
  HL: 'Hospital linen',
  MAP: 'Medical air products'
};
export function importProducts(rows) {
  const ids = new Set();
  atomic(() => {
    for (const { code, sheet, name: raw, cost, row, group } of rows) {
      let name = raw
        .replace(/@\s*\d+\s*%/g, ' ')
        .replace(/\(\s*(?:m|\d{8})\s*\)/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (group && /^\d+\s*(gas service|mm)/i.test(name)) name = group.trim() + ' · ' + name;
      const paise = cost == null ? null : Math.round(cost * 100);
      if (!categories[sheet] || !name || !code || ids.has(code) || (cost != null && (!Number.isSafeInteger(paise) || paise <= 0)))
        throw Error('Invalid stock row ' + row);
      ids.add(code);
      run(
        'INSERT INTO products VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET category=excluded.category,name=excluded.name,cost=excluded.cost,sheet=excluded.sheet,row=excluded.row',
        code,
        categories[sheet],
        name,
        paise,
        sheet,
        row
      );
    }
    run("INSERT INTO imports VALUES(?, 'stock', ?)", Date.now(), ids.size);
  });
}
export async function refreshRates() {
  const result = await fetch('https://open.er-api.com/v6/latest/INR', { signal: AbortSignal.timeout(12000) });
  if (!result.ok) throw Error('Currency feed unavailable');
  const feed = await result.json();
  if (feed.base_code !== 'INR' || feed.rates.INR !== 1 || !feed.time_last_update_unix) throw Error('Unexpected currency feed');
  atomic(() => {
    for (const [code, rate] of Object.entries(feed.rates)) {
      if (code !== 'INR' && /^[A-Z]{3}$/.test(code) && Number.isFinite(rate) && rate > 0)
        run(
          'INSERT INTO fx VALUES(?,?,?,NULL) ON CONFLICT(code) DO UPDATE SET rate=excluded.rate,updated=excluded.updated',
          code,
          String(rate),
          feed.time_last_update_unix * 1000
        );
    }
  });
}
