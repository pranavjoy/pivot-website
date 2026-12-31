import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import {
  decodeXml, parseListing, titleFromSlug, groupByShow, listAll, handleGallery,
} from '../src/gallery.js';

const obj = (key, size = 100, lastModified = '2026-01-01T00:00:00Z') => ({ key, size, lastModified });
const listing = (keys, { truncated = false, nextToken = null } = {}) =>
  `<ListBucketResult><IsTruncated>${truncated}</IsTruncated>` +
  (nextToken ? `<NextContinuationToken>${nextToken}</NextContinuationToken>` : '') +
  keys.map(k => `<Contents><Key>${k}</Key><Size>100</Size>` +
    `<LastModified>2026-01-01T00:00:00Z</LastModified></Contents>`).join('') +
  `</ListBucketResult>`;

describe('decodeXml', () => {
  test('named and numeric entities', () => {
    assert.equal(decodeXml('caf&#233; &amp; bar &lt;x&gt; &quot;q&quot; &apos;a&apos;'),
      'café & bar <x> "q" \'a\'');
  });
  test('leaves unknown entities alone', () => {
    assert.equal(decodeXml('a&nope;b'), 'a&nope;b');
  });
});

describe('parseListing', () => {
  test('extracts objects, truncation and token', () => {
    const r = parseListing(listing(['shows/a/1.jpg', 'shows/a/2.jpg'], { truncated: true, nextToken: 'TOK' }));
    assert.equal(r.objects.length, 2);
    assert.equal(r.truncated, true);
    assert.equal(r.nextToken, 'TOK');
    assert.equal(r.objects[0].size, 100);
  });

  test('decodes entity-escaped keys', () => {
    const r = parseListing(listing(['shows/a/a&amp;b.jpg']));
    assert.equal(r.objects[0].key, 'shows/a/a&b.jpg');
  });

  test('empty bucket', () => {
    const r = parseListing('<ListBucketResult><KeyCount>0</KeyCount></ListBucketResult>');
    assert.deepEqual(r.objects, []);
    assert.equal(r.truncated, false);
  });
});

describe('titleFromSlug', () => {
  const cases = [
    ['2026-03-quarterly-jam',        { title: 'Quarterly Jam',            date: 'March 2026',  sortKey: '2026-03-01' }],
    ['2026-07-04-summer-special',    { title: 'Summer Special',           date: '4 July 2026', sortKey: '2026-07-04' }],
    ['annual-flagship-the-big-one',  { title: 'Annual Flagship the Big One', date: null,       sortKey: null }],
    ['open_mic_night',               { title: 'Open Mic Night',           date: null,          sortKey: null }],
    // month 19 is not a month, so it must not be parsed as a date
    ['2026-19-weird',                { title: '2026 19 Weird',            date: null,          sortKey: null }],
  ];
  for (const [slug, want] of cases) {
    test(slug, () => assert.deepEqual(titleFromSlug(slug), want));
  }
});

