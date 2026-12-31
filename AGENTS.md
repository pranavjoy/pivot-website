# Pivot Collective — project notes

Static site (hand-written HTML/CSS/JS, no framework, no build step) deployed as a
**Cloudflare Worker with static assets**, plus three API routes: upcoming
shows, the contact form, and a photo gallery from an S3-compatible bucket.

This was originally a Pages project. It moved to Workers because Pages is
effectively legacy (new features land on Workers) and because the GitHub CI
integration runs `npx wrangler deploy`, which is the Workers command and errors
out against a Pages config.

## Layout

| Path                    | What it is                                                   |
| ----------------------- | ------------------------------------------------------------ |
| `public/`               | **Everything that gets deployed.** Nothing else is uploaded.  |
| `public/index.html`     | The whole home page: inline CSS, inline JS, inline SVG.       |
| `public/apply.html`     | `/apply`: performer applications for the recurring shows.     |
| `public/gallery.html`   | Served at `/gallery`. Fetches `/api/gallery` and renders it.  |
| `public/404.html`       | Custom not-found page, via `assets.not_found_handling`.       |
| `public/shows.json`     | Hand-written shows: sold outside Eventbrite, posters, past.   |
| `public/img/`           | Show posters and stage photos used on the home page.          |
| `public/shows/`         | One page per past show, written by `tools/shows.mjs`.         |
| `public/shows.html`, `open-mic.html`, `improv-jam.html` | Also written by `tools/shows.mjs`. |
| `public/tickets.html`   | `/tickets`: the next show, to sell tickets. Written by `tools/shows.mjs`. |
| `content/tickets.json`  | Text and photos for `/tickets`. Not deployed.                |
| `content/pages.json`    | Text for the open mic and improv jam pages. Not deployed.     |
| `content/shows.json`    | Text, photos and credits for those pages. Not deployed.       |
| `public/fonts/`         | Self-hosted woff2 (Lato, Gochi Hand — both OFL).              |
| `src/index.js`          | Worker entry: owns `/api/*`, delegates the rest.              |
| `src/shows.js`          | `/api/shows`: Eventbrite plus `shows.json`.                   |
| `public/privacy.html`   | `/privacy`: what we collect and who sees it.                  |
| `public/_headers`       | Security headers, written by `tools/headers.mjs`.             |
| `src/security.js`       | Security headers for the Worker, Turnstile, body size limit.  |
| `src/contact.js`        | `/api/contact` and `/api/apply`: validate and email.           |
| `src/gallery.js`        | Lists the bucket, groups by show, caches at the edge.         |
| `test/`                 | `node --test` suites for everything in `src/`. No deps.       |
| `og-image.svg`          | Source for `public/og-image.png`; see "Regenerating".         |

**Routing.** Static assets are matched first; anything unmatched runs the Worker.
`src/index.js` handles the `/api/*` routes and hands everything else back to
`env.ASSETS.fetch(request)`, which is what makes `not_found_handling: "404-page"`
serve the styled 404 instead of a bare one.

**Keep `assets.directory` pointed at `./public`.** Pointing it at `"."` would
publish `.dev.vars` (your S3 secret key), `wrangler.jsonc`, `package.json` and
`node_modules` as static assets — verified: with the directory set to `.`,
`curl localhost:8788/.dev.vars` returned 200 with the secret in the body.
Anything not meant to be world-readable must stay out of `public/`.

There is deliberately no bundler. Keep the site to one HTML request per page.

## Commands

```sh
npm install
cp .dev.vars.example .dev.vars     # then fill in the S3 values
npm run dev                        # wrangler dev on http://127.0.0.1:8788
npm test                           # node --test, no deps
npm run deploy                     # wrangler deploy
```

`npm test` runs `node --test` with **no path argument** on purpose — passing
`test/` makes Node try to resolve it as a module and fail.

`wrangler` is pinned deliberately. `compatibility_date` in `wrangler.jsonc` must
not exceed what the pinned wrangler's runtime supports (4.124.0 → 2026-08-22);
bump the two together or `wrangler dev` refuses to boot.

