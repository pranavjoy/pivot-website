import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleContact, handleApply } from '../src/contact.js';

const good = { name: 'Ada', email: 'ada@example.com', topic: 'show', message: 'I have an idea' };
let mail = [];
const env = { CONTACT_FROM: 's@p.test', CONTACT_INBOX: 'inbox@p.test', EMAIL: { send: async m => { mail.push(m); return { messageId: '1' }; } } };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; mail = []; });
const ours = { origin: 'https://p.test', 'content-type': 'application/json' };
const post = (body, e = env, headers = {}) => handleContact({
  env: e, request: new Request('https://p.test/api/contact', { method: 'POST', headers: { ...ours, ...headers }, body: JSON.stringify(body) }),
});

describe('contact', () => {
  test('sends the message with a reply-to', async () => {
    assert.equal((await post(good)).status, 200);
    assert.equal(mail[0].to, 'inbox@p.test');
    assert.equal(mail[0].from.email, 's@p.test');
    assert.equal(mail[0].replyTo, 'ada@example.com');
    assert.equal(mail[0].subject, 'A show idea from Ada');
  });
  test('line breaks cannot reach the subject', async () => {
    await post({ ...good, name: 'Ada\r\nBcc: x@y.z' });
    assert.ok(!/[\r\n]/.test(mail[0].subject));
  });
  test('names each missing field', async () => {
    const r = await post({ email: 'nope' });
    assert.equal(r.status, 422);
    assert.deepEqual(Object.keys((await r.json()).errors), ['name', 'email', 'message']);
  });
  test('swallows bots, refuses other origins', async () => {
        assert.equal((await post({ ...good, website: 'spam' })).status, 200);
    assert.equal(mail.length, 0);
    assert.equal((await post(good, env, { origin: 'https://evil.test' })).status, 403);
  });
  test('rate limit, missing setup and a failed send are all reported', async () => {
    assert.equal((await post(good, { ...env, CONTACT_LIMIT: { limit: async () => ({ success: false }) } })).status, 429);
    assert.equal((await post(good, {})).status, 503);
    const err = console.error; console.error = () => {};
    const EMAIL = { send: async () => { throw Object.assign(new Error('no'), { code: 'E_RECIPIENT_NOT_ALLOWED' }); } };
    assert.equal((await post(good, { ...env, EMAIL })).status, 502);
    assert.equal((await post(good, { ...env, CONTACT_INBOX: '' })).status, 503);
    console.error = err;
  });
});

describe('form hardening', () => {
  const ts = { ...env, TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'secret' };
  const raw = (headers, body) => handleContact({ env, request: new Request('https://p.test/api/contact', { method: 'POST', headers, body }) });
  test('refuses a missing origin, other content types and oversized bodies', async () => {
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
    assert.equal(mail.length, 1);
  });
  test('an unreachable Turnstile blocks, a half-finished setup does not', async () => {
    const err = console.error; console.error = () => {};
    globalThis.fetch = async () => { throw new Error('down'); };
    assert.equal((await post({ ...good, turnstile: 'tok' }, ts)).status, 403);
    console.error = err;
    assert.equal(mail.length, 0);
    assert.equal((await post(good, { ...env, TURNSTILE_SITE_KEY: 'site' })).status, 200);
  });
});

describe('apply', () => {
  const send = body => handleApply({ env, request: new Request('https://p.test/api/apply', { method: 'POST', headers: ours, body: JSON.stringify(body) }) });
  test('one application can cover both shows', async () => {
    const r = await send({ name: 'Ada', email: 'ada@example.com', shows: ['open-mic', 'sham'], experience: 'first', act: 'The Countesses' });
    assert.equal(r.status, 200);
    assert.equal(mail[0].subject, 'Open Mic Night + Improv SH+AM application from Ada');
    assert.match(mail[0].text, /Act or team: The Countesses/);
  });
  test('needs a known show and an experience level, but no message', async () => {
    const r = await send({ name: 'Ada', email: 'ada@example.com', shows: ['toString'] });
    assert.equal(r.status, 422);
    assert.deepEqual(Object.keys((await r.json()).errors), ['shows', 'experience']);
  });
});
