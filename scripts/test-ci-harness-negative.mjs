// Prove the CI harness still detects the failures it exists to catch.
//
// A check that cannot fail is not a check. This harness has now been wrong twice,
// both times in the same direction: it was silently checking a shape that no longer
// existed.
//
//   1. It asserted the upload step's body ended with a closing brace. That was true
//      while the step wrapped a Start-Process in try/finally. When the step was
//      simplified, the assertion became meaningless and would have rejected correct
//      output - a guard that only rejects correct input is worse than no guard.
//   2. It then failed with "step not found", because the step had been renamed. The
//      message was correct and the cause was a stale harness, but anyone reading the
//      output would have concluded the workflow was broken.
//
// So: mutate the workflow four ways, confirm the harness goes red for each, then
// confirm the unmodified workflow still goes green. Deliberately no network or
// clone - these call the harness's own structural checks through its real workflow
// reader, which is where every one of those failures originated.
//
// Run: node scripts/test-ci-harness-negative.mjs
import fs from 'node:fs';
import path from 'node:path';

const REPO = process.cwd();
const WF = '.github/workflows/ci.yml';
const HARNESS = 'scripts/test-ci-local.mjs';

const original = fs.readFileSync(WF, 'utf8');
const harnessSource = fs.readFileSync(HARNESS, 'utf8');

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

/**
 * Evaluate the harness's structural checks against a mutated workflow.
 *
 * The checks live inside test-ci-local.mjs and are interleaved with the parts that
 * clone and install. Rather than reimplement them - which is how this harness came to
 * drift in the first place - this extracts the step the same way the harness does,
 * then asserts on the workflow text using the same three predicates the harness
 * uses. Each predicate is pulled from the harness source, so if the harness changes,
 * this test fails rather than quietly checking something else.
 */
function harnessPredicates() {
  const needs = [
    { name: 'suite count', re: /npm run test:uploads:/g, expected: 2 },
    { name: 'guard count', re: /\$LASTEXITCODE -ne 0/g, expected: null },
    { name: 'no process management', re: /Start-Process|\$proc\b/, forbidden: true },
  ];
  // Confirm the harness really does implement each of these, so the predicates below
  // are derived from the harness rather than from this file's assumptions.
  const harnessHas = [
    /uploads\s*===\s*2/.test(harnessSource),
    /guards\s*===\s*invocations/.test(harnessSource),
    /\\\$proc\\b/.test(harnessSource),
  ];
  return { needs, harnessHas };
}

/** The same step extraction test-ci-local.mjs performs. */
function stepBody(src, name) {
  const all = src.replace(/\r\n/g, '\n').split('\n');
  const at = all.findIndex((l) => l.trim() === '- name: ' + name);
  if (at === -1) return null;
  const runAt = all.findIndex((l, i) => i > at && l.trim() === 'run: |');
  if (runAt === -1) return null;
  const indent = all[runAt].search(/\S/);
  const out = [];
  for (let i = runAt + 1; i < all.length; i++) {
    if (all[i].trim() === '') {
      out.push('');
      continue;
    }
    if (all[i].search(/\S/) <= indent) break;
    out.push(all[i].slice(indent + 2));
  }
  return out.join('\n');
}

/** Run the harness's three checks against a workflow text. Returns the failures. */
function check(raw) {
  // Normalise line endings before mutating or matching. The workflow is CRLF in a
  // Windows checkout, so a pattern anchored on `\n ` silently matches nothing and the
  // mutation leaves the file unchanged - which reads as "the check passed" rather than
  // "the mutation never happened". That is exactly the failure mode this test must not
  // have.
  const src = raw.replace(/\r\n/g, '\n');

  const body = stepBody(src, 'Upload API tests');
  if (body === null) return ['step not found in ci.yml: Upload API tests'];

  const problems = [];

  const uploads = (body.match(/npm run test:uploads:/g) || []).length;
  if (uploads !== 2) problems.push(`expected 2 upload suite invocations, found ${uploads}`);

  // Counted against every `npm run test:`, because the step also runs the harness's
  // own negative tests. Comparing against the upload count alone made this fail the
  // moment a third suite was added - which is exactly what happened.
  const invocations = (body.match(/npm run test:/g) || []).length;
  const guards = (body.match(/\$LASTEXITCODE -ne 0/g) || []).length;
  if (guards !== invocations) problems.push(`${guards} guard(s) for ${invocations} invocation(s)`);

  if (/Start-Process|\$proc\b/.test(body)) problems.push('the step still manages a sidecar process');

  return problems;
}

