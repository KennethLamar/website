/*
 * Link preview fetcher
 *
 * Collects URLs used with <LinkPreview url="..." /> in src/content/posts/*.{md,mdx},
 * fetches each page, extracts HTML/OpenGraph/JSON-LD metadata without external
 * scraper dependencies, and writes .cache/link-previews.json (gitignored; refilled
 * automatically on build).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const postsDir = path.join(root, 'src', 'content', 'posts');
const outFile = path.join(root, '.cache', 'link-previews.json');
const baselineFile = path.join(root, 'src', 'data', 'link-previews.json');
const previewsDir = path.join(root, '.cache', 'previews');

const LINK_PREVIEW_RE = /<LinkPreview\b[^>]*\burl=["']([^"']+)["']/g;
const CARD_IMAGE_WIDTH = 1664;

const EXT_BY_TYPE = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
};

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  reg: '®',
  copy: '©',
  trade: '™',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

function decodeHtmlEntities(str) {
  if (!str || !str.includes('&')) return str;
  return str.replace(/&(#x[\da-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, entity) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[entity] ?? m;
  });
}

function parseAttributes(tag) {
  const attrs = {};
  const attrRe = /([a-zA-Z_:@-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const m of tag.matchAll(attrRe)) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeHtmlEntities(val).trim();
  }
  return attrs;
}

function resolveHttpUrl(raw, baseUrl) {
  if (!raw) return '';
  try {
    const resolved = new URL(raw, baseUrl);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      return resolved.href;
    }
  } catch {
    // Ignore malformed URLs
  }
  return '';
}

function parseJsonLd(html) {
  const result = { title: '', description: '', image: '', author: '', publisher: '' };
  const scriptRe = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const pickAuthorName = (val) => {
    if (!val) return '';
    if (typeof val === 'string') return val;
    if (Array.isArray(val)) return pickAuthorName(val[0]);
    if (typeof val === 'object' && typeof val.name === 'string') return val.name;
    return '';
  };

  for (const m of html.matchAll(scriptRe)) {
    try {
      const data = JSON.parse(m[1]);
      const items = Array.isArray(data)
        ? data
        : Array.isArray(data['@graph'])
          ? data['@graph']
          : [data];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        result.title ||=
          typeof item.headline === 'string'
            ? item.headline
            : typeof item.name === 'string'
              ? item.name
              : '';
        result.description ||= typeof item.description === 'string' ? item.description : '';
        if (!result.image && item.image) {
          const img = Array.isArray(item.image) ? item.image[0] : item.image;
          result.image =
            typeof img === 'string' ? img : typeof img?.url === 'string' ? img.url : '';
        }
        result.author ||= pickAuthorName(item.author);
        result.publisher ||= pickAuthorName(item.publisher);
      }
    } catch {
      // Ignore invalid JSON-LD blocks
    }
  }
  return result;
}

function extractMetadata(html, pageUrl) {
  const metas = new Map();
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttributes(m[0]);
    const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
    const content = attrs.content || attrs.value || '';
    if (key && content && !metas.has(key)) {
      metas.set(key, content);
    }
  }

  const icons = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = parseAttributes(m[0]);
    const rel = (attrs.rel || '').toLowerCase().split(/\s+/);
    const href = resolveHttpUrl(attrs.href, pageUrl);
    if (!href) continue;
    if (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')) {
      icons.push({ href, score: 3 });
    } else if (rel.includes('fluid-icon')) {
      icons.push({ href, score: 2 });
    } else if (rel.includes('icon') || (rel.includes('shortcut') && rel.includes('icon'))) {
      const isSvg = href.toLowerCase().endsWith('.svg');
      const isPng = href.toLowerCase().endsWith('.png');
      icons.push({ href, score: isSvg ? 2 : isPng ? 1 : 0 });
    }
  }
  icons.sort((a, b) => b.score - a.score);

  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const rawHtmlTitle = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim())
    : '';

  const ld = parseJsonLd(html);

  const title =
    metas.get('og:title') || metas.get('twitter:title') || ld.title || rawHtmlTitle || '';
  const description =
    metas.get('og:description') ||
    metas.get('twitter:description') ||
    metas.get('description') ||
    ld.description ||
    '';
  const image = resolveHttpUrl(
    metas.get('og:image:secure_url') ||
      metas.get('og:image') ||
      metas.get('twitter:image:src') ||
      metas.get('twitter:image') ||
      ld.image,
    pageUrl
  );
  const rawAuthor = metas.get('author') || metas.get('article:author') || ld.author || '';
  const author = /^https?:\/\//i.test(rawAuthor) ? '' : rawAuthor;
  const hostname = new URL(pageUrl).hostname.replace(/^www\./, '');
  const publisher =
    metas.get('og:site_name') || metas.get('application-name') || ld.publisher || hostname;
  const logo = icons[0]?.href || resolveHttpUrl('/favicon.ico', pageUrl);
  const logoFavicon = resolveHttpUrl('/favicon.ico', pageUrl);

  return { title, description, image, logo, logoFavicon, publisher, author };
}

function walkPostFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkPostFiles(full, out);
    else if (/\.(md|mdx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function collectUrls() {
  const urls = new Set();
  if (!fs.existsSync(postsDir)) return urls;
  for (const file of walkPostFiles(postsDir)) {
    const content = fs.readFileSync(file, 'utf8');
    for (const m of content.matchAll(LINK_PREVIEW_RE)) {
      urls.add(m[1]);
    }
  }
  return urls;
}

async function fetchHtml(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; AstroLinkPreview/1.0)',
      accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { html: await res.text(), url: res.url };
}

async function fetchImage(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
    headers: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      accept: 'image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8,*/*;q=0.5',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const type = (res.headers.get('content-type') || '').split(';')[0].trim();
  const ext = EXT_BY_TYPE[type] || path.extname(new URL(res.url).pathname) || '.bin';
  return { buf, ext };
}

