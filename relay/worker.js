// Match13 relay for phones: a free Cloudflare Worker.
// Match13 does not allow direct browser requests, so the phone app calls this instead.
// Deploy steps are in relay/README.md. Store your Match13 key as the MATCH13_KEY secret
// so it never has to be on the phone or in this public repo.

const ALLOWED_ORIGINS = [
  'https://kidwithasword.github.io',
  'http://localhost:8080',
];
const PASS_HEADERS = ['content-type', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'retry-after'];

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Headers': 'Authorization',
      'Access-Control-Expose-Headers': 'x-ratelimit-remaining, x-ratelimit-reset, retry-after',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    const url = new URL(request.url);
    if (request.method !== 'GET' || !url.pathname.startsWith('/v1/')) {
      return new Response('Not found', { status: 404, headers: cors });
    }
    if (!ALLOWED_ORIGINS.includes(origin)) {
      return new Response('Forbidden', { status: 403, headers: cors });
    }

    const auth = env.MATCH13_KEY ? 'Bearer ' + env.MATCH13_KEY : request.headers.get('Authorization');
    const upstream = await fetch('https://actions.match13.com' + url.pathname + url.search, {
      headers: auth ? { Authorization: auth } : {},
    });
    const headers = new Headers(cors);
    for (const h of PASS_HEADERS) {
      const v = upstream.headers.get(h);
      if (v) headers.set(h, v);
    }
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
