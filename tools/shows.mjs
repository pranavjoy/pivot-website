/**
 * Writes every generated page, plus public/sitemap.xml:
 *   /shows/<name>  one page per past show (content/shows.json)
 *   /shows         the list of them
 *   /open-mic, /improv-jam  the recurring shows (content/pages.json)
 * A show gets a page when its entry in public/shows.json has a "page" and
 * content/shows.json has the text and photos under that name.
 * Run `npm run shows`. A test fails if you forget. See AGENTS.md.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const SITE = 'https://pivot-collective.com';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const date = (d, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', ...o }).format(new Date(d));
const DAY = { day: 'numeric', month: 'long', year: 'numeric' };
const STREET = { 'The Tunnel & Co.': 'Bilderdijkstraat 186', 'Boom Chicago': 'Rozengracht 117' };
const ORG = { '@type': 'Organization', '@id': SITE + '/#pivot', name: 'Pivot Collective', url: SITE + '/' };

/** Width and height from the JPEG itself, so the page doesn't jump while loading. */
export function jpegSize(file) {
  const b = readFileSync(new URL('public/' + file, root));
  for (let i = 2; i < b.length;) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error(`no size in ${file}`);
}
const img = (file, alt, lazy) => {
  const [w, h] = jpegSize(file);
  return `<img src="/${esc(file)}" width="${w}" height="${h}" alt="${esc(alt)}"${lazy ? ' loading="lazy"' : ''}>`;
};

