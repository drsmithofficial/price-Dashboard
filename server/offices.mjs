import { readFileSync } from 'node:fs';
export function officesFromMap() {
  const js = readFileSync(new URL('../src/assets/js/pages/dashboard-map.js', import.meta.url), 'utf8');
  const labels = [
    'Jhajjar, Haryana',
    'Kapashera, Delhi',
    'Patna, Bihar',
    'Kolkata, West Bengal',
    'Varanasi, Uttar Pradesh',
    'Guwahati, Assam',
    'Nagpur, Maharashtra',
    'Sharjah, UAE',
    'Daryaganj, Delhi',
    'Bhagirath Place, Delhi'
  ];
  const places = [...js.matchAll(/name: '([^']+)',\s*address: '([^']+)'/g)];
  if (places.length !== labels.length) throw Error('Review office labels before importing.');
  return places.map(([, name, address], i) => {
    if (!labels[i].startsWith(name.split(',')[0])) throw Error('Unrecognized location');
    return { id: name, label: labels[i], address };
  });
}
