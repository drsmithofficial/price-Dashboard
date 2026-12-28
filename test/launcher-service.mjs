// Short-lived portal for the cold-start test. Only use the test database.
import { basename } from 'node:path';

if (!basename(process.env.SWM_DATA || '').startsWith('swm-tests-') || Number(process.env.SWM_PORT) < 30000)
  throw new Error('Expected the isolated test environment.');
const { serve } = await import('../server/app.mjs');
const app = serve();
setTimeout(() => {
  app.close();
  app.closeAllConnections();
}, 2500);
