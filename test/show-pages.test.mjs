import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { build } from '../tools/shows.mjs';

const root = new URL('../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const content = JSON.parse(read('content/shows.json'));
const { shows } = JSON.parse(read('public/shows.json'));

test('show pages are up to date (if not: npm run shows)', () => {
  const out = build();
  for (const [f, text] of Object.entries(out)) assert.equal(read(f), text, f);
  const files = readdirSync(new URL('public/shows/', root)).map(f => 'public/shows/' + f).sort();
  assert.deepEqual(files, Object.keys(out).filter(f => f.startsWith('public/shows/')).sort());
});

test('every written-up show is linked from shows.json, and every photo exists and is described', () => {
  assert.deepEqual(Object.keys(content).sort(), shows.map(s => s.page).filter(Boolean).sort());
  for (const [name, c] of Object.entries(content)) for (const [file, alt] of c.photos || []) {
    assert.ok(existsSync(new URL('public/img/shows/' + file, root)), file);
    assert.ok(alt?.length > 10, `${name}: ${file} needs a description`);
  }
});

test('show pages carry no scripts, so the security policy needs no exceptions', () => {
  for (const [f, text] of Object.entries(build())) if (f.includes('/shows/')) assert.doesNotMatch(text.replace(/<script type="application\/ld\+json">/g, ''), /<script/i, f);
});

test('every page has its own title and description, one h1, valid structured data and working links', () => {
  const pages = readdirSync(new URL('public/', root), { recursive: true }).filter(f => f.endsWith('.html'));
  const paths = new Set(pages.map(f => '/' + f.replace(/(index)?\.html$/, '')));
  const seen = new Map();
  for (const f of pages) {
    const html = read('public/' + f);
    assert.equal(html.replace(/<script[\s\S]*?<\/script>/g, '').match(/<h1\b/g)?.length, 1, `${f}: h1`);
    for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(json);
    for (const [, path] of html.replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/<a\b[^>]*href="(\/[^"#?]*)/g)) assert.ok(paths.has(path), `${f}: ${path}`);
    if (/name="robots" content="noindex"/.test(html)) continue;
    for (const re of [/<title>(.*?)<\/title>/, /<meta name="description" content="(.*?)">/]) {
      const text = html.match(re)?.[1];
      assert.ok(text, `${f}: ${re}`);
      assert.ok(!seen.has(text), `${f} says the same as ${seen.get(text)}: ${text}`);
      seen.set(text, f);
    }
    const path = '/' + f.replace(/(index)?\.html$/, '');
    assert.ok(html.includes(`<link rel="canonical" href="https://pivot-collective.com${path}">`), `${f}: canonical`);
    assert.ok(read('public/sitemap.xml').includes(`<loc>https://pivot-collective.com${path}</loc>`), `${f}: sitemap`);
  }
});
