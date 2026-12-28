import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Live Server routes only local SWM entry pages to the portal', { skip: process.platform !== 'win32' }, (t) => {
  const compiler = join(process.env.WINDIR, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe');
  const dir = mkdtempSync(join(tmpdir(), 'swm-router-'));
  const source = join(dir, 'RouterTest.cs');
  const exe = join(dir, 'RouterTest.exe');
  t.after(() => {
    for (const file of [source, exe]) if (existsSync(file)) unlinkSync(file);
    rmdirSync(dir);
  });
  // Use a separate entry point so the test can't start a browser or the installed portal.
  writeFileSync(source, `
    using System;
    class RouterTest {
        static void Check(string url, string root, bool expected) {
            if (PortalLauncher.IsPortal(new Uri(url), root) != expected)
                throw new Exception("Unexpected routing for " + url);
        }
        static void Main() {
            const string root = "/repo/price-Dashboard/";
            const string host = "http://127.0.0.1:5500";
            Check(host + root + "index.html", root, true);
            Check(host + root + "dist/dashboard/index.html", root, true);
            Check("http://localhost:5501/dist/index.html", "/", true);
            Check(host + "/index.html", "/", true);
            Check(host + "/repo/surgical-whole-sale-mart/index.html", root, false);
            Check(host + root + "other/index.html", root, false);
            Check("https://example.org" + root + "index.html", root, false);
            Check("http://user@localhost" + root + "index.html", root, false);
        }
    }`);
  const launcher = join(import.meta.dirname, '..', 'server', 'PortalLauncher.cs');
  execFileSync(compiler, ['/nologo', '/main:RouterTest', '/out:' + exe, launcher, source], { windowsHide: true, encoding: 'utf8' });
  execFileSync(exe, [], { windowsHide: true });
});
