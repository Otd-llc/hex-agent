import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keyOf, mintPass, serviceConfig, runHolderJob, fetchJobFile, refusalText, newJobId, ISSUED_JOB } from '../src/part-service.mjs';
import { designHolder, holderConfig } from '../src/holders.mjs';

// A throwaway key, the one hex-core's tests use (32 bytes of 0x5a); no real key is in this file.
const KEY_HEX = '5a'.repeat(32);
const KEY = Buffer.from(KEY_HEX, 'hex');

test("the pass is hex-core's byte for byte (serve/pass.rs, the_academys_pass_is_taken)", () => {
  const spec = '{"schema":"hex-holder/1","name":"one-tweezer","base":"hex-bin-bolt-edge-m-solid","size":"M","tools":["tweezers-blunt"],"spare_slots":0}';
  const vector = 'hexpass1.eyJqb2IiOiJleGFtcGxlLWpvYi0wMDAxIiwic3BlY19zaGEyNTYiOiIzNGE1NTliZDUzZmQyYzdiZmZkOTIzYjVkNWQyM2Y4MWU2ZjIxYzdiZDUyYzIyY2QxYjYzZjI0MjI0MDNmN2FlIiwiZXhwIjoxODAwMDAwMDAwfQ.paPAVokj__TUIMAIJb1YxSC7ruaY9WRWiWi37tpB7TI';
  assert.equal(mintPass(KEY, 'example-job-0001', spec, 1_800_000_000), vector);
  // the payload is exactly {"job","spec_sha256","exp"}, in that order
  const payload = JSON.parse(Buffer.from(vector.split('.')[1], 'base64url').toString());
  assert.deepEqual(Object.keys(payload), ['job', 'spec_sha256', 'exp']);
});

test('the key reads as hex-core reads its key file; a short or odd one does not', () => {
  assert.deepEqual(keyOf(`  ${'ab'.repeat(32)}\r\n`), Buffer.alloc(32, 0xab));
  assert.equal(keyOf('ab'.repeat(31)), null);
  assert.equal(keyOf(`${'ab'.repeat(32)}g`), null);
  assert.equal(keyOf(`${'ab'.repeat(32)}a`), null);
  assert.ok(ISSUED_JOB.test(newJobId()));
});

test('the service is used only when both variables are set, and its key is never written out', () => {
  assert.equal(serviceConfig({}), null);
  assert.equal(serviceConfig({ HEX_PART_SERVICE_URL: 'http://127.0.0.1:5190' }), null);
  assert.equal(serviceConfig({ HEX_PASS_KEY: KEY_HEX }), null);
  const s = serviceConfig({ HEX_PART_SERVICE_URL: 'http://127.0.0.1:5190/', HEX_PASS_KEY: KEY_HEX });
  assert.equal(s.url, 'http://127.0.0.1:5190');
  assert.deepEqual(s.key, KEY);
  assert.ok(!JSON.stringify(s).includes(KEY_HEX) && !JSON.stringify(holderConfig({ HEX_PART_SERVICE_URL: 'http://x', HEX_PASS_KEY: KEY_HEX })).includes('5a5a'));
  // a file of the key, as hex-cad serve --pass-key reads one
  const file = join(mkdtempSync(join(tmpdir(), 'key-')), 'pass.key');
  writeFileSync(file, KEY_HEX + '\n');
  assert.deepEqual(serviceConfig({ HEX_PART_SERVICE_URL: 'http://x', HEX_PASS_KEY: file }).key, KEY);
  const bad = serviceConfig({ HEX_PART_SERVICE_URL: 'http://x', HEX_PASS_KEY: 'short' });
  assert.equal(bad.key, null);
  assert.match(bad.keyProblem, /64 or more hexadecimal/);
  assert.equal(holderConfig({ HEX_CORE_DIR: tmpdir() }).service, null, 'the command line path stays as it was');
});

