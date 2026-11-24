# Kenneth Lamar's website

My personal website and blog, built with [Astro](https://astro.build).

---

## Terminal commands

### Ensure packages are installed and up to date

```bash
npm install
```

### Serve the site locally (with hot reload)

```bash
npm run dev
```

(`npm start` is an alias for `npm run dev`.)

Starts the Astro dev server (`astro dev`). Editing posts, components, styles, or `src/data/tokens.json` updates automatically.
On virtualized or synced filesystems where native FS events miss edits, force polling:

```bash
ASTRO_POLL=1 npm run dev
```

### Type and template check

```bash
npm run check
```

Runs `astro check` across `.astro`, `.ts`, `.md`, and `.mdx` files.

### Build a production version of the site

```bash
npm run production
```

(`npm run build` runs the same `astro build` command.)

Compiles the static site into `dist/`.

### Preview the built static site

```bash
npm run preview
```

### External link previews

MDX posts can embed rich external link cards via `<LinkPreview url="https://..." />` (pass `fullImage` to include the hero preview image). Metadata is fetched with `metascraper` and cached in `.cache/link-previews.json` (gitignored); preview images and logos are cached in `.cache/previews/` and copied to `/assets/images/previews/` on build.

On every `dev` or `build` run, missing entries/files are refilled incrementally in offline-safe mode. To force a full refresh of all referenced `<LinkPreview />` URLs:

```bash
npm run fetch:previews
```

---

## Authoring posts (`src/content/posts/`)

Posts live in `src/content/posts/` as `.md` or `.mdx` files and are typed via Astro's Content Layer API (`src/content.config.ts`).

Frontmatter fields:

- `title`: Post title (required)
- `date`: Publish date string or ISO date (required; formatted in UTC)
- `metaDesc`: Short summary used in lists, post intro, and SEO meta tags
- `socialImage`: Relative path to a co-located image (e.g., `./hero.jpg`)
- `tags`: Array of tag names (live tags appear on `/tags/` and `/tags/<slug>/`)
- `draft`: Set `true` to build at `/posts/<id>/` for preview while excluding from Home, Archive, Tags, `/feed.xml`, and `/sitemap.xml`

### Images

Posts with images are co-located in their own folder (`src/content/posts/<slug>/index.md` alongside `./foo.jpg`) so `astro:assets` validates, resizes, and optimizes them. Posts without images remain single `.md`/`.mdx` files.
Post images are automatically wrapped in click-to-full-size links (`<figure>`/`<figcaption>` when a Markdown title is given), with the first article image marked `loading="eager"` and `fetchpriority="high"`.

### Math (KaTeX)

Markdown and MDX posts support LaTeX math via [KaTeX](https://katex.org/): `$...$` for inline math and fenced `$$` blocks (`$$\n...\n$$`) or single-line `$$...$$` for display math. Dollar prices (such as `$30` or `5$`) remain literal text.

### YouTube embeds

MDX posts embed videos via `<YouTube id="..." />` (or `<YouTube id="..." start={570} />`) imported from `@components/YouTube.astro`, which bundles [`lite-youtube-embed`](https://github.com/paulirish/lite-youtube-embed) CSS/JS via Vite and uses locally cached `.webp` thumbnails.

---

## Styling and design tokens

Global tokens, light/dark themes, reset, and layout primitives live in [`src/styles/global.css`](src/styles/global.css); article typography and Prism syntax highlighting live in [`src/styles/post.css`](src/styles/post.css) (loaded only on post and page layouts). Component styles live in scoped `<style>` blocks inside each `.astro` component. A live preview of the tokens is served at `/styleguide/`.

---

## Photography portfolio (`src/content/photos/`)

Photos live in `src/content/photos/` as plain image files (`.jpg`, `.jpeg`, `.png`, `.webp`) — **no JSON sidecars needed**. The custom `photos` Content Layer loader in [src/content.config.ts](src/content.config.ts) uses each filename (without extension) as the photo title and reads date taken and camera EXIF directly from the image.

To add a new photo:
1. Strip any GPS/location metadata from the photo (keeping camera EXIF intact).
2. Name the file with the desired title (e.g. `Mountain Sunset.jpg`) and drop it into `src/content/photos/`.

Both `astro build` and the Git pre-commit hook (`.githooks/pre-commit`, enabled automatically via `npm install`) run `npm run check:location` and will **refuse to build or commit** if any image under `src/content/` contains embedded GPS or location metadata.

---

## Deployment (Cloudflare Pages / Netlify)

- Build command: `npm run production`
- Output directory: `dist/`
- Node.js requirement: `>=22.23.4` (pinned via `.node-version` and `package.json` `engines`; ensure Cloudflare Pages is on Build System V3).
- Cache `.cache/` between builds if desired to reuse fetched link-preview images and YouTube posters.
