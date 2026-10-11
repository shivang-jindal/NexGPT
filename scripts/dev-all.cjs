/**
 * Runs the Vite dev server and the local backend together.
 *
 *   npm run dev:all
 *
 * Both processes share this terminal. Closing it stops both. Use `npm run dev`
 * and `npm run sidecar` separately if you prefer separate windows.
 *
 * Both are launched as `node <script>.js` rather than through `npx`/`npm`
 * shims. On Windows those shims are `.cmd` files, which cannot be spawned
 * without a shell — and with a shell, argv is concatenated unescaped. Running
 * the real entry points keeps `shell: false`, matching the backend's own
 * no-shell guarantee.
 */

'use strict';

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..');

/** Locates an entry point, with a clear error if dependencies are missing. */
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

function run(label, script, args = []) {
  const child = spawn(process.execPath, [script, ...args], {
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
    process.stdout.write(`${prefix}exited with code ${code}\n`);
    shutdown();
  });

  return child;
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

console.log('');
console.log('  NexGPT - starting dev server + local backend');
console.log('');

children.push(
  run(
    'web',
    entry('vite', [
      path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
      path.join(root, '..', 'vite', 'bin', 'vite.js'),
    ])
  )
);

// Give Vite a moment to bind before the backend starts probing anything.
setTimeout(() => {
  children.push(run('backend', path.join(root, 'sidecar', 'server.cjs')));
}, 1200);
