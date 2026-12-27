/**
 * Writes one page per past show into public/shows/, plus public/sitemap.xml.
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

function render(s, c, { newer, older }, x) {
  const day = date(s.start, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const url = `${SITE}/shows/${s.page}`;
  const photos = (c.photos || []).map(([f, alt]) => ['img/shows/' + f, alt]);
  const place = [s.venue, s.city].filter(Boolean).join(', ');
  const facts = Object.entries({ When: day, Where: place, ...c.facts });
  const insta = c.instagram?.[0];
  const near = (o, label) => o ? `<a href="/shows/${o.page}"><span>${label}</span><b>${esc(o.title)}</b><span>${date(o.start, { day: 'numeric', month: 'long' })}</span></a>` : '<span></span>';
  const credit = c.credit && `Photos: ${c.creditUrl ? `<a href="${esc(c.creditUrl)}">${esc(c.credit)}</a>` : esc(c.credit)}.`;
  return `<!DOCTYPE html>
<!-- Written by tools/shows.mjs. Edit content/shows.json, then run: npm run shows -->
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(s.title)}, ${date(s.start, { day: 'numeric', month: 'long', year: 'numeric' })} | Pivot Collective</title>
<meta name="description" content="${esc(c.about[0])}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(s.title)}">
<meta property="og:description" content="${esc(c.about[0])}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/${esc(photos[0]?.[0] || s.poster)}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#FFC217">
${x.head}
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${x.logo}</defs></svg>
${x.nav}
<style>
.past{background:var(--paper) repeating-linear-gradient(transparent 0 46px,#f75ca6 46px 48px);padding-block:28px var(--gap)}
.back{display:inline-block;padding:12px 0;font-weight:700}
.past .cols{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:clamp(32px,6vw,88px);align-items:center;margin-top:20px}
.poster{rotate:-2deg;border:9px solid var(--white);box-shadow:0 0 0 3px var(--ink),12px 14px 0 3px var(--ink);background:var(--ink);max-width:420px;margin-inline:auto}
.poster img{width:100%;height:auto}
.past h1{font:italic 900 clamp(2.4rem,6vw,4.8rem)/.95 Lato,sans-serif;text-wrap:balance;overflow-wrap:break-word;margin-bottom:.4em}
.past .about{font-size:1.2rem;max-width:32em}.past .about+.about{margin-top:.8em}
.past dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 18px;margin-top:26px;font-size:1.1rem}
.past dt{font-weight:700}.past dd{margin:0}
.none{margin-top:26px;max-width:32em}
.pix{background:var(--ink);color:var(--white);padding-block:clamp(48px,7vw,88px)}
.pix ul{list-style:none;padding:0;margin-top:32px;columns:2;column-gap:22px}
.pix li{break-inside:avoid;margin-bottom:22px;border:7px solid var(--white)}
.pix img{width:100%;height:auto}
.pix p{margin-top:10px}
.next{padding-block:clamp(56px,8vw,100px)}
.next .go{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}
.near{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:56px;padding-top:24px;border-top:3px solid var(--ink)}
.near a{display:grid;gap:2px;padding:10px 0;text-decoration:none}.near a:hover b{text-decoration:underline;text-underline-offset:4px}
.near b{font:italic 900 1.35rem/1.15 Lato,sans-serif}.near a:last-child{text-align:right}
${x.foot}
@media (max-width:760px){
  .past .cols{grid-template-columns:1fr;gap:44px}.poster{max-width:80%}
  .pix ul{columns:1}.next .btn{width:100%}
}
</style>
<main>
<section class="past"><div class="in">
  <a class="back" href="/#missed">All past shows</a>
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
${photos.length ? `<section class="pix dark"><div class="in">
  <h2>What you missed</h2>
  <ul>${photos.map(([f, alt], i) => `<li>${img(f, alt, i > 1)}</li>`).join('\n    ')}</ul>
  <p>${[credit, insta && `<a href="${esc(insta)}">See more on Instagram</a>.`].filter(Boolean).join(' ')}</p>
</div></section>
` : ''}<section class="next"><div class="in">
  <h2>Don’t miss the next one</h2>
  <div class="go"><a class="btn" href="/#shows">See upcoming shows</a><a class="btn light" href="${esc(x.wa)}">Join the WhatsApp group</a>${c.apply ? `<a class="btn light" href="/apply?show=${esc(c.apply)}">Apply to perform</a>` : ''}</div>
  <nav class="near" aria-label="More past shows">${near(older, 'Before this')}${near(newer, 'After this')}</nav>
</div></section>
</main>
<footer class="dark"><div class="in">
  <a href="/">Back to Pivot</a>
  <a href="https://www.instagram.com/pivot_comedy/">Instagram</a>
  <a href="${esc(x.wa)}">WhatsApp</a>
  <a href="/privacy">Privacy</a>
</div></footer>
</body>
</html>
`;
}

/** Everything this tool writes: { 'public/…': contents }. */
export function build() {
  const content = JSON.parse(read('content/shows.json'));
  const shows = JSON.parse(read('public/shows.json')).shows.filter(s => s.page)
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const x = shell(), out = {};
  shows.forEach((s, i) => {
    if (!/^[a-z0-9-]+$/.test(s.page)) throw new Error(`"${s.page}": use small letters, digits and dashes`);
    if (out[`public/shows/${s.page}.html`]) throw new Error(`"${s.page}" is used twice`);
    if (!content[s.page]) throw new Error(`content/shows.json has nothing for "${s.page}"`);
    out[`public/shows/${s.page}.html`] = render(s, content[s.page], { newer: shows[i - 1], older: shows[i + 1] }, x);
  });
  const paths = ['/', '/gallery', '/apply', '/privacy', ...shows.map(s => '/shows/' + s.page)];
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
  console.log(`${Object.keys(out).length - 1} show pages`);
}
