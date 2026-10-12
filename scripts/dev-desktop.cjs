/**
 * Launches NexGPT on a developer machine, in one command.
 *
 *   npm run desktop:dev
 *
 * ## Why this script exists
 *
 * `electron/main.cjs` sets `const isDev = !app.isPackaged`, so an unpackaged Electron
 * run always loads `http://localhost:5173` — the Vite dev server — never the built
 * `dist/`. That made the existing scripts all wrong in different ways:
 *
 *   desktop:dev  `electron .`                -> ERR_CONNECTION_REFUSED, no Vite running
 *   desktop      `npm run build && electron .` -> builds dist, then still asks for 5173
 *   dev:all      Vite + backend, no window    -> serves the UI in a browser tab
 *
 * So there was no single command that opened the app in a window. That is the exact
 * thing this was supposed to avoid: an end user should not have to know that a dev
 * server has to be running first.
 *
 * This starts Vite, waits until it actually answers, then launches Electron. Electron
 * spawns the backend itself, so this does not - starting one here as well would put two
 * processes on port 3199 and they would fight (and the second to bind would exit 1).
 *
 * Vite is polled rather than given a fixed delay. A fixed delay is a race: on a cold
 * start, or a slow disk, Electron loads before Vite is listening and shows a connection
 * error that looks like a bug in the app.
 *
 * Closing the window, or Ctrl+C here, stops everything.
 */

'use strict';

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');

const root = path.join(__dirname, '..');

const VITE_PORT = Number(process.env.WORKOS_VITE_PORT || 5173);
const VITE_URL = `http://localhost:${VITE_PORT}/`;
const READY_TIMEOUT_MS = 60_000;

/** Locates an entry point, with a clear message if dependencies are missing. */
function entry(label, candidates) {
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  console.error(
    `\n  Could not find the ${label} entry point. Tried:\n` +
      candidates.map((c) => `    ${c}`).join('\n') +
      '\n\n  Dependencies are probably not installed. Run `npm install`.\n'
  );
  process.exit(1);
}

const children = [];
let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const c of children) {
    try {
      c.kill();
    } catch {
      /* already gone */
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

function run(label, command, args) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
  });

  const prefix = `[${label}] `;
  const pipe = (stream) => {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      for (const line of chunk.split('\n')) {
        if (line.trim()) process.stdout.write(prefix + line + '\n');
      }
    });
  };
  pipe(child.stdout);
  pipe(child.stderr);

  child.on('error', (err) => {
    process.stdout.write(`${prefix}failed to start: ${err.message}\n`);
    shutdown();
  });

  child.on('exit', (code) => {
    if (shuttingDown) return;
    process.stdout.write(`${prefix}exited with code ${code}\n`);
    shutdown();
  });

  children.push(child);
  return child;
}

/** Resolves true once Vite answers, false on timeout or early exit. */
function waitForVite(child) {
  return new Promise((resolve) => {
    const deadline = Date.now() + READY_TIMEOUT_MS;

    const attempt = () => {
      if (child.exitCode !== null) {
        console.error('\n  Vite exited before it was ready. See the log above.\n');
        return resolve(false);
      }

      const req = http.get(VITE_URL, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.on('error', () => {
        if (Date.now() > deadline) {
          console.error(`\n  Vite did not answer ${VITE_URL} within ${READY_TIMEOUT_MS / 1000}s.\n`);
          return resolve(false);
        }
        setTimeout(attempt, 400);
      });
      req.setTimeout(4000, () => req.destroy());
    };

    attempt();
  });
}

(async () => {
  console.log('');
  console.log('  NexGPT - starting');
  console.log('');

  run('web', process.execPath, [
    entry('Vite', [
      path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
      path.join(root, '..', 'vite', 'bin', 'vite.js'),
    ]),
    '--port',
    String(VITE_PORT),
    // Fail loudly rather than silently moving to 5174, which Electron would never look
    // at because DEV_SERVER_URL is a fixed constant.
    '--strictPort',
  ]);

  process.stdout.write(`  waiting for ${VITE_URL}\n`);
  const ready = await waitForVite(children[0]);
  if (!ready) {
    shutdown();
    return;
  }
  process.stdout.write('  dev server ready - opening NexGPT\n');

  // Electron's own main process spawns the backend. Deliberately not starting one
  // here: two processes on port 3199 means the second exits 1.
  //
  // The command and its arguments have to be resolved together. An earlier version
  // passed `entry(...)` straight through as the executable, which works for
  // electron.exe but not for the cli.js fallback - a .js file is not executable on
  // Windows, and cli.js has to be run BY node rather than as the program itself.
  // Verified: spawning cli.js directly fails with "the system cannot find all the
  // information required".
  const distExe =
    process.platform === 'win32'
      ? path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
      : null;

  if (distExe && fs.existsSync(distExe)) {
    run('app', distExe, ['.']);
  } else {
    // No prebuilt binary on this platform or install - go through the CLI shim.
    run('app', process.execPath, [entry('Electron CLI', [
      path.join(root, 'node_modules', 'electron', 'cli.js'),
    ]), '.']);
  }
})();