// A fake service: answers in order from `script` ([status, body, headers?] or a function of the
// request), recording each request. Time is a counter the fake sleep moves.
function fakeService(script) {
  const asked = [];
  let clock = 1_800_000_000_000;
  const slept = [];
  const fetch = async (url, init = {}) => {
    asked.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body });
    const step = script.length > 1 ? script.shift() : script[0];
    const [status, body, headers = {}] = typeof step === 'function' ? step(url, init) : step;
    const bytes = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    return {
      status,
      headers: { get: (h) => headers[h.toLowerCase()] ?? null },
      text: async () => bytes.toString('utf8'),
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
    };
  };
  const sleep = async (ms) => { slept.push(ms); clock += ms; };
  const now = () => clock;
  return { fetch, sleep, now, asked, slept };
}

const SERVICE = serviceConfig({ HEX_PART_SERVICE_URL: 'http://127.0.0.1:5190', HEX_PASS_KEY: KEY_HEX });
const JOB = '48a6b22b9c12564dc29a449b8779de50';
const BODY = '{"schema":"hex-holder/1"}';

test('a job is posted with a pass for its exact body, then asked after with backoff until it ends', async () => {
  const f = fakeService([
    [202, { schema: 'hex-holder-job/1', job: JOB, state: 'queued', place: 2 }],
    [200, { job: JOB, state: 'queued', place: 1 }],
    [200, { job: JOB, state: 'running' }],
    [200, { job: JOB, state: 'running' }],
    [200, { job: JOB, state: 'running' }],
    [200, { job: JOB, state: 'running' }],
    [200, { job: JOB, state: 'running' }],
    [200, { job: JOB, state: 'made', tools: ['tweezers-blunt'] }],
  ]);
  const lines = [];
  const r = await runHolderJob(SERVICE, BODY, { ...f, issued: 'example-job-0001', log: (l) => lines.push(l) });
  assert.equal(r.job, JOB);
  assert.equal(r.end.state, 'made');
  const post = f.asked[0];
  assert.equal(post.method, 'POST');
  assert.equal(post.url, 'http://127.0.0.1:5190/v1/holder-jobs');
  assert.equal(post.body, BODY);
  assert.equal(post.headers['content-type'], 'application/json');
  // the pass is the signer's for this body, ending 300 s on
  const pass = post.headers.authorization.replace(/^HexPass /, '');
  assert.equal(pass, mintPass(KEY, 'example-job-0001', BODY, 1_800_000_000 + 300));
  const [, payload, mac] = pass.split('.');
  assert.equal(mac, createHmac('sha256', KEY).update(`hexpass1.${payload}`).digest('base64url'));
  assert.ok(f.asked.slice(1).every((a) => a.method === 'GET' && a.url === `http://127.0.0.1:5190/v1/holder-jobs/${JOB}`));
  // backoff: from 500 ms, half as long again each time, at most 5 s
  assert.deepEqual(f.slept, [500, 800, 1280, 2048, 3277, 5000, 5000]);
  // the log says what was asked, never the pass
  assert.ok(!lines.join('\n').includes(pass) && !lines.join('\n').includes(payload));
});

test('a limit or a full queue is waited out by its Retry-After, with a new pass each time', async () => {
  const f = fakeService([
    [429, { refused: 'rate', field: null, limit: 'builds-minute', retry_after_s: 7 }, { 'retry-after': '7' }],
    [503, { refused: 'queue-full', field: null }, { 'retry-after': '60' }],
    [202, { job: JOB, state: 'queued', place: 1 }],
    [429, { refused: 'rate', field: null, limit: 'requests-minute', retry_after_s: 9 }, { 'retry-after': '9' }],
    [200, { job: JOB, state: 'made' }],
  ]);
  const r = await runHolderJob(SERVICE, BODY, { ...f, issued: 'example-job-0001' });
  assert.equal(r.end.state, 'made');
  assert.deepEqual(f.slept, [7000, 60000, 500, 9000]);
  const passes = f.asked.filter((a) => a.method === 'POST').map((a) => a.headers.authorization);
  assert.equal(passes.length, 3);
  assert.equal(new Set(passes).size, 3, 'each attempt carries a pass minted then');
});

