/**
 * Headers for responses the Worker makes itself. Pages and other static files
 * get theirs from public/_headers, which Cloudflare doesn't apply here.
 */
const BASE = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
};
const API = {
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  // Keeps the JSON out of search results. Don't block /api/ in robots.txt instead:
  // Google needs /api/shows to see the shows on the home page and /tickets.
  'x-robots-tag': 'noindex',
};

export function secure(res, { api = false } = {}) {
  const out = new Response(res.body, res);       // cached and asset responses are immutable
  for (const [k, v] of Object.entries(api ? { ...BASE, ...API } : BASE)) out.headers.set(k, v);
  return out;
}

/** Turnstile is on only when both halves are set, so a half-finished setup can't lock people out. */
export const turnstileOn = env => Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);

export async function passesTurnstile(token, env, ip) {
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: ip }),
    });
    return (await res.json()).success === true;
  } catch (err) {
    console.error('Turnstile check failed', err);
    return false;                                // can't verify means not verified
  }
}

/** Reads at most `max` bytes, whatever Content-Length claims. Returns null when there is more. */
export async function readLimited(request, max) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}
