import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleContact, handleApply } from '../src/contact.js';

const good = { name: 'Ada', email: 'ada@example.com', topic: 'show', message: 'I have an idea' };
const env = { RESEND_API_KEY: 'k', CONTACT_FROM: 'Site <s@p.test>', CONTACT_TO: 'info@p.test' };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const ours = { origin: 'https://p.test', 'content-type': 'application/json' };
const post = (body, e = env, headers = {}) => handleContact({
  env: e, request: new Request('https://p.test/api/contact', { method: 'POST', headers: { ...ours, ...headers }, body: JSON.stringify(body) }),
});

describe('contact', () => {
  test('sends the message with a reply-to', async () => {
    let sent;
    globalThis.fetch = async (_, o) => { sent = JSON.parse(o.body); return Response.json({ id: 1 }); };
    assert.equal((await post(good)).status, 200);
    assert.equal(sent.reply_to, 'ada@example.com');
    assert.equal(sent.subject, 'A show idea from Ada');
  });
  test('line breaks cannot reach the subject', async () => {
    let sent;
    globalThis.fetch = async (_, o) => { sent = JSON.parse(o.body); return Response.json({}); };
    await post({ ...good, name: 'Ada\r\nBcc: x@y.z' });
    assert.ok(!/[\r\n]/.test(sent.subject));
  });
  test('names each missing field', async () => {
    const r = await post({ email: 'nope' });
    assert.equal(r.status, 422);
    assert.deepEqual(Object.keys((await r.json()).errors), ['name', 'email', 'message']);
  });
  test('swallows bots, refuses other origins', async () => {
    globalThis.fetch = () => assert.fail('should not send');
    assert.equal((await post({ ...good, website: 'spam' })).status, 200);
    assert.equal((await post(good, env, { origin: 'https://evil.test' })).status, 403);
  });
  test('rate limit, missing key and a failed send are all reported', async () => {
    assert.equal((await post(good, { ...env, CONTACT_LIMIT: { limit: async () => ({ success: false }) } })).status, 429);
    assert.equal((await post(good, {})).status, 503);
    const err = console.error; console.error = () => {};
    globalThis.fetch = async () => new Response('no', { status: 403 });
    assert.equal((await post(good)).status, 502);
    console.error = err;
  });
});

describe('form hardening', () => {
  const ts = { ...env, TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret' };
  const raw = (headers, body) => handleContact({ env, request: new Request('https://p.test/api/contact', { method: 'POST', headers, body }) });
  test('refuses a missing origin, other content types and oversized bodies', async () => {
    globalThis.fetch = () => assert.fail('should not send');
    assert.equal((await raw({ 'content-type': 'application/json' }, '{}')).status, 403);
    assert.equal((await raw({ ...ours, 'content-type': 'text/plain' }, '{}')).status, 415);
    assert.equal((await raw(ours, 'x'.repeat(50_000))).status, 413);
    assert.equal((await raw(ours, 'null')).status, 422);
  });
  test('sends only after Turnstile says yes', async () => {
    const calls = [];
    let ok = false;
    globalThis.fetch = async (url, o) => { calls.push([url, JSON.parse(o.body)]); return Response.json(url.includes('siteverify') ? { success: ok } : {}); };
    assert.equal((await post(good, ts)).status, 403);
    assert.equal(calls.length, 0);
    assert.equal((await post({ ...good, turnstile: 'tok' }, ts)).status, 403);
    ok = true;
    assert.equal((await post({ ...good, turnstile: 'tok' }, ts)).status, 200);
    assert.equal(calls[1][1].secret, 'secret');
    assert.match(calls[2][0], /resend/);
  });
  test('an unreachable Turnstile blocks, a half-finished setup does not', async () => {
    const err = console.error; console.error = () => {};
    globalThis.fetch = async () => { throw new Error('down'); };
    assert.equal((await post({ ...good, turnstile: 'tok' }, ts)).status, 403);
    console.error = err;
    globalThis.fetch = async () => Response.json({});
    assert.equal((await post(good, { ...env, TURNSTILE_SITE_KEY: 'site' })).status, 200);
  });
});

describe('apply', () => {
  const send = body => handleApply({ env, request: new Request('https://p.test/api/apply', { method: 'POST', headers: ours, body: JSON.stringify(body) }) });
  test('one application can cover both shows', async () => {
    let sent;
    globalThis.fetch = async (_, o) => { sent = JSON.parse(o.body); return Response.json({}); };
    const r = await send({ name: 'Ada', email: 'ada@example.com', shows: ['open-mic', 'sham'], experience: 'first', act: 'The Countesses' });
    assert.equal(r.status, 200);
    assert.equal(sent.subject, 'Open Mic Night + Improv SH+AM application from Ada');
    assert.match(sent.text, /Act or team: The Countesses/);
  });
  test('needs a known show and an experience level, but no message', async () => {
    const r = await send({ name: 'Ada', email: 'ada@example.com', shows: ['toString'] });
    assert.equal(r.status, 422);
    assert.deepEqual(Object.keys((await r.json()).errors), ['shows', 'experience']);
  });
});
