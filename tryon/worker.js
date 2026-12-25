// Serves the app and keeps the FASHN API key off the browser.
// API contract taken from the official `fashn` npm SDK (v0.15.0).
const FASHN = 'https://api.fashn.ai/v1';
const CATEGORY = { top: 'tops', bottom: 'bottoms', full: 'one-pieces' };
const MAX_BODY = 8 * 1024 * 1024;
const IMAGE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

const REASONS = {
  ContentModerationError: 'This cloth can’t be used here. Try everyday clothing.',
  PoseError: 'We couldn’t make out the body. Use a clear, front-facing photo.',
  ImageLoadError: 'One of the photos couldn’t be read. Try another one.',
};

async function fashn(env, path, init = {}) {
  const res = await fetch(FASHN + path, {
    ...init,
    headers: { authorization: `Bearer ${env.FASHN_API_KEY}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('FASHN', res.status, JSON.stringify(body).slice(0, 300));
    throw new Error('provider');
  }
  return body;
}

async function start(request, env) {
  // Each picture costs money, so only this site's own page may ask for one.
  if (request.headers.get('origin') !== new URL(request.url).origin) return json({ error: 'Not allowed.' }, 403);
  if (env.LIMITER) {
    const { success } = await env.LIMITER.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' });
    if (!success) return json({ error: 'Too many tries. Wait a minute and try again.' }, 429);
  }
  if (Number(request.headers.get('content-length')) > MAX_BODY) return json({ error: 'The photos are too large.' }, 413);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: 'The photos are too large.' }, 413);
  let input;
  try { input = JSON.parse(text); } catch { input = null; }
  if (!input || !IMAGE.test(input.person) || !IMAGE.test(input.cloth) || !Object.hasOwn(CATEGORY, input.kind))
    return json({ error: 'Add a photo and a cloth first.' }, 400);
  if (input.consent !== true) return json({ error: 'Confirm that the person is an adult who agreed to this.' }, 400);

  const run = await fashn(env, '/run', {
    method: 'POST',
    body: JSON.stringify({
      model_name: 'tryon-v1.6',
      inputs: {
        model_image: input.person,
        garment_image: input.cloth,
        category: CATEGORY[input.kind],
        mode: 'balanced',
        moderation_level: 'conservative', // blocks underwear, swimwear and revealing outfits
        output_format: 'jpeg',
        return_base64: true, // the finished picture is not stored by the provider
      },
    }),
  });
  if (!run.id) throw new Error('provider');
  return json({ id: run.id });
}

async function status(id, env) {
  const s = await fashn(env, `/status/${encodeURIComponent(id)}`);
  if (s.status === 'completed' && s.output?.[0]) return json({ status: 'done', image: s.output[0] });
  if (['starting', 'in_queue', 'processing'].includes(s.status)) return json({ status: 'working' });
  return json({ status: 'failed', error: REASONS[s.error?.name] || 'The picture couldn’t be made. Try again.' });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (pathname === '/api/config') return json({ ai: Boolean(env.FASHN_API_KEY) });
    if (!env.FASHN_API_KEY) return json({ error: 'Realistic photos are not switched on.' }, 503);
    try {
      if (pathname === '/api/tryon' && request.method === 'POST') return await start(request, env);
      const id = pathname.match(/^\/api\/tryon\/([\w-]{8,80})$/)?.[1];
      if (id && request.method === 'GET') return await status(id, env);
    } catch (e) {
      console.error(e.message);
      return json({ error: 'The picture service isn’t answering. Try again in a moment.' }, 502);
    }
    return json({ error: 'Not found.' }, 404);
  },
};
