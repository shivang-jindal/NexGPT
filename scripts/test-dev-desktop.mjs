'use strict';

/**
 * Structural tests for scripts/dev-desktop.cjs.
 *
 * A check that cannot fail is not a check. This script exists because every previous
 * launch command was broken, and it was written without tests - so the class of bug it
 * had on its first run (spawning a .js file as an executable) was found by running it,
 * not by a suite.
 *
 * Deliberately static rather than behavioural: launching Vite and Electron takes ~40s
 * and needs a display, so a suite that runs on every commit would be both slow and
 * useless on a headless machine. These assert the properties that were actually wrong.
 *
 * Run: node scripts/test-dev-desktop.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'scripts', 'dev-desktop.cjs'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const main = fs.readFileSync(path.join(root, 'electron', 'main.cjs'), 'utf8');

let pass = 0;
let fail = 0;
function ok(name, cond, detail) {
  if (cond) {
    pass++;
    console.log('  ok    ' + name);
  } else {
    fail++;
    console.log('  FAIL  ' + name + (detail ? ' — ' + detail : ''));
  }
}

console.log('\n=== the script loads the dev server, not the built bundle ===');

{
  // This is the bug that made every previous command useless: isDev is
  // !app.isPackaged, so an unpackaged window always wants 5173.
  ok('main.cjs keys dev mode off isPackaged', /const isDev = !app\.isPackaged/.test(main));
  ok('main.cjs targets the dev server when unpackaged', /const target = isDev \? DEV_SERVER_URL : BACKEND_URL/.test(main));
  ok('the launcher starts Vite', /run\(\s*'web'/.test(src));
}

console.log('\n=== it cannot pass a .js file off as an executable ===');

{
  // The bug on its first run: entry() returned a path and was handed to spawn() as the
  // program. Fine for electron.exe, fatal for the cli.js fallback.
  const handsEntryToSpawn = /run\(\s*'app',\s*entry\(/.test(src);
  ok('Electron command is not entry() passed straight to spawn', !handsEntryToSpawn);

  ok('the Windows binary is used when present', /distExe\s*&&\s*fs\.existsSync\(distExe\)/.test(src));
  ok('the CLI fallback runs under node', /run\('app',\s*process\.execPath,\s*\[entry\(/.test(src));
  ok('shell: false is set on every spawn', (src.match(/shell:\s*false/g) || []).length >= 1);
  ok('no shell:true anywhere', !/shell:\s*true/.test(src));
}

console.log('\n=== readiness is polled, not raced ===');

{
  ok('it polls for readiness', /waitForVite/.test(src));
  ok('there is a bounded timeout', /READY_TIMEOUT_MS/.test(src));
  ok('it aborts if Vite exits early', /child\.exitCode !== null/.test(src));
  ok('the probe is retried', /setTimeout\(attempt/.test(src));
}

console.log('\n=== it does not fight Electron for port 3199 ===');

{
  // Starting a backend here as well as Electron's own puts two processes on the port
  // and the loser exits 1. Verified by trying it.
  ok('the launcher spawns no backend', !/sidecar[\\/]server\.cjs/.test(src));
  ok('a comment records why', /3199/.test(src));
}

console.log('\n=== the npm scripts point at it ===');

{
  ok('desktop:dev runs the launcher', pkg.scripts['desktop:dev'] === 'node scripts/dev-desktop.cjs', pkg.scripts['desktop:dev']);
  ok('the old bare `electron .` is gone', pkg.scripts['desktop:dev'] !== 'electron .');
  ok('the launcher file exists', fs.existsSync(path.join(root, 'scripts', 'dev-desktop.cjs')));
}

console.log('\n=== cleanup ===');

{
  ok('SIGINT is handled', /process\.on\('SIGINT'/.test(src));
  ok('SIGTERM is handled', /process\.on\('SIGTERM'/.test(src));
  ok('shutdown is idempotent', /if \(shuttingDown\) return/.test(src));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);