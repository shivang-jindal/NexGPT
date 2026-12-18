/**
 * Tests for compiling local automation rules into WhatsApp-engine rules.
 *
 * The interesting property is honesty: a rule that cannot run in the engine
 * must be reported with a reason, not silently dropped or silently delivered
 * with different behaviour. Both directions are asserted.
 *
 * Run: node scripts/test-automation.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startTestSidecar } from './testSidecar.mjs';

const root = process.cwd();
const outDir = mkdtempSync(path.join(root, 'node_modules', '.autotest-'));

const harness = `
import { compileAutomationRules, ruleDeliveryReason, toEngineTemplate } from '@/modules/automation/engineRules';

const rule = (over = {}) => ({
  id: 'r1', name: 'Rule', enabled: true, priority: 100, scope: 'all',
  matchType: 'contains', matchValue: 'rate', matchCaseSensitive: false,
  requiresQuestionMark: false, conditions: {}, action: 'reply_text',
  replyText: 'Our rate is ₹100', outOfStockPrompt: false,
  debounceMs: 0, cooldownHours: 2, maxPerChatPerDay: 10, logActions: true,
  createdAt: '2026-01-01', updatedAt: '2026-01-01', ...over,
});

const templates = [
  { id: 't1', name: 'Rate', content: 'Hi {{name}}, rate is {{price}}.', variables: ['name','price'], category: 'promotional', active: true, createdAt: '', updatedAt: '' },
];
const stockItems = [{ id: 's1', name: 'Bridal Lehenga', qty: 0, minQty: 2 }];

const compile = (rules) => compileAutomationRules({ rules, templates, stockItems });

const text = compile([rule()]);
const template = compile([rule({ id: 'r2', action: 'reply_template', templateId: 't1' })]);
const missingTemplate = compile([rule({ id: 'r3', action: 'reply_template', templateId: 'nope' })]);
const regex = compile([rule({ id: 'r4', matchType: 'regex', matchValue: '^rat.*' })]);
const ai = compile([rule({ id: 'r5', action: 'reply_ai' })]);
const flag = compile([rule({ id: 'r6', action: 'flag' })]);
const ask = compile([rule({ id: 'r7', action: 'ask_operator', matchType: 'intent', matchValue: '' })]);
const oos = compile([rule({ id: 'r8', action: 'ask_operator', outOfStockPrompt: true, conditions: { stockItemId: 's1' } })]);
const ordered = compile([
  rule({ id: 'late', priority: 90 }),
  rule({ id: 'first', priority: 10 }),
  rule({ id: 'same', priority: 10, createdAt: '2025-12-01' }),
]);
const disabled = compile([rule({ id: 'r9', enabled: false })]);
const exact = compile([rule({ id: 'r10', matchType: 'exact', matchValue: 'Rate List' })]);
const noText = compile([rule({ id: 'r11', replyText: '   ' })]);

const out = {
  text: { count: text.rules.length, rule: text.rules[0] ?? null, skipped: text.skipped },
  template: { reply: template.rules[0]?.reply ?? null, count: template.rules.length },
  missingTemplate: missingTemplate.skipped,
  regex: { count: regex.rules.length, reason: regex.skipped[0]?.reason ?? null, delivery: ruleDeliveryReason(rule({ matchType: 'regex' })) },
  ai: ai.skipped,
  flag: flag.skipped,
  ask: { count: ask.rules.length, prompt: ask.rules[0]?.promptOperator, reply: ask.rules[0]?.reply, matchType: ask.rules[0]?.matchType, matchText: ask.rules[0]?.matchText },
  oos: { prompt: oos.rules[0]?.promptOperator, stockItemId: oos.rules[0]?.stockItemId, stockItemName: oos.rules[0]?.stockItemName },
  ordered: ordered.rules.map((r) => r.id),
  disabled: disabled.rules[0]?.enabled,
  exact: { type: exact.rules[0]?.matchType, text: exact.rules[0]?.matchText },
  noText: noText.skipped[0]?.reason ?? null,
  toEngineTemplate: toEngineTemplate('Hi {{name}}, {{ a.b }} and {phone}'),
};

process.stdout.write('@@JSON@@' + JSON.stringify(out));
`;

const entry = path.join(outDir, 'entry.ts');
writeFileSync(entry, harness, 'utf8');
const bundle = path.join(outDir, 'bundle.cjs');
await build({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  outfile: bundle,
  logLevel: 'error',
  alias: { '@': path.join(root, 'src') },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
});
const r = spawnSync(process.execPath, [bundle], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
rmSync(outDir, { recursive: true, force: true });
if (r.status !== 0) {
  console.error(String(r.stderr).slice(0, 1600));
  process.exit(1);
}
const at = (r.stdout || '').indexOf('@@JSON@@');
const d = JSON.parse((r.stdout || '').slice(at + 8));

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

console.log('\n=== a fixed-reply rule is delivered as written ===');
ok('one rule compiled', d.text.count === 1);
ok('match type carried', d.text.rule?.matchType === 'contains');
ok('match text carried', d.text.rule?.matchText === 'rate');
ok('reply carried', d.text.rule?.reply === 'Our rate is ₹100');
ok('cooldown converted from hours', d.text.rule?.cooldownMs === 2 * 3_600_000, String(d.text.rule?.cooldownMs));
ok('not a prompt rule', d.text.rule?.promptOperator === false);
ok('nothing skipped', d.text.skipped.length === 0);

console.log('\n=== templates become engine placeholders ===');
ok('the template reply is used', d.template.reply === 'Hi {name}, rate is {price}.', d.template.reply);
ok('double braces become single', d.toEngineTemplate === 'Hi {name}, {a.b} and {phone}', d.toEngineTemplate);
ok('a missing template is reported, not delivered empty', /not found/i.test(d.missingTemplate[0]?.reason ?? ''), JSON.stringify(d.missingTemplate));

console.log('\n=== what the engine cannot run is reported with a reason ===');
ok('regex is not delivered', d.regex.count === 0);
ok('regex says why', /unbounded pattern/i.test(d.regex.reason ?? ''), d.regex.reason);
ok('the same reason is exposed per rule', /unbounded pattern/i.test(d.regex.delivery ?? ''));
ok('AI replies are not delivered', d.ai.length === 1 && /AI provider/i.test(d.ai[0].reason), JSON.stringify(d.ai));
ok('flag-only rules are not delivered', d.flag.length === 1 && /marks the message locally/i.test(d.flag[0].reason), JSON.stringify(d.flag));
ok('a rule with no reply text is reported', /No reply text/i.test(d.noText ?? ''));

console.log('\n=== operator prompts are delivered as prompts, not replies ===');
ok('ask-operator compiles', d.ask.count === 1);
ok('flagged as a prompt', d.ask.prompt === true);
ok('with no automatic reply', d.ask.reply === '');
ok('intent with no keyword stays intent', d.ask.matchType === 'intent' && d.ask.matchText === '');
ok('OOS rules name the watched stock item', d.oos.prompt === true && d.oos.stockItemId === 's1' && d.oos.stockItemName === 'Bridal Lehenga', JSON.stringify(d.oos));

console.log('\n=== ordering and fidelity ===');
ok('lower priority first, ties by creation', d.ordered.join(',') === 'same,first,late', d.ordered.join(','));
ok('a disabled rule stays disabled', d.disabled === false);
ok('match type and case are preserved for the engine to normalise', d.exact.type === 'exact' && d.exact.text === 'Rate List', JSON.stringify(d.exact));

console.log('\n=== this test can fail ===');
ok('a compiler that dropped everything would be caught', d.text.count === 1 && d.template.count === 1);
ok('a compiler that delivered regex would be caught', d.regex.count === 0);

/* ========================================================================== */
/* the real engine: round-trip through the sidecar API                          */
/* ========================================================================== */

