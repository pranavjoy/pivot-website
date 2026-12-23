import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fromEventbrite, mergeShows, handleShows } from '../src/shows.js';

const event = (id, over = {}) => ({
  id, name: { text: ' Jam ' }, url: `https://eventbrite.nl/e/${id}`,
  start: { utc: '2027-02-01T18:30:00Z' }, end: { utc: '2027-02-01T20:30:00Z' },
  venue: { name: 'The Tunnel & Co.', address: { city: 'Amsterdam' } }, ...over,
});
const manual = [{ title: 'Off Script', start: '2027-01-09T19:30:00+01:00' }];
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function run(env, eventbrite) {
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  globalThis.fetch = eventbrite;
  return handleShows({
    request: new Request('https://p.test/api/shows'), waitUntil: () => {},
    env: { ASSETS: { fetch: async () => Response.json({ shows: manual }) }, ...env },
  });
}

describe('shows', () => {
  test('maps an Eventbrite event', () => {
    const s = fromEventbrite(event('1', { ticket_availability: { is_sold_out: true } }));
    assert.equal(s.title, 'Jam');
    assert.equal(s.city, 'Amsterdam');
    assert.equal(s.soldOut, true);
  });
  test('a hand-written entry overlays its Eventbrite event and is not doubled', () => {
    const r = mergeShows([fromEventbrite(event('1'))], [{ eventbriteId: 1, title: 'Big Jam', start: '2027-02-01T19:30:00+01:00', poster: 'p.jpg' }]);
    assert.equal(r.length, 1);
    assert.equal(r[0].poster, 'p.jpg');
    assert.equal(r[0].url, 'https://eventbrite.nl/e/1');
  });
  test('sorts by real time and drops entries without a valid date', () => {
    const r = mergeShows([], [{ title: 'b', start: '2027-01-02T00:30:00+01:00' }, { title: 'a', start: '2027-01-01T23:00:00Z' }, { title: 'x', start: 'soon' }]);
    assert.deepEqual(r.map(s => s.title), ['a', 'b']);
  });
  test('works with no Eventbrite token', async () => {
    const b = await (await run({}, () => assert.fail('should not call out'))).json();
    assert.equal(b.eventbrite, 'off');
    assert.equal(b.shows.length, 1);
  });
  test('finds the organization, then lists its public live events', async () => {
    const seen = [];
    const b = await (await run({ EVENTBRITE_TOKEN: 't' }, async (url, o) => {
      seen.push(url); assert.equal(o.headers.authorization, 'Bearer t');
      return url.includes('/users/me/') ? Response.json({ organizations: [{ id: '77' }] })
        : Response.json({ events: [event('1'), event('2', { listed: false })] });
    })).json();
    assert.match(seen[1], /organizations\/77\/events\/\?status=live/);
    assert.deepEqual(b.shows.map(s => s.title), ['Off Script', 'Jam']);
  });
  test('still answers with the hand-written shows when Eventbrite is down', async () => {
    const err = console.error; console.error = () => {};
    const b = await (await run({ EVENTBRITE_TOKEN: 't' }, async () => new Response('', { status: 500 }))).json();
    console.error = err;
    assert.equal(b.eventbrite, 'error');
    assert.equal(b.shows.length, 1);
  });
  test('public/shows.json is valid and its posters exist', () => {
    const { shows } = JSON.parse(readFileSync(new URL('../public/shows.json', import.meta.url)));
    assert.equal(mergeShows([], shows).length, shows.length);
    for (const s of shows) if (s.poster && !/^https?:/.test(s.poster)) assert.ok(existsSync(new URL('../public/' + s.poster, import.meta.url)), s.poster);
  });
});
