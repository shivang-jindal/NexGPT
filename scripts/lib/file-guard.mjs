/**
 * Restore-on-exit for test scripts that mutate tracked files.
 *
 * ## Why this exists
 *
 * Three test scripts deliberately break a file to prove a validator catches it:
 * `test-stray-throw-guard.mjs` (the workflow), `test-validator.mjs` and
 * `test-wildcard-invariant.mjs` (the Firestore and RTDB rules). They each restored the
 * original in a `finally`.
 *
 * A `finally` does not run on SIGKILL, `taskkill /F`, Task Manager's "End task", an
 * OOM kill, or a power cut. Verified: a child that mutated a file inside a `try` and
 * was then hard-killed left the file mutated, with the `finally` never running.
 *
 * After any of those, `firestore.rules` is left in the form whose entire purpose is to
 * defeat the profile rule - a silently weakened authorisation boundary that the next
 * person to open the repo inherits.
 *
 * ## What this does
 *
 * 1. Writes the original to `<file>.bak` BEFORE mutating. The backup lives on disk, so
 *    it survives the process dying however it dies.
 * 2. Registers SIGINT/SIGTERM/SIGHUP handlers that restore and exit.
 * 3. Removes the backup once the mutation is undone.
 * 4. On startup, sweeps away stale `<file>.bak` files from an earlier hard kill and
 *    restores them, so a crash is repaired by the next run rather than discovered by
 *    a human.
 *
 * `exit` is used rather than relying on `finally` alone, because the whole point is
 * that `finally` is not guaranteed.
 */
import fs from 'node:fs';
import path from 'node:path';

const BAK_SUFFIX = '.nexgpt-test-backup';

/**
 * Repairs anything a previous hard kill left behind, then returns the paths checked.
 * Call this before reading the file you intend to mutate.
 */
export function recoverStaleBackups(files) {
  const repaired = [];
  for (const file of files) {
    const bak = file + BAK_SUFFIX;
    try {
      if (fs.existsSync(bak)) {
        // copyFileSync throws EPERM on Windows when the target file carries
        // the Hidden attribute (as tsbuildinfo files do here). writeFileSync
        // overwrites in place and works regardless, so use it for the restore.
        fs.writeFileSync(file, fs.readFileSync(bak));
        fs.rmSync(bak, { force: true });
        repaired.push(file);
        console.log(`  recovered ${path.basename(file)} from a previous interrupted run`);
      }
    } catch (err) {
      // A backup that cannot be restored is reported rather than ignored: silently
      // proceeding could mean validating a file that a previous run left broken.
      console.error(`  could not restore ${file} from ${bak}: ${err.message}`);
      throw err;
    }
  }
  return repaired;
}

/**
 * Guards a set of files across a mutation.
 *
 * @param {string[]} files Absolute or cwd-relative paths that will be modified.
 * @returns {{ restore: () => void, release: () => void }}
 */
export function guardFiles(files) {
  const originals = new Map();

  for (const file of files) {
    const bak = file + BAK_SUFFIX;
    if (!fs.existsSync(file)) {
      throw new Error(`cannot guard a file that does not exist: ${file}`);
    }
    const contents = fs.readFileSync(file);
    originals.set(file, contents);
    // The on-disk copy is what survives a hard kill.
    fs.writeFileSync(bak, contents);
  }

  let restored = false;

  const restore = () => {
    if (restored) return;
    restored = true;
    for (const [file, contents] of originals) {
      try {
        fs.writeFileSync(file, contents);
        fs.rmSync(file + BAK_SUFFIX, { force: true });
      } catch (err) {
        console.error(`  FAILED to restore ${file}: ${err.message}`);
        console.error(`  A copy is at ${file + BAK_SUFFIX} - restore it by hand.`);
      }
    }
  };

  const onSignal = (signal) => {
    console.log(`\n  ${signal} received - restoring ${originals.size} file(s) from disk backup`);
    restore();
    process.exit(130);
  };

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => onSignal(signal));
  }

  // An unexpected crash still gets a chance to restore, unlike a hard kill.
  process.on('uncaughtException', (err) => {
    console.error('  uncaught exception:', err);
    restore();
    process.exit(1);
  });

  return {
    restore,
    /** Called after a successful restore so the handlers do not linger. */
    release: () => {
      restore();
    },
  };
}