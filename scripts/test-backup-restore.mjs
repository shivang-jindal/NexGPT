/**
 * Backup/restore acceptance checks.
 *
 * These are deliberately round-trip tests rather than source-text checks:
 * the important contract is that a valid snapshot survives, while a malformed
 * snapshot cannot replace the operator's current data.
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.backuptest-'));
const entry = path.join(outDir, 'entry.ts');
const bundle = path.join(outDir, 'bundle.cjs');

writeFileSync(
  entry,
  `
import { loadWorkOS, restoreWorkOS } from '@/shared/store/persistence';
import { restoreWholesalerSnapshot } from '@/store/workosStore';

const values = new Map();
const localStorage = {
  get length() { return values.size; },
  getItem(key) { return values.has(key) ? values.get(key) : null; },
  setItem(key, value) { values.set(String(key), String(value)); },
  removeItem(key) { values.delete(String(key)); },
  key(index) { return [...values.keys()][index] ?? null; },
};
(globalThis).window = { localStorage };

const report = {};
report.projectValid = restoreWorkOS({
  projects: [{ id: 'p1' }],
  tasks: [],
  settings: { theme: 'dark' },
  ui: { sidebarOpen: false },
  savedAt: '2026-01-01T00:00:00.000Z',
});
const afterValid = JSON.parse(values.get('workos::v1'));
report.projectRoundTrip = afterValid.projects.length === 1 &&
  afterValid.settings.theme === 'dark' &&
  Array.isArray(afterValid.toasts) &&
  typeof afterValid.savedAt === 'string';
report.projectLoaded = loadWorkOS().projects.length === 1;

const beforeInvalid = values.get('workos::v1');
report.projectWrongCollectionRejected = restoreWorkOS({ projects: 'corrupt' }) === false;
report.projectStorageUntouched = values.get('workos::v1') === beforeInvalid;
report.projectWrongNestedShapeRejected = restoreWorkOS({ ui: [] }) === false;

report.wholesalerWrongCollectionRejected = restoreWholesalerSnapshot({ stockItems: 'corrupt' }) === false;
// Settings backs these two non-array slices up as well. They must be validated
// too — a malformed session would be spread into the store and crash consumers.
report.wholesalerBadSessionRejected = restoreWholesalerSnapshot({ whatsappSession: 'corrupt' }) === false;
report.wholesalerBadActiveChatRejected = restoreWholesalerSnapshot({ activeAiChatId: 42 }) === false;
report.wholesalerValid = restoreWholesalerSnapshot({
  stockItems: [],
  audienceContacts: [],
  appSettings: { shopName: 'Pilot shop' },
  savedAt: '2026-01-01T00:00:00.000Z',
});
const wholesaler = JSON.parse(values.get('workos-wholesaler::v1'));
report.wholesalerRoundTrip = Array.isArray(wholesaler.stockItems) && wholesaler.appSettings.shopName === 'Pilot shop';

process.stdout.write(JSON.stringify(report));
`,
  'utf8',
);

await build({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  outfile: bundle,
  jsx: 'automatic',
  logLevel: 'error',
  alias: { '@': path.join(root, 'src') },
});

const run = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
rmSync(outDir, { recursive: true, force: true });
if (run.status !== 0) {
  console.error(run.stderr || run.stdout);
  process.exit(1);
}

const result = JSON.parse(run.stdout);
let pass = 0;
let fail = 0;
for (const [name, value] of Object.entries(result)) {
  if (value) {
    pass++;
    console.log(`  ok    ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}`);
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
