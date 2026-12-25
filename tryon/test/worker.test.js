import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const env = { FASHN_API_KEY: 'k', ASSETS: { fetch: () => new Response('page') } };
const pic = 'data:image/jpeg;base64,AAAA';
const good = { person: pic, cloth: pic, kind: 'top', consent: true };
const post = (body, origin = 'https://x.dev') => new Request('https://x.dev/api/tryon', { method: 'POST', headers: { origin }, body: JSON.stringify(body) });
const reply = body => { const calls = []; globalThis.fetch = async (url, init) => { calls.push({ url, init }); return Response.json(body); }; return calls; };

test('config reports whether a key is set, and never the key', async () => {
  const get = e => worker.fetch(new Request('https://x.dev/api/config'), e).then(r => r.json());
  assert.deepEqual(await get(env), { ai: true });
  assert.deepEqual(await get({}), { ai: false });
});

test('a good request reaches the provider with strict moderation', async () => {
  const calls = reply({ id: 'abc-12345', error: null });
  const res = await worker.fetch(post(good), env);
  assert.deepEqual(await res.json(), { id: 'abc-12345' });
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(calls[0].url, 'https://api.fashn.ai/v1/run');
  assert.equal(sent.inputs.category, 'tops');
  assert.equal(sent.inputs.moderation_level, 'conservative');
});

test('bad requests never reach the provider', async () => {
  const calls = reply({ id: 'abc-12345' });
  const code = async (r, e = env) => (await worker.fetch(r, e)).status;
  assert.equal(await code(post({ ...good, consent: false })), 400);
  assert.equal(await code(post({ ...good, person: 'https://evil.example/a.jpg' })), 400);
  assert.equal(await code(post({ ...good, kind: 'constructor' })), 400);
  assert.equal(await code(post(null)), 400);
  assert.equal(await code(post(good, 'https://other.dev')), 403);
  assert.equal(await code(post(good), { ...env, LIMITER: { limit: async () => ({ success: false }) } }), 429);
  assert.equal(await code(post(good), { ASSETS: env.ASSETS }), 503);
  assert.equal(calls.length, 0);
});

test('status is translated for the page', async () => {
  const get = () => worker.fetch(new Request('https://x.dev/api/tryon/abc-12345'), env).then(r => r.json());
  reply({ status: 'processing' }); assert.deepEqual(await get(), { status: 'working' });
  reply({ status: 'completed', output: [pic] }); assert.deepEqual(await get(), { status: 'done', image: pic });
  reply({ status: 'failed', error: { name: 'PoseError', message: 'x' } }); assert.match((await get()).error, /front-facing/);
});

test('provider trouble is a 502', async () => {
  globalThis.fetch = async () => new Response('no', { status: 401 });
  assert.equal((await worker.fetch(post(good), env)).status, 502);
});
