/*
 * Link preview fetcher
 *
 * Collects URLs used with <LinkPreview url="..." /> in src/content/posts/*.{md,mdx},
 * fetches each page, extracts metadata with metascraper, and writes
 * .cache/link-previews.json (gitignored; refetched on a fresh clone).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import createMetascraper from 'metascraper';
import metascraperAmazon from 'metascraper-amazon';
import metascraperAuthor from 'metascraper-author';
import metascraperClearbit from 'metascraper-clearbit';
import metascraperDate from 'metascraper-date';
import metascraperDescription from 'metascraper-description';
import metascraperImage from 'metascraper-image';
import metascraperLogo from 'metascraper-logo';
import metascraperLogoFavicon from 'metascraper-logo-favicon';
import metascraperPublisher from 'metascraper-publisher';
import metascraperSoundcloud from 'metascraper-soundcloud';
import metascraperSpotify from 'metascraper-spotify';
import metascraperTitle from 'metascraper-title';
import metascraperUrl from 'metascraper-url';
import metascraperYoutube from 'metascraper-youtube';
import sharp from 'sharp';

const metascraper = createMetascraper([
  metascraperYoutube(),
  metascraperAmazon(),
  metascraperSpotify(),
  metascraperSoundcloud(),
  metascraperTitle(),
  metascraperUrl(),
  metascraperAuthor(),
  metascraperDate(),
  metascraperDescription(),
  metascraperImage(),
  metascraperLogo(),
  metascraperLogoFavicon(),
  metascraperPublisher(),
  metascraperClearbit(),
]);

const root = path.resolve(import.meta.dirname, '..');
const postsDir = path.join(root, 'src', 'content', 'posts');
const outFile = path.join(root, '.cache', 'link-previews.json');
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

function pick(meta) {
  return {
    title: meta.title || '',
    description: meta.description || '',
    image: meta.image || '',
    logo: meta.logo || '',
    logoFavicon: meta.logoFavicon || '',
    publisher: meta.publisher || '',
    author: meta.author || '',
  };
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
  const ext =
    EXT_BY_TYPE[type] || path.extname(new URL(res.url).pathname) || '.bin';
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
      console.warn(`[previews] img FAIL ${label}: ${err.message} (keeping remote URL)`);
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
      console.warn(`[previews] logo FAIL ${label}: ${err.message} (keeping remote URL)`);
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

  const existing = fs.existsSync(outFile)
    ? JSON.parse(fs.readFileSync(outFile, 'utf8'))
    : {};
  const before = JSON.stringify(existing);

  for (const url of urls) {
    if (!refresh && existing[url]) {
      await healEntry(existing[url], url);
      continue;
    }
    try {
      const { html, url: finalUrl } = await fetchHtml(url);
      const meta = await metascraper({ html, url: finalUrl });
      existing[url] = pick(meta);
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

  if (JSON.stringify(existing) !== before) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(existing, null, 2) + '\n');
    console.log(`[previews] wrote ${path.relative(root, outFile)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fetchLinkPreviews({ refresh: true }).catch((err) => {
    console.error(`[previews] ${err.stack || err.message}`);
    process.exit(1);
  });
}
