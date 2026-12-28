import { readFileSync } from 'node:fs';
import { photo } from './photos.mjs';
import { allow } from './quotes.mjs';
import { makeDocument } from './document-template.mjs';

const logo = 'data:image/png;base64,' + readFileSync(new URL('../src/assets/portal/swm.png', import.meta.url)).toString('base64');
export const { lock, documentHtml } = makeDocument({
  logo,
  getPhoto: async (id) => {
    allow(id, 'Image unavailable.', 404);
    return 'data:image/webp;base64,' + (await photo(id)).toString('base64');
  }
});
