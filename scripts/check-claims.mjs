/**
 * Enforces how verification claims are written in the docs.
 *
 * ## The failure this exists to prevent
 *
 * Twice in this repo a conclusion about how the system actually behaves was written into
 * documentation and was simply wrong:
 *
 * 1. "The Google provider is disabled" — inferred from `getProjectConfig` returning no
 *    `signInMethods`. That endpoint does not return provider lists to a web API key at all,
 *    so its silence carried no information. The provider was on; a screenshot of the console
 *    said so, and the doc was the thing that was wrong.
 * 2. "The resolved-before-open branch is untested" — a test that passed while the code it
 *    was meant to protect was deliberately inverted.
 *
 * Both share one shape: **a conclusion drawn from a signal that could not distinguish the
 * claim from its negation.** A green result read as proof. A missing field read as evidence
 * of a missing feature.
 *
 * ## What this enforces
 *
 * Three rules, all machine-checkable:
 *
 * - **A closed vocabulary for status.** Every item in docs/manual-verification.md declares
 *   `Status: automated`, `Status: needs a human`, or `Status: environment`. No free prose.
 *   "Confirmed working" is not a status; it is an assertion with no test attached.
 *
 * - **Automated claims must name a runnable check, and that check must exist.** This is the
 *   one that actually bites: you cannot record a status of "automated" without pointing at a
 *   command, and the command is verified to exist and to be wired into the test chain. A
 *   claim of verification with no check behind it fails here.
 *
 * - **A negative conclusion about system state must sit beside a control or a hedge.** The
 *   exact phrasings that caused the incident are matched. Occurrences inside fenced code
 *   blocks or quotation marks are exempt, because those are the documentation *explaining*
 *   the mistake rather than repeating it.
 *
 * Run: node scripts/check-claims.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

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

const root = process.cwd();
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const DOC = 'docs/manual-verification.md';

const pkg = JSON.parse(read('package.json'));
const scripts = pkg.scripts || {};
const chain = scripts.test || '';

/* -------------------------------------------------------------------------- */
/* blank out fenced code blocks and quoted spans, so explanations are exempt    */
/* -------------------------------------------------------------------------- */

function proseOnly(markdown) {
  const lines = markdown.split('\n');
  let inFence = false;
  return lines
    .map((line) => {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        return '';
      }
      if (inFence) return '';
      // Drop anything inside double quotes: those are quotations of a mistake being
      // explained, not claims being made.
      return line.replace(/"[^"]*"/g, '""');
    })
    .join('\n');
}

/* -------------------------------------------------------------------------- */
/* 1. status vocabulary                                                        */
/* -------------------------------------------------------------------------- */

console.log('\n=== every item declares a status from the closed vocabulary ===');

