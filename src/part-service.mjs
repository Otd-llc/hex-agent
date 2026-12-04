// hex-core's part service (`hex-cad serve`, crates/hex-cad-cli/SERVE.md in Otd-llc/hex-core):
// a holder asked for as a job, so the agent's holders are proved and kept by the service as the
// configurator picker's are. `POST /v1/holder-jobs` takes the spec with a pass signed by the
// service's one key, answers a job id at once, and the job is asked after
// (`GET /v1/holder-jobs/<id>`) until it ends; a made job's files are
// `/v1/holder-jobs/<id>/part.stl`, `scene.json` and `print.3mf`.
//
// The pass: `HexPass hexpass1.<b64url(payload)>.<b64url(HMAC-SHA256(key, "hexpass1." + b64url(payload)))>`,
// the payload exactly {"job","spec_sha256","exp"} in that order (hex-core serve/pass.rs, `mint`).
// The key is never written to a log, a result or an error.

import { createHash, createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

export const PASS_PREFIX = 'hexpass1.';
// The service takes a pass that ends at most 360 s after its clock; it is issued for 300 s.
export const PASS_TTL_S = 300;
// An issuer's job id: 16 to 64 of A-Z a-z 0-9 _ - (hex-core refuses any other with the one 401).
export const ISSUED_JOB = /^[A-Za-z0-9_-]{16,64}$/;

const b64url = (buf) => Buffer.from(buf).toString('base64url');

// The key's bytes from its text: 64 or more hexadecimal digits, white space round them aside
// (as `hex-cad serve --pass-key <file>` reads its file). null otherwise.
export function keyOf(text) {
  const t = String(text ?? '').trim();
  if (t.length < 64 || t.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(t)) return null;
  return Buffer.from(t, 'hex');
}

// A pass for one job of one body (its exact bytes), ending at `exp` (whole seconds since 1970 UTC).
export function mintPass(key, job, body, exp) {
  const spec_sha256 = createHash('sha256').update(body).digest('hex');
  const payload = b64url(JSON.stringify({ job, spec_sha256, exp }));
  const signed = PASS_PREFIX + payload;
  return `${signed}.${b64url(createHmac('sha256', key).update(signed).digest())}`;
}

// The issuer's id for a new job: one call of design_holder is one job.
export function newJobId() {
  return `hexagent-${randomBytes(12).toString('hex')}`;
}

// The service from the environment: both HEX_PART_SERVICE_URL and HEX_PASS_KEY, or null.
// HEX_PASS_KEY is the key's hexadecimal digits, or the path of a file that holds them (the file
// `hex-cad serve --pass-key` reads). The key is kept out of every enumerable field, so that the
// config written out or logged never carries it.
export function serviceConfig(env = process.env) {
  const text = env.HEX_PART_SERVICE_URL?.trim();
  const given = env.HEX_PASS_KEY?.trim();
  if (!text || !given) return null;
  let key = keyOf(given);
  if (!key && existsSync(given)) {
    try { key = keyOf(readFileSync(given, 'utf8')); } catch { key = null; }
  }
  const { origin, base, problem } = serviceUrl(text);
  // `url` is the origin alone: the one form of the address any message, log line or result names
  const config = { url: origin, urlProblem: problem, keyProblem: key ? null : 'HEX_PASS_KEY is not 64 or more hexadecimal digits, nor a file of them' };
  Object.defineProperty(config, 'key', { value: key, enumerable: false });
  // what requests are made to: the origin and the path, if any, with no slash at its end
  Object.defineProperty(config, 'base', { value: base, enumerable: false });
  return config;
}

// HEX_PART_SERVICE_URL parsed once: http or https, with no user name, password, query or fragment
// (any of which could carry a secret into a message). A refusal names no part of the text given.
export function serviceUrl(text) {
  let u;
  try { u = new URL(text); } catch { return { origin: null, base: null, problem: 'HEX_PART_SERVICE_URL is not a URL' }; }
  const no = (problem) => ({ origin: null, base: null, problem });
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return no('HEX_PART_SERVICE_URL must be http or https');
  if (u.username || u.password) return no('HEX_PART_SERVICE_URL must carry no user name or password');
  if (u.search || text.includes('?')) return no('HEX_PART_SERVICE_URL must carry no query');
  if (u.hash || text.includes('#')) return no('HEX_PART_SERVICE_URL must carry no fragment');
  return { origin: u.origin, base: u.origin + u.pathname.replace(/\/+$/, ''), problem: null };
}

const sleepFor = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Retry-After in ms (whole seconds), or null.
function retryAfterMs(res, body) {
  const h = Number(res.headers?.get?.('retry-after'));
  if (Number.isFinite(h) && h >= 0) return h * 1000;
  const b = Number(body?.retry_after_s);
  return Number.isFinite(b) && b >= 0 ? b * 1000 : null;
}

async function readJson(res) {
  const text = await res.text();
  try { return JSON.parse(text); } catch { return null; }
}

// A refusal of the service that ends the call, in words for the model.
export function refusalText(status, body) {
  const word = body?.refused ?? null;
  if (status === 401) return 'the part service refused the pass (HEX_PASS_KEY is not the key it was started with, or the two clocks differ by more than a minute)';
  if (status === 404 && word === 'holders-off') return 'the part service has no holder jobs: it was started without --pass-key';
  if (status === 404 && word === 'route') return 'the part service has no holder jobs route: it is older than hex-core\'s holder jobs';
  if (status === 409 && word === 'used') return 'the part service has this job already with another body';
  if (status === 422 && word === 'spec') {
    if (body.field === 'base') return 'base: the part service makes holders only on the solid edge bolt bins (hex-bin-bolt-edge-m-solid or -f-solid, of one, two (-x2) or three (-x3) storeys)';
    return `the part service refused the spec${body.field ? ` at ${body.field}` : ''}`;
  }
  if (status === 429) return `the part service holds this caller at its rate limit${body?.limit ? ` (${body.limit})` : ''}; asked again after ${body?.retry_after_s ?? '?'} s`;
  if (status === 503) return `the part service is busy (${word ?? 'unavailable'})`;
  return `the part service answered ${status}${word ? ` ${word}` : ''}${body?.field ? ` at ${body.field}` : ''}`;
}

// Post one holder job and ask after it until it ends. `body` is the spec's exact text.
// fetch, sleep and now are the tests' to give. `log(line)` is told what was asked and answered,
// never the pass. Returns { job, end } (the job's last answer) or { error, status?, body? }.
export async function runHolderJob(service, body, {
  fetch: fetchFn = globalThis.fetch,
  sleep = sleepFor,
  now = () => Date.now(),
  log = () => {},
  issued = newJobId(),
  maxWaitMs = 20 * 60_000,
  firstPollMs = 500,
  maxPollMs = 5_000,
} = {}) {
  if (service.urlProblem || !service.base) return { error: service.urlProblem ?? 'HEX_PART_SERVICE_URL does not read' };
  if (!service.key) return { error: service.keyProblem ?? 'HEX_PASS_KEY does not read' };
  if (!ISSUED_JOB.test(issued)) return { error: `the issuer's job id ${issued} is not 16 to 64 of A-Z a-z 0-9 _ -` };
  const deadline = now() + maxWaitMs;
  const waitOr = async (ms, what) => {
    if (now() + ms > deadline) return { error: `${what}; that is past this call's wait of ${Math.round(maxWaitMs / 1000)} s` };
    await sleep(ms);
    return null;
  };
  const ask = async (path, init) => {
    try {
      return await fetchFn(service.base + path, init);
    } catch (e) {
      return { error: `the part service at ${service.url} did not answer (${e?.cause?.code ?? e?.code ?? e?.name ?? 'error'})` };
    }
  };

  // POST, a pass minted for each attempt (a wait at a limit can outlast one pass)
  let job = null;
  for (;;) {
    const pass = mintPass(service.key, issued, body, Math.floor(now() / 1000) + PASS_TTL_S);
    const res = await ask('/v1/holder-jobs', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `HexPass ${pass}` }, body });
    if (res.error) return res;
    const answer = await readJson(res);
    log(`POST /v1/holder-jobs ${res.status} ${answer ? JSON.stringify(answer) : ''}`);
    if (res.status === 202 || res.status === 200) { job = answer; break; }
    if (res.status === 429 || res.status === 503) {
      const ms = retryAfterMs(res, answer) ?? 5_000;
      const late = await waitOr(ms, refusalText(res.status, answer));
      if (late) return { ...late, status: res.status, body: answer };
      continue;
    }
    return { error: refusalText(res.status, answer), status: res.status, body: answer };
  }
  if (!job || typeof job.job !== 'string' || !/^[0-9a-f]{32}$/.test(job.job)) return { error: 'the part service answered a job with no id' };

  // ask after it, backing off, until it ends
  let pause = firstPollMs;
  let last = job;
  while (last.state === 'queued' || last.state === 'running') {
    const late = await waitOr(pause, `the holder job is still ${last.state}`);
    if (late) return { ...late, job: job.job };
    pause = Math.min(maxPollMs, Math.ceil(pause * 1.6));
    const res = await ask(`/v1/holder-jobs/${job.job}`, { method: 'GET' });
    if (res.error) return { ...res, job: job.job };
    const answer = await readJson(res);
    if (res.status === 200 && answer) {
      if (answer.state !== last.state) log(`GET /v1/holder-jobs/${job.job} ${res.status} ${answer.state}`);
      last = answer;
      continue;
    }
    log(`GET /v1/holder-jobs/${job.job} ${res.status} ${answer ? JSON.stringify(answer) : ''}`);
    if (res.status === 429 || res.status === 503) {
      const ms = retryAfterMs(res, answer);
      if (ms != null) pause = Math.max(pause, ms);
      continue;
    }
    return { error: refusalText(res.status, answer), status: res.status, body: answer, job: job.job };
  }
  log(`job ${job.job} ended ${last.state}: ${JSON.stringify(last)}`);
  return { job: job.job, end: last };
}

// One of a made job's files (part.stl, scene.json, print.3mf) as bytes, or { error }.
// A 429 or 503 is asked again after its Retry-After, a few times.
export async function fetchJobFile(service, job, name, { fetch: fetchFn = globalThis.fetch, sleep = sleepFor, tries = 4 } = {}) {
  if (service.urlProblem || !service.base) return { error: service.urlProblem ?? 'HEX_PART_SERVICE_URL does not read' };
  for (let i = 0; i < tries; i++) {
    let res;
    try {
      res = await fetchFn(`${service.base}/v1/holder-jobs/${job}/${name}`, { method: 'GET' });
    } catch (e) {
      return { error: `the part service at ${service.url} did not answer for ${name} (${e?.cause?.code ?? e?.code ?? e?.name ?? 'error'})` };
    }
    if (res.status === 200) return { bytes: Buffer.from(await res.arrayBuffer()) };
    const answer = await readJson(res);
    if ((res.status === 429 || res.status === 503) && i + 1 < tries) {
      await sleep(retryAfterMs(res, answer) ?? 2_000);
      continue;
    }
    return { error: `${name}: ${refusalText(res.status, answer)}` };
  }
  return { error: `${name}: the part service stayed busy` };
}
