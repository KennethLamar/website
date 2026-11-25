import type { APIRoute } from 'astro';
import site from '../data/site.json';
import { getRenderedFeedPosts } from '../lib/feed';

export const GET: APIRoute = async ({ site: astroSite }) => {
  const baseUrl = (astroSite ? astroSite.href : site.url).replace(/\/+$/, '');
  const posts = await getRenderedFeedPosts(baseUrl);

  const feed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: site.name,
    home_page_url: `${baseUrl}/`,
    feed_url: `${baseUrl}/feed.json`,
    description: site.shortDesc,
    language: 'en-US',
    authors: [
      {
        name: site.authorName,
        url: `${baseUrl}/`,
      },
    ],
    items: posts.map(({ post, url, html }) => ({
      id: url,
      url,
      title: post.data.title,
      content_html: html,
      ...(post.data.metaDesc ? { summary: post.data.metaDesc } : {}),
      date_published: post.data.date.toISOString(),
      ...(post.data.tags.length > 0 ? { tags: post.data.tags } : {}),
    })),
  };

  return new Response(`${JSON.stringify(feed, null, 2)}\n`, {
    headers: {
      'Content-Type': 'application/feed+json; charset=utf-8',
    },
  });
};