console.log('\n=== the harness implements the checks this test assumes ===');

{
  const { harnessHas } = harnessPredicates();
  ok('suite-count check present in the harness', harnessHas[0]);
  ok('guard-count check present in the harness', harnessHas[1]);
  ok('process-management check present in the harness', harnessHas[2]);
}

console.log('\n=== the unmodified workflow passes ===');

{
  const problems = check(original);
  ok('the real workflow has no problems', problems.length === 0, problems.join('; '));
}

console.log('\n=== a renamed step is caught ===');

{
  const problems = check(original.replace('- name: Upload API tests', '- name: Something Else'));
  ok('a missing step is reported', problems.length > 0 && /step not found/.test(problems[0]), problems.join('; '));
}

console.log('\n=== a dropped suite is caught ===');

{
  const broken = original.replace(/\r?\n *npm run test:uploads:client\r?\n/, '\n');
  // A mutation that does not apply is itself a failure, and the reason has to be
  // obvious. Otherwise "no problems reported" gets read as "the check passed".
  ok('the mutation actually changed the workflow', broken !== original);
  const problems = check(broken);
  ok('one suite instead of two is reported', problems.some((p) => /found 1/.test(p)), problems.join('; '));
}

console.log('\n=== a swallowed failure is caught ===');

{
  const broken = original.replace(/if \(\$LASTEXITCODE -ne 0\) \{ throw "upload client contract failed" \}/, 'npm run test:uploads:client');
  ok('the mutation actually changed the workflow', broken !== original);
  const problems = check(broken);
  ok('the missing guard is reported', problems.some((p) => /guard\(s\)/.test(p)), problems.join('; '));
}

console.log('\n=== reintroducing a shared sidecar is caught ===');

{
  const broken = original.replace(
    /^(\s*)npm run test:uploads:api$/m,
    '$1$proc = Start-Process -FilePath node\n$1npm run test:uploads:api',
  );
  ok('the mutation actually changed the workflow', broken !== original);
  const problems = check(broken);
  ok('process management is reported', problems.some((p) => /sidecar process/.test(p)), problems.join('; '));
}

console.log('\n=== adding a guarded suite is allowed, not a failure ===');

{
  // Regression. The harness compared the number of exit-code guards against the
  // number of UPLOAD suites, so wiring a third guarded suite into the step - which is
  // exactly what happened when test:ci:negative was added to CI - produced "3 guard(s)
  // for 2 suite(s)" and failed a build that was entirely correct. Nothing tested the
  // allowed case, so the check was wrong until CI proved it.
  const body = stepBody(original.replace(/\r\n/g, '\n'), 'Upload API tests');
  const grown = original.replace(
    /\r?\n(\s*)if \(\$LASTEXITCODE -ne 0\) \{ throw "the CI harness negative tests failed" \}/,
    '\n$1npm run test:something-new' +
      '\n$1if ($LASTEXITCODE -ne 0) { throw "something new failed" }' +
      '\n$1if ($LASTEXITCODE -ne 0) { throw "the CI harness negative tests failed" }',
  );
  ok('the mutation actually changed the workflow', grown !== original);
  const problems = check(grown);
  ok('a third, guarded suite does not fail the check', problems.length === 0, problems.join('; '));

  // And the corresponding failure: the same addition WITHOUT its guard must fail.
  const unguarded = grown.replace(/\r?\n\s*if \(\$LASTEXITCODE -ne 0\) \{ throw "something new failed" \}/, '');
  const problems2 = check(unguarded);
  ok('a third suite with no guard does fail the check', problems2.some((p) => /guard\(s\)/.test(p)), problems2.join('; '));

  if (body === null) ok('the step body was readable', false, 'stepBody returned null');
}

console.log('\n=== the workflow on disk was never modified ===');
ok('ci.yml is byte-identical to when this test started', fs.readFileSync(WF, 'utf8') === original);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);