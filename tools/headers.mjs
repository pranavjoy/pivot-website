/**
 * Writes public/_headers. Inline scripts are allowed by hash, so run
 * `npm run headers` after changing any <script>. A test fails if you forget.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const pub = new URL('../public/', import.meta.url);
const TURNSTILE = 'https://challenges.cloudflare.com';

export function build() {
  const hashes = new Set();
  for (const f of readdirSync(pub).filter(f => f.endsWith('.html')).sort()) {
    const html = readFileSync(new URL(f, pub), 'utf8');
    for (const [, attrs, code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (!/\bsrc=|ld\+json/.test(attrs)) hashes.add(`'sha256-${createHash('sha256').update(code).digest('base64')}'`);   // data blocks don't run
    }
  }
  const csp = [
    "default-src 'none'",
    `script-src 'self' ${TURNSTILE} ${[...hashes].join(' ')}`,
    "style-src 'self' 'unsafe-inline'",          // the pages use style attributes
    "img-src 'self' data: https:",               // Eventbrite and gallery photos
    "font-src 'self'",
    "connect-src 'self'",
    `frame-src ${TURNSTILE}`,
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
  return `# Written by tools/headers.mjs. Don't edit by hand.
/*
  Content-Security-Policy: ${csp}
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Cross-Origin-Opener-Policy: same-origin
`;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(new URL('_headers', pub), build());