describe('groupByShow', () => {
  const opts = { prefix: 'shows/', publicBase: 'https://cdn.example.com' };

  test('groups by folder, newest show first', () => {
    const shows = groupByShow([
      obj('shows/2025-11-annual-flagship/a.jpg'),
      obj('shows/2026-07-04-summer-special/a.jpg'),
      obj('shows/2026-03-quarterly-jam/a.jpg'),
    ], opts);
    assert.deepEqual(shows.map(s => s.slug),
      ['2026-07-04-summer-special', '2026-03-quarterly-jam', '2025-11-annual-flagship']);
  });

  test('drops non-images, zero-byte objects and folder markers', () => {
    const shows = groupByShow([
      obj('shows/a/keep.jpg'),
      obj('shows/a/notes.txt'),
      obj('shows/a/contact-sheet.pdf'),
      obj('shows/a/empty.jpg', 0),
      obj('shows/a/', 0),
    ], opts);
    assert.equal(shows[0].count, 1);
    assert.match(shows[0].photos[0].key, /keep\.jpg$/);
  });

  test('ignores files loose in the prefix root and nested subfolders', () => {
    const shows = groupByShow([
      obj('shows/loose.jpg'),
      obj('shows/a/nested/deep.jpg'),
      obj('shows/a/ok.jpg'),
    ], opts);
    assert.equal(shows.length, 1);
    assert.equal(shows[0].count, 1);
  });

  test('underscore and dot prefixes opt a folder out', () => {
    const shows = groupByShow([
      obj('shows/_originals/RAW_001.jpg'),
      obj('shows/.tmp/x.jpg'),
      obj('shows/real-show/a.jpg'),
    ], opts);
    assert.deepEqual(shows.map(s => s.slug), ['real-show']);
  });

  test('underscore and dot prefixes opt a file out', () => {
    const shows = groupByShow([
      obj('shows/a/_wip.jpg'),
      obj('shows/a/.DS_Store.jpg'),
      obj('shows/a/keep.jpg'),
    ], opts);
    assert.equal(shows[0].count, 1);
  });

  test('sorts photos naturally, not lexically', () => {
    const shows = groupByShow([
      obj('shows/a/DSC_0010.jpg'), obj('shows/a/DSC_0002.jpg'), obj('shows/a/DSC_0001.jpg'),
    ], opts);
    assert.deepEqual(shows[0].photos.map(p => p.name), ['DSC 0001', 'DSC 0002', 'DSC 0010']);
  });

  test('percent-encodes each path segment', () => {
    const shows = groupByShow([obj('shows/a b/a&b.JPG')], opts);
    assert.equal(shows[0].photos[0].url, 'https://cdn.example.com/shows/a%20b/a%26b.JPG');
  });

  test('cover is the first photo', () => {
    const shows = groupByShow([obj('shows/a/b.jpg'), obj('shows/a/a.jpg')], opts);
    assert.equal(shows[0].cover, shows[0].photos[0].url);
  });

  test('undated folders fall back to newest upload time', () => {
    const shows = groupByShow([
      obj('shows/undated/a.jpg', 100, '2026-09-01T00:00:00Z'),
      obj('shows/2026-01-dated/a.jpg', 100, '2026-01-01T00:00:00Z'),
    ], opts);
    assert.equal(shows[0].slug, 'undated');
  });

  test('empty input', () => assert.deepEqual(groupByShow([], opts), []));
});

describe('listAll', () => {
  test('follows continuation tokens across pages', async () => {
    const TOTAL = 2350;
    const all = Array.from({ length: TOTAL }, (_, i) => `shows/big/IMG_${String(i).padStart(5, '0')}.jpg`);
    const calls = [];
    const client = {
      fetch(url) {
        const u = new URL(url);
        calls.push(Object.fromEntries(u.searchParams));
        const start = Number(u.searchParams.get('continuation-token') || 0);
        const next = start + 1000;
        return Promise.resolve(new Response(
          listing(all.slice(start, next), { truncated: next < TOTAL, nextToken: next < TOTAL ? next : null }),
          { status: 200 }));
      },
    };
    const objects = await listAll(client, { endpoint: 'https://s3.example.com', bucket: 'b', prefix: 'shows/' });
    assert.equal(objects.length, TOTAL);
    assert.equal(calls.length, 3);
    assert.equal(calls[0]['list-type'], '2');
    assert.equal(calls[0]['max-keys'], '1000');
    assert.equal(calls[0].prefix, 'shows/');
    assert.equal(calls[0]['continuation-token'], undefined);
    assert.deepEqual([calls[1]['continuation-token'], calls[2]['continuation-token']], ['1000', '2000']);
  });

  test('surfaces an upstream error rather than an empty list', async () => {
    const client = { fetch: () => Promise.resolve(new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 })) };
    await assert.rejects(
      listAll(client, { endpoint: 'https://s3.example.com', bucket: 'b', prefix: 'shows/' }),
      /403.*AccessDenied/s);
    });

  test('terminates when truncated but no token is returned', async () => {
    const client = { fetch: () => Promise.resolve(new Response(
      listing(['shows/a/x.jpg'], { truncated: true }), { status: 200 })) };
    const objects = await listAll(client, { endpoint: 'https://e.com', bucket: 'b', prefix: 'shows/' });
    assert.equal(objects.length, 1);
  });
});

