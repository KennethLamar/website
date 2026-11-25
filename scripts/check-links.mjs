/*
 * Periodic external link-rot checker with Wayback Machine lookup for dead URLs.
 *
 * Scans src/content/posts/, src/data/navigation.json, public/projects/, and src/pages/.
 *
 * Usage:
 *   npm run check:links -- [--limit N] [--concurrency N] [--timeout MS] [--warn-only]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IGNORED_HOSTS = new Set([
  'kennethmlamar.com',
  'www.kennethmlamar.com',
  'localhost',
  '127.0.0.1',
  'www.w3.org',
  'schema.org',
  'jsonfeed.org',
  'sitemaps.org',
  'www.sitemaps.org',
  'example.com',
  'example.org',
]);

function printHelp() {
  console.log(`Usage:
  npm run check:links -- [options]

Options:
  --limit <n>         Check at most N unique URLs
  --concurrency <n>   Number of concurrent checks (default: 6)
  --timeout <ms>      Per-request timeout in ms (default: 15000)
  --warn-only         Exit 0 even when dead links are found
  -h, --help          Show this help message`);
}

function parseArgs(argv) {
  const opts = {
    limit: Infinity,
    concurrency: 6,
    timeout: 15000,
    warnOnly: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--warn-only') {
      opts.warnOnly = true;
    } else if (arg === '--limit' && argv[i + 1]) {
      const n = Number(argv[i + 1]);
      if (!Number.isInteger(n) || n <= 0) throw new Error(`Invalid --limit "${argv[i + 1]}"`);
      opts.limit = n;
      i += 1;
    } else if (arg === '--concurrency' && argv[i + 1]) {
      const n = Number(argv[i + 1]);
      if (!Number.isInteger(n) || n <= 0) throw new Error(`Invalid --concurrency "${argv[i + 1]}"`);
      opts.concurrency = n;
      i += 1;
    } else if (arg === '--timeout' && argv[i + 1]) {
      const n = Number(argv[i + 1]);
      if (!Number.isFinite(n) || n <= 0) throw new Error(`Invalid --timeout "${argv[i + 1]}"`);
      opts.timeout = n;
      i += 1;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return opts;
}

function walkFiles(dir, matcher, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, matcher, out);
    else if (matcher.test(entry.name)) out.push(full);
  }
  return out;
}

function cleanUrl(raw) {
  let url = raw.replace(/[.,;:!?'"`]+$/, '');
  while (url.endsWith(')')) {
    const opens = (url.match(/\(/g) || []).length;
    const closes = (url.match(/\)/g) || []).length;
    if (closes > opens) url = url.slice(0, -1);
    else break;
  }
  return url;
}

function collectExternalUrls() {
  const sources = [
    ...walkFiles(path.join(root, 'src', 'content', 'posts'), /\.(md|mdx)$/i),
    ...walkFiles(path.join(root, 'src', 'pages'), /\.(astro|ts|js|html)$/i),
    ...walkFiles(path.join(root, 'public', 'projects'), /\.html$/i),
    path.join(root, 'src', 'data', 'navigation.json'),
  ].filter((p) => fs.existsSync(p));

  const map = new Map();
  for (const file of sources) {
    const rel = path.relative(root, file).replaceAll('\\', '/');
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/https?:\/\/[^\s<>"'`)\]]+(?:\)[^\s<>"'`)\]]*)?/gi)) {
      const candidate = cleanUrl(m[0]);
      let parsed;
      try {
        parsed = new URL(candidate);
      } catch {
        continue;
      }
      if (IGNORED_HOSTS.has(parsed.hostname.toLowerCase())) continue;
      if (parsed.hostname.includes('${')) continue;
      if (!map.has(candidate)) map.set(candidate, new Set());
      map.get(candidate).add(rel);
    }
  }

  return Array.from(map.entries()).map(([url, files]) => ({
    url,
    files: Array.from(files),
  }));
}

async function fetchStatus(url, method, timeoutMs) {
  const res = await fetch(url, {
    method,
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'user-agent': USER_AGENT,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });
  await res.body?.cancel().catch(() => {});
  return res.status;
}

async function checkSingleUrl(url, timeoutMs) {
  let status = null;
  let error = null;

  try {
    status = await fetchStatus(url, 'HEAD', timeoutMs);
  } catch (err) {
    error = err.message;
  }

  if (status === null || status === 400 || status === 403 || status === 405 || status === 501) {
    try {
      status = await fetchStatus(url, 'GET', timeoutMs);
      error = null;
    } catch (err) {
      if (status === null) error = err.message;
    }
  }

  if (status !== null && status >= 200 && status < 400) {
    return { status, kind: 'ok', error: null };
  }
  if (status === 403 || status === 429 || status === 999) {
    return { status, kind: 'bot_blocked', error };
  }
  return { status, kind: 'dead', error };
}

async function lookupWayback(url, timeoutMs) {
  try {
    const api = `https://archive.org/wayback/available?url=${encodeURIComponent(url)}`;
    const res = await fetch(api, { signal: AbortSignal.timeout(Math.min(timeoutMs, 10000)) });
    if (!res.ok) return null;
    const data = await res.json();
    const closest = data?.archived_snapshots?.closest;
    return closest?.available && closest.url ? closest.url : null;
  } catch {
    return null;
  }
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  const results = new Array(items.length);
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const allTargets = collectExternalUrls();
  const targets = Number.isFinite(opts.limit) ? allTargets.slice(0, opts.limit) : allTargets;
  console.log(
    `[check:links] checking ${targets.length} unique external URL(s) (of ${allTargets.length})...`
  );

  const checked = await runPool(targets, opts.concurrency, async (target) => {
    const outcome = await checkSingleUrl(target.url, opts.timeout);
    if (outcome.kind === 'ok') {
      console.log(`  OK   [${outcome.status}] ${target.url}`);
      return { ...target, ...outcome, wayback: null };
    }
    if (outcome.kind === 'bot_blocked') {
      console.warn(
        `  WARN [${outcome.status}] ${target.url} (bot-blocked/rate-limited; in ${target.files.join(', ')})`
      );
      return { ...target, ...outcome, wayback: null };
    }
    const wayback = await lookupWayback(target.url, opts.timeout);
    const reason = outcome.status !== null ? `HTTP ${outcome.status}` : outcome.error || 'error';
    console.error(
      `  DEAD [${reason}] ${target.url} (in ${target.files.join(', ')})${wayback ? `\n       Wayback: ${wayback}` : ''}`
    );
    return { ...target, ...outcome, wayback };
  });

  const okCount = checked.filter((r) => r.kind === 'ok').length;
  const blockedCount = checked.filter((r) => r.kind === 'bot_blocked').length;
  const deadCount = checked.filter((r) => r.kind === 'dead').length;

  console.log(
    `[check:links] summary: ${okCount} ok, ${blockedCount} bot-blocked, ${deadCount} dead.`
  );

  if (deadCount > 0 && !opts.warnOnly) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`[check:links] ${err.message}`);
    process.exit(1);
  });
}
