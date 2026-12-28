import { Worker } from 'node:worker_threads';
import { all } from './store.mjs';
import { allow } from './quotes.mjs';
import { matchRows } from './match.mjs';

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
