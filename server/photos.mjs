import { get, run, token, unseal } from './store.mjs';
const pending = new Map();
async function encode(input) {
  const { default: sharp } = await import('sharp');
  const img = sharp(input, { limitInputPixels: 36000000, failOn: 'error' });
  if (!['png', 'webp', 'jpeg', 'avif', 'heif'].includes((await img.metadata()).format)) throw Error('Unsupported format');
  return Promise.all(
    [1600, 260].map((w) => img.clone().rotate().resize(w, w, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 88 }).toBuffer())
  );
}
export async function upload(name, input, staff) {
  const [image, thumb] = await encode(input);
  const id = token();
  run('INSERT INTO photos(id,name,data,thumb,added,staff) VALUES(?,?,?,?,?,?)', id, name, image, thumb, Date.now(), staff);
  return { id, name };
}
export async function photo(id, small = false) {
  const row = get('SELECT source,media,' + (small ? 'thumb' : 'data') + ' AS bytes FROM photos WHERE id=?', id);
  if (!row) throw Error('Image not found');
  if (row.bytes) return Buffer.from(row.bytes);
  if (!pending.has(id)) {
    const task = async () => {
      const url = 'https://www.drsmith.co.in/post-sale/api/products?share=' + unseal(row.source) + '&media=' + row.media;
      const r = await fetch(url, { signal: AbortSignal.timeout(18000), redirect: 'error' });
      if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw Error('Unavailable');
      const pair = await encode(Buffer.from(await r.arrayBuffer()));
      run('UPDATE photos SET data=?,thumb=? WHERE id=?', ...pair, id);
      return pair;
    };
    pending.set(
      id,
      task().finally(() => pending.delete(id))
    );
  }
  return (await pending.get(id))[small ? 1 : 0];
}
