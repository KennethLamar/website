import fs from 'node:fs';
import path from 'node:path';

export interface ProjectLink {
  label: string;
  url: string;
  external: boolean;
}

export interface ProjectEntry {
  slug: string;
  title: string;
  description?: string;
  url: string;
  image?: string;
  imageAlt?: string;
  tags: string[];
  links: ProjectLink[];
  order?: number;
}

const PREVIEW_FILENAMES = [
  'preview.webp',
  'preview.png',
  'preview.jpg',
  'preview.jpeg',
  'preview.svg',
  'cover.webp',
  'cover.png',
  'cover.jpg',
  'cover.jpeg',
  'cover.svg',
];

const SITE_HOSTNAMES = new Set(['kennethmlamar.com', 'www.kennethmlamar.com']);

function humanizeSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function decodeHtmlEntities(value: string): string {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'")
    .replaceAll('&#x27;', "'")
    .replaceAll('&nbsp;', ' ');
}

function parseAttributes(tagText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of tagText.matchAll(/([a-zA-Z0-9:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/g)) {
    const key = m[1].toLowerCase();
    const rawVal = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeHtmlEntities(rawVal).trim();
  }
  return attrs;
}

function getMetaContents(html: string): Map<string, string> {
  const metas = new Map<string, string>();
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttributes(m[0]);
    const content = attrs.content;
    if (!content) continue;
    const key = (attrs.property || attrs.name || '').toLowerCase();
    if (key && !metas.has(key)) {
      metas.set(key, content);
    }
  }
  return metas;
}

function getRelatedLinks(html: string): ProjectLink[] {
  const extra: ProjectLink[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = parseAttributes(m[0]);
    const relTokens = (attrs.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!relTokens.includes('related') || !attrs.href) continue;
    const href = attrs.href.trim();
    const external = /^https?:\/\//i.test(href) && !isSameSiteUrl(href);
    extra.push({
      label: attrs.title || 'Related',
      url: href,
      external,
    });
  }
  return extra;
}

function isSameSiteUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return SITE_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function normalizeLinkUrl(rawUrl: string, projectUrl: string): ProjectLink | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    if (isSameSiteUrl(trimmed)) {
      const parsed = new URL(trimmed);
      return {
        label: 'Link',
        url: `${parsed.pathname}${parsed.search}${parsed.hash}`,
        external: false,
      };
    }
    return { label: 'Link', url: trimmed, external: true };
  }
  if (trimmed.startsWith('/')) {
    return { label: 'Link', url: trimmed, external: false };
  }
  const base = projectUrl.endsWith('/') ? projectUrl : `${path.posix.dirname(projectUrl)}/`;
  const resolved = path.posix.normalize(`${base}${trimmed}`);
  return { label: 'Link', url: resolved, external: false };
}