test('a wait past the call\'s budget is an error, not a hang', async () => {
  const f = fakeService([[429, { refused: 'rate', limit: 'builds-day', retry_after_s: 86280 }, { 'retry-after': '86280' }]]);
  const r = await runHolderJob(SERVICE, BODY, { ...f, maxWaitMs: 60_000 });
  assert.match(r.error, /builds-day/);
  assert.match(r.error, /past this call's wait of 60 s/);
  assert.deepEqual(f.slept, []);
  const g = fakeService([[202, { job: JOB, state: 'queued', place: 1 }], [200, { job: JOB, state: 'running' }]]);
  const s = await runHolderJob(SERVICE, BODY, { ...g, maxWaitMs: 10_000 });
  assert.match(s.error, /still running/);
});

test('every refusal at the door is said in words, and the key is in none', async () => {
  const cases = [
    [401, { refused: 'pass', field: null }, /refused the pass/],
    [404, { refused: 'holders-off', field: null }, /started without --pass-key/],
    [404, { refused: 'route', field: null }, /older than/],
    [409, { refused: 'used', field: 'authorization' }, /another body/],
    [422, { refused: 'spec', field: 'base' }, /solid edge bolt bins/],
    [422, { refused: 'spec', field: 'tools[0]' }, /spec at tools\[0\]/],
    [413, { refused: 'too-large', field: 'content-length' }, /413 too-large/],
  ];
  for (const [status, body, want] of cases) {
    const f = fakeService([[status, body]]);
    const r = await runHolderJob(SERVICE, BODY, f);
    assert.match(r.error, want, `${status} ${body.refused}`);
    assert.equal(r.status, status);
    assert.ok(!JSON.stringify(r).includes(KEY_HEX));
  }
  const down = await runHolderJob(SERVICE, BODY, { fetch: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); } });
  assert.match(down.error, /did not answer \(ECONNREFUSED\)/);
  assert.match(refusalText(503, { refused: 'busy' }), /busy/);
  const nokey = await runHolderJob(serviceConfig({ HEX_PART_SERVICE_URL: 'http://x', HEX_PASS_KEY: 'short' }), BODY, fakeService([[500, {}]]));
  assert.match(nokey.error, /HEX_PASS_KEY/);
});

test("a made job's file is fetched, a busy answer waited out", async () => {
  const f = fakeService([[503, { refused: 'connections' }, { 'retry-after': '1' }], [200, Buffer.from('solid')]]);
  const r = await fetchJobFile(SERVICE, JOB, 'part.stl', f);
  assert.equal(r.bytes.toString(), 'solid');
  assert.deepEqual(f.slept, [1000]);
  const g = fakeService([[404, { refused: 'not-made', field: 'job' }]]);
  assert.match((await fetchJobFile(SERVICE, JOB, 'print.3mf', g)).error, /print.3mf: the part service answered 404 not-made/);
});

// design_holder through a fake service: what it returns and where the files go.
const ARGS = { tools: ['cutters', 'tweezers-blunt'], base: 'hex-bin-bolt-edge-m-solid-x2', size: 'L' };
const CONFIG = { dir: null, held: null, families: null, exe: null, service: SERVICE };

function jobService(end, files = {}) {
  return fakeService([
    (url, init) => {
      if (init.method === 'POST') return [202, { job: JOB, state: 'queued', place: 1 }];
      const file = url.split(`/${JOB}/`)[1];
      if (file) return files[file] ?? [404, { refused: 'not-made', field: 'job' }];
      return [200, { schema: 'hex-holder-job/1', job: JOB, ...end }];
    },
  ]);
}