const STATUSES = ['automated', 'needs a human', 'environment'];
const doc = read(DOC);
const sections = doc.split(/^## /m).filter((s) => /^\d+\./.test(s));

ok('the checklist has sections', sections.length >= 5, `found ${sections.length}`);

for (const section of sections) {
  const title = section.split('\n')[0].trim();
  const m = /\*\*Status:\s*([^.*]+?)\.?\*\*/.exec(section);
  if (!m) {
    ok(`"${title}" declares a Status`, false, 'no `**Status: ...**` line found');
    continue;
  }
  const declared = m[1].trim().toLowerCase();
  const matched = STATUSES.find((s) => declared.startsWith(s));
  ok(
    `"${title}" uses a recognised status`,
    !!matched,
    `"${declared}" is not one of: ${STATUSES.join(', ')}`,
  );
}

/* -------------------------------------------------------------------------- */
/* 2. automated claims must name a check that exists and is wired in           */
/* -------------------------------------------------------------------------- */

console.log('\n=== every "automated" claim names a check that exists and runs in CI ===');

/**
 * Designates the command that backs a claim.
 *
 * `Check:`            must be wired into `npm test` — it is CI coverage.
 * `Check (manual):`   must exist and be defined, but need not be. Reserved for checks that
 *                      reach the network or a real service, which cannot be CI coverage
 *                      without making the suite flaky and environment-dependent.
 *
 * The distinction exists so a live-network diagnostic is never recorded as automated
 * coverage it does not have.
 */
const CHECK_LINE = /^\s*Check(\s*\(manual\))?:\s*(.+)$/m;

for (const section of sections) {
  const title = section.split('\n')[0].trim();
  const statusMatch = /\*\*Status:\s*([^.*]+?)\.?\*\*/.exec(section);
  const declared = statusMatch ? statusMatch[1].trim().toLowerCase() : '';
  const marker = CHECK_LINE.exec(section);

  if (!declared.startsWith('automated')) {
    // Not claiming automation, so no check is required. But a `Check:` marker still has to
    // resolve if one is present — a section may automate part of itself and hand off the
    // rest, which is exactly what the sign-in item does.
    if (marker) verifyCheck(title, marker[2], marker[1]);
    continue;
  }

  ok(`"${title}" carries a \`Check:\` marker`, !!marker, 'a status of "automated" with nothing to run is an assertion, not a verification');
  if (marker) verifyCheck(title, marker[2], marker[1]);
}

/**
 * Resolves the command named by a `Check:` marker.
 *
 * Accepts `npm run X`, `node scripts/x.mjs`, or several joined by commas. A referenced
 * script must exist on disk; a referenced npm script must be defined, and — unless the
 * marker declares itself manual — wired into `npm test`, because a check nobody runs is not
 * verification of anything.
 */
function verifyCheck(title, raw, manualMarker) {
  const manual = !!manualMarker;
  const refs = [...raw.matchAll(/npm run ([a-z][a-z0-9:]*)/g)].map((m) => m[1]);
  const files = [...raw.matchAll(/node (scripts\/[a-z0-9._-]+\.mjs)/g)].map((m) => m[1]);

  ok(
    `  "${title}" names at least one command`,
    refs.length + files.length > 0,
    `nothing runnable in: ${raw.slice(0, 60)}`,
  );

  for (const f of files) {
    ok(`  ${f} exists`, existsSync(path.join(root, f)));
  }
  for (const r of refs) {
    ok(`  npm run ${r} is defined`, typeof scripts[r] === 'string', 'named in docs but absent from package.json');
    if (manual) {
      // Deliberately not required in the chain; that is what "manual" records.
      continue;
    }
    const runsInTest = chain.split('&&').some((part) => part.trim() === `npm run ${r}`);
    ok(`  npm run ${r} is wired into \`npm test\``, runsInTest, 'documented as a check but never run by CI');
  }
}

/* -------------------------------------------------------------------------- */
/* 2b. the type check must actually check something                            */
/* -------------------------------------------------------------------------- */

console.log('\n=== the typecheck command is project-aware ===');

{
  /*
   * The root tsconfig has `files: []` and only project references, so a bare
   * `tsc --noEmit` compiles ZERO files and exits 0 no matter what is wrong.
   * That happened: a duplicate identifier shipped past `tsc --noEmit` and was
   * only caught by the bundler. `tsc -b` (references) or `tsc -p <config>`
   * actually loads the projects.
   */
  const checksNothing = (cmd) => /(^|&&\s*)tsc\s+--noEmit(\s|$)/.test(cmd) && !/\s-b\b|\s-p\s/.test(cmd);

  for (const name of ['typecheck', 'build']) {
    const cmd = scripts[name] || '';
    ok(`${name} invokes tsc`, /\btsc\b/.test(cmd), cmd.slice(0, 80));
    ok(
      `${name} does not use a bare root tsc --noEmit`,
      !checksNothing(cmd),
      'the root tsconfig has files: [], so this checks nothing and always passes',
    );
  }

  ok('the trap is detected in the old command', checksNothing('npm run guard:env && tsc --noEmit && vite build'));
  ok('tsc -b is accepted', !checksNothing('tsc -b'));
  ok('tsc -p is accepted', !checksNothing('tsc -p tsconfig.app.json --noEmit'));
}

/* -------------------------------------------------------------------------- */
/* 3. negative conclusions need a control or a hedge                          */
/* -------------------------------------------------------------------------- */

console.log('\n=== a negative conclusion about system state is never asserted bare ===');

// The phrasings that actually produced a wrong doc. Narrow on purpose: a broad rule would
// fire on ordinary prose and get switched off, which is worse than not having it.
const NEGATIVE = [
  /\bis not enabled\b/i,
  /\bprovider is (?:not |un)?enabled\b/i,
  /\bno (?:sign-in |login )?provider\b/i,
  /\bhas no (?:provider|sign-in)\b/i,
  /\bis disabled\b/i,
  /\bthis is broken\b/i,
];

const HEDGE = /\b(unverified|not verified|needs a human|cannot be automated|might|may |unclear|untested|if |would\b|was\b|previously|used to|lesson|do not|don't\b|never ask)\b/i;

for (const file of ['docs/manual-verification.md', 'README.md', 'SECURITY.md', 'CONTRIBUTING.md']) {
  if (!existsSync(path.join(root, file))) continue;
  const lines = proseOnly(read(file)).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!NEGATIVE.some((re) => re.test(line))) continue;
    const around = lines.slice(Math.max(0, i - 4), i + 5).join(' ');
    if (HEDGE.test(around)) continue;
    ok(
      `${file}:${i + 1} hedges its conclusion`,
      false,
      `"${line.trim().slice(0, 70)}" — a bare negative claim about system state. Say what you observed and why it distinguishes the claim from its negation.`,
    );
  }
}