async function localizeEntry(entry, label) {
  fs.mkdirSync(previewsDir, { recursive: true });

  if (entry.image && /^https?:\/\//.test(entry.image)) {
    entry.imageSource = entry.image;
    try {
      const { buf } = await fetchImage(entry.image);
      const meta = await sharp(buf).metadata();
      const name = `${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16)}.webp`;
      await sharp(buf)
        .resize({ width: CARD_IMAGE_WIDTH, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(path.join(previewsDir, name));
      entry.image = `/assets/images/previews/${name}`;
      entry.imageWidth = meta.width;
      entry.imageHeight = meta.height;
      console.log(`[previews] img  ${label} -> ${entry.image} (${meta.width}x${meta.height})`);
    } catch (err) {
      console.warn(`[previews] img FAIL ${label}: ${err.message} (clearing remote URL under CSP)`);
      entry.image = '';
      delete entry.imageWidth;
      delete entry.imageHeight;
    }
  }

  for (const field of ['logo', 'logoFavicon']) {
    if (!entry[field] || !/^https?:\/\//.test(entry[field])) continue;
    entry[`${field}Source`] = entry[field];
    try {
      const { buf, ext } = await fetchImage(entry[field]);
      const name = `${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16)}${ext}`;
      fs.writeFileSync(path.join(previewsDir, name), buf);
      entry[field] = `/assets/images/previews/${name}`;
      try {
        const meta = await sharp(buf).metadata();
        if (meta.width) {
          entry[`${field}Width`] = meta.width;
          entry[`${field}Height`] = meta.height;
        }
      } catch {
        // Ignore decode failure for non-raster logos (e.g. ico/svg edge cases).
      }
      console.log(`[previews] logo ${label} -> ${entry[field]}`);
    } catch (err) {
      console.warn(`[previews] logo FAIL ${label}: ${err.message} (clearing remote URL under CSP)`);
      entry[field] = '';
      delete entry[`${field}Width`];
      delete entry[`${field}Height`];
    }
  }
}

async function healEntry(entry, label) {
  fs.mkdirSync(previewsDir, { recursive: true });
  for (const field of ['image', 'logo', 'logoFavicon']) {
    const local = entry[field];
    if (!local || !local.startsWith('/assets/images/previews/')) continue;
    if (fs.existsSync(path.join(previewsDir, path.basename(local)))) continue;
    const source = entry[`${field}Source`];
    if (!source) {
      console.warn(
        `[previews] ${label}: ${local} missing from .cache/previews and no source recorded; run \`npm run fetch:previews\``
      );
      continue;
    }
    try {
      const { buf, ext } = await fetchImage(source);
      const sha = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
      const name = field === 'image' ? `${sha}.webp` : `${sha}${ext}`;
      if (name !== path.basename(local)) {
        console.warn(
          `[previews] ${label}: ${source} no longer serves ${path.basename(local)} (got ${name}); run \`npm run fetch:previews\``
        );
        continue;
      }
      if (field === 'image') {
        await sharp(buf)
          .resize({ width: CARD_IMAGE_WIDTH, withoutEnlargement: true })
          .webp({ quality: 80 })
          .toFile(path.join(previewsDir, name));
      } else {
        fs.writeFileSync(path.join(previewsDir, name), buf);
      }
      console.log(`[previews] refill ${label} -> ${local}`);
    } catch (err) {
      console.warn(`[previews] refill FAIL ${label}: ${err.message}`);
    }
  }
}

export default async function fetchLinkPreviews({ refresh = true } = {}) {
  const urls = collectUrls();
  if (!urls.size) {
    console.log('[previews] no LinkPreview URLs found in posts');
  }

  const cacheExists = fs.existsSync(outFile);
  const seedFile = cacheExists ? outFile : baselineFile;
  const existing = fs.existsSync(seedFile) ? JSON.parse(fs.readFileSync(seedFile, 'utf8')) : {};
  const before = JSON.stringify(existing);

  for (const url of urls) {
    if (!refresh && existing[url]) {
      await healEntry(existing[url], url);
      continue;
    }
    try {
      const { html, url: finalUrl } = await fetchHtml(url);
      const meta = extractMetadata(html, finalUrl);
      existing[url] = meta;
      console.log(`[previews] ok   ${url} -> ${meta.title || '(no title)'}`);
    } catch (err) {
      console.warn(`[previews] FAIL ${url}: ${err.message}`);
      if (existing[url]) console.warn('[previews]        keeping previous entry');
    }
  }

  for (const key of Object.keys(existing)) {
    if (!urls.has(key)) {
      delete existing[key];
      console.log(`[previews] removed ${key}`);
    }
  }

  for (const [url, entry] of Object.entries(existing)) {
    await localizeEntry(entry, url);
  }

  const serialized = `${JSON.stringify(existing, null, 2)}\n`;
  if (!cacheExists || JSON.stringify(existing) !== before) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, serialized);
    console.log(`[previews] wrote ${path.relative(root, outFile)}`);
  }
  if (refresh) {
    const prevBaseline = fs.existsSync(baselineFile) ? fs.readFileSync(baselineFile, 'utf8') : '';
    if (prevBaseline !== serialized) {
      fs.mkdirSync(path.dirname(baselineFile), { recursive: true });
      fs.writeFileSync(baselineFile, serialized);
      console.log(`[previews] wrote ${path.relative(root, baselineFile)}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fetchLinkPreviews({ refresh: true }).catch((err) => {
    console.error(`[previews] ${err.stack || err.message}`);
    process.exit(1);
  });
}
