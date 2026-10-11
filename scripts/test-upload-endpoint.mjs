/**
 * End-to-end test for the screenshot upload endpoint.
 *
 * Run: node scripts/test-upload-endpoint.mjs   (starts its own sidecar)
 *
 * The unit tests in scripts/test-uploads.mjs cover naming and validation. This
 * one exists because unit tests cannot see the wiring: body parsing, the
 * interaction between the app-wide 2 MB JSON limit and the route's own 12 MB
 * limit, header handling, and what actually lands on disk.
 *
 * NEXGPT_BASE, if set, is used instead of the self-started sidecar. That is the
 * escape hatch for pointing the suite at a server you started yourself.
 */
import { startTestSidecar } from './testSidecar.mjs';

const UID = 'testoperatoruid000001';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(512, 0x41),
]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 0x42)]);
const FAKE_EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(600, 0x43)]);

// These tests assert route validation - sniffing, filename shape, size limits - and
// identify the operator with the `x-nexgpt-uid` header, which the route accepts only
// when token verification is unconfigured. A real FIREBASE_PROJECT_ID turns
// verification on and shuts the header off, which is why a developer machine that
// has finished setup fails every one of these with 401. So: start a dedicated
// sidecar with the project id cleared, on a port that is not 3199.
// The sequence returned by the first upload, compared against the second below.
let firstSeq = null;

const selfStarted = process.env.NEXGPT_BASE ? null : await startTestSidecar({ port: 3199 + 101, label: 'test-uploads:api' });
const BASE = selfStarted ? selfStarted.base : process.env.NEXGPT_BASE;
if (selfStarted) process.on('exit', () => { void selfStarted.stop(); });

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

async function post(body, headers = {}) {
  const res = await fetch(BASE + '/api/uploads', {
    method: 'POST',
    headers: Object.assign(
      { 'x-nexgpt-uid': UID, 'x-nexgpt-given': 'shivang', 'x-nexgpt-family': 'jindal' },
      headers,
    ),
    body,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON body */
  }
  return { status: res.status, json };
}

console.log('\n=== accepts real images ===');
{
  const r = await post(PNG);
  ok('PNG accepted', r.status === 201, 'status ' + r.status + ' ' + JSON.stringify(r.json));
  ok('PNG size reported correctly', r.json && r.json.size === PNG.length, String(r.json && r.json.size));

  const name = (r.json && r.json.name) || '';
  const prefix = UID.slice(0, 10);
  ok('uid prefix is exactly 10 characters', prefix.length === 10, prefix);
  ok('filename starts with the uid prefix', name.split('_')[0] === prefix, name);
  ok(
    'filename carries the slugged name',
    name.indexOf('_shivang_jindal_') !== -1,
    name,
  );
  ok('extension is sniffed as png', /\.png$/.test(name), name);

  // Assert the SHAPE of the sequence, never its value.
  //
  // This used to require `_001`, on the reasoning that a fresh data directory starts
  // the counter at one. The counter is server-owned and deliberately persists, so that
  // assertion only held on a machine where no upload had ever been made. It passed in
  // CI - a fresh clone has no data/ - and failed on the second local run, with
  // `_011`. A test that depends on how many times the developer has run the suite is
  // not testing the route.
  const seqMatch = /_(\d{3})\.png$/.exec(name);
  ok(
    'stamp is YYYYMMDD_HHMMSS and sequence is 3 digits',
    /_\d{8}_\d{6}_\d{3}\.png$/.test(name) && seqMatch !== null,
    name,
  );

  firstSeq = seqMatch ? Number(seqMatch[1]) : null;
}

{
  const r = await post(JPG);
  ok('JPEG accepted', r.status === 201, 'status ' + r.status);
  const name = (r.json && r.json.name) || '';
  ok('JPEG extension sniffed', /\.jpg$/.test(name), name);

  // What matters is that the counter advances and never reuses a number, not that it
  // happens to land on a particular value.
  const seq = Number((/_(\d{3})\.jpg$/.exec(name) || [])[1]);
  ok('JPEG gets its own, higher sequence number', Number.isInteger(seq) && firstSeq !== null && seq > firstSeq, name);
}

console.log('\n=== rejects a non-image regardless of the claimed type ===');
{
  // The client claims it is a PNG. It is a Windows executable.
  const r = await post(FAKE_EXE, { 'Content-Type': 'image/png' });
  ok('executable rejected despite an image/png header', r.status === 415, 'status ' + r.status);
  ok(
    'rejection names the accepted types',
    /PNG, JPEG, WebP and GIF/.test(((r.json && r.json.error) || '')),
    r.json && r.json.error,
  );
}

console.log('\n=== rejects a missing or malformed uid ===');
{
  const res = await fetch(BASE + '/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png' },
    body: PNG,
  });
  ok('no uid -> 401', res.status === 401, 'status ' + res.status);
}
{
  const r = await post(PNG, { 'x-nexgpt-uid': '../../etc/passwd' });
  ok('path-traversal uid -> 401', r.status === 401, 'status ' + r.status);
}

console.log('\n=== rejects empty and undersized bodies ===');
{
  const r = await post(Buffer.alloc(0));
  ok('empty body -> 400', r.status === 400, 'status ' + r.status);
}
{
  const r = await post(Buffer.from([0x89, 0x50]));
  ok('truncated image rejected', r.status === 400 || r.status === 415, 'status ' + r.status);
}

console.log('\n=== honours the 12 MB ceiling, not the 2 MB JSON one ===');
{
  // A valid PNG header plus 3 MB: comfortably over the app-wide JSON limit and
  // well under the upload limit. If express.json were handling this it would 413.
  const big = Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024, 0x44)]);
  const r = await post(big);
  ok('3 MB PNG accepted — proves the 2mb JSON limit is bypassed', r.status === 201, 'status ' + r.status);
  ok('large body round-trips intact', r.json && r.json.size === big.length, String(r.json && r.json.size));
}
{
  const huge = Buffer.concat([PNG, Buffer.alloc(13 * 1024 * 1024, 0x45)]);
  const r = await post(huge);
  ok('13 MB rejected with 413', r.status === 413, 'status ' + r.status);
}

console.log('\n=== the name segment is optional ===');
{
  const res = await fetch(BASE + '/api/uploads', {
    method: 'POST',
    headers: { 'x-nexgpt-uid': UID },
    body: PNG,
  });
  const json = await res.json();
  ok('upload with no name headers still accepted', res.status === 201, 'status ' + res.status);
  ok('no doubled underscore when the name is absent', (json.name || '').indexOf('__') === -1, json.name);
  ok(
    'uid sits directly against the stamp',
    /^testoperat_\d{8}_\d{6}_\d{3}\.png$/.test(json.name || ''),
    json.name,
  );
}

console.log('\n=== other verbs are not routed ===');
{
  const res = await fetch(BASE + '/api/uploads', { method: 'GET' });
  ok('GET is not handled', res.status === 404 || res.status === 405, 'status ' + res.status);
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
