/**
 * Writes every generated page, plus public/sitemap.xml:
 *   /shows/<name>  one page per past show (content/shows.json)
 *   /shows         the list of them
 *   /open-mic, /improv-jam  the recurring shows (content/pages.json)
 *   /tickets       the next show, to sell tickets (content/tickets.json)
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
    face: name => s.match(new RegExp(`<symbol id="f-${name}"[\\s\\S]*?</symbol>`))[0],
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
  <a href="/tickets">Tickets</a>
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

const CROWD = ['laughcry', 'love', 'scream', 'groucho'];
const TICKETS_CSS = `.sale{background:var(--yellow);padding-block:clamp(32px,5vw,64px) clamp(64px,8vw,110px);overflow:clip}
.top{display:flex;justify-content:space-between;align-items:flex-end;gap:12px}
#soon{font-size:clamp(1.8rem,4vw,3rem);line-height:1;padding-bottom:18px}
.crowd{display:flex;gap:clamp(2px,1.2vw,16px);padding-right:clamp(0px,2vw,30px)}
.crowd svg{width:clamp(56px,8vw,96px);height:clamp(56px,8vw,96px);overflow:visible;margin-bottom:-16px}
.crowd svg:nth-child(even){translate:0 10px}
#on-sale{position:relative;scroll-margin-top:170px}
.tix{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr) clamp(220px,23vw,290px);min-height:clamp(380px,40vw,500px);background:var(--white);border:3px solid var(--ink);border-radius:10px}
.tix>img{width:auto;height:clamp(380px,40vw,500px);max-width:32vw;object-fit:cover;object-position:top;border-right:3px solid var(--ink);border-radius:6px 0 0 6px;background:var(--paper)}
.tix .info{padding:clamp(20px,2.6vw,34px);align-self:center}
.tix h1{font:italic 900 clamp(2.5rem,5.6vw,5rem)/.92 Lato,sans-serif;text-wrap:balance}
.tix .blurb{font-size:1.2rem;margin-top:12px;max-width:30em}
.tix dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 16px;margin-top:16px}
.tix dt{font-weight:700}.tix dd{margin:0}
.stub{position:relative;display:grid;align-content:center;justify-items:center;text-align:center;gap:4px;padding:24px 20px;background:var(--lime);border-left:3px dashed var(--ink);border-radius:0 6px 6px 0}
.stub{line-height:1}.stub .num{font:italic 900 clamp(5rem,9vw,7.5rem)/.85 Lato,sans-serif}.stub .wd{font-weight:700;font-size:1.25rem}
.stub .btn{width:100%;margin-top:12px;padding-inline:.6em}
/* The bites out of the ticket, where the stub tears off. */
.stub::before,.stub::after{content:"";position:absolute;left:-16px;width:29px;height:29px;border:3px solid var(--ink);border-radius:50%;background:var(--yellow)}
.stub::before{top:-17px;clip-path:inset(14px 0 0)}
.stub::after{bottom:-17px;clip-path:inset(0 0 14px)}
.sale .msg{min-height:clamp(380px,40vw,500px);font-size:1.25rem;background:var(--white);border:3px solid var(--ink);border-radius:10px;padding:28px}
.sale .msg h1{font:italic 900 clamp(2.5rem,5.6vw,5rem)/.95 Lato,sans-serif;margin-bottom:.3em}
.proof{background:var(--ink);color:var(--white);padding-block:clamp(56px,8vw,100px)}
.proof p{font-size:1.25rem;margin-top:14px;max-width:34em;text-wrap:balance}
.proof ul{list-style:none;padding:0;margin-top:36px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}
.proof li{position:relative;border:7px solid var(--white)}
.proof li:nth-child(odd){rotate:-1deg}.proof li:nth-child(even){rotate:1deg}
.proof img{width:100%;height:clamp(210px,25vw,330px);object-fit:cover}
.proof span{position:absolute;left:-10px;bottom:12px;background:var(--yellow);color:var(--ink);font-size:1.5rem;padding:5px 12px 6px;rotate:-2deg}
.later{list-style:none;padding:0;margin-top:30px;border-top:3px solid var(--ink)}
.later li{display:flex;flex-wrap:wrap;align-items:center;gap:6px 28px;padding:16px 0;border-bottom:3px solid var(--ink)}
.later b{font:italic 900 1.5rem/1.1 Lato,sans-serif}.later span{flex:1 1 14em}.later a{font-weight:700;padding:10px 0}
.bar{display:none}
@media (max-width:900px){
  .tix{grid-template-columns:minmax(0,1fr) minmax(0,1.5fr);min-height:0}
  .tix>img{width:100%;height:100%;max-width:none;object-fit:contain;object-position:center;background:var(--ink);border-radius:6px 0 0}
  .tix .info{padding:16px;align-self:center}.tix h1{font-size:clamp(2rem,8.6vw,3.6rem)}.tix .blurb{font-size:1rem;margin-top:8px}.tix dl{margin-top:10px;gap:2px 10px;font-size:1rem}
  .stub{grid-column:1/-1;display:flex;flex-wrap:wrap;justify-content:flex-start;align-items:baseline;gap:0 .35em;padding:18px 16px 16px;border-left:0;border-top:3px dashed var(--ink);border-radius:0 0 6px 6px}
  .stub .num,.stub .wd{font:italic 900 1.55rem/1 Lato,sans-serif}.stub .btn{margin-top:12px;min-height:58px;font-size:1.2rem}
  .stub::before,.stub::after{top:-16px;bottom:auto}
  .stub::before{left:-17px;clip-path:inset(0 0 0 14px)}
  .stub::after{left:auto;right:-17px;clip-path:inset(0 14px 0 0)}
  .crowd svg{margin-bottom:-12px}
}
@media (max-width:760px){
  .sale{padding-top:18px}
  #soon{white-space:nowrap;font-size:clamp(1.2rem,6vw,1.8rem);padding-bottom:12px}.crowd svg{width:clamp(30px,10vw,52px);height:clamp(30px,10vw,52px);margin-bottom:-9px}.crowd svg:last-child{display:none}
  .tix{grid-template-columns:minmax(0,2fr) minmax(0,3fr)}
  .tix>img{width:calc(100% - 16px);height:auto;margin:16px 0 0 16px;border:3px solid var(--ink);border-radius:0}
  .tix .info{display:contents}.tix .info>div{padding:16px 16px 0;align-self:center}.tix dl{grid-column:1/-1;margin:0;padding:16px}
  .proof ul{grid-template-columns:1fr;gap:24px}.proof img{height:56vw}
  .bar{display:block;position:fixed;inset:auto 0 0;z-index:50;padding:10px 14px calc(10px + env(safe-area-inset-bottom));background:var(--yellow);border-top:3px solid var(--ink);translate:0 110%;visibility:hidden;transition:translate .2s,visibility .2s}
  .bar.on{translate:0 0;visibility:visible}.bar .btn{width:100%}
  footer{padding-bottom:110px}
}`;

// Puts the next show from /api/shows on the ticket, and the ones after it further down.
const TICKETS = `<script>
{
const $ = id => document.getElementById(id), box = $('on-sale'), bar = $('bar');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (d, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', ...o }).format(new Date(d));
const STREET = ${JSON.stringify(STREET)};
const timed = s => String(s.start).includes('T');
const ends = s => Date.parse(s.end) || Date.parse(s.start) + (timed(s) ? 3 : 24) * 36e5;
const link = u => /^https?:\\/\\//.test(u || '') ? u : '';
const day = d => Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(d)));
const soon = s => {
  const n = Math.round((day(s.start) - day(Date.now())) / 864e5);
  return n < 1 ? 'Next show: today!' : n === 1 ? 'Next show: tomorrow!' : 'Next show: in ' + n + ' days';
};
const label = s => s.free ? 'Get a free ticket' : 'Get tickets';
const src = p => /^https?:/.test(p) ? p : '/' + p;
const when = s => fmt(s.start, { weekday: 'short', day: 'numeric', month: 'long' });
const buyable = s => link(s.url) && !s.soldOut;
// The address, linked to Google Maps in a new tab.
function where(s) {
  const text = [s.venue, STREET[s.venue], s.city].filter(Boolean).join(', ');
  return s.venue ? '<a href="' + esc('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(text)) + '" target="_blank" rel="noopener">' + esc(text) + '</a>' : esc(text);
}
function ticket(s) {
  const rows = [['Time', timed(s) && fmt(s.start, { hour: '2-digit', minute: '2-digit' })], ['Where', where(s)], ['With', esc(s.with)], ['Opening Act', esc(s.opener)]];
  return '<article class="tix">' + (s.poster ? '<img src="' + esc(src(s.poster)) + '" alt="Poster for ' + esc(s.title) + '">' : '<span></span>')
    + '<div class="info"><div><h1>' + esc(s.title) + '</h1>' + (s.blurb ? '<p class="blurb">' + esc(s.blurb) + '</p>' : '') + '</div>'
    + '<dl>' + rows.filter(r => r[1]).map(r => '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>').join('') + '</dl></div>'
    + '<div class="stub"><p class="wd">' + fmt(s.start, { weekday: 'long' }) + '</p><p class="num">' + fmt(s.start, { day: 'numeric' }) + '</p><p class="wd">' + fmt(s.start, { month: 'long' }) + '</p>'
    + (buyable(s) ? '<a class="btn" href="' + esc(s.url) + '" target="_blank" rel="noopener">' + label(s) + '</a>'
      : '<span class="btn light">' + (s.soldOut ? 'Sold out' : 'Not on sale yet') + '</span>') + '</div></article>';
}
// Tells search engines which show is on the ticket. Same shape as on the home page.
function describe(s) {
  const ld = document.createElement('script'); ld.type = 'application/ld+json';
  ld.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'ComedyEvent', name: s.title, startDate: s.start, endDate: s.end || undefined, description: s.blurb || undefined, inLanguage: 'en',
    eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    url: '${SITE}/tickets', image: s.poster ? [new URL(src(s.poster), location.href).href] : undefined,
    location: s.venue ? { '@type': 'Place', name: s.venue, address: { '@type': 'PostalAddress', streetAddress: STREET[s.venue], addressLocality: s.city || undefined, addressCountry: 'NL' } } : undefined,
    performer: s.with || s.opener ? [s.with, s.opener].filter(Boolean).map(name => ({ '@type': 'PerformingGroup', name })) : undefined,
    organizer: ${JSON.stringify(ORG)}, isAccessibleForFree: s.free || undefined,
    offers: link(s.url) ? { '@type': 'Offer', url: s.url, availability: 'https://schema.org/' + (s.soldOut ? 'SoldOut' : 'InStock'), ...(s.free ? { price: 0, priceCurrency: 'EUR' } : {}) } : undefined });
  document.head.append(ld);
}
const load = u => fetch(u).then(r => { if (!r.ok) throw r.status; return r.json(); });
load('/api/shows').catch(() => load('/shows.json')).then(({ shows }) => {
  const up = shows.filter(s => ends(s) > Date.now()).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  if (!up.length) return $('msg').textContent = 'Nothing on sale right now. New dates go to the WhatsApp community first.';
  const s = up.find(buyable) || up[0];     // the next one you can still get into
  $('soon').textContent = soon(s);
  box.innerHTML = ticket(s);
  describe(s);
  $('later').innerHTML = up.filter(o => o !== s).slice(0, 4).map(o => '<li><b>' + esc(o.title) + '</b><span>' + when(o) + (o.venue ? ', ' + esc(o.venue) : '') + '</span>'
    + (buyable(o) ? '<a href="' + esc(o.url) + '" target="_blank" rel="noopener">' + label(o) + '<span class="vh"> for ' + esc(o.title) + '</span></a>' : o.soldOut ? 'Sold out' : '') + '</li>').join('');
  $('later').hidden = $('up-next').hidden = !$('later').children.length;
  // On a phone, keep the button in reach once the ticket has scrolled away.
  if (!buyable(s)) return;
  const a = bar.firstElementChild;
  a.href = s.url; a.target = '_blank'; a.rel = 'noopener';
  a.textContent = label(s) + ' for ' + s.title;
  new IntersectionObserver(([e]) => bar.classList.toggle('on', !e.isIntersecting)).observe(box);
}).catch(() => {
  $('msg').innerHTML = 'The show didn’t load. Reload the page, or check <a href="https://www.instagram.com/pivot_comedy/">our Instagram</a> for dates.';
});
}
</script>
`;
function ticketsPage(c, x) {
  const html = page({
    title: c.title, desc: c.description, path: '/tickets', image: 'og-image.png', script: TICKETS,
    ld: [crumbs(['Tickets', '/tickets'])],
    main: `<style>
