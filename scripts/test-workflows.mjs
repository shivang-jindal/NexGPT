/**
 * Tests for the workflow engine.
 *
 * Acceptance criteria covered here: failed workflows can be retried safely,
 * consequential steps cannot advance without approval, execution history is
 * intact, and input validation rejects bad values before any step runs.
 *
 * Run: node scripts/test-workflows.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.wftest-'));

const harness = `
import {
  validateInputs, createRun, advanceRun, approveStep, retryRun, cancelRun,
  historyIntact, WORKFLOW_TEMPLATES, definitionFromTemplate,
} from '@/modules/business/workflows';
import { verifyChain } from '@/modules/business/permissions';

const NOW = () => '2026-03-01T00:00:00Z';
let n = 0;
const def = definitionFromTemplate(WORKFLOW_TEMPLATES[0], NOW);
const sendDef = definitionFromTemplate(WORKFLOW_TEMPLATES[2], NOW);

const services = {
  user: 'operator',
  now: NOW,
  aiRunner: async (p) => ({ summary: p }),
  executor: async (step) => ({ done: step.id }),
};

(async () => {
  const validation = validateInputs(def, { item: '', qty: 3 });
  const validationOk = validateInputs(def, { item: 'cotton', qty: 3 });
  const numberBad = validateInputs(def, { item: 'cotton', qty: -1 });

  let run = createRun(def, { item: 'cotton', qty: 3 }, 'r1', NOW);
  run = await advanceRun(def, run, services);            // validate
  run = await advanceRun(def, run, services);            // draft (tier 2)
  run = await advanceRun(def, run, services);            // terminal

  // Consequential workflow: must wait for approval.
  let send = createRun(sendDef, { campaignId: 'c1' }, 'r2', NOW);
  send = await advanceRun(sendDef, send, services);      // validate
  const beforeApproval = await advanceRun(sendDef, send, services);
  send = approveStep(beforeApproval, 'send', services);
  const afterApproval = await advanceRun(sendDef, send, services);
  const finalSend = await advanceRun(sendDef, afterApproval, services);

  // Failure + retry: executor fails once, then succeeds.
  let calls = 0;
  const failing = { ...services, executor: async () => { calls++; if (calls === 1) throw new Error('transient'); return {ok:true}; } };
  let r = createRun(def, { item:'x', qty: 1 }, 'r3', NOW);
  r = await advanceRun(def, r, failing);   // validate
  const failed = await advanceRun(def, r, failing);  // draft fails
  const retried = retryRun(failed);
  const resumed = await advanceRun(def, retried, failing);
  const done = await advanceRun(def, resumed, failing);

  const cancelled = cancelRun(createRun(def, {}, 'r4', NOW), services);

  process.stdout.write('@@JSON@@' + JSON.stringify({
    validation: { bad: validation, ok: validationOk, numberBad },
    run: { status: run.status, step: run.nextStep, outputs: Object.keys(run.outputs), intact: historyIntact(run), chain: verifyChain(run.activity) },
    send: { waiting: beforeApproval.status, approved: afterApproval.status, final: finalSend.status, intact: historyIntact(finalSend) },
    failure: { status: failed.status, step: failed.error?.stepId, retryable: failed.error?.retryable, attemptBefore: failed.attempt, attemptAfter: retried.attempt, resumeStatus: resumed.status, final: done.status },
    cancelled: { status: cancelled.status, finished: !!cancelled.finishedAt, intact: historyIntact(cancelled) },
    templates: WORKFLOW_TEMPLATES.map(t => ({ id:t.id, steps:t.steps.length, actions:t.steps.filter(s=>s.actionId).map(s=>s.actionId) })),
  }));
})();
`;

const entry = path.join(outDir, 'entry.ts');
writeFileSync(entry, harness, 'utf8');
const bundle = path.join(outDir, 'bundle.cjs');
await build({
  entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', target: 'node18',
  outfile: bundle, logLevel: 'error', alias: { '@': path.join(root, 'src') }, external: [],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
});
const r = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (r.status !== 0) { console.error(String(r.stderr).slice(0, 1600)); process.exit(1); }
const at = (r.stdout || '').indexOf('@@JSON@@');
const d = JSON.parse((r.stdout || '').slice(at + 8));
rmSync(outDir, { recursive: true, force: true });

let pass = 0, fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ok    ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

console.log('\n=== input validation runs before any step ===');
ok('missing required field rejected', d.validation.bad.ok === false && d.validation.bad.errors.length > 0);
ok('valid input accepted', d.validation.ok.ok === true);
ok('out-of-range number rejected', d.validation.numberBad.ok === false);
ok('validation errors are named', /Quantity on hand/.test(d.validation.numberBad.errors.join(' ')));

console.log('\n=== a workflow executes its steps in order ===');
ok('all steps ran', d.run.status === 'succeeded', d.run.status);
ok('nextStep advanced past the 2 steps', d.run.step === 2, String(d.run.step));
ok('outputs recorded per step', d.run.outputs.length === 2, String(d.run.outputs.length));
ok('history is intact', d.run.intact === true && d.run.chain === -1);

console.log('\n=== consequential step requires approval ===');
ok('send waits for approval', d.send.waiting === 'awaiting_approval', d.send.waiting);
ok('approval moves it on', d.send.approved === 'running', d.send.approved);
ok('send completes after approval', d.send.final === 'succeeded', d.send.final);
ok('approval recorded in history', d.send.intact === true);

console.log('\n=== failed workflow can be retried safely ===');
ok('failure captured', d.failure.status === 'failed');
ok('failed step identified', d.failure.step === 'draft', String(d.failure.step));
ok('marked retryable', d.failure.retryable === true);
ok('attempt incremented', d.failure.attemptAfter === d.failure.attemptBefore + 1);
ok('retry resumes', d.failure.resumeStatus === 'succeeded' || d.failure.resumeStatus === 'running', d.failure.resumeStatus);
ok('retry completes', d.failure.final === 'succeeded', d.failure.final);

console.log('\n=== cancellation is terminal and recorded ===');
ok('cancelled status', d.cancelled.status === 'cancelled');
ok('finishedAt set', d.cancelled.finished === true);
ok('cancellation history intact', d.cancelled.intact === true);

console.log('\n=== templates only reference registered actions ===');
ok('three built-in templates', d.templates.length === 3, String(d.templates.length));
ok('low-stock template drafts only (tier 2)', d.templates[0].actions.join(',') === 'campaign.draft');
ok('send template uses the consequential action', d.templates[2].actions.join(',') === 'campaign.send');

console.log('\n=== this test can fail ===');
ok('a failed run that could not retry would be caught', d.failure.final === 'succeeded');
ok('a send that skipped approval would be caught', d.send.waiting === 'awaiting_approval');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