console.log('\n=== the closed vocabulary is the only way to say "verified" ===');
ok(
  'no section claims verification without the word "automated"',
  sections.every((s) => {
    const st = /\*\*Status:\s*([^.*]+?)\.?\*\*/.exec(s);
    if (!st) return false;
    const d = st[1].trim().toLowerCase();
    if (STATUSES.some((x) => d.startsWith(x))) return true;
    // Anything else is free prose asserting a state, which is what we are ruling out.
    return false;
  }),
  'a Status outside the vocabulary is an assertion with no check attached',
);

/* -------------------------------------------------------------------------- */
/* 4. the checker itself must be able to fail                                  */
/* -------------------------------------------------------------------------- */

console.log('\n=== proof this checker can fail ===');
{
  // A bare negative claim in prose.
  const bare = 'The Google provider is not enabled.';
  ok('a bare negative conclusion IS flagged', NEGATIVE.some((re) => re.test(bare)));
  ok('and is accepted once hedged', HEDGE.test('Previously the provider is not enabled, which taught us this.'));

  // A claim of automation with nothing to run.
  const noCheck = '**Status: automated.** It works.';
  ok('"automated" with no Check: marker IS flagged', !CHECK_LINE.test(noCheck));
  ok(
    'a Check: marker is found when present',
    CHECK_LINE.test('**Status: automated.**\nCheck: `npm run test:render` — mounts both tabs.'),
  );
  // A manual instruction must not be mistaken for a verification claim.
  ok(
    'a bare `npm run` mention is NOT treated as a Check marker',
    !CHECK_LINE.test('Run `npm run desktop:dev`, then click through the tabs.'),
  );

  // A status outside the vocabulary.
  const invented = 'confirmed working';
  ok('an invented status IS flagged', !STATUSES.some((s) => invented.startsWith(s)));
  ok('a real status is accepted', STATUSES.some((s) => 'automated'.startsWith(s)));

  // And the quote exemption actually exempts.
  const quoted = proseOnly('He said "the provider is not enabled" back then.');
  ok('a quoted explanation is exempt from the rule', !NEGATIVE.some((re) => re.test(quoted)));
  const fenced = proseOnly('```\nthe provider is not enabled\n```');
  ok('a fenced example is exempt too', !fenced.includes('the provider is not enabled'));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);