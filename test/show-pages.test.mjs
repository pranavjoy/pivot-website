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
  assert.deepEqual(files, Object.keys(out).filter(f => f.endsWith('.html')).sort());
});

test('every written-up show is linked from shows.json, and every photo exists and is described', () => {
  assert.deepEqual(Object.keys(content).sort(), shows.map(s => s.page).filter(Boolean).sort());
  for (const [name, c] of Object.entries(content)) for (const [file, alt] of c.photos || []) {
    assert.ok(existsSync(new URL('public/img/shows/' + file, root)), file);
    assert.ok(alt?.length > 10, `${name}: ${file} needs a description`);
  }
});

test('show pages carry no scripts, so the security policy needs no exceptions', () => {
  for (const [f, text] of Object.entries(build())) assert.doesNotMatch(text, /<script/i, f);
});
