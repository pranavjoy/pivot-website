import { handleGallery } from './gallery.js';
import { handleShows } from './shows.js';
import { handleApply, handleContact, handleFormConfig } from './contact.js';
import { secure } from './security.js';

const ROUTES = {
  '/api/gallery': { methods: ['GET', 'HEAD'], handle: handleGallery },
  '/api/shows': { methods: ['GET', 'HEAD'], handle: handleShows },
  '/api/form': { methods: ['GET', 'HEAD'], handle: handleFormConfig },
  '/api/contact': { methods: ['POST'], handle: handleContact },
  '/api/apply': { methods: ['POST'], handle: handleApply },
};

/**
 * Static assets in public/ are matched first by the assets router; anything it
 * doesn't recognise lands here. We own the API routes above and hand everything
 * else back to the asset router so it can apply not_found_handling (404.html).
 */
export default {
  async fetch(request, env, ctx) {
    const route = ROUTES[new URL(request.url).pathname];
    if (!route) return secure(await env.ASSETS.fetch(request));

    if (!route.methods.includes(request.method)) {
      return secure(new Response(JSON.stringify({ error: 'method not allowed' }), {
        status: 405,
        headers: { 'content-type': 'application/json; charset=utf-8', allow: route.methods.join(', ') },
      }), { api: true });
    }
    return secure(await route.handle({ request, env, waitUntil: p => ctx.waitUntil(p) }), { api: true });
  },
};
