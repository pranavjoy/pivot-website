import { handleGallery } from './gallery.js';

/**
 * Static assets in public/ are matched first by the assets router; anything it
 * doesn't recognise lands here. We own /api/gallery and hand everything else
 * back to the asset router so it can apply not_found_handling (404.html).
 */
export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/gallery') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(JSON.stringify({ error: 'method not allowed' }), {
          status: 405,
          headers: { 'content-type': 'application/json; charset=utf-8', allow: 'GET, HEAD' },
        });
      }
      return handleGallery({ request, env, waitUntil: p => ctx.waitUntil(p) });
    }

    return env.ASSETS.fetch(request);
  },
};