${TICKETS_CSS}
</style>
<section class="sale"><div class="in">
  <div class="top"><p class="hand" id="soon">Coming up</p>
  <div class="crowd" aria-hidden="true">${CROWD.map(f => `<svg><use href="#f-${f}"/></svg>`).join('')}</div></div>
  <div id="on-sale"><div class="msg"><h1>${esc(c.h1)}</h1><p id="msg">One second, getting the date…</p></div></div>
  <noscript><p>Turn on JavaScript to see the list, or find our shows on <a href="https://pivotjam.eventbrite.com">Eventbrite</a>.</p></noscript>
</div></section>
<section class="proof dark"><div class="in">
  <h2>${esc(c.photosTitle)}</h2>
  <p>${esc(c.photosNote)}</p>
  <ul>${c.photos.map(([f, alt, name]) => `<li>${img(f, alt, true)}<span class="hand">${esc(name)}</span></li>`).join('\n    ')}</ul>
</div></section>
<section class="qa"><div class="in">
  <h2>Good to know</h2>
  <div>${c.questions.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('\n  ')}</div>
</div></section>
<section class="next"><div class="in">
  <h2>${esc(c.joinTitle)} <span id="up-next" hidden>${esc(c.laterTitle)}</span></h2>
  <ul class="later" id="later" hidden></ul>
  <p style="font-size:1.25rem;margin-top:14px">${esc(c.join)}</p>
  <div class="go"><a class="btn light" href="${esc(x.wa)}">Join the community</a></div>
</div></section>
<div class="bar" id="bar"><a class="btn" href="#on-sale">Get tickets</a></div>`,
  }, { ...x, logo: x.logo + CROWD.map(x.face).join('') });
  // The one button in the menu sells tickets here, instead of the community.
  return html.replace(/<a class="btn" href="[^"]*">Join the community<\/a>\n<\/div><\/header>/, '<a class="btn" href="#on-sale">Get tickets</a>\n</div></header>')
    // Links to other sites open in a new tab, so this page stays open.
    .replace(/<a (?=[^>]*href="https?:)(?![^>]*target=)/g, '<a target="_blank" rel="noopener" ');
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
  out['public/tickets.html'] = ticketsPage(JSON.parse(read('content/tickets.json')), x);
  const paths = ['/', '/tickets', ...Object.keys(pages).map(n => '/' + n), '/shows', '/apply', '/privacy', ...shows.map(s => '/shows/' + s.page)];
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
