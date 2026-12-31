import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../tools/headers.mjs';
import worker from '../src/index.js';

test('public/_headers matches the pages (run `npm run headers`)', () => {
  assert.equal(readFileSync(new URL('../public/_headers', import.meta.url), 'utf8'), build());
});
test('pages have no inline event handlers, which the policy would block', () => {
  for (const f of ['index', 'apply', 'gallery', 'privacy', '404']) {
    const html = readFileSync(new URL(`../public/${f}.html`, import.meta.url), 'utf8');
    assert.doesNotMatch(html.replace(/<script[\s\S]*?<\/script>/g, ''), /<[^>]+\son[a-z]+=/i, f);
  }
});
test('API responses, errors and the 404 page carry security headers', async () => {
  const env = { ASSETS: { fetch: async () => new Response('nope', { status: 404 }) } };
  const get = (p, o) => worker.fetch(new Request('https://p.test' + p, o), env, { waitUntil() {} });
  for (const r of [await get('/api/form'), await get('/api/contact'), await get('/nope')]) {
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(r.headers.get('strict-transport-security'));
  }
  assert.match((await get('/api/form')).headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal((await get('/api/form')).headers.get('x-robots-tag'), 'noindex');
  assert.equal((await get('/nope')).headers.get('x-robots-tag'), null);
});