test('design_holder by the service: a made holder, its files where the command line puts them', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'run-'));
  const scene = { schema: 'hex-held-scene/1', tools: [{ tool: 'cutters', held_by: 'hangs head up in a saddle' }] };
  const f = jobService(
    { state: 'made', tools: ['cutters'], dropped: [{ tool: 'tweezers-blunt', why: '4 slots do not fit' }], holds: [{ tool: 'cutters', held_by: 'hangs head up in a saddle', verdict: 'OK' }], volume_mm3: 1, files: {} },
    { 'part.stl': [200, Buffer.from('stl')], 'scene.json': [200, JSON.stringify(scene)], 'print.3mf': [200, Buffer.from('PK')] },
  );
  const r = await designHolder({ ...ARGS, spareSlots: 2 }, { config: CONFIG, outDir, name: 't', job: f });
  assert.equal(r.made, true);
  assert.equal(r.proved, true);
  assert.deepEqual(r.holds, [{ tool: 'cutters', heldBy: 'hangs head up in a saddle', check: 'OK' }]);
  assert.deepEqual(r.dropped, [{ tool: 'tweezers-blunt', why: '4 slots do not fit' }]);
  assert.equal(r.files.folder, join(outDir, 'holders', 't'));
  assert.equal(r.files.print, join(r.files.folder, 't.3mf'));
  assert.equal(readFileSync(r.files.print, 'utf8'), 'PK');
  assert.equal(readFileSync(r.files.stl, 'utf8'), 'stl');
  assert.equal(r.files.stl, join(r.files.folder, 'build', 't.stl'));
  assert.deepEqual(JSON.parse(readFileSync(r.files.scene, 'utf8')), scene);
  assert.match(r.note, /cannot place a holder yet/);
  assert.match(r.note, /10% infill/);
  // the spec sent is the one written, byte for byte, and the one the pass signs
  const sent = f.asked[0].body;
  assert.equal(readFileSync(join(r.files.folder, 'spec.json'), 'utf8'), sent + '\n');
  assert.deepEqual(JSON.parse(sent), { schema: 'hex-holder/1', name: 't', base: ARGS.base, size: 'L', tools: ARGS.tools, spare_slots: 2 });
  assert.ok(existsSync(join(r.files.folder, 'job.json')) && existsSync(join(r.files.folder, 'service.log')));
  assert.ok(!readFileSync(join(r.files.folder, 'service.log'), 'utf8').includes('hexpass1.'), 'no pass in the log');
  // no command line was run: the config names none
});

test("design_holder by the service: every way a job ends, mapped to the command line's results", async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'run-'));
  const run = (end, files) => designHolder(ARGS, { config: CONFIG, outDir, name: `x${Math.random().toString(36).slice(2, 8)}`, job: jobService(end, files) });
  const gen = await run({ state: 'refused', refused: 'generator', field: 'cutters', why: 'too tall for one storey', dropped: [], holds: [] });
  assert.equal(gen.made, false);
  assert.deepEqual(gen.refused, { tool: 'cutters', why: 'too tall for one storey' });
  assert.match(gen.note, /Nothing was made/);
  const held = await run({ state: 'refused', refused: 'held', field: 'cutters', why: null, dropped: [], holds: [{ tool: 'cutters', held_by: 'x', verdict: 'STUCK' }] });
  assert.equal(held.made, true);
  assert.equal(held.proved, false);
  assert.match(held.problem, /not held/);
  assert.equal(held.holds[0].check, 'STUCK');
  assert.equal(held.files.print, undefined);
  for (const [word, want] of [['verdict', /verdict/], ['kernel', /kernel refused Change1Solid/], ['count-taken', /count of edges/], ['proof', /not proved/], ['print', /no print file/], ['other', /refused other/]]) {
    const r = await run({ state: 'refused', refused: word, field: 'Change1Solid', why: null, dropped: [], holds: [] });
    assert.equal(r.proved, false, word);
    assert.match(r.problem, want, word);
  }
  assert.match((await run({ state: 'refused', refused: 'spec', field: 'base', dropped: [], holds: [] })).error, /refused the spec at base/);
  assert.match((await run({ state: 'failed', refused: 'panic', dropped: [], holds: [] })).error, /failed \(panic\)/);
  // made, but its print file not there: proved, with the print's problem, as the command line says it
  const noPrint = await run({ state: 'made', tools: ['cutters'], dropped: [], holds: [{ tool: 'cutters', held_by: 'x', verdict: 'OK' }] },
    { 'part.stl': [200, 'stl'], 'scene.json': [200, '{"tools":[]}'] });
  assert.equal(noPrint.proved, true);
  assert.equal(noPrint.files.print, undefined);
  assert.match(noPrint.printProblem, /no print file: print.3mf/);
  // made, its part not there: an error
  assert.match((await run({ state: 'made', tools: ['cutters'], dropped: [], holds: [] }, {})).error, /part.stl/);
});