### npm registry — read this before touching the lockfile

`~/.npmrc` on the dev machine points at a private Artifactory registry, which
bakes that host into `package-lock.json`'s `resolved` URLs. Cloudflare's build
box cannot reach it and `npm clean-install` dies with `ENOTFOUND
artifacts.is.adyen.com`.

The repo-level `.npmrc` pins `registry=https://registry.npmjs.org/` to keep the
lockfile portable. If you ever regenerate the lockfile, confirm it stayed clean:

```sh
grep -c 'registry.npmjs.org' package-lock.json   # should be all of them
grep -c 'artifacts\.'        package-lock.json   # must be 0
```

That `.npmrc` overrides *only* the registry. The user-level security settings
(`min-release-age`, `ignore-scripts`) still apply, which is also why brand-new
`wrangler` releases fail to install — pick one older than that window rather
than relaxing the policy.

## Deploying

Git integration (what is set up): pushing to `main` on
`pranavjoy/pivot-website` triggers a build that runs `npm clean-install` then
`npx wrangler deploy`. No build command is needed — there is nothing to compile.

Manual deploy from a laptop:

```sh
npx wrangler login
npm install          # src/ imports aws4fetch
npx wrangler deploy  # takes assets.directory from wrangler.jsonc
```

Check what would be uploaded without shipping it:

```sh
npx wrangler deploy --dry-run   # lists what is in public/
```

Secrets are **not** set by deploying; see below.

## Shows

The page shows whatever `/api/shows` returns. A show is upcoming until its `end`
(or three hours after `start`), then moves to "You missed these" by itself if it
has a poster. Nothing has to be deleted.

**Eventbrite** shows appear automatically once the token is set:

```sh
npx wrangler secret put EVENTBRITE_TOKEN    # private token, eventbrite.com/platform/api-keys
```

Every live, public event in the account is listed. If the account also runs
events that aren't Pivot's, set the var `EVENTBRITE_ORGANIZER_ID`. Answers are
cached for ten minutes.

**Everything else** goes in `public/shows.json`:

```json
{ "title": "Off Script", "start": "2027-01-09T19:30:00+01:00", "end": "…",
  "venue": "The Tunnel & Co.", "city": "Amsterdam", "with": "English Theatre Utrecht", "opener": "Mediocre Joy",
  "blurb": "One or two sentences.", "url": "https://tickets…",
  "poster": "img/posters/off-script.jpg" }
```

Only `title` and `start` are required. If the time isn't known yet, use just the
date (`"2027-01-26"`). `"apply": "open-mic"` shows an apply button until there is a `url`. Mind the offset: `+01:00` in winter,
`+02:00` in summer. To give an Eventbrite show its portrait poster, add an entry
with its `eventbriteId`; whatever you set there wins over Eventbrite.

**Past shows get their own page** at `/shows/<name>`, linked from "You missed
these". An upcoming show always links to its ticket page. After it's over, the
thumbnail keeps going to the ticket page until the show has a page. Make one once
the photos are on Instagram:

1. Put the photos in `public/img/shows/<folder>/` as JPEG, about 1000 px wide.
2. Add the text to `content/shows.json` under a name like `off-script-january-2027`:
   `about` (paragraphs), and optionally `title` and `description` (for search results
   and link previews; aim for 60 and 155 characters), `facts`, `photos` (`[file, description]`),
   `credit`, `creditUrl`, `creditName` and `creditSite` (photographer's own website), `instagram`, `apply`.
3. Add `"page": "off-script-january-2027"` to the show in `public/shows.json`.
   An Eventbrite show needs an entry there with its `eventbriteId`, `title`,
   `start`, `venue` and `poster`.
4. `npm run shows`, which writes `public/shows/*.html` and `sitemap.xml`. Don't
   edit those by hand. Also run it after changing the menu or styles in `index.html`.

**Being found.** `/open-mic` and `/improv-jam` exist for people searching for
those; their text is in `content/pages.json`. `/shows` lists all past shows. Add
a new edition's page name to `past` in `content/pages.json`. The same command,
`npm run shows`, writes all of them. A test checks titles, descriptions, links,
structured data and the sitemap. `/gallery` is `noindex` while it has no photos.

**`/tickets`** is the page to link from ads, Instagram and posters. It features
the next show in `/api/shows` that still has tickets, and lists later ones at the
bottom, so it needs no upkeep. Its menu and phone bar sell tickets instead of the
community. Its text is in `content/tickets.json`.
Keep its `title` and `description` free of show names and dates: Google can keep
showing them long after the page has moved on. The script adds the featured
show's structured data, which carries its own date.

**Recurring shows** (Open Mic Night, Improv SH+AM) are written into `index.html`
under `id="regulars"`. When an upcoming show's title matches, its date and ticket
link appear on the card. Don't compute the date: they don't follow a fixed weekday.

`/apply?show=open-mic` and `/apply?show=sham` open the form with that show ticked.

## Contact and application forms

Messages go out through Cloudflare Email Service (the `EMAIL` binding), with
reply-to set to the sender. There is no API key. The recipient has to be a
**verified destination address** in Cloudflare Email Routing, meaning the real
inbox that `info@` forwards to, not `info@` itself:

```sh
npx wrangler secret put CONTACT_INBOX
```

Until that is set, both forms tell people it didn't go through and offer a
ready-made email. Failed sends are logged with Cloudflare's error code:
`E_RECIPIENT_NOT_ALLOWED` or `E_RECIPIENT_PLAN_RESTRICTED` means the inbox isn't
verified, `E_SENDER_*` means the domain isn't set up for sending.

## Security

- **Changes go through a pull request.** A push to `main` deploys, so `main` should
  only move by merging one whose `test` check passed.
- **Headers**: `public/_headers` covers static files and is generated. Run
  `npm run headers` after editing any inline `<script>`; a test catches drift.
  `src/security.js` covers what the Worker returns. A new third-party script,
  frame or API host has to be added in `tools/headers.mjs` first.
- **Forms** refuse other origins, non-JSON and bodies over 40 kB, then check the
  rate limit, the hidden field and Turnstile. Turnstile is on once both keys exist:
  `TURNSTILE_SITE_KEY` in `wrangler.jsonc` and
  `npx wrangler secret put TURNSTILE_SECRET_KEY`.
- **Privacy**: collecting something new, or adding a company that sees form data,
  means updating `public/privacy.html` in the same change.

## Gallery configuration

These are Worker secrets, set once per environment, and mirrored in `.dev.vars`
locally:

```sh
npx wrangler secret put S3_ENDPOINT          # https://<host>, no bucket in the path
npx wrangler secret put S3_REGION            # "auto" is fine for R2
npx wrangler secret put S3_BUCKET
npx wrangler secret put S3_ACCESS_KEY_ID
npx wrangler secret put S3_SECRET_ACCESS_KEY
npx wrangler secret put PUBLIC_BASE_URL      # CDN/custom domain in front of the bucket
npx wrangler secret list
```

Each prompts for the value on stdin, so nothing lands in your shell history.
The Worker name comes from `wrangler.jsonc`, so no `--name` flag is needed. If
none of the four required ones (endpoint, bucket and both keys) are set,
`/api/gallery` returns an empty gallery. If only some are, it returns
`{"error": "gallery is not configured: missing …"}` with a 500.

The listing credential only ever calls `ListObjectsV2`, never `GetObject` —
browsers fetch images straight from `PUBLIC_BASE_URL`. Scope the key to
**list-only** on this one bucket.

`S3_PREFIX` (default `shows/`) is a plain var in `wrangler.jsonc`.

Requests are signed SigV4 via `aws4fetch` and use **path-style** addressing, so
any S3-compatible provider works (R2, AWS, MinIO, Spaces).

### Bucket layout

```
shows/2026-03-quarterly-jam/DSC_0001.jpg
shows/2026-07-04-summer-special/DSC_0002.jpg
shows/open-mic-night/DSC_0003.jpg
```

- One folder per show directly under `S3_PREFIX`. The folder name is the slug.
- A leading `YYYY-MM` or `YYYY-MM-DD` becomes the show's displayed date and is
  stripped from the title; the rest is de-slugified (`quarterly-jam` →
  `Quarterly Jam`). Undated folders sort by most recent upload.
- Only `.jpg .jpeg .png .webp .avif .gif` are listed. Zero-byte objects, files
  starting with `_` or `.`, nested subfolders, and files sitting directly in the
  prefix root are all ignored — so `_originals/` is a safe place to stash raws.
- **The bucket must be publicly readable** (or fronted by a public CDN domain).
  The endpoint returns plain URLs and never proxies image bytes.

Photos are served at **full size** — there is no thumbnail pipeline. The gallery
lazy-loads and renders 24 tiles per show to compensate, but large originals will
still dominate page weight. If shows get big, add a `thumbs/` convention or an
image-resizing CDN; the `/api/gallery` response shape won't need to change.

### Response shape

```json
{
  "generatedAt": "2026-09-10T09:37:19.805Z",
  "showCount": 4,
  "photoCount": 52,
  "shows": [
    { "slug": "2026-07-04-summer-special", "title": "Summer Special",
      "date": "4 July 2026", "count": 7, "cover": "https://…",
      "photos": [{ "key": "…", "url": "https://…", "name": "DSC 0001",
                   "size": 120001, "lastModified": "2026-08-01T12:00:00.000Z" }] }
  ]
}
```

Cached at the edge for `s-maxage=3600` with `stale-while-revalidate`, so new
uploads appear within an hour. A partial configuration returns 500 and upstream
failures return 502, both as `{"error": "…"}` — never a silent empty gallery.

## Conventions worth preserving

- **Faces**: the drawings are inline `<symbol id="f-…">`s in `index.html`, traced
  from the "What is Pivot?" Instagram post. The ō in the wordmark is a slot: any
  face can go in it. `--fill` recolours a face.
- **Colour**: `--pink` (`#FF007A`) is for shapes and outlines. For small text on
  cream or white use `--pink-ink`. Text on yellow, lime and paper pink is ink.
- **WhatsApp is the goal**: every screen has one join button in view. The phone
  bar hides while the hero, contact form or join section is showing.
- **Asset paths** on the home page are relative, so it can be previewed anywhere.

## Verifying changes

```sh
npm test
```

`src/gallery.js` is written to be testable without a runtime: `listAll` takes a
client with a `.fetch()` method, so pagination and upstream errors stub easily,
and `handleGallery` works by stubbing `globalThis.caches` and `globalThis.fetch`
(see `test/gallery.test.mjs`).

For browser-level checks there is no committed harness. Drive headless Chrome
over CDP — Node 24 has a built-in `WebSocket`, so this needs no dependencies.
What was worth asserting: reveal classes actually applied, faded sections still
above 0.55 opacity, anchors clearing the fixed nav, lightbox keyboard paging and
focus restore, filter/history round-trips, and the collapsed-vs-expanded tile
counts.

**Careful with headless screenshots on macOS:** Chrome clamps its window to a
500px minimum width, so `--window-size=390,844` renders at 500 CSS px and then
crops, which looks exactly like a broken mobile layout. Use
`Emulation.setDeviceMetricsOverride` over CDP for real viewport emulation, and
pass `--force-device-scale-factor=1` or Retina will halve the viewport.

Also note `index.html`'s hero is `min-height:100svh`, so full-page screenshots
via a very tall window produce a giant hero and nothing else. Scroll instead.

## Regenerating images

`og-image.png` and `apple-touch-icon.png` are generated from the SVG sources:

```sh
CH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$CH" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
      --window-size=1200,630 --screenshot=public/og-image.png \
      "file://$PWD/og-image.svg"
```

The wordmark in `og-image.svg` is positioned by hand and renders with real
Palatino when available — re-check it visually after editing.