describe('handleGallery', () => {
  const FULL = { S3_ENDPOINT: 'https://s3.example.com', S3_BUCKET: 'b',
    S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's', S3_PREFIX: 'shows/' };
  let realFetch, realCaches;

  before(() => {
    realFetch = globalThis.fetch;
    realCaches = globalThis.caches;
  });
  after(() => {
    globalThis.fetch = realFetch;
    globalThis.caches = realCaches;
  });

  const call = async (env, fetchImpl) => {
    const store = new Map();
    globalThis.caches = { default: {
      match: r => Promise.resolve(store.get(r.url)?.clone()),
      put: (r, res) => { store.set(r.url, res.clone()); return Promise.resolve(); },
    } };
    if (fetchImpl) globalThis.fetch = fetchImpl;
    const res = await handleGallery({
      request: new Request('https://pivot-collective.com/api/gallery'),
      env, waitUntil: p => p,
    });
    return { status: res.status, cc: res.headers.get('cache-control'), body: await res.json() };
  };

  test('no configuration at all is an empty gallery, not cached', async () => {
    const r = await call({});
    assert.equal(r.status, 200);
    assert.equal(r.body.photoCount, 0);
    assert.deepEqual(r.body.shows, []);
    assert.equal(r.cc, 'no-store');
  });

  test('partial configuration names every absent key and is not cached', async () => {
    const r = await call({ S3_ENDPOINT: FULL.S3_ENDPOINT });
    assert.equal(r.status, 500);
    assert.equal(r.body.error,
      'gallery is not configured: missing S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY');
    assert.equal(r.cc, 'no-store');
  });

  test('a single missing key is named precisely', async () => {
    const r = await call({ ...FULL, S3_SECRET_ACCESS_KEY: '' });
    assert.equal(r.body.error, 'gallery is not configured: missing S3_SECRET_ACCESS_KEY');
  });

  test('rejected credentials return 502 with a short TTL', async () => {
    const r = await call(FULL, () => Promise.resolve(
      new Response('<Error><Code>SignatureDoesNotMatch</Code></Error>', { status: 403 })));
    assert.equal(r.status, 502);
    assert.match(r.body.error, /403/);
    assert.equal(r.cc, 'public, max-age=15');
  });

  test('network failure returns 502', async () => {
    const r = await call(FULL, () => Promise.reject(new Error('connection refused')));
    assert.equal(r.status, 502);
    assert.equal(r.body.error, 'connection refused');
  });

  test('empty bucket is a valid, empty gallery', async () => {
    const r = await call(FULL, () => Promise.resolve(new Response(listing([]), { status: 200 })));
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.shows, []);
    assert.equal(r.body.photoCount, 0);
  });

  test('falls back to endpoint/bucket when PUBLIC_BASE_URL is unset', async () => {
    const r = await call(FULL, () => Promise.resolve(
      new Response(listing(['shows/2026-03-jam/a.jpg']), { status: 200 })));
    assert.equal(r.body.shows[0].photos[0].url, 'https://s3.example.com/b/shows/2026-03-jam/a.jpg');
  });

  test('PUBLIC_BASE_URL wins and its trailing slash is trimmed', async () => {
    const r = await call({ ...FULL, PUBLIC_BASE_URL: 'https://photos.pivot-collective.com/' },
      () => Promise.resolve(new Response(listing(['shows/2026-03-jam/a.jpg']), { status: 200 })));
    assert.equal(r.body.shows[0].photos[0].url, 'https://photos.pivot-collective.com/shows/2026-03-jam/a.jpg');
    assert.equal(r.cc, 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  });

  test('honours a custom prefix', async () => {
    const r = await call({ ...FULL, S3_PREFIX: 'gallery/' },
      () => Promise.resolve(new Response(listing(['gallery/night-one/a.jpg']), { status: 200 })));
    assert.equal(r.body.shows[0].slug, 'night-one');
    assert.equal(r.body.shows[0].title, 'Night One');
  });
});
