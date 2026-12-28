// Portable sample snapshots. The PIN travels separately. There is no service
// to limit guesses or recall a copied link, so use fictional information only.
const encoder = new TextEncoder();
async function keyFor(pin, salt) {
  const input = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
    input,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
function encode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export async function makeLink(q, expires, image) {
  const { client, office, items, author, position, fx } = q.data;
  // Only include fields that the customer can see.
  const data = {
    client,
    office,
    author,
    position,
    fx: { code: fx.code },
    items: items.map((p) => ({ name: p.name, amount: p.amount, image: p.image ? image(p.image) : '' }))
  };
  const text = JSON.stringify({ data, expires, number: q.number, revision: q.revision, created: q.created });
  if (encoder.encode(text).length > 175000) throw Error('This demo link would be too long. Use smaller photos or fewer items.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(q.access.pin, salt);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(text));
  const bytes = new Uint8Array(28 + encrypted.byteLength);
  bytes.set(salt);
  bytes.set(iv, 16);
  bytes.set(new Uint8Array(encrypted), 28);
  return new URL('quotation.html#' + encode(bytes), location.href).href;
}
export async function readLink(fragment, pin) {
  if (!/^[\w-]{60,240000}$/.test(fragment)) throw Error('Invalid demo link.');
  const bytes = Uint8Array.from(atob(fragment.replaceAll('-', '+').replaceAll('_', '/')), (s) => s.charCodeAt(0));
  const key = await keyFor(pin, bytes.subarray(0, 16));
  const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(16, 28) }, key, bytes.subarray(28));
  return JSON.parse(new TextDecoder().decode(text));
}