/** Styles, menu and WhatsApp link come from the home page, so they stay the same. */
function shell() {
  const s = read('public/index.html');
  const between = (a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)) + b.length);
  return {
    head: between('<style>', '</style>').replaceAll('url(fonts/', 'url(/fonts/'),
    logo: s.match(/<symbol id="f-logo"[\s\S]*?<\/symbol>/)[0],
    nav: between('<style>\n.nav{', '</header>').replaceAll('<a class="logo" href="#top" aria-label="Pivot, back to top"', '<a class="logo" href="/" aria-label="Pivot, home"').replaceAll('<a href="#', '<a href="/#'),
    foot: s.match(/footer\{[\s\S]*?footer \.logo\{.*?\}/)[0],
    wa: s.match(/https:\/\/chat\.whatsapp\.com\/[^"]+/)[0],
  };
}

const CSS = `.past{background:var(--paper) repeating-linear-gradient(transparent 0 46px,#f75ca6 46px 48px);padding-block:28px var(--gap)}
.back{display:inline-block;padding:12px 0;font-weight:700}
.past .cols{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:clamp(32px,6vw,88px);align-items:center;margin-top:20px}
.poster{rotate:-2deg;border:9px solid var(--white);box-shadow:0 0 0 3px var(--ink),12px 14px 0 3px var(--ink);background:var(--ink);max-width:420px;margin-inline:auto}
.poster img{width:100%;height:auto}
.past h1{font:italic 900 clamp(2.4rem,6vw,4.8rem)/.95 Lato,sans-serif;text-wrap:balance;overflow-wrap:break-word;margin-bottom:.4em}
.past .about{font-size:1.2rem;max-width:32em}.past .about+.about{margin-top:.8em}
.past dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 18px;margin-top:26px;font-size:1.1rem}
.past dt{font-weight:700}.past dd{margin:0}
.none{margin-top:26px;max-width:32em}
.go{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}
.pix{background:var(--ink);color:var(--white);padding-block:clamp(48px,7vw,88px)}
.pix ul{list-style:none;padding:0;margin-top:32px;columns:2;column-gap:22px}
.pix li{break-inside:avoid;margin-bottom:22px;border:7px solid var(--white)}
.pix img{width:100%;height:auto}
.pix p{margin-top:10px}
.next{padding-block:clamp(56px,8vw,100px)}
.near{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:56px;padding-top:24px;border-top:3px solid var(--ink)}
.near a{display:grid;gap:2px;padding:10px 0;text-decoration:none}.near a:hover b{text-decoration:underline;text-underline-offset:4px}
.near b{font:italic 900 1.35rem/1.15 Lato,sans-serif}.near a:last-child{text-align:right}
.qa{background:var(--cream);padding-block:clamp(48px,7vw,88px)}
.qa .in>div{max-width:42em;margin-top:28px}.qa h3{margin-top:1.4em}.qa p{margin-top:.4em}
.list{list-style:none;padding:0;margin-top:36px;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr));gap:36px 24px}
.list a{display:block;text-decoration:none}.list a:hover b{text-decoration:underline;text-underline-offset:4px}
.list img{width:100%;height:auto;aspect-ratio:3/4;object-fit:cover;object-position:top;border:6px solid var(--white);margin-bottom:12px}
.list b{display:block;font:italic 900 1.25rem/1.15 Lato,sans-serif}.list span{display:block}`;

function page({ title, desc, path, image, ld, script = '', main }, x) {
  const url = SITE + path;
  return `<!DOCTYPE html>
<!-- Written by tools/shows.mjs. Edit the files in content/, then run: npm run shows -->
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Pivot Collective">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/${esc(image)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.png" type="image/png" sizes="192x192">
<link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#FFC217">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': ld }).replaceAll('<', '\\u003c')}</script>
${x.head}
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${x.logo}</defs></svg>
${x.nav}
<style>
${CSS}
${x.foot}
@media (max-width:760px){
  .past .cols{grid-template-columns:1fr;gap:44px}.poster{max-width:80%}
  .pix ul{columns:1}.go .btn{width:100%}.list{grid-template-columns:1fr 1fr;gap:28px 16px}
}
</style>
<main>
${main}
</main>
<footer class="dark"><div class="in">
  <a href="/">Back to Pivot</a>
  <a href="/open-mic">Open mic</a>
  <a href="/improv-jam">Improv jam</a>
  <a href="/shows">Past shows</a>
  <a href="https://www.instagram.com/pivot_comedy/">Instagram</a>
  <a href="${esc(x.wa)}">WhatsApp</a>
  <a href="/privacy">Privacy</a>
</div></footer>
${script}</body>
</html>
`;
}
const crumbs = (...steps) => ({ '@type': 'BreadcrumbList', itemListElement: [['Pivot Collective', '/'], ...steps]
  .map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) });
const photoSection = (h2, photos, note) => !photos.length ? '' : `<section class="pix dark"><div class="in">
  <h2>${h2}</h2>
  <ul>${photos.map(([f, alt], i) => `<li>${img(f, alt, i > 1)}</li>`).join('\n    ')}</ul>
  ${note ? `<p>${note}</p>` : ''}
</div></section>
`;
const photosOf = c => (c.photos || []).map(([f, alt]) => ['img/shows/' + f, alt]);
const link = (url, text) => url ? `<a href="${esc(url)}">${esc(text)}</a>` : esc(text);
// With a website: "Photos: Name (@handle)." Without one: "Photos: @handle."
const creditOf = c => c.credit && `Photos: ${c.creditSite
  ? `${link(c.creditSite, c.creditName)} (${link(c.creditUrl, c.credit)})`
  : link(c.creditUrl, c.credit)}.`;
const joinButtons = (x, extra = '') => `<div class="go"><a class="btn" href="/#shows">See upcoming shows</a><a class="btn light" href="${esc(x.wa)}">Join the community</a>${extra}</div>`;

function showPage(s, c, { newer, older }, x) {
  const path = '/shows/' + s.page, photos = photosOf(c), insta = c.instagram?.[0];
  const facts = Object.entries({ When: date(s.start, { weekday: 'long', ...DAY }), Where: [s.venue, s.city].filter(Boolean).join(', '), ...c.facts });
  const near = (o, label) => o ? `<a href="/shows/${o.page}"><span>${label}</span><b>${esc(o.title)}</b><span>${date(o.start, { day: 'numeric', month: 'long' })}</span></a>` : '<span></span>';
  const event = {
    '@type': 'ComedyEvent', name: s.title, description: c.about.join(' '), startDate: s.start, endDate: s.end, inLanguage: 'en',
    eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    url: SITE + path, image: [s.poster, ...photos.map(p => p[0])].map(f => SITE + '/' + f),
    location: { '@type': 'Place', name: s.venue, address: { '@type': 'PostalAddress', streetAddress: STREET[s.venue], addressLocality: s.city, addressCountry: 'NL' } },
    organizer: ORG,
  };
  return page({
    title: c.title || `${s.title}, ${date(s.start, DAY)} at ${s.venue} | Pivot`,
    desc: c.description || `${date(s.start, DAY)}, ${[s.venue, s.city].filter(Boolean).join(', ')}. ${c.about[0]}`,
    path, image: photos[0]?.[0] || s.poster,
    ld: [event, crumbs(['Past shows', '/shows'], [s.title, path])],
    main: `<section class="past"><div class="in">
  <a class="back" href="/shows">All past shows</a>
  <div class="cols">
    <div class="poster">${img(s.poster, `Poster for ${s.title}`)}</div>
    <div>
      <h1>${esc(s.title)}</h1>
      ${c.about.map(p => `<p class="about">${esc(p)}</p>`).join('\n      ')}
      <dl>${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${photos.length ? '' : `<p class="none">No photos from this one yet.${insta ? ` <a href="${esc(insta)}">See the post on Instagram</a>.` : ''}</p>`}
    </div>
  </div>
</div></section>
${photoSection('What you missed', photos, [creditOf(c), insta && `<a href="${esc(insta)}">See more on Instagram</a>.`].filter(Boolean).join(' '))}<section class="next"><div class="in">
  <h2>Don’t miss the next one</h2>
  ${joinButtons(x, c.apply ? `<a class="btn light" href="/apply?show=${esc(c.apply)}">Apply to perform</a>` : '')}
  <nav class="near" aria-label="More past shows">${near(older, 'Before this')}${near(newer, 'After this')}</nav>
</div></section>`,
  }, x);
}

const showList = shows => `<ul class="list">${shows.map((s, i) => `<li><a href="/shows/${s.page}">${img(s.poster, '', i > 3)}<b>${esc(s.title)}</b><span>${date(s.start, DAY)}</span><span>${esc([s.venue, s.city].filter(Boolean).join(', '))}</span></a></li>`).join('\n  ')}</ul>`;

function listPage(shows, x) {
  return page({
    title: 'Past comedy shows in Amsterdam: photos and line-ups | Pivot',
    desc: 'Improv, stand-up, open mics and jams that Pivot already put on in Amsterdam and Utrecht, with photos and line-ups.',
    path: '/shows', image: 'og-image.png', ld: [crumbs(['Past shows', '/shows'])],
    main: `<section class="past"><div class="in">
  <a class="back" href="/#shows">Upcoming shows</a>
  <h1>Past shows</h1>
  <p class="about">Improv, stand-up, open mics and jams we already put on, in Amsterdam and Utrecht.</p>
  ${showList(shows)}
</div></section>
<section class="next"><div class="in">
  <h2>Don’t miss the next one</h2>
  ${joinButtons(x)}
</div></section>`,
  }, x);
}

// Fills in the next date from /api/shows, so these pages never show an old one.
const NEXT = `<script>
{
const p = document.getElementById('next');
fetch('/api/shows').then(r => r.json()).then(({ shows }) => {
  const s = shows.filter(s => new RegExp(p.dataset.match, 'i').test(s.title) && (Date.parse(s.end) || Date.parse(s.start) + 108e5) > Date.now())
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  if (!s) return;
  const when = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'long', ...(s.start.includes('T') ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(new Date(s.start));
  p.textContent = when + (s.venue ? ', ' + s.venue : '');
  if (!/^https?:/.test(s.url || '')) return;
  const a = document.getElementById('tickets');
  a.href = s.url; a.textContent = s.free ? 'Get a free ticket' : 'Get tickets';
}).catch(() => {});
}
</script>
`;
function recurringPage(name, c, shows, x) {
  const path = '/' + name, before = shows.filter(s => c.past.includes(s.page));
  const photos = photosOf(c);
  return page({
    title: c.title, desc: c.description, path, image: photos[0]?.[0] || c.image, script: NEXT,
    ld: [crumbs([c.short, path])],
    main: `<section class="past"><div class="in">
  <a class="back" href="/#shows">Upcoming shows</a>
  <div class="cols">
    <div class="poster">${img(c.image, c.imageAlt)}</div>
    <div>
      <h1>${esc(c.h1)}</h1>
      ${c.about.map(p => `<p class="about">${esc(p)}</p>`).join('\n      ')}
      <dl><dt>How often</dt><dd>${esc(c.often)}</dd><dt>Next one</dt><dd id="next" data-match="${esc(c.match)}">The date goes to the WhatsApp community first</dd><dt>Where</dt><dd>${esc(c.where)}</dd><dt>Language</dt><dd>English</dd></dl>
      <div class="go"><a class="btn" id="tickets" href="/#shows">See upcoming shows</a><a class="btn light" href="/apply?show=${esc(c.apply)}">Apply to perform</a></div>
    </div>
  </div>
</div></section>
${photoSection('What it looks like', photos, creditOf(c))}<section class="qa"><div class="in">
  <h2>Good to know</h2>
  <div>${c.questions.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('\n  ')}</div>
</div></section>
<section class="next"><div class="in">
  <h2>${esc(c.beforeTitle)}</h2>
  ${showList(before)}
  <div class="go"><a class="btn light" href="${esc(x.wa)}">Join the community</a><a class="btn light" href="/shows">All past shows</a></div>
</div></section>`,
  }, x);
}

/** Everything this tool writes: { 'public/…': contents }. */
export function build() {
  const content = JSON.parse(read('content/shows.json')), pages = JSON.parse(read('content/pages.json'));
  const shows = JSON.parse(read('public/shows.json')).shows.filter(s => s.page)
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const x = shell(), out = {};
  shows.forEach((s, i) => {
    if (!/^[a-z0-9-]+$/.test(s.page)) throw new Error(`"${s.page}": use small letters, digits and dashes`);
    if (out[`public/shows/${s.page}.html`]) throw new Error(`"${s.page}" is used twice`);
    if (!content[s.page]) throw new Error(`content/shows.json has nothing for "${s.page}"`);
    out[`public/shows/${s.page}.html`] = showPage(s, content[s.page], { newer: shows[i - 1], older: shows[i + 1] }, x);
  });
  out['public/shows.html'] = listPage(shows, x);
  for (const [name, c] of Object.entries(pages)) out[`public/${name}.html`] = recurringPage(name, c, shows, x);
  const paths = ['/', ...Object.keys(pages).map(n => '/' + n), '/shows', '/apply', '/privacy', ...shows.map(s => '/shows/' + s.page)];
  out['public/sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map(p => `  <url><loc>${SITE}${p}</loc></url>`).join('\n')}
</urlset>
`;
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const s of JSON.parse(read('public/shows.json')).shows) {
    if (s.page && Date.parse(s.start) > Date.now()) throw new Error(`${s.title} hasn't happened yet, so it can't have a page`);
  }
  const out = build(), dir = new URL('public/shows/', root);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) rmSync(new URL(f, dir));
  for (const [f, text] of Object.entries(out)) writeFileSync(new URL(f, root), text);
  console.log(`${Object.keys(out).length - 1} pages`);
}