function resolveProjectImage(
  rawImage: string | undefined,
  projectUrl: string,
  projectDir: string | null,
  publicDir: string
): string | undefined {
  let candidate = rawImage?.trim();

  if (!candidate && projectDir) {
    const fallbackFile = PREVIEW_FILENAMES.find((name) =>
      fs.existsSync(path.join(projectDir, name))
    );
    if (fallbackFile) {
      candidate = fallbackFile;
    }
  }

  if (!candidate) return undefined;

  if (/^https?:\/\//i.test(candidate)) {
    if (!isSameSiteUrl(candidate)) {
      // External hosts are blocked by default CSP `img-src`; skip remote preview images.
      return undefined;
    }
    candidate = new URL(candidate).pathname;
  }

  if (candidate.startsWith('/')) {
    const localFile = path.join(publicDir, candidate.replace(/^\/+/, ''));
    return fs.existsSync(localFile) ? candidate : undefined;
  }

  if (!projectDir) return undefined;
  const cleanRel = candidate.replace(/^\.\//, '');
  const localFile = path.resolve(projectDir, cleanRel);
  if (!localFile.startsWith(path.resolve(projectDir) + path.sep) || !fs.existsSync(localFile)) {
    return undefined;
  }

  const base = projectUrl.endsWith('/') ? projectUrl : `${path.posix.dirname(projectUrl)}/`;
  return path.posix.normalize(`${base}${cleanRel}`);
}

function addProjectLinks(
  projectUrl: string,
  opts: {
    repoUrl?: string;
    postUrl?: string;
    extraLinks?: ProjectLink[];
  }
): ProjectLink[] {
  const links: ProjectLink[] = [];
  const seen = new Set([projectUrl]);

  const pushNormalized = (raw: string | undefined, label: string) => {
    if (!raw) return;
    const norm = normalizeLinkUrl(raw, projectUrl);
    if (!norm || seen.has(norm.url)) return;
    seen.add(norm.url);
    links.push({ label, url: norm.url, external: norm.external });
  };

  pushNormalized(opts.postUrl, 'Write-up');
  pushNormalized(opts.repoUrl, 'Source');

  for (const extra of opts.extraLinks ?? []) {
    if (!seen.has(extra.url)) {
      seen.add(extra.url);
      links.push(extra);
    }
  }

  return links;
}

function parsePublicHtmlProject(
  filePath: string,
  slug: string,
  projectUrl: string,
  projectDir: string | null,
  publicDir: string
): ProjectEntry {
  const html = fs.readFileSync(filePath, 'utf8');
  const metas = getMetaContents(html);

  const titleTagMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const rawTitle =
    metas.get('og:title') ||
    (titleTagMatch ? decodeHtmlEntities(titleTagMatch[1]).replace(/\s+/g, ' ').trim() : '') ||
    (h1Match
      ? decodeHtmlEntities(h1Match[1].replace(/<[^>]+>/g, ''))
          .replace(/\s+/g, ' ')
          .trim()
      : '') ||
    humanizeSlug(slug);

  const description = metas.get('description') || metas.get('og:description') || undefined;
  const rawImage = metas.get('og:image') || metas.get('twitter:image');
  const image = resolveProjectImage(rawImage, projectUrl, projectDir, publicDir);
  const imageAlt = image ? metas.get('og:image:alt') || rawTitle : undefined;

  const keywordsRaw = metas.get('keywords') || '';
  const tags = keywordsRaw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const orderRaw = metas.get('project:order');
  const order = orderRaw !== undefined && /^\d+$/.test(orderRaw) ? Number(orderRaw) : undefined;

  const links = addProjectLinks(projectUrl, {
    repoUrl: metas.get('project:repo'),
    postUrl: metas.get('project:post'),
    extraLinks: getRelatedLinks(html),
  });

  return {
    slug,
    title: rawTitle,
    description,
    url: projectUrl,
    image,
    imageAlt,
    tags,
    links,
    order,
  };
}

function parseSimpleFrontmatter(raw: string): Record<string, string | string[]> {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const data: Record<string, string | string[]> = {};
  const lines = match[1].split(/\r?\n/);
  let currentListKey: string | null = null;

  for (const line of lines) {
    const listItem = line.match(/^\s*-\s+(.+?)\s*$/);
    if (listItem && currentListKey) {
      const existing = data[currentListKey];
      const itemVal = listItem[1].replace(/^['"]|['"]$/g, '').trim();
      if (Array.isArray(existing)) existing.push(itemVal);
      continue;
    }

    currentListKey = null;
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    const val = kv[2].trim();

    if (!val) {
      data[key] = [];
      currentListKey = key;
    } else if (val.startsWith('[') && val.endsWith(']')) {
      data[key] = val
        .slice(1, -1)
        .split(',')
        .map((v) => v.replace(/^['"]|['"]$/g, '').trim())
        .filter(Boolean);
    } else {
      data[key] = val.replace(/^['"]|['"]$/g, '').trim();
    }
  }

  return data;
}

function parseAstroOrMarkdownProject(
  filePath: string,
  slug: string,
  publicDir: string
): ProjectEntry | null {
  const raw = fs.readFileSync(filePath, 'utf8');
  const projectUrl = `/projects/${slug}/`;
  const ext = path.extname(filePath).toLowerCase();

  if (ext === '.md' || ext === '.mdx') {
    const fm = parseSimpleFrontmatter(raw);
    if (String(fm.draft || '').toLowerCase() === 'true') return null;

    const title = typeof fm.title === 'string' && fm.title ? fm.title : humanizeSlug(slug);
    const description =
      typeof fm.description === 'string'
        ? fm.description
        : typeof fm.metaDesc === 'string'
          ? fm.metaDesc
          : undefined;
    const rawImage =
      typeof fm.image === 'string'
        ? fm.image
        : typeof fm.socialImage === 'string'
          ? fm.socialImage
          : undefined;
    const image = resolveProjectImage(rawImage, projectUrl, null, publicDir);
    const tags = Array.isArray(fm.tags) ? fm.tags : [];
    const orderRaw = typeof fm.order === 'string' ? fm.order : '';
    const order = /^\d+$/.test(orderRaw) ? Number(orderRaw) : undefined;
    const links = addProjectLinks(projectUrl, {
      repoUrl: typeof fm.repo === 'string' ? fm.repo : undefined,
      postUrl: typeof fm.post === 'string' ? fm.post : undefined,
    });

    return {
      slug,
      title,
      description,
      url: projectUrl,
      image,
      imageAlt: image ? title : undefined,
      tags,
      links,
      order,
    };
  }

  const frontmatterMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const body = frontmatterMatch ? raw.slice(frontmatterMatch[0].length) : raw;
  const layoutTag = body.match(/<BaseLayout\b[\s\S]*?>/i)?.[0] || '';
  const layoutAttrs = layoutTag ? parseAttributes(layoutTag) : {};
  const metas = getMetaContents(body);
  const titleTagMatch = body.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);

  const title =
    layoutAttrs.title ||
    metas.get('og:title') ||
    (titleTagMatch ? decodeHtmlEntities(titleTagMatch[1]).replace(/\s+/g, ' ').trim() : '') ||
    humanizeSlug(slug);
  const description =
    layoutAttrs.metadesc || metas.get('description') || metas.get('og:description') || undefined;
  const rawImage = layoutAttrs.socialimage || metas.get('og:image') || metas.get('twitter:image');
  const image = resolveProjectImage(rawImage, projectUrl, null, publicDir);
  const links = addProjectLinks(projectUrl, {
    repoUrl: metas.get('project:repo'),
    postUrl: metas.get('project:post'),
    extraLinks: getRelatedLinks(body),
  });

  return {
    slug,
    title,
    description,
    url: projectUrl,
    image,
    imageAlt: image ? title : undefined,
    tags: [],
    links,
  };
}

/**
 * Discovers project pages exclusively from `public/projects/` and `src/pages/projects/`,
 * reading metadata directly from each project's main page.
 */
export function getProjects(rootDir = process.cwd()): ProjectEntry[] {
  const publicDir = path.join(rootDir, 'public');
  const publicProjectsDir = path.join(publicDir, 'projects');
  const pagesProjectsDir = path.join(rootDir, 'src', 'pages', 'projects');

  const discovered = new Map<string, ProjectEntry>();

  if (fs.existsSync(publicProjectsDir)) {
    for (const entry of fs.readdirSync(publicProjectsDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const indexHtml = path.join(publicProjectsDir, entry.name, 'index.html');
        if (!fs.existsSync(indexHtml)) continue;
        discovered.set(
          entry.name,
          parsePublicHtmlProject(
            indexHtml,
            entry.name,
            `/projects/${entry.name}/`,
            path.join(publicProjectsDir, entry.name),
            publicDir
          )
        );
      } else if (entry.name.endsWith('.html') && entry.name !== 'index.html') {
        const slug = entry.name.replace(/\.html$/i, '');
        discovered.set(
          slug,
          parsePublicHtmlProject(
            path.join(publicProjectsDir, entry.name),
            slug,
            `/projects/${entry.name}`,
            null,
            publicDir
          )
        );
      }
    }
  }

  if (fs.existsSync(pagesProjectsDir)) {
    for (const entry of fs.readdirSync(pagesProjectsDir, { withFileTypes: true })) {
      let targetFile: string | null = null;
      let slug = '';

      if (entry.isDirectory()) {
        slug = entry.name;
        for (const candidate of ['index.astro', 'index.mdx', 'index.md']) {
          const full = path.join(pagesProjectsDir, entry.name, candidate);
          if (fs.existsSync(full)) {
            targetFile = full;
            break;
          }
        }
      } else if (
        /\.(astro|mdx|md)$/i.test(entry.name) &&
        !/^index\.(astro|mdx|md)$/i.test(entry.name)
      ) {
        slug = entry.name.replace(/\.(astro|mdx|md)$/i, '');
        targetFile = path.join(pagesProjectsDir, entry.name);
      }

      if (!targetFile || discovered.has(slug)) continue;
      const parsed = parseAstroOrMarkdownProject(targetFile, slug, publicDir);
      if (parsed) discovered.set(slug, parsed);
    }
  }

  return Array.from(discovered.values()).sort((a, b) => {
    const oa = a.order ?? Number.MAX_SAFE_INTEGER;
    const ob = b.order ?? Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
    return a.title.localeCompare(b.title);
  });
}
