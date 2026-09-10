# Pivot Collective — project notes

Static site (hand-written HTML/CSS/JS, no framework, no build step) deployed on
Cloudflare Pages, plus one Pages Function that serves a photo gallery from an
S3-compatible bucket.

## Layout

| Path                        | What it is                                                  |
| --------------------------- | ----------------------------------------------------------- |
| `public/`                   | **Everything that gets deployed.** Nothing else is uploaded. |
| `public/index.html`         | The whole home page: inline CSS, inline JS, inline SVG.      |
| `public/gallery.html`       | Served at `/gallery`. Fetches `/api/gallery` and renders it. |
| `public/404.html`           | Custom not-found page.                                      |
| `public/fonts/`             | Self-hosted woff2 (Source Sans 3, Gelasio — both OFL).       |
| `functions/api/gallery.js`  | Pages Function: lists the bucket, groups by show, caches.    |
| `og-image.svg`              | Source for `public/og-image.png`; see "Regenerating".        |

`functions/` lives at the repo root, *outside* `public/` — Pages discovers it
relative to the project root, not the output directory.

**Do not set `pages_build_output_dir` back to `"."`.** Deploying the repo root
publishes `.dev.vars` (your S3 secret key), `wrangler.jsonc`, `package.json` and
`node_modules` as static assets. Verified: with output dir `.`, `curl
localhost:8788/.dev.vars` returns 200. Anything not meant to be world-readable
must stay out of `public/`.

There is deliberately no bundler. Keep the site to one HTML request per page.

## Commands

```sh
npm install
cp .dev.vars.example .dev.vars     # then fill in the S3 values
npm run dev                        # wrangler pages dev on http://127.0.0.1:8788
npm run deploy                     # wrangler pages deploy
```

Both read `pages_build_output_dir` from `wrangler.jsonc`, so pass no directory
argument — `wrangler pages deploy .` would defeat the split above.

`wrangler` is pinned deliberately. `compatibility_date` in `wrangler.jsonc` must
not exceed what the pinned wrangler's runtime supports (4.124.0 → 2026-08-22);
bump the two together or `pages dev` refuses to boot.

Note: `~/.npmrc` enforces a minimum package release age, so brand-new versions
of `wrangler` will fail to install. Pick a release older than that window rather
than relaxing the policy.

## Deploying

One-time setup:

```sh
npx wrangler login
npx wrangler pages project create pivot-collective --production-branch main
```

Then, for every deploy:

```sh
npm install                                   # functions/ imports aws4fetch
npx wrangler pages deploy --project-name pivot-collective
```

Pass no directory — `pages_build_output_dir` already points at `public/`.
Preview deploys go to a branch: `... --branch preview`.

Choosing Direct Upload vs Git integration is a **one-way door**: a Direct
Upload project cannot be converted to Git integration later, you have to
recreate the project. (The reverse is fine — a Git-integrated project can still
take manual `wrangler pages deploy` runs.) If you want pushes to
`pranavjoy/pivot-website` to deploy automatically, create the project from the
dashboard with Git integration instead, and set:

- Build command: *(empty)* — Pages runs `npm install` itself when it sees
  `package.json`, which is all `functions/` needs
- Build output directory: `public`

Secrets are per-project and are **not** set by deploying; see below.

## Gallery configuration

Set these as Pages project secrets (Settings → Environment variables), and in
`.dev.vars` locally:

```sh
P=pivot-collective
npx wrangler pages secret put S3_ENDPOINT          --project-name $P  # https://<host>, no bucket in the path
npx wrangler pages secret put S3_REGION            --project-name $P  # "auto" is fine for R2
npx wrangler pages secret put S3_BUCKET            --project-name $P
npx wrangler pages secret put S3_ACCESS_KEY_ID     --project-name $P
npx wrangler pages secret put S3_SECRET_ACCESS_KEY --project-name $P
npx wrangler pages secret put PUBLIC_BASE_URL      --project-name $P  # CDN/custom domain
npx wrangler pages secret list --project-name $P
```

Each prompts for the value on stdin, so nothing lands in your shell history.
Secrets apply to the production environment by default; preview deployments
need them set again with `--env preview`, or `/api/gallery` returns
`{"error": "gallery is not configured: missing …"}`.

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
uploads appear within an hour. Misconfiguration returns 500 and upstream
failures return 502, both as `{"error": "…"}` — never a silent empty gallery.

## Conventions worth preserving

- **Colour**: `--pink` (`#FF007A`) is display-only — it is 3.66:1 on cream, which
  passes AA for large text but fails for anything small. Use `--pink-ink`
  (`#C4055C`, 5.75:1) for small text and UI, `--pink-deep` (`#D10969`) for
  branded backgrounds. All text pairs are verified at AA.
- **Progressive enhancement**: `<html class="no-js">` is swapped to `js` by an
  inline script before first paint, and the reveal-on-scroll rules are scoped to
  `.js`. Without that scoping, `.rv{opacity:0}` hides the entire page when JS
  fails. The pink join band and dark footer also carry real CSS backgrounds;
  `html.morph` makes them transparent only once the colour-morph JS is live.
- **Layout**: any horizontal scroll strip that is a flex item needs
  `min-width:0`, or `white-space:nowrap` children widen the whole page. Use
  `justify-content:flex-start` on it — `flex-end` makes the first items
  unreachable.
- **Scroll JS**: anything that changes page height (the gallery teaser, webfonts
  swapping in) must call `relayout()` so the colour-morph stops are re-measured.

## Verifying changes

```sh
node /tmp/e2e.mjs      # if kept: CDP-driven assertions, see below
```

There is no test runner checked in. What was used during the gallery work, worth
recreating if you touch this again:

- Unit-test the pure exports of `functions/api/gallery.js` (`parseListing`,
  `titleFromSlug`, `groupByShow`, `listAll`) directly with `node` — `listAll`
  takes a client with a `.fetch()`, so pagination and error handling stub easily.
- `onRequestGet` is testable by stubbing `globalThis.caches` and
  `globalThis.fetch`.
- For browser checks, drive headless Chrome over CDP (Node 24 has a built-in
  `WebSocket`, so no dependencies needed).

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
