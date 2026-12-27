import { copyFileSync, cpSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { compileString } from 'sass';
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
for (const p of ['dashboard/index.html', 'index.html']) copyFileSync('src/html/' + p, 'dist/' + p);
