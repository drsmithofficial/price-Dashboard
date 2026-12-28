import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';

// Probe the portal directly. In particular, don't wait for the Windows HTTP
// proxy or the default TCP timeout when the service hasn't started yet.
function ready(port) {
  const url = `http://127.0.0.1:${port}/dist/dashboard/index.html`;
  return new Promise((resolve, reject) => {
    const req = get(url, { agent: false }, (res) => {
      let html = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (html += chunk));
      res.on('error', reject);
      res.on('end', () => {
        if (res.statusCode === 200 && html.includes('<title>SWM Rates Portal</title>')) resolve(true);
        else reject(new Error(`Another application is using port ${port}.`));
      });
    });
    const timer = setTimeout(() => req.destroy(), 150);
    req.on('close', () => clearTimeout(timer));
    req.on('error', () => resolve(false));
  });
}

export async function launch(port = 4317, entry = 'server/app.mjs') {
  if (await ready(port)) return;
  const child = spawn(process.execPath, [entry], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, SWM_PORT: String(port) },
    detached: true,
    windowsHide: true,
    stdio: 'ignore'
  });
  let failure;
  child.once('error', (err) => (failure = err));
  child.unref();
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    await wait(40);
    if (await ready(port)) return child;
    if (failure) throw failure;
    if (child.exitCode !== null) break;
  }
  throw new Error('The local service did not start. Run npm start in the project folder to see the error.');
}

if (import.meta.main) {
  try {
    await launch();
    console.log('SWM Rates Portal is ready.');
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