test('the service address is refused with a user name, a password, a query, a fragment or another scheme, naming none of it', async () => {
  const cases = [
    ['http://agent:s3cr3t-pw@127.0.0.1:5190', /no user name or password/],
    ['http://s3cr3t-user@127.0.0.1:5190', /no user name or password/],
    ['http://:s3cr3t-pw@127.0.0.1:5190', /no user name or password/],
    ['http://127.0.0.1:5190/?token=s3cr3t-q', /no query/],
    ['http://127.0.0.1:5190/?', /no query/],
    ['http://127.0.0.1:5190/#s3cr3t-f', /no fragment/],
    ['ftp://127.0.0.1:5190', /http or https/],
    ['file:///s3cr3t-path', /http or https/],
    ['not a url s3cr3t', /not a URL/],
  ];
  for (const [url, want] of cases) {
    const s = serviceConfig({ HEX_PART_SERVICE_URL: url, HEX_PASS_KEY: KEY_HEX });
    assert.match(s.urlProblem, want, url);
    assert.equal(s.url, null);
    // nothing is asked of a refused address, and its error names none of it
    const f = fakeService([[202, { job: JOB, state: 'made' }]]);
    const r = await runHolderJob(s, BODY, f);
    assert.match(r.error, want, url);
    assert.equal(f.asked.length, 0);
    assert.match((await fetchJobFile(s, JOB, 'part.stl', f)).error, want);
    const d = await designHolder(ARGS, { config: { dir: null, service: s }, outDir: mkdtempSync(join(tmpdir(), 'run-')), name: 'u', job: f });
    assert.match(d.error, want, url);
    for (const said of [s.urlProblem, JSON.stringify(s), JSON.stringify(r), JSON.stringify(d)]) assert.ok(!said.includes('s3cr3t'), `${url}: ${said}`);
  }
  // a path is kept for the requests; only the origin is named
  const p = serviceConfig({ HEX_PART_SERVICE_URL: 'https://parts.example.com/hex/', HEX_PASS_KEY: KEY_HEX });
  assert.equal(p.url, 'https://parts.example.com');
  assert.equal(p.base, 'https://parts.example.com/hex');
  assert.equal(p.urlProblem, null);
});

test('no message names more of the address than its origin', async () => {
  // userinfo never gets past the config; a path given is in no message, log line or result
  const s = serviceConfig({ HEX_PART_SERVICE_URL: 'http://127.0.0.1:5190/s3cr3t-path', HEX_PASS_KEY: KEY_HEX });
  const lines = [];
  const down = await runHolderJob(s, BODY, { log: (l) => lines.push(l), fetch: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); } });
  assert.equal(down.error, 'the part service at http://127.0.0.1:5190 did not answer (ECONNREFUSED)');
  const f = fakeService([[202, { job: JOB, state: 'queued', place: 1 }], [200, { job: JOB, state: 'refused', refused: 'kernel', field: 'Pad', dropped: [], holds: [] }]]);
  const r = await runHolderJob(s, BODY, { ...f, log: (l) => lines.push(l) });
  assert.equal(f.asked[0].url, 'http://127.0.0.1:5190/s3cr3t-path/v1/holder-jobs');
  const file = await fetchJobFile(s, JOB, 'part.stl', { fetch: async () => { throw new TypeError('fetch failed'); } });
  assert.match(file.error, /^the part service at http:\/\/127\.0\.0\.1:5190 did not answer for part\.stl/);
  const outDir = mkdtempSync(join(tmpdir(), 'run-'));
  const d = await designHolder(ARGS, { config: { dir: null, service: s }, outDir, name: 'p', job: jobService({ state: 'refused', refused: 'kernel', field: 'Pad', dropped: [], holds: [] }) });
  const log = readFileSync(join(outDir, 'holders', 'p', 'service.log'), 'utf8');
  for (const said of [...lines, JSON.stringify(down), JSON.stringify(r), JSON.stringify(file), JSON.stringify(d), log, JSON.stringify(s)]) {
    assert.ok(!said.includes('s3cr3t'), said);
  }
});

