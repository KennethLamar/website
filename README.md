# Kenneth Lamar's website

My personal website and blog, built with [Astro](https://astro.build) for zero-bloat speed, accessibility, and graceful zero-JavaScript fallback.

---

## Terminal commands

### Install dependencies and Git hooks

```bash
npm install
```

(`prepare` automatically configures `core.hooksPath` to `.githooks`, enabling the pre-commit location & lint guard.)

### Serve the site locally (with hot reload)

```bash
npm run dev          # full dev server (also `npm start`)
npm run dev:offline  # offline-safe mode (sets ASTRO_OFFLINE=1; skips external YouTube/link fetches)
```

Starts Astro dev (`astro dev`). Editing posts, components, styles, or design tokens updates automatically.
On virtualized or synced filesystems where native FS events miss edits, force polling:

```bash
ASTRO_POLL=1 npm run dev
```

### Type, template, lint, and verification checks

```bash
npm run check           # TypeScript & template diagnostics across .astro, .ts, .md, .mdx (`astro check`)
npm run lint            # Biome lint & formatting check (`biome check .`)
npm run format          # Auto-format code & config files (`biome check --write .`)
npm run check:location  # Privacy guard verifying 0 GPS/location EXIF/XMP/IPTC tags under src/content/
npm run verify          # Unified post-build suite checking dist/ links, #fragments, assets, feeds, drafts, 25 MiB limit, & GPS
npm run check:links     # Periodic external link-rot checker (with Wayback Machine lookup for dead URLs)
```

Useful flags for the external link-rot checker:

```bash
npm run check:links -- --limit 20 --warn-only
```

### Build and preview production output

```bash
npm run production      # Runs `astro check && astro build` into `dist/`
npm run build           # Runs `astro build` directly
npm run preview         # Serves the built static `dist/` directory locally
```

Tip: set `ASTRO_OFFLINE=1` before building in offline environments to skip external thumbnail/preview network calls cleanly.

### Content scaffolding helpers

```bash
npm run new-post -- --title "My Post Title" --mdx --folder --tags "personal, hardware"
npm run add-photo -- path/to/source.jpg --title "Photo Title" --date "2026-06-01"
```

- `scripts/new-post.mjs` creates a slugified `.md` or `.mdx` post (or `<slug>/index.md[x]` when `--folder` is passed) with optional `--series`, `--series-order`, and `--draft`.
- `scripts/add-photo.mjs` copies a photo into `src/content/photos/`, preserves calibrated ICC profiles and safe camera EXIF tags (`Make`, `Model`, `LensModel`, `ExposureTime`, `FNumber`, `ISO`, `FocalLength`, `DateTimeOriginal`), strips all GPS/XMP/IPTC location tags, and runs `checkPhotoLocations()` automatically (`--dry-run` previews without writing).

### Refreshing external link previews

```bash
npm run fetch:previews
```

Uses a zero-dependency OpenGraph/HTML/JSON-LD extractor (`scripts/fetch-previews.mjs`), writes `.cache/link-previews.json` plus the checked-in baseline `src/data/link-previews.json`, and localizes images/logos into `.cache/previews/`. Manual overrides in `src/data/link-preview-overrides.json` always take highest precedence.

---

## Authoring posts (`src/content/posts/`)

Posts live in `src/content/posts/` as `.md` or `.mdx` files and are typed via Astro's Content Layer API (`src/content.config.ts`).

Frontmatter fields:

- `title`: Post title (required)
- `date`: Publish date string or ISO date (required; formatted in UTC)
- `metaDesc`: Short summary used in lists, post intro, SEO meta tags, and generated social cards
- `socialImage`: Relative path to a co-located image (e.g., `./hero.jpg`). When omitted, `/og/<slug>.png` is generated automatically at build time (`src/lib/og-image.ts`).
- `tags`: Array of tag names (live tags appear on `/tags/` and `/tags/<slug>/`)
- `series` & `seriesOrder`: Optional series name and 1-based order; posts sharing a series (2+ parts) automatically render a numbered series navigation box above the table of contents
- `draft`: Set `true` to build at `/posts/<id>/` for preview while excluding from Home, Archive, Tags, `/feed.xml`, `/feed.json`, `/sitemap.xml`, and `/pagefind/` search

### Writing & rich embeds

- **Images**: Posts with images are co-located in `src/content/posts/<slug>/index.md[x]` alongside `./foo.jpg`. Responsive `<Picture>` derivatives are capped at `1856px` while retaining full-resolution click-to-view links, and `<ImageCompare>` (`src/components/ImageCompare.astro`) provides a zero-JS-safe before/after slider in MDX.
- **Syntax highlighting (Shiki)**: Uses dual light/dark themes (`github-light` and `github-dark-high-contrast` via `--shiki-light` / `--shiki-dark`), with `src/lib/shiki-transformers.ts` adding line highlights (`{1,3-5}` or inline `// [!code highlight]`), inline diff markers (`// [!code ++]`, `// [!code --]`), file title headers (`title="foo.ts"`), progressive copy buttons, and a `<Code>` component (`src/components/Code.astro`).
- **Diagrams (Mermaid & Graphviz)**: Fenced ```` ```mermaid ```` blocks (`beautiful-mermaid` / `mermaidHastPlugin`) and ```` ```dot ```` / ```` ```graphviz ```` blocks (`@viz-js/viz` / `graphvizHastPlugin`, with optional `engine="dot|neato|fdp|circo|twopi|osage|patchwork"`, `title="..."`, and `alt="..."`) are rendered at build time into dual light/dark `.svg` + Sharp `density: 144` `.png` fallback `<picture>` figures cached in `.cache/diagrams/`.
- **Callouts & Footnotes**: GitHub-style blockquotes (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) and GFM footnotes (`[^1]`) are transformed and styled with high-contrast light/dark accents.
- **Math (KaTeX)**: `$...$` for inline math and fenced `$$` blocks for display math rendered at build time (`katex`). Literal prices (`$30`, `5$`) remain plain text.
- **YouTube embeds**: `<YouTube id="..." start={570} />` (`src/components/YouTube.astro`) bundles `lite-youtube-embed` with locally cached `.webp` posters.
- **Link previews**: `<LinkPreview url="https://..." fullImage />` renders cached metadata from `.cache/link-previews.json` < `src/data/link-previews.json` < `src/data/link-preview-overrides.json`, or falls back gracefully to a plain link.
- **Auto TOC & Post Navigation**: Posts with 3+ `h2`/`h3` headings receive a collapsible pure-HTML `<details>` table of contents, plus previous/next post navigation.

---

## Photography portfolio (`src/content/photos/`)

Photos live in `src/content/photos/` as `.jpg`, `.jpeg`, `.png`, or `.webp` files — **no JSON sidecars needed**. The custom `photos` Content Layer loader in [src/content.config.ts](src/content.config.ts) extracts the title from each filename alongside camera EXIF metadata:

- Individual permalinks at `/photos/<slug>/` with EXIF details table and next/previous navigation (while `/photos/` retains the PhotoSwipe grid lightbox when JS is available).
- EXIF-driven year archive filters at `/photos/year/<year>/`, plus pure-HTML `#year-YYYY` jump links on `/photos/`.
- Calibrated Display P3 and custom ICC profiles are preserved in built AVIF/WebP/JPEG derivatives by [src/lib/p3-image-service.ts](src/lib/p3-image-service.ts), while EXIF/GPS tags remain stripped.

---

## Projects (`public/projects/` & `src/pages/projects/`)

Like photos, projects on `/projects/` require **no JSON manifest or registry**. Drop a standalone page or Astro/Markdown page into either directory and [src/lib/projects.ts](src/lib/projects.ts) discovers it automatically at build time and adds it to `/projects/` and `/sitemap.xml`:

- **Standalone HTML/JS apps (`public/projects/`)**:
  - Multi-file or single-page folder: `public/projects/<slug>/index.html` (served at `/projects/<slug>/`)
  - Single HTML file: `public/projects/<slug>.html` (served at `/projects/<slug>.html`)
- **Site-themed Astro / Markdown / MDX pages (`src/pages/projects/`)**:
  - `src/pages/projects/<slug>.{astro,md,mdx}` or `src/pages/projects/<slug>/index.{astro,md,mdx}` (served at `/projects/<slug>/`)

Metadata for each card on `/projects/` is pulled directly from the project's main page:

- **Title** (clickable card heading): `<meta property="og:title">`, `<title>`, first `<h1>`, or humanized slug (or `title` frontmatter / `<BaseLayout title="...">`)
- **Description**: `<meta name="description">`, `<meta property="og:description">`, or frontmatter `description`/`metaDesc`
- **Preview image**: `<meta property="og:image">`, `<meta name="twitter:image">`, frontmatter `image`/`socialImage`, or a co-located `preview.{webp,png,jpg,jpeg,svg}` / `cover.{webp,png,jpg,jpeg,svg}` inside `public/projects/<slug>/` (same-origin local assets only under strict CSP)
- **Tags & optional links**: `<meta name="keywords">` (comma-separated) or frontmatter `tags`; `<meta name="project:repo">` / frontmatter `repo` (`Source`), `<meta name="project:post">` / frontmatter `post` (`Write-up`), `<link rel="related" href="..." title="...">`, and optional `<meta name="project:order">` / frontmatter `order` for sorting

---

## Feeds, Search, Projects & Microformats

- **Feeds**: `/feed.xml` (posts Atom feed), `/feed.json` (JSON Feed 1.1), and `/photos/feed.xml` (photography Atom feed with 1200px JPEG thumbnails and EXIF captions).
- **Client-side Search (`/search/`)**: Indexed at build time into `dist/pagefind/` (`pagefind`) with a zero-JS HTML DuckDuckGo site-search fallback.
- **Projects Showcase (`/projects/`)**: Automatically discovers standalone HTML, Astro, or Markdown/MDX project pages placed under `public/projects/` or `src/pages/projects/` by reading `<title>`, `<meta name="description">`, `<meta property="og:image">` (or co-located `preview.*`/`cover.*` thumbnails), `<meta name="keywords">`, and optional project link metadata directly from each project's main page (`src/lib/projects.ts`)—no separate JSON manifest required.
- **IndieWeb Microformats**: Semantic `h-card`, `h-feed`, `h-entry`, `p-author`, `u-url`, `dt-published`, and `rel="external me"` markup across layouts, navigation, and post listings.
- **Speculation & Accessibility**: Same-origin moderate Speculation Rules prerendering, `@media print` stylesheet, `prefers-reduced-motion`, `prefers-contrast: more`, and `forced-colors: active` rules.

---

## Gotchas & Troubleshooting

1. **Strict CSP & Security Headers ([public/\_headers](public/_headers))**: Cloudflare Pages applies `_headers` in production, while local `astro dev` and `astro preview` ignore it. If you embed a new third-party `<iframe>`, script host, image origin, or font host, update `Content-Security-Policy` in `public/_headers` or browsers will block the resource in production. Currently allowed external origins: `https://i.ytimg.com` (`img-src`), `https://www.youtube-nocookie.com` & `https://www.youtube.com` (`frame-src`), and `https://duckduckgo.com` (`form-action`). Speculation Rules require `'inline-speculation-rules'`, and Pagefind WebAssembly requires `'wasm-unsafe-eval'` in `script-src`.
2. **Pagefind in `astro dev` vs `npm run preview`**: `dist/pagefind/` is generated during the `astro:build:done` hook (`src/integrations/site-pipeline.ts`). During `npm run dev` (`astro dev`), Astro serves on-demand routes without `dist/pagefind/`, so `/search/` shows the dev-mode message and falls back to DuckDuckGo. To test Pagefind search locally, run `npm run production` (if needed) followed by `npm run preview`.
3. **Shiki Dual Themes & Diagram Exclusions**: `mermaid`, `dot`, and `graphviz` are explicitly excluded in `astro.config.mjs` (`syntaxHighlight: { type: 'shiki', excludeLangs: ['mermaid', 'dot', 'graphviz'] }`) so `mermaidHastPlugin` and `graphvizHastPlugin` render those fences as static diagrams instead of highlighting them as source code.
4. **Build-Time Diagram Cache (`.cache/diagrams/`)**: Mermaid and Graphviz diagrams are hashed by light/dark SVG content and cached in `.cache/diagrams/`. External `@import url(...)` directives are stripped automatically so SVGs comply with `font-src 'self'`. Delete `.cache/diagrams/` if you want to force regeneration after changing diagram theme colors.
5. **Link Previews, Bot-Blocks & CSP**: Some targets (such as Raspberry Pi docs HTTP 403 or archived Internet Archive favicons returning 404) cannot be scraped reliably. Add clean metadata overrides in `src/data/link-preview-overrides.json` (which overrides both `src/data/link-previews.json` and `.cache/link-previews.json`). Whenever `fetch-previews.mjs` fails to localize a remote `image` or `logo`, it clears that remote URL rather than keeping it, preventing CSP `img-src` violations in production.
6. **Display P3 Color Service (`src/lib/p3-image-service.ts`)**: Extends Astro's built-in Sharp service with `.keepIccProfile()` on transformed derivatives so wide-gamut Display P3 and calibrated astrophotography profiles stay accurate without leaking EXIF metadata.
7. **Git Pre-Commit Hook (`.githooks/pre-commit`)**: Every commit runs `npm run check:location` and `npx biome check --staged`. Commits containing geotagged photos or staged Biome lint/format errors will be rejected until resolved.
8. **Cloudflare Pages 25 MiB File Limit & Node.js Version**: Cloudflare Pages rejects any single file >= 25 MiB; both `site-pipeline.ts` and `npm run verify` enforce this automatically. Production deployments pin Node 24 LTS via `.node-version` (`engines.node` remains `>=22.23.4` in `package.json`).

---

## Deployment (Cloudflare Pages)

- Build command: `npm run production && npm run verify`
- Output directory: `dist/`
- Node.js version: `24` (pinned in `.node-version`; minimum `>=22.23.4`)
- CI runs `npm run lint`, `npm run production`, and `npm run verify` with `node_modules/.astro` and `.cache` cached across runs (`.github/workflows/ci.yml`).
