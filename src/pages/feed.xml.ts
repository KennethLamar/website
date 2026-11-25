import type { APIRoute } from 'astro';
import site from '../data/site.json';
import { escapeCdata, escapeXml, getRenderedFeedPosts } from '../lib/feed';

export const GET: APIRoute = async ({ site: astroSite }) => {
  const baseUrl = (astroSite ? astroSite.href : site.url).replace(/\/+$/, '');
  const items = await getRenderedFeedPosts(baseUrl);
  const updated =
    items.length > 0 ? items[0].post.data.date.toISOString() : new Date().toISOString();

  const entries = items.map(({ post, url, html }) =>
    [
      '  <entry>',
      `    <title>${escapeXml(post.data.title)}</title>`,
      `    <link href="${escapeXml(url)}"/>`,
      `    <updated>${post.data.date.toISOString()}</updated>`,
      `    <id>${escapeXml(url)}</id>`,
      `    <content type="html"><![CDATA[${escapeCdata(html)}]]></content>`,
      '  </entry>',
    ].join('\n')
  );

  const xml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <title>${escapeXml(site.name)}</title>`,
    `  <subtitle>${escapeXml(site.shortDesc)}</subtitle>`,
    `  <link href="${escapeXml(baseUrl)}/feed.xml" rel="self"/>`,
    `  <link href="${escapeXml(baseUrl)}/"/>`,
    `  <updated>${updated}</updated>`,
    `  <id>${escapeXml(baseUrl)}</id>`,
    '  <author>',
    `    <name>${escapeXml(site.authorName)}</name>`,
    '  </author>',
    ...entries,
    '</feed>',
    '',
  ].join('\n');

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/atom+xml; charset=utf-8',
    },
  });
};