// The real service: hex-core's release binary (`cargo build --release -p hex-cad-cli`), named by
// HEX_CAD_EXE, started on 127.0.0.1 with a throwaway key, a temp store and a free port, one small
// holder made through it end to end, and the process stopped by its PID.
const EXE = process.env.HEX_CAD_EXE ?? null;
test('live: hex-core\'s part service makes and proves one pair of blunt tweezers on the male edge bin at M', { skip: !(EXE && existsSync(EXE)) && 'HEX_CAD_EXE does not name a hex-cad binary', timeout: 600_000 }, async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'hex-serve-'));
  const keyFile = join(tmp, 'pass.key');
  writeFileSync(keyFile, KEY_HEX + '\n');
  const store = join(tmp, 'store');
  const child = spawn(EXE, ['serve', '--store', store, '--port', '0', '--pass-key', keyFile], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  t.after(() => {
    if (child.exitCode == null) {
      try { process.kill(child.pid); } catch { /* gone */ }
    }
  });
  let out = '';
  const url = await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error(`no SERVING line: ${out}`)), 120_000);
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^SERVING (http:\/\/127\.0\.0\.1:\d+)/m);
      if (m && /^BINARY /m.test(out)) { clearTimeout(timer); ok(m[1]); }
    });
    child.on('exit', (code) => { clearTimeout(timer); fail(new Error(`serve exited ${code}: ${out}`)); });
  });
  assert.match(out, /^HOLDERS on queued 0 of at most 16/m);
  const config = { dir: null, held: null, families: null, exe: null, service: serviceConfig({ HEX_PART_SERVICE_URL: url, HEX_PASS_KEY: KEY_HEX }) };
  const outDir = mkdtempSync(join(tmpdir(), 'run-'));
  const started = Date.now();
  const r = await designHolder({ tools: ['tweezers-blunt'], base: 'hex-bin-bolt-edge-m-solid', size: 'M', spareSlots: 0 }, { config, outDir, name: 'one-tweezer', job: { maxWaitMs: 540_000 } });
  const ms = Date.now() - started;
  console.log(`LIVE SERVICE one pair of blunt tweezers on hex-bin-bolt-edge-m-solid at M: ${ms} ms from post to files`);
  assert.ok(!r.error, r.error);
  assert.equal(r.made, true, JSON.stringify(r));
  assert.equal(r.proved, true, JSON.stringify(r));
  assert.deepEqual(r.holds.map((h) => [h.tool, h.check]), [['tweezers-blunt', 'OK']]);
  assert.match(r.holds[0].heldBy, /slot/);
  const stl = readFileSync(r.files.stl);
  assert.ok(stl.length > 84 && stl.length === 84 + 50 * stl.readUInt32LE(80), 'a binary STL whole');
  const zip = readFileSync(r.files.print);
  assert.equal(zip.subarray(0, 2).toString(), 'PK');
  assert.ok(zip.includes('Metadata/Slic3r_PE_model.config'));
  assert.equal(JSON.parse(readFileSync(r.files.scene, 'utf8')).schema, 'hex-held-scene/1');
  // the service printed no key
  assert.ok(!out.includes(KEY_HEX));
});
