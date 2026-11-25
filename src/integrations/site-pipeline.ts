import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import type { AstroIntegration } from 'astro';
import { transform as transformCss } from 'lightningcss';
import { minifySync as minifyJs } from 'rolldown/utils';
import { checkPhotoLocations } from '../../scripts/check-photo-location.mjs';
import fetchLinkPreviews from '../../scripts/fetch-previews.mjs';
import fetchYtThumbnails from '../../scripts/fetch-yt-thumbnails.mjs';

const VIRTUAL_KATEX_CSS_ID = 'virtual:katex-css.css';
const RESOLVED_KATEX_CSS_ID = '\0' + VIRTUAL_KATEX_CSS_ID;

function loadWoff2KatexCss(rootDir: string): string {
  const katexCssPath = path.join(rootDir, 'node_modules', 'katex', 'dist', 'katex.min.css');
  const css = fs.readFileSync(katexCssPath, 'utf8');
  return css
    .replace(/font-display:\s*block/g, 'font-display:swap')
    .replace(/src:([^;]+)/g, (_m, list: string) => {
      const woff2 = list
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.includes('.woff2)'));
      return `src:${woff2.join(',')}`;
    })
    .replace(/url\(\s*fonts\//g, 'url(katex/dist/fonts/');
}

const COMPRESSED_EXTENSIONS = new Set([
  'html',
  'xml',
  'json',
  'css',
  'js',
  'mjs',
  'txt',
  'svg',
  'webmanifest',
  'md',
  'csv',
  'yml',
  'yaml',
]);

const MIME_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

function syncDir(fromDir: string, toDir: string, allowedFiles?: Set<string>): void {
  if (!fs.existsSync(fromDir)) return;
  fs.mkdirSync(toDir, { recursive: true });
  for (const file of fs.readdirSync(fromDir)) {
    if (allowedFiles && !allowedFiles.has(file)) continue;
    const src = path.join(fromDir, file);
    const dest = path.join(toDir, file);
    if (!fs.statSync(src).isFile()) continue;
    fs.writeFileSync(dest, fs.readFileSync(src));
  }
}

function collectReferencedCacheAssets(distDir: string): {
  yt: Set<string>;
  previews: Set<string>;
  diagrams: Set<string>;
} {
  const yt = new Set<string>();
  const previews = new Set<string>();
  const diagrams = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(html|xml)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8');
        for (const m of text.matchAll(/\/assets\/images\/yt\/([^\s"'<>]+)/g)) {
          yt.add(m[1]);
        }
        for (const m of text.matchAll(/\/assets\/images\/previews\/([^\s"'<>]+)/g)) {
          previews.add(m[1]);
        }
        for (const m of text.matchAll(/\/assets\/images\/diagrams\/([^\s"'<>]+)/g)) {
          diagrams.add(m[1]);
        }
      }
    }
  };
  walk(distDir);
  return { yt, previews, diagrams };
}

const MAX_CF_PAGES_FILE_BYTES = 25 * 1024 * 1024;

function checkAssetSizeLimit(distDir: string): void {
  const oversized: Array<{ file: string; bytes: number }> = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const size = fs.statSync(full).size;
        if (size >= MAX_CF_PAGES_FILE_BYTES) {
          oversized.push({ file: path.relative(distDir, full), bytes: size });
        }
      }
    }
  };
  walk(distDir);
  if (oversized.length > 0) {
    const details = oversized
      .map((o) => `  - ${o.file} (${(o.bytes / (1024 * 1024)).toFixed(2)} MiB)`)
      .join('\n');
    throw new Error(`Cloudflare Pages 25 MiB per-file limit exceeded in dist/:\n${details}`);
  }
}

const JS_SCRIPT_TYPES = new Set(['', 'text/javascript', 'application/javascript', 'module']);

function minifyInlineScript(attrs: string, body: string): string {
  if (!body.trim() || /\bsrc\s*=/i.test(attrs)) return body;
  const typeMatch = attrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const scriptType = (typeMatch?.[1] ?? typeMatch?.[2] ?? typeMatch?.[3] ?? '')
    .trim()
    .toLowerCase();

  if (
    scriptType === 'application/ld+json' ||
    scriptType === 'importmap' ||
    scriptType === 'speculationrules'
  ) {
    try {
      return JSON.stringify(JSON.parse(body));
    } catch {
      return body;
    }
  }
  if (!JS_SCRIPT_TYPES.has(scriptType)) return body;

  try {
    const filename = scriptType === 'module' ? 'inline.mjs' : 'inline.js';
    const result = minifyJs(filename, body, {
      compress: true,
      mangle: { toplevel: scriptType === 'module' },
    });
    if (result.errors && result.errors.length > 0) return body;
    const code = result.code.trim().replace(/<\/(script)/gi, '<\\/$1');
    return code || body;
  } catch {
    return body;
  }
}

function minifyInlineStyle(body: string): string {
  if (!body.trim()) return body;
  try {
    const { code } = transformCss({
      filename: 'inline.css',
      code: Buffer.from(body),
      minify: true,
      errorRecovery: true,
    });
    return Buffer.from(code).toString('utf8').trim();
  } catch {
    return body;
  }
}

function minifyHtmlAssets(distDir: string): void {
  let filesUpdated = 0;
  let bytesSaved = 0;

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.name.endsWith('.html')) continue;

      const original = fs.readFileSync(full, 'utf8');
      let minified = original.replace(
        /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
        (_m, attrs: string, body: string) =>
          `<script${attrs}>${minifyInlineScript(attrs, body)}</script>`
      );
      minified = minified.replace(
        /<style\b([^>]*)>([\s\S]*?)<\/style>/gi,
        (_m, attrs: string, body: string) => `<style${attrs}>${minifyInlineStyle(body)}</style>`
      );

      if (minified !== original) {
        fs.writeFileSync(full, minified);
        filesUpdated += 1;
        bytesSaved += Buffer.byteLength(original) - Buffer.byteLength(minified);
      }
    }
  };

  walk(distDir);
  if (filesUpdated > 0) {
    console.log(
      `[minify] minified inline scripts/styles in ${filesUpdated} HTML file(s) (-${(bytesSaved / 1024).toFixed(1)} kB)`
    );
  }
}

function compressTextAssets(distDir: string): void {
  let count = 0;
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (/\.(br|gz)$/.test(entry.name)) continue;
      const ext = path.extname(entry.name).slice(1).toLowerCase();
      if (!COMPRESSED_EXTENSIONS.has(ext)) continue;

      const data = fs.readFileSync(full);
      fs.writeFileSync(
        `${full}.br`,
        zlib.brotliCompressSync(data, {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
          },
        })
      );
      fs.writeFileSync(`${full}.gz`, zlib.gzipSync(data, { level: zlib.constants.Z_MAX_LEVEL }));
      count += 1;
    }
  };
  walk(distDir);
  console.log(`[compress] pre-compressed ${count} text asset(s) (.br + .gz)`);
}

