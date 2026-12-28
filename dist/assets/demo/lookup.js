import { extract } from './list-parser.js';
import { matchRows } from './match.js';

export async function lookup(file, format, catalogue) {
  try {
    const reader = format === 'pdf' ? await import('./pdf.js') : await import('./xlsx.js');
    if (format === 'pdf') reader.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.js', import.meta.url).href;
    const rows = await extract(new Uint8Array(await file.arrayBuffer()), format, reader);
    return { rows: matchRows(rows, catalogue) };
  } catch (err) {
    if (err.show) throw err;
    throw Error('Could not read the file. Select a text PDF, Excel workbook or CSV.');
  }
}
