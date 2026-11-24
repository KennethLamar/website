/*
 * Fetch YouTube video poster images (hqdefault.jpg -> WebP quality 80) into
 * .cache/yt/<id>.webp for every video referenced in src/content/posts.
 * Existing cached files are reused offline; network failures fall back cleanly.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const POSTS_DIR = path.join(ROOT, 'src', 'content', 'posts');
const CACHE_DIR = path.join(ROOT, '.cache', 'yt');
const WEBP_QUALITY = 80;
const YT_COMPONENT = /<YouTube\b[^>]*\bid=["']([A-Za-z0-9-_]{11})["']/g;

function walkPostFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkPostFiles(full, out);
    else if (/\.(md|mdx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function collectVideoIds() {
  const ids = new Set();
  if (!fs.existsSync(POSTS_DIR)) return [];
  for (const file of walkPostFiles(POSTS_DIR)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(YT_COMPONENT)) ids.add(m[1]);
  }
  return [...ids];
}

async function fetchOne(id) {
  const dest = path.join(CACHE_DIR, `${id}.webp`);
  const res = await fetch(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1000) throw new Error('suspiciously small response');
  const webp = await sharp(buf).webp({ quality: WEBP_QUALITY }).toBuffer();
  fs.writeFileSync(dest, webp);
}

export default async function fetchYtThumbnails() {
  const ids = collectVideoIds();
  if (ids.length === 0) return 0;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const missing = ids.filter((id) => !fs.existsSync(path.join(CACHE_DIR, `${id}.webp`)));
  let fetched = 0;
  for (const id of missing) {
    try {
      await fetchOne(id);
      fetched++;
      console.log(`[yt-thumbnails] cached ${id}.webp`);
    } catch (err) {
      console.warn(`[yt-thumbnails] ${id}: ${err.message} — keeping remote URL`);
    }
  }
  console.log(
    `[yt-thumbnails] ${ids.length} video(s), ${fetched} fetched, ${ids.length - missing.length} cached`
  );
  return fetched;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fetchYtThumbnails().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
