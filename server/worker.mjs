const GOOGLE = 'https://generativelanguage.googleapis.com/v1alpha/auth_tokens';
const codePattern = /^[a-zA-Z0-9_-]{32,128}$/;

export async function issue(request, env, upstream = fetch) {
  const origin = request.headers.get('Origin');
  const allowed = Boolean(origin && origin === env.APP_ORIGIN);
  const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (allowed) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Authorization';
  }
  const respond = (status, error) => Response.json({ error }, { status, headers });

  const url = new URL(request.url);
  if (url.pathname !== '/live-token' || url.search) return respond(404, 'not_found');
  if (!allowed) return respond(403, 'origin_forbidden');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return respond(405, 'method_not_allowed');
  if (!env.GEMINI_API_KEY || !codePattern.test(env.ACCESS_CODE ?? '') || !env.TOKEN_LIMIT) {
    return respond(503, 'server_not_configured');
  }

  const code = request.headers.get('Authorization')?.match(/^Bearer ([a-zA-Z0-9_-]{32,128})$/)?.[1];
  if (!code) return respond(401, 'invalid_access_code');
  // Compare fixed-length digests. Each worker instance uses its own rate-limit binding.
  const digests = await Promise.all([code, env.ACCESS_CODE].map(text =>
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(value => new Uint8Array(value))));
  let diff = 0;
  for (let i = 0; i < digests[0].length; i++) diff |= digests[0][i] ^ digests[1][i];
  if (diff !== 0) return respond(401, 'invalid_access_code');
  const { success } = await env.TOKEN_LIMIT.limit({ key: 'live-token' });
  if (!success) return respond(429, 'server_rate_limit');

  const now = Date.now();
  const newSessionExpireTime = new Date(now + 90000).toISOString();
  try {
    const result = await upstream(GOOGLE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
      body: JSON.stringify({ uses: 1, expireTime: new Date(now + 1800000).toISOString(), newSessionExpireTime })
    });
    if (result.status === 429) return respond(429, 'google_rate_limit');
    if ([400, 401, 403].includes(result.status)) return respond(502, 'google_rejected_configuration');
    if (!result.ok) return respond(502, 'google_unavailable');
    const data = await result.json();
    if (typeof data.name !== 'string' || !/^auth_tokens\/[A-Za-z0-9_.+=/-]{8,4096}$/.test(data.name)) {
      return respond(502, 'google_invalid_response');
    }
    return Response.json({ token: data.name }, { headers });
  } catch {
    return respond(502, 'google_unavailable');
  }
}

export default { fetch(request, env) { return issue(request, env); } };
