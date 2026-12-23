/**
 * GET /api/shows — upcoming shows from Eventbrite, plus the hand-written list
 * in public/shows.json (shows sold elsewhere, posters, past shows).
 *
 * A hand-written entry with an `eventbriteId` is laid over the Eventbrite event
 * with that id, which is how an Eventbrite show gets its poster. The page
 * decides what is upcoming and what is past, so a cached answer never shows a
 * finished gig as on sale.
 */
const API = 'https://www.eventbriteapi.com/v3';

const json = (body, cacheControl) => new Response(JSON.stringify(body), {
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cacheControl },
});

export function fromEventbrite(e) {
  const t = e.ticket_availability;
  return {
    eventbriteId: String(e.id),
    title: e.name?.text?.trim() || 'Pivot show',
    start: e.start?.utc,
    end: e.end?.utc,
    venue: e.venue?.name || '',
    city: e.venue?.address?.city || '',
    blurb: e.summary || '',
    url: e.url,
    poster: e.logo?.original?.url || e.logo?.url || '',
    soldOut: Boolean(t?.is_sold_out),
    free: Boolean(e.is_free),
  };
}

export function mergeShows(events, manual) {
  const byId = new Map(events.map(e => [e.eventbriteId, e]));
  const rest = [];
  for (const m of manual) {
    const id = m.eventbriteId && String(m.eventbriteId);
    if (id && byId.has(id)) byId.set(id, { ...byId.get(id), ...m, eventbriteId: id });
    else rest.push(m);
  }
  return [...byId.values(), ...rest]
    .filter(s => s.title && !Number.isNaN(Date.parse(s.start)))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

async function get(path, token) {
  const res = await fetch(API + path, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Eventbrite answered ${res.status} for ${path.split('?')[0]}`);
  return res.json();
}

export async function listEventbrite(env) {
  let orgs = env.EVENTBRITE_ORG_ID ? [env.EVENTBRITE_ORG_ID] : null;
  orgs ??= (await get('/users/me/organizations/', env.EVENTBRITE_TOKEN)).organizations.map(o => o.id);
  const q = 'status=live&order_by=start_asc&page_size=50&expand=venue,logo,ticket_availability';
  const pages = await Promise.all(
    orgs.map(id => get(`/organizations/${encodeURIComponent(id)}/events/?${q}`, env.EVENTBRITE_TOKEN)));
  return pages.flatMap(p => p.events || [])
    .filter(e => e.listed !== false)          // private events stay private
    .filter(e => !env.EVENTBRITE_ORGANIZER_ID || String(e.organizer_id) === String(env.EVENTBRITE_ORGANIZER_ID))
    .map(fromEventbrite);
}

export async function handleShows({ request, env, waitUntil }) {
  const { origin } = new URL(request.url);
  const cache = caches.default;
  const key = new Request(origin + '/api/shows');
  const hit = await cache.match(key);
  if (hit) return hit;

  const file = await env.ASSETS.fetch(new Request(origin + '/shows.json'));
  const manual = file.ok ? (await file.json()).shows : [];

  let events = [], source = 'off';
  if (env.EVENTBRITE_TOKEN) {
    try {
      events = await listEventbrite(env);
      source = 'ok';
    } catch (err) {
      console.error(err);      // the hand-written shows still go out
      source = 'error';
    }
  }

  const res = json({ eventbrite: source, shows: mergeShows(events, manual) },
    source === 'error' ? 'public, max-age=30' : 'public, max-age=60, s-maxage=600');
  waitUntil(cache.put(key, res.clone()));
  return res;
}
