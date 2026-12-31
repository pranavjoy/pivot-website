import { AwsClient } from 'aws4fetch';

const IMAGE_RE = /\.(jpe?g|png|webp|avif|gif)$/i;
const MAX_PAGES = 25;            // 25k keys is far more than this gallery needs
const MAX_KEYS_PER_PAGE = 1000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const MINOR_WORDS = new Set(['a', 'an', 'and', 'at', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'vs', 'with']);

const REQUIRED = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];

/* ---------------------------------------------------------------- xml ----- */

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXml(s) {
  return s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(parseInt(e[1] === 'x' || e[1] === 'X' ? e.slice(2) : e.slice(1), e[1] === 'x' || e[1] === 'X' ? 16 : 10));
    return XML_ENTITIES[e] ?? m;
  });
}

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? decodeXml(m[1]) : '';
};

/**
 * ListObjectsV2 responses have a fixed, shallow shape, so a targeted extractor
 * beats pulling in an XML parser that would run on every cold start.
 */
export function parseListing(xml) {
  const objects = [];
  for (const [, block] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const key = tag(block, 'Key');
    if (!key) continue;
    objects.push({
      key,
      size: Number(tag(block, 'Size')) || 0,
      lastModified: tag(block, 'LastModified'),
    });
  }
  return {
    objects,
    truncated: tag(xml, 'IsTruncated') === 'true',
    nextToken: tag(xml, 'NextContinuationToken'),
  };
}

/* --------------------------------------------------------------- titles --- */

export function titleFromSlug(slug) {
  // Leading YYYY-MM or YYYY-MM-DD is treated as the show date, not the name.
  const m = slug.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?[-_]?(.*)$/);
  let date = null, sortKey = null, rest = slug;
  if (m) {
    const [, y, mo, d, tail] = m;
    const month = Number(mo);
    if (month >= 1 && month <= 12) {
      date = d ? `${Number(d)} ${MONTHS[month - 1]} ${y}` : `${MONTHS[month - 1]} ${y}`;
      sortKey = `${y}-${mo}-${d ?? '01'}`;
      rest = tail;
    }
  }
  const words = rest.replace(/[-_]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const title = words
    .map((w, i) => (i > 0 && MINOR_WORDS.has(w.toLowerCase()))
      ? w.toLowerCase()
      : w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  return { title: title || slug, date, sortKey };
}

/* ------------------------------------------------------------- grouping --- */

const encodeKey = key => key.split('/').map(encodeURIComponent).join('/');

export function groupByShow(objects, { prefix, publicBase }) {
  const shows = new Map();

  for (const obj of objects) {
    if (!obj.size || !IMAGE_RE.test(obj.key)) continue;
    if (!obj.key.startsWith(prefix)) continue;

    const rel = obj.key.slice(prefix.length);
    const slash = rel.indexOf('/');
    if (slash < 1) continue;                       // loose file, not inside a show folder

    const slug = rel.slice(0, slash);
    const file = rel.slice(slash + 1);
    // `_`/`.` prefixes opt a folder or file out, so `shows/_originals/` is a
    // safe place to keep raws without them showing up as a show.
    if (slug.startsWith('_') || slug.startsWith('.')) continue;
    if (!file || file.startsWith('_') || file.startsWith('.')) continue;
    if (file.includes('/')) continue;              // no nested subfolders

    if (!shows.has(slug)) shows.set(slug, { slug, ...titleFromSlug(slug), photos: [] });
    shows.get(slug).photos.push({
      key: obj.key,
      url: `${publicBase}/${encodeKey(obj.key)}`,
      name: file.replace(IMAGE_RE, '').replace(/[-_]+/g, ' ').trim(),
      size: obj.size,
      lastModified: obj.lastModified,
    });
  }

  const list = [...shows.values()];
  for (const show of list) {
    show.photos.sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
    show.count = show.photos.length;
    show.cover = show.photos[0].url;
    // Fall back to upload time so undated folders still sort sensibly.
    show.sortKey ||= show.photos.reduce((max, p) => p.lastModified > max ? p.lastModified : max, '');
  }
  list.sort((a, b) => b.sortKey.localeCompare(a.sortKey) || a.slug.localeCompare(b.slug));
  return list;
}

/* ------------------------------------------------------------- fetching --- */

const json = (body, status, cacheControl) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': cacheControl,
  },
});

export async function listAll(client, { endpoint, bucket, prefix }) {
  const objects = [];
  let token = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(`${endpoint}/${bucket}`);
    url.searchParams.set('list-type', '2');
    url.searchParams.set('prefix', prefix);
    url.searchParams.set('max-keys', String(MAX_KEYS_PER_PAGE));
    if (token) url.searchParams.set('continuation-token', token);

    const res = await client.fetch(url.toString(), { method: 'GET' });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 400);
      throw new Error(`bucket listing failed (${res.status}): ${detail}`);
    }

    const { objects: page_, truncated, nextToken } = parseListing(await res.text());
    objects.push(...page_);
    if (!truncated || !nextToken) return objects;
    token = nextToken;
  }
  return objects;   // hit the page ceiling; serve what we have rather than erroring
}

export async function handleGallery({ request, env, waitUntil }) {
  const missing = REQUIRED.filter(k => !env[k]);
  // Not set up at all is a choice, not a fault: an empty gallery, so crawlers don't log a server error.
  if (missing.length === REQUIRED.length) {
    return json({ generatedAt: new Date().toISOString(), showCount: 0, photoCount: 0, shows: [] }, 200, 'no-store');
  }
  if (missing.length) {
    return json({ error: `gallery is not configured: missing ${missing.join(', ')}` }, 500, 'no-store');
  }

  const cache = caches.default;
  const cacheKey = new Request(new URL(request.url).origin + '/api/gallery', { method: 'GET' });
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const endpoint = env.S3_ENDPOINT.replace(/\/+$/, '');
  const bucket = env.S3_BUCKET;
  const prefix = env.S3_PREFIX ? env.S3_PREFIX.replace(/^\/+/, '') : 'shows/';
  const publicBase = (env.PUBLIC_BASE_URL || `${endpoint}/${bucket}`).replace(/\/+$/, '');

  const client = new AwsClient({
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    service: 's3',
    region: env.S3_REGION || 'auto',
  });

  let objects;
  try {
    objects = await listAll(client, { endpoint, bucket, prefix });
  } catch (err) {
    // Short TTL so a transient upstream blip doesn't get pinned at the edge.
    return json({ error: String(err.message || err) }, 502, 'public, max-age=15');
  }

  const shows = groupByShow(objects, { prefix, publicBase });
  const res = json(
    {
      generatedAt: new Date().toISOString(),
      showCount: shows.length,
      photoCount: shows.reduce((n, s) => n + s.count, 0),
      shows,
    },
    200,
    'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
  );

  waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}
