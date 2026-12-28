// This worker receives a single in-memory document. It has no database connection.
import { parentPort, workerData } from 'node:worker_threads';

import { extract as parse } from './list-parser.mjs';

export async function extract(bytes, ext) {
  const reader = ext === 'pdf' ? await import('pdfjs-dist/legacy/build/pdf.mjs') : await import('@e965/xlsx');
  return parse(bytes, ext, reader);
}
if (parentPort && workerData?.type === 'read-list') {
  try {
    parentPort.postMessage({ rows: await extract(Buffer.from(workerData.bytes), workerData.ext) });
  } catch (e) {
    parentPort.postMessage({ error: e.show ? e.message : 'Unable to read this file. Please use an unlocked PDF, Excel workbook or CSV.' });
  }
}