console.log('\n=== the engine API round-trips rules ===');
{
  // Isolated state: WORKOS_PACKAGED + WORKOS_USER_DATA send every writable path
  // to a temp directory, so this can never overwrite the developer's real
  // auto-reply config or WhatsApp session.
  const stateDir = mkdtempSync(path.join(tmpdir(), 'nexgpt-engine-test-'));
  const port = 3200 + (process.pid % 500);
  const sidecar = await startTestSidecar({
    port,
    label: 'automation engine',
    extraEnv: { WORKOS_PACKAGED: '1', WORKOS_USER_DATA: stateDir },
  });
  try {
    const json = async (res) => {
      const body = await res.json();
      return { status: res.status, body };
    };
    const get = () => fetch(sidecar.base + '/api/auto-reply').then(json);
    const put = (payload) =>
      fetch(sidecar.base + '/api/auto-reply', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).then(json);
    const preview = (payload) =>
      fetch(sidecar.base + '/api/auto-reply/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).then(json);

    const initial = await get();
    ok('a fresh engine is off with no rules', initial.body.enabled === false && initial.body.rules.length === 0, JSON.stringify(initial.body));

    const saved = await put({
      enabled: true,
      rules: [
        { id: 'reply', name: 'Rate', matchText: 'rate', matchType: 'startsWith', reply: 'Rate is 100' },
        { id: 'prompt', name: 'Stock', matchText: 'stock', promptOperator: true, stockItemId: 's1', stockItemName: 'Saree' },
      ],
    });
    ok('rules and switch are stored', saved.body.ok === true && saved.body.enabled === true, JSON.stringify(saved.body));
    ok('both rules survive sanitising', saved.body.rules.length === 2, JSON.stringify(saved.body.rules));

    const replyPreview = await preview({ body: 'rate list please' });
    ok('the engine would reply', replyPreview.body.reply === 'Rate is 100', JSON.stringify(replyPreview.body));

    const promptPreview = await preview({ body: 'stock?' });
    ok('the prompt rule asks for a human', promptPreview.body.reason === 'operator-required' && promptPreview.body.reply === null, JSON.stringify(promptPreview.body));

    const missPreview = await preview({ body: 'hello' });
    ok('an unmatched message is silent', missPreview.body.reply === null && missPreview.body.reason === 'no-match', JSON.stringify(missPreview.body));

    const toggled = await fetch(sidecar.base + '/api/auto-reply/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    }).then(json);
    ok('the master switch flips', toggled.body.enabled === false, JSON.stringify(toggled.body));

    const final = await get();
    ok('the flip persisted without touching the rules', final.body.enabled === false && final.body.rules.length === 2, JSON.stringify(final.body));
    ok('the rules are still there after a round trip', final.body.rules[0].id === 'reply');
  } finally {
    await sidecar.stop();
    rmSync(stateDir, { recursive: true, force: true });
  }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
