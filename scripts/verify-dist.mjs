/*
 * Post-build verification suite for dist/.
 *
 * Checks:
 *   1. All internal href="/..." links resolve in dist/
 *   2. All same-page and cross-page #fragment anchors resolve to real id="..." targets
 *   3. All local src="/...", data-pswp-src="/...", and srcset="/..." assets exist in dist/
 *   4. Feeds (feed.xml, photos/feed.xml, feed.json) and sitemap.xml are valid and non-empty
 *   5. Zero draft: true post slugs leak into listings, tags, feeds, sitemap, or pagefind
 *   6. Zero output files >= 25 MiB (Cloudflare Pages limit)
 *   7. Zero GPS/location tags in src/content/ (via checkPhotoLocations)
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkPhotoLocations } from './check-photo-location.mjs';

const root = path.resolve(import.meta.dirname, '..');
const distDir = path.join(root, 'dist');
const postsDir = path.join(root, 'src', 'content', 'posts');
const MAX_FILE_BYTES = 25 * 1024 * 1024;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function decodeSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeRouteFromHtmlFile(file) {
  const rel = `/${path.relative(distDir, file).replaceAll('\\', '/')}`;
  if (rel === '/index.html') return '/';
  if (rel.endsWith('/index.html')) return `${rel.slice(0, -'index.html'.length)}`;
  return rel;
}

function resolveDistFile(pathname) {
  const decoded = decodeSafe(pathname).replace(/^\/+/, '');
  const candidates = [];
  if (!decoded) {
    candidates.push(path.join(distDir, 'index.html'));
  } else {
    candidates.push(
      path.join(distDir, decoded),
      path.join(distDir, decoded, 'index.html'),
      path.join(distDir, `${decoded.replace(/\/+$/, '')}.html`)
    );
  }
  return candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) ?? null;
}

function stripScriptsAndStyles(html) {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
}

function extractIds(html) {
  const ids = new Set();
  for (const m of html.matchAll(/\b(?:id|name)=(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi)) {
    const val = m[1] ?? m[2] ?? m[3];
    if (val) ids.add(val);
  }
  return ids;
}

function collectDraftSlugs() {
  if (!fs.existsSync(postsDir)) return [];
  const drafts = [];
  for (const entry of fs.readdirSync(postsDir, { withFileTypes: true })) {
    let target = null;
    let slug = '';
    if (entry.isDirectory()) {
      slug = entry.name;
      for (const name of ['index.md', 'index.mdx']) {
        const p = path.join(postsDir, entry.name, name);
        if (fs.existsSync(p)) {
          target = p;
          break;
        }
      }
    } else if (/\.(md|mdx)$/i.test(entry.name)) {
      slug = entry.name.replace(/\.(md|mdx)$/i, '');
      target = path.join(postsDir, entry.name);
    }
    if (!target) continue;
    const raw = fs.readFileSync(target, 'utf8');
    const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (fm && /^\s*draft\s*:\s*true\b/im.test(fm[1])) {
      drafts.push(slug);
    }
  }
  return drafts;
}

async function verifyDist() {
  if (!fs.existsSync(distDir)) {
    throw new Error('dist/ directory does not exist. Run `npm run production` first.');
  }

  const errors = [];
  const allFiles = walk(distDir);

  // 1. Cloudflare Pages 25 MiB per-file limit check
  for (const file of allFiles) {
    const size = fs.statSync(file).size;
    if (size >= MAX_FILE_BYTES) {
      errors.push(
        `File exceeds 25 MiB limit (${(size / (1024 * 1024)).toFixed(2)} MiB): ${path.relative(root, file)}`
      );
    }
  }

  // 2. Index HTML routes and their element IDs before validating links/fragments
  const htmlFiles = allFiles.filter((f) => f.endsWith('.html'));
  const idsByFile = new Map();
  const strippedHtmlByFile = new Map();

  for (const file of htmlFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    const stripped = stripScriptsAndStyles(raw);
    idsByFile.set(file, extractIds(raw));
    strippedHtmlByFile.set(file, stripped);
  }

  // 3. Validate internal links, fragments, and local asset references
  for (const file of htmlFiles) {
    const fromRoute = normalizeRouteFromHtmlFile(file);
    const body = strippedHtmlByFile.get(file);

    for (const m of body.matchAll(/<a\b[^>]*\bhref=(?:"([^"]+)"|'([^']+)')/gi)) {
      const href = (m[1] ?? m[2] ?? '').trim();
      if (!href || href.startsWith('#')) {
        if (href.length > 1) {
          const frag = decodeSafe(href.slice(1));
          if (!idsByFile.get(file)?.has(frag)) {
            errors.push(`Broken same-page fragment ${href} in ${fromRoute}`);
          }
        }
        continue;
      }
      if (/^(mailto:|tel:|javascript:|data:|https?:|\/\/)/i.test(href)) continue;

      const hashIdx = href.indexOf('#');
      const rawPath = (hashIdx >= 0 ? href.slice(0, hashIdx) : href).split('?')[0];
      const frag = hashIdx >= 0 ? decodeSafe(href.slice(hashIdx + 1)) : '';
      if (!rawPath.startsWith('/')) continue;

      const targetFile = resolveDistFile(rawPath);
      if (!targetFile) {
        errors.push(`Broken internal link "${href}" referenced in ${fromRoute}`);
        continue;
      }

      if (frag && targetFile.endsWith('.html')) {
        const targetIds = idsByFile.get(targetFile);
        if (!targetIds || !targetIds.has(frag)) {
          errors.push(`Broken fragment "${href}" referenced in ${fromRoute}`);
        }
      }
    }

    for (const m of body.matchAll(/\b(?:src|data-pswp-src|poster)=(?:"(\/[^"]*)"|'(\/[^']*)')/gi)) {
      const assetPath = (m[1] ?? m[2] ?? '').split(/[?#]/)[0];
      if (!assetPath || assetPath.startsWith('//')) continue;
      if (!resolveDistFile(assetPath)) {
        errors.push(`Missing local asset "${assetPath}" referenced in ${fromRoute}`);
      }
    }

    for (const m of body.matchAll(/\bsrcset=(?:"([^"]+)"|'([^']+)')/gi)) {
      const srcset = m[1] ?? m[2] ?? '';
      for (const candidate of srcset.split(',')) {
        const url = candidate.trim().split(/\s+/)[0];
        if (!url || !url.startsWith('/') || url.startsWith('//')) continue;
        const cleanUrl = url.split(/[?#]/)[0];
        if (!resolveDistFile(cleanUrl)) {
          errors.push(`Missing local srcset asset "${cleanUrl}" referenced in ${fromRoute}`);
        }
      }
    }
  }

  // 4. Validate XML feeds, sitemap, and JSON Feed
  for (const xmlCheck of [
    { rel: 'feed.xml', rootOpen: '<feed', rootClose: '</feed>', itemTag: '<entry>' },
    { rel: 'photos/feed.xml', rootOpen: '<feed', rootClose: '</feed>', itemTag: '<entry>' },
    { rel: 'sitemap.xml', rootOpen: '<urlset', rootClose: '</urlset>', itemTag: '<url>' },
  ]) {
    const full = path.join(distDir, xmlCheck.rel);
    if (!fs.existsSync(full)) {
      errors.push(`Missing required XML file dist/${xmlCheck.rel}`);
      continue;
    }
    const content = fs.readFileSync(full, 'utf8');
    if (
      !content.includes(xmlCheck.rootOpen) ||
      !content.includes(xmlCheck.rootClose) ||
      !content.includes(xmlCheck.itemTag)
    ) {
      errors.push(`Malformed or empty XML in dist/${xmlCheck.rel}`);
    }
    if (/>\s*(undefined|NaN)\s*</.test(content)) {
      errors.push(`Unexpected undefined/NaN text node in dist/${xmlCheck.rel}`);
    }
  }

  const jsonFeedPath = path.join(distDir, 'feed.json');
  if (!fs.existsSync(jsonFeedPath)) {
    errors.push('Missing dist/feed.json');
  } else {
    try {
      const parsed = JSON.parse(fs.readFileSync(jsonFeedPath, 'utf8'));
      if (
        parsed.version !== 'https://jsonfeed.org/version/1.1' ||
        !Array.isArray(parsed.items) ||
        parsed.items.length === 0
      ) {
        errors.push('Invalid or empty JSON Feed 1.1 in dist/feed.json');
      }
    } catch (err) {
      errors.push(`Invalid JSON in dist/feed.json: ${err.message}`);
    }
  }

  // 5. Draft post leak prevention
  const draftSlugs = collectDraftSlugs();
  const publicFilesToScan = [
    path.join(distDir, 'index.html'),
    path.join(distDir, 'archive', 'index.html'),
    path.join(distDir, 'feed.xml'),
    path.join(distDir, 'feed.json'),
    path.join(distDir, 'sitemap.xml'),
    ...allFiles.filter(
      (f) => f.startsWith(path.join(distDir, 'tags') + path.sep) && f.endsWith('.html')
    ),
    ...allFiles.filter((f) => f.startsWith(path.join(distDir, 'pagefind') + path.sep)),
  ].filter((f) => fs.existsSync(f));

  for (const slug of draftSlugs) {
    const marker = `/posts/${slug}/`;
    for (const file of publicFilesToScan) {
      const buf = fs.readFileSync(file);
      if (buf.includes(marker)) {
        errors.push(`Draft post "${marker}" leaked into ${path.relative(root, file)}`);
      }
    }
  }

  // 6. Photo location privacy check
  const scannedImages = await checkPhotoLocations(root);

  if (errors.length > 0) {
    throw new Error(
      `Found ${errors.length} verification failure(s):\n${errors.map((e) => `  - ${e}`).join('\n')}`
    );
  }

  console.log(
    `[verify] OK — ${htmlFiles.length} HTML files, ${allFiles.length} dist files (<25 MiB), ` +
      `${draftSlugs.length} drafts excluded, ${scannedImages} source images (0 GPS tags).`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyDist().catch((err) => {
    console.error(`[verify] FAILED:\n${err.message}`);
    process.exit(1);
  });
}
