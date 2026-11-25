import type { APIRoute } from 'astro';
import site from '../data/site.json';
import { getPhotoYears, getSortedPhotos } from '../lib/photos';
import { getAllLiveTags, getLivePosts, tagSlug } from '../lib/posts';
import { getProjects } from '../lib/projects';

interface SitemapEntry {
  loc: string;
  lastmod?: string;
}

export const GET: APIRoute = async ({ site: astroSite }) => {
  const baseUrl = (astroSite ? astroSite.href : site.url).replace(/\/+$/, '');
  const posts = await getLivePosts();
  const photos = await getSortedPhotos();
  const photoYears = getPhotoYears(photos);
  const projects = getProjects();
  const tags = getAllLiveTags(posts);

  const urls: SitemapEntry[] = [
    { loc: `${baseUrl}/` },
    { loc: `${baseUrl}/archive/` },
    { loc: `${baseUrl}/projects/` },
    { loc: `${baseUrl}/photos/` },
    { loc: `${baseUrl}/search/` },
    { loc: `${baseUrl}/tags/` },
    { loc: `${baseUrl}/styleguide/` },
    { loc: `${baseUrl}/secret/` },
    { loc: `${baseUrl}/amish/` },
    ...projects.map((p) => ({
      loc: `${baseUrl}${p.url}`,
    })),
    ...tags.map((tag) => ({
      loc: `${baseUrl}/tags/${tagSlug(tag)}/`,
    })),
    ...photoYears.map((y) => ({
      loc: `${baseUrl}/photos/year/${y.year}/`,
    })),
    ...photos.map((photo) => ({
      loc: `${baseUrl}/photos/${photo.id}/`,
      lastmod: photo.data.takenAt.toISOString(),
    })),
    ...posts.map((post) => ({
      loc: `${baseUrl}/posts/${post.id}/`,
      lastmod: post.data.date.toISOString(),
    })),
  ];

  const body = urls
    .map((entry) =>
      entry.lastmod
        ? `  <url>\n    <loc>${entry.loc}</loc>\n    <lastmod>${entry.lastmod}</lastmod>\n  </url>`
        : `  <url>\n    <loc>${entry.loc}</loc>\n  </url>`
    )
    .join('\n');

  const xml =
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${body}\n` +
    `</urlset>\n`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
};
