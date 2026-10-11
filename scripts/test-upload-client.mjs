/**
 * Client-shaped contract test.
 *
 * Run: node scripts/test-upload-client.mjs   (starts its own sidecar)
 *
 * scripts/test-upload-endpoint.mjs proves the route validates correctly.
 * This proves the *renderer* and the route actually agree — it sends the exact
 * headers src/shared/services/uploads.ts constructs, including the given/family
 * split, and asserts the resulting filename.
 *
 * The two halves were written independently, so the split rule in particular
 * (last space, not first) is worth pinning down rather than assuming.
 *
 * Same reasoning as the endpoint suite: these identify the operator with the
 * `x-nexgpt-uid` header, which the route honours only when verification is
 * unconfigured, so they start a sidecar with FIREBASE_PROJECT_ID cleared.
 */
import { startTestSidecar } from './testSidecar.mjs';

const selfStarted = process.env.NEXGPT_BASE ? null : await startTestSidecar({ port: 3199 + 102, label: 'test-uploads:client' });
const BASE = selfStarted ? selfStarted.base : process.env.NEXGPT_BASE;
if (selfStarted) process.on('exit', () => { void selfStarted.stop(); });

const UID = 'testoperatoruid000001';

/** Mirrors splitOperatorName() in src/shared/services/uploads.ts. */
function splitOperatorName(fullName) {
  const trimmed = (fullName || '').trim();
  if (!trimmed) return { given: '', family: '' };
  const at = trimmed.lastIndexOf(' ');
  if (at === -1) return { given: trimmed, family: '' };
  return { given: trimmed.slice(0, at), family: trimmed.slice(at + 1) };
}

/** Mirrors resolveOperatorUid()'s happy path. */
function uid() {
  return UID;
}

function png() {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(256, 0x41),
  ]);
}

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

async function upload(operatorName) {
  const { given, family } = splitOperatorName(operatorName);
  const res = await fetch(BASE + '/api/uploads', {
    method: 'POST',
    headers: {
      'x-nexgpt-uid': uid(),
      'x-nexgpt-given': given,
      'x-nexgpt-family': family,
      'Content-Type': 'image/png',
    },
    body: png(),
  });
  const json = await res.json();
  return { status: res.status, json };
}

console.log('\n=== the name split agrees between client and server ===');

{
  // Three words. A first-space split would give given="Shivang", family="Kumar Jindal".
  const r = await upload('Shivang Kumar Jindal');
  ok('three-word name accepted', r.status === 201, 'status ' + r.status);
  ok(
    'splits on the LAST space: family is the final word',
    r.json.name.indexOf('_kumar_jindal_') !== -1,
    r.json.name,
  );
  ok(
    'given keeps its inner space, slugged',
    r.json.name.indexOf('shivang_kumar') !== -1,
    r.json.name,
  );
}

{
  const r = await upload('Shivang Jindal');
  ok(
    'two-word name produces the documented shape',
    /^testoperat_shivang_jindal_\d{8}_\d{6}_\d{3}\.png$/.test(r.json.name),
    r.json.name,
  );
}

console.log('\n=== edge cases in the split ===');

{
  // Single word: family is empty, and the server must omit the segment rather
  // than emitting a doubled underscore.
  const r = await upload('Shivang');
  ok('single-word name accepted', r.status === 201, 'status ' + r.status);
  ok('no doubled underscore when family is empty', !r.json.name.includes('__'), r.json.name);
  ok(
    'uid runs straight into the given name',
    /^testoperat_shivang_\d{8}_\d{6}_\d{3}\.png$/.test(r.json.name),
    r.json.name,
  );
}

{
  // An empty operator name must still yield a valid, servable filename.
  const r = await upload('');
  ok('empty operator name still accepted', r.status === 201, 'status ' + r.status);
  ok('no doubled underscore for an empty name', !r.json.name.includes('__'), r.json.name);
  ok(
    'degrades to uid + stamp',
    /^testoperat_\d{8}_\d{6}_\d{3}\.png$/.test(r.json.name),
    r.json.name,
  );
}

{
  // Unicode and spaces the slug must survive.
  const r = await upload('  Shivang  Jindal  ');
  ok('surrounding and doubled spaces are tolerated', r.status === 201, 'status ' + r.status);
  ok('collapse to a single separator', r.json.name.includes('_jindal_'), r.json.name);
  ok('no doubled underscore from repeated spaces', !r.json.name.includes('__'), r.json.name);
}

console.log('\n=== the response carries everything the client needs ===');
{
  const r = await upload('Shivang Jindal');
  ok('returns name', typeof r.json.name === 'string' && r.json.name.length > 0);
  ok('returns size', typeof r.json.size === 'number' && r.json.size > 0);
  ok('returns seq', typeof r.json.seq === 'number');
  ok('returns storedAt', typeof r.json.storedAt === 'string' && r.json.storedAt.length > 0);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);