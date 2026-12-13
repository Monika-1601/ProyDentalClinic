// Ejecución a demanda de casos de prueba.
//   npm run tc -- TC-094 TC-095            casos sueltos
//   npm run tc -- TC-094..TC-105           rango
//   npm run tc -- --hu 05                  por historia (01..09 o SEG)
//   npm run tc -- --p P1 --hu 06           por prioridad y/o historia
//   npm run tc -- --list --p P2            solo listar
//   Cualquier otra opción se pasa a Playwright (--headed, --ui, --debug).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cases = JSON.parse(readFileSync(new URL('../tests/data/cases.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const ids = [];
const extra = [];
let hu, priority;

const fail = (message) => { console.error(message); process.exit(1); };
const normalize = (text) => `TC-${text.replace(/^TC-?/i, '').padStart(3, '0')}`;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--list') extra.push('--list');
  else if (arg === '--hu') { const v = String(args[++i] ?? ''); hu = /^seg$/i.test(v) ? 'SEG' : v.replace(/^HU-?(001-)?/i, '').padStart(2, '0'); }
  else if (arg === '--p') priority = String(args[++i] ?? '').toUpperCase();
  else if (/^(TC-?)?\d+\.\.(TC-?)?\d+$/i.test(arg)) {
    const [a, b] = arg.split('..').map((x) => Number(normalize(x).slice(3)));
    for (let n = a; n <= b; n++) ids.push(normalize(String(n)));
  } else if (/^(TC-?)?\d+$/i.test(arg)) ids.push(normalize(arg));
  else extra.push(arg);
}

const unknown = ids.filter((id) => !cases[id]);
if (unknown.length) fail(`Casos inexistentes: ${unknown.join(', ')}`);
if (!ids.length && !hu && !priority) fail('Indique casos, --hu o --p. Para toda la suite use: npm test');

const selected = Object.keys(cases).filter((id) =>
  (!ids.length || ids.includes(id)) && (!hu || cases[id].hu === hu) && (!priority || cases[id].priority === priority));
if (!selected.length) fail('Ningún caso coincide con el filtro.');
console.log(`${selected.length} caso(s) seleccionado(s).`);

const cli = `${root}node_modules/@playwright/test/cli.js`;
const grep = `(${selected.join('|')}) `;
const REPORT_DIR = `reportes/a-demanda/${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;
const result = spawnSync(process.execPath, [cli, 'test', '--grep', grep, ...extra], { cwd: root, stdio: 'inherit', env: { ...process.env, REPORT_DIR } });
if (!extra.includes('--list')) console.log(`\nReporte: npx playwright show-report ${REPORT_DIR}/html`);
process.exit(result.status ?? 1);
