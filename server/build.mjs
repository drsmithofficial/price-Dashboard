import { copyFileSync, cpSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { compileString } from 'sass';
import { officesFromMap } from './offices.mjs';
import { makeDocument } from './document-template.mjs';
const target = 'dist/assets/portal';
mkdirSync(target, { recursive: true });
cpSync('src/assets/portal', target, { recursive: true });
for (const name of ['dashboard-map.js', 'india-gulf-map.js']) copyFileSync('src/assets/js/pages/' + name, 'dist/assets/js/pages/' + name);
for (const [path, name] of [
  ['@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2', 'manrope.woff2'],
  ['@fontsource-variable/manrope/LICENSE', 'manrope-license.txt'],
  ['feather-icons/dist/feather-sprite.svg', 'icons.svg'],
  ['feather-icons/LICENSE', 'feather-license.txt']
])
  copyFileSync('node_modules/' + path, target + '/' + name);
const scss = readFileSync('src/assets/scss/themes/components/_widget.scss', 'utf8');
const map = scss.slice(
  scss.indexOf('#world-map-markers {'),
  scss.indexOf('//', scss.indexOf('pointer-events: none;', scss.indexOf('#location-status:not(:empty)')))
);
writeFileSync(target + '/map.css', compileString(map).css);
copyFileSync('src/html/dashboard/index.html', 'dist/dashboard/index.html');

// Standalone GitHub Pages showcase. Only public assets and synthetic data
// belong here. Building this bundle never opens the installed portal store.
const demo = 'dist/assets/demo';
cpSync('src/assets/demo', demo, { recursive: true });
for (const file of ['document-template', 'match', 'list-parser'])
  copyFileSync('server/' + file + '.mjs', demo + '/' + file + '.js');
for (const [file, dest] of [
  ['decimal.js/decimal.mjs', 'decimal.js'],
  ['decimal.js/LICENCE.md', 'decimal-license.txt'],
  ['@e965/xlsx/xlsx.mjs', 'xlsx.js'],
  ['@e965/xlsx/LICENSE', 'xlsx-license.txt'],
  ['pdfjs-dist/build/pdf.min.mjs', 'pdf.js'],
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdf.worker.js'],
  ['pdfjs-dist/LICENSE', 'pdf-license.txt']
]) {
  const text = readFileSync('node_modules/' + file, 'utf8').replaceAll('\r\n', '\n');
  writeFileSync(demo + '/' + dest, text.trimEnd() + '\n');
}
writeFileSync(demo + '/offices.js', 'export default ' + JSON.stringify(officesFromMap(), null, 2) + ';\n');
const preview = makeDocument({ logo: '../assets/portal/swm.png', demo: true });
writeFileSync('dist/dashboard/quotation.html', preview.lock());

// Render the same login without dashboard scripts, map assets or server calls.
// File URLs cannot reliably reference a separate SVG sprite, so embed just
// the five symbols that the sign-in form needs.
const dashboard = readFileSync('src/html/dashboard/index.html', 'utf8');
const signin = dashboard.slice(dashboard.indexOf('<div id="signin">'), dashboard.indexOf('<div id="workspace"')).trim();
const sprite = readFileSync(target + '/icons.svg', 'utf8');
const symbols = ['mail', 'lock', 'eye', 'eye-off', 'arrow-right'].map((id) => {
  const start = sprite.indexOf(`<symbol id="${id}"`);
  if (start < 0) throw new Error('Missing login icon ' + id);
  return sprite.slice(start, sprite.indexOf('</symbol>', start) + '</symbol>'.length);
});
const entry = readFileSync('src/html/index.html', 'utf8')
  .replace('<!-- login-icons -->', `<svg aria-hidden="true" style="position:absolute;width:0;height:0"><defs>${symbols.join('')}</defs></svg>`)
  .replace('<!-- login-form -->', signin.replaceAll('../assets/portal/icons.svg#', '#'));
writeFileSync('dist/index.html', entry);
writeFileSync('index.html', entry.replaceAll('"assets/portal/', '"dist/assets/portal/').replace('"dashboard/index.html"', '"dist/dashboard/index.html"'));
