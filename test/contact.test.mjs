import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { handleContact, handleApply } from '../src/contact.js';

const good = { name: 'Ada', email: 'ada@example.com', topic: 'show', message: 'I have an idea' };
const env = { RESEND_API_KEY: 'k', CONTACT_FROM: 'Site <s@p.test>', CONTACT_TO: 'info@p.test' };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const post = (body, e = env, headers = {}) => handleContact({
  env: e, request: new Request('https://p.test/api/contact', { method: 'POST', headers, body: JSON.stringify(body) }),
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

describe('apply', () => {
  const send = body => handleApply({ env, request: new Request('https://p.test/api/apply', { method: 'POST', body: JSON.stringify(body) }) });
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