function serveStaticFile(res: import('node:http').ServerResponse, filePath: string): boolean {
  try {
    if (!fs.statSync(filePath).isFile()) return false;
    const ext = path.extname(filePath).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    fs.createReadStream(filePath).pipe(res);
    return true;
  } catch {
    return false;
  }
}

export default function sitePipeline(): AstroIntegration {
  const rootDir = process.cwd();

  return {
    name: 'site-pipeline',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'katex-woff2-css',
                resolveId(id) {
                  if (id === VIRTUAL_KATEX_CSS_ID || id.startsWith(`${VIRTUAL_KATEX_CSS_ID}?`)) {
                    return `\0${id}`;
                  }
                },
                load(id) {
                  if (id === RESOLVED_KATEX_CSS_ID || id.startsWith(`${RESOLVED_KATEX_CSS_ID}?`)) {
                    return loadWoff2KatexCss(rootDir);
                  }
                },
              },
            ],
          },
        });
      },

      'astro:server:setup': async ({ server }) => {
        if (process.env.ASTRO_OFFLINE === '1') {
          console.log('[offline] skipping external thumbnail/preview fetches');
        } else {
          await fetchYtThumbnails().catch((err) =>
            console.warn(`[yt-thumbnails] skipped: ${err.message}`)
          );
          await fetchLinkPreviews({ refresh: false }).catch((err) =>
            console.warn(`[previews] skipped: ${err.message}`)
          );
        }

        server.middlewares.use((req, res, next) => {
          const rawUrl = (req.url || '').split('?')[0];
          const urlPath = decodeURIComponent(rawUrl);

          const mounts: Array<[string, string]> = [
            ['/assets/images/yt/', path.join(rootDir, '.cache', 'yt')],
            ['/assets/images/previews/', path.join(rootDir, '.cache', 'previews')],
            ['/assets/images/diagrams/', path.join(rootDir, '.cache', 'diagrams')],
          ];

          for (const [prefix, baseDir] of mounts) {
            if (!urlPath.startsWith(prefix)) continue;
            const rel = urlPath.slice(prefix.length);
            const target = path.resolve(baseDir, rel);
            if (!target.startsWith(path.resolve(baseDir) + path.sep)) continue;
            if (serveStaticFile(res, target)) return;
          }

          if (urlPath === '/ai/sms-blue-coin-tracker.html') {
            const trackerFile = path.join(
              rootDir,
              'public',
              'ai',
              'sms-blue-coin-tracker',
              'index.html'
            );
            if (serveStaticFile(res, trackerFile)) return;
          }

          next();
        });
      },

      'astro:build:start': async () => {
        await checkPhotoLocations(rootDir);
        if (process.env.ASTRO_OFFLINE === '1') {
          console.log('[offline] skipping external thumbnail/preview fetches');
          return;
        }
        await fetchYtThumbnails().catch((err) =>
          console.warn(`[yt-thumbnails] skipped: ${err.message}`)
        );
        await fetchLinkPreviews({ refresh: false }).catch((err) =>
          console.warn(`[previews] skipped: ${err.message}`)
        );
      },

      'astro:build:done': async ({ dir }) => {
        const distDir = fileURLToPath(dir);
        const refs = collectReferencedCacheAssets(distDir);

        syncDir(
          path.join(rootDir, '.cache', 'yt'),
          path.join(distDir, 'assets', 'images', 'yt'),
          refs.yt
        );
        syncDir(
          path.join(rootDir, '.cache', 'previews'),
          path.join(distDir, 'assets', 'images', 'previews'),
          refs.previews
        );
        syncDir(
          path.join(rootDir, '.cache', 'diagrams'),
          path.join(distDir, 'assets', 'images', 'diagrams'),
          refs.diagrams
        );

        const trackerIndex = path.join(distDir, 'ai', 'sms-blue-coin-tracker', 'index.html');
        if (fs.existsSync(trackerIndex)) {
          fs.writeFileSync(
            path.join(distDir, 'ai', 'sms-blue-coin-tracker.html'),
            fs.readFileSync(trackerIndex)
          );
        }

        minifyHtmlAssets(distDir);

        try {
          const pagefind = await import('pagefind');
          try {
            const { index } = await pagefind.createIndex();
            if (index) {
              await index.addDirectory({ path: distDir });
              await index.writeFiles({ outputPath: path.join(distDir, 'pagefind') });
              console.log('[pagefind] built search index at dist/pagefind/');
            }
          } finally {
            await pagefind.close();
          }
        } catch (err) {
          console.warn(`[pagefind] skipped: ${err instanceof Error ? err.message : String(err)}`);
        }

        compressTextAssets(distDir);
        checkAssetSizeLimit(distDir);
      },
    },
  };
}
